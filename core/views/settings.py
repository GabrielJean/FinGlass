import json

from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_http_methods

from core.services.settings_service import (
    dismiss_tip,
    get_dismissed_tips,
    get_feature_settings,
    reset_dismissed_tips,
    update_feature_settings,
)


def _read_json(request):
    try:
        if not request.body:
            return {}
        return json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return {}


@require_http_methods(["GET", "PUT"])
def settings_features(request):
    if request.method == "GET":
        return get_settings_features(request)
    return update_settings_features(request)


@require_GET
def get_settings_features(request):
    return JsonResponse({"features": get_feature_settings(request.user)})


@require_http_methods(["PUT"])
def update_settings_features(request):
    payload = _read_json(request)
    if not isinstance(payload, dict):
        return JsonResponse({"error": "features object is required"}, status=400)

    complete_onboarding = payload.get("complete_onboarding", False)
    if not isinstance(complete_onboarding, bool):
        return JsonResponse({"error": "complete_onboarding must be a boolean"}, status=400)

    try:
        updated = update_feature_settings(
            request.user, payload.get("features"), complete_onboarding=complete_onboarding
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"features": updated})


@require_http_methods(["GET", "PUT", "DELETE"])
def settings_tips(request):
    if request.method == "GET":
        dismissed = get_dismissed_tips(request.user)
    elif request.method == "DELETE":
        dismissed = reset_dismissed_tips(request.user)
    else:
        payload = _read_json(request)
        if not isinstance(payload, dict):
            return JsonResponse({"error": "Tip ID is required"}, status=400)
        try:
            dismissed = dismiss_tip(request.user, payload.get("tip"))
        except ValueError as exc:
            return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"dismissed": dismissed})
