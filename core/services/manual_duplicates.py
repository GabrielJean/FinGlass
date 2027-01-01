"""Financial identity checks for manual entries, independent of free-text notes."""

from datetime import date

from core.services.input_validation import parse_decimal_field
from core.services.registered_transfers import LEGACY_TRANSFER_PREFIX


def contribution_exists(model, user_id, account_field, account_id, day, kind, amount):
    return model.objects.filter(
        user_id=user_id, **{account_field: account_id}, contribution_date=day,
        contribution_type=kind, amount=amount, transfer_id__isnull=True,
    ).exclude(memo__startswith=LEGACY_TRANSFER_PREFIX).exists()


def transfer_exists(model, user_id, account_field, source, destination, data):
    try:
        day = date.fromisoformat(str(data.get("transfer_date") or "").strip())
        amount = parse_decimal_field(data.get("amount"), model._meta.get_field("amount"))
    except ValueError:
        return False  # The transfer service handles validation.
    legs = model.objects.filter(
        user_id=user_id, contribution_date=day, amount=amount, transfer_id__isnull=False,
    )
    withdrawals = legs.filter(**{account_field: source}, contribution_type="Withdrawal")
    return legs.filter(
        **{account_field: destination}, contribution_type="Deposit",
        transfer_id__in=withdrawals.values("transfer_id"),
    ).exists()
