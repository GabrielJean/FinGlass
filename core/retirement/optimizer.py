"""Bounded retirement searches over common Monte Carlo market paths."""

from dataclasses import dataclass, replace
from itertools import product
from math import ceil, floor

from .config import load_raw_tax_constants
from .engine import _run_projection, run_deterministic_projection
from .models import SimulationParameters
from .monte_carlo import iter_market_paths


GOALS = ("retirement_age", "spending", "savings", "benefits", "withdrawals")
TARGETS = (80, 90, 95, 99)
BENEFIT_OBJECTIVES = ("success", "estate", "taxes")
SCREENING_TRIALS = 40
CONFIRMATION_TRIALS = 1000
SHORTLIST_SIZE = 3
BOUNDARY_CONFIRMATIONS = 3

SPENDING_FIELDS = ("go_go_spending", "slow_go_spending", "no_go_spending")
STRATEGY_FIELDS = ("mode", "withdrawal_priority", "target_taxable_ceiling_type")


@dataclass
class Candidate:
    params: SimulationParameters
    values: dict
    changes: dict
    lifetime_taxes: float = 0.0
    after_tax_estate: float = 0.0
    screening_successes: int = 0
    confirmed_successes: int = 0

    def result(self, total_trials):
        return {
            "changes": self.changes,
            "values": {key: round(value, 2) if isinstance(value, float) else value for key, value in self.values.items()},
            "success_rate": round(self.confirmed_successes * 100 / total_trials, 1),
            "successful_trials": self.confirmed_successes,
            "total_trials": total_trials,
            "lifetime_taxes": round(self.lifetime_taxes, 2),
            "after_tax_estate": round(self.after_tax_estate, 2),
        }


def _spending_field(age):
    if age < 75:
        return SPENDING_FIELDS[0]
    if age < 85:
        return SPENDING_FIELDS[1]
    return SPENDING_FIELDS[2]


def _strategy_values(strategy):
    return {field: getattr(strategy, field) for field in STRATEGY_FIELDS}


def _baseline(params, goal):
    primary = params.household.primary
    if goal == "retirement_age":
        values = {"retirement_age": primary.retirement_age}
    elif goal == "spending":
        field = _spending_field(max(primary.current_age, primary.retirement_age))
        values = {"monthly_spending": getattr(params.spending, field) / 12}
    elif goal == "savings":
        values = {"additional_savings": 0}
    elif goal == "benefits":
        values = {"qpp_start_age": primary.qpp_start_age, "oas_start_age": primary.oas_start_age}
    else:
        values = _strategy_values(params.strategy)
    return Candidate(params, values, {})


def _primary_candidate(base, **values):
    params = base.params
    household = replace(params.household, primary=replace(params.household.primary, **values))
    changes = {f"primary.{key}": value for key, value in values.items() if value != base.values[key]}
    return Candidate(replace(params, household=household), values, changes)


def _spending_candidate(base, monthly):
    params = base.params
    delta = (monthly - base.values["monthly_spending"]) * 12
    spending = {
        field: max(0.0, round(getattr(params.spending, field) + delta, 2))
        for field in SPENDING_FIELDS
    }
    changes = {
        f"spending.{field}": value for field, value in spending.items()
        if value != getattr(params.spending, field)
    }
    return Candidate(replace(params, spending=replace(params.spending, **spending)), {"monthly_spending": monthly}, changes)


def _savings_candidate(base, amount):
    params = base.params
    accounts = replace(
        params.accounts,
        non_reg_market_value=params.accounts.non_reg_market_value + amount,
        non_reg_acb=params.accounts.non_reg_acb + amount,
    )
    return Candidate(replace(params, accounts=accounts), {"additional_savings": amount}, {"additional_savings": amount})


def _successes(candidate, raw_constants, paths):
    return sum(
        not _run_projection(candidate.params, raw_constants, path, stop_at_shortfall=True)[-1].has_shortfall
        for path in paths
    )


def _assess(candidate, raw_constants, paths):
    rows, scorecard = run_deterministic_projection(candidate.params, raw_constants)
    inflation = 1 + candidate.params.macro.general_inflation
    candidate.lifetime_taxes = sum(row.total_taxes_and_clawbacks / inflation**row.t for row in rows)
    candidate.after_tax_estate = scorecard.net_after_tax_estate / inflation**rows[-1].t
    candidate.screening_successes = _successes(candidate, raw_constants, paths)


def _objective(candidate, goal, benefit_objective, successes):
    if goal == "retirement_age":
        return -candidate.values["retirement_age"]
    if goal == "spending":
        return candidate.values["monthly_spending"]
    if goal == "savings":
        return -candidate.values["additional_savings"]
    if goal == "withdrawals" or benefit_objective == "taxes":
        return -candidate.lifetime_taxes
    if benefit_objective == "estate":
        return candidate.after_tax_estate
    return successes


