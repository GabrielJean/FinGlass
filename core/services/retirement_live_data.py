"""Assemble dated CAD inputs for review in the retirement planner."""

import json
import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from math import isfinite

from core.services.financial_calendar import financial_today
from core.models import (
    AppSetting,
    ChequingTransaction,
    CreditCardTransaction,
    HoldingSnapshot,
    Paycheck,
    RrspContribution,
    TfsaContribution,
)
from core.services.registered_transfers import is_transfer
from core.services.rrsp_service import get_rrsp_summary
from core.services.tfsa_service import get_tfsa_summary


_HOUSING_KEY = "retirement.housing"
_HOUSING_FIELDS = ("primary_residence_value", "mortgage_balance", "secondary_property_value")
_BALANCE_FIELDS = {
    "rrsp": ("rrsp", "rrif", "registered retirement savings plan", "registered retirement income fund"),
    "lif": ("lif", "life income fund"),
    "tfsa": ("tfsa", "tax free savings account"),
    "non_reg_market_value": ("non registered", "nonregistered", "taxable", "taxable investment", "non reg"),
}
_ACCOUNT_LABELS = {label: group for group, labels in _BALANCE_FIELDS.items() for label in labels}
_UNSUPPORTED_ACCOUNT_LABELS = {
    "fhsa", "first home savings account", "resp", "registered education savings plan",
    "rdsp", "registered disability savings plan", "lira", "locked in retirement account",
    "lrrsp", "locked in retirement savings plan", "rrsp spousal", "spousal rrsp", "joint",
}
_TRANSFER_CATEGORIES = {
    "saving money", "drawing from savings", "not saving money", "using savings",
    "transfer", "transfers", "internal transfer", "transfers and payments", "transfers payments",
    "cash sent people", "cash received people", "credit card payment", "credit card payments",
}
_TRANSFER_CODES = {
    "e trfout", "e trfin", "p2p sent", "p2p received", "trfout", "trfouttf", "trfintf", "trfin",
    "internal transfer", "internal transfer source", "internal transfer destination",
    "overdraft transfer destination", "credit card payment",
}
_CARD_PAYMENT = re.compile(r"\b(?:credit card|visa|mastercard|amex|american express) (?:payment|pmt)\b")
_CARD_PAYEE = re.compile(r"\b(?:credit card|visa|mastercard|amex|american express)\b")
_BANK_TRANSFER_DESCRIPTION = re.compile(r"\b(?:internal transfer|e transfer|interac transfer|transfer to (?:savings|investment))\b")
_CARD_EXCLUDED_STATUSES = {"pending", "in progress", "cancelled", "canceled", "declined", "failed", "void", "rejected"}
_MAX_MONTHS = 12
_MIN_MONTHS = 3


def _label(value):
    return " ".join(re.findall(r"[a-z0-9]+", (value or "").lower()))


def _suggestion(path, value, source, as_of, detail):
    return {"path": path, "value": round(float(value), 2), "source": source, "as_of": as_of.isoformat(), "detail": detail}


