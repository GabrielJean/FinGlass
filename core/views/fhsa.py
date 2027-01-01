import json
import math
from functools import wraps
from datetime import datetime
from decimal import Decimal, InvalidOperation

from core.services.financial_calendar import financial_today
from django.db import transaction
from django.db.models import F
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods

from core.models import FhsaAccount, FhsaContribution
from core.services.fhsa_import_service import (
    import_fhsa_transactions_rows,
    parse_fhsa_import_csv_text,
    validate_fhsa_import_rows,
)
from core.services.fhsa_service import (
    FHSA_FIRST_YEAR,
    FHSA_TRACKED_OPENING_ROOM_CAP,
    can_accept_new_fhsa_contributions,
    calculate_fhsa_ledger,
    create_fhsa_transfer,
    get_fhsa_summary,
    get_user_fhsa_opening_balance,
    get_user_fhsa_opening_balance_base_year,
    is_fhsa_history_attested,
    is_user_fhsa_opening_balance_configured,
    reset_user_fhsa_data,
    set_user_fhsa_opening_balance,
    set_user_fhsa_opening_balance_base_year,
    set_fhsa_history_attested,
    validate_fhsa_deposit_room_for_date,
    validate_ledger_mutation,
    valid_fhsa_transfer_pair,
)
from core.services.ledger_writes import lock_user_writes
from core.services.manual_duplicates import contribution_exists, transfer_exists
from core.views.import_preview import duplicate_transaction_response, is_import_preview, registered_import_preview
from core.views.wealthsimple_registered_import import wealthsimple_registered_response


def serialize_fhsa_mutation(view):
    """Serialize a user's FHSA validation and writes, including on SQLite."""
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if request.method == 'GET':
            return view(request, *args, **kwargs)
        with transaction.atomic():
            lock_user_writes(request.user.pk)
            return view(request, *args, **kwargs)
    return wrapped


def _read_json(request):
    try:
        if not request.body:
            return {}
        return json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return {}


def _parse_bool(value):
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


def _parse_iso_date(value, *, field_name):
    text = str(value or "").strip()
    if not text:
        raise ValueError(f"{field_name} required")
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError as exc:
        raise ValueError(f"{field_name} must be in YYYY-MM-DD format") from exc


def _require_opening_balance_configured(user_id):
    if not is_user_fhsa_opening_balance_configured(user_id):
        return JsonResponse({"error": "Set FHSA available contribution room first"}, status=400)
    return None


def _validate_designation(user_id, contribution_date, amount, designated_type, exclude_id=None):
    base = get_user_fhsa_opening_balance_base_year(user_id)
    when = _parse_iso_date(contribution_date, field_name='contribution_date')
    if base is None or when.year < base:
        raise ValueError('First FHSA opening year required before designation')
    if not is_user_fhsa_opening_balance_configured(user_id) or get_user_fhsa_opening_balance(user_id):
        raise ValueError('Cannot validate designation with an unreconciled opening balance')
    rows = list(FhsaContribution.objects.filter(user_id=user_id).exclude(id=exclude_id).values(
        'id', 'contribution_date', 'contribution_type', 'amount', 'is_qualifying_withdrawal',
        'memo', 'withdrawal_classification', 'contribution_source', 'designated_type',
        'transfer_id', 'user_id', 'fhsa_account_id', 'fhsa_account__user_id'))
    candidate = {'id': 0, 'contribution_date': when, 'contribution_type': 'Withdrawal',
                 'amount': amount, 'is_qualifying_withdrawal': False, 'memo': '',
                 'withdrawal_classification': 'designated', 'designated_type': designated_type}
    # Sort last on the date; transactions on the same day cannot be sequenced reliably.
    candidate['id'] = max([r['id'] for r in rows] + [0]) + 1
    rows.append(candidate)
    ledger = calculate_fhsa_ledger(rows, base, when.year)
    if ledger['uncertain']:
        raise ValueError('Classify legacy withdrawals before validating a designation')
    item = next(a for a in ledger['allocations'] if a['id'] == candidate['id'])
    if item.get('validation_error'):
        raise ValueError(item['validation_error'])


@require_http_methods(["GET"])
def fhsa_summary(request):
    user_id = request.user.id
    summary = get_fhsa_summary(user_id)
    summary['supports_historical_recording'] = True
    return JsonResponse(summary)


