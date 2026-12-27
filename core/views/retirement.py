import json
from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from core.models import RetirementPlan
from core.retirement import export_audit_csv_string, load_raw_tax_constants, run_retirement_simulation
from core.retirement.plan import normalize_plan_data, parse_simulation_parameters, spouse_profile_defaults


def _read_json(request):
    try:
        if not request.body:
            return {}
        payload = json.loads(request.body.decode("utf-8"))
        return payload if isinstance(payload, dict) else {}
    except (ValueError, UnicodeDecodeError):
        return {}


@require_http_methods(["GET", "PUT"])
def retirement_plan_endpoint(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Unauthorized"}, status=401)

    plan, _ = RetirementPlan.objects.get_or_create(
        user=request.user,
        defaults={"name": "My Quebec Retirement Plan", "plan_data": {}},
    )

    payload = _read_json(request) if request.method == "PUT" else {}
    submitted_plan = payload.get("plan_data")
    try:
        plan_data = normalize_plan_data(submitted_plan if isinstance(submitted_plan, dict) else plan.plan_data)
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": f"Invalid retirement plan input: {exc}"}, status=400)

    if request.method == "PUT":
        if "name" in payload:
            plan.name = str(payload["name"]).strip() or "My Quebec Retirement Plan"
        if isinstance(submitted_plan, dict):
            plan.plan_data = plan_data
        plan.save()

    return JsonResponse({
        "id": plan.id,
        "name": plan.name,
        "plan_data": plan_data,
        "spouse_defaults": spouse_profile_defaults(),
        "updated_at": plan.updated_at.isoformat(),
    })


@require_POST
def retirement_simulate_endpoint(request):
    payload = _read_json(request)
    try:
        params = parse_simulation_parameters(payload.get("plan_data", payload))
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": f"Invalid retirement plan input: {exc}"}, status=400)

    include_comparison = bool(payload.get("include_comparison", True))
    include_monte_carlo = bool(payload.get("include_monte_carlo", True))

    result = run_retirement_simulation(
        params,
        include_comparison=include_comparison,
        include_monte_carlo=include_monte_carlo,
    )
    return JsonResponse(result)


@require_POST
def retirement_export_csv_endpoint(request):
    payload = _read_json(request)
    try:
        params = parse_simulation_parameters(payload.get("plan_data", payload))
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": f"Invalid retirement plan input: {exc}"}, status=400)

    result = run_retirement_simulation(params, include_comparison=False, include_monte_carlo=False)
    csv_content = export_audit_csv_string(result.get("audit_table", []))

    response = HttpResponse(csv_content, content_type="text/csv")
    response["Content-Disposition"] = 'attachment; filename="quebec_retirement_audit_2026.csv"'
    return response


@require_GET
def retirement_config_endpoint(request):
    try:
        constants = load_raw_tax_constants()
        return JsonResponse(constants)
    except Exception as exc:
        return JsonResponse({"error": str(exc)}, status=500)