def _holding_suggestions(user_id, today, notes):
    holdings = HoldingSnapshot.objects.filter(user_id=user_id, as_of__lte=today)
    as_of = holdings.order_by("-as_of").values_list("as_of", flat=True).first()
    if as_of is None:
        notes.append("Import a holdings snapshot to suggest investment balances.")
        return []

    accounts = defaultdict(list)
    for row in holdings.filter(as_of=as_of).values(
        "account_number", "account_type", "account_classification", "market_value", "market_value_currency", "book_value_cad",
    ).iterator():
        accounts[row["account_number"]].append(row)

    balances = defaultdict(Decimal)
    unavailable = set()
    unclassified = False
    for rows in accounts.values():
        labels = {
            _label(row[field])
            for row in rows
            for field in ("account_type", "account_classification")
        }
        groups = {_ACCOUNT_LABELS[label] for label in labels & _ACCOUNT_LABELS.keys()}
        if len(groups) != 1 or labels & _UNSUPPORTED_ACCOUNT_LABELS:
            unclassified = True
            unavailable.update(groups)
            continue
        group = groups.pop()
        if any(_label(row["market_value_currency"]) != "cad" for row in rows):
            unavailable.add(group)
            continue
        balances[group] += sum(row["market_value"] for row in rows)
        if group == "non_reg_market_value":
            balances["non_reg_acb"] += sum(row["book_value_cad"] for row in rows)

    if unclassified:
        notes.append("Some accounts in the latest holdings snapshot could not be matched to a planner balance.")
    if unavailable:
        notes.append("Some holdings balances need consistent account classifications and CAD market values before they can be suggested.")

    suggestions = []
    description = "Aggregate CAD market value from the latest holdings snapshot."
    for group in _BALANCE_FIELDS:
        if group not in balances or group in unavailable or balances[group] < 0:
            continue
        detail = description
        if group == "rrsp":
            detail = "Combined CAD market value of RRSP and RRIF holdings in the latest snapshot."
        if group == "non_reg_market_value":
            if balances["non_reg_acb"] < 0:
                continue
            detail = "CAD market value for the same taxable holdings as the suggested book value."
            suggestions.append(_suggestion(
                "accounts.non_reg_acb", balances["non_reg_acb"], "Holdings", as_of,
                "CAD book value for the same taxable holdings as the suggested market value.",
            ))
        suggestions.append(_suggestion(f"accounts.{group}", balances[group], "Holdings", as_of, detail))
    return suggestions


def _previous_month(day):
    return (day.replace(day=1) - timedelta(days=1)).replace(day=1)


def _complete_months(today):
    month = today.replace(day=1)
    months = []
    for _ in range(_MAX_MONTHS):
        month = _previous_month(month)
        months.append(month)
    return months


def _covered_months(months, *sources):
    covered = []
    for month in months:
        if any(month not in source for source in sources):
            break
        covered.append(month)
    return covered


def _window_description(months, period_end):
    return f"{months[-1].isoformat()} to {period_end.isoformat()}"


def _income_suggestion(user_id, months, cutoff):
    totals = defaultdict(Decimal)
    coverage = set()
    rows = Paycheck.objects.filter(user_id=user_id, pay_date__gte=months[-1], pay_date__lt=cutoff)
    for day, gross in rows.values_list("pay_date", "gross").iterator():
        month = day.replace(day=1)
        totals[month] += gross
        if gross > 0:
            coverage.add(month)
    covered = _covered_months(months, coverage)
    if len(covered) < _MIN_MONTHS:
        return None
    amount = sum(totals[month] for month in covered) * 12 / len(covered)
    if amount <= 0:
        return None
    period_end = cutoff - timedelta(days=1)
    return _suggestion(
        "household.primary.earned_income_current", amount, "Paychecks", period_end,
        f"Annualized gross pay from {len(covered)} months with paycheck activity, {_window_description(covered, period_end)}.",
    )


def _chequing_spending(rows):
    monthly = defaultdict(Decimal)
    for day, amount, category, code, description in rows.values_list(
        "transaction_date", "amount", "category", "transaction_code", "description",
    ).iterator():
        month = day.replace(day=1)
        monthly[month] += 0
        category = _label(category)
        code = _label(code)
        description = _label(description)
        if (
            amount < 0
            and category not in _TRANSFER_CATEGORIES
            and not category.startswith(("transfer ", "internal transfer ", "savings out ", "money into savings "))
            and code not in _TRANSFER_CODES
            and not _CARD_PAYMENT.search(description)
            and not (code in {"obp out", "bill pay"} and _CARD_PAYEE.search(description))
            and not _BANK_TRANSFER_DESCRIPTION.search(description)
        ):
            monthly[month] -= amount
    return monthly


