"""Transfer lifecycle shared by the TFSA and RRSP ledgers."""

from collections import defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation
from uuid import uuid4

from django.db import transaction
from django.db.models import Q


LEGACY_TRANSFER_PREFIX = "[Transfer "


def is_legacy_transfer_memo(memo):
    return (memo or "").startswith(LEGACY_TRANSFER_PREFIX)


def is_transfer(row):
    return row.transfer_id is not None or is_legacy_transfer_memo(row.memo)


def transfer_rows(queryset):
    return queryset.filter(Q(transfer_id__isnull=False) | Q(memo__startswith=LEGACY_TRANSFER_PREFIX))


def _transfer_memos(source_name, destination_name, memo):
    suffix = f" {memo.strip()}" if memo and memo.strip() else ""
    return f"[Transfer to {destination_name}]{suffix}", f"[Transfer from {source_name}]{suffix}"


def _valid_transfer_amount(amount):
    return (
        amount.is_finite() and 0 < amount < Decimal("100000000000000")
        and amount == amount.quantize(Decimal("0.000001"))
    )


def valid_transfer_pair(pair, user_id, account_field):
    if len(pair) != 2:
        return False
    first, second = pair
    accounts = [getattr(row, account_field) for row in pair]
    return (
        first.transfer_id == second.transfer_id
        and {first.contribution_type, second.contribution_type} == {"Deposit", "Withdrawal"}
        and accounts[0].pk != accounts[1].pk
        and all(row.user_id == account.user_id == user_id for row, account in zip(pair, accounts))
        and first.contribution_date == second.contribution_date
        and first.amount == second.amount and _valid_transfer_amount(first.amount)
        and all(
            not (getattr(row, "is_unused", False) or getattr(row, "is_unused_refund", False))
            and getattr(row, "deducted_tax_year", None) is None
            for row in pair
        )
    )


@transaction.atomic
def create_transfer(account_model, model, account_field, user_id, from_id, to_id, transfer_date, amount, memo):
    if from_id == to_id:
        raise ValueError("Source and destination accounts must be different")
    try:
        amount = Decimal(str(amount))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("amount must be a number") from exc
    if not _valid_transfer_amount(amount):
        raise ValueError("amount must be positive and fit six decimal places")
    try:
        transfer_date = date.fromisoformat(str(transfer_date))
    except ValueError as exc:
        raise ValueError("transfer_date must be in YYYY-MM-DD format") from exc

    accounts = account_model.objects.select_for_update().filter(user_id=user_id, pk__in=[from_id, to_id]).order_by("pk").in_bulk()
    if from_id not in accounts:
        raise ValueError("Source account not found")
    if to_id not in accounts:
        raise ValueError("Destination account not found")
    source, destination = accounts[from_id], accounts[to_id]
    source_memo, destination_memo = _transfer_memos(source.account_name, destination.account_name, memo)
    reference = uuid4()
    model.objects.bulk_create([
        model(
            user_id=user_id, **{account_field: account}, contribution_date=transfer_date,
            amount=amount, contribution_type=kind, memo=leg_memo, transfer_id=reference,
        )
        for account, kind, leg_memo in (
            (source, "Withdrawal", source_memo), (destination, "Deposit", destination_memo),
        )
    ])


def transfer_exists_for_import(
    model, account_field, user_id, source_id, destination_id, row, amount_min, amount_max,
):
    source_memo, destination_memo = _transfer_memos(row["account_name"], row["destination_account_name"], row["memo"])
    account_id_field = f"{account_field}_id"
    candidates = model.objects.filter(
        Q(**{account_id_field: source_id}, contribution_type="Withdrawal", memo=source_memo)
        | Q(**{account_id_field: destination_id}, contribution_type="Deposit", memo=destination_memo),
        user_id=user_id, contribution_date=row["contribution_date"], amount__gte=amount_min, amount__lte=amount_max,
    ).select_related(account_field)
    groups = defaultdict(list)
    for row in candidates:
        groups[row.transfer_id].append(row)
    if not groups:
        return False
    if all(valid_transfer_pair(pair, user_id, account_field) for pair in groups.values()):
        return True
    raise ValueError("Incomplete or ambiguous transfer in existing history; reconcile before importing")


@transaction.atomic
def delete_transaction(model, account_field, user_id, transaction_id):
    transactions = model.objects.filter(user_id=user_id)
    row = transactions.filter(id=transaction_id).first()
    if row is None:
        return 0
    if row.transfer_id is not None:
        pair = list(
            transactions.select_for_update().filter(transfer_id=row.transfer_id)
            .select_related(account_field).order_by("id")
        )
        if not pair:
            return 0
        if not valid_transfer_pair(pair, user_id, account_field):
            raise ValueError("Invalid or incomplete transfer; reconcile before deleting")
        transactions.filter(transfer_id=row.transfer_id).delete()
        return 2

    row = transactions.select_for_update().filter(id=transaction_id).first()
    if row is None:
        return 0
    if is_transfer(row):
        raise ValueError("Legacy transfer identity is unknown; reconcile before deleting")
    row.delete()
    return 1
