import json
from collections import defaultdict

from django.db.models import Count
from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_http_methods

from core.constants import CHEQUING_DEFAULT_PROVIDER, CHEQUING_SUPPORTED_PROVIDERS
from core.models import ChequingAccount, ChequingTransaction
from core.services.bank_accounts import delete_bank_account, rename_bank_account
from core.services.bank_recategorization import recategorize_transactions
from core.services.input_validation import read_transaction_payload, selected_transaction_ids
from core.services.banking_queries import transaction_page
from core.services.chequing_service import normalize_chequing_category, parse_bool_query


_INTERNAL_TRANSFER_OUT_CODES = {"TRFOUT", "TRFOUTTF", "INTERNAL_TRANSFER_SOURCE"}
_INTERNAL_TRANSFER_IN_CODES = {
    "TRFINTF",
    "TRFIN",
    "INTERNAL_TRANSFER_DESTINATION",
    "OVERDRAFT_TRANSFER_DESTINATION",
}
_INTERNAL_TRANSFER_SAVINGS_INVESTING_HINTS = (
    "saving",
    "savings",
    "invest",
    "investment",
    "rrsp",
    "tfsa",
    "fhsa",
)

_CATEGORY_DISPLAY_MAP = {
    # Legacy labels are normalized to plain language naming.
    "Savings Out (to Savings/Investments)": "Saving Money",
    "Money Into Savings (to Savings/Investments)": "Saving Money",
    "Transfer To Savings/Investments": "Saving Money",
    "Internal Transfer Out (Savings/Expenses)": "Saving Money",
    "Savings In (from Savings/Investments)": "Drawing from Savings",
    "Money Out of Savings (from Savings/Investments)": "Drawing from Savings",
    "Transfer From Savings/Investments": "Drawing from Savings",
    "Internal Transfer In (Savings/Expenses)": "Drawing from Savings",
    "Not Saving Money": "Drawing from Savings",
    "Using Savings": "Drawing from Savings",
}


def _display_chequing_category(value):
    category = str(value or "Other").strip() or "Other"
    return _CATEGORY_DISPLAY_MAP.get(category, category)


def _db_categories_for_filter(value):
    category = _display_chequing_category(value)
    if category == "Other":
        return ["Other", ""]
    return [category, *(legacy for legacy, display in _CATEGORY_DISPLAY_MAP.items() if display == category)]


def _filtered_transactions(request):
    params = request.GET
    start_date = str(params.get("start_date") or "").strip()
    end_date = str(params.get("end_date") or "").strip()
    category = str(params.get("category") or "").strip()
    search = str(params.get("search") or "").strip()
    account_label = str(params.get("account_label") or params.get("account") or "").strip()
    direction = str(params.get("direction") or "").strip().lower()

    queryset = ChequingTransaction.objects.filter(user=request.user)
    if start_date:
        queryset = queryset.filter(transaction_date__gte=start_date)
    if end_date:
        queryset = queryset.filter(transaction_date__lte=end_date)
    if category:
        queryset = queryset.filter(category__in=_db_categories_for_filter(category))
    if account_label:
        queryset = queryset.filter(account_label=account_label)
    if search:
        queryset = queryset.filter(description__icontains=search)
    if direction in {"in", "inflow"}:
        queryset = queryset.filter(amount__gt=0)
    elif direction in {"out", "outflow"}:
        queryset = queryset.filter(amount__lt=0)
    if not parse_bool_query(params.get("include_hidden")):
        queryset = queryset.filter(is_hidden=False)
    return queryset


def _read_json(request):
    try:
        if not request.body:
            return {}
        return json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return {}


def _tx_dict(row):
    amount = float(row.amount or 0)
    return {
        "id": row.id,
        "account_label": row.account_label,
        "transaction_date": row.transaction_date.isoformat() if row.transaction_date else "",
        "transaction_code": row.transaction_code or "",
        "description": row.description or "",
        "category": _display_chequing_category(row.category),
        "amount": amount,
        "balance": float(row.balance) if row.balance is not None else None,
        "currency": row.currency or "CAD",
        "is_hidden": bool(row.is_hidden),
        "direction": "in" if amount > 0 else "out" if amount < 0 else "neutral",
    }


def _normalize_account_label(value):
    label = str(value or "").strip()
    return label[:128]


def _normalize_chequing_provider(value):
    raw = str(value or "").strip().lower()
    if not raw:
        return CHEQUING_DEFAULT_PROVIDER
    return CHEQUING_SUPPORTED_PROVIDERS.get(raw)