def _card_spending(rows):
    monthly = defaultdict(Decimal)
    for day, amount, category, activity, status, merchant, provider, country in rows.values_list(
        "transaction_date", "amount", "merchant_category", "activity_type", "status", "merchant_name",
        "provider", "merchant_country",
    ).iterator():
        if _label(status) in _CARD_EXCLUDED_STATUSES:
            continue
        # Wealthsimple's import stores the statement currency in this field.
        if provider == "wealthsimple" and _label(country) not in {"", "cad"}:
            continue
        month = day.replace(day=1)
        monthly[month] += 0
        activity = _label(activity)
        merchant = _label(merchant)
        if (
            {"transfer", "payment"} & set(activity.split())
            or _label(category) in _TRANSFER_CATEGORIES
            or merchant in {"payment", "payment received", "thank you payment", "pre authorized payment"}
            or _CARD_PAYMENT.search(merchant)
        ):
            continue
        if amount > 0 or (amount < 0 and activity in {"refund", "return", "merchant credit", "purchase refund", "purchase reversal", "credit"}):
            monthly[month] += amount
    return monthly


def _spending_suggestion(user_id, months, cutoff):
    filters = {
        "user_id": user_id, "is_hidden": False, "transaction_date__gte": months[-1], "transaction_date__lt": cutoff,
    }
    banking = _chequing_spending(ChequingTransaction.objects.filter(currency__iexact="CAD", **filters))
    cards = _card_spending(CreditCardTransaction.objects.filter(**filters))
    sources = [source for source in (banking, cards) if source]
    if not sources:
        return None
    covered = _covered_months(months, *sources)
    if len(covered) < _MIN_MONTHS:
        return None
    amount = sum(source[month] for source in sources for month in covered) * 12 / len(covered)
    if amount <= 0:
        return None
    period_end = cutoff - timedelta(days=1)
    source = "Chequing and credit cards" if banking and cards else ("Chequing" if banking else "Credit cards")
    return _suggestion(
        "spending.go_go_spending", amount, source, period_end,
        f"Annualized visible spending from {len(covered)} months with activity, {_window_description(covered, period_end)}. "
        "Review for missing transactions and expenses modeled elsewhere in the plan.",
    )


def _room_suggestions(user_id, today, notes):
    suggestions = []
    tfsa = get_tfsa_summary(user_id)
    rrsp = get_rrsp_summary(user_id)
    for summary, account, detail in (
        (tfsa, "TFSA", "Available contribution room from the TFSA tracker."),
        (rrsp, "RRSP", "Available deduction room from the RRSP tracker, excluding the overcontribution cushion."),
    ):
        value = summary["current_year_room"]
        base_year = summary["opening_balance_base_year"]
        if summary["configured"] and (base_year is None or base_year <= today.year) and isfinite(value):
            if account == "TFSA" and not summary["opening_balance_confirmed"]:
                detail += " Verify the opening room used by the tracker."
            if account == "RRSP" and not summary["opening_balance"] and not summary["available_annual_limits"]:
                notes.append("Add your RRSP deduction limit in the tracker to suggest remaining room.")
                continue
            suggestions.append(_suggestion(f"accounts.{account.lower()}_room", max(0, value), f"{account} tracker", today, detail))
    return suggestions


def _contribution_suggestions(user_id, months, cutoff):
    deposits = defaultdict(Decimal)
    rrsp_deposits = Decimal(0)
    for model, account in ((TfsaContribution, "tfsa_account"), (RrspContribution, "rrsp_account")):
        rows = model.objects.filter(
            user_id=user_id, contribution_date__gte=months[-1], contribution_date__lt=cutoff,
            contribution_type="Deposit", transfer_id__isnull=True, amount__gt=0, **{f"{account}__user_id": user_id},
        ).only("amount", "contribution_date", "memo", "transfer_id")
        for row in rows.iterator():
            if not is_transfer(row):
                deposits[row.contribution_date.replace(day=1)] += row.amount
                if model is RrspContribution:
                    rrsp_deposits += row.amount
    if len(deposits) != _MAX_MONTHS:
        return []
    period_end = cutoff - timedelta(days=1)
    window = _window_description(months, period_end)
    suggestions = [_suggestion(
        "household.primary.annual_investment_contribution", sum(deposits.values()), "TFSA and RRSP deposits", period_end,
        f"Actual deposits across 12 months, {window}. "
        "Adjust for planned changes and investment contributions recorded outside these trackers.",
    )]
    if rrsp_deposits > 0:
        suggestions.append(_suggestion(
            "household.primary.annual_rrsp_contribution", rrsp_deposits, "RRSP deposits", period_end,
            f"RRSP portion of actual investment deposits across 12 months, {window}.",
        ))
    return suggestions


