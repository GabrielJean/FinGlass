import json
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db.models import QuerySet
from django.test import RequestFactory, TestCase

from core.models import ChequingAccount, ChequingTransaction, CreditCardAccount, CreditCardTransaction
from core.views.credit_card import credit_card_cards_manage


class BankAccountTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_bank_user")
        self.client.force_login(self.user)

    def test_bank_account_mutations_roll_back_if_transaction_write_fails(self):
        for path, account_model, transaction_model, label_field in (
            ("chequing/accounts", ChequingAccount, ChequingTransaction, "account_label"),
            ("credit-card/cards", CreditCardAccount, CreditCardTransaction, "card_label"),
        ):
            with self.subTest(path=path):
                old = account_model.objects.create(user=self.user, label="Sample Old", provider="wealthsimple")
                target = account_model.objects.create(user=self.user, label="Sample Target", provider="wealthsimple")
                entry_fields = {"provider": "wealthsimple"} if transaction_model is CreditCardTransaction else {}
                entry = transaction_model.objects.create(
                    user=self.user, transaction_date="2026-01-10", amount=10,
                    **entry_fields, **{label_field: old.label},
                )
                url = f"/api/{path}/Sample%20Old"
                for action, request in (
                    ("update", lambda: self.client.post(f"{url}/rename", {"new_label": target.label}, content_type="application/json")),
                    ("delete", lambda: self.client.delete(url)),
                ):
                    with self.subTest(action=action):
                        original = getattr(QuerySet, action)

                        def fail_transaction_write(queryset, *args, **kwargs):
                            if queryset.model is transaction_model:
                                self.assertFalse(account_model.objects.filter(pk=old.pk).exists())
                                raise RuntimeError("Synthetic transaction write failure")
                            return original(queryset, *args, **kwargs)

                        with patch.object(QuerySet, action, fail_transaction_write):
                            with self.assertRaisesMessage(RuntimeError, "Synthetic transaction write failure"):
                                request()

                        self.assertTrue(account_model.objects.filter(pk=old.pk, label=old.label).exists())
                        self.assertTrue(account_model.objects.filter(pk=target.pk, label=target.label).exists())
                        entry.refresh_from_db()
                        self.assertEqual(getattr(entry, label_field), old.label)

    def test_missing_credit_card_rename_preserves_existing_cards(self):
        card = CreditCardAccount.objects.create(user=self.user, label="Sample Target", provider="wealthsimple")
        for target in ("Sample New", card.label):
            with self.subTest(target=target):
                result = self.client.post(
                    "/api/credit-card/cards/Sample%20Missing/rename",
                    {"new_label": target}, content_type="application/json",
                )
                self.assertEqual(result.status_code, 404)
        self.assertEqual(list(CreditCardAccount.objects.filter(user=self.user).values_list("pk", flat=True)), [card.pk])

    def test_legacy_unlabeled_card_transactions_are_scoped_by_provider(self):
        provider = "rogers_bank"
        other_user = get_user_model().objects.create_user(username="other_synthetic_bank_user")

        def purchase(label, user=self.user):
            return CreditCardTransaction.objects.create(
                user=user, provider=provider, card_label=label, amount=10, transaction_date="2026-01-10",
            )

        unlabeled = [purchase(None), purchase("")]
        named = purchase("Sample Named")
        other = purchase(None, other_user)
        request = RequestFactory().get("/api/credit-card/cards/manage")
        request.user = self.user
        with self.assertNumQueries(2):
            result = credit_card_cards_manage(request)
        self.assertEqual(json.loads(result.content), [
            {"label": "Sample Named", "provider": provider, "transactions": 1},
            {"label": provider, "provider": provider, "transactions": 2},
        ])
        result = self.client.get("/api/credit-card/transactions", {"card_label": provider})
        self.assertEqual({row["id"] for row in result.json()}, {entry.id for entry in unlabeled})

        result = self.client.post(
            f"/api/credit-card/cards/{provider}/rename",
            {"new_label": "Sample Legacy"}, content_type="application/json",
        )
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()["updated"], 2)
        self.assertTrue(CreditCardAccount.objects.filter(user=self.user, label="Sample Legacy", provider=provider).exists())
        self.assertTrue(CreditCardTransaction.objects.filter(pk=named.pk, card_label=named.card_label).exists())

        legacy = purchase(None)
        result = self.client.delete(f"/api/credit-card/cards/{provider}")
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()["deleted"], 1)
        self.assertFalse(CreditCardTransaction.objects.filter(pk=legacy.pk).exists())
        self.assertTrue(CreditCardTransaction.objects.filter(pk=other.pk).exists())
