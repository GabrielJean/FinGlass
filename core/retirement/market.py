"""Annual market assumptions shared by randomized and historical paths."""

from dataclasses import dataclass

from .models import ASSET_CLASSES, INVESTMENT_ACCOUNTS, SimulationParameters


@dataclass(frozen=True, slots=True)
class MarketYear:
    returns: tuple[float, ...]
    inflation: float


@dataclass(frozen=True, slots=True)
class PathYear:
    year: int
    age: int
    inflation_factor: float
    cash_gap: float
    liquid_balance: float

    @property
    def has_shortfall(self) -> bool:
        return self.cash_gap > self.inflation_factor


def account_return_rates(params: SimulationParameters, market: MarketYear | None, cash_share: float):
    """Return end-of-year growth rates in investment account order."""
    for account in INVESTMENT_ACCOUNTS:
        allocation = params.account_allocations.get(account, params.allocation)
        if market is None:
            rate = allocation.get_portfolio_expected_return(params.macro)
        else:
            rate = sum(
                getattr(allocation, asset) * value
                for asset, value in zip(ASSET_CLASSES, market.returns)
            ) - allocation.mer
            rate += cash_share * (market.returns[0] - allocation.mer - rate)
        if account == "non_reg":
            # Interest and dividends are paid as cash and taxed by the solver.
            rate -= params.accounts.interest_yield + params.accounts.eligible_dividend_yield
        yield max(-1.0, rate)


def first_depletion(path: list[PathYear]) -> PathYear | None:
    return next((row for row in path if row.liquid_balance <= 0.0), None)


def summarize_shortfall(path: list[PathYear]) -> dict | None:
    affected = [index for index, row in enumerate(path) if row.has_shortfall]
    if not affected:
        return None

    first_index = affected[0]
    first = path[first_index]
    episode_years = 0
    for offset, index in enumerate(affected):
        if index != first_index + offset:
            break
        episode_years += 1
    return {
        "first_year": first.year,
        "first_age": first.age,
        "first_amount": round(first.cash_gap / first.inflation_factor, 2),
        "years_affected": len(affected),
        "first_episode_years": episode_years,
    }
