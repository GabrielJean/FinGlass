from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import ChequingTransaction, CreditCardTransaction


class BankRecategorizationTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_category_user")
        self.other_user = get_user_model().objects.create_user(username="other_synthetic_category_user")
        self.client.force_login(self.user)

    def test_selected_edit_is_scoped_and_invalid_requests_do_not_change_categories(self):
        for domain, model, field, requested, normalized, fields in (
            ("chequing", ChequingTransaction, "category", "  Saving Money ", "Saving Money",
             {"account_label": "Synthetic Chequing", "transaction_code": "SPEND"}),
            ("credit-card", CreditCardTransaction, "merchant_category", "Restaurants", "Dining",
             {"provider": "wealthsimple", "card_label": "Synthetic Card"}),
        ):
            with self.subTest(domain=domain):
                fields = fields | {field: "Uncategorized", "transaction_date": "2026-01-10", "amount": 10}
                selected = model.objects.create(user=self.user, **fields)
                unselected = model.objects.create(user=self.user, **fields)
                other = model.objects.create(user=self.other_user, **fields)
                path = f"/api/{domain}/transactions/recategorize"
                for payload in (
                    {"ids": [], field: requested},
                    {"ids": "all", field: requested},
                    {"ids": [selected.id, True], field: requested},
                    {"ids": [selected.id, 1.2], field: requested},
                    {"ids": [selected.id], "transaction_ids": [unselected.id], field: requested},
                    {"ids": [selected.id]},
                    {field: requested},
                    "{",
                    "[]",
                ):
                    with self.subTest(payload=payload):
                        response = self.client.post(path, payload, content_type="application/json")
                        self.assertEqual(response.status_code, 400, response.content)
                        self.assertFalse(model.objects.exclude(**{field: "Uncategorized"}).exists())

                response = self.client.post(
                    path, {"transaction_ids": [str(selected.id), selected.id, other.id], field: requested},
                    content_type="application/json",
                )
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.json(), {"updated": 1, field: normalized})
                for row, expected in ((selected, normalized), (unselected, "Uncategorized"), (other, "Uncategorized")):
                    row.refresh_from_db()
                    self.assertEqual(getattr(row, field), expected)

    def test_empty_credit_card_request_still_normalizes_the_signed_in_users_ledger(self):
        card = {
            "provider": "wealthsimple", "card_label": "Synthetic Card", "transaction_date": "2026-01-10",
            "merchant_category": "Restaurants", "amount": 10,
        }
        own = CreditCardTransaction.objects.create(user=self.user, **card)
        other = CreditCardTransaction.objects.create(user=self.other_user, **card)
        response = self.client.post("/api/credit-card/transactions/recategorize", {}, content_type="application/json")
        self.assertEqual(response.json(), {"scanned": 1, "updated": 1})
        own.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(own.merchant_category, "Dining")
        self.assertEqual(other.merchant_category, "Restaurants")
