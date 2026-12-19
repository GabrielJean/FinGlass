from datetime import date
from decimal import Decimal

from django.test import SimpleTestCase, TestCase
from django.contrib.auth import get_user_model
from core.models import FhsaAccount
from core.services.fhsa_service import set_user_fhsa_opening_balance, set_user_fhsa_opening_balance_base_year

from core.services import fhsa_service


class FhsaCraLedgerTests(SimpleTestCase):
    def test_taxable_withdrawal_is_allocated_only_after_regular_room(self):
        # Synthetic history: ordinary room is exhausted before the last deposit.
        rows = [
            dict(id=1, contribution_date=date(2023, 4, 15), contribution_type='Deposit', amount=8000, contribution_source='contribution'),
            dict(id=2, contribution_date=date(2024, 1, 15), contribution_type='Deposit', amount=8000, contribution_source='contribution'),
            dict(id=3, contribution_date=date(2024, 5, 15), contribution_type='Withdrawal', amount=125, withdrawal_classification='taxable'),
            dict(id=4, contribution_date=date(2025, 1, 15), contribution_type='Deposit', amount=8000, contribution_source='contribution'),
            dict(id=5, contribution_date=date(2026, 1, 15), contribution_type='Deposit', amount=8000, contribution_source='contribution'),
            dict(id=6, contribution_date=date(2026, 7, 15), contribution_type='Deposit', amount=125, contribution_source='contribution'),
        ]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2026)
        self.assertFalse(ledger['uncertain'])
        self.assertEqual(ledger['allocations'][2]['re_participation_room_generated'], 125)
        self.assertEqual(ledger['allocations'][-1]['regular'], 0)
        self.assertEqual(ledger['allocations'][-1]['re_participation'], 125)
        self.assertEqual(ledger['years'][2026]['lifetime_contribution_remaining'], 8000)
        self.assertEqual(ledger['years'][2026]['excess'], 0)

    def test_invalid_persisted_types_and_amounts_are_uncertain(self):
        for kind, amount in [('Deposit', 0), ('Withdrawal', -1), ('unknown', 100), ('Deposit', 'NaN'), ('Deposit', 'Infinity')]:
            with self.subTest(kind=kind, amount=amount):
                row = dict(id=1, contribution_date=date(2023, 1, 1), contribution_type=kind,
                           amount=amount, contribution_source='contribution' if kind == 'Deposit' else '')
                self.assertTrue(fhsa_service.calculate_fhsa_ledger([row], 2023, 2023)['uncertain'])

    def test_same_day_deposits_with_order_dependent_allocation_are_uncertain(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=7000, contribution_source='contribution'),
                dict(id=2, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=2000, contribution_source='contribution')]
        self.assertTrue(fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)['uncertain'])
        rows[1]['amount'] = 1000
        self.assertFalse(fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)['uncertain'])

    def test_unused_room_after_taxable_withdrawal_counts_correction(self):
        # CRA: unused room = participation room - contributions + taxable withdrawals.
        # https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/first-home-savings-account/contributing-your-fhsa.html
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=10000, classification='contribution'),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=5000, classification='taxable')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)
        self.assertEqual(ledger['years'][2023]['remaining'], 3000)

    def test_invalid_designation_does_not_reduce_excess_and_marks_uncertain(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=10000, memo='', is_qualifying_withdrawal=False, classification='contribution'),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=5000, memo='', is_qualifying_withdrawal=False, classification='designated_withdrawal')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)
        self.assertTrue(ledger['uncertain'])
        self.assertEqual(ledger['years'][2023]['excess'], 2000)
        self.assertIn('validation_error', ledger['allocations'][1])

    def test_transaction_excess_after_taxable_withdrawal_precedes_deposit(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Withdrawal', amount=5000, memo='', is_qualifying_withdrawal=False, classification='taxable'),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Deposit', amount=10000, memo='', is_qualifying_withdrawal=False, classification='contribution')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)
        self.assertEqual(ledger['years'][2023]['excess'], 0)
        self.assertEqual(ledger['allocations'][1]['excess'], 0)

    def test_transaction_excess_after_taxable_correction(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=10000, memo='', is_qualifying_withdrawal=False, classification='contribution'),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=2000, memo='', is_qualifying_withdrawal=False, classification='taxable'),
                dict(id=3, contribution_date=date(2023, 3, 1), contribution_type='Deposit', amount=1000, memo='', is_qualifying_withdrawal=False, classification='contribution')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)
        self.assertEqual(ledger['years'][2023]['excess'], 1000)
        self.assertEqual(ledger['allocations'][2]['excess'], 1000)

    def test_taxable_withdrawal_only_reparticipates_above_excess(self):
        rows = [
            dict(id=1, contribution_date=date(2023, 3, 1), contribution_type='Deposit', amount=Decimal('10000'), memo='', is_qualifying_withdrawal=False, classification='contribution'),
            dict(id=2, contribution_date=date(2023, 6, 1), contribution_type='Withdrawal', amount=Decimal('5000'), memo='', is_qualifying_withdrawal=False, classification='taxable'),
        ]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertEqual(ledger['years'][2023]['excess'], 0)
        self.assertEqual(ledger['years'][2023]['taxable_excess_correction'], 2000)
        self.assertEqual(ledger['years'][2024]['participation_room'], 11000)

    def test_lifetime_limit_applies_to_regular_room(self):
        rows = [dict(id=i, contribution_date=date(2022+i, 2, 1), contribution_type='Deposit', amount=8000, memo='', is_qualifying_withdrawal=False, classification='contribution') for i in range(1, 6)]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2028)
        self.assertEqual(ledger['years'][2028]['participation_room'], 0)
        self.assertEqual(ledger['years'][2027]['lifetime_contribution_remaining'], 0)

    def test_legal_designation_restores_lifetime_and_no_reparticipation(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=10000, memo='', is_qualifying_withdrawal=False, classification='contribution'),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=2000, memo='', is_qualifying_withdrawal=False, classification='designated_withdrawal')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertNotIn('validation_error', ledger['allocations'][1])
        self.assertEqual(ledger['years'][2023]['lifetime_contribution_remaining'], 32000)
        self.assertEqual(ledger['years'][2024]['participation_room'], 8000)
        self.assertEqual(ledger['allocations'][1]['re_participation_room_generated'], 0)

    def test_legacy_deposit_source_is_uncertain(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=10000, memo='', is_qualifying_withdrawal=False, contribution_source='')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertTrue(ledger['uncertain'])
        self.assertEqual(ledger['years'][2023]['participation'], 10000)

    def test_direct_fhsa_transfer_is_excluded_from_room(self):
        rows = [
            dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=5000, memo='', is_qualifying_withdrawal=False),
            dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=3000, memo='[Transfer to Synthetic]', is_qualifying_withdrawal=False),
            dict(id=3, contribution_date=date(2023, 2, 1), contribution_type='Deposit', amount=3000, memo='[Transfer from Synthetic]', is_qualifying_withdrawal=False),
        ]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertEqual(ledger['years'][2023]['participation'], 5000)
        self.assertEqual(ledger['years'][2024]['participation_room'], 11000)
        self.assertEqual(ledger['allocations'][1]['classification'], 'internal_transfer')

    def test_qualifying_withdrawal_does_not_generate_reparticipation(self):
        rows = [dict(id=1, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=5000, memo='', is_qualifying_withdrawal=True)]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertEqual(ledger['allocations'][0]['re_participation_room_generated'], 0)
        self.assertEqual(ledger['years'][2024]['participation_room'], 16000)

    def test_regular_room_is_used_before_reparticipation(self):
        rows = [
            dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=8000, memo='', is_qualifying_withdrawal=False, classification='contribution'),
            dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=1500, memo='', is_qualifying_withdrawal=False, classification='taxable'),
            dict(id=3, contribution_date=date(2024, 1, 1), contribution_type='Deposit', amount=9000, memo='', is_qualifying_withdrawal=False, classification='contribution'),
        ]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2024)
        self.assertEqual(ledger['allocations'][-1]['regular'], 8000)
        self.assertEqual(ledger['allocations'][-1]['re_participation'], 1000)
        self.assertEqual(ledger['years'][2024]['re_participation_remaining'], 500)


