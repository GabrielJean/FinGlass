import csv
import math
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from io import StringIO

from django.core.exceptions import ValidationError
from django.db import transaction

from core.models import FhsaAccount, FhsaContribution
from core.services.fhsa_service import (
    FHSA_FIRST_YEAR,
    FHSA_MAX_OPEN_YEARS,
    FHSA_TRACKED_OPENING_ROOM_CAP,
    create_fhsa_transfer,
    calculate_fhsa_ledger,
)


def _normalize_header(value):
    return str(value or "").strip().lower().replace(" ", "_")


def _normalize_type(value):
    normalized = str(value or "").strip().lower()
    if normalized in {"deposit", "contribution", "add"}:
        return "Deposit"
    if normalized in {"withdrawal", "withdraw", "remove"}:
        return "Withdrawal"
    if normalized in {"transfer", "xfer"}:
        return "Transfer"
    if normalized in {
        "openingbalance",
        "opening_balance",
        "opening",
        "startingroom",
        "starting_room",
        "openingfhsaroom",
        "opening_fhsa_room",
    }:
        return "OpeningBalance"
    return ""


def _parse_float(raw_value, *, row_index, field_name):
    try:
        amount = float(str(raw_value or "0").replace(",", ""))
    except ValueError as exc:
        raise ValueError(f"Row {row_index}: invalid {field_name} '{raw_value}'") from exc
    if not math.isfinite(amount):
        raise ValueError(f"Row {row_index}: {field_name} must be finite")
    return amount


def _parse_bool(raw_value):
    if isinstance(raw_value, bool):
        return raw_value
    return str(raw_value or "").strip().lower() in {"1", "true", "yes", "on"}


def _parse_date(raw_value, *, row_index, field_name):
    text = str(raw_value or "").strip()
    if not text:
        raise ValueError(f"Row {row_index}: {field_name} is required")

    for date_format in ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y"):
        try:
            return datetime.strptime(text, date_format).date()
        except ValueError:
            continue

    raise ValueError(
        f"Row {row_index}: invalid {field_name} '{raw_value}'. Use YYYY-MM-DD or M/D/YYYY"
    )


def _parse_year(raw_value):
    if raw_value is None:
        return None
    if isinstance(raw_value, datetime):
        year = raw_value.year
        return year if 2023 <= year <= 2100 else None
    if isinstance(raw_value, date):
        year = raw_value.year
        return year if 2023 <= year <= 2100 else None
    text = str(raw_value).strip()
    if not text:
        return None

    candidate = text[:4]
    try:
        year = int(candidate)
    except ValueError:
        return None

    if 2023 <= year <= 2100:
        return year
    return None


