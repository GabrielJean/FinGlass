import json
from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO
from unittest.mock import patch

from core.services.financial_calendar import financial_today
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase

from core.models import HoldingSnapshot
from core.services.exchange_rates import DAILY_RATES_URL, ExchangeRateError, get_cad_exchange_rates
from core.services.market_data_service import _fetch_yahoo_quote


class HoldingValuationTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_holding")
        self.client.force_login(self.user)
        self.as_of = date(2025, 1, 10)

    def holding(self, symbol, **overrides):
        values = {
            "user": self.user, "as_of": self.as_of, "account_name": "Synthetic account",
            "account_number": "ACT10000001", "symbol": symbol, "quantity": 2,
            "book_value_cad": 200, "market_price": 150, "market_price_currency": "CAD",
            "market_value": 300, "market_value_currency": "CAD", "unrealized_return": 100,
        }
        return HoldingSnapshot.objects.create(**(values | overrides))

    def refresh(self):
        response = self.client.post("/api/holdings/refresh-market-values")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_refresh_stores_native_quotes_and_cad_market_values(self):
        usd = self.holding("SYNUS")
        second_usd = self.holding("SYNUS", account_number="ACT10000002", quantity=1, book_value_cad=120)
        cad = self.holding("SYNCAD")
        cash = self.holding("CAD", security_type="CURRENCY")
        quotes = {"SYNUS": {"price": 100, "currency": "USD"}, "SYNCAD": {"price": 125, "currency": "CAD"}}
        rate_date = date(2025, 1, 9)
        with (
            patch("core.services.holdings_valuation.get_quote", side_effect=quotes.__getitem__) as quote,
            patch("core.services.holdings_valuation.get_cad_exchange_rates", return_value=(rate_date, {"USD": Decimal("1.375")})) as fx,
        ):
            result = self.refresh()

        self.assertEqual(quote.call_count, 2)
        fx.assert_called_once_with()
        self.assertEqual((result["rows_updated"], result["rows_skipped"], result["errors"]), (3, 0, []))
        self.assertEqual(result["fx_as_of"], "2025-01-09")
        usd.refresh_from_db()
        second_usd.refresh_from_db()
        cad.refresh_from_db()
        cash.refresh_from_db()
        self.assertEqual((usd.market_price, usd.market_price_currency), (Decimal(100), "USD"))
        self.assertEqual((usd.market_value, usd.market_value_currency, usd.unrealized_return), (Decimal(275), "CAD", Decimal(75)))
        self.assertEqual(second_usd.market_value, Decimal("137.5"))
        self.assertEqual(cad.market_value, Decimal(250))
        self.assertEqual(cash.market_value, Decimal(300))
        dashboard = self.client.get("/api/accounts/dashboard").json()["summary"]
        self.assertEqual(dashboard["market_value"], 962.5)
        self.assertEqual(dashboard["positions_without_cad_value"], 0)

    def test_refresh_keeps_saved_values_when_rates_are_missing_or_quote_is_unverified(self):
        usd = self.holding("SYNUS")
        uncertain = self.holding("SYNLSE", market_value_currency="GBP")
        cad = self.holding("SYNCAD")
        quotes = {
            "SYNUS": {"price": 100, "currency": "USD"},
            "SYNLSE": {"price": 100, "currency": "GBp"},
            "SYNCAD": {"price": 125, "currency": "CAD"},
        }
        with (
            patch("core.services.holdings_valuation.get_quote", side_effect=quotes.__getitem__),
            patch("core.services.holdings_valuation.get_cad_exchange_rates", side_effect=ExchangeRateError("Synthetic unavailable rate")),
        ):
            result = self.refresh()
        self.assertEqual((result["rows_updated"], result["rows_skipped"]), (1, 2))
        self.assertEqual(len(result["errors"]), 2)
        usd.refresh_from_db()
        uncertain.refresh_from_db()
        cad.refresh_from_db()
        self.assertEqual((usd.market_price, usd.market_value, usd.unrealized_return), (Decimal(150), Decimal(300), Decimal(100)))
        self.assertEqual((uncertain.market_value, uncertain.market_value_currency), (Decimal(300), "GBP"))
        self.assertEqual(cad.market_value, Decimal(250))
        dashboard = self.client.get("/api/accounts/dashboard").json()
        self.assertEqual(dashboard["summary"]["positions"], 3)
        self.assertEqual(dashboard["summary"]["positions_without_cad_value"], 1)
        self.assertEqual(dashboard["summary"]["market_value"], 550)
        self.assertEqual(dashboard["summary"]["book_value_cad"], 400)
        self.assertEqual(dashboard["summary"]["unrealized_return"], 150)
        self.assertNotIn("SYNLSE", {holding["symbol"] for holding in dashboard["holdings_securities"]})

    def test_refresh_does_not_overwrite_a_position_edited_during_lookup(self):
        position = self.holding("SYNEDIT")

        def quote(symbol):
            HoldingSnapshot.objects.filter(pk=position.pk).update(quantity=3, market_value=450)
            return {"price": 125, "currency": "CAD"}

        with patch("core.services.holdings_valuation.get_quote", side_effect=quote):
            result = self.refresh()

        self.assertEqual((result["rows_updated"], result["rows_skipped"]), (0, 1))
        position.refresh_from_db()
        self.assertEqual((position.quantity, position.market_value), (Decimal(3), Decimal(450)))

    def test_dashboard_history_aggregates_cad_values_for_the_signed_in_user(self):
        latest = self.as_of
        zero_value_date = latest - timedelta(days=2)
        foreign_only_date = latest - timedelta(days=3)
        oldest = latest - timedelta(days=5)
        self.holding("SYNONE", market_value=Decimal("45.67891"), market_value_currency=" cad ")
        self.holding("SYNTWO", account_number="ACT10000002", market_value=20, market_value_currency=None)
        self.holding("SYNTHREE", market_value=10, market_value_currency="   ")
        self.holding("SYNUS", market_value=500, market_value_currency="USD")
        self.holding("SYNZERO", as_of=zero_value_date, market_value=0)
        self.holding("SYNEU", as_of=foreign_only_date, market_value_currency="EUR")
        self.holding("SYNOLD", as_of=oldest, market_value=12)

        other_user = get_user_model().objects.create_user(username="synthetic_other_holdings")
        self.holding("SYNONE", user=other_user, market_value=400)
        self.holding("SYNOLDER", user=other_user, as_of=foreign_only_date)

        response = self.client.get("/api/accounts/dashboard")
        self.assertEqual(response.status_code, 200)
        dashboard = response.json()
        self.assertEqual(dashboard["portfolio_history"], [
            {"as_of": oldest.isoformat(), "market_value": 12},
            {"as_of": zero_value_date.isoformat(), "market_value": 0},
            {"as_of": latest.isoformat(), "market_value": 75.6789},
        ])
        self.assertEqual(dashboard["portfolio_history"][-1]["market_value"], dashboard["summary"]["market_value"])

    def test_dashboard_history_caps_the_latest_valued_dates(self):
        dates = [self.as_of + timedelta(days=offset) for offset in range(20)]
        for market_value, as_of in enumerate(dates):
            self.holding("SYNCAD", as_of=as_of, market_value=market_value)
        foreign_only_date = dates[-1] + timedelta(days=1)
        self.holding("SYNUS", as_of=foreign_only_date, market_value_currency=" USD ")

        response = self.client.get("/api/accounts/dashboard")
        self.assertEqual(response.status_code, 200)
        dashboard = response.json()
        self.assertEqual(dashboard["as_of"], foreign_only_date.isoformat())
        self.assertEqual(dashboard["portfolio_history"], [
            {"as_of": as_of.isoformat(), "market_value": market_value}
            for market_value, as_of in enumerate(dates[2:], start=2)
        ])

    def test_dashboard_history_is_empty_without_snapshots(self):
        response = self.client.get("/api/accounts/dashboard")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["portfolio_history"], [])