@require_http_methods(["GET", "POST"])
@serialize_fhsa_mutation
def fhsa_accounts(request):
    user_id = request.user.id
    if request.method == "GET":
        accounts = list(
            FhsaAccount.objects.filter(user_id=user_id)
            .order_by("-created_at")
            .values("id", "account_name")
        )
        return JsonResponse(accounts, safe=False)

    setup_error = _require_opening_balance_configured(user_id)
    if setup_error is not None:
        return setup_error

    data = _read_json(request)
    account_name = (data.get("account_name") or "").strip()
    if not account_name:
        return JsonResponse({"error": "account_name required"}, status=400)

    try:
        account = FhsaAccount.objects.create(user_id=user_id, account_name=account_name, opening_balance=0)
        return JsonResponse({"id": account.id}, status=201)
    except Exception as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@require_http_methods(["GET", "PUT"])
@serialize_fhsa_mutation
def fhsa_opening_balance(request):
    user_id = request.user.id
    if request.method == "GET":
        balance = get_user_fhsa_opening_balance(user_id)
        base_year = get_user_fhsa_opening_balance_base_year(user_id)
        configured = is_user_fhsa_opening_balance_configured(user_id)
        return JsonResponse({"opening_balance": balance, "base_year": base_year, "configured": configured,
                             "history_complete_attested": is_fhsa_history_attested(user_id)})

    data = _read_json(request)
    if 'history_complete' in data and type(data['history_complete']) is not bool:
        return JsonResponse({'error': 'history_complete must be a boolean'}, status=400)
    if data.get('history_complete') is True and (data.get('opening_balance') is None or data.get('opening_balance') == '' or isinstance(data.get('opening_balance'), bool)):
        return JsonResponse({'error': 'history_complete requires an explicit numeric opening_balance'}, status=400)
    try:
        opening_balance = float(data.get("opening_balance") or 0)
    except (TypeError, ValueError):
        return JsonResponse({"error": "opening_balance must be a number"}, status=400)

    if not math.isfinite(opening_balance):
        return JsonResponse({"error": "opening_balance must be finite"}, status=400)
    if opening_balance < 0:
        return JsonResponse({"error": "opening_balance must be >= 0"}, status=400)

    if opening_balance > FHSA_TRACKED_OPENING_ROOM_CAP:
        return JsonResponse({"error": f"opening_balance must be <= {int(FHSA_TRACKED_OPENING_ROOM_CAP)}"}, status=400)

    raw_year = data.get('base_year')
    if raw_year is not None:
        try:
            base_year = int(str(raw_year))
        except (TypeError, ValueError):
            return JsonResponse({'error': 'base_year must be an integer'}, status=400)
        if base_year < FHSA_FIRST_YEAR or base_year > financial_today().year:
            return JsonResponse({'error': 'base_year outside valid range'}, status=400)
    if data.get('history_complete') is True and (opening_balance != 0 or
            (raw_year is None and get_user_fhsa_opening_balance_base_year(user_id) is None)):
        return JsonResponse({'error': 'Complete history requires a zero opening balance and first opening year'}, status=400)
    with transaction.atomic():
        if raw_year is not None:
            set_user_fhsa_opening_balance_base_year(user_id, base_year)
        set_user_fhsa_opening_balance(user_id, opening_balance)
        if 'history_complete' in data:
            set_fhsa_history_attested(user_id, data['history_complete'])
    return JsonResponse({"success": True})


@require_http_methods(["PUT"])
@serialize_fhsa_mutation
def fhsa_opening_balance_base_year(request):
    user_id = request.user.id
    data = _read_json(request)

    raw_year = data.get("base_year")
    try:
        base_year = int(str(raw_year))
    except (TypeError, ValueError):
        return JsonResponse({"error": "base_year must be an integer"}, status=400)

    current_year = financial_today().year
    if base_year < FHSA_FIRST_YEAR or base_year > current_year:
        return JsonResponse({"error": f"base_year must be between {FHSA_FIRST_YEAR} and {current_year}"}, status=400)

    set_user_fhsa_opening_balance_base_year(user_id, base_year)
    return JsonResponse({"success": True})


