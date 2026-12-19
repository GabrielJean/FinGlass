import hashlib
import json
import math
import uuid
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.db import transaction

from core.models import AppSetting, FhsaAccount, FhsaContribution
from core.services.room_status import compute_room_status

FHSA_ANNUAL_LIMIT = 8000.0
FHSA_LIFETIME_LIMIT = 40000.0
FHSA_CARRY_FORWARD_CAP = 8000.0
FHSA_MAX_YEARLY_ROOM = FHSA_ANNUAL_LIMIT + FHSA_CARRY_FORWARD_CAP
FHSA_FIRST_YEAR = 2023
FHSA_TRACKED_OPENING_ROOM_CAP = FHSA_LIFETIME_LIMIT
FHSA_MAX_OPEN_YEARS = 15
ROOM_EPSILON = 0.005
FHSA_HISTORY_ATTESTATION_KEY = 'fhsa_history_complete_snapshot'


def _fhsa_history_snapshot(user_id):
    """Bind the user's completeness statement to the exact setup and ledger."""
    settings = list(AppSetting.objects.filter(user_id=user_id, key__in=[
        'fhsa_opening_balance', 'fhsa_opening_balance_base_year',
    ]).order_by('key').values_list('key', 'value'))
    accounts = list(FhsaAccount.objects.filter(user_id=user_id).order_by('id').values_list('id', flat=True))
    rows = list(FhsaContribution.objects.filter(user_id=user_id).order_by('id').values_list(
        'id', 'fhsa_account_id', 'contribution_date', 'contribution_type', 'amount',
        'is_qualifying_withdrawal', 'memo', 'withdrawal_classification',
        'contribution_source', 'designated_type', 'transfer_id'))
    payload = json.dumps([settings, accounts, rows], default=str, separators=(',', ':'))
    return hashlib.sha256(payload.encode('utf-8')).hexdigest()


def is_fhsa_history_attested(user_id):
    value = AppSetting.objects.filter(user_id=user_id, key=FHSA_HISTORY_ATTESTATION_KEY).values_list('value', flat=True).first()
    return bool(value and value == _fhsa_history_snapshot(user_id))


def set_fhsa_history_attested(user_id, complete):
    if complete:
        AppSetting.objects.update_or_create(user_id=user_id, key=FHSA_HISTORY_ATTESTATION_KEY,
                                            defaults={'value': _fhsa_history_snapshot(user_id)})
    else:
        AppSetting.objects.filter(user_id=user_id, key=FHSA_HISTORY_ATTESTATION_KEY).delete()


