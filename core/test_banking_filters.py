from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.models import ChequingTransaction, CreditCardTransaction


class BankingFilterTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_banking_filter_user")
        self.client.force_login(self.user)

    def get(self, path, **params):
        response = self.client.get(f"/api/{path}", params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_chequing_dashboard_and_list_share_category_aliases_and_total(self):
        def entry(category, amount, **options):
            return ChequingTransaction.objects.create(
                user=self.user, account_label="Synthetic Chequing",
                transaction_date="2026-01-10", category=category, amount=amount, **options,
            )

        legacy = entry("Transfer To Savings/Investments", -10)
        current = entry("Saving Money", -20)
        entry("Saving Money", -30, is_hidden=True)
        entry("Saving Money", 0)
        entry("Other", -40)
        filters = {"category": "Saving Money", "account": "Synthetic Chequing"}
        summary = self.get("chequing/dashboard", **filters)["summary"]
        self.assertEqual(summary["transactions"], 3)
        self.assertEqual(summary["listed_transactions"], 2)
        self.assertEqual(self.get("chequing/dashboard", **filters, include_zero="true")["summary"]["listed_transactions"], 3)

        with CaptureQueriesContext(connection) as queries:
            rows = self.get("chequing/transactions", **filters, limit="1")
        self.assertEqual([row["id"] for row in rows], [current.id])
        self.assertIn("LIMIT 1", queries[-1]["sql"])
        rows = self.get("chequing/transactions", **filters, limit="all")
        self.assertEqual([row["id"] for row in rows], [current.id, legacy.id])
        self.assertEqual({row["category"] for row in rows}, {"Saving Money"})
        self.assertEqual(self.get("chequing/transactions", **filters, limit="100000000000000000000"), rows)

    def test_credit_card_category_filter_keeps_legacy_and_null_values_before_limit(self):
        def entry(category, **options):
            return CreditCardTransaction.objects.create(
                user=self.user, provider="wealthsimple", card_label="Synthetic Card",
                transaction_date="2026-01-10", merchant_category=category, amount=10, **options,
            )

        entry("Dining")
        legacy = entry("Restaurants")
        missing = entry(None)
        entry("Groceries")
        entry("Restaurants", is_hidden=True)

        category = "Dining,Uncategorized"
        with CaptureQueriesContext(connection) as queries:
            rows = self.get("credit-card/transactions", category=category, limit="2")
        self.assertEqual([row["id"] for row in rows], [missing.id, legacy.id])
        self.assertEqual([row["merchant_category"] for row in rows], ["Uncategorized", "Dining"])
        self.assertIn("LIMIT 2", queries[-1]["sql"])
        self.assertEqual(self.get("credit-card/dashboard", category=category)["summary"]["transactions"], 3)
        self.assertIn("Uncategorized", self.get("credit-card/categories"))
        self.assertEqual(self.get("credit-card/transactions", category="Medical", limit="2"), [])

    def test_card_credits_change_the_list_count_without_changing_spending(self):
        for amount, hidden, card in [(25, False, "Sample"), (-5, False, "Sample"),
                                     (-20, True, "Sample"), (-15, False, "Other")]:
            CreditCardTransaction.objects.create(
                user=self.user, provider="wealthsimple", card_label=card, merchant_category="Dining",
                transaction_date="2026-01-10", amount=amount, is_hidden=hidden, rewards=1,
            )
        filters = {"card_label": "Sample", "category": "Dining", "include_payments": "1"}
        for hidden, count in [("0", 2), ("1", 3)]:
            filters["include_hidden"] = hidden
            rows = self.get("credit-card/transactions", **filters)
            dashboard = self.get("credit-card/dashboard", **filters)
            self.assertEqual(len(rows), count)
            self.assertEqual(dashboard["summary"]["listed_transactions"], count)
            self.assertEqual(dashboard["summary"]["transactions"], 1)
            self.assertEqual(dashboard["total_spending"], 25)
            self.assertEqual(dashboard["total_rewards"], 1)

    def test_banking_cursor_keeps_same_day_order_even_if_boundary_row_is_deleted(self):
        for path, model, fields in (
            ("chequing/transactions", ChequingTransaction, {"account_label": "Synthetic Chequing"}),
            ("credit-card/transactions", CreditCardTransaction, {"provider": "wealthsimple", "card_label": "Synthetic Card"}),
        ):
            with self.subTest(path=path):
                def purchase(day):
                    return model.objects.create(user=self.user, amount=10, transaction_date=day, **fields)

                oldest = purchase("2026-01-09")
                same_day = purchase("2026-01-10")
                cursor = purchase("2026-01-10")
                newest = purchase("2026-01-11")
                initial = self.get(path, limit="2")
                self.assertEqual([row["id"] for row in initial], [newest.id, cursor.id])

                before_id = cursor.id
                cursor.delete()
                purchase("2026-01-10")
                older = self.get(path, before_date="2026-01-10", before_id=before_id, limit="2")
                self.assertEqual([row["id"] for row in older], [same_day.id, oldest.id])

                invalid = self.client.get(f"/api/{path}", {"before_date": "2026-01-10"})
                self.assertEqual(invalid.status_code, 400)

    def test_sort_before_paging_in_both_directions(self):
        for path, model, fields in (
            ("chequing/transactions", ChequingTransaction, {"account_label": "Sample"}),
            ("credit-card/transactions", CreditCardTransaction, {"provider": "Sample"}),
        ):
            for day, amount in enumerate([12, 2, 12], start=1):
                model.objects.create(user=self.user, amount=amount, transaction_date=f"2026-01-0{day}", **fields)
            for column in ("date", "amount", "description", "category", "account"):
                rows = self.get(path, sort=column)
                if column == "amount":
                    self.assertEqual([row["amount"] for row in rows], [2, 12, 12])
                for sort, ordered in [(column, rows), ("-" + column, rows[::-1])]:
                    first = self.get(path, sort=sort, limit=1)[0]
                    rest = self.get(path, sort=sort, before_id=first["id"], before_date=first["transaction_date"])
                    self.assertEqual([first, *rest], ordered)
            self.assertEqual(self.client.get(f"/api/{path}", {"sort": "invalid"}).status_code, 400)