def parse_fhsa_import_csv_text(csv_text):
    reader = csv.DictReader(StringIO(csv_text))
    transactions = []
    opening_balance = None
    opening_balance_base_year = None

    for index, raw in enumerate(reader, start=2):
        row = {
            _normalize_header(key): (value or "").strip()
            for key, value in (raw or {}).items()
            if key is not None
        }

        contribution_date = row.get("date") or row.get("contribution_date")
        account_name = row.get("account") or row.get("account_name")
        contribution_type = _normalize_type(row.get("type") or row.get("contribution_type"))
        amount_raw = row.get("amount")
        memo = row.get("memo") or ""
        if memo.startswith('[Transfer ') and contribution_type != 'Transfer':
            raise ValueError(f'Row {index}: transfer memo prefix is reserved; import a Transfer row instead')
        destination_account_name = row.get("destination_account") or row.get("to_account") or ""
        is_qualifying_withdrawal = _parse_bool(
            row.get("is_qualifying_withdrawal")
            or row.get("qualifying_withdrawal")
            or row.get("qualifying")
        )
        explicit_year = row.get("year") or row.get("base_year")
        classification = row.get('withdrawal_classification', '').lower()
        source = row.get('contribution_source', '').lower()
        designated_type = row.get('designated_type', '').lower()
        if classification not in ('', 'qualifying', 'taxable', 'designated') or (classification and contribution_type != 'Withdrawal'):
            raise ValueError(f'Row {index}: invalid withdrawal_classification')
        if source not in ('', 'contribution', 'rrsp') or (source and contribution_type != 'Deposit'):
            raise ValueError(f'Row {index}: invalid contribution_source')
        if designated_type not in ('', 'withdrawal', 'transfer') or (designated_type and classification != 'designated') or (classification == 'designated' and not designated_type):
            raise ValueError(f'Row {index}: invalid designated_type')
        if is_qualifying_withdrawal and classification not in ('', 'qualifying'):
            raise ValueError(f'Row {index}: conflicting withdrawal classification')
        if classification == 'qualifying':
            is_qualifying_withdrawal = True

        if not any(
            [
                contribution_date,
                account_name,
                contribution_type,
                amount_raw,
                memo,
                destination_account_name,
                explicit_year,
            ]
        ):
            continue

        if contribution_type == "OpeningBalance":
            amount = _parse_float(amount_raw, row_index=index, field_name="amount")
            if amount < 0:
                raise ValueError(f"Row {index}: opening balance must be >= 0")
            if amount > FHSA_TRACKED_OPENING_ROOM_CAP:
                raise ValueError(
                    f"Row {index}: opening balance must be <= {int(FHSA_TRACKED_OPENING_ROOM_CAP)}"
                )

            row_base_year = _parse_year(explicit_year) or _parse_year(contribution_date)
            opening_balance = amount
            if row_base_year is not None:
                opening_balance_base_year = row_base_year
            continue

        if not contribution_date:
            raise ValueError(f"Row {index}: date is required")
        if not account_name:
            raise ValueError(f"Row {index}: account is required")

        if contribution_type not in {"Deposit", "Withdrawal", "Transfer"}:
            raise ValueError(
                f"Row {index}: type must be Deposit, Withdrawal, Transfer, or OpeningBalance"
            )

        parsed_contribution_date = _parse_date(contribution_date, row_index=index, field_name="date")

        try:
            amount = Decimal(str(amount_raw or '0').replace(',', ''))
            amount_field = FhsaContribution._meta.get_field('amount')
            amount_field.run_validators(amount)
        except (InvalidOperation, ValueError, TypeError, ArithmeticError, ValidationError) as exc:
            raise ValueError(f'Row {index}: invalid amount') from exc
        if not amount.is_finite() or amount <= 0:
            raise ValueError(f"Row {index}: amount must be > 0")

        if contribution_type == "Transfer":
            if not destination_account_name:
                raise ValueError(f"Row {index}: destination_account is required for Transfer")
            if destination_account_name == account_name:
                raise ValueError(f"Row {index}: Source and destination accounts must be different")

        transactions.append(
            {
                "contribution_date": parsed_contribution_date,
                "account_name": account_name,
                "contribution_type": contribution_type,
                "amount": amount,
                "memo": memo,
                "is_qualifying_withdrawal": bool(is_qualifying_withdrawal),
                "withdrawal_classification": classification,
                "contribution_source": source,
                "designated_type": designated_type,
                "destination_account_name": destination_account_name,
            }
        )

    return {
        "transactions": transactions,
        "opening_balance": opening_balance,
        "opening_balance_base_year": opening_balance_base_year,
    }


