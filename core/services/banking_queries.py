from datetime import date

from django.db.models import Q

from core.constants import MAX_DATABASE_ROW_LIMIT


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
        queryset = queryset.filter(Q(transaction_date__lt=day) | Q(transaction_date=day, id__lt=row_id))

    rows = queryset.order_by("-transaction_date", "-id")
    return rows if limit is None else rows[:min(limit, MAX_DATABASE_ROW_LIMIT)]
