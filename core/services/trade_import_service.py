from collections import Counter
from dataclasses import asdict, dataclass, replace
from datetime import date, datetime
from decimal import Decimal, DecimalException

from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from core.constants import SUPPORTED_TRANSACTION_TYPES
from core.services.ledger_writes import lock_user_writes
from core.models import ImportBatch, ImportBatchRow, Transaction


_LEDGER_MATCH_TOLERANCE = Decimal("0.000001")
_CASH_QUANTUM = Decimal("0.000001")
_SHARE_QUANTUM = Decimal("0.00000001")


def _trade_date(raw):
    value = str(raw or "").strip()
    if not value:
        raise ValueError("Missing date")
    for fmt in ("%Y-%m-%d", "%Y-%b-%d", "%Y/%m/%d", "%m/%d/%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            continue
    raise ValueError(f"Unsupported date format: {value}")


def _decimal_field(raw, quantum, field):
    try:
        value = Decimal(str(raw or 0)).quantize(quantum)
    except DecimalException as exc:
        raise ValueError(f"Invalid {field}") from exc
    if not value.is_finite() or abs(value) >= Decimal(10) ** (20 + quantum.as_tuple().exponent):
        raise ValueError(f"Invalid {field}")
    return value


@dataclass(frozen=True)
class TradeRow:
    security: str
    trade_date: str
    transaction_type: str
    amount: Decimal
    shares: Decimal
    amount_per_share: Decimal
    commission: Decimal
    memo: str
    source: str

    @classmethod
    def normalize(cls, *, security, trade_date, transaction_type, amount, shares,
                  commission=0, memo="", source="import_review"):
        security = str(security or "").strip().upper()
        kind = str(transaction_type or "").strip()
        if kind not in SUPPORTED_TRANSACTION_TYPES:
            raise ValueError("Unsupported transaction type")
        amount = _decimal_field(amount, _CASH_QUANTUM, "amount")
        shares = _decimal_field(shares, _SHARE_QUANTUM, "shares")
        commission = _decimal_field(commission, _CASH_QUANTUM, "commission")
        price = _decimal_field(amount / shares if shares else 0, _SHARE_QUANTUM, "amount per share")
        return cls(security, _trade_date(trade_date), kind, amount, shares, price, commission, str(memo or ""), source)

    @classmethod
    def from_staged(cls, row):
        # Preserve prices and types stored by older versions of the review flow.
        return cls(
            row.security, row.trade_date.isoformat(), row.transaction_type,
            row.amount, row.shares, row.amount_per_share, row.commission, row.memo, row.source,
        )

    @property
    def identity(self):
        # The derived price and import source do not identify a transaction.
        return (
            self.security.strip().upper(), self.trade_date, self.transaction_type.strip(),
            self.amount, self.shares, self.commission, self.memo or "",
        )

    def values(self):
        return asdict(self)


@dataclass(frozen=True)
class ImportedTrade:
    trade: TradeRow
    file_index: int | None = None
    source_filename: str | None = None
    source_row_number: int | None = None
    duplicate_reason: str = ""
    settlement_date: date | None = None

    @classmethod
    def from_staged(cls, row):
        return cls(TradeRow.from_staged(row), file_index=row.file_index, settlement_date=row.settlement_date)

    def preview(self, *, review=False):
        values = self.trade.values()
        for field in ("amount", "shares", "amount_per_share", "commission"):
            values[field] = float(values[field])
        if self.source_row_number is not None:
            values["source_row_number"] = self.source_row_number
        elif not self.trade.memo:
            values.pop("memo")
        if review:
            values.update(
                file_index=self.file_index, source_filename=self.source_filename,
                is_duplicate=bool(self.duplicate_reason), duplicate_reason=self.duplicate_reason,
            )
        return values


def _ledger_candidates(user_id, row):
    trade = row.trade
    security, trade_date, kind, amount, shares, commission, memo = trade.identity
    memo_filter = Q(memo=memo) if memo else Q(memo="") | Q(memo__isnull=True)
    # A manual note is independent of the description supplied by a broker.
    memo_filter |= Q(source="manual")
    dates = [trade_date]
    if trade.source == "wealthsimple_activities_csv" and kind in {"Buy", "Sell"}:
        if row.settlement_date:
            dates.append(row.settlement_date.isoformat())
        # Older ledger imports did not retain the broker description.
        memo_filter |= Q(memo="") | Q(memo__isnull=True)
    # Keep the ledger tolerance for transactions imported before normalization.
    return Transaction.objects.filter(
        memo_filter, user_id=user_id, security=security, trade_date__in=dates, transaction_type=kind,
        amount__gte=amount - _LEDGER_MATCH_TOLERANCE,
        amount__lte=amount + _LEDGER_MATCH_TOLERANCE,
        shares__gte=shares - _LEDGER_MATCH_TOLERANCE,
        shares__lte=shares + _LEDGER_MATCH_TOLERANCE,
        commission__gte=commission - _LEDGER_MATCH_TOLERANCE,
        commission__lte=commission + _LEDGER_MATCH_TOLERANCE,
    ).order_by("id").values_list("id", "trade_date", "memo")


def evaluate_duplicates(rows, user_id):
    """Match occurrences in the ledger and across files while retaining repeats within a file."""
    candidates = {}
    matches = [[] for _ in range(4)]
    max_in_previous_files = Counter()
    file_counts = Counter()
    current_file = None
    reasons = [""] * len(rows)
    stats = {"duplicate_in_upload": 0, "already_in_ledger": 0, "new_rows": 0, "total_rows": len(rows)}

    for index, row in enumerate(rows):
        file_index = row.file_index or 1
        if file_index != current_file:
            max_in_previous_files |= file_counts
            file_counts.clear()
            current_file = file_index

        identity = row.trade.identity
        file_counts[identity] += 1
        if file_counts[identity] <= max_in_previous_files[identity]:
            reasons[index] = "duplicate_in_upload"
            continue

        key = (identity, row.settlement_date, row.trade.source)
        if key not in candidates:
            candidates[key] = list(_ledger_candidates(user_id, row))
        for pk, ledger_date, memo in candidates[key]:
            # Prefer effective dates, then exact memos within each date.
            priority = 2 * (ledger_date.isoformat() != row.trade.trade_date) + ((memo or "") != row.trade.memo)
            matches[priority].append((index, pk))

    # One ledger occurrence can explain only one imported occurrence.
    used = set()
    for group in matches:
        for index, pk in group:
            if not reasons[index] and pk not in used:
                reasons[index] = "already_in_ledger"
                used.add(pk)

    annotated = []
    for row, reason in zip(rows, reasons):
        stats[reason or "new_rows"] += 1
        annotated.append(replace(row, duplicate_reason=reason))
    return annotated, stats


def duplicate_warnings(stats):
    warnings = []
    dup_upload = stats["duplicate_in_upload"]
    in_ledger = stats["already_in_ledger"]
    if dup_upload:
        label = "transaction" if dup_upload == 1 else "transactions"
        warnings.append(
            f"Recognized {dup_upload} duplicate {label} across uploaded documents. They will not be duplicated."
        )
    if in_ledger:
        label = "transaction" if in_ledger == 1 else "transactions"
        warnings.append(
            f"Recognized {in_ledger} {label} already present in your ledger. They will not be duplicated."
        )
    if stats["total_rows"] and not stats["new_rows"]:
        warnings.append(
            "All transactions in this upload already exist in your ledger or duplicate across files. "
            "No new transactions will be added."
        )
    return warnings


@transaction.atomic
def import_trades(rows, user_id):
    lock_user_writes(user_id)
    annotated, stats = evaluate_duplicates(rows, user_id)
    transactions = [
        Transaction(user_id=user_id, **row.trade.values())
        for row in annotated if not row.duplicate_reason
    ]
    Transaction.objects.bulk_create(transactions)
    inserted = len(transactions)
    skipped = len(annotated) - inserted
    return {
        "parsed": len(rows),
        "inserted": inserted,
        "imported": inserted,
        "committed_rows": inserted,
        "skipped": skipped,
        "skipped_existing": skipped,
        "duplicate_groups": skipped,
        "duplicate_rows": skipped,
        "duplicate_in_upload": stats["duplicate_in_upload"],
        "already_in_ledger": stats["already_in_ledger"],
        "warnings": duplicate_warnings(stats),
    }


@transaction.atomic
def create_import_batch(source_type, source_filename, rows, user_id):
    batch = ImportBatch.objects.create(
        user_id=user_id, source_type=source_type, source_filename=source_filename[:250], status="staged",
    )
    ImportBatchRow.objects.bulk_create([
        ImportBatchRow(
            batch=batch, row_order=idx, file_index=row.file_index, settlement_date=row.settlement_date,
            is_duplicate=bool(row.duplicate_reason), duplicate_reason=row.duplicate_reason, **row.trade.values(),
        )
        for idx, row in enumerate(rows, 1)
    ])
    return batch.id


class ImportBatchNotStaged(ValueError):
    """The review is closed to new changes."""


def _lock_import_batch(batch_id, user_id):
    batches = ImportBatch.objects.filter(pk=batch_id, user_id=user_id)
    # Acquire the write lock before reading the review status. SQLite ignores
    # SELECT FOR UPDATE, so edits, deletions, and commits share this first write.
    if not batches.update(status=F("status")):
        return None
    return batches.get()


def _require_staged(batch):
    if batch.status != "staged":
        raise ImportBatchNotStaged("This import review is read-only because it is no longer staged.")


def _staged_row_for_update(batch_id, row_id, user_id):
    batch = _lock_import_batch(batch_id, user_id)
    if batch is None:
        return None
    row = batch.rows.filter(pk=row_id).first()
    if row is not None:
        _require_staged(batch)
    return row


@transaction.atomic
def update_import_batch_row(batch_id, row_id, payload, user_id):
    row = _staged_row_for_update(batch_id, row_id, user_id)
    if row is None:
        return False
    if not isinstance(payload, dict):
        raise ValueError("Expected a row object")

    trade = TradeRow.normalize(
        security=payload.get("security"), trade_date=payload.get("trade_date"),
        transaction_type=payload.get("transaction_type"), amount=payload.get("amount"), shares=payload.get("shares"),
        commission=payload.get("commission"), memo=row.memo, source=row.source,
    )
    values = trade.values()
    if trade.trade_date != row.trade_date.isoformat():
        row.settlement_date = None
    row.is_duplicate = _ledger_candidates(user_id, ImportedTrade(trade, settlement_date=row.settlement_date)).exists()
    row.duplicate_reason = "already_in_ledger" if row.is_duplicate else ""
    for field, value in values.items():
        setattr(row, field, value)
    row.save(update_fields=[*values, "settlement_date", "is_duplicate", "duplicate_reason"])
    return True


@transaction.atomic
def delete_import_batch_row(batch_id, row_id, user_id):
    row = _staged_row_for_update(batch_id, row_id, user_id)
    if row is None:
        return False
    row.delete()
    return True


@transaction.atomic
def commit_import_batch(batch_id, user_id):
    batch = _lock_import_batch(batch_id, user_id)
    if batch is None:
        return None
    if batch.status == "committed":
        return {"inserted": 0, "parsed": 0, "already_committed": True}
    _require_staged(batch)

    staged = list(ImportBatchRow.objects.filter(batch=batch).order_by("row_order", "id"))
    # Older batches saved the duplicate flag before they recorded file indexes.
    rows = [
        ImportedTrade.from_staged(row)
        for row in staged if row.file_index is not None or row.duplicate_reason != "duplicate_in_upload"
    ]
    legacy_duplicates = len(staged) - len(rows)
    summary = import_trades(rows, user_id)
    summary["parsed"] = len(staged)
    summary["skipped_existing"] += legacy_duplicates
    summary["skipped_duplicates"] = summary["skipped"] = summary["skipped_existing"]

    batch.status = "committed"
    batch.committed_at = timezone.now()
    batch.save(update_fields=["status", "committed_at"])
    return summary
