"""Refresh holding quotes and store comparable CAD position valuations."""

import re
from decimal import Decimal, DecimalException

from django.utils import timezone

from core.models import HoldingSnapshot
from core.services.exchange_rates import ExchangeRateError, get_cad_exchange_rates
from core.services.market_data_service import MarketDataError, get_quote


_VALUE_PRECISION = Decimal("0.0001")
_PRICE_LIMIT = Decimal("1000000000000")
_VALUE_LIMIT = Decimal("100000000000000")
_VALUATION_FIELDS = (
    "market_price", "market_price_currency", "market_value", "market_value_currency", "unrealized_return",
)


def _quote_symbol(row):
    symbol = (row.symbol or "").strip().upper()
    if symbol in {"", "CASH", "CAD", "USD"} or (row.security_type or "").strip().upper() in {"CURRENCY", "CASH"}:
        return ""
    return symbol


def _quote_in_native_currency(symbol):
    quote = get_quote(symbol)
    currency = str(quote.get("currency") or "").strip()
    # Keep provider case, since some feeds distinguish major and minor units by case.
    if quote.get("currency_verified") is False or not re.fullmatch("[A-Z]{3}", currency):
        raise MarketDataError("Quote currency is unavailable or unsupported")
    try:
        price = Decimal(str(quote["price"]))
    except (DecimalException, KeyError, TypeError) as exc:
        raise MarketDataError("Quote price is invalid") from exc
    if not price.is_finite() or not 0 < price < _PRICE_LIMIT:
        raise MarketDataError("Quote price is invalid")
    return price, currency


def _save_valuation(row, price, currency, rate):
    market_value = (row.quantity * price * rate).quantize(_VALUE_PRECISION)
    gain = (market_value - row.book_value_cad).quantize(_VALUE_PRECISION)
    if max(abs(market_value), abs(gain)) >= _VALUE_LIMIT:
        raise ValueError("CAD valuation exceeds the supported range")

    # Network requests run before writes. Skip positions edited or reimported
    # while those requests were outstanding.
    original = {field: getattr(row, field) for field in _VALUATION_FIELDS}
    return HoldingSnapshot.objects.filter(
        pk=row.pk, user_id=row.user_id, as_of=row.as_of, symbol=row.symbol, security_type=row.security_type,
        quantity=row.quantity, book_value_cad=row.book_value_cad, imported_at=row.imported_at, **original,
    ).update(
        market_price=price, market_price_currency=currency,
        market_value=market_value, market_value_currency="CAD", unrealized_return=gain,
        source_filename="market_data_refresh", imported_at=timezone.now(),
    )


def refresh_position_values(rows):
    eligible = [(row, _quote_symbol(row)) for row in rows]
    eligible = [(row, symbol) for row, symbol in eligible if symbol]
    symbols = sorted({symbol for _, symbol in eligible})
    quotes, prices, errors = {}, {}, []
    for symbol in symbols:
        try:
            quotes[symbol] = _quote_in_native_currency(symbol)
        except MarketDataError as exc:
            errors.append(f"{symbol}: {exc}")

    rates, fx_date, fx_error = {"CAD": Decimal(1)}, None, None
    if any(currency != "CAD" for _, currency in quotes.values()):
        try:
            fx_date, foreign_rates = get_cad_exchange_rates()
            rates.update(foreign_rates)
        except ExchangeRateError as exc:
            fx_error = str(exc)

    for symbol, (price, currency) in quotes.items():
        if currency not in rates:
            errors.append(f"{symbol}: {fx_error or f'No CAD exchange rate for {currency}'}")
            continue
        prices[symbol] = (price, currency, rates[currency])

    updated = 0
    for row, symbol in eligible:
        if symbol not in prices:
            continue
        try:
            saved = _save_valuation(row, *prices[symbol])
        except (ValueError, DecimalException) as exc:
            errors.append(f"{symbol}: {exc}")
            continue
        if not saved:
            errors.append(f"{symbol}: Position changed during refresh")
        updated += saved

    return {
        "symbols_requested": len(symbols),
        "symbols_priced": len(prices),
        "rows_updated": updated,
        "rows_skipped": len(eligible) - updated,
        "fx_as_of": fx_date.isoformat() if fx_date else None,
        "errors": errors,
    }
