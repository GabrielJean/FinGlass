from datetime import date
from decimal import Decimal

from core.constants import SUPPORTED_TRANSACTION_TYPES
from core.models import Transaction
from core.services.input_validation import parse_decimal_field


def parse_transaction_payload(payload):
    for field in ("security", "trade_date", "transaction_type", "amount", "shares"):
        if field not in payload:
            raise ValueError(f"Missing field: {field}")

    security = str(payload["security"] or "").strip().upper()
    if not security or len(security) > Transaction._meta.get_field("security").max_length:
        raise ValueError("security must be between 1 and 32 characters")
    try:
        trade_date = date.fromisoformat(str(payload["trade_date"]).strip())
    except ValueError as exc:
        raise ValueError("trade_date must be a valid date in YYYY-MM-DD format") from exc
    transaction_type = str(payload["transaction_type"]).strip()
    if transaction_type not in SUPPORTED_TRANSACTION_TYPES:
        raise ValueError("Unsupported transaction type")

    amount = parse_decimal_field(payload["amount"], Transaction._meta.get_field("amount"))
    shares = parse_decimal_field(payload["shares"], Transaction._meta.get_field("shares"))
    commission = parse_decimal_field(payload.get("commission") or 0, Transaction._meta.get_field("commission"))
    price = payload.get("amount_per_share")
    if price in (None, ""):
        price = amount / shares if shares else Decimal(0)
    amount_per_share = parse_decimal_field(price, Transaction._meta.get_field("amount_per_share"))

    return {
        "security": security,
        "trade_date": trade_date,
        "transaction_type": transaction_type,
        "amount": amount,
        "shares": shares,
        "amount_per_share": amount_per_share,
        "commission": commission,
        "memo": str(payload.get("memo") or "").strip(),
    }
