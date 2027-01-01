"""Synthetic reproduction of the same-year FHSA withdrawal/deposit discrepancy.

CRA unused participation room and excess definitions:
https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/first-home-savings-account/definitions.html
"""
from datetime import date, datetime
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase

from core.models import FhsaAccount, FhsaContribution
from core.services.fhsa_service import (
    calculate_fhsa_ledger,
    set_fhsa_history_attested,
    set_user_fhsa_opening_balance,
    set_user_fhsa_opening_balance_base_year,
)


class SameYearLedgerReproduction(SimpleTestCase):
    def test_cra_excess_formula_after_withdrawal_and_later_deposit(self):
        rows = [
            dict(id=1, contribution_date=date(2023, 1, 1), contribution_type='Deposit', amount=5000, contribution_source='contribution'),
            dict(id=2, contribution_date=date(2023, 2, 1), contribution_type='Withdrawal', amount=2000, withdrawal_classification='taxable'),
            dict(id=3, contribution_date=date(2023, 3, 1), contribution_type='Deposit', amount=4000, contribution_source='contribution'),
        ]
        ledger = calculate_fhsa_ledger(rows, 2023, 2023)
        # max(0, 5000 + 4000 - 2000 - 8000) = 0.
        self.assertEqual(ledger['years'][2023]['excess'], 0)
        self.assertTrue(ledger['uncertain'])  # Component allocation is incomplete.
        item = ledger['allocations'][-1]
        self.assertEqual((item['regular'], item['re_participation'], item['excess']), (3000, 0, 0))


class SameYearApiReproduction(TestCase):
    def test_deposit_within_ordinary_remaining_room_is_accepted(self):
        year = datetime.now().year
        user = get_user_model().objects.create_user(username='synthetic-ordinary', password='synthetic')
        self.client.force_login(user)
        set_user_fhsa_opening_balance(user.id, 0)
        set_user_fhsa_opening_balance_base_year(user.id, year)
        account = FhsaAccount.objects.create(user=user, account_name='Synthetic')
        FhsaContribution.objects.create(user=user, fhsa_account=account, contribution_date=date(year, 1, 1), contribution_type='Deposit', amount=5000, contribution_source='contribution')
        FhsaContribution.objects.create(user=user, fhsa_account=account, contribution_date=date(year, 2, 1), contribution_type='Withdrawal', amount=2000, withdrawal_classification='taxable')
        set_fhsa_history_attested(user.id, True)
        response = self.client.post('/api/fhsa/contributions', {
            'fhsa_account_id': account.id, 'contribution_date': f'{year}-03-01',
            'contribution_type': 'Deposit', 'amount': 3000, 'contribution_source': 'contribution',
        }, content_type='application/json')
        self.assertEqual(response.status_code, 201, response.content)

    def test_displayed_room_rejects_deposit_with_zero_same_year_excess(self):
        year = datetime.now().year
        user = get_user_model().objects.create_user(username='synthetic-same-year', password='synthetic')
        self.client.force_login(user)
        set_user_fhsa_opening_balance(user.id, 0)
        set_user_fhsa_opening_balance_base_year(user.id, year)
        account = FhsaAccount.objects.create(user=user, account_name='Synthetic')
        FhsaContribution.objects.create(user=user, fhsa_account=account, contribution_date=date(year, 1, 1), contribution_type='Deposit', amount=5000, contribution_source='contribution')
        FhsaContribution.objects.create(user=user, fhsa_account=account, contribution_date=date(year, 2, 1), contribution_type='Withdrawal', amount=2000, withdrawal_classification='taxable')
        set_fhsa_history_attested(user.id, True)
        # The summary withholds room for future transactions, including in January.
        class MarchFirst(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(year, 3, 1, tzinfo=tz)

        with patch('core.services.fhsa_service.datetime', MarchFirst):
            summary = self.client.get('/api/fhsa/summary').json()
        # CRA formula gives 5000, but this validator cannot allocate the 2000
        # withdrawal-offset portion; do not display it as validated spendable room.
        self.assertEqual(summary['ledger_years'][str(year)]['remaining'], 5000)
        self.assertEqual(summary['total_remaining'], 3000)
        self.assertEqual(summary['regular_room_remaining'], 3000)
        self.assertTrue(summary['room_is_conservative'])
        self.assertIn('conservative', summary['room_calculation_warning'].lower())
        response = self.client.post('/api/fhsa/contributions', {
            'fhsa_account_id': account.id,
            'contribution_date': f'{year}-03-01',
            'contribution_type': 'Deposit',
            'amount': 4000,
            'contribution_source': 'contribution',
        }, content_type='application/json')
        # Zero same-year excess does not resolve the later-year attribution.
        self.assertEqual(response.status_code, 400, response.content)
