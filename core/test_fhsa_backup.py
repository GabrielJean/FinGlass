import csv
from io import BytesIO, StringIO
from zipfile import ZipFile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from core.models import AppSetting, FhsaAccount, FhsaContribution


class FhsaBackupTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_backup", password="synthetic_password")
        self.client.force_login(self.user)
        self.account = FhsaAccount.objects.create(user=self.user, account_name="Synthetic FHSA")

    def test_holdings_row_missing_symbol_column_is_rejected(self):
        buffer = BytesIO()
        with ZipFile(buffer, 'w') as archive:
            archive.writestr('holdings_test.csv', 'As Of,Account Number,Symbol\n2024-01-01,A\n')
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('backup.zip', buffer.getvalue()), 'clear_existing': 'true',
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('Invalid row 2', response.json()['error'])
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_full_archive_round_trip_preserves_blank_holding_symbol(self):
        from core.models import HoldingSnapshot
        for symbol in ('ABC', ''):
            HoldingSnapshot.objects.create(user=self.user, as_of='2024-01-01', account_name='Synthetic',
                account_number='A', symbol=symbol, quantity=1, market_price=1,
                book_value_cad=1, market_value=1, unrealized_return=0)
        archive = self.client.get('/api/export/all').content
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('backup.zip', archive), 'clear_existing': 'true',
        })
        self.assertEqual(response.status_code, 200, response.content)
        self.assertCountEqual(HoldingSnapshot.objects.filter(user=self.user).values_list('symbol', flat=True), ['', 'ABC'])

    def test_full_archive_round_trip_preserves_classifications_and_sources(self):
        examples = [
            ("Deposit", "", "contribution", "", False),
            ("Deposit", "", "rrsp", "", False),
            ("Withdrawal", "taxable", "", "", False),
            ("Withdrawal", "qualifying", "", "", True),
            ("Withdrawal", "designated", "", "withdrawal", False),
            ("Withdrawal", "designated", "", "transfer", False),
        ]
        for index, (kind, classification, source, designated, qualifying) in enumerate(examples, 1):
            FhsaContribution.objects.create(
                user=self.user, fhsa_account=self.account, contribution_date=f"2024-01-{index:02}",
                amount=index * 100, contribution_type=kind, withdrawal_classification=classification,
                contribution_source=source, designated_type=designated, is_qualifying_withdrawal=qualifying,
                memo=f"Synthetic entry {index}",
            )
        exported = self.client.get("/api/export/all")
        self.assertEqual(exported.status_code, 200)
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("synthetic.zip", exported.content, content_type="application/zip"),
            "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["summary"]["fhsa"], {"inserted": 6, "updated": 0, "errors": []})
        actual = list(FhsaContribution.objects.filter(user=self.user).order_by("contribution_date").values_list(
            "contribution_type", "withdrawal_classification", "contribution_source", "designated_type", "is_qualifying_withdrawal"
        ))
        self.assertEqual(actual, examples)

    def test_legacy_merge_matching_classified_transaction_fails_without_duplication(self):
        entry = FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
            contribution_date='2024-01-01', amount=100, contribution_type='Deposit', contribution_source='contribution')
        buffer = BytesIO()
        with ZipFile(buffer, 'w') as archive:
            archive.writestr('fhsa_contributions_legacy.csv',
                'Account Name,Contribution Date,Amount,Contribution Type,Memo\n'
                'Synthetic FHSA,2024-01-01,100,Deposit,\n')
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('legacy.zip', buffer.getvalue()),
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(list(FhsaContribution.objects.filter(user=self.user).values_list('id', 'contribution_source')),
                         [(entry.pk, 'contribution')])

    def test_legacy_archive_missing_new_columns_uses_unknown_defaults(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_legacy.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type,Is Qualifying Withdrawal,Memo\n"
                "Synthetic FHSA,2024-01-01,500,Withdrawal,True,Synthetic legacy entry\n"
                "Synthetic FHSA,2024-01-02,100,Deposit,False,Synthetic legacy deposit\n"
            ))
        response = self.client.post("/api/import/backup", {
            "file": SimpleUploadedFile("legacy.zip", buffer.getvalue(), content_type="application/zip"),
        })
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["summary"]["fhsa"], {"inserted": 2, "updated": 0, "errors": []})
        entries = list(FhsaContribution.objects.filter(user=self.user).order_by("contribution_date"))
        self.assertTrue(entries[0].is_qualifying_withdrawal)
        self.assertFalse(entries[1].is_qualifying_withdrawal)
        for entry in entries:
            self.assertEqual((entry.withdrawal_classification, entry.contribution_source, entry.designated_type), ("", "", ""))

    def test_invalid_archive_does_not_clear_existing_data(self):
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("invalid.zip", b"not a zip"), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 400)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_invalid_fhsa_type_and_classifications_roll_back_restore(self):
        cases = [
            ('0', 'Deposit', 'False', '', '', ''),
            ('100', 'Bogus', 'False', '', '', ''),
            ('100', 'Deposit', 'True', '', '', ''),
            ('100', 'Deposit', 'False', 'taxable', '', ''),
            ('100', 'Withdrawal', 'False', 'wrong', '', ''),
            ('100', 'Withdrawal', 'False', 'taxable', 'rrsp', ''),
            ('100', 'Withdrawal', 'False', 'designated', '', ''),
            ('100', 'Withdrawal', 'False', 'taxable', '', 'transfer'),
            ('100', 'Withdrawal', 'True', 'taxable', '', ''),
            ('100', 'Withdrawal', 'False', 'qualifying', '', ''),
        ]
        for amount, kind, qualifying, classification, source, designated in cases:
            with self.subTest(case=(amount, kind, qualifying, classification, source, designated)):
                buffer = BytesIO()
                with ZipFile(buffer, 'w') as archive:
                    archive.writestr('fhsa_contributions_test.csv',
                        'Account Name,Contribution Date,Amount,Contribution Type,Is Qualifying Withdrawal,Withdrawal Classification,Contribution Source,Designated Type\n'
                        f'New FHSA,2024-01-01,{amount},{kind},{qualifying},{classification},{source},{designated}\n')
                response = self.client.post('/api/import/full-backup', {
                    'file': SimpleUploadedFile('test.zip', buffer.getvalue()), 'clear_existing': 'true',
                })
                self.assertEqual(response.status_code, 400, response.content)
                self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())
                self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_unrepresentable_amount_rolls_back_replacement(self):
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
            contribution_date='2024-01-01', amount=500, contribution_type='Deposit')
        for amount in ('0.0000004', '1.0000004', '100000000000000'):
            with self.subTest(amount=amount):
                buffer = BytesIO()
                with ZipFile(buffer, 'w') as archive:
                    archive.writestr('fhsa_contributions_test.csv',
                        'Account Name,Contribution Date,Amount,Contribution Type\n'
                        f'New FHSA,2024-01-01,{amount},Deposit\n')
                response = self.client.post('/api/import/full-backup', {
                    'file': SimpleUploadedFile('test.zip', buffer.getvalue()), 'clear_existing': 'true',
                })
                self.assertEqual(response.status_code, 400, response.content)
                self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())
                self.assertEqual(list(FhsaContribution.objects.filter(user=self.user).values_list('amount', flat=True)), [500])

    def test_negative_amount_rolls_back_replacement(self):
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
            contribution_date="2024-01-01", amount=500, contribution_type="Deposit")
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_test.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type\n"
                "New FHSA,2024-01-01,100,Deposit\n"
                "New FHSA,2024-01-02,-100,Deposit\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("test.zip", buffer.getvalue()), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())
        self.assertEqual(list(FhsaContribution.objects.filter(user=self.user).values_list("amount", flat=True)), [500])

    def test_invalid_row_rolls_back_clear_and_prior_rows(self):
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
            contribution_date="2024-01-01", amount=500, contribution_type="Deposit")
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_test.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type\n"
                "New FHSA,2024-01-01,100,Deposit\n"
                "New FHSA,bad-date,200,Deposit\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("test.zip", buffer.getvalue()), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())
        self.assertEqual(list(FhsaContribution.objects.filter(user=self.user).values_list("amount", flat=True)), [500])

    def test_unrecognized_or_malformed_archive_does_not_clear(self):
        for filename, contents in [("other.txt", "hello"), ("fhsa_contributions_test.csv", "nonsense\n")]:
            buffer = BytesIO()
            with ZipFile(buffer, "w") as archive:
                archive.writestr(filename, contents)
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("test.zip", buffer.getvalue()), "clear_existing": "true",
            })
            self.assertEqual(response.status_code, 400, response.content)
            self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_full_backup_round_trip_restores_empty_accounts_and_room_settings(self):
        self.account.account_number = "SYNTH-1"
        self.account.opening_balance = 123
        self.account.save()
        for key, value in [("fhsa_opening_balance", "1200"), ("fhsa_opening_balance_base_year", "2023")]:
            AppSetting.objects.create(user=self.user, key=key, value=value)
        archive = self.client.get("/api/export/all").content
        self.account.delete()
        AppSetting.objects.filter(user=self.user, key__startswith="fhsa_").delete()
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", archive), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 200, response.content)
        account = FhsaAccount.objects.get(user=self.user, account_name="Synthetic FHSA")
        self.assertEqual((account.account_number, account.opening_balance), ("SYNTH-1", 123))
        self.assertEqual(dict(AppSetting.objects.filter(user=self.user, key__startswith="fhsa_").values_list("key", "value")),
            {"fhsa_opening_balance": "1200", "fhsa_opening_balance_base_year": "2023"})

    def test_backup_merge_preserves_blank_memo_multiplicity(self):
        for _ in range(2):
            FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
                contribution_date="2024-01-01", amount=100, contribution_type="Deposit", memo="")
        archive = self.client.get("/api/export/all").content
        for _ in range(2):
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("backup.zip", archive), "clear_existing": "false",
            })
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)

    def test_merge_twice_preserves_duplicate_multiplicity(self):
        for _ in range(2):
            FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
                contribution_date="2024-01-01", amount=100, contribution_type="Deposit")
        archive = self.client.get("/api/export/all").content
        for _ in range(2):
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("backup.zip", archive), "clear_existing": "false",
            })
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)

    def test_partial_archive_clear_preserves_unrepresented_data(self):
        from core.models import NetWorthHistory, TfsaAccount, TfsaAnnualLimit
        net = NetWorthHistory.objects.create(user=self.user, entry_date="2024-01-01", amount=400)
        tfsa = TfsaAccount.objects.create(user=self.user, account_name="Synthetic TFSA", opening_balance=321)
        limit = TfsaAnnualLimit.objects.create(user=self.user, year=2024, annual_limit=7000)
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_legacy.csv", "Account Name,Contribution Date,Amount,Contribution Type\n")
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(NetWorthHistory.objects.filter(pk=net.pk).exists())
        self.assertTrue(TfsaAccount.objects.filter(pk=tfsa.pk, opening_balance=321).exists())
        self.assertTrue(TfsaAnnualLimit.objects.filter(pk=limit.pk).exists())
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_merge_conflicting_room_settings_fails_without_mutation(self):
        for key, value in [('fhsa_opening_balance', '100'), ('fhsa_opening_balance_base_year', '2023')]:
            AppSetting.objects.create(user=self.user, key=key, value=value)
        for key, value in [('fhsa_opening_balance', '900'), ('fhsa_opening_balance_base_year', '2024')]:
            with self.subTest(key=key):
                buffer = BytesIO()
                with ZipFile(buffer, 'w') as archive:
                    archive.writestr('fhsa_settings_test.csv', f'Key,Value\n{key},{value}\n')
                response = self.client.post('/api/import/full-backup', {
                    'file': SimpleUploadedFile('backup.zip', buffer.getvalue()),
                })
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(dict(AppSetting.objects.filter(user=self.user).values_list('key', 'value')),
                    {'fhsa_opening_balance': '100', 'fhsa_opening_balance_base_year': '2023'})

    def test_invalid_boolean_rolls_back_settings_and_rows_on_merge(self):
        AppSetting.objects.create(user=self.user, key="fhsa_opening_balance", value="100")
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_settings_test.csv", "Key,Value\nfhsa_opening_balance,200\n")
            archive.writestr("fhsa_contributions_test.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type,Is Qualifying Withdrawal\n"
                "Synthetic FHSA,2024-01-01,100,Withdrawal,invalid\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()),
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(AppSetting.objects.get(user=self.user, key="fhsa_opening_balance").value, "100")
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_account_metadata_conflict_in_merge_rolls_back(self):
        self.account.account_number = "SYNTH-1"
        self.account.save()
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_accounts_test.csv", (
                "Account Name,Account Number,Opening Balance\nSynthetic FHSA,SYNTH-2,123\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()),
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.account.refresh_from_db()
        self.assertEqual((self.account.account_number, self.account.opening_balance), ("SYNTH-1", 0))

    def test_utf8_bom_legacy_contribution_is_imported(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_legacy.csv", (
                "\ufeffAccount Name,Contribution Date,Amount,Contribution Type\n"
                "Synthetic FHSA,2024-01-01,100,Deposit\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()),
        })
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(FhsaContribution.objects.filter(user=self.user, fhsa_account=self.account, amount=100).exists())

    def test_duplicate_csv_headers_rejected_without_clearing(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_test.csv", (
                "Account Name,Contribution Date,Amount,Amount,Contribution Type\n"
                "Synthetic FHSA,2024-01-01,100,999,Deposit\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_legacy_archive_with_ambiguous_existing_accounts_rejected(self):
        duplicate = FhsaAccount.objects.create(user=self.user, account_name=self.account.account_name)
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("fhsa_contributions_legacy.csv", (
                "Account Name,Contribution Date,Amount,Contribution Type\n"
                "Synthetic FHSA,2024-01-01,100,Deposit\n"
            ))
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()),
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(FhsaAccount.objects.filter(user=self.user).count(), 2)
        self.assertTrue(FhsaAccount.objects.filter(pk=duplicate.pk).exists())
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_duplicate_account_names_round_trip_with_distinct_records(self):
        self.account.account_number = 'SYNTH-100'
        self.account.opening_balance = 10
        self.account.save()
        other = FhsaAccount.objects.create(user=self.user, account_name=self.account.account_name,
                                           account_number='SYNTH-200', opening_balance=20)
        for account, amount in [(self.account, 100), (other, 200)]:
            FhsaContribution.objects.create(user=self.user, fhsa_account=account,
                contribution_date='2024-01-01', amount=amount, contribution_type='Deposit',
                contribution_source='contribution', memo=f'Synthetic {amount}')
        exported = self.client.get('/api/export/all')
        self.assertEqual(exported.status_code, 200)
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('synthetic.zip', exported.content), 'clear_existing': 'true',
        })
        self.assertEqual(response.status_code, 200, response.content)
        accounts = FhsaAccount.objects.filter(user=self.user).order_by('account_number')
        self.assertEqual(list(accounts.values_list('account_name', 'account_number', 'opening_balance')),
                         [('Synthetic FHSA', 'SYNTH-100', 10), ('Synthetic FHSA', 'SYNTH-200', 20)])
        self.assertEqual(list(FhsaContribution.objects.filter(user=self.user).order_by('amount').values_list(
            'fhsa_account__account_number', 'amount', 'memo', 'contribution_source')),
            [('SYNTH-100', 100, 'Synthetic 100', 'contribution'),
             ('SYNTH-200', 200, 'Synthetic 200', 'contribution')])

    def test_bad_account_reference_rolls_back_replacement(self):
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
            contribution_date='2024-04-01', amount=100, contribution_type='Deposit')
        buffer = BytesIO()
        with ZipFile(buffer, 'w') as archive:
            archive.writestr('fhsa_accounts_test.csv',
                'Account Name,Opening Balance,Account Reference\nSynthetic FHSA,0,1\n')
            archive.writestr('fhsa_contributions_test.csv',
                'Account Name,Contribution Date,Amount,Contribution Type,Account Reference\nSynthetic FHSA,2024-04-02,200,Deposit,missing\n')
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('synthetic.zip', buffer.getvalue()), 'clear_existing': 'true',
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())
        self.assertEqual(list(FhsaContribution.objects.filter(user=self.user).values_list('amount', flat=True)), [100])

    def test_duplicate_account_names_are_rejected_without_mutation(self):
        duplicate = FhsaAccount.objects.create(user=self.user, account_name=self.account.account_name)
        buffer = BytesIO()
        with ZipFile(buffer, 'w') as archive:
            archive.writestr('fhsa_accounts_legacy.csv', 'Account Name,Opening Balance\nSynthetic FHSA,0\nSynthetic FHSA,0\n')
            archive.writestr('fhsa_contributions_legacy.csv', 'Account Name,Contribution Date,Amount,Contribution Type\n')
        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("backup.zip", buffer.getvalue()), "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(set(FhsaAccount.objects.filter(user=self.user).values_list("id", flat=True)),
                         {self.account.pk, duplicate.pk})

    def test_single_fhsa_csv_export_contains_classification_fields(self):
        FhsaContribution.objects.create(
            user=self.user, fhsa_account=self.account, contribution_date="2024-01-01", amount=100,
            contribution_type="Withdrawal", withdrawal_classification="designated", designated_type="transfer",
        )
        response = self.client.get("/api/export/fhsa")
        self.assertEqual(response.status_code, 200)
        rows = list(csv.reader(StringIO(response.content.decode("utf-8"))))
        start = rows.index(["=== FHSA Contributions ==="])
        entry = dict(zip(rows[start + 1], rows[start + 2]))
        self.assertEqual(entry["Withdrawal Classification"], "designated")
        self.assertEqual(entry["Contribution Source"], "")
        self.assertEqual(entry["Designated Type"], "transfer")