@require_http_methods(["GET"])
def fhsa_transactions(request):
    user_id = request.user.id
    rows = list(
        FhsaContribution.objects.filter(user_id=user_id)
        .select_related("fhsa_account")
        .order_by("-contribution_date", "-id")
        .values(
            "id",
            "contribution_date",
            "contribution_type",
            "amount",
            "is_qualifying_withdrawal",
            "withdrawal_classification",
            "contribution_source",
            "designated_type",
            "transfer_id",
            "memo",
            "created_at",
            "fhsa_account_id",
            "user_id",
            "fhsa_account__user_id",
            account_name=F("fhsa_account__account_name"),
        )
    )
    base_year = get_user_fhsa_opening_balance_base_year(user_id)
    by_id = {}
    uncertain = True
    if base_year is not None:
        final_year = max([base_year] + [row['contribution_date'].year for row in rows])
        ledger = calculate_fhsa_ledger(rows, base_year, final_year)
        by_id = {item['id']: item for item in ledger['allocations']}
        uncertain = (not is_user_fhsa_opening_balance_configured(user_id) or
                     bool(get_user_fhsa_opening_balance(user_id)) or ledger['uncertain'] or
                     any(row['contribution_date'] > financial_today() for row in rows))
    for row in rows:
        allocation = by_id.get(row['id'])
        kind = allocation['classification'] if allocation else None
        if row['contribution_type'] == 'Withdrawal':
            row['withdrawal_classification'] = row['withdrawal_classification'] or ('qualifying' if row['is_qualifying_withdrawal'] else None)
        components = []
        if allocation and kind in ('contribution', 'rrsp_transfer', 'unknown_source'):
            components = [label for label, key in (('regular', 'regular'), ('re_participation', 're_participation'), ('excess', 'excess')) if allocation[key] > 0]
        # The excess formula can offset a deposit with a same-year earlier taxable withdrawal;
        # that offset has no defensible regular/re-participation/excess allocation.
        complete = allocation and abs(sum(allocation[k] for k in ('regular', 're_participation', 'excess')) - allocation['amount']) < 0.005
        allocation_known = bool(allocation and not uncertain and (kind not in ('contribution', 'rrsp_transfer', 'unknown_source') or complete))
        contribution_classification = (components[0] if len(components) == 1 else 'mixed') if allocation_known and components and complete else None
        generated = allocation['re_participation_room_generated'] if allocation_known else None
        row.update(contribution_year=row['contribution_date'].year, contribution_classification=contribution_classification,
                   regular_amount=allocation['regular'] if allocation_known else None,
                   re_participation_amount=allocation['re_participation'] if allocation_known else None,
                   excess_amount=allocation['excess'] if allocation_known else None,
                   excess_correction_amount=allocation['excess_correction'] if allocation_known else None,
                   taxable_amount=(None if uncertain and row['contribution_type'] == 'Withdrawal' else float(row['amount']) if row['withdrawal_classification'] == 'taxable' else None if row['contribution_type'] == 'Withdrawal' and not row['withdrawal_classification'] else 0),
                   allocation_uncertain=not allocation_known,
                   re_participation_room_generated=generated,
                   re_participation_available_year=row['contribution_date'].year + 1 if generated else None)
    return JsonResponse(rows, safe=False)