def calculate_fhsa_ledger(rows, base_year, current_year):
    """Reconstruct participation room from complete, chronological history."""
    from decimal import Decimal, InvalidOperation
    zero = Decimal('0')
    annual = Decimal('8000')
    lifetime = Decimal('40000')
    rows = sorted(rows, key=lambda r: (str(r['contribution_date']), r.get('id') or 0))
    groups = {}
    for row in rows:
        if row.get('transfer_id'):
            groups.setdefault(str(row['transfer_id']), []).append(row)
    valid_ids = set()
    for pair in groups.values():
        if (len(pair) == 2 and pair[0].get('user_id') is not None
                and all(r.get('user_id') == pair[0]['user_id'] == r.get('fhsa_account__user_id') for r in pair)
                and {r['contribution_type'] for r in pair} == {'Deposit', 'Withdrawal'}
                and pair[0].get('fhsa_account_id') != pair[1].get('fhsa_account_id')
                and pair[0]['contribution_date'] == pair[1]['contribution_date']
                and pair[0]['amount'] == pair[1]['amount'] and pair[0]['amount'] > 0
                and all(not (r.get('is_qualifying_withdrawal') or r.get('withdrawal_classification') or
                             r.get('contribution_source') or r.get('designated_type')) for r in pair)):
            valid_ids.update(r['id'] for r in pair)
    years = {}
    allocations = []
    carry = previous_excess = unused_rep = total_participation = total_designated = total_tax_correction = rep_used_total = zero
    sources = {'contribution': zero, 'rrsp_transfer': zero}
    designated_sources = {'designated_withdrawal': zero, 'designated_transfer': zero}
    uncertain = any(_parse_year(row['contribution_date']) < int(base_year) or
                    (row.get('transfer_id') and row.get('id') not in valid_ids) for row in rows)
    # IDs reflect insertion, not the time a transaction occurred. With only
    # date precision, any day containing a withdrawal and another transaction
    # can change excess correction or its attribution under a different order.
    by_day = {}
    for row in rows:
        if row.get('id') in valid_ids:
            continue
        by_day.setdefault(str(row['contribution_date']), []).append(row)
    uncertain |= any(len(day_rows) > 1 and any(r['contribution_type'] == 'Withdrawal' for r in day_rows)
                     for day_rows in by_day.values())
    qualifying_dates = [str(r['contribution_date']) for r in rows
                        if r['contribution_type'] == 'Withdrawal'
                        and not _is_transfer_memo(r.get('memo'))
                        and (r.get('is_qualifying_withdrawal') or r.get('withdrawal_classification') == 'qualifying')]
    if qualifying_dates:
        first_qualifying = min(qualifying_dates)
        uncertain |= any(r['contribution_type'] == 'Deposit' and not _is_transfer_memo(r.get('memo'))
                         and str(r['contribution_date']) >= first_qualifying for r in rows)
    for year in range(int(base_year), int(current_year) + 1):
        lifetime_remaining = max(zero, lifetime - total_participation + total_designated + total_tax_correction + rep_used_total + previous_excess)
        regular_gross = min(annual + carry, lifetime_remaining)
        regular = max(zero, min(annual + carry - previous_excess, lifetime_remaining))
        room = regular + unused_rep
        start_rep = unused_rep
        deposits = designated = taxable = taxable_correction = new_rep = zero
        regular_used = rep_used = zero
        for row in rows:
            if _parse_year(row['contribution_date']) != year:
                continue
            try:
                amount = Decimal(str(row['amount']))
                valid_amount = amount.is_finite() and amount > zero
            except (InvalidOperation, TypeError, ValueError):
                valid_amount = False
            if not valid_amount or row['contribution_type'] not in ('Deposit', 'Withdrawal'):
                uncertain = True
                continue
            withdrawal_classification = row.get('withdrawal_classification') or ''
            source = row.get('contribution_source') or ''
            designated_type = row.get('designated_type') or ''
            if (withdrawal_classification not in ('', 'qualifying', 'taxable', 'designated')
                    or source not in ('', 'contribution', 'rrsp')
                    or designated_type not in ('', 'withdrawal', 'transfer')
                    or (row['contribution_type'] != 'Withdrawal' and (withdrawal_classification or row.get('is_qualifying_withdrawal') or designated_type))
                    or (row['contribution_type'] != 'Deposit' and source)
                    or (row.get('is_qualifying_withdrawal') and withdrawal_classification not in ('', 'qualifying'))
                    or (withdrawal_classification == 'designated' and not designated_type)
                    or (designated_type and withdrawal_classification != 'designated')):
                uncertain = True
            if row.get('id') in valid_ids:
                kind = 'internal_transfer'
            elif row.get('transfer_id') or _is_transfer_memo(row.get('memo')):
                kind = 'internal_transfer'
                uncertain = True  # Historical memo markers are not proof of a transfer.
            elif row.get('classification'):
                kind = row['classification']
            elif row['contribution_type'] == 'Deposit':
                source = row.get('contribution_source')
                kind = 'rrsp_transfer' if source == 'rrsp' else 'contribution' if source == 'contribution' else 'unknown_source'
                if kind == 'unknown_source':
                    uncertain = True
            elif row.get('is_qualifying_withdrawal') or row.get('withdrawal_classification') == 'qualifying':
                kind = 'qualifying'
            elif row.get('withdrawal_classification') == 'designated':
                kind = {'transfer': 'designated_transfer', 'withdrawal': 'designated_withdrawal'}.get(row.get('designated_type'), 'legacy_unknown')
            else:
                kind = row.get('withdrawal_classification') or 'legacy_unknown'
            item = {'id': row.get('id'), 'date': str(row['contribution_date']), 'year': year, 'classification': kind, 'amount': float(amount), 'regular': 0.0, 're_participation': 0.0, 'excess': 0.0, 'excess_correction': 0.0, 're_participation_room_generated': 0.0}
            if kind in (*sources, 'unknown_source'):
                if kind in sources:
                    sources[kind] += amount
                excess_before = max(zero, previous_excess + deposits - designated - taxable - start_rep - regular_gross)
                deposits += amount
                excess_after = max(zero, previous_excess + deposits - designated - taxable - start_rep - regular_gross)
                r = min(amount, max(zero, regular - regular_used))
                p = min(amount-r, max(zero, start_rep-rep_used))
                regular_used += r
                rep_used += p
                item.update(regular=float(r), re_participation=float(p), excess=float(excess_after-excess_before))
                if r + p + (excess_after - excess_before) != amount:
                    uncertain = True
            elif kind in ('taxable', 'designated_withdrawal', 'designated_transfer'):
                excess_before = max(zero, previous_excess + deposits - designated - taxable - start_rep - regular_gross)
                correction = min(amount, excess_before)
                item['excess_correction'] = float(correction)
                if kind == 'taxable':
                    taxable += amount
                    taxable_correction += correction
                    new_rep += amount - correction
                    item['re_participation_room_generated'] = float(amount - correction)
                else:
                    if correction != amount:
                        item['validation_error'] = 'designated amount exceeds excess at transaction date'
                    source = 'contribution' if kind == 'designated_withdrawal' else 'rrsp_transfer'
                    if designated_sources[kind] + amount > sources[source]:
                        item['validation_error'] = 'designated amount exceeds eligible source'
                    if item.get('validation_error'):
                        uncertain = True
                        item['excess_correction'] = 0.0
                    else:
                        designated += amount
                        designated_sources[kind] += amount
            elif kind not in ('qualifying', 'internal_transfer'):
                uncertain = True
            allocations.append(item)
        excess = max(zero, previous_excess + deposits - designated - taxable - start_rep - regular_gross)
        years[year] = {'participation_room': float(room), 'regular_room': float(regular), 're_participation_room': float(start_rep), 'regular_used': float(regular_used), 're_participation_used': float(rep_used), 'participation': float(deposits), 'designated': float(designated), 'taxable_withdrawals': float(taxable), 'taxable_excess_correction': float(taxable_correction), 'excess': float(excess), 'carryforward': float(carry), 'lifetime_remaining': float(lifetime_remaining), 'remaining': float(max(zero, room-deposits+designated+taxable))}
        years[year]['re_participation_remaining'] = float(start_rep - rep_used)
        next_carry = min(annual, max(zero, annual + carry - previous_excess - deposits + designated + taxable_correction))
        total_participation += deposits
        total_designated += designated
        total_tax_correction += taxable_correction
        rep_used_total += rep_used
        years[year]['lifetime_contribution_remaining'] = float(max(zero, lifetime - total_participation + total_designated + total_tax_correction + rep_used_total + excess))
        unused_rep = start_rep - rep_used + new_rep
        previous_excess = excess
        carry = next_carry
    # Same-day deposits are safe when all use the same allocation category;
    # otherwise ID order would arbitrarily assign room/excess to individual rows.
    allocations_by_day = {}
    for item in allocations:
        if item['classification'] in (*sources, 'unknown_source'):
            allocations_by_day.setdefault(item['date'], []).append(item)
    for items in allocations_by_day.values():
        if len(items) > 1:
            categories = {key for item in items for key in ('regular', 're_participation', 'excess') if item[key] > 0}
            if len(categories) > 1:
                uncertain = True
    return {'years': years, 'allocations': allocations, 'uncertain': uncertain}


