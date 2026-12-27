import json
from decimal import Decimal, InvalidOperation

from core.constants import MAX_DATABASE_ROW_LIMIT


def read_transaction_payload(raw_body):
    try:
        payload = json.loads(raw_body) if raw_body else {}
    except ValueError as exc:
        raise ValueError("Request body must be a JSON object") from exc
    if not isinstance(payload, dict):
        raise ValueError("Request body must be a JSON object")
    return payload


def _selected_ids(value):
    if not isinstance(value, list) or not value:
        raise ValueError("ids must be a non-empty array")
    ids = set()
    for item in value:
        if isinstance(item, bool) or not isinstance(item, (int, str)):
            raise ValueError("ids must contain only positive integers")
        try:
            row_id = int(item)
        except ValueError as exc:
            raise ValueError("ids must contain only positive integers") from exc
        if not 1 <= row_id <= MAX_DATABASE_ROW_LIMIT:
            raise ValueError("ids must contain only positive integers")
        ids.add(row_id)
    return ids


def selected_transaction_ids(payload):
    selections = [_selected_ids(payload[key]) for key in ("ids", "transaction_ids") if key in payload]
    if not selections:
        raise ValueError("ids must be a non-empty array")
    ids = selections[0]
    if any(selection != ids for selection in selections[1:]):
        raise ValueError("ids and transaction_ids must select the same transactions")
    return ids


def parse_decimal_field(value, field, *, round_to_scale=True):
    try:
        amount = Decimal(str(value).strip())
    except InvalidOperation as exc:
        raise ValueError(f"{field.name} must be a valid number") from exc

    limit = Decimal(10) ** (field.max_digits - field.decimal_places)
    if not amount.is_finite() or amount.copy_abs() >= limit:
        raise ValueError(f"{field.name} must be a valid number within the supported range")
    precision = Decimal("1").scaleb(-field.decimal_places)
    rounded = amount.quantize(precision)
    if rounded.copy_abs() >= limit:
        raise ValueError(f"{field.name} must be a valid number within the supported range")
    return rounded if round_to_scale else amount
