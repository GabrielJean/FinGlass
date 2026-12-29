import math
import random
from dataclasses import dataclass
from statistics import median, median_low

from .config import load_raw_tax_constants
from .market import MarketYear, PathYear, first_depletion, summarize_shortfall
from .models import ASSET_CLASSES, INVESTMENT_ACCOUNTS, SimulationParameters


HISTORICAL_SOURCE = "https://pages.stern.nyu.edu/adamodar/New_Home_Page/datafile/histret.html"
# Damodaran's S&P 500 total return, 3-month T-bills, 10-year US Treasury
# total return and US inflation. Values are annual fractions in source order.
HISTORICAL_WINDOWS = (
    ("Dot-com bust (2000–2002)", (
        (-0.0903, 0.0582, 0.1666, 0.0344),
        (-0.1185, 0.0340, 0.0557, 0.0160),
        (-0.2197, 0.0161, 0.1512, 0.0248),
    )),
    ("Global financial crisis (2008–2010)", (
        (-0.3655, 0.0137, 0.2010, -0.0002),
        (0.2594, 0.0015, -0.1112, 0.0281),
        (0.1482, 0.0014, 0.0846, 0.0144),
    )),
)

# Illustrative annual exposures to independent equity and inflation shocks.
# The remaining variance comes from an independent asset-specific shock.
FACTOR_LOADINGS = (
    (0.0, 0.35),    # Cash
    (-0.15, -0.35), # Bonds
    (0.8, -0.10),   # Canadian equities
    (0.85, -0.10),  # US equities
    (0.8, -0.10),   # International equities
)
IDIOSYNCRATIC_LOADINGS = tuple(math.sqrt(1 - equity**2 - inflation**2) for equity, inflation in FACTOR_LOADINGS)


def box_muller_normal(mu: float, sigma: float, rng=random) -> float:
    """Generate a normal draw using the caller's random number generator."""
    u1 = max(1e-12, rng.random())
    u2 = rng.random()
    z0 = math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)
    return mu + (sigma * z0)


@dataclass
class MonteCarloSimulationResult:
    probability_of_success: float
    total_trials: int
    successful_trials: int
    percentiles: dict[str, list[float]]
    percentiles_real: dict[str, list[float]]
    years: list[int]
    depleted_trials: int
    shortfall: dict | None
    historical_replays: list[dict]
    crash_replay_success: bool
    crash_replay_ending_balance: float
    cash_wedge_ending_balance: float


def _percentiles_by_year(values_by_year: list[list[float]]) -> dict[str, list[float]]:
    percentiles = {"10th": [], "50th": [], "90th": []}
    for values in values_by_year:
        values.sort()
        for fraction, series in zip((0.1, 0.5, 0.9), percentiles.values()):
            series.append(round(values[int(fraction * len(values))], 2))
    return percentiles


def _typical_shortfall(shortfalls: list[dict], years: list[int], first_age: int) -> dict | None:
    if not shortfalls:
        return None

    year = median_low([item["first_year"] for item in shortfalls])
    return {
        "first_year": year,
        "first_age": first_age + years.index(year),
        "first_amount": round(median(item["first_amount"] for item in shortfalls), 2),
        "years_affected": median(item["years_affected"] for item in shortfalls),
        "first_episode_years": median(item["first_episode_years"] for item in shortfalls),
    }


def _historical_paths(
    baseline: MarketYear, n_years: int, retirement_index: int,
):
    for label, observations in HISTORICAL_WINDOWS:
        history = [
            MarketYear((cash, bonds, stocks, stocks, stocks), inflation)
            for stocks, cash, bonds, inflation in observations[:max(0, n_years - retirement_index)]
        ]
        if history:
            path = [baseline] * n_years
            path[retirement_index:retirement_index + len(history)] = history
            yield label, path, len(history)


def iter_market_paths(params: SimulationParameters, n_years: int, num_trials: int, random_seed: int = 42):
    """Yield seeded paths in trial order so comparisons can reuse the same draws."""
    rng = random.Random(random_seed)
    macro = params.macro
    means = tuple(getattr(macro, f"{asset}_mu") for asset in ASSET_CLASSES)
    deviations = tuple(getattr(macro, f"{asset}_sigma") for asset in ASSET_CLASSES)
    for _ in range(num_trials if n_years else 0):
        market_path = []
        for _ in range(n_years):
            equity_shock, inflation_shock = rng.gauss(0, 1), rng.gauss(0, 1)
            returns = tuple(
                max(-1.0, mean + sigma * (
                    equity * equity_shock + inflation * inflation_shock + residual * rng.gauss(0, 1)
                ))
                for mean, sigma, (equity, inflation), residual in zip(
                    means, deviations, FACTOR_LOADINGS, IDIOSYNCRATIC_LOADINGS
                )
            )
            inflation = max(-0.95, macro.general_inflation + macro.inflation_sigma * inflation_shock)
            market_path.append(MarketYear(returns, inflation))
        yield market_path