def validate_ledger_mutation(user_id, *, remove_id=None, candidate=None):
    """Reject new downstream excess or invalid designations without deleting history."""
    base = get_user_fhsa_opening_balance_base_year(user_id)
    rows = list(FhsaContribution.objects.filter(user_id=user_id).values(
        'id', 'contribution_date', 'contribution_type', 'amount', 'is_qualifying_withdrawal',
        'memo', 'withdrawal_classification', 'contribution_source', 'designated_type',
        'transfer_id', 'user_id', 'fhsa_account_id', 'fhsa_account__user_id'))
    changed = [r for r in rows if r['id'] != remove_id]
    if candidate is not None:
        changed.append(candidate)
    def locked_deposits(entries):
        qualifying = [r['contribution_date'] for r in entries if r['contribution_type'] == 'Withdrawal' and
                      (r.get('is_qualifying_withdrawal') or r.get('withdrawal_classification') == 'qualifying') and
                      not _is_transfer_memo(r.get('memo'))]
        if not qualifying:
            return set()
        first = min(qualifying)
        return {r['id'] for r in entries if r['contribution_type'] == 'Deposit' and
                not _is_transfer_memo(r.get('memo')) and r['contribution_date'] >= first}
    if locked_deposits(changed) - locked_deposits(rows):
        raise ValueError('Change would place a contribution after a qualifying withdrawal.')
    if base is None:
        return
    final_year = max([base] + [_parse_year(r['contribution_date']) for r in rows + changed])
    before = calculate_fhsa_ledger(rows, base, final_year)
    after = calculate_fhsa_ledger(changed, base, final_year)
    old = {a['id']: a for a in before['allocations']}
    for item in after['allocations']:
        if item['id'] == remove_id or item['id'] not in old:
            continue
        prev = old[item['id']]
        if (item.get('validation_error') and not prev.get('validation_error')) or item['excess'] > prev['excess'] + ROOM_EPSILON:
            raise ValueError('Change would invalidate a later FHSA transaction; reconcile history first.')
    for year in after['years']:
        if after['years'][year]['excess'] > before['years'][year]['excess'] + ROOM_EPSILON:
            raise ValueError('Change would increase FHSA excess; reconcile history first.')


def is_user_fhsa_opening_balance_configured(user_id):
    row = AppSetting.objects.filter(user_id=user_id, key="fhsa_opening_balance").values('value').first()
    if not row:
        return False
    try:
        balance = float(row['value'])
    except (TypeError, ValueError):
        return False
    return math.isfinite(balance) and 0 <= balance <= FHSA_TRACKED_OPENING_ROOM_CAP


def get_user_fhsa_opening_balance(user_id):
    row = AppSetting.objects.filter(user_id=user_id, key="fhsa_opening_balance").values("value").first()
    if not row:
        return 0.0
    try:
        return max(0.0, min(FHSA_TRACKED_OPENING_ROOM_CAP, float(row["value"])))
    except (TypeError, ValueError):
        return 0.0


def get_user_fhsa_opening_balance_base_year(user_id):
    row = AppSetting.objects.filter(user_id=user_id, key="fhsa_opening_balance_base_year").values("value").first()
    if not row:
        return None
    try:
        year = int(str(row["value"]))
        return year if FHSA_FIRST_YEAR <= year <= datetime.now().year else None
    except (TypeError, ValueError):
        return None


def _set_user_fhsa_opening_balance_base_year(user_id, year):
    AppSetting.objects.update_or_create(
        user_id=user_id,
        key="fhsa_opening_balance_base_year",
        defaults={"value": str(year)},
    )


def set_user_fhsa_opening_balance_base_year(user_id, year):
    normalized_year = max(FHSA_FIRST_YEAR, min(2100, int(year)))
    _set_user_fhsa_opening_balance_base_year(user_id, normalized_year)