def _is_internal_transfer_to_savings_or_investing(code, category, description):
    if code in _INTERNAL_TRANSFER_OUT_CODES or category == "Saving Money":
        return True
    return any(token in description for token in _INTERNAL_TRANSFER_SAVINGS_INVESTING_HINTS)


def _is_internal_transfer_from_savings_or_investing(code, category, description):
    if code in _INTERNAL_TRANSFER_IN_CODES or category == "Drawing from Savings":
        return True
    return "transfer" in description and any(token in description for token in _INTERNAL_TRANSFER_SAVINGS_INVESTING_HINTS)


def _cash_flow_highlight(amount, description, category, transaction_date):
    return {
        "amount": round(abs(amount), 2),
        "description": description.strip(),
        "category": category,
        "transaction_date": transaction_date.isoformat(),
    }


@require_http_methods(["GET", "DELETE"])
def chequing_transactions_collection(request):
    if request.method == "GET":
        return chequing_transactions(request)
    return delete_all_chequing_transactions(request)


@require_GET
def chequing_dashboard(request):
    latest_transaction_date = (
        ChequingTransaction.objects.filter(user=request.user)
        .order_by("-transaction_date", "-id")
        .values_list("transaction_date", flat=True)
        .first()
    )

    rows = _filtered_transactions(request).values_list(
        "transaction_date", "transaction_code", "description", "category", "amount",
    )
    monthly_totals = defaultdict(lambda: {"in": 0.0, "out": 0.0, "internal_out": 0.0})
    category_totals = defaultdict(lambda: {"in": 0.0, "out": 0.0, "count": 0})
    total_in = total_out = 0.0
    transactions = listed_transactions = inflow_count = outflow_count = 0
    include_zero = parse_bool_query(request.GET.get("include_zero"))
    largest_inflow = largest_outflow = None

    for transaction_date, code, description, raw_category, raw_amount in rows.iterator():
        amount = float(raw_amount)
        category = _display_chequing_category(raw_category)
        description = description or ""
        code = (code or "").strip().upper()
        month = transaction_date.isoformat()[:7]
        transactions += 1
        listed_transactions += include_zero or amount != 0
        totals = category_totals[category]
        totals["count"] += 1

        if amount >= 0:
            totals["in"] += amount
            if _is_internal_transfer_from_savings_or_investing(code, category, description.lower()):
                continue
            monthly_totals[month]["in"] += amount
            total_in += amount
            if amount > 0:
                inflow_count += 1
                if largest_inflow is None or amount > largest_inflow[0]:
                    largest_inflow = (amount, description, category, transaction_date)
        else:
            totals["out"] -= amount
            if _is_internal_transfer_to_savings_or_investing(code, category, description.lower()):
                monthly_totals[month]["internal_out"] -= amount
                continue
            monthly_totals[month]["out"] -= amount
            total_out -= amount
            outflow_count += 1
            if largest_outflow is None or amount < largest_outflow[0]:
                largest_outflow = (amount, description, category, transaction_date)

    total_in = round(total_in, 2)
    total_out = round(total_out, 2)
    net_flow = round(total_in - total_out, 2)
    summary = {
        "total_in": total_in,
        "total_out": total_out,
        "money_in": total_in,
        "money_out": total_out,
        "net_flow": net_flow,
        "transactions": transactions,
        "listed_transactions": listed_transactions,
        "inflow_transactions": inflow_count,
        "outflow_transactions": outflow_count,
    }

    monthly = []
    for month in sorted(monthly_totals.keys()):
        month_in = round(monthly_totals[month]["in"], 2)
        month_out = round(monthly_totals[month]["out"], 2)
        month_internal_out = round(monthly_totals[month]["internal_out"], 2)
        monthly.append(
            {
                "month": month,
                "in": month_in,
                "out": month_out,
                "internal_out": month_internal_out,
                "net": round(month_in - month_out, 2),
            }
        )

    categories = []
    for name, totals in category_totals.items():
        category_in = round(totals["in"], 2)
        category_out = round(totals["out"], 2)
        categories.append(
            {
                "category": name,
                "total_in": category_in,
                "total_out": category_out,
                "net": round(category_in - category_out, 2),
                "count": totals["count"],
            }
        )

    categories.sort(key=lambda item: item.get("total_out", 0), reverse=True)

    months_count = len(monthly)
    avg_monthly_in = round(total_in / months_count, 2) if months_count else 0.0
    avg_monthly_out = round(total_out / months_count, 2) if months_count else 0.0
    positive_months = sum(1 for row in monthly if float(row.get("net") or 0) > 0)
    savings_rate_pct = round((net_flow / total_in) * 100, 1) if total_in > 0 else 0.0

    top_spending_category = categories[0] if categories else None
    top_spending_share_pct = 0.0
    if top_spending_category and total_out > 0:
        top_spending_share_pct = round((float(top_spending_category.get("total_out") or 0) / total_out) * 100, 1)

    insights = {
        "months_count": months_count,
        "positive_months": positive_months,
        "avg_monthly_in": avg_monthly_in,
        "avg_monthly_out": avg_monthly_out,
        "savings_rate_pct": savings_rate_pct,
        "largest_outflow": _cash_flow_highlight(*largest_outflow) if largest_outflow else None,
        "largest_inflow": _cash_flow_highlight(*largest_inflow) if largest_inflow else None,
        "top_spending_category": {
            "category": str(top_spending_category.get("category") or "Other").strip() or "Other",
            "total_out": round(float(top_spending_category.get("total_out") or 0), 2),
            "share_pct": top_spending_share_pct,
        }
        if top_spending_category
        else None,
    }

    return JsonResponse(
        {
            "summary": summary,
            "insights": insights,
            "monthly": monthly,
            "categories": categories,
            "latest_transaction_date": latest_transaction_date.isoformat() if latest_transaction_date else "",
        }
    )


