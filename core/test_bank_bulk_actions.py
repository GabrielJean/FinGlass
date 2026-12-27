from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import ChequingTransaction, CreditCardAccount, CreditCardTransaction


class BankBulkActionTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_bulk_action_user")
        self.other = get_user_model().objects.create_user(username="other_synthetic_bulk_action_user")
        self.client.force_login(self.user)

    def test_malformed_selections_leave_banking_rows_untouched(self):
        for domain, model, fields in (
            ("chequing", ChequingTransaction, {"account_label": "Synthetic Chequing"}),
            ("credit-card", CreditCardTransaction, {"provider": "wealthsimple", "card_label": "Synthetic Card"}),
        ):
            fields |= {"amount": 10, "transaction_date": "2026-01-10"}
            own = model.objects.create(user=self.user, **fields)
            other = model.objects.create(user=self.other, **fields)
            actions = ["hide-many", "delete-many"]
            if domain == "credit-card":
                actions.append("update-many")
            for action in actions:
                url = f"/api/{domain}/transactions/{action}"
                for selection in (
                    {"ids": [own.pk + 0.9]},
                    {"ids": [own.pk, True]},
                    {"ids": [], "transaction_ids": [own.pk]},
                    {"ids": [own.pk], "transaction_ids": [other.pk]},
                ):
                    with self.subTest(domain=domain, action=action, selection=selection):
                        response = self.client.post(
                            url, selection | {"amount": 99, "hidden": True}, content_type="application/json",
                        )
                        self.assertEqual(response.status_code, 400, response.content)
                        own.refresh_from_db()
                        self.assertFalse(own.is_hidden)
                        self.assertEqual(own.amount, 10)

            result = self.client.post(
                f"/api/{domain}/transactions/hide-many",
                {"transaction_ids": [str(own.pk), other.pk], "hidden": True}, content_type="application/json",
            )
            self.assertEqual(result.json()["updated"], 1)
            own.refresh_from_db()
            other.refresh_from_db()
            self.assertTrue(own.is_hidden)
            self.assertFalse(other.is_hidden)

    def test_card_batch_edit_does_not_leave_a_label_behind_on_failure(self):
        entry = CreditCardTransaction.objects.create(
            user=self.user, provider="wealthsimple", card_label="Synthetic Card", amount=10,
            transaction_date="2026-01-10",
        )
        url = "/api/credit-card/transactions/update-many"
        edit = {"ids": [entry.pk], "card_label": "Synthetic New Card"}
        for fields in ({"transaction_date": "invalid"}, {"amount": "NaN"}):
            result = self.client.post(url, edit | fields, content_type="application/json")
            self.assertEqual(result.status_code, 400, result.content)
            self.assertFalse(CreditCardAccount.objects.filter(user=self.user).exists())

        with patch.object(CreditCardAccount.objects, "get_or_create", side_effect=RuntimeError("Synthetic write failure")):
            with self.assertRaisesMessage(RuntimeError, "Synthetic write failure"):
                self.client.post(url, edit, content_type="application/json")
        entry.refresh_from_db()
        self.assertEqual(entry.card_label, "Synthetic Card")

    def test_single_and_batch_card_edits_share_amount_validation(self):
        entry = CreditCardTransaction.objects.create(
            user=self.user, provider="wealthsimple", card_label="Synthetic Card", amount=10,
            transaction_date="2026-01-10",
        )
        for endpoint in (str(entry.pk), "update-many"):
            for amount in ("NaN", "Infinity", "-Infinity", "100000000000000", "99999999999999.9999999"):
                with self.subTest(endpoint=endpoint, amount=amount):
                    result = self.client.patch(
                        f"/api/credit-card/transactions/{endpoint}",
                        {"ids": [entry.pk], "amount": amount, "card_label": "Synthetic New Card"},
                        content_type="application/json",
                    )
                    self.assertEqual(result.status_code, 400, result.content)
                    entry.refresh_from_db()
                    self.assertEqual(entry.amount, 10)
                    self.assertEqual(entry.card_label, "Synthetic Card")
                    self.assertFalse(CreditCardAccount.objects.filter(user=self.user).exists())

        result = self.client.patch(
            f"/api/credit-card/transactions/{entry.pk}", {"amount": 0}, content_type="application/json",
        )
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()["transaction"]["amount"], 0)
        entry.refresh_from_db()
        self.assertEqual(entry.amount, 0)

    def test_single_card_edit_rolls_back_transaction_if_account_creation_fails(self):
        entry = CreditCardTransaction.objects.create(
            user=self.user, provider="wealthsimple", card_label="Synthetic Card", amount=10,
            transaction_date="2026-01-10",
        )
        original = CreditCardAccount.objects.get_or_create

        def fail_after_create(*args, **kwargs):
            original(*args, **kwargs)
            raise RuntimeError("Synthetic write failure")

        with patch.object(CreditCardAccount.objects, "get_or_create", side_effect=fail_after_create):
            with self.assertRaisesMessage(RuntimeError, "Synthetic write failure"):
                self.client.patch(
                    f"/api/credit-card/transactions/{entry.pk}",
                    {"amount": 20, "card_label": "Synthetic New Card"}, content_type="application/json",
                )
        entry.refresh_from_db()
        self.assertEqual(entry.amount, 10)
        self.assertEqual(entry.card_label, "Synthetic Card")
        self.assertFalse(CreditCardAccount.objects.filter(user=self.user).exists())