def run_monte_carlo_simulation(
    params: SimulationParameters,
    deterministic_yearly_rows: list,
    num_trials: int = 1000,
    random_seed: int = 42,
    *,
    raw_constants: dict | None = None,
) -> MonteCarloSimulationResult:
    """Project market paths through annual cash flow, taxes and account balances."""
    from .engine import _run_projection

    if num_trials < 1:
        raise ValueError("At least one simulation trial is required")
    if raw_constants is None:
        raw_constants = load_raw_tax_constants()

    macro = params.macro
    means = tuple(getattr(macro, f"{asset}_mu") for asset in ASSET_CLASSES)
    years = [row.year for row in deterministic_yearly_rows]
    n_years = len(years)
    nominal = [[] for _ in years]
    real = [[] for _ in years]
    depleted_trials = 0
    shortfalls = []

    for market_path in iter_market_paths(params, n_years, num_trials, random_seed):
        rows: list[PathYear] = _run_projection(params, raw_constants, market_path)
        for index, row in enumerate(rows):
            nominal[index].append(row.liquid_balance)
            real[index].append(row.liquid_balance / row.inflation_factor)
        depleted_trials += first_depletion(rows) is not None
        shortfall = summarize_shortfall(rows)
        if shortfall is not None:
            shortfalls.append(shortfall)

    primary = params.household.primary
    retirement_index = max(0, primary.retirement_age - primary.current_age)
    historical_replays = []
    crisis_path = None
    for label, market_path, years_replayed in _historical_paths(
        MarketYear(means, macro.general_inflation), n_years, retirement_index,
    ):
        rows = _run_projection(params, raw_constants, market_path)
        shortfall = summarize_shortfall(rows)
        depletion = first_depletion(rows)
        historical_replays.append({
            "label": label,
            "source_url": HISTORICAL_SOURCE,
            "years_replayed": years_replayed,
            "success": shortfall is None,
            "shortfall": shortfall,
            "first_depletion_year": depletion.year if depletion else None,
            "first_depletion_age": depletion.age if depletion else None,
            "ending_balance": round(rows[-1].liquid_balance, 2),
        })
        crisis_path = market_path

    # Preserve the crisis and cash-reserve API fields for existing consumers.
    crisis = historical_replays[-1] if historical_replays else None
    baseline_ending_balance = deterministic_yearly_rows[-1].liquid_net_worth if years else 0.0
    reserve_ending_balance = crisis["ending_balance"] if crisis else baseline_ending_balance
    if crisis_path and params.strategy.cash_wedge_years > 0:
        active_accounts = INVESTMENT_ACCOUNTS if params.household.spouse and params.household.marital_status == "COUPLE" else (
            account for account in INVESTMENT_ACCOUNTS if not account.startswith("spouse_")
        )
        initial_liquid = sum(
            getattr(params.accounts, "non_reg_market_value" if key == "non_reg" else key)
            for key in active_accounts
        )
        if initial_liquid > 0:
            cash_share = min(0.15, params.spending.go_go_spending * params.strategy.cash_wedge_years / initial_liquid)
            reserve = _run_projection(params, raw_constants, crisis_path, cash_share)
            reserve_ending_balance = reserve[-1].liquid_balance

    successful_trials = num_trials - len(shortfalls)
    return MonteCarloSimulationResult(
        probability_of_success=round(100.0 * successful_trials / num_trials, 1),
        total_trials=num_trials,
        successful_trials=successful_trials,
        percentiles=_percentiles_by_year(nominal),
        percentiles_real=_percentiles_by_year(real),
        years=years,
        depleted_trials=depleted_trials,
        shortfall=_typical_shortfall(shortfalls, years, primary.current_age),
        historical_replays=historical_replays,
        crash_replay_success=crisis["success"] if crisis else all(
            row.cash_gap <= (1 + macro.general_inflation) ** i for i, row in enumerate(deterministic_yearly_rows)
        ),
        crash_replay_ending_balance=round(crisis["ending_balance"] if crisis else baseline_ending_balance, 2),
        cash_wedge_ending_balance=round(reserve_ending_balance, 2),
    )