@require_GET
def chequing_categories(request):
    include_hidden = parse_bool_query(request.GET.get("include_hidden"))
    queryset = ChequingTransaction.objects.filter(user=request.user)
    if not include_hidden:
        queryset = queryset.filter(is_hidden=False)

    rows = queryset.values_list("category", flat=True).distinct().order_by("category")
    categories = sorted({_display_chequing_category(value) for value in rows})
    return JsonResponse(categories, safe=False)


@require_GET
def chequing_accounts(request):
    include_hidden = parse_bool_query(request.GET.get("include_hidden"))
    tx_counts = {
        str(row["account_label"] or "").strip(): int(row["count"] or 0)
        for row in ChequingTransaction.objects.filter(user=request.user)
        .values("account_label")
        .annotate(count=Count("id"))
        if str(row["account_label"] or "").strip()
    }
    providers_by_label = {
        str(row.get("label") or "").strip(): str(row.get("provider") or CHEQUING_DEFAULT_PROVIDER).strip() or CHEQUING_DEFAULT_PROVIDER
        for row in ChequingAccount.objects.filter(user=request.user).values("label", "provider")
        if str(row.get("label") or "").strip()
    }
    accounts = set(providers_by_label.keys())

    tx_queryset = ChequingTransaction.objects.filter(user=request.user)
    if not include_hidden:
        tx_queryset = tx_queryset.filter(is_hidden=False)

    tx_labels = tx_queryset.values_list("account_label", flat=True).distinct()
    for label in tx_labels:
        normalized = str(label or "").strip()
        if not normalized:
            continue
        accounts.add(normalized)
        if normalized not in providers_by_label:
            providers_by_label[normalized] = CHEQUING_DEFAULT_PROVIDER

    return JsonResponse([
        {
            "label": label,
            "provider": providers_by_label.get(label, CHEQUING_DEFAULT_PROVIDER),
            "transactions": tx_counts.get(label, 0),
        }
        for label in sorted(accounts)
    ], safe=False)


@require_http_methods(["POST"])
def create_chequing_account(request):
    payload = _read_json(request)
    label = _normalize_account_label(payload.get("label"))
    provider = _normalize_chequing_provider(payload.get("provider"))
    if not label:
        return JsonResponse({"error": "label is required"}, status=400)
    if not provider:
        supported = ", ".join(CHEQUING_SUPPORTED_PROVIDERS.values())
        return JsonResponse({"error": f"Unsupported chequing bank. Supported banks: {supported}"}, status=400)

    account, created = ChequingAccount.objects.get_or_create(
        user=request.user,
        label=label,
        defaults={"provider": provider},
    )
    if not created:
        if account.provider != provider:
            return JsonResponse({"error": "Chequing account label already exists under a different bank"}, status=400)
        return JsonResponse({"error": "Chequing account already exists"}, status=400)

    return JsonResponse({"created": 1, "label": account.label, "provider": account.provider})


