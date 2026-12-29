from pathlib import PurePath

from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from core.models import Paycheck
from core.services.paycheck_import_service import COLUMNS, parse_paychecks
from core.views.import_preview import import_preview_response, is_import_preview


MAX_UPLOAD_BYTES = 5 * 1024 * 1024
PAYCHECK_CONFLICT_MESSAGE = (
    "A paycheck with this pay date and cheque number has different details. "
    "Remove the conflicting row or delete the old paycheck before importing a correction."
)


class PaycheckConflict(Exception):
    pass


def _preview_paychecks(user, rows):
    identities = {(row["pay_date"], row["cheque_number"]) for _, row in rows}
    dates = [pay_date for pay_date, _ in identities]
    fields = [field for _, field in COLUMNS]
    existing = {
        (row["pay_date"], row["cheque_number"]): row
        for row in Paycheck.objects.filter(user=user, pay_date__range=(min(dates), max(dates))).values(*fields)
        if (row["pay_date"], row["cheque_number"]) in identities
    }
    seen = {}
    preview_rows = []
    for location, row in rows:
        identity = (row["pay_date"], row["cheque_number"])
        prior = existing.get(identity) or seen.get(identity)
        preview = dict(row, location=location, is_duplicate=False, duplicate_reason="", conflict_reason="")
        if prior == row:
            preview["is_duplicate"] = True
            preview["duplicate_reason"] = (
                "already_in_ledger" if identity in existing else "duplicate_in_upload"
            )
        elif prior is not None:
            preview["conflict_reason"] = PAYCHECK_CONFLICT_MESSAGE
        else:
            seen[identity] = row
        preview_rows.append(preview)
    return import_preview_response(preview_rows)


@never_cache
@require_http_methods(["GET", "POST"])
def paychecks_collection(request):
    paychecks = Paycheck.objects.filter(user=request.user)
    if request.method == "GET":
        fields = [field for _, field in COLUMNS]
        return JsonResponse({
            "paychecks": list(paychecks.order_by("-pay_date", "-id").values("id", *fields))
        })
    return import_paychecks(request)


@never_cache
@require_http_methods(["POST"])
def import_paychecks(request):
    uploads = request.FILES.getlist("file")
    if not uploads:
        return JsonResponse({"error": "Choose a pay history workbook (.xlsx)."}, status=400)
    if sum(upload.size for upload in uploads) > MAX_UPLOAD_BYTES:
        return JsonResponse({"error": "Pay history uploads must be 5 MiB or smaller in total."}, status=400)

    rows = []
    for number, upload in enumerate(uploads, start=1):
        extension = PurePath(upload.name).suffix.lower()
        prefix = f"File {number}: " if len(uploads) > 1 else ""
        if extension != ".xlsx":
            return JsonResponse({"error": f"{prefix}Choose a pay history workbook (.xlsx)."}, status=400)
        try:
            parsed = parse_paychecks(upload.read())
        except ValueError as exc:
            return JsonResponse({"error": f"{prefix}{exc}"}, status=400)
        rows.extend((f"{prefix}{location}", row) for location, row in parsed)

    if is_import_preview(request):
        return _preview_paychecks(request.user, rows)

    try:
        imported = 0
        with transaction.atomic():
            for location, row in rows:
                identity = {"pay_date": row["pay_date"], "cheque_number": row["cheque_number"]}
                paycheck, created = Paycheck.objects.get_or_create(user=request.user, **identity, defaults=row)
                if not created and any(getattr(paycheck, field) != value for field, value in row.items()):
                    raise PaycheckConflict(
                        f"{location}: {PAYCHECK_CONFLICT_MESSAGE}"
                    )
                imported += int(created)
    except PaycheckConflict as exc:
        return JsonResponse({"error": str(exc)}, status=409)

    return JsonResponse({"imported": imported, "skipped": len(rows) - imported})


@require_http_methods(["DELETE"])
def paycheck_item(request, paycheck_id):
    deleted, _ = Paycheck.objects.filter(user=request.user, id=paycheck_id).delete()
    if not deleted:
        return JsonResponse({"error": "Paycheck not found."}, status=404)
    return JsonResponse({"ok": True})
