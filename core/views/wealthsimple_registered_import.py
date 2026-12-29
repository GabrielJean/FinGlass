import csv

from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from core.services.wealthsimple_registered_import import import_wealthsimple_registered, wealthsimple_activity_reader
from core.views.import_preview import is_import_preview


def wealthsimple_registered_response(request, text, *, account_type=None):
    try:
        reader = wealthsimple_activity_reader(text)
        if reader is None:
            return None
        preview_only = is_import_preview(request)
        if not preview_only and request.POST.get("overwrite_mode") != "append":
            return JsonResponse({"error": "Preview the Wealthsimple statement and confirm an append import."}, status=400)
        return JsonResponse(import_wealthsimple_registered(
            reader, request.user.id, preview_only=preview_only, only_type=account_type,
        ))
    except (ValueError, csv.Error) as exc:
        message = "Could not read the CSV. Download a fresh Wealthsimple statement." if isinstance(exc, csv.Error) else str(exc)
        return JsonResponse({"error": message}, status=400)


@require_http_methods(["POST"])
def wealthsimple_registered_import(request):
    files = request.FILES.getlist("file")
    if len(files) != 1 or not files[0].name:
        return JsonResponse({"error": "Choose one Wealthsimple Custom activity statement CSV."}, status=400)
    try:
        text = files[0].read().decode("utf-8-sig")
    except UnicodeDecodeError:
        return JsonResponse({"error": "Failed to read uploaded CSV file."}, status=400)
    response = wealthsimple_registered_response(request, text)
    if response is not None:
        return response
    return JsonResponse({"error": "Choose the original CSV from Wealthsimple’s Custom activity statement."}, status=400)