@require_http_methods(["PUT", "DELETE"])
@serialize_fhsa_mutation
def fhsa_transaction_item(request, transaction_id):
    user_id = request.user.id
    if request.method == "DELETE":
        with transaction.atomic():
            row = FhsaContribution.objects.select_for_update().filter(id=transaction_id, user_id=user_id).first()
            if row is None:
                return JsonResponse({"error": "Transaction not found"}, status=404)
            if row.transfer_id:
                pair = list(FhsaContribution.objects.select_for_update().filter(transfer_id=row.transfer_id).select_related('fhsa_account'))
                if not valid_fhsa_transfer_pair(pair, user_id):
                    return JsonResponse({'error': 'Invalid or incomplete FHSA transfer; reconcile before deletion'}, status=400)
                FhsaContribution.objects.filter(id__in=[p.id for p in pair]).delete()
                return JsonResponse({'deleted': 2})
            if (row.memo or '').startswith('[Transfer '):
                return JsonResponse({'error': 'Legacy transfer identity is unknown; reconcile before deletion'}, status=400)
            try:
                validate_ledger_mutation(user_id, remove_id=transaction_id)
            except ValueError as exc:
                return JsonResponse({'error': str(exc)}, status=400)
            row.delete()
            return JsonResponse({'deleted': 1})

    data = _read_json(request)
    tx_row = FhsaContribution.objects.filter(id=transaction_id, user_id=user_id).first()
    if not tx_row:
        return JsonResponse({"error": "Transaction not found"}, status=404)
    if tx_row.transfer_id or (tx_row.memo or '').startswith('[Transfer '):
        return JsonResponse({'error': 'Transfer legs cannot be edited individually'}, status=400)
    # Older clients omit fields introduced later; preserve them unless the type changes.
    if data.get('contribution_type') == tx_row.contribution_type:
        if 'withdrawal_classification' not in data and not _parse_bool(data.get('is_qualifying_withdrawal', False)):
            data['withdrawal_classification'] = tx_row.withdrawal_classification
            data['is_qualifying_withdrawal'] = tx_row.is_qualifying_withdrawal
        if 'contribution_source' not in data:
            data['contribution_source'] = tx_row.contribution_source
        if 'designated_type' not in data and data.get('withdrawal_classification') == 'designated':
            data['designated_type'] = tx_row.designated_type
    if any(key in data for key in ('contribution_classification', 'regular_amount', 're_participation_amount', 'excess_amount')):
        return JsonResponse({'error': 'Contribution allocation is derived and cannot be supplied'}, status=400)
    fhsa_account_id = data.get("fhsa_account_id")
    contribution_date = (data.get("contribution_date") or "").strip()
    contribution_type = (data.get("contribution_type") or "").strip()
    is_qualifying_withdrawal = _parse_bool(data.get("is_qualifying_withdrawal", False))
    withdrawal_classification = (data.get("withdrawal_classification") or ("qualifying" if is_qualifying_withdrawal else "")).strip()
    contribution_source = (data.get("contribution_source") or "").strip()
    designated_type = (data.get("designated_type") or "").strip()
    if withdrawal_classification not in ('', 'qualifying', 'taxable', 'designated'):
        return JsonResponse({'error': 'Invalid withdrawal_classification'}, status=400)
    if withdrawal_classification and contribution_type != 'Withdrawal':
        return JsonResponse({'error': 'withdrawal_classification requires a Withdrawal'}, status=400)
    if contribution_source not in ('', 'contribution', 'rrsp') or (contribution_source and contribution_type != 'Deposit'):
        return JsonResponse({'error': 'Invalid contribution_source'}, status=400)
    if designated_type not in ('', 'withdrawal', 'transfer') or (designated_type and withdrawal_classification != 'designated'):
        return JsonResponse({'error': 'Invalid designated_type'}, status=400)
    if withdrawal_classification == 'designated' and not designated_type:
        return JsonResponse({'error': 'designated_type required'}, status=400)
    if is_qualifying_withdrawal and withdrawal_classification != 'qualifying':
        return JsonResponse({'error': 'Conflicting withdrawal classification'}, status=400)
    is_qualifying_withdrawal = withdrawal_classification == 'qualifying'
    memo = (data.get("memo") or "").strip()
    if memo.startswith('[Transfer ') and memo != tx_row.memo:
        return JsonResponse({'error': 'Transfer memo prefix is reserved'}, status=400)

    try:
        amount = float(data.get("amount") or 0)
    except (TypeError, ValueError):
        return JsonResponse({"error": "amount must be a number"}, status=400)

    try:
        normalized_account_id = int(str(fhsa_account_id))
    except (TypeError, ValueError):
        return JsonResponse({"error": "fhsa_account_id must be an integer"}, status=400)

    if not contribution_date:
        return JsonResponse({"error": "contribution_date required"}, status=400)
    if contribution_type not in ("Deposit", "Withdrawal"):
        return JsonResponse({"error": "contribution_type must be 'Deposit' or 'Withdrawal'"}, status=400)
    if contribution_type != "Withdrawal" and is_qualifying_withdrawal:
        return JsonResponse({"error": "is_qualifying_withdrawal can only be true for Withdrawal"}, status=400)
    if not math.isfinite(amount) or amount <= 0:
        return JsonResponse({"error": "amount must be finite and > 0"}, status=400)

    try:
        normalized_contribution_date = _parse_iso_date(contribution_date, field_name="contribution_date")
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    tx_row = FhsaContribution.objects.filter(id=transaction_id, user_id=user_id).first()
    if not tx_row:
        return JsonResponse({"error": "Transaction not found"}, status=404)

    account = FhsaAccount.objects.filter(id=normalized_account_id, user_id=user_id).first()
    if not account:
        return JsonResponse({"error": "Account not found"}, status=404)

    # A source-only correction records a fact without changing the transaction.
    try:
        unchanged_amount = Decimal(str(data.get('amount'))) == tx_row.amount
    except (InvalidOperation, TypeError, ValueError):
        unchanged_amount = False
    if (normalized_account_id == tx_row.fhsa_account_id
            and normalized_contribution_date == tx_row.contribution_date
            and unchanged_amount and contribution_type == tx_row.contribution_type
            and memo == (tx_row.memo or '')
            and contribution_source == (tx_row.contribution_source or '')
            and withdrawal_classification == (tx_row.withdrawal_classification or '')
            and designated_type == (tx_row.designated_type or '')
            and is_qualifying_withdrawal == tx_row.is_qualifying_withdrawal):
        return JsonResponse({'updated': 0, 'unchanged': True})
    source_correction = (
        contribution_type == tx_row.contribution_type == 'Deposit'
        and contribution_source in ('contribution', 'rrsp')
        and contribution_source != tx_row.contribution_source
        and normalized_account_id == tx_row.fhsa_account_id
        and normalized_contribution_date == tx_row.contribution_date
        and unchanged_amount
        and memo == (tx_row.memo or '')
        and withdrawal_classification == (tx_row.withdrawal_classification or '')
        and designated_type == (tx_row.designated_type or '')
        and is_qualifying_withdrawal == tx_row.is_qualifying_withdrawal
    )
    withdrawal_correction = (
        contribution_type == tx_row.contribution_type == 'Withdrawal'
        and (withdrawal_classification, designated_type, is_qualifying_withdrawal) !=
            (tx_row.withdrawal_classification or '', tx_row.designated_type or '', tx_row.is_qualifying_withdrawal)
        and normalized_account_id == tx_row.fhsa_account_id
        and normalized_contribution_date == tx_row.contribution_date
        and unchanged_amount and memo == (tx_row.memo or '')
        and contribution_source == (tx_row.contribution_source or '')
    )
    classification_correction = source_correction or withdrawal_correction
    room_warning = None
    if contribution_type == "Deposit" and not source_correction:
        can_contribute, lock_info = can_accept_new_fhsa_contributions(user_id, as_of_date=normalized_contribution_date)
        if not can_contribute:
            return JsonResponse({"error": str(lock_info.get("message") or "FHSA contributions are currently locked")}, status=400)

        try:
            room_check = validate_fhsa_deposit_room_for_date(
                user_id, amount, normalized_contribution_date, exclude_transaction_id=transaction_id,
            )
        except ValueError as exc:
            return JsonResponse({'error': str(exc)}, status=400)
        room_warning = None
        if not bool(room_check.get("valid")):
            projected_excess = float(room_check.get("projected_excess_amount") or 0)
            return JsonResponse({'error': f'This change exceeds FHSA room by ${projected_excess:,.2f}.'}, status=400)

    if withdrawal_classification == 'designated' and not withdrawal_correction:
        try:
            _validate_designation(user_id, contribution_date, amount, designated_type, exclude_id=transaction_id)
        except ValueError as exc:
            return JsonResponse({'error': str(exc)}, status=400)

    if not classification_correction:
        try:
            validate_ledger_mutation(user_id, remove_id=transaction_id, candidate={
                'id': transaction_id, 'contribution_date': normalized_contribution_date,
                'contribution_type': contribution_type, 'amount': amount, 'memo': memo,
                'is_qualifying_withdrawal': is_qualifying_withdrawal,
                'withdrawal_classification': withdrawal_classification,
                'contribution_source': contribution_source, 'designated_type': designated_type,
            })
        except ValueError as exc:
            return JsonResponse({'error': str(exc)}, status=400)

    tx_row.fhsa_account_id = normalized_account_id
    tx_row.contribution_date = contribution_date
    tx_row.amount = tx_row.amount if classification_correction else amount
    tx_row.contribution_type = contribution_type
    tx_row.is_qualifying_withdrawal = bool(is_qualifying_withdrawal)
    tx_row.withdrawal_classification = withdrawal_classification
    tx_row.contribution_source = contribution_source
    tx_row.designated_type = designated_type
    tx_row.memo = memo
    with transaction.atomic():
        tx_row.save(
            update_fields=[
                "fhsa_account",
                "contribution_date",
                "amount",
                "contribution_type",
                "is_qualifying_withdrawal",
                "withdrawal_classification",
                "contribution_source",
                "designated_type",
                "memo",
            ]
        )
        if classification_correction:
            set_fhsa_history_attested(user_id, False)

    response_payload = {"updated": 1}
    if contribution_type == "Deposit" and room_warning:
        response_payload["warning"] = room_warning
    return JsonResponse(response_payload)


