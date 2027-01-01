from datetime import datetime
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.services.fhsa_service import (
    get_fhsa_summary,
    set_user_fhsa_opening_balance,
    set_user_fhsa_opening_balance_base_year,
)
from core.services.rrsp_service import get_rrsp_summary
from core.services.tfsa_service import get_tfsa_summary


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
                self.assertEqual(get_tfsa_summary(user.id)["current_year"], year)