def _housing_snapshot(payload, today):
    if not isinstance(payload, dict) or set(payload) - {"as_of", *_HOUSING_FIELDS} or not set(payload) & set(_HOUSING_FIELDS):
        raise ValueError("Enter housing amounts as an object with supported housing fields")
    values = {}
    for field in _HOUSING_FIELDS:
        raw = payload.get(field)
        if raw is None or isinstance(raw, str) and not raw.strip():
            continue
        try:
            amount = Decimal(str(raw))
        except InvalidOperation:
            raise ValueError(f"{field} must be a non-negative CAD amount") from None
        if not amount.is_finite() or not 0 <= amount < Decimal("1e14"):
            raise ValueError(f"{field} must be a non-negative CAD amount below 100 trillion")
        values[field] = float(amount.quantize(Decimal("0.01")))
    if not values:
        return None
    try:
        as_of = date.fromisoformat(payload.get("as_of"))
    except (TypeError, ValueError):
        raise ValueError("as_of must be a valid date in YYYY-MM-DD format") from None
    if as_of.isoformat() != payload["as_of"] or as_of > today:
        raise ValueError("as_of must be a date in YYYY-MM-DD format through today")
    return {"as_of": as_of.isoformat(), **values}


def get_retirement_housing(user_id):
    raw = AppSetting.objects.filter(user_id=user_id, key=_HOUSING_KEY).values_list("value", flat=True).first()
    if raw is None:
        return None
    try:
        return _housing_snapshot(json.loads(raw), financial_today())
    except ValueError:
        return None


def save_retirement_housing(user_id, payload):
    housing = _housing_snapshot(payload, financial_today())
    if housing is None:
        AppSetting.objects.filter(user_id=user_id, key=_HOUSING_KEY).delete()
    else:
        AppSetting.objects.update_or_create(user_id=user_id, key=_HOUSING_KEY, defaults={"value": json.dumps(housing)})
    return housing


def get_retirement_live_data(user_id):
    today = financial_today()
    cutoff = today.replace(day=1)
    months = _complete_months(today)
    notes = []
    suggestions = _holding_suggestions(user_id, today, notes)
    suggestions.extend(_room_suggestions(user_id, today, notes))
    for suggestion, note in (
        (_income_suggestion(user_id, months, cutoff), "Import at least three recent months of paychecks to estimate annual gross income."),
        (_spending_suggestion(user_id, months, cutoff), "Import at least three recent months of banking and card activity to estimate annual spending."),
    ):
        if suggestion is None:
            notes.append(note)
        else:
            suggestions.append(suggestion)
    contributions = _contribution_suggestions(user_id, months, cutoff)
    if contributions:
        suggestions.extend(contributions)
    else:
        notes.append("Enter planned investment contributions manually when a year of recurring TFSA or RRSP deposits is unavailable.")
    housing = get_retirement_housing(user_id)
    if housing:
        as_of = date.fromisoformat(housing["as_of"])
        suggestions.extend(
            _suggestion(f"accounts.{field}", housing[field], "Housing snapshot", as_of, "User-entered CAD amount.")
            for field in _HOUSING_FIELDS if field in housing
        )
    return {"suggestions": suggestions, "housing": housing, "notes": notes}
