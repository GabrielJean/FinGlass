from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Q

from core.constants import CHEQUING_DEFAULT_PROVIDER
from core.models import ChequingAccount, ChequingTransaction, CreditCardAccount, CreditCardTransaction
from core.services.ledger_writes import lock_user_writes

_MONEY_PRECISION = Decimal("0.000001")
_CARD_LABELS = {"rogers_bank": "Rogers Bank", "wealthsimple": "Wealthsimple"}
_CARD_PROVIDERS = {"rogers": "rogers_bank", "rogers_bank": "rogers_bank", "ws": "wealthsimple", "wealthsimple": "wealthsimple"}


def normalize_statement_card_provider(value):
    return _CARD_PROVIDERS.get(str(value or "").strip().lower())


def validate_statement_cards(statements, user_id):
    providers_by_label = {}
    for _, rows in statements:
        for row in rows:
            label, provider = row["card_label"], row["provider"]
            if providers_by_label.setdefault(label, provider) != provider:
                raise ValueError("Statements from different providers must use separate card labels")
    accounts = CreditCardAccount.objects.filter(user_id=user_id, label__in=providers_by_label).values_list("label", "provider")
    for label, provider in accounts:
        registered_provider = normalize_statement_card_provider(provider)
        if registered_provider and registered_provider != providers_by_label[label]:
            raise ValueError("The selected card belongs to a different provider")


def _money(value):
    return Decimal(str(value or 0)).quantize(_MONEY_PRECISION)


def _chequing_key(row):
    return (
        row.account_label, row.transaction_date, row.transaction_code or "",
        row.description or "", row.amount, row.currency.upper(), row.balance,
    )


def _card_key(row):
    card = (row.provider, row.card_label or _CARD_LABELS.get(row.provider, row.provider))
    if row.reference_number:
        return (*card, row.reference_number)
    return (
        *card, row.transaction_date, row.posted_date, row.card_last4 or "",
        row.merchant_name or "", row.amount,
    )


def _chequing_candidates(rows, filename, user_id):
    entries = [
        ChequingTransaction(
            user_id=user_id,
            **(row | {
                "transaction_date": date.fromisoformat(row["transaction_date"]),
                "amount": _money(row["amount"]),
                "balance": _money(row["balance"]) if row["balance"] is not None else None,
            }),
            source_filename=filename,
        )
        for row in rows
    ]
    labels = {row.account_label for row in entries}
    dates = [row.transaction_date for row in entries]
    existing = ChequingTransaction.objects.filter(
        user_id=user_id, account_label__in=labels, transaction_date__range=(min(dates), max(dates)),
    ).only("source_filename", "account_label", "transaction_date", "transaction_code", "description", "amount", "currency", "balance")
    return entries, existing


def _card_candidates(rows, filename, user_id):
    entries = [
        CreditCardTransaction(
            user_id=user_id,
            **(row | {
                "transaction_date": date.fromisoformat(row["transaction_date"]),
                "posted_date": date.fromisoformat(row["posted_date"]) if row["posted_date"] else None,
                "amount": _money(row["amount"]),
                "rewards": _money(row["rewards"]),
            }),
            source_filename=filename,
        )
        for row in rows
    ]
    dates = [row.transaction_date for row in entries]
    references = {row.reference_number for row in entries if row.reference_number}
    existing = CreditCardTransaction.objects.filter(
        Q(transaction_date__range=(min(dates), max(dates))) | Q(reference_number__in=references),
        user_id=user_id, provider__in={row.provider for row in entries},
    ).only(
        "source_filename", "provider", "card_label", "reference_number", "transaction_date",
        "posted_date", "card_last4", "merchant_name", "amount",
    )
    return entries, existing


def _manual_key(row, credit_card):
    if credit_card:
        return (*_card_key(row)[:2], row.transaction_date, row.amount, (row.merchant_name or "").strip().casefold())
    return (row.account_label, row.transaction_date, row.amount, row.currency.upper(),
            (row.description or "").strip().casefold())


