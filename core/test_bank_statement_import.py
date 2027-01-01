from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from core.models import ChequingTransaction, CreditCardAccount, CreditCardTransaction


class BankStatementImportTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_statement_user")
        self.client.force_login(self.user)

    def upload(self, path, header, *statements, **options):
        files = [
            SimpleUploadedFile(f"synthetic_statement_{number}.csv", (header + rows).encode(), content_type="text/csv")
            for number, rows in enumerate(statements)
        ]
        response = self.client.post(f"/api/import/{path}", {"file": files, **options})
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def assert_counts(self, result, inserted, skipped):
        self.assertEqual((result["inserted"], result["skipped"]), (inserted, skipped))

    def test_manual_bank_rows_match_missing_statement_fields_once(self):
        for model, fields, path, options, header, row, other in (
            (ChequingTransaction, dict(description="Sample Cafe", amount=-10),
             "chequing/courant-csv", dict(account_label="Sample Chequing"),
             "date,transaction,description,amount,balance", "2026-01-10,WD,Sample Cafe,-10,90",
             "2026-01-10,WD,Sample Cafe,-10,80"),
            (CreditCardTransaction, dict(merchant_name="Sample Cafe", amount=10, provider="rogers_bank"),
             "credit-card/rogers-csv", dict(card_label="Sample Card"),
             "Date,Posted Date,Reference Number,Merchant Name,Amount",
             "2026-01-10,2026-01-11,REF1001,Sample Cafe,10",
             "2026-01-10,2026-01-11,REF1002,Sample Cafe,10"),
        ):
            with self.subTest(path=path):
                manual = model.objects.create(user=self.user, transaction_date="2026-01-10", **options, **fields)
                header += "\n"
                row += "\n"
                preview = self.upload(path, header, row, row, preview_only="true", **options)
                self.assertTrue(all(r["is_duplicate"] for r in preview["rows"]))
                manual.refresh_from_db()
                self.assertFalse(getattr(manual, "reference_number", None) or getattr(manual, "balance", None))
                self.assert_counts(self.upload(path, header, row, **options), 0, 1)
                self.assert_counts(self.upload(path, header, other + "\n", **options), 1, 0)
                self.assert_counts(self.upload(path, header, row, **options), 0, 1)
                self.assertEqual(model.objects.count(), 2)

    def test_chequing_matches_each_running_balance_on_overlapping_statements(self):
        path = "chequing/courant-csv"
        header = "date,transaction,description,amount,balance\n"
        first = "2026-01-10,WD,Sample Cafe,-10.00,90.00\n"
        second = "2026-01-10,WD,Sample Cafe,-10.00,80.00\n"
        third = "2026-01-10,WD,Sample Cafe,-10.00,70.00\n"
        options = {"account_label": "Synthetic Chequing"}
        self.assert_counts(self.upload(path, header, first + second, second + third, **options), 3, 1)
        self.assert_counts(self.upload(path, header, third + first + second, **options), 0, 3)
        self.assertEqual(
            list(ChequingTransaction.objects.filter(user=self.user).order_by("balance").values_list("balance", flat=True)),
            [Decimal(70), Decimal(80), Decimal(90)],
        )
        self.assert_counts(self.upload(path, header, first, account_label="Synthetic Secondary"), 1, 0)

    def test_card_rows_without_references_match_occurrences_per_statement_and_card(self):
        path = "credit-card/wealthsimple-csv"
        header = "transaction_date,post_date,type,details,amount,currency\n"
        purchase = "01/10/2026,01/11/2026,Purchase,Sample Cafe,10.00,CAD\n"
        options = {"card_label": "Synthetic Card"}
        self.assert_counts(self.upload(path, header, purchase, **options), 1, 0)
        self.assert_counts(self.upload(path, header, purchase * 2, purchase, **options), 1, 2)
        self.assert_counts(self.upload(path, header, purchase * 2, **options), 0, 2)
        self.assert_counts(self.upload(path, header, purchase, card_label="Synthetic Secondary Card"), 1, 0)
        self.assertEqual(CreditCardTransaction.objects.filter(user=self.user, card_label="Synthetic Card").count(), 2)

    def test_provider_reference_matches_despite_changed_statement_metadata(self):
        path = "credit-card/rogers-csv"
        header = "Date,Posted Date,Reference Number,Activity Type,Status,Merchant Name,Amount\n"
        initial = "2026-01-10,,REF1001,Purchase,Pending,Sample Cafe,10.00\n"
        posted = "2026-01-11,2026-01-11,REF1001,Purchase,Posted,Sample Cafe Kiosk,10.00\n"
        other = posted.replace("REF1001", "REF1002")
        options = {"card_label": "Synthetic Card", "provider": "rogers"}
        self.assert_counts(self.upload(path, header, initial * 2, **options), 1, 1)
        self.assert_counts(self.upload(path, header, posted + other, **options), 1, 1)
        second_user = get_user_model().objects.create_user(username="another_synthetic_statement_user")
        self.client.force_login(second_user)
        self.assert_counts(self.upload(path, header, posted, **options), 1, 0)

    def test_invalid_money_aborts_preview_and_all_uploaded_statements(self):
        for path, header, good, bad, field in (
            ("chequing/courant-csv", "date,transaction,description,amount,balance\n",
             "2026-01-10,WD,Sample Cafe,0,\n", "2026-01-10,WD,Sample Cafe,,90\n", "amount"),
            ("chequing/courant-csv", "date,transaction,description,amount,balance\n",
             "2026-01-10,WD,Sample Cafe,-10,90\n", "2026-01-10,WD,Sample Cafe,-10,Infinity\n", "balance"),
            ("credit-card/wealthsimple-csv", "transaction_date,post_date,type,details,amount,currency\n",
             "01/10/2026,01/11/2026,Purchase,Sample Cafe,10,CAD\n",
             "01/10/2026,01/11/2026,Purchase,Sample Cafe,NaN,CAD\n", "amount"),
            ("credit-card/rogers-csv", "Date,Merchant Name,Amount,Rewards\n",
             "2026-01-10,Sample Cafe,10,\n", "2026-01-10,Sample Cafe,10,NaN\n", "rewards"),
        ):
            for preview in ("true", "false"):
                with self.subTest(path=path, field=field, preview=preview):
                    files = [
                        SimpleUploadedFile(f"synthetic_{i}.csv", (header + rows).encode())
                        for i, rows in enumerate((good, good + bad))
                    ]
                    result = self.client.post(f"/api/import/{path}", {"file": files, "preview_only": preview})
                    self.assertEqual(result.status_code, 400, result.content)
                    self.assertIn(f"File 2, Row 3: {field}", result.json()["error"])
                    self.assertFalse(ChequingTransaction.objects.exists())
                    self.assertFalse(CreditCardTransaction.objects.exists())

    def test_statement_money_keeps_preview_numbers_and_optional_balance(self):
        path = "chequing/courant-csv"
        header = "date,transaction,description,amount,balance\n"
        rows = '2026-01-10,WD,Sample Cafe,"($1,234.567891)",\n2026-01-11,WD,Sample Cafe,0,\n'
        result = self.upload(path, header, rows, preview_only="true")
        self.assertEqual([row["amount"] for row in result["rows"]], [-1234.567891, 0])
        self.assertTrue(all(row["balance"] is None for row in result["rows"]))
        self.assertFalse(ChequingTransaction.objects.exists())
        self.assert_counts(self.upload(path, header, rows), 2, 0)
        self.assertEqual(
            list(ChequingTransaction.objects.order_by("transaction_date").values_list("amount", "balance")),
            [(Decimal("-1234.567891"), None), (Decimal(0), None)],
        )

    def test_explicit_card_provider_must_match_recognized_headers(self):
        statement = b"transaction_date,post_date,type,details,amount\n2026-01-10,,Purchase,Sample Cafe,8.00\n"
        for provider, status in (("rogers", 400), ("auto", 200)):
            with self.subTest(provider=provider):
                result = self.client.post(
                    "/api/import/credit-card/rogers-csv",
                    {"file": SimpleUploadedFile("synthetic.csv", statement), "provider": provider, "preview_only": "true"},
                )
                self.assertEqual(result.status_code, status, result.content)
                if status == 200:
                    self.assertEqual(result.json()["rows"][0]["provider"], "wealthsimple")
                else:
                    self.assertIn("different credit card provider", result.json()["error"])
        self.assertFalse(CreditCardTransaction.objects.exists())

    def test_invalid_dates_fail_before_preview_or_save(self):
        cases = (
            ("chequing/courant-csv", "date,amount\n2026-02-30,10\n", "transaction date"),
            ("chequing/courant-csv", "date,amount\n,10\n", "transaction date"),
            ("credit-card/wealthsimple-csv", "transaction_date,post_date,type,details,amount\n"
             "2026-01-10,not-a-date,Purchase,Sample Cafe,10\n", "posted date"),
        )
        for path, body, field in cases:
            for preview in ("true", "false"):
                with self.subTest(path=path, field=field, preview=preview):
                    result = self.client.post(
                        f"/api/import/{path}",
                        {"file": SimpleUploadedFile("synthetic.csv", body.encode()), "preview_only": preview},
                    )
                    self.assertEqual(result.status_code, 400, result.content)
                    self.assertIn(f"File 1, Row 2: {field}", result.json()["error"])
        self.assertFalse(ChequingTransaction.objects.exists())
        self.assertFalse(CreditCardTransaction.objects.exists())

    def test_bank_statement_encodings_are_detected_or_reported(self):
        body = "date,description,amount\n2026-01-10,Sample Café,10\n"
        for encoding in ("utf-8-sig", "utf-16", "latin-1"):
            with self.subTest(encoding=encoding):
                result = self.client.post(
                    "/api/import/chequing/courant-csv",
                    {"file": SimpleUploadedFile("synthetic.csv", body.encode(encoding)), "preview_only": "true"},
                )
                if encoding == "latin-1":
                    self.assertEqual(result.status_code, 400, result.content)
                    self.assertIn("File 1, CSV must be encoded", result.json()["error"])
                else:
                    self.assertEqual(result.status_code, 200, result.content)
                    self.assertEqual(result.json()["rows"][0]["description"], "Sample Café")

    def test_malformed_csv_is_rejected(self):
        cases = (
            ("date,time\n2026-01-10,10\n", "requires transaction date and amount"),
            ("date,amount,Amount\n2026-01-10,10,20\n", "duplicate column names"),
            ("date,amount\n2026-01-10,10,unexpected\n", "Row 2: CSV contains more values than columns"),
            ('date,amount,description\n2026-01-10,10,"unclosed\n', "malformed CSV"),
        )
        for body, error in cases:
            with self.subTest(error=error):
                result = self.client.post(
                    "/api/import/chequing/courant-csv", {"file": SimpleUploadedFile("synthetic.csv", body.encode())},
                )
                self.assertEqual(result.status_code, 400, result.content)
                self.assertIn(error, result.json()["error"])
        self.assertFalse(ChequingTransaction.objects.exists())

    def test_provider_conflicts_are_rejected_for_both_preview_and_import(self):
        path = "/api/import/credit-card/rogers-csv"
        rogers = b"Date,Merchant Name,Amount\n2026-01-10,Sample Cafe,10\n"
        wealthsimple = b"transaction_date,type,details,amount\n2026-01-10,Purchase,Sample Cafe,10\n"
        CreditCardAccount.objects.create(user=self.user, provider="rogers_bank", label="Synthetic Existing Card")
        for label, statements in (
            ("Synthetic Existing Card", [wealthsimple]),
            ("Synthetic New Card", [rogers, wealthsimple]),
        ):
            for preview in ("true", "false"):
                with self.subTest(label=label, preview=preview):
                    result = self.client.post(path, {
                        "card_label": label, "provider": "auto", "preview_only": preview,
                        "file": [SimpleUploadedFile(f"synthetic_{i}.csv", data) for i, data in enumerate(statements)],
                    })
                    self.assertEqual(result.status_code, 400, result.content)
                    self.assertIn("different provider", result.json()["error"])
        self.assertEqual(CreditCardAccount.objects.count(), 1)
        self.assertFalse(CreditCardTransaction.objects.exists())

    def test_preview_distinguishes_saved_rows_from_overlap_without_losing_repeats(self):
        for path, header, row in (
            ("chequing/courant-csv", "date,transaction,description,amount,balance\n",
             "2026-01-10,WD,Sample Cafe,-10,90\n"),
            ("credit-card/wealthsimple-csv", "transaction_date,post_date,type,details,amount,currency\n",
             "01/10/2026,01/11/2026,Purchase,Sample Cafe,10,CAD\n"),
        ):
            with self.subTest(path=path):
                self.upload(path, header, row)
                preview = self.upload(path, header, row * 2, row * 2, preview_only="true")
                self.assertEqual([r["duplicate_reason"] for r in preview["rows"]], [
                    "already_in_ledger", "", "already_in_ledger", "duplicate_in_upload",
                ])
                self.assertEqual([r["is_duplicate"] for r in preview["rows"]], [True, False, True, True])
                self.assert_counts(self.upload(path, header, row * 2, row * 2), 1, 3)

    def test_provider_reference_preview_flags_repeat_in_single_file(self):
        path = "credit-card/rogers-csv"
        header = "Date,Reference Number,Merchant Name,Amount\n"
        row = "2026-01-10,REF1001,Sample Cafe,10.00\n"
        preview = self.upload(path, header, row * 2, preview_only="true")
        self.assertEqual([r["duplicate_reason"] for r in preview["rows"]], ["", "duplicate_in_upload"])
        self.assertFalse(CreditCardAccount.objects.exists())
        self.assert_counts(self.upload(path, header, row * 2), 1, 1)
