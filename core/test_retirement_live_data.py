from datetime import date, timedelta
from uuid import uuid4

from core.services.financial_calendar import financial_today
from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import (
    ChequingTransaction,
    CreditCardTransaction,
    HoldingSnapshot,
    NetWorthHistory,
    Paycheck,
    RrspAccount,
    RrspContribution,
    TfsaAccount,
    TfsaContribution,
)
from core.services.registered_transfers import LEGACY_TRANSFER_PREFIX
from core.services.retirement_live_data import get_retirement_live_data, save_retirement_housing
from core.services.rrsp_service import set_user_rrsp_opening_balance
from core.services.tfsa_service import set_user_tfsa_opening_balance, set_user_tfsa_opening_balance_base_year


class RetirementLiveDataTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user(username="live-data-example")
        cls.other_user = get_user_model().objects.create_user(username="live-data-other")
        cls.today = financial_today()
        month = cls.today.replace(day=1)
        cls.months = []
        for _ in range(12):
            month = (month - timedelta(days=1)).replace(day=1)
            cls.months.append(month)
        cls.period_end = cls.today.replace(day=1) - timedelta(days=1)

    def suggestions(self, user=None):
        source = get_retirement_live_data((user or self.user).id)
        return {item["path"]: item for item in source["suggestions"]}

    def holding(self, label, number, amount, *, day=None, user=None, symbol="SAMPLE", currency="CAD", book=0):
        HoldingSnapshot.objects.create(
            user=user or self.user, as_of=day or self.today, account_name="Example brokerage account",
            account_type=label, account_number=number, symbol=symbol, market_value=amount,
            market_value_currency=currency, book_value_cad=book,
        )

    def test_latest_holdings_are_scoped_and_taxable_values_stay_paired(self):
        self.holding("RRSP", "ACT_RRSP_001", 20000)
        self.holding("RRIF", "ACT_RRIF_001", 5000)
        self.holding("TFSA", "ACT_TFSA_001", 8000)
        self.holding("Non-Registered", "ACT_NONREG_001", 15000, book=21000)
        self.holding("Unknown", "ACT_UNKNOWN_001", 50000)
        self.holding("TFSA", "ACT_TFSA_002", 40000, day=self.today - timedelta(days=1))
        self.holding("TFSA", "ACT_TFSA_003", 90000, user=self.other_user)
        self.holding("TFSA", "ACT_TFSA_004", 75000, day=self.today + timedelta(days=1))

        suggestions = self.suggestions()
        self.assertEqual(set(suggestions), {
            "accounts.rrsp", "accounts.tfsa", "accounts.non_reg_market_value", "accounts.non_reg_acb",
        })
        self.assertEqual(suggestions["accounts.rrsp"]["value"], 25000)
        self.assertEqual(suggestions["accounts.tfsa"]["value"], 8000)
        self.assertEqual(suggestions["accounts.non_reg_market_value"]["value"], 15000)
        self.assertEqual(suggestions["accounts.non_reg_acb"]["value"], 21000)
        self.assertEqual(suggestions["accounts.tfsa"]["as_of"], self.today.isoformat())

        self.holding("Taxable", "ACT_NONREG_001", 100, symbol="OTHER", currency="USD", book=90)
        suggestions = self.suggestions()
        self.assertNotIn("accounts.non_reg_market_value", suggestions)
        self.assertNotIn("accounts.non_reg_acb", suggestions)

    def paycheck(self, day, number, gross, user=None):
        Paycheck.objects.create(
            user=user or self.user, pay_date=day, cheque_number=number, gross=gross,
            taxes=0, deductions=0, net=gross,
        )

    def test_paychecks_use_recent_complete_months_and_gross_adjustments(self):
        for month in self.months[:3]:
            self.paycheck(month, "A", 5000)
            self.paycheck(month + timedelta(days=15), "B", 1000)
        self.paycheck(self.months[0] + timedelta(days=17), "C", -300)
        self.paycheck(self.today, "D", 80000)
        self.paycheck(self.months[0], "E", 40000, user=self.other_user)
        self.paycheck(self.months[4], "F", 9000)

        suggestion = self.suggestions()["household.primary.earned_income_current"]
        self.assertEqual(suggestion["value"], 70800)
        self.assertEqual(suggestion["as_of"], self.period_end.isoformat())
        Paycheck.objects.filter(user=self.user, pay_date__month=self.months[1].month).delete()
        self.assertNotIn("household.primary.earned_income_current", self.suggestions())

    def bank(self, day, amount, *, user=None, **fields):
        ChequingTransaction.objects.create(
            user=user or self.user, account_label="Example Chequing", transaction_date=day, amount=amount, **fields,
        )

    def card(self, day, amount, *, user=None, provider="rogers_bank", **fields):
        CreditCardTransaction.objects.create(
            user=user or self.user, provider=provider, card_label="Example Credit", transaction_date=day,
            amount=amount, **fields,
        )

    def test_spending_nets_refunds_and_skips_transfers_and_duplicate_payments(self):
        for month in self.months[:3]:
            self.bank(month, -400, category="Debit Card Purchase")
            self.bank(month, -500, category="Saving Money")
            self.bank(month, -300, transaction_code="E_TRFOUT")
            self.bank(month, -600, transaction_code="CREDIT_CARD_PAYMENT")
            self.bank(month, -400, transaction_code="OBP_OUT", description="Sample Bank VISA")
            self.bank(month, -1200, is_hidden=True)
            self.bank(month, -450, currency="USD")
            self.bank(month, 550, category="Direct Deposit")
            self.card(month, 250, activity_type="Purchase")
            self.card(month, -25, activity_type="Refund")
            self.card(month, -80, activity_type="Payment")
            self.card(month, 1500, merchant_category="Transfers & Payments")
            self.card(month, 900, is_hidden=True)
            self.card(month, 90, status="Pending")
            self.card(month, 90, provider="wealthsimple", merchant_country="USD")
            self.card(month, 1800, user=self.other_user)
        self.card(self.today, 3000)

        suggestion = self.suggestions()["spending.go_go_spending"]
        self.assertEqual(suggestion["value"], 7500)
        self.assertEqual(suggestion["as_of"], self.period_end.isoformat())
        self.assertEqual(suggestion["source"], "Chequing and credit cards")
        self.assertNotIn("spending.slow_go_spending", self.suggestions())
        CreditCardTransaction.objects.filter(user=self.user, transaction_date=self.months[1]).delete()
        self.assertNotIn("spending.go_go_spending", self.suggestions())

    def test_room_uses_tracker_values_and_requires_configuration(self):
        set_user_tfsa_opening_balance_base_year(self.user.id, self.today.year)
        set_user_tfsa_opening_balance(self.user.id, 14000)
        set_user_rrsp_opening_balance(self.user.id, 18000)
        set_user_rrsp_opening_balance(self.other_user.id, 90000)
        tfsa = TfsaAccount.objects.create(user=self.user, account_name="Example TFSA")
        rrsp = RrspAccount.objects.create(user=self.user, account_name="Example RRSP")
        for model, related in ((TfsaContribution, {"tfsa_account": tfsa}), (RrspContribution, {"rrsp_account": rrsp})):
            model.objects.create(
                user=self.user, contribution_date=self.today, contribution_type="Deposit", amount=3000, **related,
            )
        suggestions = self.suggestions()
        self.assertEqual(suggestions["accounts.tfsa_room"]["value"], 11000)
        self.assertEqual(suggestions["accounts.rrsp_room"]["value"], 15000)
        self.assertNotIn("accounts.tfsa_room", self.suggestions(self.other_user))

    def test_contribution_suggestion_requires_recurring_deposits_and_ignores_transfers(self):
        tfsa = TfsaAccount.objects.create(user=self.user, account_name="Example TFSA")
        rrsp = RrspAccount.objects.create(user=self.user, account_name="Example RRSP")
        for month in self.months:
            TfsaContribution.objects.create(
                user=self.user, tfsa_account=tfsa, contribution_date=month, contribution_type="Deposit", amount=100,
            )
        RrspContribution.objects.create(
            user=self.user, rrsp_account=rrsp, contribution_date=self.months[0], contribution_type="Deposit", amount=200,
        )
        for metadata in ({"transfer_id": uuid4()}, {"memo": LEGACY_TRANSFER_PREFIX + " example"}):
            RrspContribution.objects.create(
                user=self.user, rrsp_account=rrsp, contribution_date=self.months[0], contribution_type="Deposit",
                amount=1000, **metadata,
            )
        RrspContribution.objects.create(
            user=self.user, rrsp_account=rrsp, contribution_date=self.months[1], contribution_type="Withdrawal", amount=50,
        )
        path = "household.primary.annual_investment_contribution"
        self.assertEqual(self.suggestions()[path]["value"], 1400)
        self.assertEqual(self.suggestions()["household.primary.annual_rrsp_contribution"]["value"], 200)
        TfsaContribution.objects.filter(tfsa_account=tfsa, contribution_date=self.months[1]).delete()
        self.assertNotIn(path, self.suggestions())

    def test_housing_is_scoped_dated_and_replaced(self):
        NetWorthHistory.objects.create(user=self.user, entry_date=self.today, amount=450000)
        self.assertIsNone(get_retirement_live_data(self.user.id)["housing"])
        self.assertNotIn("accounts.primary_residence_value", self.suggestions())
        housing = save_retirement_housing(self.user.id, {
            "as_of": self.today.isoformat(), "primary_residence_value": 500000, "mortgage_balance": 250000,
            "secondary_property_value": None,
        })
        self.assertEqual(get_retirement_live_data(self.user.id)["housing"], housing)
        self.assertIsNone(get_retirement_live_data(self.other_user.id)["housing"])
        self.assertEqual(self.suggestions()["accounts.mortgage_balance"]["as_of"], self.today.isoformat())
        save_retirement_housing(self.user.id, {
            "as_of": self.period_end.isoformat(), "primary_residence_value": None, "mortgage_balance": "0",
        })
        self.assertEqual(get_retirement_live_data(self.user.id)["housing"], {
            "as_of": self.period_end.isoformat(), "mortgage_balance": 0,
        })
        self.assertEqual(self.suggestions()["accounts.mortgage_balance"]["value"], 0)
        self.assertNotIn("accounts.primary_residence_value", self.suggestions())

        for value in (True, -123, "NaN", "Infinity", 10**14):
            with self.subTest(value=value), self.assertRaises(ValueError):
                save_retirement_housing(self.user.id, {"as_of": self.today.isoformat(), "mortgage_balance": value})
        for invalid in ({}, [], {"as_of": "yesterday", "mortgage_balance": 10}, {"mortgage_balance": 10}):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                save_retirement_housing(self.user.id, invalid)
        self.assertEqual(self.suggestions()["accounts.mortgage_balance"]["value"], 0)

        self.assertIsNone(save_retirement_housing(self.user.id, {
            "as_of": "", "primary_residence_value": None, "mortgage_balance": "", "secondary_property_value": None,
        }))
        self.assertIsNone(get_retirement_live_data(self.user.id)["housing"])
