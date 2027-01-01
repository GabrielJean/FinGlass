from datetime import date

from core.services.financial_calendar import financial_today
from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import FhsaAccount, FhsaContribution
from core.services.fhsa_service import (
    can_accept_new_fhsa_contributions,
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
        payload.update(contribution_date=financial_today().isoformat(), amount=1)
        self.assertEqual(self.client.post('/api/fhsa/contributions', payload, content_type='application/json').status_code, 400)


    def test_historical_deposit_after_qualifying_withdrawal_is_recorded_unverified(self):
        FhsaContribution.objects.create(user=self.user, fhsa_account=self.account, contribution_date='2023-01-01', contribution_type='Withdrawal', amount=100, is_qualifying_withdrawal=True, withdrawal_classification='qualifying')
        response = self.client.post('/api/fhsa/contributions', {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 100, 'record_historical': True}, content_type='application/json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(FhsaContribution.objects.filter(user=self.user).count(), 2)
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])
        self.client.put('/api/fhsa/opening-balance', {'opening_balance': 0, 'base_year': 2023, 'history_complete': True}, content_type='application/json')
        self.assertTrue(self.client.get('/api/fhsa/summary').json()['room_calculation_uncertain'])

    def test_historical_flag_must_be_boolean_and_cannot_record_future(self):
        from datetime import timedelta
        payload = {'fhsa_account_id': self.account.id, 'contribution_date': '2023-02-01', 'amount': 1, 'record_historical': 'true'}
        self.assertEqual(self.client.post('/api/fhsa/contributions', payload, content_type='application/json').status_code, 400)
        payload.update(contribution_date=(financial_today() + timedelta(days=1)).isoformat(), record_historical=True)
        self.assertEqual(self.client.post('/api/fhsa/contributions', payload, content_type='application/json').status_code, 400)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_legacy_unverified_flag_cannot_bypass_validation_today_or_future(self):
        from datetime import timedelta
        set_user_fhsa_opening_balance(self.user.id, 12000)
        for day in (financial_today(), financial_today() + timedelta(days=1)):
            response = self.client.post('/api/fhsa/contributions', {
                'fhsa_account_id': self.account.id, 'contribution_date': day.isoformat(),
                'amount': 100, 'record_unverified': True,
            }, content_type='application/json')
            self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(FhsaContribution.objects.filter(user=self.user).exists())

    def test_fifteenth_anniversary_year_is_the_last_participation_year(self):
        in_deadline, info = can_accept_new_fhsa_contributions(self.user.id, date(2038, 12, 31))
        self.assertTrue(in_deadline)
        self.assertEqual(info['last_active_year'], 2038)
        after_deadline, _ = can_accept_new_fhsa_contributions(self.user.id, date(2039, 1, 1))
        self.assertFalse(after_deadline)

    def test_summary_keeps_participation_dates_when_room_is_uncertain(self):
        for day in (date(2024, 2, 1), date(2023, 8, 3)):
            FhsaContribution.objects.create(
                user=self.user, fhsa_account=self.account, contribution_date=day,
                contribution_type="Withdrawal", amount=100, is_qualifying_withdrawal=True,
                withdrawal_classification="qualifying",
            )

        summary = self.client.get("/api/fhsa/summary").json()
        self.assertEqual(summary["first_qualifying_withdrawal_date"], "2023-08-03")
        self.assertEqual(summary["closure_deadline_date"], "2024-10-01")
        self.assertEqual(summary["closure_deadline_year_end"], "2024-12-31")
        self.assertEqual(summary["qualifying_withdrawal_end_year"], 2024)
        self.assertEqual(summary["participation_end_year"], 2024)
        self.assertEqual(summary["fifteen_year_end_year"], 2038)
        self.assertEqual(summary["should_close_account"], summary["current_year"] >= 2024)
        self.assertEqual(summary["contributions_locked_reason"], "qualifying_withdrawal")
        self.assertEqual(summary["annual_room_added_since_base"], 8000)
        self.assertTrue(can_accept_new_fhsa_contributions(self.user.id, date(2023, 8, 2))[0])
        allowed, info = can_accept_new_fhsa_contributions(self.user.id, date(2023, 8, 3))
        self.assertFalse(allowed)
        self.assertEqual(info["reason"], "qualifying_withdrawal")

        FhsaContribution.objects.create(
            user=self.user, fhsa_account=self.account, contribution_date=date(2023, 8, 3),
            contribution_type="Deposit", amount=100, contribution_source="contribution",
        )
        uncertain = self.client.get("/api/fhsa/summary").json()
        self.assertTrue(uncertain["room_calculation_uncertain"])
        self.assertEqual(uncertain["contributions_locked_reason"], "uncertain_history")
        self.assertIsNone(uncertain["annual_room_added_since_base"])
        for field in ("first_qualifying_withdrawal_date", "closure_deadline_date",
                      "closure_deadline_year_end", "participation_end_year", "should_close_account"):
            self.assertEqual(uncertain[field], summary[field])
