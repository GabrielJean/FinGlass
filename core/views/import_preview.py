from django.http import JsonResponse

from core.services.registered_import_preview import mark_registered_replacement_duplicates


def is_import_preview(request):
    return str(request.POST.get("preview_only") or "").strip().lower() in {"1", "true", "yes", "on"}


def import_preview_response(rows):
    return JsonResponse({"rows": rows, "parsed": len(rows), "imported": 0})


def registered_import_preview(parsed_import, transactions, *, account_type):
    if account_type == "fhsa":
        rows = [dict(row, is_duplicate=False, duplicate_reason="") for row in transactions]
    else:
        rows = mark_registered_replacement_duplicates(transactions, rrsp=account_type == "rrsp")
    opening_balance = parsed_import.get("opening_balance")
    if opening_balance is not None:
        rows.append({
            "contribution_type": "OpeningBalance",
            "amount": opening_balance,
            "year": parsed_import.get("opening_balance_base_year"),
            "is_duplicate": False,
            "duplicate_reason": "",
        })
    rows.extend({
        "contribution_type": "AnnualLimit",
        "amount": limit["annual_limit"],
        "year": limit["year"],
        "is_duplicate": False,
        "duplicate_reason": "",
    } for limit in parsed_import.get("annual_limits", []))
    return import_preview_response(rows)


def duplicate_transaction_response():
    return JsonResponse({
        "error": "A matching transaction already exists. No transaction was added.",
        "code": "duplicate_transaction",
    }, status=409)