def _shortlist(candidates, passes, rank):
    """Keep the preferred screen, a near miss, and a strong fallback when available."""
    successful = sorted((candidate for candidate in candidates if passes(candidate)), key=rank, reverse=True)
    risky = sorted(
        (candidate for candidate in candidates if not passes(candidate)),
        key=lambda candidate: (candidate.screening_successes, rank(candidate)),
        reverse=True,
    )
    selected = successful[:1]
    if risky and (not successful or rank(risky[0]) > rank(successful[0])):
        selected.append(risky[0])
    by_success = sorted(
        candidates, key=lambda candidate: (candidate.screening_successes, rank(candidate)), reverse=True,
    )
    for candidate in [*by_success[:1], *successful, *risky]:
        if len(selected) == SHORTLIST_SIZE:
            break
        if candidate not in selected:
            selected.append(candidate)
    return selected


def _screen_money(make_candidate, screen, passes, anchor_points, step, maximize):
    """Screen a fixed coarse grid and refine its best passing boundary."""
    levels = sorted(anchor_points, reverse=maximize)
    results = [screen(make_candidate(level * step)) for level in levels]
    boundary = next((index for index, candidate in enumerate(results) if passes(candidate)), 0)
    if boundary == 0:
        return
    preferred, feasible = levels[boundary - 1], levels[boundary]
    while abs(preferred - feasible) > 1:
        midpoint = (preferred + feasible) // 2
        if passes(screen(make_candidate(midpoint * step))):
            feasible = midpoint
        else:
            preferred = midpoint


def _benefit_ages(planned, current, horizon, minimum, maximum):
    if planned < current:
        return (planned,)
    first, last = max(current, minimum), min(horizon, maximum)
    return tuple(range(first, last + 1)) or (planned,)


def _age_range(ages):
    return f"{ages[0]}–{ages[-1]}" if len(ages) > 1 else str(ages[0])


def _spending_upper_limit(base, step):
    return min(100_000, max(15_000, ceil((base.values["monthly_spending"] + 5_000) / step) * step))


