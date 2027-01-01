"""Daily Bank of Canada rates expressed in CAD per unit of foreign currency."""

import json
from datetime import date, timedelta
from decimal import Decimal, DecimalException
from urllib.request import urlopen

from core.services.financial_calendar import financial_today
from django.core.cache import cache


DAILY_RATES_URL = "https://www.bankofcanada.ca/valet/observations/group/FX_RATES_DAILY/json?recent=1"
_CACHE_KEY = "holdings:cad_exchange_rates"
_CACHE_SECONDS = 3600
_MAX_RATE_AGE = timedelta(days=7)


class ExchangeRateError(ValueError):
    pass


def get_cad_exchange_rates():
    """Return the freshest daily observation, excluding discontinued series."""
    today = financial_today()
    cached = cache.get(_CACHE_KEY)
    if cached is not None and timedelta(0) <= today - cached[0] <= _MAX_RATE_AGE:
        return cached

    try:
        with urlopen(DAILY_RATES_URL, timeout=6) as response:
            observations = json.load(response)["observations"]
        latest = max(observations, key=lambda row: row["d"])
        as_of = date.fromisoformat(latest["d"])
    except (OSError, ValueError, TypeError, KeyError) as exc:
        raise ExchangeRateError("Bank of Canada exchange rates are unavailable") from exc

    if not timedelta(0) <= today - as_of <= _MAX_RATE_AGE:
        raise ExchangeRateError("Bank of Canada exchange rates are out of date")

    rates = {}
    for series, observation in latest.items():
        if len(series) != 8 or not series.startswith("FX") or not series.endswith("CAD"):
            continue
        try:
            rate = Decimal(observation["v"])
        except (DecimalException, KeyError, TypeError):
            continue
        if rate.is_finite() and rate > 0:
            rates[series[2:5]] = rate

    if not rates:
        raise ExchangeRateError("Bank of Canada exchange rates are unavailable")
    result = as_of, rates
    cache.set(_CACHE_KEY, result, timeout=_CACHE_SECONDS)
    return result
