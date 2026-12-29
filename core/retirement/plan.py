"""Normalize saved retirement plans and inputs to the simulation."""

from dataclasses import asdict
from math import isfinite

from .models import (
    AccountBalances,
    ASSET_CLASSES,
    AssetAllocation,
    HouseholdProfile,
    INVESTMENT_ACCOUNTS,
    LumpyEvent,
    MacroAssumptions,
    PersonProfile,
    SimulationParameters,
    SpendingProfile,
    StrategyConfig,
)


_PRIMARY_DEFAULTS = asdict(PersonProfile())
_SPOUSE_DEFAULTS = asdict(PersonProfile(
    name="Spouse", birth_year=1968, current_age=58,
    earned_income_current=60000.0, qpp_monthly_at_65=1100.0,
))
_HOUSEHOLD_DEFAULTS = asdict(HouseholdProfile())
del _HOUSEHOLD_DEFAULTS["primary"], _HOUSEHOLD_DEFAULTS["spouse"]
_MACRO_DEFAULTS = {
    field: getattr(MacroAssumptions(), field)
    for field in ("general_inflation", "wage_growth", "real_estate_appreciation", "inflation_sigma")
}
_ALLOCATION_DEFAULTS = asdict(AssetAllocation())
_ACCOUNT_DEFAULTS = asdict(AccountBalances())
_SPENDING_DEFAULTS = asdict(SpendingProfile())
_STRATEGY_DEFAULTS = asdict(StrategyConfig())
_EVENT_DEFAULTS = asdict(LumpyEvent(id="", label="Expense", type="OUTFLOW_EXPENSE", amount=0.0, recurrence="ONE_TIME"))


def spouse_profile_defaults():
    return _SPOUSE_DEFAULTS.copy()


def _object(value):
    return value if isinstance(value, dict) else {}


def parse_plan_bool(value, field):
    normalized = str(value).strip().lower()
    if normalized in ("true", "1"):
        return True
    if normalized in ("false", "0"):
        return False
    raise ValueError(f"{field} must be true or false")


def _whole_number(value, field):
    if isinstance(value, bool):
        raise ValueError(f"{field} must be a whole number")
    if isinstance(value, float):
        if not value.is_integer():
            raise ValueError(f"{field} must be a whole number")
        return int(value)
    try:
        return int(str(value).strip())
    except ValueError as exc:
        raise ValueError(f"{field} must be a whole number") from exc


def validate_plan_shape(data):
    if not isinstance(data, dict):
        raise ValueError("plan_data must be an object")
    for section in ("household", "macro", "allocation", "account_allocations", "accounts", "spending", "strategy"):
        if data.get(section) is not None and not isinstance(data[section], dict):
            raise ValueError(f"{section} must be an object")
    for key, allocation in (data.get("account_allocations") or {}).items():
        if key not in INVESTMENT_ACCOUNTS or not isinstance(allocation, dict):
            raise ValueError(f"Invalid account allocation for {key}")
    household = data.get("household") or {}
    for section in ("primary", "spouse"):
        if household.get(section) is not None and not isinstance(household[section], dict):
            raise ValueError(f"household.{section} must be an object")
    events = data.get("lumpy_events")
    if events is not None and (not isinstance(events, list) or any(not isinstance(event, dict) for event in events)):
        raise ValueError("lumpy_events must be an array of objects")
    return data


def _normalize_fields(data, defaults):
    result = _object(data).copy()
    for field, default in defaults.items():
        value = result.get(field, default)
        if default is None:
            if value is None or value == "":
                normalized = None
            elif field == "annual_investment_contribution":
                normalized = float(value)
            else:
                normalized = _whole_number(value, field)
        elif value is None or value == "":
            normalized = default
        elif isinstance(default, bool):
            normalized = parse_plan_bool(value, field)
        elif isinstance(default, int):
            normalized = _whole_number(value, field)
        else:
            normalized = type(default)(value)
        if isinstance(normalized, (float, int)) and not isfinite(normalized):
            raise ValueError(f"{field} must be a finite number")
        result[field] = normalized
    return result


