from types import SimpleNamespace
from unittest.mock import Mock

from django.contrib import admin, messages
from django.test import SimpleTestCase, TestCase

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

    def test_browser_language_sets_initial_spa_language(self):
        response = self.client.get("/", HTTP_ACCEPT_LANGUAGE="fr-CA,fr;q=0.9")
        self.assertContains(response, '<html lang="fr">')
        self.assertIn("Accept-Language", response["Vary"])

    def test_transaction_visibility_and_currency(self):
        model_admin = CreditCardTransactionAdmin(CreditCardTransaction, admin.site)
        model_admin.message_user = Mock()
        queryset = Mock()
        self.assertIn("Hidden", model_admin.visibility_badge(SimpleNamespace(is_hidden=True)))
        self.assertEqual(format_currency("1234.5"), "$1,234.50")
        for count, expected in [(1, "1 transaction hidden."), (2, "2 transactions hidden.")]:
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
        users.export_user_data(request, queryset)
        users.message_user.assert_called_with(request, "Select a single user to export their data.", level=messages.ERROR)
        cards.edit_card_label(request, queryset)
        cards.message_user.assert_called_with(request, "Enter a card label or select “Clear label”.", level=messages.ERROR)
        queryset.update.assert_not_called()


class AdminLanguageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_superuser(username="sample_admin", password=None)

    def test_django_admin_is_english_without_changing_app_language(self):
        self.client.cookies["django_language"] = "fr"
        response = self.client.get("/admin/login/", HTTP_ACCEPT_LANGUAGE="fr")
        self.assertContains(response, "Log in")
        self.client.force_login(self.staff)
        pages = [
            ("/admin/", ("FinGlass Administration", "Personal finances", "TFSA accounts", "Log out")),
            ("/admin/core/creditcardtransaction/", ("Merchant category", "Hidden transaction")),
            ("/admin/core/rrspaccount/add/", ("Account number", "Undeducted contribution", "Tax year of deduction")),
            ("/admin/accounts/user/add/", ("Username", "Staff access")),
        ]
        for path, labels in pages:
            with self.subTest(path=path):
                response = self.client.get(path, HTTP_ACCEPT_LANGUAGE="fr")
                self.assertContains(response, 'lang="en-ca"')
                for label in labels:
                    self.assertContains(response, label)
        for path in ["/", "/app-admin"]:
            self.assertContains(self.client.get(path), '<html lang="fr">')

    def test_account_selector_uses_english_label_and_record_id(self):
        account = TfsaAccount.objects.create(user=self.staff, account_name="Sample", account_number="12345678")
        self.client.force_login(self.staff)
        self.client.cookies["django_language"] = "fr"
        response = self.client.get("/admin/core/tfsacontribution/add/")
        self.assertContains(response, f"TFSA account #{account.pk}")
        self.assertNotContains(response, "TfsaAccount object")
        self.assertNotContains(response, account.account_number)
