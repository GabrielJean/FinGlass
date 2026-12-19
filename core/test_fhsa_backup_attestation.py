from io import BytesIO
from zipfile import ZipFile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from core.models import FhsaAccount, FhsaContribution


class FhsaBackupAttestationTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_attestation", password="synthetic")
        self.client.force_login(self.user)
        self.account = FhsaAccount.objects.create(user=self.user, account_name="Synthetic FHSA")
        FhsaContribution.objects.create(
            user=self.user, fhsa_account=self.account, contribution_date="2024-01-01",
            contribution_type="Deposit", amount=100, contribution_source="contribution",
        )
        response = self.client.put(
            "/api/fhsa/opening-balance",
            {"opening_balance": 0, "base_year": 2024, "history_complete": True},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(self.client.get("/api/fhsa/opening-balance").json()["history_complete_attested"])
        self.assertFalse(self.client.get("/api/fhsa/summary").json()["room_calculation_uncertain"])

    def restore(self, archive, clear_existing):
        return self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("synthetic.zip", archive, content_type="application/zip"),
            "clear_existing": "true" if clear_existing else "false",
        })

    def assert_unattested_and_blocked(self):
        self.assertFalse(self.client.get("/api/fhsa/opening-balance").json()["history_complete_attested"])
        summary = self.client.get("/api/fhsa/summary").json()
        self.assertTrue(summary["room_calculation_uncertain"])
        self.assertIsNone(summary["total_remaining"])
        account = FhsaAccount.objects.get(user=self.user, account_name="Synthetic FHSA")
        response = self.client.post("/api/fhsa/contributions", {
            "fhsa_account_id": account.id, "contribution_date": "2024-02-01", "amount": 100,
        }, content_type="application/json")
        self.assertEqual(response.status_code, 400, response.content)

    def test_full_replace_round_trip_requires_reconciliation(self):
        exported = self.client.get("/api/export/all")
        self.assertEqual(exported.status_code, 200)
        with ZipFile(BytesIO(exported.content)) as archive:
            settings_name = next(name for name in archive.namelist() if name.startswith("fhsa_settings_"))
            self.assertNotIn(b"fhsa_history_complete_snapshot", archive.read(settings_name))
        response = self.restore(exported.content, clear_existing=True)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 1)
        self.assert_unattested_and_blocked()
        response = self.client.put(
            "/api/fhsa/opening-balance",
            {"opening_balance": 0, "base_year": 2024, "history_complete": True},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(self.client.get("/api/fhsa/summary").json()["room_calculation_uncertain"])

    def test_unchanged_merge_preserves_valid_attestation(self):
        exported = self.client.get("/api/export/all")
        self.assertEqual(exported.status_code, 200)
        response = self.restore(exported.content, clear_existing=False)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 1)
        self.assertTrue(self.client.get("/api/fhsa/opening-balance").json()["history_complete_attested"])
        self.assertFalse(self.client.get("/api/fhsa/summary").json()["room_calculation_uncertain"])

    def test_legacy_merge_that_changes_history_invalidates_attestation(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_legacy.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type\n"
                "Synthetic FHSA,2024-01-02,50,Deposit\n"
            ))
        response = self.restore(buffer.getvalue(), clear_existing=False)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)
        self.assert_unattested_and_blocked()
        # A completeness statement cannot classify the legacy deposit's unknown source.
        response = self.client.put(
            "/api/fhsa/opening-balance",
            {"opening_balance": 0, "base_year": 2024, "history_complete": True},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        summary = self.client.get("/api/fhsa/summary").json()
        self.assertTrue(summary["room_calculation_uncertain"])
        self.assertIsNone(summary["total_remaining"])

    def test_invalid_replacement_preserves_attested_history(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_invalid.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type\n"
                "Synthetic FHSA,not-a-date,50,Deposit\n"
            ))
        response = self.restore(buffer.getvalue(), clear_existing=True)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 1)
        self.assertTrue(self.client.get("/api/fhsa/opening-balance").json()["history_complete_attested"])
        self.assertFalse(self.client.get("/api/fhsa/summary").json()["room_calculation_uncertain"])
