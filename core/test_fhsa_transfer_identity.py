from django.contrib.auth import get_user_model
from io import BytesIO
from zipfile import ZipFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from core.models import AppSetting, FhsaAccount, FhsaContribution


class FhsaTransferIdentityTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username='synthetic_transfer', password='synthetic_password')
        self.client.force_login(self.user)
        self.source = FhsaAccount.objects.create(user=self.user, account_name='Synthetic Source')
        self.destination = FhsaAccount.objects.create(user=self.user, account_name='Synthetic Destination')
        AppSetting.objects.create(user=self.user, key='fhsa_opening_balance', value='0')

    def create_transfer(self):
        return self.client.post('/api/fhsa/transfers', {
            'from_fhsa_account_id': self.source.id, 'to_fhsa_account_id': self.destination.id,
            'transfer_date': '2024-01-01', 'amount': 100,
        }, content_type='application/json')

    def test_transfer_has_shared_identity_and_delete_removes_both(self):
        response = self.create_transfer()
        self.assertEqual(response.status_code, 201, response.content)
        rows = self.client.get('/api/fhsa/transactions').json()
        self.assertEqual(len(rows), 2)
        self.assertTrue(rows[0]['transfer_id'])
        self.assertEqual(rows[0]['transfer_id'], rows[1]['transfer_id'])
        response = self.client.delete(f"/api/fhsa/transactions/{rows[0]['id']}")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_backup_restore_preserves_transfer_identity(self):
        self.assertEqual(self.create_transfer().status_code, 201)
        original = self.client.get('/api/fhsa/transactions').json()[0]['transfer_id']
        archive = self.client.get('/api/export/all').content
        result = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('synthetic.zip', archive), 'clear_existing': 'true',
        })
        self.assertEqual(result.status_code, 200, result.content)
        rows = self.client.get('/api/fhsa/transactions').json()
        self.assertEqual([row['transfer_id'] for row in rows], [original, original])
        self.assertEqual(self.client.delete(f"/api/fhsa/transactions/{rows[0]['id']}").status_code, 200)

    def test_verified_transfer_does_not_make_complete_history_uncertain(self):
        from core.services.fhsa_service import calculate_fhsa_ledger
        self.assertEqual(self.create_transfer().status_code, 201)
        rows = list(FhsaContribution.objects.filter(user=self.user).values(
            'id', 'user_id', 'fhsa_account_id', 'fhsa_account__user_id', 'transfer_id',
            'contribution_date', 'amount', 'contribution_type', 'memo', 'is_qualifying_withdrawal',
            'withdrawal_classification', 'contribution_source', 'designated_type'))
        ledger = calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertFalse(ledger['uncertain'])
        self.assertEqual({a['classification'] for a in ledger['allocations']}, {'internal_transfer'})

    def test_merge_does_not_match_legacy_unlinked_markers_as_transfer(self):
        from core.services.fhsa_import_service import import_fhsa_transactions_rows
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.source,
            contribution_date='2024-01-01', amount=100, contribution_type='Withdrawal', memo='[Transfer to Synthetic Destination]')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.destination,
            contribution_date='2024-01-01', amount=100, contribution_type='Deposit', memo='[Transfer from Synthetic Source]')
        with self.assertRaises(ValueError):
            import_fhsa_transactions_rows(self.user.id, [{'account_name': 'Synthetic Source',
                'destination_account_name': 'Synthetic Destination', 'contribution_date': '2024-01-01',
                'contribution_type': 'Transfer', 'amount': 100, 'memo': ''}])

    def test_legacy_markers_and_corrupt_pairs_cannot_be_deleted_or_edited(self):
        self.assertEqual(self.create_transfer().status_code, 201)
        legs = list(FhsaContribution.objects.filter(user=self.user))
        FhsaContribution.objects.filter(pk=legs[1].pk).update(amount=200)
        for leg in legs:
            self.assertEqual(self.client.delete(f'/api/fhsa/transactions/{leg.pk}').status_code, 400)
            self.assertEqual(self.client.put(f'/api/fhsa/transactions/{leg.pk}', {}, content_type='application/json').status_code, 400)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)
        FhsaContribution.objects.filter(pk=legs[0].pk).update(transfer_id=None)
        self.assertEqual(self.client.delete(f'/api/fhsa/transactions/{legs[0].pk}').status_code, 400)

    def test_incomplete_backup_pair_rolls_back_replacement(self):
        self.assertEqual(self.create_transfer().status_code, 201)
        transfer_id = FhsaContribution.objects.filter(user=self.user).first().transfer_id
        buf = BytesIO()
        with ZipFile(buf, 'w') as archive:
            archive.writestr('fhsa_contributions_synthetic.csv',
                'Account Name,Contribution Date,Amount,Contribution Type,Transfer ID\n'
                f'Synthetic Source,2024-01-01,100,Withdrawal,{transfer_id}\n')
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('synthetic.zip', buf.getvalue()), 'clear_existing': 'true'})
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user, transfer_id=transfer_id).count(), 2)

    def test_merge_same_archive_is_idempotent_and_collision_fails_closed(self):
        self.assertEqual(self.create_transfer().status_code, 201)
        FhsaContribution.objects.filter(user=self.user, contribution_type="Withdrawal").update(memo=" Synthetic memo ")
        archive = self.client.get('/api/export/all').content
        for _ in range(2):
            result = self.client.post('/api/import/full-backup', {
                'file': SimpleUploadedFile('synthetic.zip', archive), 'clear_existing': 'false'})
            self.assertEqual(result.status_code, 200, result.content)
            self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)
        FhsaContribution.objects.filter(user=self.user, contribution_type='Deposit').update(amount=200)
        result = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('synthetic.zip', archive), 'clear_existing': 'false'})
        self.assertEqual(result.status_code, 400, result.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)

    def test_subprecision_transfer_is_rejected_without_rows(self):
        response = self.client.post('/api/fhsa/transfers', {
            'from_fhsa_account_id': self.source.id, 'to_fhsa_account_id': self.destination.id,
            'transfer_date': '2024-01-01', 'amount': '0.0000001',
        }, content_type='application/json')
        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_subprecision_backup_pair_does_not_restore_as_zero(self):
        buf = BytesIO()
        with ZipFile(buf, 'w') as archive:
            archive.writestr('fhsa_contributions_synthetic.csv',
                'Account Name,Contribution Date,Amount,Contribution Type,Transfer ID\n'
                'Synthetic Source,2024-01-01,0.0000001,Withdrawal,00000000-0000-4000-8000-000000000001\n'
                'Synthetic Destination,2024-01-01,0.0000001,Deposit,00000000-0000-4000-8000-000000000001\n')
        response = self.client.post('/api/import/full-backup', {
            'file': SimpleUploadedFile('synthetic.zip', buf.getvalue()), 'clear_existing': 'true'})
        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())