def set_user_fhsa_opening_balance(user_id, balance):
    normalized_balance = max(0.0, min(FHSA_TRACKED_OPENING_ROOM_CAP, float(balance)))
    AppSetting.objects.update_or_create(
        user_id=user_id,
        key="fhsa_opening_balance",
        defaults={"value": str(normalized_balance)},
    )

def ensure_fhsa_setup_from_import(user_id, inferred_base_year):
    normalized_base_year = max(FHSA_FIRST_YEAR, min(2100, int(inferred_base_year)))

    if not is_user_fhsa_opening_balance_configured(user_id):
        AppSetting.objects.get_or_create(
            user_id=user_id,
            key="fhsa_opening_balance",
            defaults={"value": "0"},
        )

    current_base_year = get_user_fhsa_opening_balance_base_year(user_id)
    if current_base_year is None or normalized_base_year < int(current_base_year):
        _set_user_fhsa_opening_balance_base_year(user_id, normalized_base_year)


def reset_user_fhsa_data(user_id):
    with transaction.atomic():
        FhsaContribution.objects.filter(user_id=user_id).delete()
        FhsaAccount.objects.filter(user_id=user_id).delete()
        AppSetting.objects.filter(
            user_id=user_id,
            key__in=["fhsa_opening_balance", "fhsa_opening_balance_base_year", FHSA_HISTORY_ATTESTATION_KEY],
        ).delete()


def valid_fhsa_transfer_pair(pair, user_id):
    return (len(pair) == 2 and all(p.user_id == user_id and p.fhsa_account.user_id == user_id for p in pair)
            and {p.contribution_type for p in pair} == {'Deposit', 'Withdrawal'}
            and pair[0].fhsa_account_id != pair[1].fhsa_account_id
            and pair[0].contribution_date == pair[1].contribution_date
            and pair[0].amount == pair[1].amount and pair[0].amount > 0
            and all(not (p.is_qualifying_withdrawal or p.withdrawal_classification or p.contribution_source or p.designated_type) for p in pair))


def create_fhsa_transfer(
    user_id,
    from_fhsa_account_id,
    to_fhsa_account_id,
    transfer_date,
    amount,
    memo,
):
    if from_fhsa_account_id == to_fhsa_account_id:
        raise ValueError("Source and destination accounts must be different")
    try:
        amount = Decimal(str(amount))
        if not amount.is_finite() or amount <= 0 or amount >= Decimal('100000000000000') or amount != amount.quantize(Decimal('0.000001')):
            raise ValueError("amount must be positive and fit six decimal places")
    except (InvalidOperation, TypeError) as exc:
        raise ValueError("Invalid transfer amount") from exc
    transfer_date = _coerce_date(transfer_date)

    from_account = FhsaAccount.objects.filter(id=from_fhsa_account_id, user_id=user_id).first()
    to_account = FhsaAccount.objects.filter(id=to_fhsa_account_id, user_id=user_id).first()

    if not from_account:
        raise ValueError("Source account not found")
    if not to_account:
        raise ValueError("Destination account not found")

    user_memo = str(memo or "").strip()
    from_memo = f"[Transfer to {to_account.account_name}]"
    to_memo = f"[Transfer from {from_account.account_name}]"
    if user_memo:
        from_memo = f"{from_memo} {user_memo}"
        to_memo = f"{to_memo} {user_memo}"

    with transaction.atomic():
        transfer_id = uuid.uuid4()
        FhsaContribution.objects.create(
            user_id=user_id,
            fhsa_account_id=from_fhsa_account_id,
            contribution_date=transfer_date,
            amount=amount,
            contribution_type="Withdrawal",
            is_qualifying_withdrawal=False,
            transfer_id=transfer_id,
            memo=from_memo,
        )
        FhsaContribution.objects.create(
            user_id=user_id,
            fhsa_account_id=to_fhsa_account_id,
            contribution_date=transfer_date,
            amount=amount,
            contribution_type="Deposit",
            is_qualifying_withdrawal=False,
            transfer_id=transfer_id,
            memo=to_memo,
        )


def _is_transfer_memo(memo):
    normalized = str(memo or "")
    return (
        normalized.startswith("[Transfer ")
        or normalized.startswith("[Transfer to ")
        or normalized.startswith("[Transfer from ")
    )


def _build_deposit_totals_by_year(rows):
    deposits_by_year = {}
    non_qualifying_withdrawals_by_year = {}
    deposits_total = 0.0
    qualifying_withdrawals = 0.0
    non_qualifying_withdrawals = 0.0

    for row in rows:
        memo = str(row["memo"] or "")
        if _is_transfer_memo(memo):
            continue

        contribution_type = str(row["contribution_type"] or "")
        amount = float(row["amount"] or 0)
        if amount <= 0:
            continue

        try:
            contribution_year = int(str(row["contribution_date"] or "")[:4])
        except (TypeError, ValueError):
            contribution_year = datetime.now().year

        if contribution_type == "Deposit":
            deposits_by_year[contribution_year] = deposits_by_year.get(contribution_year, 0.0) + amount
            deposits_total += amount
        elif contribution_type == "Withdrawal":
            if bool(row["is_qualifying_withdrawal"]):
                qualifying_withdrawals += amount
            else:
                non_qualifying_withdrawals += amount
                non_qualifying_withdrawals_by_year[contribution_year] = (
                    non_qualifying_withdrawals_by_year.get(contribution_year, 0.0) + amount
                )

    return (
        deposits_by_year,
        non_qualifying_withdrawals_by_year,
        deposits_total,
        qualifying_withdrawals,
        non_qualifying_withdrawals,
    )


