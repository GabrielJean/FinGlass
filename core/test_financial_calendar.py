from datetime import date, datetime
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.services.fhsa_service import (
    get_fhsa_summary,
    set_user_fhsa_opening_balance,
    set_user_fhsa_opening_balance_base_year,
)
from core.services.rrsp_service import get_rrsp_summary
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