def _match_manual_entries(existing, batches, key, credit_card, *, save):
    """Reserve exact matches before using rows without statement metadata."""
    fields = ("reference_number", "posted_date", "card_last4") if credit_card else ("balance", "transaction_code")
    required = Counter()
    for _, entries in batches:
        required |= Counter(map(key, entries))
    saved = Counter()
    manual = defaultdict(list)
    # Reserve rows with provider metadata first, leaving flexible matches available.
    for row in sorted(existing, key=lambda item: (not item.source_filename, item.pk)):
        identity = key(row)
        if row.source_filename or (credit_card and row.reference_number) or saved[identity] < required[identity]:
            saved[identity] += 1
        else:
            identity = _manual_key(row, credit_card)
            if identity[-1]:
                manual[identity].append(row)

    for _, entries in batches:
        for entry in entries:
            identity = key(entry)
            if saved[identity] >= required[identity]:
                continue
            candidates = manual.get(_manual_key(entry, credit_card), [])
            for row in candidates:
                if any(getattr(row, field) not in (None, "", getattr(entry, field)) for field in fields):
                    continue
                candidates.remove(row)
                saved[identity] += 1
                # Retain identifiers so a different reference or balance can
                # distinguish a later purchase for the same amount.
                if save:
                    changed = []
                    for field in fields:
                        if getattr(row, field) in (None, "") and getattr(entry, field) not in (None, ""):
                            setattr(row, field, getattr(entry, field))
                            changed.append(field)
                    if changed:
                        row.save(update_fields=changed)
                break
    return saved


def _statement_plan(statements, user_id, credit_card, *, save=False):
    """Count each statement independently against saved and earlier pending rows."""
    if credit_card:
        validate_statement_cards(statements, user_id)
    candidates = _card_candidates if credit_card else _chequing_candidates
    key = _card_key if credit_card else _chequing_key
    batches = []
    ledger = {}
    for filename, rows in statements:
        entries, existing = candidates(rows, filename, user_id)
        ledger.update((row.pk, row) for row in existing.iterator())
        batches.append((rows, entries))
    saved = _match_manual_entries(ledger.values(), batches, key, credit_card, save=save)
    pending = Counter()
    for rows, entries in batches:
        occurrences = Counter()
        for row, entry in zip(rows, entries):
            identity = key(entry)
            occurrences[identity] += 1
            occurrence = occurrences[identity]
            reason = ""
            if occurrence <= saved[identity]:
                reason = "already_in_ledger"
            elif occurrence <= saved[identity] + pending[identity] or (
                credit_card and entry.reference_number and occurrence > 1
            ):
                reason = "duplicate_in_upload"
            else:
                pending[identity] += 1
            yield row, entry, reason


def preview_bank_statements(statements, user_id, *, credit_card):
    return [
        {
            **{key: float(value) if isinstance(value, Decimal) else value for key, value in row.items()},
            "source_filename": entry.source_filename,
            "is_duplicate": bool(reason),
            "duplicate_reason": reason,
        }
        for row, entry, reason in _statement_plan(statements, user_id, credit_card)
    ]


@transaction.atomic
def import_bank_statements(statements, user_id, *, credit_card):
    lock_user_writes(user_id)
    entries = [entry for _, entry, reason in _statement_plan(statements, user_id, credit_card, save=True) if not reason]
    if credit_card:
        for provider, label in {(row["provider"], row["card_label"]) for _, rows in statements for row in rows}:
            CreditCardAccount.objects.get_or_create(user_id=user_id, label=label, defaults={"provider": provider})
        return len(CreditCardTransaction.objects.bulk_create(entries))
    for label in {row.account_label for row in entries}:
        ChequingAccount.objects.get_or_create(
            user_id=user_id, label=label, defaults={"provider": CHEQUING_DEFAULT_PROVIDER},
        )
    return len(ChequingTransaction.objects.bulk_create(entries))