@require_http_methods(["POST"])
@serialize_fhsa_mutation
def fhsa_contributions(request):
    user_id = request.user.id
    data = _read_json(request)

    setup_error = _require_opening_balance_configured(user_id)
    if setup_error is not None:
        return setup_error

    if any(key in data for key in ('contribution_classification', 'regular_amount', 're_participation_amount', 'excess_amount')):
        return JsonResponse({'error': 'Contribution allocation is derived and cannot be supplied'}, status=400)
    fhsa_account_id = data.get("fhsa_account_id")
    contribution_type = (data.get("contribution_type") or "Deposit").strip()
    is_qualifying_withdrawal = _parse_bool(data.get("is_qualifying_withdrawal", False))
    withdrawal_classification = (data.get("withdrawal_classification") or ("qualifying" if is_qualifying_withdrawal else "")).strip()
    contribution_source = (data.get("contribution_source") or ("contribution" if contribution_type == 'Deposit' else '')).strip()
    designated_type = (data.get("designated_type") or "").strip()
    if withdrawal_classification not in ('', 'qualifying', 'taxable', 'designated'):
        return JsonResponse({'error': 'Invalid withdrawal_classification'}, status=400)
    if withdrawal_classification and contribution_type != 'Withdrawal':
        return JsonResponse({'error': 'withdrawal_classification requires a Withdrawal'}, status=400)
    if contribution_source not in ('', 'contribution', 'rrsp') or (contribution_source and contribution_type != 'Deposit'):
        return JsonResponse({'error': 'Invalid contribution_source'}, status=400)
    if designated_type not in ('', 'withdrawal', 'transfer') or (designated_type and withdrawal_classification != 'designated'):
        return JsonResponse({'error': 'Invalid designated_type'}, status=400)
    if withdrawal_classification == 'designated' and not designated_type:
        return JsonResponse({'error': 'designated_type required'}, status=400)
    if is_qualifying_withdrawal and withdrawal_classification != 'qualifying':
        return JsonResponse({'error': 'Conflicting withdrawal classification'}, status=400)
    is_qualifying_withdrawal = withdrawal_classification == 'qualifying'
    memo = (data.get("memo") or "").strip()
    if memo.startswith('[Transfer '):
        return JsonResponse({'error': 'Transfer memo prefix is reserved'}, status=400)
    contribution_date = (data.get("contribution_date") or "").strip()

    try:
        amount = float(data.get("amount") or 0)
    except (TypeError, ValueError):
        return JsonResponse({"error": "amount must be a number"}, status=400)

    if not all([fhsa_account_id, math.isfinite(amount), amount > 0, contribution_date]):
        return JsonResponse({"error": "Missing required fields"}, status=400)
    if contribution_type not in ("Deposit", "Withdrawal"):
        return JsonResponse({"error": "contribution_type must be 'Deposit' or 'Withdrawal'"}, status=400)
    if contribution_type != "Withdrawal" and is_qualifying_withdrawal:
        return JsonResponse({"error": "is_qualifying_withdrawal can only be true for Withdrawal"}, status=400)

    try:
        normalized_contribution_date = _parse_iso_date(contribution_date, field_name="contribution_date")
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    historical = data.get('record_historical', False)
    if type(historical) is not bool:
        return JsonResponse({'error': 'record_historical must be a boolean'}, status=400)
    if historical and normalized_contribution_date >= financial_today():
        return JsonResponse({'error': 'Historical recording requires a date before today'}, status=400)
    if contribution_type == "Deposit" and not historical:
        can_contribute, lock_info = can_accept_new_fhsa_contributions(user_id, as_of_date=normalized_contribution_date)
        if not can_contribute:
            return JsonResponse({"error": str(lock_info.get("message") or "FHSA contributions are currently locked")}, status=400)

    acc = FhsaAccount.objects.filter(id=fhsa_account_id, user_id=user_id).first()
    if not acc:
        return JsonResponse({"error": "Account not found"}, status=404)

    if data.get("allow_duplicate") is not True and contribution_exists(
        FhsaContribution, user_id, "fhsa_account_id", fhsa_account_id, normalized_contribution_date, contribution_type, amount,
    ):
        return duplicate_transaction_response()


    if contribution_type == "Deposit" and not historical:
        room_warning = None
        try:
            room_check = validate_fhsa_deposit_room_for_date(user_id, amount, normalized_contribution_date)
        except ValueError as exc:
            if not (_parse_bool(data.get('record_unverified')) and get_user_fhsa_opening_balance(user_id)
                    and normalized_contribution_date < financial_today()):
                return JsonResponse({'error': str(exc)}, status=400)
            room_check = None
            room_warning = 'Recorded as unverified: FHSA room and excess cannot be validated; reconcile with CRA.'
        if room_check is not None and not bool(room_check.get("valid")):
            projected_excess = float(room_check.get("projected_excess_amount") or 0)
            return JsonResponse({'error': f'This transaction exceeds FHSA room by ${projected_excess:,.2f}.'}, status=400)

    if withdrawal_classification == 'designated' and not historical:
        try:
            _validate_designation(user_id, contribution_date, amount, designated_type)
        except ValueError as exc:
            return JsonResponse({'error': str(exc)}, status=400)

    try:
        if not historical:
            next_id = max(FhsaContribution.objects.filter(user_id=user_id).values_list('id', flat=True), default=0) + 1
            validate_ledger_mutation(user_id, candidate={
                'id': next_id, 'contribution_date': normalized_contribution_date,
                'contribution_type': contribution_type, 'amount': amount, 'memo': memo,
                'is_qualifying_withdrawal': is_qualifying_withdrawal,
                'withdrawal_classification': withdrawal_classification,
                'contribution_source': contribution_source, 'designated_type': designated_type,
            })
    except ValueError as exc:
        return JsonResponse({'error': str(exc)}, status=400)

    try:
        with transaction.atomic():
            FhsaContribution.objects.create(
                user_id=user_id,
                fhsa_account_id=fhsa_account_id,
                contribution_date=contribution_date,
                amount=amount,
                contribution_type=contribution_type,
                is_qualifying_withdrawal=(contribution_type == "Withdrawal" and bool(is_qualifying_withdrawal)),
                withdrawal_classification=withdrawal_classification,
                contribution_source=contribution_source,
                designated_type=designated_type,
                memo=memo,
            )
            if historical:
                set_fhsa_history_attested(user_id, False)
        response_payload = {"success": True}
        if historical:
            response_payload['warning'] = 'Recorded as unverified history, not as approval to contribute. Reconcile all FHSA records with CRA.'
        elif contribution_type == "Deposit" and room_warning:
            response_payload["warning"] = room_warning
        return JsonResponse(response_payload, status=201)
    except Exception as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@require_http_methods(["POST"])