def _screen_goal(base, goal, screen, passes):
    primary = base.params.household.primary
    current = primary.current_age
    horizon = max(current, primary.life_expectancy_age)
    if goal == "retirement_age":
        if primary.retirement_age < current:
            return (
                f"Age {primary.retirement_age} (already retired)",
                "The primary retirement age is held at the recorded age when retirement has already started.",
            )
        last = min(horizon, max(75, current, primary.retirement_age))
        for age in range(current, last + 1):
            screen(_primary_candidate(base, retirement_age=age))
        return (
            f"Ages {current}–{last} in one-year steps, plus the base plan",
            "Only the primary retirement age changes.",
        )
    if goal == "spending":
        step = 100
        upper = _spending_upper_limit(base, step)
        anchors = {round(index * (upper // step) / 12) for index in range(13)}
        _screen_money(lambda amount: _spending_candidate(base, amount), screen, passes, anchors, step, True)
        return (
            f"$0–${upper:,}/month, refined in $100 steps near the screened threshold, plus the base plan",
            "The amount is the first projected retirement spending phase. The same dollar change applies to all three phases with a $0 floor.",
        )
    if goal == "savings":
        step = 5_000
        anchors = (0, 10, 20, 50, 100, 200, 400, 600, 1000)
        _screen_money(lambda amount: _savings_candidate(base, amount), screen, passes, anchors, step, False)
        return (
            "$0–$5,000,000 upfront, refined in $5,000 steps near the screened threshold",
            "Added savings go into the initial non-registered balance and adjusted cost base in equal amounts.",
        )
    if goal == "benefits":
        qpp = _benefit_ages(primary.qpp_start_age, current, horizon, 60, 72)
        oas = _benefit_ages(primary.oas_start_age, current, horizon, 65, 70)
        for qpp_age, oas_age in product(qpp, oas):
            screen(_primary_candidate(base, qpp_start_age=qpp_age, oas_start_age=oas_age))
        return (
            f"Primary QPP ages {_age_range(qpp)} and OAS ages {_age_range(oas)} in one-year steps, plus the base plan",
            "The search keeps primary benefits already in pay at their recorded start ages and limits new start ages to the projection horizon where possible.",
        )

    base_strategy = base.params.strategy
    for priority in ("STANDARD", "CLAWBACK_SHIELD"):
        for mode, ceiling in (
            ("STANDARD", base_strategy.target_taxable_ceiling_type),
            ("RRSP_MELTDOWN", "BRACKET_2"),
            ("RRSP_MELTDOWN", "OAS_CLAWBACK"),
        ):
            strategy = replace(base_strategy, mode=mode, withdrawal_priority=priority, target_taxable_ceiling_type=ceiling)
            values = _strategy_values(strategy)
            screen(Candidate(replace(base.params, strategy=strategy), values, values))
    return (
        "Standard and RRSP meltdown with both priorities and both meltdown tax ceilings, plus the base plan",
        "Each distinct withdrawal option is confirmed. The ceiling affects RRSP meltdown only.",
    )


def _confirm_boundary(base, goal, confirmed, screen, confirm, passes):
    """Narrow the gap between passing and more ambitious fully evaluated plans."""
    if goal == "retirement_age":
        field, step = "retirement_age", 1
        lower = base.params.household.primary.current_age
        upper = base.params.household.primary.life_expectancy_age
        make_candidate = lambda value: _primary_candidate(base, retirement_age=value)
    elif goal == "spending":
        field, step = "monthly_spending", 100
        lower, upper = 0, _spending_upper_limit(base, step)
        make_candidate = lambda value: _spending_candidate(base, value)
    elif goal == "savings":
        field, step = "additional_savings", 5_000
        lower, upper = 0, 5_000_000
        make_candidate = lambda value: _savings_candidate(base, value)
    else:
        return

    def preference(candidate):
        value = candidate.values[field]
        return value if goal == "spending" else -value

    for _ in range(BOUNDARY_CONFIRMATIONS):
        best = max((candidate for candidate in confirmed if passes(candidate)), key=preference, default=None)
        if best is None:
            return
        near_miss = min((
            candidate for candidate in confirmed
            if preference(candidate) > preference(best) and not passes(candidate)
        ), key=preference, default=None)
        if near_miss is None:
            return
        low, high = sorted((best.values[field], near_miss.values[field]))
        first = max(ceil(lower / step), floor(low / step) + 1)
        last = min(floor(upper / step), ceil(high / step) - 1)
        if first > last:
            return
        candidate = screen(make_candidate(((first + last) // 2) * step))
        confirm(candidate)
        confirmed.append(candidate)


def optimize_retirement(params, goal, target, benefit_objective="success"):
    """Return the best confirmed candidate and the results for the original plan."""
    if goal not in GOALS:
        raise ValueError("Invalid retirement optimizer goal")
    if type(target) is not int or target not in TARGETS:
        raise ValueError("Target success must be 80, 90, 95, or 99")
    if benefit_objective not in BENEFIT_OBJECTIVES:
        raise ValueError("Invalid retirement optimizer benefit objective")

    raw_constants = load_raw_tax_constants()
    primary = params.household.primary
    horizon = max(1, primary.life_expectancy_age - primary.current_age + 1)
    paths = list(iter_market_paths(params, horizon, CONFIRMATION_TRIALS))
    screening_paths = paths[:SCREENING_TRIALS]
    base = _baseline(params, goal)
    assessed = {}

    def screen(candidate):
        key = tuple(candidate.values.values())
        if key not in assessed:
            _assess(candidate, raw_constants, screening_paths)
            assessed[key] = candidate
        return assessed[key]

    def passes_screen(candidate):
        return candidate.screening_successes * 100 >= target * SCREENING_TRIALS

    def screening_rank(candidate):
        successes = candidate.screening_successes
        return _objective(candidate, goal, benefit_objective, successes), successes, not candidate.changes

    screen(base)
    search_range, assumption = _screen_goal(base, goal, screen, passes_screen)
    options = [candidate for candidate in assessed.values() if candidate is not base]
    shortlisted = options if goal == "withdrawals" else _shortlist(options, passes_screen, screening_rank)
    confirmed = [base, *shortlisted]
    remaining_paths = paths[SCREENING_TRIALS:]

    def confirm(candidate):
        candidate.confirmed_successes = candidate.screening_successes + _successes(candidate, raw_constants, remaining_paths)

    def passes_confirmation(candidate):
        return candidate.confirmed_successes * 100 >= target * CONFIRMATION_TRIALS

    for candidate in confirmed:
        confirm(candidate)
    _confirm_boundary(base, goal, confirmed, screen, confirm, passes_confirmation)
    passing = [candidate for candidate in confirmed if passes_confirmation(candidate)]

    def confirmed_rank(candidate):
        successes = candidate.confirmed_successes
        preference = _objective(candidate, goal, benefit_objective, successes)
        return (preference, successes, not candidate.changes) if passing else (successes, not candidate.changes, preference)

    result = max(passing or confirmed, key=confirmed_rank)
    result_payload = result.result(CONFIRMATION_TRIALS)
    return {
        "goal": goal,
        "target": target,
        "benefit_objective": benefit_objective,
        "screening_trials": SCREENING_TRIALS,
        "confirmation_trials": CONFIRMATION_TRIALS,
        "screened_candidates": len(assessed),
        "confirmed_candidates": len(confirmed),
        "search_range": search_range,
        "assumptions": [
            assumption,
            f"The current draft starts at age {primary.current_age} and projects through age "
            f"{max(primary.current_age, primary.life_expectancy_age)} with "
            f"{params.macro.general_inflation:.2%} expected inflation.",
            f"The draft allows a {params.spending.downturn_reduction_pct:.2%} retirement spending reduction "
            "after a down market year. Other inputs follow the draft.",
            "Options share the same seeded market paths. Screening uses the first trials of confirmation.",
            "A trial succeeds when it funds every year's permitted spending within $1 in today's dollars.",
            "The search uses a shortlist for age, spending, savings and benefits. For age and dollar goals, it may confirm more options near the target.",
            "Taxes and after-tax estate use the deterministic projection in today's dollars. Lifetime taxes include OAS clawbacks and exclude terminal taxes.",
        ],
        "baseline": base.result(CONFIRMATION_TRIALS),
        "result": result_payload,
        "meets_target": bool(passing),
        "gap_percentage_points": round(max(0, target - result_payload["success_rate"]), 1),
    }
