from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.models import ChequingTransaction, CreditCardTransaction


class BankingDashboardTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_dashboard_user")
        self.client.force_login(self.user)

    def test_chequing_stream_preserves_cash_flow_and_legacy_transfer_treatment(self):
        entries = [
            ("2026-01-01", 1000, "Income", "Sample Payroll"),
            ("2026-01-02", -140, "Groceries", "Sample Market"),
            ("2026-01-03", -50, "Groceries", "Sample Cafe"),
            ("2026-01-04", -200, "Transfer To Savings/Investments", "Sample Transfer"),
            ("2026-01-05", 90, "Using Savings", "Sample Transfer"),
            ("2026-01-06", 0, "Other", "Sample Zero"),
            ("2026-02-01", -5, "Other", "Sample Vending"),
            ("2026-03-01", 20, "Drawing from Savings", "Sample Transfer"),
        ]
        ChequingTransaction.objects.bulk_create([
            ChequingTransaction(
                user=self.user, account_label="Synthetic Chequing", transaction_date=day,
                amount=amount, category=category, description=description,
            )
            for day, amount, category, description in entries
        ])
        response = self.client.get("/api/chequing/dashboard")
        self.assertEqual(response.status_code, 200, response.content)
        result = response.json()
        self.assertEqual(result["summary"], {
            "total_in": 1000, "total_out": 195, "money_in": 1000, "money_out": 195, "net_flow": 805,
            "transactions": 8, "listed_transactions": 7, "inflow_transactions": 1, "outflow_transactions": 3,
        })
        self.assertEqual(result["monthly"], [
            {"month": "2026-01", "in": 1000, "out": 190, "internal_out": 200, "net": 810},
            {"month": "2026-02", "in": 0, "out": 5, "internal_out": 0, "net": -5},
        ])
        self.assertEqual(result["insights"]["largest_outflow"], {
            "amount": 140, "description": "Sample Market", "category": "Groceries", "transaction_date": "2026-01-02",
        })
        self.assertEqual(result["latest_transaction_date"], "2026-03-01")

    def test_credit_card_dashboard_keeps_recent_compatibility_and_streams_summary(self):
        base = {
            "user": self.user, "provider": "wealthsimple", "card_label": "Synthetic Card",
            "transaction_date": "2026-01-02", "merchant_category": "Restaurants", "merchant_name": "Sample Cafe",
            "amount": 10, "rewards": 1,
        }
        purchases = CreditCardTransaction.objects.bulk_create([
            CreditCardTransaction(**base, reference_number=f"SYNTHETIC{number}")
            for number in range(82)
        ])
        CreditCardTransaction.objects.create(**(base | {"amount": -20, "transaction_date": "2026-01-03"}))
        CreditCardTransaction.objects.create(**base, is_hidden=True)
        CreditCardTransaction.objects.create(**(base | {"merchant_category": "Groceries"}))
        path = "/api/credit-card/dashboard"
        filters = {"card_label": "Synthetic Card", "category": "Dining"}
        legacy = self.client.get(path, filters).json()
        with CaptureQueriesContext(connection) as queries:
            summary = self.client.get(path, filters | {"include_recent": "false"}).json()

        recent = legacy.pop("recent")
        self.assertEqual(summary, legacy)
        self.assertEqual([row["id"] for row in recent], [row.id for row in purchases[2:]][::-1])
        self.assertEqual(recent[0]["reference_number"], "SYNTHETIC81")
        self.assertEqual(summary["latest_transaction_date"], "2026-01-02")
        self.assertEqual(summary["total_spending"], 820)
        self.assertEqual(summary["transaction_count"], 82)
        self.assertEqual(summary["total_rewards"], 82)
        self.assertFalse(any('"reference_number"' in entry["sql"] for entry in queries))
