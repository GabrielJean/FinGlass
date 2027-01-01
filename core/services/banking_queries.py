from datetime import date

from django.db.models import Q, Value
from django.db.models.functions import Coalesce, Lower, NullIf

from core.constants import MAX_DATABASE_ROW_LIMIT
from core.models import CreditCardTransaction


def transaction_page(queryset, params):
    limit_raw = str(params.get("limit") or "300").strip().lower() or "300"
    if limit_raw in {"all", "none"}:
        limit = None
    else:
        try:
            limit = int(limit_raw)
        except ValueError as exc:
            raise ValueError("limit must be an integer or 'all'") from exc
        if limit < 1:
            raise ValueError("limit must be >= 1 or 'all'")

    sort = params.get("sort", "-date")
    descending = sort.startswith("-")
    column = sort.removeprefix("-")
    card = queryset.model is CreditCardTransaction
    fields = {
        "date": "transaction_date",
        "amount": "amount",
        "description": "merchant_name" if card else "description",
        "category": "merchant_category" if card else "category",
        "account": "card_label" if card else "account_label",
    }
    if column not in fields:
        raise ValueError("Invalid transaction sort column")
    field = fields[column]
    if column not in ("date", "amount"):
        fallback = "provider" if card and column == "account" else Value("")
        queryset = queryset.annotate(sort_text=Lower(Coalesce(NullIf(field, Value("")), fallback)))
        field = "sort_text"

    before_date = params.get("before_date")
    before_id = params.get("before_id")
    if before_date is not None or before_id is not None:
        try:
            day = date.fromisoformat(before_date)
            row_id = int(before_id)
        except (TypeError, ValueError) as exc:
            raise ValueError("before_date and before_id must be a valid date and transaction ID") from exc
        if not 1 <= row_id <= MAX_DATABASE_ROW_LIMIT:
            raise ValueError("before_id must be a positive transaction ID")
        boundary = day
        if column != "date":
            boundary = queryset.filter(id=row_id, transaction_date=day).values_list(field, flat=True).first()
            if boundary is None:
                raise ValueError("Invalid transaction cursor")
        comparison = "lt" if descending else "gt"
        queryset = queryset.filter(
            Q(**{f"{field}__{comparison}": boundary})
            | Q(**{field: boundary, f"id__{comparison}": row_id})
        )

    prefix = "-" if descending else ""
    rows = queryset.order_by(prefix + field, prefix + "id")
    return rows if limit is None else rows[:min(limit, MAX_DATABASE_ROW_LIMIT)]