@serialize_fhsa_mutation
def fhsa_transfers(request):
    user_id = request.user.id
    data = _read_json(request)

    setup_error = _require_opening_balance_configured(user_id)
    if setup_error is not None:
        return setup_error

    try:
        amount = Decimal(str(data.get("amount") or 0))
    except (TypeError, ValueError, InvalidOperation):
        return JsonResponse({"error": "amount must be a number"}, status=400)

    try:
        from_fhsa_account_id = int(str(data.get("from_fhsa_account_id")))
        to_fhsa_account_id = int(str(data.get("to_fhsa_account_id")))
    except (TypeError, ValueError):
        return JsonResponse({"error": "from_fhsa_account_id and to_fhsa_account_id must be integers"}, status=400)

    if data.get("allow_duplicate") is not True and transfer_exists(
        FhsaContribution, user_id, "fhsa_account_id", from_fhsa_account_id, to_fhsa_account_id, data,
    ):
        return duplicate_transaction_response()

    try:
        create_fhsa_transfer(
            user_id=user_id,
            from_fhsa_account_id=from_fhsa_account_id,
            to_fhsa_account_id=to_fhsa_account_id,
            transfer_date=(data.get("transfer_date") or "").strip(),
            amount=amount,
            memo=(data.get("memo") or "").strip(),
        )
        return JsonResponse({"success": True, "warning": "FHSA room is uncertain until history is reconciled."}, status=201)
    except (TypeError, ValueError) as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@require_http_methods(["DELETE"])
