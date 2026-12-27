from datetime import date, datetime
from decimal import Decimal

from django.db import transaction
from django.db.models import Q

from core.models import AppSetting, TfsaAccount, TfsaAnnualLimit, TfsaContribution
from core.services.room_status import compute_room_status


ROOM_EPSILON = 0.005
TFSA_DEFAULT_ANNUAL_LIMITS = {
    2009: 5000.0,
    2010: 5000.0,
    2011: 5000.0,
    2012: 5000.0,
    2013: 5500.0,
    2014: 5500.0,
    2015: 10000.0,
    2016: 5500.0,
    2017: 5500.0,
    2018: 5500.0,
    2019: 6000.0,
    2020: 6000.0,
    2021: 6000.0,
    2022: 6000.0,
    2023: 6500.0,
    2024: 7000.0,
    2025: 7000.0,
    2026: 7000.0,
}


def _is_transfer_memo(memo):
    normalized = str(memo or "")
    return (
        normalized.startswith("[Transfer ")
        or normalized.startswith("[Transfer to ")
        or normalized.startswith("[Transfer from ")
    )


def _tfsa_room(user_id, rows, year):
    opening = get_user_tfsa_opening_balance(user_id)
    base_year = get_user_tfsa_opening_balance_base_year(user_id)
    annual_limits = list_effective_tfsa_annual_limits(user_id)
    inferred = AppSetting.objects.filter(user_id=user_id, key="tfsa_opening_balance_inferred").values_list("value", flat=True).first()
    # Imports infer the first tracked year without a CRA opening figure.
    # Older imports used a zero balance before this distinction was stored.
    include_base = base_year is not None and (inferred == "1" or (inferred is None and opening == 0))
    minimum_annual_year = None if base_year is None else base_year + (not include_base)
    candidate_limits = [limit for limit in annual_limits if minimum_annual_year is None or limit["year"] >= minimum_annual_year]
    available_limits = [limit for limit in candidate_limits if limit["year"] <= year]
    future_limits = [limit for limit in candidate_limits if limit["year"] > year]
    annual_by_year = {limit["year"]: Decimal(str(limit["annual_limit"])) for limit in available_limits}

    rows_by_year = {}
    for row in rows:
        row_year = row["contribution_date"].year
        if row_year <= year and (base_year is None or row_year >= base_year) and not _is_transfer_memo(row["memo"]):
            rows_by_year.setdefault(row_year, []).append(row)

    opening_room = Decimal(str(opening)) if base_year is None or year >= base_year else Decimal(0)
    room = opening_room
    deposits = eligible_withdrawals = pending_withdrawals = corrections = Decimal(0)
    for ledger_year in sorted({year, *annual_by_year, *rows_by_year}):
        eligible_withdrawals += pending_withdrawals
        room += annual_by_year.get(ledger_year, 0) + pending_withdrawals
        pending_withdrawals = Decimal(0)
        for row in rows_by_year.get(ledger_year, []):
            amount = row["amount"]
            if row["contribution_type"] == "Deposit":
                deposits += amount
                room -= amount
            elif row["contribution_type"] == "Withdrawal":
                correction = min(amount, max(Decimal(0), -room))
                corrections += correction
                room += correction
                pending_withdrawals += amount - correction

    return {
        "remaining": room,
        "opening_balance": opening,
        "base_year": base_year,
        "minimum_annual_year": minimum_annual_year,
        "include_base_year_annual_limit": include_base,
        "annual_limits": annual_limits,
        "available_limits": available_limits,
        "future_limits": future_limits,
        "total_available": float(opening_room + sum(annual_by_year.values())),
        "deposits": float(deposits),
        "eligible_withdrawals": float(eligible_withdrawals),
        "pending_withdrawals": float(pending_withdrawals),
        "room_used": float(deposits - eligible_withdrawals - corrections),
    }


def is_user_tfsa_opening_balance_configured(user_id):
    return AppSetting.objects.filter(user_id=user_id, key="tfsa_opening_balance").exists()


def get_user_tfsa_opening_balance(user_id):
    row = AppSetting.objects.filter(user_id=user_id, key="tfsa_opening_balance").values("value").first()
    if not row:
        return 0
    try:
        return float(row["value"])
    except (TypeError, ValueError):
        return 0


def get_user_tfsa_opening_balance_base_year(user_id):
    row = AppSetting.objects.filter(user_id=user_id, key="tfsa_opening_balance_base_year").values("value").first()
    if not row:
        return None
    try:
        return int(str(row["value"]))
    except (TypeError, ValueError):
        return None


def _set_user_tfsa_opening_balance_base_year(user_id, year):
    AppSetting.objects.update_or_create(
        user_id=user_id,
        key="tfsa_opening_balance_base_year",
        defaults={"value": str(year)},
    )


def set_user_tfsa_opening_balance_base_year(user_id, year):
    normalized_year = int(year)
    _set_user_tfsa_opening_balance_base_year(user_id, normalized_year)


