from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from core.models import RetirementPlan
from core.retirement import export_audit_csv_string, load_raw_tax_constants, run_retirement_simulation
from core.retirement.optimizer import optimize_retirement
from core.retirement.plan import (
    normalize_plan_data, parse_plan_bool, parse_simulation_parameters, spouse_profile_defaults, validate_plan_shape,
)
from core.services.input_validation import read_transaction_payload
from core.services.retirement_live_data import get_retirement_live_data, save_retirement_housing


@require_GET
def retirement_live_data_endpoint(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Unauthorized"}, status=401)
    response = JsonResponse(get_retirement_live_data(request.user.id))
    response["Cache-Control"] = "private, no-store"
    return response


@require_http_methods(["PUT"])
def retirement_housing_endpoint(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Unauthorized"}, status=401)
    try:
        housing = save_retirement_housing(request.user.id, read_transaction_payload(request.body))
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    return JsonResponse({"housing": housing})


@require_http_methods(["GET", "PUT"])
def retirement_plan_endpoint(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Unauthorized"}, status=401)

    try:
        payload = read_transaction_payload(request.body) if request.method == "PUT" else {}
        submitted_plan = normalize_plan_data(validate_plan_shape(payload["plan_data"])) if "plan_data" in payload else None
        plan, _ = RetirementPlan.objects.get_or_create(
            user=request.user,
            defaults={"name": "My Quebec Retirement Plan", "plan_data": {}},
        )
        plan_data = submitted_plan if submitted_plan is not None else normalize_plan_data(plan.plan_data)
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": f"Invalid retirement plan input: {exc}"}, status=400)

    if request.method == "PUT":
        if "name" in payload:
            plan.name = str(payload["name"]).strip() or "My Quebec Retirement Plan"
        updated_fields = []
        if "name" in payload:
            updated_fields.append("name")
        if submitted_plan is not None:
            plan.plan_data = plan_data
            updated_fields.append("plan_data")
        if updated_fields:
            plan.save(update_fields=[*updated_fields, "updated_at"])

    return JsonResponse({
        "id": plan.id,
        "name": plan.name,
        "plan_data": plan_data,
        "is_example": not bool(plan.plan_data),
        "spouse_defaults": spouse_profile_defaults(),
        "updated_at": plan.updated_at.isoformat(),
    })


@require_POST
def retirement_simulate_endpoint(request):
    try:
        payload = read_transaction_payload(request.body)
        params = parse_simulation_parameters(validate_plan_shape(payload.get("plan_data", payload)))
        include_comparison = parse_plan_bool(payload.get("include_comparison", True), "include_comparison")
        include_monte_carlo = parse_plan_bool(payload.get("include_monte_carlo", True), "include_monte_carlo")
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": f"Invalid retirement plan input: {exc}"}, status=400)

    result = run_retirement_simulation(
        params,
        include_comparison=include_comparison,
        include_monte_carlo=include_monte_carlo,
    )
    return JsonResponse(result)


@require_POST
def retirement_optimize_endpoint(request):
    try:
        payload = read_transaction_payload(request.body)
        params = parse_simulation_parameters(validate_plan_shape(payload.get("plan_data")))
        result = optimize_retirement(
            params,
            goal=payload.get("goal"),
            target=payload.get("target"),
            benefit_objective=payload.get("benefit_objective", "success"),
        )
    except (TypeError, ValueError, OverflowError) as exc:
        return JsonResponse({"error": f"Invalid retirement optimizer input: {exc}"}, status=400)
    return JsonResponse(result)


@require_POST
def retirement_export_csv_endpoint(request):
    try:
        payload = read_transaction_payload(request.body)
        params = parse_simulation_parameters(validate_plan_shape(payload.get("plan_data", payload)))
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

