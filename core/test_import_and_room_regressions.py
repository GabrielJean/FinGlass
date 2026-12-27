from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from core.models import (
    AppSetting,
    Paycheck,
    RetirementPlan,
    RrspAccount,
    RrspAnnualLimit,
    RrspContribution,
    TfsaAnnualLimit,
    Transaction,
)
from core.services.tfsa_service import validate_tfsa_deposit_room_for_date


class ImportAndRoomRegressionTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_review")
        self.client.force_login(self.user)
        self.year = date.today().year - 1

    def post_json(self, path, data, expected_status=201):
        response = self.client.post(path, data, content_type="application/json")
        self.assertEqual(response.status_code, expected_status, response.content)
        return response.json()

    def set_room(self, kind, amount, year):
        response = self.client.put(
            f"/api/{kind}/opening-balance",
            {"opening_balance": amount, "base_year": year},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.client.get(f"/api/{kind}/opening-balance").json()["base_year"], year)

    def register_transaction(self, kind, account, month, amount, transaction_type, **extra):
        return self.post_json(f"/api/{kind}/contributions", {
            f"{kind}_account_id": account,
            "contribution_date": date(self.year, month, 1).isoformat(),
            "contribution_type": transaction_type,
            "amount": amount,
            **extra,
        })

    def upload_statement(self, path, repeat=1):
        header = b"date,activity_type,activity_sub_type,symbol,quantity,net_cash_amount,commission,description\n"
        row = b"2025-01-10,Trade,BUY,TEST.TO,1,100.00,0.00,Synthetic memo\n"
        return self.client.post(path, {"file": SimpleUploadedFile("synthetic.csv", header + row * repeat)})

    def test_acb_ledger_exposes_prices_and_running_totals(self):
        for month, kind, shares, amount, price, fee in (
            (1, "Buy", 10, 125, 0, 1),
            (2, "Return of Capital", 10, Decimal("0.25"), 0, 0),
            (3, "Sell", 2, 30, 15, 0),
        ):
            Transaction.objects.create(
                user=self.user, security="TEST.TO", trade_date=date(self.year, month, 1),
                transaction_type=kind, amount=amount, shares=shares, amount_per_share=price, commission=fee,
            )
        response = self.client.get("/api/ledger", {"security": "TEST.TO"})
        self.assertEqual(response.status_code, 200)
        buy, distribution, sell = response.json()
        self.assertEqual(buy["amount_per_share"], 12.5)
        self.assertEqual(buy["share_balance"], 10)
        self.assertEqual(buy["acb"], 126)
        self.assertIsNone(distribution["amount_per_share"])
        self.assertEqual(distribution["share_balance"], 10)
        self.assertEqual(distribution["acb"], 125.75)
        self.assertEqual(sell["amount_per_share"], 15)
        self.assertEqual(sell["share_balance"], 8)
        self.assertEqual(sell["acb"], 100.6)
        self.assertEqual(sell["capital_gain"], 4.85)

    def test_staged_trade_memo_survives_edit_and_cross_path_reimport(self):
        review = self.upload_statement("/api/import/review")
        self.assertEqual(review.status_code, 201)
        batch = review.json()
        row = batch["rows"][0]
        self.assertEqual(row["memo"], "Synthetic memo")
        edit = self.client.put(
            f"/api/import/review/{batch['batch_id']}/rows/{row['id']}", row, content_type="application/json",
        )
        self.assertEqual(edit.status_code, 200, edit.content)
        self.post_json(f"/api/import/review/{batch['batch_id']}/commit", {}, expected_status=200)
        self.assertEqual(Transaction.objects.get().memo, "Synthetic memo")
        direct = self.upload_statement("/api/import/activities-csv")
        self.assertEqual(direct.status_code, 200, direct.content)
        self.assertEqual(direct.json()["inserted"], 0)
        self.assertEqual(Transaction.objects.count(), 1)

    def test_staged_import_preserves_legitimate_repeated_trades(self):
        self.assertEqual(self.upload_statement("/api/import/activities-csv").status_code, 200)
        review = self.upload_statement("/api/import/review", repeat=2)
        self.assertEqual(review.status_code, 201)
        result = self.post_json(
            f"/api/import/review/{review.json()['batch_id']}/commit", {}, expected_status=200,
        )
        self.assertEqual(result["inserted"], 1)
        self.assertEqual(Transaction.objects.count(), 2)

    def test_archive_round_trip_preserves_multiplicity_and_room_configuration(self):
        self.set_room("tfsa", 1000, self.year)
        self.set_room("rrsp", 2000, self.year)
        TfsaAnnualLimit.objects.create(user=self.user, year=self.year + 1, annual_limit=100)
        RrspAnnualLimit.objects.create(user=self.user, year=self.year + 1, annual_limit=200)
        Paycheck.objects.create(
            user=self.user, pay_date=date(self.year, 1, 10), cheque_number="ACT10000001",
            gross=100, taxes=10, deductions=5, net=85,
        )
        RetirementPlan.objects.create(user=self.user, name="Synthetic plan", plan_data={"household": {"age": 60}})
        rrsp = RrspAccount.objects.create(user=self.user, account_name="Synthetic RRSP")
        RrspContribution.objects.create(
            user=self.user, rrsp_account=rrsp, contribution_date=date(self.year, 1, 15),
            contribution_type="Withdrawal", amount=25, is_unused_refund=True,
        )
        for _ in range(2):
            Transaction.objects.create(
                user=self.user, security="TEST.TO", trade_date=date(self.year, 1, 10),
                transaction_type="Buy", amount=100, shares=1, memo="Synthetic trade",
            )

        archive = self.client.get("/api/export/all")
        self.assertEqual(archive.status_code, 200)
        recipient = get_user_model().objects.create_user(username="synthetic_recipient")
        self.client.force_login(recipient)
        for operation in ("false", "false", "true"):
            restore = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("synthetic.zip", archive.content),
                "clear_existing": operation,
            })
            self.assertEqual(restore.status_code, 200, restore.content)
            self.assertEqual(Transaction.objects.filter(user=recipient).count(), 2)
            self.assertEqual(Paycheck.objects.get(user=recipient).net, Decimal(85))
            self.assertEqual(RetirementPlan.objects.get(user=recipient).plan_data, {"household": {"age": 60}})
            self.assertTrue(RrspContribution.objects.get(user=recipient).is_unused_refund)
            self.assertEqual(TfsaAnnualLimit.objects.get(user=recipient).annual_limit, Decimal(100))
            self.assertEqual(RrspAnnualLimit.objects.get(user=recipient).annual_limit, Decimal(200))
            settings = dict(AppSetting.objects.filter(user=recipient).values_list("key", "value"))
            self.assertEqual(Decimal(settings["tfsa_opening_balance"]), Decimal(1000))
            self.assertEqual(Decimal(settings["rrsp_opening_balance"]), Decimal(2000))

    def test_tfsa_baseline_stays_fixed_and_corrective_withdrawal_leaves_only_ordinary_room(self):
        self.year = date.today().year
        self.set_room("tfsa", 1000, self.year)
        account = self.post_json("/api/tfsa/accounts", {"account_name": "Synthetic TFSA"})["id"]
        warning = self.register_transaction("tfsa", account, 1, 1500, "Deposit")
        self.assertIn("$500.00", warning["warning"])
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertEqual(summary["total_available_room"], 1000)
        self.assertEqual(summary["taxable_excess_amount"], 500)
        self.register_transaction("tfsa", account, 1, 700, "Withdrawal")
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertEqual(summary["taxable_excess_amount"], 0)
        self.assertEqual(summary["total_remaining"], 0)
        self.assertEqual(summary["room_withdrawals_pending"], 200)
        TfsaAnnualLimit.objects.create(user=self.user, year=self.year + 1, annual_limit=0)
        next_year = validate_tfsa_deposit_room_for_date(self.user.id, 200, date(self.year + 1, 1, 1))
        self.assertTrue(next_year["valid"])
        self.assertEqual(next_year["remaining_before"], 200)
        earlier = validate_tfsa_deposit_room_for_date(self.user.id, 100, date(self.year - 1, 1, 1))
        self.assertIsNone(earlier["projected_taxable_excess_amount"])

    def test_rrsp_only_unused_contribution_refund_clears_outstanding_excess(self):
        self.set_room("rrsp", 1000, self.year)
        account = self.post_json("/api/rrsp/accounts", {"account_name": "Synthetic RRSP"})["id"]
        self.register_transaction("rrsp", account, 1, 3500, "Deposit", is_unused=True)
        self.register_transaction("rrsp", account, 2, 500, "Withdrawal")
        summary = self.client.get("/api/rrsp/summary").json()
        self.assertEqual(summary["taxable_excess_amount"], 500)
        self.register_transaction("rrsp", account, 3, 500, "Withdrawal", is_unused_refund=True)
        summary = self.client.get("/api/rrsp/summary").json()
        self.assertEqual(summary["taxable_excess_amount"], 0)
        self.assertEqual(summary["unused_contributions"], 3000)