def set_user_tfsa_opening_balance(user_id, balance):
    AppSetting.objects.update_or_create(
        user_id=user_id,
        key="tfsa_opening_balance",
        defaults={"value": str(balance)},
    )

    AppSetting.objects.update_or_create(
        user_id=user_id, key="tfsa_opening_balance_inferred", defaults={"value": "0"},
    )
    existing_base_year = get_user_tfsa_opening_balance_base_year(user_id)
    if existing_base_year is None:
        _set_user_tfsa_opening_balance_base_year(user_id, datetime.now().year)


def ensure_tfsa_setup_from_import(user_id, inferred_base_year):
    normalized_base_year = int(inferred_base_year)
    normalized_base_year = max(2009, min(2100, normalized_base_year))

    if not is_user_tfsa_opening_balance_configured(user_id):
        AppSetting.objects.get_or_create(
            user_id=user_id,
            key="tfsa_opening_balance",
            defaults={"value": "0"},
        )

    inferred = AppSetting.objects.filter(user_id=user_id, key="tfsa_opening_balance_inferred").values_list("value", flat=True).first()
    if inferred is None and get_user_tfsa_opening_balance(user_id) == 0:
        AppSetting.objects.create(user_id=user_id, key="tfsa_opening_balance_inferred", value="1")
        inferred = "1"
    current_base_year = get_user_tfsa_opening_balance_base_year(user_id)
    if current_base_year is None or (inferred == "1" and normalized_base_year < current_base_year):
        _set_user_tfsa_opening_balance_base_year(user_id, normalized_base_year)


def list_effective_tfsa_annual_limits(user_id):
    limits_by_year = dict(TFSA_DEFAULT_ANNUAL_LIMITS)
    override_years = set()
    for row in TfsaAnnualLimit.objects.filter(user_id=user_id).values("year", "annual_limit"):
        try:
            year = int(row["year"])
            annual_limit = float(row["annual_limit"])
        except (KeyError, TypeError, ValueError):
            continue
        limits_by_year[year] = annual_limit
        override_years.add(year)

    years_desc = sorted(limits_by_year.keys(), reverse=True)
    return [
        {
            "year": int(year),
            "annual_limit": float(limits_by_year[year]),
            "is_default": int(year) not in override_years,
            "can_delete": int(year) in override_years,
        }
        for year in years_desc
    ]


def upsert_user_tfsa_annual_limit(user_id, year, annual_limit):
    TfsaAnnualLimit.objects.update_or_create(
        user_id=user_id,
        year=year,
        defaults={"annual_limit": annual_limit},
    )


def delete_user_tfsa_annual_limit(user_id, year):
    deleted, _ = TfsaAnnualLimit.objects.filter(user_id=user_id, year=year).delete()
    return deleted > 0


def reset_user_tfsa_data(user_id):
    with transaction.atomic():
        TfsaContribution.objects.filter(user_id=user_id).delete()
        TfsaAccount.objects.filter(user_id=user_id).delete()
        TfsaAnnualLimit.objects.filter(user_id=user_id).delete()
        AppSetting.objects.filter(
            user_id=user_id,
            key__in=["tfsa_opening_balance", "tfsa_opening_balance_base_year", "tfsa_opening_balance_inferred"],
        ).delete()


def create_tfsa_transfer(
    user_id,
    from_tfsa_account_id,
    to_tfsa_account_id,
    transfer_date,
    amount,
    memo,
):
    if from_tfsa_account_id == to_tfsa_account_id:
        raise ValueError("Source and destination accounts must be different")
    if amount <= 0:
        raise ValueError("amount must be > 0")
    if not transfer_date:
        raise ValueError("transfer_date required")

    from_account = TfsaAccount.objects.filter(id=from_tfsa_account_id, user_id=user_id).first()
    to_account = TfsaAccount.objects.filter(id=to_tfsa_account_id, user_id=user_id).first()
    if not from_account:
        raise ValueError("Source account not found")
    if not to_account:
        raise ValueError("Destination account not found")

    user_memo = str(memo or "").strip()
    from_memo = f"[Transfer to {to_account.account_name}]"
    to_memo = f"[Transfer from {from_account.account_name}]"
    if user_memo:
        from_memo = f"{from_memo} {user_memo}"
        to_memo = f"{to_memo} {user_memo}"

    with transaction.atomic():
        TfsaContribution.objects.create(
            user_id=user_id,
            tfsa_account_id=from_tfsa_account_id,
            contribution_date=transfer_date,
            amount=amount,
            contribution_type="Withdrawal",
            memo=from_memo,
        )
        TfsaContribution.objects.create(
            user_id=user_id,
            tfsa_account_id=to_tfsa_account_id,
            contribution_date=transfer_date,
            amount=amount,
            contribution_type="Deposit",
            memo=to_memo,
        )