def validate_fhsa_import_rows(parsed_rows, *, opening_base_year=None):
    inferred_open_year = opening_base_year
    if inferred_open_year is None:
        years = []
        for row in parsed_rows:
            try:
                row_year = _parse_year(row.get("contribution_date"))
                if row_year is not None:
                    years.append(int(row_year))
            except (TypeError, ValueError):
                continue
        if years:
            inferred_open_year = min(years)

    if inferred_open_year is not None:
        normalized_open_year = max(FHSA_FIRST_YEAR, min(2100, int(inferred_open_year)))
        last_active_year = normalized_open_year + FHSA_MAX_OPEN_YEARS
        for row in parsed_rows:
            row_type = str(row.get("contribution_type") or "")
            if row_type != "Deposit":
                continue
            try:
                row_year = _parse_year(row.get("contribution_date"))
                if row_year is None:
                    continue
            except (TypeError, ValueError):
                continue
            if row_year > last_active_year:
                raise ValueError(
                    "FHSA import has contribution activity outside the 15-year account window. "
                    f"First opened year: {normalized_open_year}; last contribution year: {last_active_year}; "
                    f"invalid row year: {row_year}; row type: {row_type}."
                )

    if inferred_open_year is not None:
        ledger_rows = [dict(row, id=i + 1) for i, row in enumerate(parsed_rows) if row.get('contribution_type') != 'Transfer']
        if ledger_rows:
            valid_years = [year for r in ledger_rows if (year := _parse_year(r['contribution_date'])) is not None]
            ledger = calculate_fhsa_ledger(ledger_rows, inferred_open_year, max(valid_years, default=inferred_open_year))
            if any(a.get('validation_error') for a in ledger['allocations']):
                raise ValueError('Invalid imported designation: reconcile excess and eligible source first')
            if ledger['uncertain'] and any(r.get('withdrawal_classification') == 'designated' for r in ledger_rows):
                raise ValueError('Cannot validate imported designation with unclassified history')

    qualifying_dates = []
    for row in parsed_rows:
        if row.get("contribution_type") == "Withdrawal" and bool(row.get("is_qualifying_withdrawal")):
            row_date = row.get("contribution_date")
            if isinstance(row_date, date):
                qualifying_dates.append(row_date)

    if not qualifying_dates:
        return

    first_qualifying_date = min(qualifying_dates)
    for row in parsed_rows:
        row_date = row.get("contribution_date")
        if not isinstance(row_date, date):
            continue
        row_type = str(row.get("contribution_type") or "")
        # Date-only imports cannot prove that a same-day deposit preceded the withdrawal.
        if row_date >= first_qualifying_date and row_type == "Deposit":
            raise ValueError(
                "FHSA import contains contribution activity after a qualifying withdrawal date. "
                f"First qualifying withdrawal: {first_qualifying_date}; invalid row date: {row_date}; "
                f"row type: {row_type}."
            )