def _parse_year(value):
    if isinstance(value, datetime):
        return int(value.year)
    if isinstance(value, date):
        return int(value.year)

    text = str(value or "").strip()
    if not text:
        return datetime.now().year

    try:
        return int(text[:4])
    except (TypeError, ValueError):
        return datetime.now().year


def _coerce_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value

    text = str(value or "").strip()
    if not text:
        raise ValueError("contribution_date required")

    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError as exc:
        raise ValueError("contribution_date must be in YYYY-MM-DD format") from exc


def _simulate_fhsa_room(opening_balance, base_year, current_year, deposits_by_year, non_qualifying_withdrawals_by_year):
    initial_room = max(FHSA_ANNUAL_LIMIT, min(FHSA_LIFETIME_LIMIT, float(opening_balance or 0)))
    carryforward = max(0.0, min(FHSA_CARRY_FORWARD_CAP, initial_room - FHSA_ANNUAL_LIMIT))
    annual_room_component = min(initial_room, FHSA_ANNUAL_LIMIT + carryforward)
    re_participation_room_component = max(0.0, initial_room - annual_room_component)
    annual_room_added = 0.0

    normalized_base_year = max(FHSA_FIRST_YEAR, min(2100, int(base_year)))
    last_active_year = normalized_base_year + FHSA_MAX_OPEN_YEARS
    effective_year = min(current_year, last_active_year)

    if normalized_base_year > effective_year:
        room = annual_room_component + re_participation_room_component
        return {
            "room_before_current_year_deposits": room,
            "room_after_current_year_deposits": room,
            "annual_room_added": 0.0,
            "open_year": normalized_base_year,
            "last_active_year": last_active_year,
            "effective_year": effective_year,
            "is_age_expired": current_year > last_active_year,
        }

    for year in range(normalized_base_year, effective_year):
        year_deposits = max(0.0, float(deposits_by_year.get(year, 0.0)))
        annual_consumed = min(annual_room_component, year_deposits)
        remaining_deposits = max(0.0, year_deposits - annual_consumed)

        re_participation_consumed = min(re_participation_room_component, remaining_deposits)
        remaining_deposits = max(0.0, remaining_deposits - re_participation_consumed)
        excess_amount_end_of_year = remaining_deposits

        annual_room_remaining = max(0.0, annual_room_component - annual_consumed)
        re_participation_room_remaining = max(0.0, re_participation_room_component - re_participation_consumed)

        taxable_withdrawals_for_year = max(0.0, float(non_qualifying_withdrawals_by_year.get(year, 0.0)))

        next_carryforward = min(FHSA_CARRY_FORWARD_CAP, annual_room_remaining)
        next_annual_room_component = max(0.0, FHSA_ANNUAL_LIMIT + next_carryforward - excess_amount_end_of_year)
        annual_room_added += max(0.0, next_annual_room_component - annual_room_remaining)

        annual_room_component = next_annual_room_component
        re_participation_room_component = re_participation_room_remaining + taxable_withdrawals_for_year

    room_before_current_year_deposits = annual_room_component + re_participation_room_component
    current_year_deposits = max(0.0, float(deposits_by_year.get(effective_year, 0.0)))
    room_after_current_year_deposits_raw = room_before_current_year_deposits - current_year_deposits
    room_after_current_year_deposits = max(0.0, room_after_current_year_deposits_raw)
    excess_current_year = max(0.0, -room_after_current_year_deposits_raw)

    return {
        "room_before_current_year_deposits": room_before_current_year_deposits,
        "room_after_current_year_deposits": room_after_current_year_deposits,
        "annual_room_added": annual_room_added,
        "open_year": normalized_base_year,
        "last_active_year": last_active_year,
        "effective_year": effective_year,
        "is_age_expired": current_year > last_active_year,
        "excess_current_year": excess_current_year,
    }


def get_first_qualifying_withdrawal_info(user_id):
    row = (
        FhsaContribution.objects.filter(
            user_id=user_id,
            contribution_type="Withdrawal",
            is_qualifying_withdrawal=True,
        )
        .exclude(memo__startswith="[Transfer ")
        .exclude(memo__startswith="[Transfer to ")
        .exclude(memo__startswith="[Transfer from ")
        .order_by("contribution_date", "id")
        .values("contribution_date")
        .first()
    )

    if not row:
        return {
            "has_qualifying_withdrawal": False,
            "first_qualifying_withdrawal_date": None,
            "first_qualifying_withdrawal_year": None,
            "closure_deadline_date": None,
            "closure_deadline_year_end": None,
            "contributions_locked": False,
        }

    qualifying_date = str(row["contribution_date"] or "").strip()
    try:
        qualifying_year = int(qualifying_date[:4])
    except (TypeError, ValueError):
        qualifying_year = datetime.now().year

    closing_year = qualifying_year + 1
    return {
        "has_qualifying_withdrawal": True,
        "first_qualifying_withdrawal_date": qualifying_date,
        "first_qualifying_withdrawal_year": qualifying_year,
        "closure_deadline_date": f"{closing_year}-10-01",
        "closure_deadline_year_end": f"{closing_year}-12-31",
        "contributions_locked": True,
    }


