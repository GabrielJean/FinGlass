from django.db import transaction

from core.services.ledger_writes import lock_user_writes
from core.services.input_validation import read_transaction_payload, selected_transaction_ids


def recategorize_transactions(
    request, queryset, *, category_field, normalize_selected, infer_category,
):
    raw_body = request.body
    empty_form = (
        request.content_type in {"multipart/form-data", "application/x-www-form-urlencoded"}
        and not request.POST and not request.FILES
    )
    payload = {} if empty_form else read_transaction_payload(raw_body)
    if payload:
        ids = selected_transaction_ids(payload)
        value = payload.get(category_field)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{category_field} is required")
        category = normalize_selected(value)
        max_length = queryset.model._meta.get_field(category_field).max_length
        if len(category) > max_length:
            raise ValueError(f"{category_field} must be at most {max_length} characters")

        updated = queryset.filter(pk__in=ids).update(**{category_field: category})
        return {"updated": updated, category_field: category}

    with transaction.atomic():
        lock_user_writes(request.user.id)
        scanned = 0
        changed = []
        for row in queryset.iterator():
            scanned += 1
            category = infer_category(row)
            if category and category != str(getattr(row, category_field) or "").strip():
                setattr(row, category_field, category)
                changed.append(row)
        updated = queryset.bulk_update(changed, [category_field])
    return {"scanned": scanned, "updated": updated}
