from decimal import Decimal
from io import BytesIO

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from openpyxl import Workbook

from core.models import FhsaAccount, Paycheck, RrspAccount, TfsaAccount
from core.services.paycheck_import_service import COLUMNS


class WizardPreviewTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_wizard_user")
        self.client.force_login(self.user)

    def upload_registered(self, kind, rows, **options):
        content = "date,account,type,amount,year,destination_account\n" + rows
        return self.client.post(f"/api/{kind}/import-csv", {
            "file": SimpleUploadedFile("synthetic_registered.csv", content.encode()),
            **options,
        })

    def assert_read_only(self, queries):
        writes = [
            query["sql"].split(maxsplit=1)[0]
            for query in queries
            if query["sql"].split(maxsplit=1)[0].upper() in {"INSERT", "UPDATE", "DELETE"}
        ]
        self.assertEqual(writes, [])

    def test_registered_preview_includes_transactions_and_setup_without_writing(self):
        for kind, account_model in (("tfsa", TfsaAccount), ("rrsp", RrspAccount), ("fhsa", FhsaAccount)):
            with self.subTest(kind=kind):
                account = account_model.objects.create(user=self.user, account_name="Synthetic Existing")
                account.contributions.create(
                    user=self.user, contribution_date="2024-01-03", contribution_type="Deposit", amount=100,
                )
                content = (
                    "2024-01-01,Synthetic New,Transfer,25,,Synthetic Destination\n"
                    ",,OpeningBalance,0,2024,\n"
                )
                if kind != "fhsa":
                    content += ",,AnnualLimit,8000,2025,\n"

                with CaptureQueriesContext(connection) as queries:
                    response = self.upload_registered(kind, content, preview_only="true")

                self.assertEqual(response.status_code, 200, response.content)
                self.assert_read_only(queries)
                result = response.json()
                rows = result["rows"]
                self.assertEqual(result["imported"], 0)
                self.assertEqual(result["parsed"], 2 if kind == "fhsa" else 3)
                self.assertEqual(result["parsed"], len(rows))
                self.assertEqual(rows[0]["contribution_date"], "2024-01-01")
                self.assertEqual(rows[0]["contribution_type"], "Transfer")
                self.assertEqual(rows[0]["account_name"], "Synthetic New")
                self.assertEqual(rows[0]["destination_account_name"], "Synthetic Destination")
                self.assertEqual(Decimal(str(rows[0]["amount"])), 25)
                self.assertEqual(rows[1], {
                    "contribution_type": "OpeningBalance", "year": 2024, "amount": 0,
                    "is_duplicate": False, "duplicate_reason": "",
                })
                if kind != "fhsa":
                    self.assertEqual(rows[2], {
                        "contribution_type": "AnnualLimit", "year": 2025, "amount": 8000,
                        "is_duplicate": False, "duplicate_reason": "",
                    })
                self.assertEqual(list(account_model.objects.filter(user=self.user)), [account])
                self.assertEqual(account.contributions.count(), 1)

                unconfirmed = self.upload_registered(kind, content, preview_only="false")
                self.assertEqual(unconfirmed.status_code, 400)
                self.assertIn("overwrite confirmation", unconfirmed.json()["error"])
                self.assertEqual(account.contributions.count(), 1)

    def test_registered_preview_validates_rows_before_returning(self):
        for kind in ("tfsa", "rrsp", "fhsa"):
            for row, error in (
                ("2024-01-01,Synthetic New,Deposit,NaN,,\n", "amount"),
                ("2024-01-01,Synthetic New,Transfer,25,,Synthetic New\n", "must be different"),
            ):
                with self.subTest(kind=kind, error=error):
                    response = self.upload_registered(kind, row, preview_only="true")
                    self.assertEqual(response.status_code, 400, response.content)
                    self.assertIn(error, response.json()["error"])

    def test_registered_preview_accepts_setup_without_transactions(self):
        for kind in ("tfsa", "rrsp", "fhsa"):
            with self.subTest(kind=kind):
                response = self.upload_registered(kind, ",,OpeningBalance,0,2024,\n", preview_only="true")
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.json(), {
                    "rows": [{
                        "contribution_type": "OpeningBalance", "year": 2024, "amount": 0,
                        "is_duplicate": False, "duplicate_reason": "",
                    }],
                    "parsed": 1,
                    "imported": 0,
                })

    def test_registered_duplicate_flags_match_replacement_commit(self):
        content = (
            "2024-01-01,Synthetic A,Deposit,100,,\n"
            "2024-01-01,Synthetic A,Transfer,25,,Synthetic B\n"
            "2024-01-01,Synthetic A,Deposit,100.000001,,\n"
            "2024-01-01,Synthetic A,Transfer,25,,Synthetic B\n"
            "2024-01-01,Synthetic A,Deposit,100.000002,,\n"
            "2024-01-01,Synthetic B,Deposit,100,,\n"
        )
        overwrite = {"overwrite_mode": "replace_all", "overwrite_confirm": "REPLACE"}
        for kind in ("tfsa", "rrsp", "fhsa"):
            with self.subTest(kind=kind):
                first = self.upload_registered(kind, content, **overwrite)
                self.assertEqual(first.status_code, 200, first.content)

                preview = self.upload_registered(kind, content, preview_only="true").json()
                expected = [False, False, kind != "fhsa", kind != "fhsa", False, False]
                self.assertEqual([row["is_duplicate"] for row in preview["rows"]], expected)
                self.assertEqual([bool(row["duplicate_reason"]) for row in preview["rows"]], expected)
                commit = self.upload_registered(kind, content, **overwrite)
                self.assertEqual(commit.status_code, 200, commit.content)
                self.assertEqual(commit.json()["skipped"], sum(expected))

    def test_paycheck_preview_uses_workbook_parser_without_writing(self):
        def workbook_upload(cheque_number, net=1500):
            workbook = Workbook()
            workbook.active.append([label for label, _ in COLUMNS])
            workbook.active.append([
                "2026-02-18", "Sample period", cheque_number, "Basic Pay",
                "DEMO", "Sample Department", 2000, 400, 100, net,
            ])
            contents = BytesIO()
            workbook.save(contents)
            workbook.close()
            return SimpleUploadedFile("synthetic_pay.xlsx", contents.getvalue())

        with CaptureQueriesContext(connection) as queries:
            response = self.client.post("/api/import/paychecks", {
                "file": [workbook_upload("00000001"), workbook_upload("00000002")],
                "preview_only": "true",
            })

        self.assertEqual(response.status_code, 200, response.content)
        self.assert_read_only(queries)
        result = response.json()
        self.assertEqual((result["parsed"], result["imported"]), (2, 0))
        self.assertEqual([row["cheque_number"] for row in result["rows"]], ["00000001", "00000002"])
        self.assertEqual(result["rows"][0]["location"], "File 1: Worksheet 1, row 2")
        self.assertEqual(result["rows"][0]["pay_date"], "2026-02-18")
        self.assertEqual(Decimal(result["rows"][0]["net"]), 1500)
        self.assertFalse(Paycheck.objects.filter(user=self.user).exists())

        saved = self.client.post("/api/import/paychecks", {"file": workbook_upload("00000001")})
        self.assertEqual(saved.json(), {"imported": 1, "skipped": 0})

        response = self.client.post("/api/import/paychecks", {
            "file": [
                workbook_upload("00000001"),
                workbook_upload("00000002"),
                workbook_upload("00000002"),
                workbook_upload("00000001", net=1600),
                workbook_upload("00000002", net=1600),
            ],
            "preview_only": "true",
        })
        self.assertEqual(response.status_code, 200, response.content)
        rows = response.json()["rows"]
        self.assertEqual([row["is_duplicate"] for row in rows], [True, False, True, False, False])
        self.assertEqual([bool(row["conflict_reason"]) for row in rows], [False, False, False, True, True])
        self.assertEqual(rows[0]["duplicate_reason"], "already_in_ledger")
        self.assertEqual(rows[2]["duplicate_reason"], "duplicate_in_upload")
        self.assertEqual(Paycheck.objects.filter(user=self.user).count(), 1)