class FhsaReviewerRegressionTests(SimpleTestCase):
    def test_import_rejects_same_day_deposit_and_qualifying_withdrawal(self):
        from core.services.fhsa_import_service import parse_fhsa_import_csv_text, validate_fhsa_import_rows
        parsed = parse_fhsa_import_csv_text('date,account,type,amount,withdrawal_classification,contribution_source\n2023-02-01,Synthetic,Deposit,100,,contribution\n2023-02-01,Synthetic,Withdrawal,100,qualifying,\n')
        with self.assertRaises(ValueError):
            validate_fhsa_import_rows(parsed['transactions'], opening_base_year=2023)

    def test_invalid_restored_classification_is_uncertain(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Withdrawal', amount=100, memo='', withdrawal_classification='bogus', is_qualifying_withdrawal=True)]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)
        self.assertTrue(ledger['uncertain'])

    def test_unallocated_deposit_makes_ledger_uncertain(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=10000, memo='', classification='contribution'),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=5000, memo='', classification='taxable'),
                dict(id=3, contribution_date=date(2023, 3, 1), contribution_type='Deposit', amount=3000, memo='', classification='contribution')]
        ledger = fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)
        self.assertTrue(ledger['uncertain'])

    def test_existing_deposit_after_qualifying_withdrawal_is_uncertain(self):
        rows = [dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Withdrawal', amount=100, memo='', is_qualifying_withdrawal=True),
                dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Deposit', amount=100, memo='', contribution_source='contribution')]
        self.assertTrue(fhsa_service.calculate_fhsa_ledger(rows, 2023, 2023)['uncertain'])


class FhsaCraApiTests(TestCase):
    def test_unchanged_deposit_saves_with_unclassified_history(self):
        from core.models import FhsaContribution
        row = FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=100, contribution_source='contribution')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Deposit', amount=100)
        self.attest_history()
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-01-01', 'contribution_type': 'Deposit', 'amount': 100, 'contribution_source': 'contribution'}
        response = self.client.put(f'/api/fhsa/transactions/{row.id}', payload, content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()['unchanged'])
        self.assertTrue(self.client.get('/api/fhsa/opening-balance').json()['history_complete_attested'])

    def test_legacy_designation_can_be_recorded_but_remains_unverified(self):
        from core.models import FhsaContribution
        row = FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Withdrawal', amount=100)
        self.attest_history()
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 100, 'withdrawal_classification': 'designated', 'designated_type': 'withdrawal'}
        response = self.client.put(f'/api/fhsa/transactions/{row.id}', payload, content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(self.client.get('/api/fhsa/opening-balance').json()['history_complete_attested'])
        self.attest_history()
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_two_legacy_deposits_can_be_classified_without_allowing_amount_changes(self):
        from core.models import FhsaContribution
        rows = [FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date=day, contribution_type='Deposit', amount=100, memo='original') for day in ('2023-01-01', '2023-02-01')]
        self.attest_history()
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-01-01', 'contribution_type': 'Deposit', 'amount': 101, 'memo': 'original', 'contribution_source': 'contribution'}
        response = self.client.put(f'/api/fhsa/transactions/{rows[0].id}', payload, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        rows[0].refresh_from_db()
        self.assertEqual(rows[0].amount, 100)
        payload['amount'] = 100
        payload['contribution_date'] = '2023-01-02'
        response = self.client.put(f'/api/fhsa/transactions/{rows[0].id}', payload, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        payload['contribution_date'] = '2023-01-01'
        response = self.client.put(f'/api/fhsa/transactions/{rows[0].id}', payload, content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(self.client.get('/api/fhsa/opening-balance').json()['history_complete_attested'])
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])
        payload['contribution_date'] = '2023-02-01'
        response = self.client.put(f'/api/fhsa/transactions/{rows[1].id}', payload, content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.attest_history()
        self.assertFalse(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])

    def test_same_day_deposit_and_taxable_withdrawal_suppress_order_dependent_room(self):
        from core.models import FhsaContribution
        for deposit_first in (True, False):
            FhsaContribution.objects.filter(user=self.user).delete()
            rows = [dict(contribution_type='Deposit', amount=10000, contribution_source='contribution'),
                    dict(contribution_type='Withdrawal', amount=5000, withdrawal_classification='taxable')]
            if not deposit_first:
                rows.reverse()
            for row in rows:
                FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', **row)
            self.attest_history()
            summary = self.client.get('/api/fhsa/summary').json()
            self.assertTrue(summary['room_calculation_uncertain'])
            self.assertIsNone(summary['lifetime_contribution_remaining'])
            self.assertTrue(all(row['allocation_uncertain'] for row in self.client.get('/api/fhsa/transactions').json()))

    def test_attested_invalid_persisted_amount_suppresses_room_and_blocks_deposit(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=-1000, contribution_source='contribution')
        self.attest_history()
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertTrue(summary['room_calculation_uncertain'])
        self.assertIsNone(summary['lifetime_contribution_remaining'])
        self.assertIsNone(self.client.get('/api/fhsa/transactions').json()[0]['regular_amount'])
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2024-01-01', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_explicit_complete_first_year_history_shows_estimate(self):
        from datetime import datetime
        from core.models import FhsaContribution
        year = datetime.now().year
        set_user_fhsa_opening_balance_base_year(self.user.id, year)
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date=date(year, 1, 1), contribution_type='Deposit', amount=5000, contribution_source='contribution')
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])
        response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': year, 'history_complete': True}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertFalse(summary['room_calculation_uncertain'])
        self.assertEqual(summary['total_remaining'], 3000)
        self.assertIn('estimate', summary['room_calculation_warning'].lower())
        self.assertIn('cra', summary['room_calculation_warning'].lower())
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertFalse(row['allocation_uncertain'])
        self.assertEqual(row['regular_amount'], 5000)

    def test_attestation_invalidates_on_history_change_and_does_not_authorize_deposits(self):
        from core.models import FhsaContribution
        response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': True}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=100, contribution_source='contribution')
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_history_attestation_requires_explicit_valid_zero_and_cannot_change_setup_on_error(self):
        for value in (None, '', False, 'NaN'):
            response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': value, 'base_year': 2024, 'history_complete': True}, content_type='application/json')
            self.assertEqual(response.status_code, 400)
            self.assertEqual(self.client.get('/api/fhsa/opening-balance').json()['base_year'], 2023)
        response = self.client.put('/api/fhsa/opening-balance', {'base_year': 2024, 'history_complete': True}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_attestation_requires_boolean_and_cannot_mask_ambiguous_rows(self):
        from core.models import FhsaContribution
        for value in ('true', 1, None):
            response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': value}, content_type='application/json')
            self.assertEqual(response.status_code, 400)
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Withdrawal', amount=100)
        self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': True}, content_type='application/json')
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertTrue(summary['room_calculation_uncertain'])
        self.assertIsNone(summary['total_remaining'])

    def setUp(self):
        self.user = get_user_model().objects.create_user(username='synthetic', password='synthetic')
        self.client.force_login(self.user)
        set_user_fhsa_opening_balance(self.user.id, 0)
        set_user_fhsa_opening_balance_base_year(self.user.id, 2023)
        self.account = FhsaAccount.objects.create(user=self.user, account_name='Synthetic account')

    def attest_history(self):
        response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': True}, content_type='application/json')
        self.assertEqual(response.status_code, 200)

    def test_untrusted_transfer_memo_does_not_publish_room_totals(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=10000, contribution_source='contribution', memo='[Transfer from Fake]')
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertIsNone(summary['room_deposits'])
        self.assertIsNone(summary['room_used'])
        self.assertIsNone(summary['used_percentage'])

    def test_conflicting_restored_classification_does_not_report_taxable_amount(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Withdrawal', amount=100, is_qualifying_withdrawal=True, withdrawal_classification='taxable')
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertTrue(row['allocation_uncertain'])
        self.assertIsNone(row['taxable_amount'])
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_nonzero_baseline_allows_explicit_unverified_recording(self):
        from core.models import FhsaContribution
        set_user_fhsa_opening_balance(self.user.id, 12000)
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 100, 'record_unverified': True}
        response = self.client.post('/api/fhsa/contributions', payload, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertIn('unverified', response.json()['warning'].lower())
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 1)
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_unverified_recording_cannot_bypass_known_excess(self):
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 9000, 'record_unverified': True}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_transfer_reports_explicit_room_uncertainty(self):
        other = FhsaAccount.objects.create(user=self.user, account_name='Destination')
        response = self.client.post('/api/fhsa/transfers', {'from_fhsa_account_id': self.account.id, 'to_fhsa_account_id': other.id, 'transfer_date': '2023-02-01', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertIn('uncertain', response.json()['warning'].lower())
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_backdated_qualifying_withdrawal_rejected_without_opening_year(self):
        from core.models import AppSetting, FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-05-01', contribution_type='Deposit', amount=100, contribution_source='contribution')
        AppSetting.objects.filter(user=self.user, key='fhsa_opening_balance_base_year').delete()
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 100, 'withdrawal_classification': 'qualifying'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_api_rejects_over_room_without_inserting(self):
        from core.models import FhsaContribution
        self.attest_history()
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 8001}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_nonzero_opening_room_blocks_deposits_and_suppresses_room(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=100, contribution_source='contribution')
        set_user_fhsa_opening_balance(self.user.id, 12000)
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertTrue(summary['room_calculation_uncertain'])
        self.assertIsNone(summary['total_remaining'])
        self.assertIsNone(summary['ledger_years'])
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertIsNone(row['regular_amount'])
        self.assertIsNone(row['contribution_classification'])

    def test_missing_opening_setup_and_pre_open_history_are_uncertain(self):
        from core.models import AppSetting, FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=100, contribution_source='contribution')
        set_user_fhsa_opening_balance_base_year(self.user.id, 2024)
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])
        self.assertEqual(self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2024-02-01', 'amount': 100}, content_type='application/json').status_code, 400)
        AppSetting.objects.filter(user=self.user, key='fhsa_opening_balance').delete()
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_import_without_explicit_opening_year_does_not_infer_baseline(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        csv = b'date,account,type,amount,contribution_source\n2024-03-01,Synthetic,Deposit,100,contribution\n'
        response = self.client.post('/api/fhsa/import-csv', {'overwrite_mode': 'replace_all', 'overwrite_confirm': 'REPLACE', 'file': SimpleUploadedFile('synthetic.csv', csv)})
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])
        account = FhsaAccount.objects.get(user=self.user)
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': account.id, 'contribution_date': '2025-01-01', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_opening_room_without_year_does_not_assume_current_year(self):
        from core.models import AppSetting
        AppSetting.objects.filter(user=self.user, key='fhsa_opening_balance_base_year').delete()
        response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(self.client.get('/api/fhsa/opening-balance').json()['base_year'])
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_import_designation_requires_explicit_zero_baseline(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        for setup in (b'', b'2024-01-01,,OpeningBalance,12000,,,\n'):
            csv = (b'date,account,type,amount,withdrawal_classification,contribution_source,designated_type\n' + setup +
                   b'2024-02-01,Synthetic,Deposit,10000,,contribution,\n'
                   b'2024-03-01,Synthetic,Withdrawal,2000,designated,,withdrawal\n')
            response = self.client.post('/api/fhsa/import-csv', {'overwrite_mode': 'replace_all', 'overwrite_confirm': 'REPLACE', 'file': SimpleUploadedFile('synthetic.csv', csv)})
            self.assertEqual(response.status_code, 400)
            self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_corrupt_opening_setting_is_not_treated_as_zero(self):
        from core.models import AppSetting
        AppSetting.objects.filter(user=self.user, key='fhsa_opening_balance').update(value='not-a-number')
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-01-01', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_nonfinite_opening_and_csv_amounts_are_rejected(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 'NaN'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        csv = b'date,account,type,amount\n2024-03-01,Synthetic,Deposit,NaN\n'
        response = self.client.post('/api/fhsa/import-csv', {'overwrite_mode': 'replace_all', 'overwrite_confirm': 'REPLACE', 'file': SimpleUploadedFile('synthetic.csv', csv)})
        self.assertEqual(response.status_code, 400)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_backdated_qualifying_withdrawal_cannot_invalidate_later_deposit(self):
        self.attest_history()
        self.assertEqual(self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-05-01', 'amount': 100}, content_type='application/json').status_code, 201)
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 100, 'withdrawal_classification': 'qualifying'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(len(self.client.get('/api/fhsa/transactions').json()), 1)

    def test_later_unknown_does_not_erase_stored_classification(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Withdrawal', amount=100, withdrawal_classification='taxable')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-03-01', contribution_type='Withdrawal', amount=100)
        rows = self.client.get('/api/fhsa/transactions').json()
        self.assertEqual(rows[1]['withdrawal_classification'], 'taxable')
        self.assertIsNone(rows[1]['re_participation_room_generated'])

    def test_withdrawal_before_deposit_does_not_produce_partial_allocation(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Withdrawal', amount=5000, withdrawal_classification='taxable')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Deposit', amount=10000, contribution_source='contribution')
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertIsNone(row['regular_amount'])
        self.assertIsNone(row['contribution_classification'])

    def test_unknown_withdrawal_blocks_subsequent_deposit(self):
        self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-01-01', 'contribution_type': 'Withdrawal', 'amount': 100}, content_type='application/json')
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 100}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertIsNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])

    def test_backdated_deposit_cannot_create_later_excess(self):
        for day, amount in [('2023-12-01', 8000), ('2023-01-01', 100)]:
            response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': day, 'contribution_type': 'Deposit', 'amount': amount}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_backdated_deposit_cannot_create_excess_later_corrected(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-05-01', contribution_type='Deposit', amount=8000, contribution_source='contribution')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-06-01', contribution_type='Withdrawal', amount=8000, withdrawal_classification='taxable')
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-01-01', 'amount': 1000}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)

    def test_legacy_false_preserves_taxable_classification(self):
        from core.models import FhsaContribution
        row = FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Withdrawal', amount=100, withdrawal_classification='taxable')
        response = self.client.put(f'/api/fhsa/transactions/{row.id}', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 100, 'is_qualifying_withdrawal': False}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        row.refresh_from_db()
        self.assertEqual(row.withdrawal_classification, 'taxable')

    def test_user_transfer_memo_cannot_hide_deposit(self):
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 100, 'memo': '[Transfer from Forged]'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_transfer_rejects_nonfinite_amount_and_bad_date(self):
        other = FhsaAccount.objects.create(user=self.user, account_name='Synthetic destination')
        for day, amount in [('2023-01-01', 'NaN'), ('not-a-date', 100)]:
            response = self.client.post('/api/fhsa/transfers', {'from_fhsa_account_id': self.account.id, 'to_fhsa_account_id': other.id, 'transfer_date': day, 'amount': amount}, content_type='application/json')
            self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get('/api/fhsa/transactions').json(), [])

    def test_invalid_imported_designation_fails_without_replacing(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        csv = b'date,account,type,amount,withdrawal_classification,designated_type\n2023-03-01,Synthetic,Withdrawal,100,designated,withdrawal\n'
        response = self.client.post('/api/fhsa/import-csv', {'overwrite_mode': 'replace_all', 'overwrite_confirm': 'REPLACE', 'file': SimpleUploadedFile('synthetic.csv', csv)})
        self.assertEqual(response.status_code, 400)
        self.assertTrue(FhsaAccount.objects.filter(pk=self.account.pk).exists())

    def test_deleting_deposit_cannot_invalidate_existing_designation(self):
        from core.models import FhsaContribution
        deposit = FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=10000, contribution_source='contribution')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Withdrawal', amount=2000, withdrawal_classification='designated', designated_type='withdrawal')
        response = self.client.delete(f'/api/fhsa/transactions/{deposit.id}')
        self.assertEqual(response.status_code, 400)
        self.assertTrue(FhsaContribution.objects.filter(pk=deposit.id).exists())

    def test_account_delete_cannot_cascade_history(self):
        from core.models import FhsaContribution
        deposit = FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=10000, contribution_source='contribution')
        response = self.client.delete(f'/api/fhsa/accounts/{self.account.id}')
        self.assertEqual(response.status_code, 400)
        self.assertTrue(FhsaContribution.objects.filter(pk=deposit.id).exists())

    def test_existing_forged_transfer_memo_makes_summary_uncertain(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Deposit', amount=10000, contribution_source='contribution', memo='[Transfer from Fake]')
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertIsNone(summary['total_remaining'])

    def test_opening_balance_accepts_explicit_base_year(self):
        response = self.client.put('/api/fhsa/opening-balance', {'opening_balance': 8000, 'base_year': 2024}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get('/api/fhsa/opening-balance').json()['base_year'], 2024)

    def test_legacy_update_preserves_explicit_classification(self):
        self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 500, 'withdrawal_classification': 'taxable'}, content_type='application/json')
        row = self.client.get('/api/fhsa/transactions').json()[0]
        response = self.client.put(f"/api/fhsa/transactions/{row['id']}", {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 500, 'memo': 'Updated'}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get('/api/fhsa/transactions').json()[0]['withdrawal_classification'], 'taxable')

    def test_deposit_before_first_open_year_is_rejected_without_server_error(self):
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2022-12-01', 'contribution_type': 'Deposit', 'amount': 500}, content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_rejects_invalid_withdrawal_date_and_nonfinite_amount(self):
        for day, amount in [('not-a-date', 500), ('2023-02-01', 'NaN')]:
            response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': day, 'contribution_type': 'Withdrawal', 'amount': amount, 'withdrawal_classification': 'taxable'}, content_type='application/json')
            self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get('/api/fhsa/transactions').json(), [])

    def test_legacy_withdrawal_not_inferred_taxable_or_designated(self):
        self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 500, 'is_qualifying_withdrawal': False}, content_type='application/json')
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertIsNone(row['withdrawal_classification'])
        self.assertIsNone(row['taxable_amount'])
        self.assertTrue(row['allocation_uncertain'])

    def test_deposit_allocation_has_derived_classification(self):
        self.attest_history()
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 500}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.attest_history()
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertEqual(row['contribution_classification'], 'regular')
        self.assertEqual(row['regular_amount'], 500)

    def test_explicit_taxable_withdrawal_round_trips(self):
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 500, 'withdrawal_classification': 'taxable'}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.attest_history()
        row = self.client.get('/api/fhsa/transactions').json()[0]
        self.assertEqual(row['withdrawal_classification'], 'taxable')
        self.assertEqual(row['re_participation_room_generated'], 500)
        self.assertEqual(row['re_participation_available_year'], 2024)

    def _create_historical_taxable_correction(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-02-01', contribution_type='Deposit', amount=10000, contribution_source='contribution')
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-04-01', contribution_type='Withdrawal', amount=5000, withdrawal_classification='taxable')
        self.attest_history()

    def test_new_deposit_rejection_uses_reparticipation_not_entire_taxable_withdrawal(self):
        self._create_historical_taxable_correction()
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2026-02-01', 'contribution_type': 'Deposit', 'amount': 20000}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('$1,000.00', response.json()['error'])
        self.assertEqual(len(self.client.get('/api/fhsa/transactions').json()), 2)

    def test_summary_uses_cra_taxable_correction(self):
        self._create_historical_taxable_correction()
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertEqual(summary['ledger_years']['2024']['participation_room'], 11000)
        self.assertEqual(summary['total_available_room'], summary['ledger_years'][str(summary['current_year'])]['participation_room'])
        self.assertEqual(summary['total_remaining'], summary['ledger_years'][str(summary['current_year'])]['remaining'])
        self.assertEqual(summary['lifetime_contribution_remaining'], 32000)
        self.assertFalse(summary['room_calculation_uncertain'])
        self.assertIn('regular_room_remaining', summary)
        self.assertIn('excess_contributions', summary)

    def test_lifetime_percentage_excludes_reparticipation_contributions(self):
        from core.models import FhsaContribution
        rows = [
            ('2023-04-02', 'Deposit', 8000, 'contribution', ''),
            ('2023-06-01', 'Withdrawal', 1000, '', 'taxable'),
            ('2024-02-01', 'Deposit', 9000, 'contribution', ''),
        ]
        for day, kind, amount, source, classification in rows:
            FhsaContribution.objects.create(user=self.user, fhsa_account=self.account,
                contribution_date=day, contribution_type=kind, amount=amount,
                contribution_source=source, withdrawal_classification=classification)
        self.attest_history()
        summary = self.client.get('/api/fhsa/summary').json()
        self.assertFalse(summary['room_calculation_uncertain'])
        self.assertEqual(summary['regular_contributions'], 16000)
        self.assertEqual(summary['re_participation_contributions'], 1000)
        self.assertEqual(summary['lifetime_contribution_remaining'], 24000)
        self.assertEqual(summary['used_percentage'], 40.0)

    def test_rejects_claimed_reparticipation_when_regular_room_unused(self):
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 500, 'contribution_classification': 're_participation'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get('/api/fhsa/transactions').json(), [])

    def test_failed_replace_import_keeps_history(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        self.attest_history()
        self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Deposit', 'amount': 500}, content_type='application/json')
        csv = b'date,account,type,amount,destination_account\n2023-03-01,Synthetic,Transfer,100,Synthetic\n'
        response = self.client.post('/api/fhsa/import-csv', {'overwrite_mode': 'replace_all', 'overwrite_confirm': 'REPLACE', 'file': SimpleUploadedFile('synthetic.csv', csv, content_type='text/csv')})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(len(self.client.get('/api/fhsa/transactions').json()), 1)

    def test_classification_csv_round_trip(self):
        from core.services.fhsa_import_service import parse_fhsa_import_csv_text, import_fhsa_transactions_rows
        parsed = parse_fhsa_import_csv_text('date,account,type,amount,withdrawal_classification,contribution_source,designated_type\n2023-02-01,Synthetic,Deposit,10000,,rrsp,\n2023-03-01,Synthetic,Withdrawal,500,designated,,transfer\n')
        import_fhsa_transactions_rows(self.user.id, parsed['transactions'])
        rows = self.client.get('/api/fhsa/transactions').json()
        self.assertEqual(rows[0]['withdrawal_classification'], 'designated')
        self.assertEqual(rows[0]['designated_type'], 'transfer')
        self.assertEqual(rows[1]['contribution_source'], 'rrsp')

    def test_designated_withdrawal_requires_existing_excess(self):
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'contribution_type': 'Withdrawal', 'amount': 500, 'withdrawal_classification': 'designated', 'designated_type': 'withdrawal'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get('/api/fhsa/transactions').json(), [])
