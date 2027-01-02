from datetime import date

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from core.models import NetWorthHistory
from core.services.input_validation import parse_decimal_field, read_transaction_payload


def _entry_values(request):
    payload = read_transaction_payload(request.body)
    values = {}
    if "breakdown" in payload:
        values["breakdown"] = payload["breakdown"]
    if request.method == "PATCH":
        if not values:
            raise ValueError("The breakdown must be a list.")
        return values
    try:
        entry_date = date.fromisoformat(str(payload.get("entry_date") or "").strip())
    except ValueError as exc:
        raise ValueError("entry_date must be a valid date in YYYY-MM-DD format") from exc
    if not values.get("breakdown"):
        values["amount"] = parse_decimal_field(payload.get("amount"), NetWorthHistory._meta.get_field("amount"))
    return {
        **values,
        "entry_date": entry_date,
        "note": str(payload.get("note") or "").strip(),
    }


def _entry_dict(entry):
    return {
        "id": entry.id,
        "breakdown": entry.breakdown,
        "entry_date": entry.entry_date.isoformat(),
        "amount": float(entry.amount),
        "note": entry.note or "",
    }


@require_http_methods(["GET", "POST"])
def net_worth_collection(request):
    if request.method == "GET":
        rows = NetWorthHistory.objects.filter(user=request.user).order_by("entry_date", "id")
        return JsonResponse([_entry_dict(row) for row in rows], safe=False)

    try:
        values = _entry_values(request)
        with transaction.atomic():
            entry = NetWorthHistory.objects.create(user=request.user, **values)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except IntegrityError:
        return JsonResponse({"error": "A net worth snapshot already exists for that date"}, status=400)
    return JsonResponse(_entry_dict(entry), status=201)


@require_http_methods(["PUT", "PATCH", "DELETE"])
def net_worth_item(request, entry_id):
    entries = NetWorthHistory.objects.filter(id=entry_id, user=request.user)
    if request.method == "DELETE":
        deleted, _ = entries.delete()
        if not deleted:
            return JsonResponse({"error": "Net worth entry not found"}, status=404)
        return JsonResponse({"deleted": 1})

    try:
        values = _entry_values(request)
        with transaction.atomic():
            entry = entries.select_for_update().first()
            if entry is None:
                return JsonResponse({"error": "Net worth entry not found"}, status=404)
            for field, value in values.items():
                setattr(entry, field, value)
            entry.save(update_fields={*values, "updated_at"})
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except IntegrityError:
        return JsonResponse({"error": "A net worth snapshot already exists for that date"}, status=400)
    return JsonResponse(_entry_dict(entry))