def normalize_plan_data(data):
    """Fill missing assumptions while retaining supported explicit values and extra saved keys."""
    data = _object(data)
    household = _normalize_fields(data.get("household"), _HOUSEHOLD_DEFAULTS)
    household["primary"] = _normalize_fields(household.get("primary"), _PRIMARY_DEFAULTS)
    spouse = _object(household.get("spouse"))
    household["spouse"] = _normalize_fields(spouse, _SPOUSE_DEFAULTS) if spouse else None
    events = data.get("lumpy_events")
    macro = _normalize_fields(data.get("macro"), _MACRO_DEFAULTS)
    spending = _normalize_fields(data.get("spending"), _SPENDING_DEFAULTS)
    accounts = _normalize_fields(data.get("accounts"), _ACCOUNT_DEFAULTS)
    allocation = _normalize_fields(data.get("allocation"), _ALLOCATION_DEFAULTS)
    account_allocations = {
        account: _normalize_fields(settings, _fields(allocation, _ALLOCATION_DEFAULTS))
        for account, settings in _object(data.get("account_allocations")).items()
        if account in INVESTMENT_ACCOUNTS
    }
    for mix in (allocation, *account_allocations.values()):
        if any(not 0 <= mix[field] <= 1 for field in (*ASSET_CLASSES, "mer")):
            raise ValueError("Allocation weights and fees must be between 0% and 100%")
    for person in (household["primary"], household["spouse"]):
        if person is None:
            continue
        if any(not 0 <= person[field] <= 120 for field in ("current_age", "retirement_age", "life_expectancy_age")):
            raise ValueError("Projection ages must be between 0 and 120")
        if (person["annual_investment_contribution"] or 0) < 0 or person["annual_rrsp_contribution"] < 0:
            raise ValueError("Annual investment contributions must be non-negative")
    if accounts["rrsp_room"] < 0:
        raise ValueError("RRSP contribution room must be non-negative")
    if not 0 <= spending["downturn_reduction_pct"] <= 1:
        raise ValueError("Downturn spending reduction must be between 0% and 100%")
    if not 0 <= macro["inflation_sigma"] <= 1:
        raise ValueError("Inflation volatility must be between 0% and 100%")
    for field in ("general_inflation", "wage_growth", "real_estate_appreciation"):
        if not -1 < macro[field] <= 1:
            raise ValueError(f"{field} must be above -100% and at most 100%")
    return {
        **data,
        "household": household,
        "macro": macro,
        "allocation": allocation,
        "account_allocations": account_allocations,
        "accounts": accounts,
        "spending": spending,
        "strategy": _normalize_fields(data.get("strategy"), _STRATEGY_DEFAULTS),
        "lumpy_events": [
            _normalize_fields(event, _EVENT_DEFAULTS)
            for event in events if isinstance(event, dict)
        ] if isinstance(events, list) else [],
    }


def _fields(data, defaults):
    return {field: data[field] for field in defaults}


def parse_simulation_parameters(data):
    plan = normalize_plan_data(data)
    profiles = plan["household"]
    spouse = None
    if profiles["marital_status"] == "COUPLE" and profiles["spouse"] is not None:
        spouse = PersonProfile(**_fields(profiles["spouse"], _SPOUSE_DEFAULTS))
    return SimulationParameters(
        household=HouseholdProfile(
            **_fields(profiles, _HOUSEHOLD_DEFAULTS),
            primary=PersonProfile(**_fields(profiles["primary"], _PRIMARY_DEFAULTS)),
            spouse=spouse,
        ),
        macro=MacroAssumptions(**_fields(plan["macro"], _MACRO_DEFAULTS)),
        allocation=AssetAllocation(**_fields(plan["allocation"], _ALLOCATION_DEFAULTS)),
        account_allocations={
            account: AssetAllocation(**_fields(settings, _ALLOCATION_DEFAULTS))
            for account, settings in plan["account_allocations"].items()
        },
        accounts=AccountBalances(**_fields(plan["accounts"], _ACCOUNT_DEFAULTS)),
        spending=SpendingProfile(**_fields(plan["spending"], _SPENDING_DEFAULTS)),
        strategy=StrategyConfig(**_fields(plan["strategy"], _STRATEGY_DEFAULTS)),
        lumpy_events=[
            LumpyEvent(**_fields(event, _EVENT_DEFAULTS))
            for event in plan["lumpy_events"] if event["amount"]
        ],
    )
