import csv
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.models import AppSetting, FhsaAccount, FhsaContribution, RrspAccount, RrspContribution, TfsaAccount, TfsaContribution


class WealthsimpleRegisteredImportTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="sample_importer")
        self.client.force_login(self.user)

    def activity(self, account_type, *, suffix="001", amount="50.00", activity="MoneyMovement",
                 subtype="EFT", description="Deposit", currency="CAD", day="2024-05-14", name=None):
        return (
            day, "12:00:00", day, f"ACT_{account_type}_{suffix}", name or f"Sample {account_type}", account_type,
            activity, subtype, description, "", "", "", currency, "", "", "", amount,
        )

    def upload(self, rows, *, account_type=None, **options):
        text = StringIO(newline="")
        writer = csv.writer(text, quoting=csv.QUOTE_ALL)
        writer.writerow((
            "effective_date", "effective_time", "settlement_date", "account_id", "account_name", "account_type",
            "activity_type", "activity_sub_type", "description", "direction", "symbol", "name", "currency",
            "quantity", "unit_price", "commission", "net_cash_amount",
        ))
        writer.writerows(rows)
        url = f"/api/{account_type}/import-csv" if account_type else "/api/import/wealthsimple-registered"
        return self.client.post(url, {
            "file": SimpleUploadedFile("sample-activity.csv", text.getvalue().encode("utf-8-sig")),
            **options,
        })

    def test_manual_contributions_match_settlement_date_once_and_keep_notes(self):
        rows = []
        for kind, model in (("TFSA", TfsaAccount), ("RRSP", RrspAccount), ("FHSA", FhsaAccount)):
            account = model.objects.create(user=self.user, account_name=f"Sample {kind}")
            account.contributions.create(user=self.user, contribution_date="2024-05-15",
                                         amount=50, contribution_type="Deposit", memo="Personal note")
            row = list(self.activity(kind))
            row[2] = "2024-05-15"
            rows.append(row)
        for language in ("en-ca", "fr"):
            self.client.cookies["django_language"] = language
            preview = self.upload(rows, preview_only="true").json()
            self.assertEqual(preview["skipped"], 3)
        self.assertEqual(self.upload(rows, overwrite_mode="append").json()["inserted"], 0)
        preview = self.upload([rows[0], self.activity("TFSA", day="2024-05-15")], preview_only="true").json()
        self.assertEqual([row["is_duplicate"] for row in preview["rows"]], [False, True])
        self.assertEqual(TfsaContribution.objects.get().memo, "Personal note")

    def test_mixed_statement_preview_and_append_import_only_room_activity(self):
        user = self.user
        settings = AppSetting.objects.create(user=user, key="tfsa_opening_balance", value="1500")
        existing = TfsaAccount.objects.create(user=user, account_name="Sample TFSA", opening_balance=123)
        existing.contributions.create(user=user, contribution_date="2024-03-01", amount=42, contribution_type="Deposit")
        other_user = get_user_model().objects.create_user(username="sample_other_importer")
        other_account = TfsaAccount.objects.create(
            user=other_user, account_name="Sample TFSA", account_number="ACT_TFSA_001",
        )
        other_account.contributions.create(
            user=other_user, contribution_date="2024-05-14", amount=50, contribution_type="Deposit",
        )
        rows = [
            self.activity("TFSA"),
            self.activity("TFSA", amount="-20", description="Withdrawal"),
            self.activity("RRSP", description="Deposit, electronic funds"),
            self.activity("FHSA"),
            self.activity("FHSA", amount="-25", description="Withdrawal"),
            self.activity("RRSP", activity="Trade", subtype="Buy"),
            self.activity("FHSA", activity="Dividend"),
            self.activity("TFSA", activity="Interest"),
            self.activity("RRSP", description="Transfer from another institution"),
            self.activity("TFSA", currency="USD"),
            self.activity("NONREG"),
        ]
        with CaptureQueriesContext(connection) as queries:
            preview = self.upload(rows, preview_only="true")
        self.assertEqual(preview.status_code, 200, preview.content)
        self.assertFalse(any(query["sql"].startswith(("INSERT ", "UPDATE ", "DELETE ")) for query in queries))
        data = preview.json()
        self.assertEqual(data["import_mode"], "append")
        self.assertEqual(data["skipped_activity"], 3)
        self.assertEqual(data["unclassified_activity"], 2)
        self.assertEqual(data["ignored_other_accounts"], 1)
        self.assertEqual(data["review_withdrawals"], 1)
        self.assertEqual([row["contribution_type"] for row in data["rows"]], [
            "Deposit", "Withdrawal", "Deposit", "Deposit", "Withdrawal",
        ])
        self.assertTrue(all("identifier" not in row and "account_id" not in row for row in data["rows"]))

        self.assertEqual(self.upload(rows, overwrite_mode="replace_all", overwrite_confirm="REPLACE").status_code, 400)
        result = self.upload(rows, overwrite_mode="append")
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()["inserted"], 5)
        self.assertEqual(TfsaAccount.objects.filter(user=user).get().pk, existing.pk)
        existing.refresh_from_db()
        settings.refresh_from_db()
        self.assertEqual(existing.account_number, "ACT_TFSA_001")
        self.assertEqual(existing.opening_balance, 123)
        self.assertEqual(settings.value, "1500")
        self.assertEqual(existing.contributions.count(), 3)
        self.assertEqual(other_account.contributions.count(), 1)
        self.assertEqual(RrspContribution.objects.filter(user=user).count(), 1)
        self.assertEqual(FhsaContribution.objects.get(user=user, contribution_type="Deposit").contribution_source, "contribution")
        self.assertEqual(FhsaContribution.objects.get(user=user, contribution_type="Withdrawal").withdrawal_classification, "")

        repeated = self.upload(rows, preview_only="true").json()
        self.assertTrue(all(row["is_duplicate"] for row in repeated["rows"]))
        self.assertEqual(self.upload(rows, overwrite_mode="append").json()["inserted"], 0)

    def test_selected_account_type_and_multiple_statement_runs_preserve_occurrences(self):
        tfsa = self.activity("TFSA")
        other_tfsa = self.activity("TFSA", suffix="002")
        rrsp = self.activity("RRSP")

        response = self.upload([tfsa, tfsa, other_tfsa, rrsp], account_type="tfsa", overwrite_mode="append")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["inserted"], 3)
        self.assertEqual(response.json()["ignored_other_accounts"], 1)
        self.assertEqual(TfsaAccount.objects.filter(user=self.user).count(), 2)
        self.assertFalse(RrspContribution.objects.exists())

        repeated = self.upload([tfsa, tfsa, tfsa], account_type="tfsa", overwrite_mode="append")
        self.assertEqual(repeated.json()["inserted"], 1)
        self.assertEqual(repeated.json()["skipped"], 2)
        self.assertEqual(TfsaContribution.objects.filter(tfsa_account__account_number="ACT_TFSA_001").count(), 3)

        rrsp_only = self.upload([rrsp], account_type="rrsp", overwrite_mode="append")
        self.assertEqual(rrsp_only.json()["inserted"], 1)

    def test_mixed_commit_rolls_back_when_fhsa_window_does_not_allow_a_new_deposit(self):
        fhsa = FhsaAccount.objects.create(user=self.user, account_name="Sample FHSA")
        fhsa.contributions.create(
            user=self.user, contribution_date="2024-04-01", contribution_type="Withdrawal",
            amount=10, is_qualifying_withdrawal=True, withdrawal_classification="qualifying",
        )
        rows = [self.activity("TFSA"), self.activity("FHSA")]
        for options in ({"preview_only": "true"}, {"overwrite_mode": "append"}):
            result = self.upload(rows, **options)
            self.assertEqual(result.status_code, 400, result.content)
            self.assertIn("qualifying withdrawal", result.json()["error"])
            self.assertFalse(TfsaAccount.objects.exists())
            self.assertEqual(fhsa.contributions.count(), 1)
