import hashlib
import json
from itertools import groupby
from operator import attrgetter

from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_http_methods

from core.constants import SUPPORTED_TRANSACTION_TYPES
from core.models import Transaction
from core.services.acb_service import calculate_ledger_rows
from core.services.input_validation import read_transaction_payload, selected_transaction_ids
from core.services.ledger_writes import serialize_ledger_mutation
from core.views.import_preview import duplicate_transaction_response
from core.services.transactions_service import parse_transaction_payload


def _tx_to_dict(tx):
    return {
        "id": tx.id,
        "security": tx.security,
        "trade_date": tx.trade_date.isoformat(),
        "transaction_type": tx.transaction_type,
        "amount": float(tx.amount),
        "shares": float(tx.shares),
        "amount_per_share": float(tx.amount_per_share or 0),
        "commission": float(tx.commission),
        "memo": tx.memo,
        "source": tx.source,
        "created_at": tx.created_at.isoformat() if tx.created_at else None,
    }


@require_http_methods(["GET", "POST"])
def transactions_collection(request):
    if request.method == "GET":
        return list_transactions(request)
    return create_transaction(request)


@require_http_methods(["PUT", "DELETE"])
def transactions_item(request, transaction_id):
    if request.method == "PUT":
        return update_transaction(request, transaction_id)
    return delete_transaction(request, transaction_id)


@require_GET
def list_transactions(request):
    security = request.GET.get("security", "").strip()
    queryset = Transaction.objects.filter(user=request.user)
    if security:
        queryset = queryset.filter(security=security)
    rows = queryset.order_by("trade_date", "id")
    return JsonResponse([_tx_to_dict(row) for row in rows], safe=False)


@require_http_methods(["POST"])
@serialize_ledger_mutation
def create_transaction(request):
    try:
        data = read_transaction_payload(request.body)
        tx = parse_transaction_payload(data)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    if data.get("allow_duplicate") is not True and Transaction.objects.filter(
        user=request.user, security=tx["security"], trade_date=tx["trade_date"],
        transaction_type=tx["transaction_type"], shares=tx["shares"],
        amount=tx["amount"], commission=tx["commission"],
    ).exists():
        return duplicate_transaction_response()

    created = Transaction.objects.create(
        user=request.user,
        security=tx["security"],
        trade_date=tx["trade_date"],
        transaction_type=tx["transaction_type"],
        amount=tx["amount"],
        shares=tx["shares"],
        amount_per_share=tx["amount_per_share"],
        commission=tx["commission"],
        memo=tx["memo"],
        source="manual",
    )
    return JsonResponse({"id": created.id}, status=201)


@require_http_methods(["PUT"])
def update_transaction(request, transaction_id):
    try:
        tx = parse_transaction_payload(read_transaction_payload(request.body))
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    updated = Transaction.objects.filter(id=transaction_id, user=request.user).update(
        security=tx["security"],
        trade_date=tx["trade_date"],
        transaction_type=tx["transaction_type"],
        amount=tx["amount"],
        shares=tx["shares"],
        amount_per_share=tx["amount_per_share"],
        commission=tx["commission"],
        memo=tx["memo"],
    )
    if updated == 0:
        return JsonResponse({"error": "Transaction not found"}, status=404)

    return JsonResponse({"updated": 1})


@require_http_methods(["DELETE"])
def delete_transaction(request, transaction_id):
    deleted, _ = Transaction.objects.filter(id=transaction_id, user=request.user).delete()
    if deleted == 0:
        return JsonResponse({"error": "Transaction not found"}, status=404)
    return JsonResponse({"deleted": 1})


@require_http_methods(["POST", "DELETE"])
def delete_many_transactions(request):
    try:
        normalized_ids = selected_transaction_ids(read_transaction_payload(request.body))
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    deleted, _ = Transaction.objects.filter(user=request.user, id__in=normalized_ids).delete()
    return JsonResponse({"deleted": deleted})


@require_http_methods(["GET", "DELETE"])
@serialize_ledger_mutation
def get_ledger(request):
    security = request.GET.get("security", "").strip()
    if not security:
        return JsonResponse({"error": "security query parameter is required"}, status=400)

    rows = (
        Transaction.objects.filter(user=request.user, security=security)
        .order_by("trade_date", "id")
    )
    trades = [_tx_to_dict(row) for row in rows]
    if request.method == "DELETE" or request.GET.get("snapshot") == "1":
        snapshot = hashlib.sha256(json.dumps(trades, sort_keys=True).encode()).hexdigest()
        if request.method == "DELETE":
            if not trades or request.headers.get("If-Match") != f'"{snapshot}"':
                return JsonResponse({"error": "Ledger changed. Reload it before deleting."}, status=412)
            rows.delete()
            return JsonResponse({"deleted": len(trades)})
        return JsonResponse({"rows": calculate_ledger_rows(trades), "snapshot": snapshot})
    ledger = calculate_ledger_rows(trades)
    return JsonResponse(ledger, safe=False)


@require_GET
def list_securities(request):
    trades = Transaction.objects.filter(user=request.user).order_by("security", "trade_date", "id")

    result = []
    for security, rows in groupby(trades.iterator(), key=attrgetter("security")):
        ledger = calculate_ledger_rows(_tx_to_dict(row) for row in rows)
        latest = ledger[-1]
        total_capital_gain = round(sum(item["capital_gain"] for item in ledger), 4)

        result.append(
            {
                "security": security,
                "share_balance": latest["share_balance"],
                "acb": latest["acb"],
                "acb_per_share": latest["acb_per_share"],
                "realized_capital_gain": total_capital_gain,
                "transaction_count": len(ledger),
            }
        )

    return JsonResponse(result, safe=False)


@require_GET
def list_transaction_types(request):
    return JsonResponse(sorted(SUPPORTED_TRANSACTION_TYPES), safe=False)