def import_fhsa_transactions_rows(user_id, parsed_rows):
    account_map = {
        row["account_name"]: int(row["id"])
        for row in FhsaAccount.objects.filter(user_id=user_id).values("id", "account_name")
    }

    def get_or_create_account_id(account_name):
        normalized = str(account_name or "").strip()
        if not normalized:
            raise ValueError("account_name is required")

        if normalized in account_map:
            return account_map[normalized]

        account = FhsaAccount.objects.create(user_id=user_id, account_name=normalized, opening_balance=0)
        account_map[normalized] = int(account.id)
        return int(account.id)

    inserted = 0
    skipped = 0
    transfers = 0
    inferred_base_year = None
    tolerance = Decimal("0.000001")

    with transaction.atomic():
        # Only pre-import records can satisfy an occurrence. A newly inserted
        # row must not cause a later identical CSV row to be skipped.
        existing_ids = list(FhsaContribution.objects.filter(user_id=user_id).values_list('id', flat=True))
        matched_ids = set()
        sorted_rows = sorted(
            parsed_rows,
            key=lambda row: (
                str(row.get("contribution_date") or ""),
                str(row.get("contribution_type") or ""),
                str(row.get("account_name") or ""),
            ),
        )

        for row in sorted_rows:
            try:
                row_year = int(str(row["contribution_date"])[:4])
                if 2023 <= row_year <= 2100:
                    inferred_base_year = row_year if inferred_base_year is None else min(inferred_base_year, row_year)
            except (TypeError, ValueError):
                pass

            source_account_id = get_or_create_account_id(row["account_name"])
            amount_decimal = Decimal(str(row["amount"]))
            amount_min = amount_decimal - tolerance
            amount_max = amount_decimal + tolerance

            if row["contribution_type"] == "Transfer":
                destination_account_id = get_or_create_account_id(row["destination_account_name"])

                user_memo = str(row["memo"] or "").strip()
                source_memo = f"[Transfer to {row['destination_account_name']}]"
                destination_memo = f"[Transfer from {row['account_name']}]"
                if user_memo:
                    source_memo = f"{source_memo} {user_memo}"
                    destination_memo = f"{destination_memo} {user_memo}"

                source_existing = FhsaContribution.objects.filter(
                    user_id=user_id,
                    fhsa_account_id=source_account_id,
                    contribution_date=row["contribution_date"],
                    contribution_type="Withdrawal",
                    amount__gte=amount_min,
                    amount__lte=amount_max,
                    memo=(source_memo or ""),
                    id__in=existing_ids,
                ).exclude(id__in=matched_ids).order_by('id').values_list('id', flat=True).first()
                destination_existing = FhsaContribution.objects.filter(
                    user_id=user_id,
                    fhsa_account_id=destination_account_id,
                    contribution_date=row["contribution_date"],
                    contribution_type="Deposit",
                    amount__gte=amount_min,
                    amount__lte=amount_max,
                    memo=(destination_memo or ""),
                    id__in=existing_ids,
                ).exclude(id__in=matched_ids).order_by('id').values_list('id', flat=True).first()

                if source_existing is not None and destination_existing is not None:
                    from core.services.fhsa_service import valid_fhsa_transfer_pair
                    legs = list(FhsaContribution.objects.filter(id__in=[source_existing, destination_existing]).select_related('fhsa_account'))
                    if (len(legs) != 2 or not legs[0].transfer_id or legs[0].transfer_id != legs[1].transfer_id
                            or FhsaContribution.objects.filter(transfer_id=legs[0].transfer_id).count() != 2
                            or not valid_fhsa_transfer_pair(legs, user_id)):
                        raise ValueError('Cannot merge FHSA transfer with unknown or inconsistent identity')
                    matched_ids.update((source_existing, destination_existing))
                    skipped += 1
                    continue
                if source_existing is not None or destination_existing is not None:
                    raise ValueError('Cannot merge an incomplete FHSA transfer; reconcile its existing legs first')

                create_fhsa_transfer(
                    user_id=user_id,
                    from_fhsa_account_id=source_account_id,
                    to_fhsa_account_id=destination_account_id,
                    transfer_date=row["contribution_date"],
                    amount=amount_decimal,
                    memo=row["memo"],
                )
                transfers += 1
                continue

            is_qualifying_withdrawal = (
                row["contribution_type"] == "Withdrawal" and bool(row.get("is_qualifying_withdrawal"))
            )
            existing = FhsaContribution.objects.filter(
                user_id=user_id,
                fhsa_account_id=source_account_id,
                contribution_date=row["contribution_date"],
                contribution_type=row["contribution_type"],
                is_qualifying_withdrawal=is_qualifying_withdrawal,
                withdrawal_classification=row.get('withdrawal_classification', ''),
                contribution_source=row.get('contribution_source', ''),
                designated_type=row.get('designated_type', ''),
                amount__gte=amount_min,
                amount__lte=amount_max,
                memo=(row["memo"] or ""),
                id__in=existing_ids,
            ).exclude(id__in=matched_ids).order_by('id').values_list('id', flat=True).first()

            if existing is not None:
                matched_ids.add(existing)
                skipped += 1
                continue

            FhsaContribution.objects.create(
                user_id=user_id,
                fhsa_account_id=source_account_id,
                contribution_date=row["contribution_date"],
                amount=amount_decimal,
                contribution_type=row["contribution_type"],
                is_qualifying_withdrawal=is_qualifying_withdrawal,
                withdrawal_classification=row.get('withdrawal_classification', ''),
                contribution_source=row.get('contribution_source', ''),
                designated_type=row.get('designated_type', ''),
                memo=row["memo"],
            )
            inserted += 1

    return {
        "parsed": len(parsed_rows),
        "inserted": inserted,
        "skipped": skipped,
        "transfers": transfers,
        "inferred_base_year": inferred_base_year,
    }
