from datetime import date, datetime
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import RrspAccount, RrspContribution, TfsaAccount, TfsaContribution
from core.services.fhsa_service import (
    get_fhsa_summary,
    set_user_fhsa_opening_balance,
    set_user_fhsa_opening_balance_base_year,
)
from core.services.rrsp_service import (
    get_rrsp_summary,
    set_user_rrsp_opening_balance,
    set_user_rrsp_opening_balance_base_year,
    upsert_user_rrsp_annual_limit,
)
from core.services.tfsa_service import (
    get_tfsa_summary,
    set_user_tfsa_opening_balance,
    set_user_tfsa_opening_balance_base_year,
    upsert_user_tfsa_annual_limit,
    validate_tfsa_deposit_room_for_date,
)


class FinancialCalendarTests(TestCase):
    def test_registered_room_changes_at_quebec_midnight(self):
        user = get_user_model().objects.create_user(username="synthetic-calendar")
        with patch("django.utils.timezone.now") as now:
            now.return_value = datetime.fromisoformat("2027-01-01T04:59:59Z")
            set_user_fhsa_opening_balance(user.id, 0)
            set_user_fhsa_opening_balance_base_year(user.id, 2026)
            for instant, year, room in [
                ("2027-01-01T04:59:59Z", 2026, 8000),
                ("2027-01-01T05:00:00Z", 2027, 16000),
            ]:
                now.return_value = datetime.fromisoformat(instant)
                fhsa = get_fhsa_summary(user.id)
                self.assertEqual(fhsa["current_year"], year)
                self.assertEqual(fhsa["regular_room_remaining"], room)
                self.assertEqual(get_rrsp_summary(user.id)["current_year"], year)
                tfsa = get_tfsa_summary(user.id)
                self.assertEqual(tfsa["current_year"], year)
                if year == 2026:
                    prior_room = tfsa["total_annual_room"]
                    self.assertEqual(tfsa["total_future_annual_room"], 7500)
                else:
                    self.assertEqual(tfsa["total_annual_room"], prior_room + 7500)

    def test_tfsa_repeats_last_limit_and_respects_year_specific_overrides(self):
        user = get_user_model().objects.create_user(username="synthetic-rollover")
        set_user_tfsa_opening_balance(user.id, 100)
        set_user_tfsa_opening_balance_base_year(user.id, 2027)
        upsert_user_tfsa_annual_limit(user.id, 2029, 8000)
        with patch("core.services.tfsa_service.financial_today", return_value=date(2030, 1, 1)):
            summary = get_tfsa_summary(user.id)
        self.assertEqual(summary["total_remaining"], 100 + 7500 + 8000 + 7500)
        future = validate_tfsa_deposit_room_for_date(user.id, 1, date(2031, 1, 1))
        self.assertEqual(future["remaining_before"], summary["total_remaining"] + 7500)

    def test_tfsa_year_start_room_excludes_prior_deposits_and_restores_withdrawals(self):
        user = get_user_model().objects.create_user(username="synthetic-annual-room")
        account = TfsaAccount.objects.create(user=user, account_name="Synthetic TFSA")
        set_user_tfsa_opening_balance(user.id, 7000)
        set_user_tfsa_opening_balance_base_year(user.id, 2026)
        for day, kind, amount in [(date(2026, 5, 1), "Deposit", 7000),
                                  (date(2026, 6, 1), "Withdrawal", 500),
                                  (date(2027, 1, 2), "Deposit", 2000)]:
            TfsaContribution.objects.create(user=user, tfsa_account=account, contribution_date=day,
                                            contribution_type=kind, amount=amount)
        for day, remaining in [(1, 8000), (2, 6000)]:
            with patch("core.services.tfsa_service.financial_today", return_value=date(2027, 1, day)):
                summary = get_tfsa_summary(user.id)
                self.assertEqual(summary["year_start_room"], 8000)
                self.assertEqual(summary["total_remaining"], remaining)
                self.assertIsNone(summary["room_status"])

    @patch("core.services.rrsp_service.financial_today", return_value=date(2027, 1, 1))
    def test_rrsp_progress_uses_carried_room_and_new_limit(self, _today):
        user = get_user_model().objects.create_user(username="synthetic-rrsp")
        account = RrspAccount.objects.create(user=user, account_name="Synthetic RRSP")
        set_user_rrsp_opening_balance(user.id, 21000)
        set_user_rrsp_opening_balance_base_year(user.id, 2026)
        upsert_user_rrsp_annual_limit(user.id, 2027, 3000)
        for year, amount in [(2026, 20000), (2027, 1000)]:
            RrspContribution.objects.create(
                user=user, rrsp_account=account, contribution_date=date(year, 1, 1),
                contribution_type="Deposit", amount=amount,
            )
            summary = get_rrsp_summary(user.id)
            self.assertEqual(summary["year_start_room"], 4000)
            self.assertEqual(summary["deduction_limit_remaining"], 4000 if year == 2026 else 3000)
            self.assertIsNone(summary["room_status"])