@require_http_methods(["POST", "PATCH"])
def rename_chequing_account(request, account_label):
    payload = _read_json(request)
    new_label = _normalize_account_label(payload.get("new_label") or payload.get("label"))
    old_label = _normalize_account_label(account_label)

    if not old_label:
        return JsonResponse({"error": "account label is required"}, status=400)
    if not new_label:
        return JsonResponse({"error": "new_label is required"}, status=400)
    if new_label == old_label:
        return JsonResponse({"updated": 0, "old_label": old_label, "new_label": new_label})

    result = rename_bank_account(request.user.id, old_label, new_label, credit_card=False)
    if result is None:
        return JsonResponse({"error": "Chequing account not found"}, status=404)
    reassigned_tx, merged = result

    return JsonResponse({
        "updated": 1,
        "old_label": old_label,
        "new_label": new_label,
        "merged": merged,
        "reassigned_transactions": reassigned_tx,
    })


@require_http_methods(["POST", "DELETE"])
def delete_chequing_account(request, account_label):
    label = _normalize_account_label(account_label)
    if not label:
        return JsonResponse({"error": "account label is required"}, status=400)

    deleted_tx, deleted_acc = delete_bank_account(request.user.id, label, credit_card=False)

    if deleted_tx == 0 and deleted_acc == 0:
        return JsonResponse({"error": "Chequing account not found"}, status=404)

    return JsonResponse({
        "deleted": deleted_tx,
        "account_deleted": deleted_acc,
        "account_label": label,
    })


@require_GET
def chequing_transactions(request):
    queryset = _filtered_transactions(request)
    if not parse_bool_query(request.GET.get("include_zero")):
        queryset = queryset.exclude(amount=0)
    try:
        rows = transaction_page(queryset, request.GET)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    return JsonResponse([_tx_dict(row) for row in rows], safe=False)


@require_http_methods(["POST", "PATCH"])
def set_chequing_transaction_hidden(request, transaction_id):
    payload = _read_json(request)
    hidden = bool(payload.get("hidden", True) if "hidden" in payload else payload.get("is_hidden", True))

    updated = ChequingTransaction.objects.filter(
        id=transaction_id,
        user=request.user,
    ).update(is_hidden=hidden)
    if updated == 0:
        return JsonResponse({"error": "Chequing transaction not found"}, status=404)
    return JsonResponse({"updated": 1, "hidden": hidden})


@require_http_methods(["POST"])
def set_many_chequing_transactions_hidden(request):
    try:
        payload = read_transaction_payload(request.body)
        normalized_ids = selected_transaction_ids(payload)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    hidden = bool(payload.get("hidden", True) if "hidden" in payload else payload.get("is_hidden", True))

    updated = ChequingTransaction.objects.filter(
        user=request.user,
        id__in=normalized_ids,
    ).update(is_hidden=hidden)

    return JsonResponse({"updated": updated, "hidden": hidden})


@require_http_methods(["DELETE"])
def delete_chequing_transaction(request, transaction_id):
    deleted, _ = ChequingTransaction.objects.filter(
        id=transaction_id,
        user=request.user,
    ).delete()
    if deleted == 0:
        return JsonResponse({"error": "Chequing transaction not found"}, status=404)
    return JsonResponse({"deleted": 1})


@require_http_methods(["POST", "DELETE"])
def delete_many_chequing_transactions(request):
    try:
        payload = read_transaction_payload(request.body)
        normalized_ids = selected_transaction_ids(payload)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    deleted, _ = ChequingTransaction.objects.filter(
        user=request.user,
        id__in=normalized_ids,
    ).delete()

    return JsonResponse({"deleted": deleted})


@require_http_methods(["POST"])
def recategorize_chequing_transactions(request):
    queryset = ChequingTransaction.objects.filter(user=request.user)
    try:
        result = recategorize_transactions(
            request, queryset,
            category_field="category",
            normalize_selected=_display_chequing_category,
            infer_category=lambda row: normalize_chequing_category(row.transaction_code, row.description, row.amount),
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    return JsonResponse(result)


@require_http_methods(["DELETE"])
def delete_all_chequing_transactions(request):
    account_label = str(request.GET.get("account_label") or request.GET.get("account") or "").strip()
    queryset = ChequingTransaction.objects.filter(user=request.user)
    if account_label:
        queryset = queryset.filter(account_label=account_label)
    deleted, _ = queryset.delete()
    return JsonResponse({"deleted": deleted})
