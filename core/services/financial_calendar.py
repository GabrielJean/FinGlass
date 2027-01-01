"""Calendar dates for Quebec financial activity. Timestamps stay in UTC."""

from datetime import date
from zoneinfo import ZoneInfo

from django.utils import timezone

QUEBEC_TIME = ZoneInfo("America/Toronto")


def financial_today() -> date:
    return timezone.localdate(timezone=QUEBEC_TIME)
