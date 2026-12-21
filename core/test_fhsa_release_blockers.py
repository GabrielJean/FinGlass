from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import FhsaAccount
from core.services.fhsa_service import (
    set_user_fhsa_opening_balance,
    set_user_fhsa_opening_balance_base_year,
)


class FhsaHistoricalRecordingTest(TestCase):
    def test_summary_explicitly_advertises_historical_recording(self):
        self.assertIs(self.client.get('/api/fhsa/summary').json().get('supports_historical_recording'), True)

    def setUp(self):
        self.user = get_user_model().objects.create_user(username='history-synthetic')
        self.client.force_login(self.user)
        self.account = FhsaAccount.objects.create(user=self.user, account_name='Synthetic')
        set_user_fhsa_opening_balance(self.user.id, 0)
        set_user_fhsa_opening_balance_base_year(self.user.id, 2023)
        self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': True}, content_type='application/json')

    def test_historical_excess_can_be_recorded_without_authorizing_new_deposits(self):
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 10000, 'record_historical': True}
        response = self.client.post('/api/fhsa/contributions', payload, content_type='application/json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertIn('unverified', response.json()['warning'].lower())
        self.assertIsNotNone(self.client.get('/api/fhsa/summary').json()['total_remaining'])
        payload.update(contribution_date=date.today().isoformat(), amount=1)
        self.assertEqual(self.client.post('/api/fhsa/contributions', payload, content_type='application/json').status_code, 400)


    def test_historical_deposit_after_qualifying_withdrawal_is_recorded_unverified(self):
        from core.models import FhsaContribution
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Withdrawal', amount=100, is_qualifying_withdrawal=True, withdrawal_classification='qualifying')
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 100, 'record_historical': True}, content_type='application/json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])
        self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': True}, content_type='application/json')
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])

    def test_historical_flag_must_be_boolean_and_cannot_record_future(self):
        from datetime import timedelta
        from core.models import FhsaContribution
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 1, 'record_historical': 'true'}
        self.assertEqual(self.client.post('/api/fhsa/contributions', payload, content_type='application/json').status_code, 400)
        payload.update(contribution_date=(date.today() + timedelta(days=1)).isoformat(), record_historical=True)
        self.assertEqual(self.client.post('/api/fhsa/contributions', payload, content_type='application/json').status_code, 400)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_legacy_unverified_flag_cannot_bypass_validation_today_or_future(self):
        from datetime import timedelta
        from core.models import FhsaContribution
        set_user_fhsa_opening_balance(self.user.id, 12000)
        for day in (date.today(), date.today() + timedelta(days=1)):
            response = self.client.post('/api/fhsa/contributions', {
                'fhsa_account_id': self.account.id, 'contribution_date': day.isoformat(),
                'amount': 100, 'record_unverified': True,
            }, content_type='application/json')
            self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_fifteenth_anniversary_year_is_the_last_participation_year(self):
        from core.services.fhsa_service import can_accept_new_fhsa_contributions
        in_deadline, info = can_accept_new_fhsa_contributions(self.user.id, date(2038, 12, 31))
        self.assertTrue(in_deadline)
        self.assertEqual(info['last_active_year'], 2038)
        after_deadline, _ = can_accept_new_fhsa_contributions(self.user.id, date(2039, 1, 1))
        self.assertFalse(after_deadline)