def can_accept_new_fhsa_contributions(user_id, as_of_date=None):
    effective_date = _coerce_date(as_of_date) if as_of_date is not None else datetime.now().date()
    current_year = int(effective_date.year)
    opening_year = get_user_fhsa_opening_balance_base_year(user_id)
    if opening_year is None:
        return False, {
            "reason": "missing_open_year",
            "message": "Set first FHSA opened year first.",
            "contributions_locked": True,
        }

    if current_year < int(opening_year):
        return False, {'reason': 'before_open_year', 'message': 'Transaction precedes first FHSA open year.', 'contributions_locked': True}
    last_active_year = int(opening_year) + FHSA_MAX_OPEN_YEARS
    if current_year > last_active_year:
        return False, {
            "reason": "age_limit_reached",
            "message": (
                "This FHSA has reached the 15-year maximum age window. "
                f"Opened year: {opening_year}; last contribution year: {last_active_year}."
            ),
            "contributions_locked": True,
            "open_year": int(opening_year),
            "last_active_year": int(last_active_year),
        }

    info = get_first_qualifying_withdrawal_info(user_id)
    first_qualifying_date = None
    if info["first_qualifying_withdrawal_date"]:
        try:
            first_qualifying_date = datetime.strptime(
                str(info["first_qualifying_withdrawal_date"]), "%Y-%m-%d"
            ).date()
        except ValueError:
            first_qualifying_date = None

    qualifying_lock_applies = (
        bool(info["contributions_locked"])
        and first_qualifying_date is not None
        and effective_date >= first_qualifying_date
    )

    if qualifying_lock_applies:
        return False, {
            **info,
            "reason": "qualifying_withdrawal",
            "message": (
                "No new FHSA contributions are allowed after your first qualifying withdrawal. "
                f"First qualifying withdrawal date: {info['first_qualifying_withdrawal_date']}."
            ),
            "open_year": int(opening_year),
            "last_active_year": int(last_active_year),
        }

    return True, {
        **info,
        "reason": None,
        "message": "Contributions allowed.",
        "contributions_locked": False,
        "open_year": int(opening_year),
        "last_active_year": int(last_active_year),
    }


def validate_fhsa_deposit_room_for_date(user_id, amount, contribution_date, *, exclude_transaction_id=None):
    normalized_amount = float(amount or 0)
    if normalized_amount <= 0:
        raise ValueError("amount must be > 0")

    effective_date = _coerce_date(contribution_date)
    opening_balance = get_user_fhsa_opening_balance(user_id)
    opening_base_year = get_user_fhsa_opening_balance_base_year(user_id)
    if opening_base_year is None:
        raise ValueError("Set first FHSA opened year first.")

    room_contributions = FhsaContribution.objects.filter(user_id=user_id)
    if exclude_transaction_id is not None:
        room_contributions = room_contributions.exclude(id=exclude_transaction_id)

    room_contributions = list(room_contributions.order_by("contribution_date", "id").values(
        "id", "contribution_date", "contribution_type", "amount", "is_qualifying_withdrawal", "memo",
        "withdrawal_classification", "contribution_source", "designated_type", "transfer_id",
        "user_id", "fhsa_account_id", "fhsa_account__user_id"
    ))
    target_year = effective_date.year
    if target_year < opening_base_year:
        raise ValueError('Transaction precedes first FHSA open year')
    final_year = max([target_year] + [_parse_year(r['contribution_date']) for r in room_contributions])
    ledger = calculate_fhsa_ledger(room_contributions, opening_base_year, final_year)
    if not is_user_fhsa_opening_balance_configured(user_id) or opening_balance or ledger['uncertain'] or not is_fhsa_history_attested(user_id):
        raise ValueError('FHSA room cannot be validated with an unreconciled opening balance or unclassified history; reconcile with CRA.')
    earlier = [r for r in room_contributions if r['contribution_date'] <= effective_date]
    simulation = calculate_fhsa_ledger(earlier, opening_base_year, target_year)['years'][target_year]
    candidate_id = max([r['id'] for r in room_contributions] + [0]) + 1
    candidate = {'id': candidate_id, 'contribution_date': effective_date, 'contribution_type': 'Deposit',
                 'amount': normalized_amount, 'contribution_source': 'contribution', 'memo': ''}
    projected = calculate_fhsa_ledger(room_contributions + [candidate], opening_base_year, final_year)
    if projected['uncertain']:
        raise ValueError('FHSA allocation cannot be validated; reconcile with CRA before recording this deposit.')
    candidate_item = next(a for a in projected['allocations'] if a['id'] == candidate_id)
    old_errors = {a['id'] for a in ledger['allocations'] if a.get('validation_error')}
    downstream_error = any(a.get('validation_error') and a['id'] not in old_errors for a in projected['allocations'])
    increases_excess = any(projected['years'][year]['excess'] > ledger['years'][year]['excess'] + ROOM_EPSILON for year in projected['years'])
    projected_remaining = float(simulation['remaining']) - normalized_amount
    return {
        "valid": candidate_item['excess'] <= ROOM_EPSILON and not increases_excess and not downstream_error,
        "remaining_before": float(simulation["remaining"] or 0),
        "projected_remaining": max(0.0, projected_remaining),
        "projected_excess_amount": projected['years'][target_year]['excess'],
        "effective_year": target_year,
    }


