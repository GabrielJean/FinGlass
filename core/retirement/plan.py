"""Normalize saved retirement plans and inputs to the simulation."""

from dataclasses import asdict
from math import isfinite

from .models import (
    AccountBalances,
    AssetAllocation,
    HouseholdProfile,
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
    for field in ("general_inflation", "wage_growth", "real_estate_appreciation")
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


def _normalize_fields(data, defaults):
    result = _object(data).copy()
    for field, default in defaults.items():
        value = result.get(field, default)
        if default is None:
            # The nullable fields in these sections are optional integer inputs.
            normalized = None if value is None or value == "" else int(value)
        elif value is None or value == "":
            normalized = default
        elif isinstance(default, bool):
            if isinstance(value, str) and value.lower() in ("true", "false", "1", "0"):
                normalized = value.lower() in ("true", "1")
            else:
                normalized = bool(value)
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
    return {
        **data,
        "household": household,
        "macro": _normalize_fields(data.get("macro"), _MACRO_DEFAULTS),
        "allocation": _normalize_fields(data.get("allocation"), _ALLOCATION_DEFAULTS),
        "accounts": _normalize_fields(data.get("accounts"), _ACCOUNT_DEFAULTS),
        "spending": _normalize_fields(data.get("spending"), _SPENDING_DEFAULTS),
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
        accounts=AccountBalances(**_fields(plan["accounts"], _ACCOUNT_DEFAULTS)),
        spending=SpendingProfile(**_fields(plan["spending"], _SPENDING_DEFAULTS)),
        strategy=StrategyConfig(**_fields(plan["strategy"], _STRATEGY_DEFAULTS)),
        lumpy_events=[
            LumpyEvent(**_fields(event, _EVENT_DEFAULTS))
            for event in plan["lumpy_events"] if event["amount"]
        ],
    )