class ExchangeRateTests(TestCase):
    def test_rates_use_latest_observation_and_cache_the_result(self):
        current = financial_today()
        old = current - timedelta(days=20)
        payload = {"observations": [
            {"d": old.isoformat(), "FXAAACAD": {"v": "9"}},
            {"d": current.isoformat(), "FXUSDCAD": {"v": "1.375"}, "FXEURCAD": {"v": "NaN"}},
        ]}
        self.addCleanup(cache.delete, "holdings:cad_exchange_rates")
        cache.delete("holdings:cad_exchange_rates")
        with patch("core.services.exchange_rates.urlopen", return_value=BytesIO(json.dumps(payload).encode())) as request:
            self.assertEqual(get_cad_exchange_rates(), (current, {"USD": Decimal("1.375")}))
            self.assertEqual(get_cad_exchange_rates(), (current, {"USD": Decimal("1.375")}))
        request.assert_called_once_with(DAILY_RATES_URL, timeout=6)

    def test_stale_exchange_rates_are_not_used(self):
        self.addCleanup(cache.delete, "holdings:cad_exchange_rates")
        cache.delete("holdings:cad_exchange_rates")
        stale = financial_today() - timedelta(days=20)
        payload = {"observations": [{"d": stale.isoformat(), "FXUSDCAD": {"v": "1.2"}}]}
        with patch("core.services.exchange_rates.urlopen", return_value=BytesIO(json.dumps(payload).encode())):
            with self.assertRaisesMessage(ExchangeRateError, "out of date"):
                get_cad_exchange_rates()

    def test_yahoo_preserves_quote_unit_and_missing_currency(self):
        for meta, expected in (({"currency": "GBp"}, "GBp"), ({}, None)):
            payload = {"chart": {"result": [{"meta": {"regularMarketPrice": 100, **meta}}]}}
            response = BytesIO(json.dumps(payload).encode())
            response.status = 200
            with patch("core.services.market_data_service.urlopen", return_value=response):
                self.assertEqual(_fetch_yahoo_quote("SYNLSE")["currency"], expected)