def get_tfsa_summary(user_id):
    accounts = list(
        TfsaAccount.objects.filter(user_id=user_id)
        .order_by("-created_at")
        .values("id", "account_name")
    )

    opening_balance_configured = is_user_tfsa_opening_balance_configured(user_id)
    today = date.today()
    current_year = today.year

    account_rows = TfsaContribution.objects.filter(user_id=user_id).values(
        "tfsa_account_id", "contribution_type", "amount"
    )

    room_rows = TfsaContribution.objects.filter(user_id=user_id, contribution_date__lte=today).order_by("contribution_date", "id").values(
        "contribution_date", "contribution_type", "amount", "memo"
    )

    contrib_map = {}
    total_deposits = 0
    total_withdrawals = 0

    for contrib in account_rows:
        account_id = contrib["tfsa_account_id"]
        if account_id not in contrib_map:
            contrib_map[account_id] = {"deposits": 0, "withdrawals": 0}

        amount = float(contrib["amount"] or 0)
        if contrib["contribution_type"] == "Deposit":
            contrib_map[account_id]["deposits"] += amount
            total_deposits += amount
        elif contrib["contribution_type"] == "Withdrawal":
            contrib_map[account_id]["withdrawals"] += amount
            total_withdrawals += amount

    summary = []
    for acc in accounts:
        contrib = contrib_map.get(acc["id"], {"deposits": 0, "withdrawals": 0})
        account_used = contrib["deposits"] - contrib["withdrawals"]
        summary.append(
            {
                "id": acc["id"],
                "account_name": acc["account_name"],
                "deposits": contrib["deposits"],
                "withdrawals": contrib["withdrawals"],
                "used": account_used,
            }
        )

    room = _tfsa_room(user_id, room_rows, current_year)
    room_used = room["room_used"]
    total_available_room = room["total_available"]
    total_used = total_deposits - total_withdrawals
    total_remaining = float(room["remaining"])
    taxable_excess_amount = max(0.0, -total_remaining)
    over_contribution_amount = taxable_excess_amount
    is_over_contributed = over_contribution_amount > ROOM_EPSILON
    total_remaining_clamped = max(0.0, total_remaining)
    room_status = compute_room_status(
        total_available_room=total_available_room,
        room_used=room_used,
        total_remaining=total_remaining_clamped,
        taxable_excess_amount=over_contribution_amount,
    )

    return {
        "accounts": summary,
        "opening_balance": room["opening_balance"],
        "opening_balance_base_year": room["base_year"],
        "opening_balance_configured": opening_balance_configured,
        "configured": opening_balance_configured,
        "current_year": current_year,
        "minimum_annual_year": room["minimum_annual_year"],
        "annual_limits": room["annual_limits"],
        "available_annual_limits": room["available_limits"],
        "future_annual_limits": room["future_limits"],
        "total_annual_room": sum(limit["annual_limit"] for limit in room["available_limits"]),
        "total_future_annual_room": sum(limit["annual_limit"] for limit in room["future_limits"]),
        "total_available_room": total_available_room,
        "total_deposits": total_deposits,
        "total_withdrawals": total_withdrawals,
        "total_used": total_used,
        "room_deposits": room["deposits"],
        "room_withdrawals_eligible": room["eligible_withdrawals"],
        "room_withdrawals_pending": room["pending_withdrawals"],
        "room_used": room_used,
        "total_remaining": total_remaining_clamped,
        "current_year_room": total_remaining_clamped,
        "current_year_contributions": total_deposits,
        "current_year_withdrawals": total_withdrawals,
        "used_percentage": round((room_used / total_available_room * 100), 1) if total_available_room > 0 else 0.0,
        "remaining_percentage": round((total_remaining_clamped / total_available_room * 100), 1) if total_available_room > 0 else 0.0,
        "taxable_excess_amount": taxable_excess_amount,
        "over_contribution_amount": over_contribution_amount,
        "is_over_contributed": is_over_contributed,
        "room_status": room_status,
        "base_year_annual_room_included": room["include_base_year_annual_limit"],
    }


def validate_tfsa_deposit_room_for_date(user_id, amount, contribution_date, *, exclude_transaction_id=None):
    normalized_amount = Decimal(str(amount or 0))
    if normalized_amount <= 0:
        raise ValueError("amount must be > 0")

    try:
        target_date = date.fromisoformat(str(contribution_date))
    except ValueError as exc:
        raise ValueError("contribution_date must be in YYYY-MM-DD format") from exc

    rows = TfsaContribution.objects.filter(user_id=user_id, contribution_date__lte=target_date)
    if exclude_transaction_id is not None:
        rows = rows.exclude(id=exclude_transaction_id).filter(Q(contribution_date__lt=target_date) | Q(id__lt=exclude_transaction_id))
    rows = rows.order_by("contribution_date", "id").values("contribution_date", "contribution_type", "amount", "memo")
    room = _tfsa_room(user_id, rows, target_date.year)
    if room["base_year"] is not None and target_date.year < room["base_year"]:
        return {
            "valid": True,
            "remaining_before": None,
            "projected_remaining": None,
            "projected_taxable_excess_amount": None,
            "effective_year": target_date.year,
        }
    remaining = room["remaining"]
    projected = remaining - normalized_amount
    return {
        "valid": projected >= 0,
        "remaining_before": float(max(0, remaining)),
        "projected_remaining": float(max(0, projected)),
        "projected_taxable_excess_amount": float(max(0, -projected)),
        "effective_year": target_date.year,
    }
