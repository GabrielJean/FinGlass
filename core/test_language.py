from types import SimpleNamespace
from unittest.mock import Mock

from django.contrib import admin, messages
from django.test import SimpleTestCase, TestCase
from django.utils.translation import gettext, override

from accounts.admin import UserAdmin
from accounts.models import User
from core.admin import CreditCardTransactionAdmin, format_currency
from core.models import CreditCardTransaction, TfsaAccount


class LanguageTests(SimpleTestCase):
    def test_language_cookie_overrides_browser(self):
        for language, browser in [("fr", "en"), ("en-ca", "fr")]:
            self.client.cookies["django_language"] = language
            response = self.client.get("/", HTTP_ACCEPT_LANGUAGE=browser)
            self.assertContains(response, f'<html lang="{language}">')

    def test_french_admin_catalog(self):
        with override("fr"):
            self.assertEqual(gettext("Edit Credit Card Label"), "Modifier le libellé de la carte de crédit")

    def test_transaction_visibility_and_currency(self):
        model_admin = CreditCardTransactionAdmin(CreditCardTransaction, admin.site)
        model_admin.message_user = Mock()
        queryset = Mock()
        for language, badge, currency, singular, plural in [
            ("en-ca", "Hidden", "$1,234.50", "1 transaction hidden.", "2 transactions hidden."),
            ("fr", "Masquée", "1\xa0234,50\xa0$", "1 opération masquée.", "2 opérations masquées."),
        ]:
            with override(language):
                self.assertIn(badge, model_admin.visibility_badge(SimpleNamespace(is_hidden=True)))
                self.assertEqual(format_currency("1234.5"), currency)
                for count, expected in [(1, singular), (2, plural)]:
                    queryset.update.return_value = count
                    model_admin.hide_transactions(None, queryset)
                    model_admin.message_user.assert_called_with(None, expected)

    def test_admin_validation_messages(self):
        users = UserAdmin(User, admin.site)
        cards = CreditCardTransactionAdmin(CreditCardTransaction, admin.site)
        users.message_user = Mock()
        cards.message_user = Mock()
        queryset = Mock()
        queryset.count.return_value = 2
        request = Mock(POST={"apply": "1"})
        request.get_full_path.return_value = "/admin/"
        for language, export_error, label_error in [
            ("en-ca", "Select a single user to export their data.", "Enter a card label or select “Clear label”."),
            ("fr", "Sélectionnez un seul utilisateur pour exporter ses données.",
             "Saisissez un libellé de carte ou sélectionnez « Effacer le libellé »."),
        ]:
            with override(language):
                users.export_user_data(request, queryset)
                users.message_user.assert_called_with(request, export_error, level=messages.ERROR)
                cards.edit_card_label(request, queryset)
                cards.message_user.assert_called_with(request, label_error, level=messages.ERROR)
        queryset.update.assert_not_called()


class AdminLanguageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_superuser(username="sample_admin", password=None)

    def test_admin_navigation_forms_and_filters_follow_language_cookie(self):
        self.client.force_login(self.staff)
        pages = [
            ("/admin/", ("Personal finances", "TFSA accounts", "RRSP transactions", "FHSA accounts"),
             ("Finances personnelles", "Comptes CELI", "Opérations REER", "Comptes CELIAPP")),
            ("/admin/core/creditcardtransaction/", ("Merchant category", "Hidden transaction"),
             ("Catégorie du commerçant", "Opération masquée")),
            ("/admin/core/rrspaccount/add/", ("Account number", "Undeducted contribution", "Tax year of deduction"),
             ("Numéro de compte", "Cotisation non déduite", "Année d’imposition de la déduction")),
            ("/admin/accounts/user/add/", ("Username", "Staff access"), ("Nom d’utilisateur", "Accès à l’administration")),
        ]
        for path, english, french in pages:
            for lang, expected, unexpected in [("fr", french, english), ("en-ca", english, french)]:
                with self.subTest(path=path, lang=lang):
                    self.client.cookies["django_language"] = lang
                    response = self.client.get(path)
                    self.assertEqual(response.status_code, 200)
                    html = response.content.decode()
                    for label in expected:
                        self.assertTrue(label in html, f"Missing {label}")
                    for label in unexpected:
                        self.assertFalse(label in html, f"Unexpected {label}")

    def test_account_selector_uses_translated_name_and_record_id(self):
        account = TfsaAccount.objects.create(user=self.staff, account_name="Sample", account_number="12345678")
        self.client.force_login(self.staff)
        for language, label in [("fr", f"Compte CELI nº {account.pk}"), ("en-ca", f"TFSA account #{account.pk}")]:
            with self.subTest(language=language):
                self.client.cookies["django_language"] = language
                response = self.client.get("/admin/core/tfsacontribution/add/")
                self.assertContains(response, label)
                self.assertNotContains(response, "TfsaAccount object")
                self.assertNotContains(response, account.account_number)
