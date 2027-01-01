import csv
import re
from collections import Counter, defaultdict
from datetime import date
from io import StringIO

from django.db import transaction

from core.models import (
    FhsaAccount, FhsaContribution, RrspAccount, RrspContribution, TfsaAccount, TfsaContribution,
)
from core.services.fhsa_service import (
    FHSA_FIRST_YEAR, FHSA_MAX_OPEN_YEARS, get_user_fhsa_opening_balance_base_year,
)
from core.services.input_validation import parse_decimal_field
from core.services.ledger_writes import lock_user_writes
from core.services.registered_transfers import LEGACY_TRANSFER_PREFIX


LEDGERS = {
    "tfsa": (TfsaAccount, TfsaContribution, 2009),
    "rrsp": (RrspAccount, RrspContribution, 1957),
    "fhsa": (FhsaAccount, FhsaContribution, FHSA_FIRST_YEAR),
}
SIGNATURE = {"account_type", "effective_date", "activity_type"}
REQUIRED = SIGNATURE | {
    "account_id", "account_name", "activity_sub_type", "description", "currency", "net_cash_amount",
}
NON_ROOM_ACTIVITY = {
    "trade", "dividend", "interest", "fee", "tax", "taxwithholding", "distribution",
    "noncashdistribution", "returnofcapital", "corporateaction", "stocksplit", "fxconversion",
}
SPECIAL_MOVEMENT = re.compile(
    r"\b(?:transfer(?:red)?|refund(?:ed)?|reversal|reversed|correction|designated|"
    r"home buyers|lifelong learning|hbp|llp)\b", re.I,
)
MEMO = "Wealthsimple activity statement"


def wealthsimple_activity_reader(text):
    reader = csv.DictReader(StringIO(text, newline=""), strict=True)
    headers = [(field or "").strip().lower() for field in (reader.fieldnames or [])]
    if not SIGNATURE <= set(headers):
        return None
    if not REQUIRED <= set(headers) or len(headers) != len(set(headers)):
        raise ValueError("Download a fresh Wealthsimple Custom activity statement CSV with its original columns.")
    reader.fieldnames = headers
    return reader


def _activity_values(reader, only_type):
    groups = defaultdict(list)
    counts = {
        "skipped_activity": 0, "ignored_other_accounts": 0, "unclassified_activity": 0,
    }
    for row in reader:
        if not any(row.values()):
            continue
        number = reader.line_num
        if None in row or any(row[key] is None for key in REQUIRED):
            raise ValueError(f"Wealthsimple CSV row {number}: download the statement again to restore missing or extra fields.")
        account_type = row["account_type"].strip().lower()
        if account_type not in LEDGERS or (only_type and account_type != only_type):
            counts["ignored_other_accounts"] += 1
            continue
        activity = re.sub(r"[^a-z]", "", row["activity_type"].lower())
        status = (row.get("status") or "").strip().lower()
        if activity in NON_ROOM_ACTIVITY or status in {"pending", "cancelled", "canceled", "failed", "in progress"}:
            counts["skipped_activity"] += 1
            continue
        description = row["description"].strip()
        if (activity != "moneymovement" or row["activity_sub_type"].strip().upper() != "EFT"
                or row["currency"].strip().upper() != "CAD" or SPECIAL_MOVEMENT.search(description)):
            counts["unclassified_activity"] += 1
            continue

        model = LEDGERS[account_type][1]
        try:
            signed = parse_decimal_field(row["net_cash_amount"], model._meta.get_field("amount"))
        except ValueError:
            raise ValueError(f"Wealthsimple CSV row {number}: enter a valid cash amount or download the statement again.") from None
        if signed > 0 and re.match(r"^deposit\b", description, flags=re.I):
            kind = "Deposit"
        elif signed < 0 and re.match(r"^withdraw(?:al)?\b", description, flags=re.I):
            kind = "Withdrawal"
        else:
            counts["unclassified_activity"] += 1
            continue

        raw_date = row["effective_date"].strip()
        try:
            effective_date = date.fromisoformat(raw_date)
        except ValueError:
            raise ValueError(f"Wealthsimple CSV row {number}: invalid effective date.") from None
        if effective_date.isoformat() != raw_date or not LEDGERS[account_type][2] <= effective_date.year <= 2100:
            raise ValueError(f"Wealthsimple CSV row {number}: invalid effective date for this account type.")
        identifier = row["account_id"].strip()
        account_name = row["account_name"].strip() or f"Wealthsimple {account_type.upper()}"
        if not identifier or len(identifier) > 64 or len(account_name) > 255:
            raise ValueError(f"Wealthsimple CSV row {number}: invalid account information.")

        try:
            settlement = date.fromisoformat((row.get("settlement_date") or "").strip())
        except ValueError:
            settlement = None

        groups[account_type].append({
            "settlement_date": settlement,
            "number": number,
            "identifier": identifier,
            "account_name": account_name,
            "contribution_date": effective_date,
            "contribution_type": kind,
            "amount": signed.copy_abs(),
        })

    if not groups:
        kind = only_type.upper() if only_type else "TFSA, RRSP or FHSA"
        detail = (
            "Review any transfers, foreign-currency or other unclassified cash movements in your account."
            if counts["unclassified_activity"] else "Check that the selected accounts and date range include cash deposits or withdrawals."
        )
        raise ValueError(f"No supported {kind} deposits or withdrawals were found. {detail}")
    return groups, counts