@serialize_fhsa_mutation
def fhsa_account_item(request, account_id):
    user_id = request.user.id
    acc = FhsaAccount.objects.filter(id=account_id, user_id=user_id).first()
    if not acc:
        return JsonResponse({"error": "Account not found"}, status=404)

    if FhsaContribution.objects.filter(user_id=user_id, fhsa_account=acc).exists():
        return JsonResponse({'error': 'Cannot delete an account containing FHSA transactions; reconcile or move them first.'}, status=400)
    acc.delete()
    return JsonResponse({"success": True})


@require_http_methods(["POST"])
@serialize_fhsa_mutation
def fhsa_reset(request):
    user_id = request.user.id
    reset_user_fhsa_data(user_id)
    return JsonResponse({"success": True})


@require_http_methods(["POST"])
def fhsa_import_csv(request):
    user_id = request.user.id
    preview_only = is_import_preview(request)

    overwrite_mode = str(request.POST.get("overwrite_mode") or "").strip().lower()
    overwrite_confirm = str(request.POST.get("overwrite_confirm") or "").strip().upper()

    files = request.FILES.getlist("file")
    if not files:
        return JsonResponse({"error": "Missing file upload field: file"}, status=400)
    if len(files) != 1:
        return JsonResponse({"error": "Choose one CSV at a time."}, status=400)

    uploaded_file = files[0]
    if not uploaded_file.name:
        return JsonResponse({"error": "No selected file"}, status=400)

    try:
        file_text = uploaded_file.read().decode("utf-8-sig")
    except Exception:
        return JsonResponse({"error": "Failed to read uploaded CSV file"}, status=400)

    wealthsimple = wealthsimple_registered_response(request, file_text, account_type="fhsa")
    if wealthsimple is not None:
        return wealthsimple

    if not preview_only and (overwrite_mode != "replace_all" or overwrite_confirm != "REPLACE"):
        return JsonResponse(
            {
                "error": (
                    "FHSA import requires explicit overwrite confirmation. "
                    "Set overwrite_mode=replace_all and overwrite_confirm=REPLACE."
                )
            },
            status=400,
        )

    try:
        parsed_import = parse_fhsa_import_csv_text(file_text)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    parsed_rows = parsed_import.get("transactions") or []
    setup_opening_balance = parsed_import.get("opening_balance")
    setup_base_year = parsed_import.get("opening_balance_base_year")

    try:
        if any(r.get('withdrawal_classification') == 'designated' for r in parsed_rows) and (setup_opening_balance != 0 or setup_base_year is None):
            raise ValueError('Imported designations require an explicit zero opening balance and first open year.')
        validate_fhsa_import_rows(parsed_rows, opening_base_year=setup_base_year)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    if not parsed_rows and setup_opening_balance is None:
        return JsonResponse({"error": "No FHSA rows found in uploaded CSV"}, status=400)

    if preview_only:
        return registered_import_preview(parsed_import, parsed_rows, account_type="fhsa")

    with transaction.atomic():
        lock_user_writes(user_id)
        reset_user_fhsa_data(user_id)

        setup_opening_balance_applied = False
        setup_base_year_applied = False

        if setup_opening_balance is not None:
            set_user_fhsa_opening_balance(user_id, float(setup_opening_balance))
            setup_opening_balance_applied = True

        if setup_base_year is not None:
            set_user_fhsa_opening_balance_base_year(user_id, int(setup_base_year))
            setup_base_year_applied = True

        summary = {
            "parsed": 0,
            "inserted": 0,
            "skipped": 0,
            "transfers": 0,
            "inferred_base_year": None,
        }
        if parsed_rows:
            try:
                summary = import_fhsa_transactions_rows(user_id, parsed_rows)
            except ValueError as exc:
                transaction.set_rollback(True)
                return JsonResponse({"error": str(exc)}, status=400)

        # Earliest imported activity is not proof of the first account opening year.

    summary["setup_opening_balance_applied"] = setup_opening_balance_applied
    summary["setup_base_year_applied"] = setup_base_year_applied
    summary["setup_rows_parsed"] = (1 if setup_opening_balance is not None else 0)
    return JsonResponse(summary)
