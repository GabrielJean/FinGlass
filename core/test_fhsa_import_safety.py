from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from core.models import FhsaAccount, FhsaContribution
from core.services.fhsa_import_service import import_fhsa_transactions_rows, parse_fhsa_import_csv_text


class FhsaCsvSafetyTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_import", password="synthetic_password")
        self.client.force_login(self.user)

    def upload(self, contents):
        return self.client.post('/api/fhsa/import-csv', {
            'overwrite_mode': 'replace_all', 'overwrite_confirm': 'REPLACE',
            'file': SimpleUploadedFile('synthetic.csv', contents.encode()),
        })

    def test_import_mixed_pre_fhsa_and_valid_years_does_not_crash(self):
        response = self.upload('date,account,type,amount\n2022-01-01,Synthetic,Deposit,50\n2024-01-01,Synthetic,Deposit,50\n')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)

    def test_replace_preserves_identical_deposit_multiplicity(self):
        response = self.upload('date,account,type,amount,memo\n2024-01-01,Synthetic,Deposit,100,same\n2024-01-01,Synthetic,Deposit,100,same\n')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()['parsed'], response.json()['inserted'], response.json()['skipped']), (2, 2, 0))
        self.assertEqual(FhsaContribution.objects.filter(user=self.user, amount=100).count(), 2)

    def test_replace_preserves_identical_transfers(self):
        response = self.upload('date,account,type,amount,destination_account\n2024-01-01,Synthetic A,Transfer,100,Synthetic B\n2024-01-01,Synthetic A,Transfer,100,Synthetic B\n')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()['parsed'], response.json()['transfers'], response.json()['skipped']), (2, 2, 0))
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 4)

    def test_service_merge_adds_only_missing_occurrences_and_is_idempotent(self):
        account = FhsaAccount.objects.create(user=self.user, account_name='Synthetic')
        FhsaContribution.objects.create(user=self.user, fhsa_account=account, contribution_date='2024-01-01',
                                        amount=100, contribution_type='Deposit', memo='same')
        rows = parse_fhsa_import_csv_text('date,account,type,amount,memo\n2024-01-01,Synthetic,Deposit,100,same\n2024-01-01,Synthetic,Deposit,100,same\n')['transactions']
        first = import_fhsa_transactions_rows(self.user.id, rows)
        second = import_fhsa_transactions_rows(self.user.id, rows)
        self.assertEqual((first['inserted'], first['skipped']), (1, 1))
        self.assertEqual((second['inserted'], second['skipped']), (0, 2))
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)

    def test_service_merge_rejects_partial_transfer_without_mutation(self):
        account = FhsaAccount.objects.create(user=self.user, account_name='Synthetic A')
        FhsaContribution.objects.create(user=self.user, fhsa_account=account, contribution_date='2024-01-01',
                                        amount=100, contribution_type='Withdrawal', memo='[Transfer to Synthetic B]')
        rows = parse_fhsa_import_csv_text('date,account,type,amount,destination_account\n2024-01-01,Synthetic A,Transfer,100,Synthetic B\n')['transactions']
        with self.assertRaisesMessage(ValueError, 'incomplete FHSA transfer'):
            import_fhsa_transactions_rows(self.user.id, rows)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 1)
        self.assertFalse(FhsaAccount.objects.filter(user=self.user, account_name='Synthetic B').exists())

    def test_invalid_transfer_rolls_back_replacement(self):
        account = FhsaAccount.objects.create(user=self.user, account_name='Old')
        FhsaContribution.objects.create(user=self.user, fhsa_account=account, contribution_date='2024-01-01',
                                        amount=100, contribution_type='Deposit')
        response = self.upload('date,account,type,amount,destination_account\n2024-01-01,New,Transfer,50,New\n')
        self.assertEqual(response.status_code, 400, response.content)
        self.assertTrue(FhsaAccount.objects.filter(pk=account.pk).exists())
        self.assertEqual(FhsaContribution.objects.filter(user=self.user, amount=100).count(), 1)

    def test_overprecision_amount_does_not_replace_history(self):
        account = FhsaAccount.objects.create(user=self.user, account_name='Old')
        FhsaContribution.objects.create(user=self.user, fhsa_account=account,
                                        contribution_date='2024-01-01', amount=100, contribution_type='Deposit')
        for amount in ('0.0000004', '1.1234567', '999999999999999999999999999999'):
            with self.subTest(amount=amount):
                response = self.upload(f'date,account,type,amount\n2024-02-01,New,Deposit,{amount}\n')
                self.assertEqual(response.status_code, 400, response.content)
                self.assertTrue(FhsaAccount.objects.filter(pk=account.pk).exists())
                self.assertEqual(FhsaContribution.objects.filter(user=self.user, amount=100).count(), 1)