def _resolve_accounts(account_model, user_id, rows):
    accounts = list(account_model.objects.filter(user_id=user_id).order_by("id"))
    by_name = defaultdict(list)
    by_number = defaultdict(list)
    for account in accounts:
        by_name[account.account_name.casefold()].append(account)
        if account.account_number:
            by_number[account.account_number].append(account)
    name_identifiers = defaultdict(set)
    for row in rows:
        name_identifiers[row["account_name"].casefold()].add(row["identifier"])

    resolved = {}
    for row in rows:
        identifier = row["identifier"]
        if identifier in resolved:
            continue
        name = row["account_name"]
        matches = by_number[identifier]
        if not matches:
            matches = [account for account in by_name[name.casefold()] if not account.account_number]
            if matches and len(name_identifiers[name.casefold()]) > 1:
                raise ValueError("Several Wealthsimple accounts share the name of a FinGlass account. Use distinct account names before importing.")
        if len(matches) > 1:
            raise ValueError("Several FinGlass accounts match a Wealthsimple account. Resolve the duplicate accounts before importing.")
        if matches:
            resolved[identifier] = matches[0]
            continue
        available_name = name
        suffix_number = 1
        while available_name.casefold() in by_name:
            suffix_number += 1
            suffix = f" ({suffix_number})"
            available_name = name[:255 - len(suffix)] + suffix
        account = account_model(user_id=user_id, account_name=available_name, account_number=identifier)
        by_name[available_name.casefold()].append(account)
        resolved[identifier] = account
    return resolved


def _review_rows(existing, accounts, rows, account_type, account_field):
    account_ids = {account.pk for account in accounts.values() if account.pk}
    days = {row[field] for row in rows for field in ("contribution_date", "settlement_date") if row[field]}
    existing_count = Counter(existing.filter(
        **{f"{account_field}_id__in": account_ids},
        contribution_date__range=(min(days), max(days)), transfer_id__isnull=True,
    ).exclude(memo__startswith=LEGACY_TRANSFER_PREFIX).values_list(
        f"{account_field}_id", "contribution_date", "contribution_type", "amount",
    ))
    # Reserve exact matches before trying the statement's alternate date.
    matched = set()
    for field in ("contribution_date", "settlement_date"):
        for row in rows:
            if row["number"] in matched or not row[field]:
                continue
            key = accounts[row["identifier"]].pk, row[field], row["contribution_type"], row["amount"]
            if existing_count[key]:
                existing_count[key] -= 1
                matched.add(row["number"])
    preview = []
    new_entries = []
    for row in rows:
        account = accounts[row["identifier"]]
        day, kind, amount = row["contribution_date"], row["contribution_type"], row["amount"]
        duplicate = row["number"] in matched
        if not duplicate:
            new_entries.append((account, row))
        preview.append({
            "source_row_number": row["number"],
            "account_type": account_type.upper(),
            "account_name": account.account_name,
            "contribution_date": day,
            "contribution_type": kind,
            "amount": amount,
            "is_duplicate": duplicate,
            "duplicate_reason": "already_in_ledger" if duplicate else "",
        })
    return preview, new_entries


def _validate_fhsa_deposits(user_id, existing, new_entries):
    deposits = [row["contribution_date"] for _, row in new_entries if row["contribution_type"] == "Deposit"]
    if not deposits:
        return
    base_year = get_user_fhsa_opening_balance_base_year(user_id)
    if base_year is not None and (min(deposits).year < base_year or max(deposits).year > base_year + FHSA_MAX_OPEN_YEARS):
        raise ValueError("An FHSA deposit falls outside your configured account window. Check the statement and FHSA setup.")
    if existing.filter(is_qualifying_withdrawal=True, contribution_date__lte=max(deposits)).exists():
        raise ValueError("An FHSA deposit falls on or after a recorded qualifying withdrawal. Review that activity in FHSA first.")


def _save_entries(model, new_entries, user_id, account_field, account_type):
    for account, row in new_entries:
        if account.pk is None:
            account.save()
        elif not account.account_number:
            account.account_number = row["identifier"]
            account.save(update_fields=["account_number"])

    entries = []
    for account, row in sorted(new_entries, key=lambda entry: (entry[1]["contribution_date"], entry[1]["number"])):
        fields = {
            account_field: account, "contribution_date": row["contribution_date"],
            "contribution_type": row["contribution_type"], "amount": row["amount"],
            "memo": MEMO, "user_id": user_id,
        }
        if account_type == "fhsa" and row["contribution_type"] == "Deposit":
            fields["contribution_source"] = "contribution"
        entries.append(model(**fields))
    model.objects.bulk_create(entries)


@transaction.atomic
def import_wealthsimple_registered(reader, user_id, *, preview_only, only_type=None):
    groups, counts = _activity_values(reader, only_type)
    if not preview_only:
        lock_user_writes(user_id)

    preview = []
    inserted = 0
    review_withdrawals = 0
    for account_type, rows in groups.items():
        account_model, model, _ = LEDGERS[account_type]
        account_field = f"{account_type}_account"
        accounts = _resolve_accounts(account_model, user_id, rows)
        existing = model.objects.filter(user_id=user_id)
        reviewed, new_entries = _review_rows(existing, accounts, rows, account_type, account_field)
        preview.extend(reviewed)
        if account_type == "fhsa":
            _validate_fhsa_deposits(user_id, existing, new_entries)
            review_withdrawals = sum(row["contribution_type"] == "Withdrawal" for _, row in new_entries)
        if not preview_only:
            _save_entries(model, new_entries, user_id, account_field, account_type)
            inserted += len(new_entries)

    return {
        "rows": sorted(preview, key=lambda row: row["source_row_number"]) if preview_only else [],
        "parsed": len(preview),
        "inserted": inserted,
        "skipped": sum(row["is_duplicate"] for row in preview),
        "import_mode": "append",
        "review_withdrawals": review_withdrawals,
        **counts,
    }