def get_fhsa_summary(user_id):
    accounts = list(
        FhsaAccount.objects.filter(user_id=user_id)
        .order_by("-created_at")
        .values("id", "account_name")
    )

    opening_balance = get_user_fhsa_opening_balance(user_id)
    opening_balance_base_year = get_user_fhsa_opening_balance_base_year(user_id)
    opening_balance_configured = is_user_fhsa_opening_balance_configured(user_id)
    current_year = datetime.now().year

    account_contributions = FhsaContribution.objects.filter(user_id=user_id).values(
        "fhsa_account_id", "contribution_type", "amount"
    )

    room_contributions = list(FhsaContribution.objects.filter(user_id=user_id).order_by("contribution_date", "id").values(
        "id", "contribution_date", "contribution_type", "amount", "is_qualifying_withdrawal", "memo",
        "withdrawal_classification", "contribution_source", "designated_type", "transfer_id",
        "user_id", "fhsa_account_id", "fhsa_account__user_id"
    ))

    (
        deposits_by_year,
        non_qualifying_withdrawals_by_year,
        room_deposits,
        qualifying_withdrawals,
        non_qualifying_withdrawals,
    ) = _build_deposit_totals_by_year(room_contributions)

    contrib_map = {}
    total_deposits = 0.0
    total_withdrawals = 0.0
    for contrib in account_contributions:
        account_id = contrib["fhsa_account_id"]
        if account_id not in contrib_map:
            contrib_map[account_id] = {"deposits": 0.0, "withdrawals": 0.0}

        amount = float(contrib["amount"] or 0)
        if contrib["contribution_type"] == "Deposit":
            contrib_map[account_id]["deposits"] += amount
            total_deposits += amount
        elif contrib["contribution_type"] == "Withdrawal":
            contrib_map[account_id]["withdrawals"] += amount
            total_withdrawals += amount

    summary = []
    for acc in accounts:
        contrib = contrib_map.get(acc["id"], {"deposits": 0.0, "withdrawals": 0.0})
        summary.append(
            {
                "id": acc["id"],
                "account_name": acc["account_name"],
                "deposits": contrib["deposits"],
                "withdrawals": contrib["withdrawals"],
                "used": contrib["deposits"] - contrib["withdrawals"],
            }
        )

    base_year = opening_balance_base_year if opening_balance_base_year is not None else current_year
    ledger = calculate_fhsa_ledger(room_contributions, base_year, max([base_year, current_year] + [_parse_year(r['contribution_date']) for r in room_contributions]))
    history_attested = is_fhsa_history_attested(user_id)
    uncertain = (not opening_balance_configured or bool(opening_balance) or opening_balance_base_year is None
                 or ledger['uncertain'] or not history_attested
                 or any(_coerce_date(r['contribution_date']) > datetime.now().date() for r in room_contributions))
    simulation = _simulate_fhsa_room(
        opening_balance,
        base_year,
        current_year,
        deposits_by_year,
        non_qualifying_withdrawals_by_year,
    )

    current_ledger = ledger['years'][max(base_year, current_year)]
    # CRA's unused-room formula may exceed the room we can allocate with
    # confidence after a same-year taxable withdrawal. Do not present that
    # difference as validated room; preserve the formula result in ledger_years.
    allocatable_remaining = (max(0.0, current_ledger['regular_room'] - current_ledger['regular_used'])
                             + current_ledger['re_participation_remaining'])
    total_remaining = min(current_ledger['remaining'], allocatable_remaining)
    conservative_room = total_remaining + ROOM_EPSILON < current_ledger['remaining']
    taxable_excess_amount = current_ledger['excess']
    over_contribution_amount = taxable_excess_amount
    is_over_contributed = over_contribution_amount > ROOM_EPSILON
    total_available_room = current_ledger['participation_room']
    # consumed_room is the room actually used (capped at available); used for
    # the status ratio so it mirrors the JS gauge calculation.
    consumed_room = max(0.0, total_available_room - total_remaining)
    room_status = compute_room_status(
        total_available_room=total_available_room,
        room_used=consumed_room,
        total_remaining=total_remaining,
        taxable_excess_amount=over_contribution_amount,
    )
    lifetime_contribution_remaining = current_ledger['lifetime_contribution_remaining']
    qualifying_info = get_first_qualifying_withdrawal_info(user_id)
    age_expired = bool(simulation["is_age_expired"])
    contributions_locked = bool(qualifying_info["contributions_locked"]) or age_expired
    if bool(qualifying_info["contributions_locked"]):
        lock_reason = "qualifying_withdrawal"
    elif age_expired:
        lock_reason = "age_limit_reached"
    else:
        lock_reason = None

    age_years = max(0, int(current_year) - int(simulation["open_year"]) + 1)
    years_remaining = max(0, int(simulation["last_active_year"]) - int(current_year) + 1)

    fifteen_year_end_year = int(simulation["last_active_year"])
    qualifying_withdrawal_end_year = None
    if qualifying_info["first_qualifying_withdrawal_year"] is not None:
        qualifying_withdrawal_end_year = int(qualifying_info["first_qualifying_withdrawal_year"]) + 1

    participation_end_year = fifteen_year_end_year
    if qualifying_withdrawal_end_year is not None:
        participation_end_year = min(participation_end_year, qualifying_withdrawal_end_year)

    should_close_account = int(current_year) >= int(participation_end_year)

    result = {
        "accounts": summary,
        "ledger_years": ledger['years'],
        "room_calculation_uncertain": uncertain,
        "room_is_conservative": conservative_room and not uncertain,
        "history_complete_attested": history_attested,
        "room_calculation_warning": ("Reconcile the complete FHSA history with CRA and institution records before relying on room." if uncertain else
            "Conservative estimate: same-year taxable withdrawal attribution is unresolved; check CRA before contributing." if conservative_room else
            "Estimate based on your completeness statement, not CRA confirmation. Check CRA and institution records before contributing."),
        "regular_contributions": sum(a['regular'] for a in ledger['allocations']),
        "re_participation_contributions": sum(a['re_participation'] for a in ledger['allocations']),
        "re_participation_room_remaining": ledger['years'][max(base_year, current_year)]['re_participation_remaining'],
        "regular_room_remaining": max(0.0, ledger['years'][max(base_year, current_year)]['regular_room'] - ledger['years'][max(base_year, current_year)]['regular_used']),
        "excess_contributions": ledger['years'][max(base_year, current_year)]['excess'],
        "opening_balance": opening_balance,
        "opening_balance_base_year": opening_balance_base_year,
        "opening_balance_configured": opening_balance_configured,
        "configured": opening_balance_configured,
        "current_year": current_year,
        "minimum_base_year": FHSA_FIRST_YEAR,
        "max_open_years": FHSA_MAX_OPEN_YEARS,
        "annual_limit": FHSA_ANNUAL_LIMIT,
        "lifetime_limit": FHSA_LIFETIME_LIMIT,
        "carry_forward_cap": FHSA_CARRY_FORWARD_CAP,
        "max_yearly_room": FHSA_MAX_YEARLY_ROOM,
        "open_year": simulation["open_year"],
        "last_active_year": simulation["last_active_year"],
        "effective_tracking_year": simulation["effective_year"],
        "account_age_years": age_years,
        "account_years_remaining": years_remaining,
        "is_age_expired": age_expired,
        "fifteen_year_end_year": fifteen_year_end_year,
        "qualifying_withdrawal_end_year": qualifying_withdrawal_end_year,
        "participation_end_year": participation_end_year,
        "should_close_account": should_close_account,
        "annual_room_added_since_base": simulation["annual_room_added"],
        "total_available_room": total_available_room,
        "total_deposits": total_deposits,
        "total_withdrawals": total_withdrawals,
        "total_used": total_deposits - total_withdrawals,
        "room_deposits": room_deposits,
        "qualifying_withdrawals": qualifying_withdrawals,
        "non_qualifying_withdrawals": non_qualifying_withdrawals,
        "lifetime_contribution_remaining": lifetime_contribution_remaining,
        "room_used": room_deposits,
        "total_remaining": total_remaining,
        "current_year_room": total_remaining,
        "lifetime_room_remaining": lifetime_contribution_remaining,
        "total_qualifying_withdrawals": qualifying_withdrawals,
        "used_percentage": round(((FHSA_LIFETIME_LIMIT - lifetime_contribution_remaining) / FHSA_LIFETIME_LIMIT * 100), 1),
        "remaining_percentage": round((lifetime_contribution_remaining / FHSA_LIFETIME_LIMIT * 100), 1),
        "taxable_excess_amount": taxable_excess_amount,
        "over_contribution_amount": over_contribution_amount,
        "is_over_contributed": is_over_contributed,
        "room_status": room_status,
        "has_qualifying_withdrawal": qualifying_info["has_qualifying_withdrawal"],
        "first_qualifying_withdrawal_date": qualifying_info["first_qualifying_withdrawal_date"],
        "first_qualifying_withdrawal_year": qualifying_info["first_qualifying_withdrawal_year"],
        "closure_deadline_date": qualifying_info["closure_deadline_date"],
        "closure_deadline_year_end": qualifying_info["closure_deadline_year_end"],
        "contributions_locked": contributions_locked,
        "contributions_locked_reason": lock_reason,
    }
    if uncertain:
        for key in ('ledger_years', 'regular_contributions', 're_participation_contributions',
                    're_participation_room_remaining', 'regular_room_remaining', 'excess_contributions',
                    'annual_room_added_since_base', 'total_available_room', 'lifetime_contribution_remaining',
                    'total_remaining', 'current_year_room', 'lifetime_room_remaining', 'remaining_percentage',
                    'taxable_excess_amount', 'over_contribution_amount', 'is_over_contributed', 'room_status',
                    'room_deposits', 'room_used', 'used_percentage', 'qualifying_withdrawals',
                    'total_qualifying_withdrawals', 'non_qualifying_withdrawals'):
            result[key] = None
        result['contributions_locked'] = True
        result['contributions_locked_reason'] = 'uncertain_history'
    return result