from decimal import Decimal
from io import BytesIO
from zipfile import ZipFile

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import NetWorthHistory
from core.services.portfolio_backup_service import export_portfolio_backup, restore_portfolio_backup


class NetWorthBreakdownTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_owner")
        self.client.force_login(self.user)
        self.items = [
            {"kind": "asset", "name": "Sample car", "amount": "500.20"},
            {"kind": "debt", "name": "Sample loan", "amount": "100.00"},
        ]
        self.payload = {"entry_date": "2026-02-01", "amount": "-12.345678", "note": "Sample"}

    def create(self):
        response = self.client.post("/api/net-worth", self.payload | {"breakdown": self.items}, content_type="application/json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["breakdown"], self.items)
        self.assertEqual(response.json()["amount"], 400.20)
        return f"/api/net-worth/{response.json()['id']}"

    def test_calculated_total_and_legacy_updates(self):
        url = self.create()
        updated = self.client.put(url, self.payload, content_type="application/json")
        self.assertEqual(updated.json()["breakdown"], self.items)
        self.assertEqual(updated.json()["amount"], 400.20)
        debt = self.client.patch(url, {"breakdown": self.items[1:]}, content_type="application/json")
        self.assertEqual(debt.json()["amount"], -100)
        patch = self.client.patch(url, {"breakdown": [], "amount": "10"}, content_type="application/json")
        self.assertEqual(patch.json()["breakdown"], [])
        row = NetWorthHistory.objects.get()
        self.assertEqual(row.amount, Decimal("-100"))
        self.assertEqual(row.note, "Sample")
        self.client.force_login(get_user_model().objects.create_user(username="synthetic_other"))
        self.assertEqual(self.client.get("/api/net-worth").json(), [])
        self.assertEqual(self.client.patch(url, {"breakdown": self.items}, content_type="application/json").status_code, 404)

    def test_total_is_optional_with_items_and_calculated_in_cents(self):
        items = [self.items[0] | {"amount": "0.30"}, self.items[1] | {"amount": "0.10"}]
        response = self.client.post("/api/net-worth", {"entry_date": "2026-05-01", "breakdown": items},
                                    content_type="application/json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(NetWorthHistory.objects.get().amount, Decimal("0.20"))

    def test_invalid_breakdowns_do_not_replace_existing_items(self):
        url = self.create()
        item = self.items[0]
        for invalid in [None, {}, [None], [item, item], [item | {"name": " "}], [item | {"kind": "other"}],
                        *[[item | {"amount": amount}] for amount in ("-1", "0.001", "Infinity", "NaN", "1e14")]]:
            with self.subTest(invalid=invalid):
                self.assertEqual(self.client.patch(url, {"breakdown": invalid}, content_type="application/json").status_code, 400)
        self.assertEqual(self.client.get("/api/net-worth").json()[0]["breakdown"], self.items)

    def test_backup_and_legacy_merge(self):
        self.create()
        self.assertContains(self.client.get("/api/export/net-worth"), "Sample car")
        _, archive = export_portfolio_backup(self.user.id)
        NetWorthHistory.objects.all().delete()
        restore_portfolio_backup(BytesIO(archive), self.user.id)
        self.assertEqual(NetWorthHistory.objects.get().breakdown, self.items)
        legacy = BytesIO()
        with ZipFile(legacy, "w") as backup:
            backup.writestr("net_worth_sample.csv", "Entry Date,Amount\n2026-02-01,40\n2026-02-02,30\n")
        restore_portfolio_backup(legacy, self.user.id)
        self.assertEqual(NetWorthHistory.objects.get(entry_date="2026-02-01").amount, Decimal("400.20"))
        self.assertEqual(list(NetWorthHistory.objects.order_by("entry_date").values_list("breakdown", flat=True)), [self.items, []])
