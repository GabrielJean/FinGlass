from decimal import Decimal
from io import BytesIO
from unittest.mock import patch
from zipfile import ZipFile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.models import NetWorthHistory, RetirementPlan, RrspContribution, TfsaContribution, Transaction


class CrossAppValidationTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_validation_user")
        self.client.force_login(self.user)

    def post(self, path, data):
        return self.client.post(f"/api/{path}", data, content_type="application/json")

    def test_trade_mutations_validate_data_and_selected_ids(self):
        trade = {"security": "SYN.TO", "trade_date": "2026-01-10", "transaction_type": "Buy", "amount": "10.123456", "shares": 2}
        for field, value in (("amount", "NaN"), ("shares", "Infinity"), ("commission", "bad"), ("trade_date", "2026-02-30"), ("security", "")):
            with self.subTest(field=field):
                self.assertEqual(self.post("transactions", trade | {field: value}).status_code, 400)
        self.assertFalse(Transaction.objects.exists())

        result = self.post("transactions", trade)
        self.assertEqual(result.status_code, 201, result.content)
        row = Transaction.objects.get(pk=result.json()["id"])
        self.assertEqual(row.amount, Decimal("10.123456"))
        self.assertEqual(row.amount_per_share, Decimal("5.061728"))
        self.assertEqual(self.client.put(f"/api/transactions/{row.pk}", "[]", content_type="application/json").status_code, 400)
        self.assertEqual(self.post("transactions/delete-many", {"ids": [row.pk + 0.9]}).status_code, 400)
        self.assertTrue(Transaction.objects.filter(pk=row.pk).exists())

    def test_net_worth_validation_and_date_conflicts(self):
        path = "net-worth"
        first = {"entry_date": "2026-01-10", "amount": "-100.123456"}
        self.assertEqual(self.post(path, first | {"amount": "Infinity"}).status_code, 400)
        self.assertEqual(self.post(path, first).status_code, 201)
        second = self.post(path, {"entry_date": "2026-01-11", "amount": 0}).json()
        create_conflict = self.post(path, first)
        update_conflict = self.client.put(f"/api/{path}/{second['id']}", first, content_type="application/json")
        for result in (create_conflict, update_conflict):
            self.assertEqual(result.status_code, 400, result.content)
            self.assertEqual(result.json()["error"], "A net worth snapshot already exists for that date")
        self.assertEqual(NetWorthHistory.objects.get(entry_date="2026-01-10").amount, Decimal("-100.123456"))
        self.assertEqual(NetWorthHistory.objects.get(pk=second["id"]).amount, 0)

    def test_registered_contributions_validate_amounts_and_lock_before_reading_room(self):
        for domain, model in (("tfsa", TfsaContribution), ("rrsp", RrspContribution)):
            with self.subTest(domain=domain):
                response = self.client.put(f"/api/{domain}/opening-balance", {"opening_balance": 100}, content_type="application/json")
                self.assertEqual(response.status_code, 200, response.content)
                response = self.post(f"{domain}/accounts", {"account_name": "Synthetic Account"})
                self.assertEqual(response.status_code, 201, response.content)
                data = {f"{domain}_account_id": response.json()["id"], "contribution_date": "2026-01-10", "amount": "10.123456"}
                for amount in ("Infinity", "999999999999999", "0.0000001"):
                    self.assertEqual(self.post(f"{domain}/contributions", data | {"amount": amount}).status_code, 400)
                with CaptureQueriesContext(connection) as captured:
                    result = self.post(f"{domain}/contributions", data)
                self.assertEqual(result.status_code, 201, result.content)
                queries = [row["sql"] for row in captured]
                lock = next(i for i, sql in enumerate(queries) if sql.startswith("UPDATE") and self.user._meta.db_table in sql)
                read = next(i for i, sql in enumerate(queries) if sql.startswith("SELECT") and model._meta.db_table in sql)
                self.assertLess(lock, read)
                self.assertEqual(model.objects.get().amount, Decimal("10.123456"))

    def test_retirement_rejects_bad_shapes_and_fractional_ages(self):
        for payload in ({"plan_data": []}, {"plan_data": {"household": {"primary": []}}},
                        {"plan_data": {"household": {"primary": {"current_age": 65.5}}}}):
            with self.subTest(payload=payload):
                self.assertEqual(self.client.put("/api/retirement/plan", payload, content_type="application/json").status_code, 400)
                self.assertEqual(self.post("retirement/simulate", payload).status_code, 400)
        self.assertFalse(RetirementPlan.objects.exists())

    def test_retirement_boolean_strings_do_not_enable_optional_calculations(self):
        with patch("core.views.retirement.run_retirement_simulation", return_value={}) as simulate:
            result = self.post("retirement/simulate", {"include_comparison": "false", "include_monte_carlo": "0"})
            self.assertEqual(result.status_code, 200, result.content)
            self.assertEqual(simulate.call_args.kwargs, {"include_comparison": False, "include_monte_carlo": False})
            result = self.post("retirement/simulate", {"include_comparison": "invalid"})
            self.assertEqual(result.status_code, 400)
            simulate.assert_called_once()

    def test_invalid_backup_value_leaves_existing_snapshots_after_replace(self):
        existing = NetWorthHistory.objects.create(user=self.user, entry_date="2026-01-10", amount=100)
        for filename, csv_data, error in (
            ("net_worth_synthetic.csv", "Entry Date,Amount\n2026-01-11,100000000000000\n", "Invalid Amount"),
            ("transactions_synthetic.csv", f"Security,Trade Date,Transaction Type,Amount,Shares\n{'A' * 33},2026-01-11,Buy,10,1\n",
             "Security exceeds 32 characters"),
        ):
            with self.subTest(filename=filename):
                contents = BytesIO()
                with ZipFile(contents, "w") as archive:
                    archive.writestr(filename, csv_data)
                result = self.client.post("/api/import/full-backup", {
                    "file": SimpleUploadedFile("synthetic.zip", contents.getvalue()), "clear_existing": "true",
                })
                self.assertEqual(result.status_code, 400, result.content)
                self.assertIn(error, result.json()["error"])
                self.assertTrue(NetWorthHistory.objects.filter(pk=existing.pk, amount=100).exists())
