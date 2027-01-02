"""Read and write the portfolio CSV archive for a single user."""

import csv
import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, DecimalException
from io import BytesIO, StringIO
from uuid import UUID
from zipfile import ZIP_DEFLATED, ZipFile

from django.db import models, transaction

from core.constants import CHEQUING_DEFAULT_PROVIDER, CHEQUING_SUPPORTED_PROVIDERS
from core.models import (
    AppSetting,
    ChequingAccount,
    ChequingTransaction,
    CreditCardAccount,
    CreditCardTransaction,
    FhsaAccount,
    FhsaContribution,
    HoldingSnapshot,
    NetWorthHistory,
    Paycheck,
    RetirementPlan,
    RrspAccount,
    RrspAnnualLimit,
    RrspContribution,
    TfsaAccount,
    TfsaAnnualLimit,
    TfsaContribution,
    Transaction,
)
from core.services.fhsa_service import valid_fhsa_transfer_pair
from core.services.input_validation import parse_decimal_field
from core.services.ledger_writes import lock_user_writes
from core.services.registered_transfers import is_legacy_transfer_memo, transfer_rows, valid_transfer_pair


@dataclass(frozen=True)
class Section:
    name: str
    model: type[models.Model]
    columns: dict[str, str]
    required: tuple[str, ...]
    order: tuple[str, ...]
    allow_blank: tuple[str, ...] = ()


TRANSACTIONS = Section("transactions", Transaction, {
    "Security": "security",
    "Trade Date": "trade_date",
    "Transaction Type": "transaction_type",
    "Amount": "amount",
    "Shares": "shares",
    "Amount Per Share": "amount_per_share",
    "Commission": "commission",
    "Memo": "memo",
    "Source": "source",
    "Created At": "created_at",
}, ("Security", "Trade Date", "Transaction Type", "Amount", "Shares"), ("trade_date", "id"))
HOLDINGS = Section("holdings", HoldingSnapshot, {
    "As Of": "as_of",
    "Account Name": "account_name",
    "Account Type": "account_type",
    "Account Classification": "account_classification",
    "Account Number": "account_number",
    "Symbol": "symbol",
    "Exchange": "exchange",
    "MIC": "mic",
    "Security Name": "security_name",
    "Security Type": "security_type",
    "Quantity": "quantity",
    "Market Price": "market_price",
    "Market Price Currency": "market_price_currency",
    "Book Value (CAD)": "book_value_cad",
    "Market Value": "market_value",
    "Market Value Currency": "market_value_currency",
    "Unrealized Return": "unrealized_return",
    "Source Filename": "source_filename",
    "Imported At": "imported_at",
}, ("As Of", "Account Number", "Symbol"), ("as_of", "account_number", "symbol"), allow_blank=("Symbol",))
NET_WORTH = Section("net_worth", NetWorthHistory, {
    "Entry Date": "entry_date", "Amount": "amount", "Note": "note",
    "Created At": "created_at", "Updated At": "updated_at",
    "Breakdown": "breakdown",
}, ("Entry Date", "Amount"), ("entry_date",))
CREDIT_CARDS = Section("credit_cards", CreditCardTransaction, {
    "Provider": "provider",
    "Transaction Date": "transaction_date",
    "Posted Date": "posted_date",
    "Reference Number": "reference_number",
    "Activity Type": "activity_type",
    "Status": "status",
    "Card Last 4": "card_last4",
    "Card Label": "card_label",
    "Merchant Category": "merchant_category",
    "Merchant Name": "merchant_name",
    "Merchant City": "merchant_city",
    "Merchant Region": "merchant_region",
    "Merchant Country": "merchant_country",
    "Merchant Postal": "merchant_postal",
    "Amount": "amount",
    "Rewards": "rewards",
    "Is Hidden": "is_hidden",
    "Cardholder Name": "cardholder_name",
    "Source Filename": "source_filename",
    "Imported At": "imported_at",
    "Transaction Reference": "backup_reference",
}, ("Provider", "Transaction Date", "Amount"), ("transaction_date", "id"))
_BANK_ACCOUNT_COLUMNS = {"Provider": "provider", "Label": "label", "Created At": "created_at"}
CREDIT_ACCOUNTS = Section(
    "credit_card_accounts", CreditCardAccount, _BANK_ACCOUNT_COLUMNS, ("Provider", "Label"), ("label",),
)
CHEQUING_ACCOUNTS = Section(
    "chequing_accounts", ChequingAccount, _BANK_ACCOUNT_COLUMNS, ("Provider", "Label"), ("label",),
)
CHEQUING = Section("chequing", ChequingTransaction, {
    "Account Label": "account_label",
    "Transaction Date": "transaction_date",
    "Transaction Code": "transaction_code",
    "Description": "description",
    "Category": "category",
    "Amount": "amount",
    "Balance": "balance",
    "Currency": "currency",
    "Is Hidden": "is_hidden",
    "Source Filename": "source_filename",
    "Imported At": "imported_at",
    "Transaction Reference": "backup_reference",
}, ("Account Label", "Transaction Date", "Amount"), ("transaction_date", "id"))
_CONTRIBUTION_HEADERS = ("Account Name", "Contribution Date", "Amount", "Contribution Type")
_CONTRIBUTION_COLUMNS = {
    "Contribution Date": "contribution_date", "Amount": "amount", "Contribution Type": "contribution_type",
}
TFSA = Section("tfsa_contributions", TfsaContribution, {
    "Account Name": "tfsa_account__account_name",
    **_CONTRIBUTION_COLUMNS,
    "Memo": "memo",
    "Transfer ID": "transfer_id",
    "Account Reference": "tfsa_account__backup_reference",
}, _CONTRIBUTION_HEADERS, ("contribution_date", "id"))
RRSP = Section("rrsp_contributions", RrspContribution, {
    "Account Name": "rrsp_account__account_name",
    **_CONTRIBUTION_COLUMNS,
    "Is Unused": "is_unused",
    "Deducted Tax Year": "deducted_tax_year",
    "Unused Contribution Refund": "is_unused_refund",
    "Memo": "memo",
    "Transfer ID": "transfer_id",
    "Account Reference": "rrsp_account__backup_reference",
}, _CONTRIBUTION_HEADERS, ("contribution_date", "id"))
_REGISTERED_ACCOUNT_COLUMNS = {
    "Account Name": "account_name", "Account Number": "account_number",
    "Opening Balance": "opening_balance", "Account Reference": "backup_reference",
}
_REGISTERED_ACCOUNT_HEADERS = ("Account Name", "Opening Balance", "Account Reference")
TFSA_ACCOUNTS = Section(
    "tfsa_accounts", TfsaAccount, _REGISTERED_ACCOUNT_COLUMNS, _REGISTERED_ACCOUNT_HEADERS, ("id",),
)
RRSP_ACCOUNTS = Section(
    "rrsp_accounts", RrspAccount, _REGISTERED_ACCOUNT_COLUMNS, _REGISTERED_ACCOUNT_HEADERS, ("id",),
)
FHSA = Section("fhsa_contributions", FhsaContribution, {
    "Account Name": "fhsa_account__account_name",
    **_CONTRIBUTION_COLUMNS,
    "Is Qualifying Withdrawal": "is_qualifying_withdrawal",
    "Memo": "memo",
    "Withdrawal Classification": "withdrawal_classification",
    "Contribution Source": "contribution_source",
    "Designated Type": "designated_type",
    "Transfer ID": "transfer_id",
    "Account Reference": "fhsa_account_id",
}, _CONTRIBUTION_HEADERS, ("contribution_date",))
FHSA_ACCOUNTS = Section("fhsa_accounts", FhsaAccount, {
    "Account Name": "account_name", "Account Number": "account_number",
    "Opening Balance": "opening_balance", "Account Reference": "id",
}, ("Account Name", "Opening Balance"), ("id",))
PAYCHECKS = Section("paychecks", Paycheck, {
    "Pay Date": "pay_date", "Pay Week": "pay_week", "Cheque Number": "cheque_number",
    "Pay Type": "pay_type", "Pay Group": "pay_group", "Department": "department",
    "Gross": "gross", "Taxes": "taxes", "Deductions": "deductions", "Net": "net",
}, ("Pay Date", "Cheque Number", "Gross", "Taxes", "Deductions", "Net"), ("pay_date", "id"))
_LIMIT_COLUMNS = {"Year": "year", "Annual Limit": "annual_limit"}
TFSA_LIMITS = Section("tfsa_limits", TfsaAnnualLimit, _LIMIT_COLUMNS, tuple(_LIMIT_COLUMNS), ("year",))
RRSP_LIMITS = Section("rrsp_limits", RrspAnnualLimit, _LIMIT_COLUMNS, tuple(_LIMIT_COLUMNS), ("year",))
_SETTINGS_COLUMNS = {"Key": "key", "Value": "value"}
REGISTERED_ROOM = Section("registered_room", AppSetting, _SETTINGS_COLUMNS, tuple(_SETTINGS_COLUMNS), ("key",))
FHSA_SETTINGS = Section("fhsa_settings", AppSetting, _SETTINGS_COLUMNS, tuple(_SETTINGS_COLUMNS), ("key",))
RETIREMENT_PLANS = Section("retirement_plans", RetirementPlan, {
    "Name": "name", "Plan Data": "plan_data",
}, ("Name", "Plan Data"), ("id",))

_SECTIONS = (
    TRANSACTIONS, HOLDINGS, NET_WORTH, CREDIT_CARDS, CREDIT_ACCOUNTS, CHEQUING_ACCOUNTS, CHEQUING,
    TFSA_ACCOUNTS, TFSA, RRSP_ACCOUNTS, RRSP, FHSA_ACCOUNTS, FHSA_SETTINGS, FHSA,
    PAYCHECKS, TFSA_LIMITS, RRSP_LIMITS, REGISTERED_ROOM,
    RETIREMENT_PLANS,
)
_SECTIONS_BY_PREFIX = sorted(_SECTIONS, key=lambda section: len(section.name), reverse=True)
_ROOM_SETTINGS = {
    "tfsa_opening_balance": (0, None),
    "tfsa_opening_balance_base_year": (2009, 2100),
    "tfsa_opening_balance_inferred": (0, 1),
    "rrsp_opening_balance": (0, None),
    "rrsp_opening_balance_base_year": (1957, 2100),
}
_FHSA_SETTING_KEYS = {"fhsa_opening_balance", "fhsa_opening_balance_base_year"}
_TRADE_IDENTITY = ("security", "trade_date", "transaction_type", "amount", "shares", "commission", "memo")
_CONTRIBUTION_IDENTITY = ("contribution_date", "amount", "contribution_type", "memo")
# Older banking archives lack references. Match their transaction fields by occurrence.
_CREDIT_CARD_IDENTITY = (
    "provider", "card_label", "transaction_date", "posted_date", "reference_number",
    "card_last4", "merchant_name", "amount",
)
_CHEQUING_IDENTITY = (
    "account_label", "transaction_date", "transaction_code", "description", "amount", "balance", "currency",
)
_CSV_BLANK_TEXT_FIELDS = {
    "memo", "card_label", "reference_number", "card_last4", "merchant_name", "transaction_code", "description",
}
_FHSA_IDENTITY = (
    "fhsa_account_id", *_CONTRIBUTION_IDENTITY, "is_qualifying_withdrawal",
    "withdrawal_classification", "contribution_source", "designated_type", "transfer_id",
)


def export_portfolio_backup(user_id):
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    buffer = BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        for section in _SECTIONS:
            rows = section.model.objects.filter(user_id=user_id).order_by(*section.order)
            if section is REGISTERED_ROOM:
                rows = rows.filter(key__in=_ROOM_SETTINGS)
            elif section is FHSA_SETTINGS:
                rows = rows.filter(key__in=_FHSA_SETTING_KEYS)
            output = StringIO()
            writer = csv.writer(output)
            writer.writerow(section.columns)
            for values in rows.values_list(*section.columns.values()).iterator():
                writer.writerow(_export_value(section, column, value) for column, value in zip(section.columns, values))
            archive.writestr(f"{section.name}_{timestamp}.csv", output.getvalue())
    return f"finglass_export_{timestamp}.zip", buffer.getvalue()


def _export_value(section, column, value):
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if section is CHEQUING_ACCOUNTS and column == "Provider":
        return value or CHEQUING_DEFAULT_PROVIDER
    if column in {"Plan Data", "Breakdown"}:
        return json.dumps(value, allow_nan=False)
    if column in {"Amount Per Share", "Deducted Tax Year"} and not value:
        return ""
    return value


@dataclass
class SectionRows:
    headers: list[str]
    rows: list[dict[str, str]]


def _read_archive(upload):
    sections = {}
    with ZipFile(upload) as archive:
        for info in archive.infolist():
            if not info.filename.endswith(".csv"):
                continue
            section = next(
                (candidate for candidate in _SECTIONS_BY_PREFIX if info.filename.startswith(candidate.name + "_")), None,
            )
            if section is None:
                continue
            if section.name in sections:
                raise ValueError(f"Multiple files for {section.name}_")
            reader = csv.DictReader(StringIO(archive.read(info).decode("utf-8-sig")), strict=True)
            headers = reader.fieldnames or []
            if not set(section.required).issubset(headers):
                raise ValueError(f"Missing required headers in {info.filename}")
            if len(headers) != len(set(headers)):
                raise ValueError(f"Duplicate headers in {info.filename}")
            nonblank = set(section.required) - set(section.allow_blank)
            rows = []
            for row_num, row in enumerate(reader, 2):
                if (None in row or any(value is None for value in row.values())
                        or any(not row[header].strip() for header in nonblank)):
                    raise ValueError(f"Invalid row {row_num} in {info.filename}")
                rows.append(row)
            sections[section.name] = SectionRows(headers, rows)
    if not sections:
        raise ValueError("No recognized backup files")
    return sections


def _counts(inserted=0, updated=0, errors=None):
    return {"inserted": inserted, "updated": updated, "errors": errors or []}


def _convert_value(field, header, value):
    if header == "Breakdown":
        return json.loads(value)
    if isinstance(field, models.DateField):
        return datetime.strptime(value.split()[0], "%Y-%m-%d").date()
    if isinstance(field, models.DecimalField):
        try:
            return parse_decimal_field(value, field, round_to_scale=False)
        except ValueError as exc:
            raise ValueError(f"Invalid {header}") from exc
    if isinstance(field, models.BooleanField):
        value = value.lower()
        if value not in ("true", "1", "yes", "false", "0", "no"):
            raise ValueError(f"Invalid boolean {header}")
        return value in ("true", "1", "yes")
    if isinstance(field, models.IntegerField):
        return int(value)
    if isinstance(field, models.UUIDField):
        return UUID(value)
    if isinstance(field, models.CharField) and field.max_length is not None and len(value) > field.max_length:
        raise ValueError(f"{header} exceeds {field.max_length} characters")
    return value


def _decode_rows(section, data):
    """Decode scalar model fields. Account references are resolved by each section."""
    fields = []
    for header, name in section.columns.items():
        if "__" in name or header == "Account Reference":
            continue
        field = section.model._meta.get_field(name)
        if not isinstance(field, models.DateTimeField):
            fields.append((header, field))
    for row_num, row in enumerate(data.rows, 2):
        try:
            values = {}
            for header, field in fields:
                raw = row.get(header, "")
                value = raw if field.name == "memo" else raw.strip()
                if value:
                    values[field.name] = _convert_value(field, header, value)
                elif header in section.allow_blank:
                    values[field.name] = ""
            yield values
        except Exception as exc:
            raise ValueError(f"{section.model.__name__} row {row_num}: {exc}") from exc


def _upsert_rows(section, data, user_id, identity):
    inserted = updated = 0
    for row_num, values in enumerate(_decode_rows(section, data), 2):
        lookup = {field: values.pop(field) for field in identity}
        try:
            _, created = section.model.objects.update_or_create(user_id=user_id, **lookup, defaults=values)
        except Exception as exc:
            raise ValueError(f"{section.model.__name__} row {row_num}: {exc}") from exc
        inserted += created
        updated += not created
    return _counts(inserted, updated)


def _fingerprint(fields, values):
    # NULL and empty text have the same CSV representation for these fields.
    return tuple("" if value is None and field in _CSV_BLANK_TEXT_FIELDS else value for field, value in zip(fields, values))


def _save_rows(model, rows, user_id, *, identity=(), unknown=()):
    """Append rows, or merge by occurrence count when an identity is supplied."""
    existing = Counter()
    imported = Counter()
    existing_by_known = defaultdict(set)
    if identity:
        existing = Counter(
            _fingerprint(identity, values)
            for values in model.objects.filter(user_id=user_id).values_list(*identity).iterator()
        )
        known_indexes = [i for i, field in enumerate(identity) if field not in unknown]
        if unknown:
            for key in existing:
                existing_by_known[tuple(key[i] for i in known_indexes)].add(key)

    inserted = updated = 0
    for row_num, entry in enumerate(rows, 2):
        try:
            if identity:
                key = _fingerprint(identity, (getattr(entry, field) for field in identity))
                if unknown:
                    matching = existing_by_known.get(tuple(key[i] for i in known_indexes), ())
                    if any(existing_key != key for existing_key in matching):
                        raise ValueError("Ambiguous legacy FHSA transaction; reconcile classifications before merging")
                imported[key] += 1
                if imported[key] <= existing[key]:
                    updated += 1
                    continue
            entry.save(force_insert=True)
            inserted += 1
        except Exception as exc:
            raise ValueError(f"{model.__name__} row {row_num}: {exc}") from exc
    return _counts(inserted, updated)


def _entries(section, data, user_id):
    return (section.model(user_id=user_id, **values) for values in _decode_rows(section, data))


def _credit_provider(value):
    raw = value.strip().lower()
    if raw in {"rogers", "rogers_bank"}:
        return "rogers_bank"
    if raw in {"wealthsimple", "ws"}:
        return "wealthsimple"
    return ""


def _restore_bank_accounts(model, rows, user_id, normalize_provider, bank_kind, supported):
    inserted = updated = 0
    errors = []
    for row_num, row in enumerate(rows, 2):
        raw_provider = row["Provider"].strip()
        provider = normalize_provider(raw_provider)
        if not provider:
            errors.append(f"Row {row_num}: Unsupported {bank_kind} bank '{raw_provider}'. Supported banks: {supported}")
            if len(errors) > 10:
                errors.append("... (additional errors truncated)")
                break
            continue
        _, created = model.objects.update_or_create(
            user_id=user_id, label=row["Label"].strip(), defaults={"provider": provider},
        )
        inserted += created
        updated += not created
    return _counts(inserted, updated, errors)


def _add_counts(summary, results):
    summary["inserted"] += results["inserted"]
    summary["updated"] += results["updated"]
    summary["errors"].extend(results["errors"])


def _bank_entries_with_references(section, data, user_id):
    seen = set()
    for row_num, values in enumerate(_decode_rows(section, data), 2):
        ref = values.get("backup_reference")
        if ref is None or ref in seen:
            raise ValueError(f"{section.model.__name__} row {row_num}: Missing or duplicate transaction reference")
        seen.add(ref)
        yield section.model(user_id=user_id, **values)


def _restore_bank_transactions(section, data, user_id, legacy_identity, clear_existing):
    if "Transaction Reference" in data.headers:
        entries = _bank_entries_with_references(section, data, user_id)
        identity = ("backup_reference",)
    else:
        entries = _entries(section, data, user_id)
        identity = legacy_identity
    return _save_rows(section.model, entries, user_id, identity=() if clear_existing else identity)


def _restore_credit_cards(sections, user_id, summary, clear_existing):
    if CREDIT_ACCOUNTS.name in sections:
        _add_counts(summary, _restore_bank_accounts(
            CreditCardAccount, sections[CREDIT_ACCOUNTS.name].rows, user_id, _credit_provider,
            "credit card", "Rogers Bank, Wealthsimple",
        ))
    if CREDIT_CARDS.name in sections:
        _add_counts(summary, _restore_bank_transactions(
            CREDIT_CARDS, sections[CREDIT_CARDS.name], user_id, _CREDIT_CARD_IDENTITY, clear_existing,
        ))
        for label, provider in (
            CreditCardTransaction.objects.filter(user_id=user_id).values_list("card_label", "provider").distinct()
        ):
            label = (label or provider or "").strip()
            provider = _credit_provider(provider or "") or (provider or "").strip()
            if label and provider:
                CreditCardAccount.objects.get_or_create(user_id=user_id, label=label, defaults={"provider": provider})


def _restore_chequing(sections, user_id, summary, clear_existing):
    if CHEQUING_ACCOUNTS.name in sections:
        _add_counts(summary, _restore_bank_accounts(
            ChequingAccount, sections[CHEQUING_ACCOUNTS.name].rows, user_id,
            lambda provider: CHEQUING_SUPPORTED_PROVIDERS.get(provider.lower()),
            "chequing", ", ".join(CHEQUING_SUPPORTED_PROVIDERS.values()),
        ))
    if CHEQUING.name in sections:
        _add_counts(summary, _restore_bank_transactions(
            CHEQUING, sections[CHEQUING.name], user_id, _CHEQUING_IDENTITY, clear_existing,
        ))
        for label in ChequingTransaction.objects.filter(user_id=user_id).values_list("account_label", flat=True).distinct():
            label = (label or "").strip()
            if label:
                ChequingAccount.objects.get_or_create(
                    user_id=user_id, label=label, defaults={"provider": CHEQUING_DEFAULT_PROVIDER},
                )


def _accounts_by_name(model, rows, user_id):
    accounts = {}
    for row in rows:
        name = row["Account Name"].strip()
        if name not in accounts:
            try:
                accounts[name], _ = model.objects.get_or_create(
                    user_id=user_id, account_name=name, defaults={"opening_balance": 0},
                )
            except model.MultipleObjectsReturned as exc:
                kind = model.__name__.removesuffix("Account").upper()
                raise ValueError(f"Ambiguous existing {kind} account name") from exc
    return accounts


def _account_reference(row, kind):
    try:
        return UUID(row["Account Reference"].strip())
    except ValueError as exc:
        raise ValueError(f"Invalid {kind} account reference") from exc


def _restore_registered_accounts(section, data, user_id, kind):
    accounts = {}
    for raw, values in zip(data.rows, _decode_rows(section, data)):
        ref = _account_reference(raw, kind)
        if ref in accounts:
            raise ValueError(f"Duplicate {kind} account reference")
        balance = values["opening_balance"]
        if abs(balance) >= Decimal("100000000000000") or balance != balance.quantize(Decimal("0.000001")):
            raise ValueError(f"Invalid {kind} account opening balance or precision")
        account, created = section.model.objects.get_or_create(user_id=user_id, backup_reference=ref, defaults=values)
        if not created and (
            account.account_name != values["account_name"]
            or (account.account_number or None) != values.get("account_number")
            or account.opening_balance != balance
        ):
            raise ValueError(f"Conflicting {kind} account metadata for backup reference")
        accounts[ref] = account
    return accounts


def _registered_entries(section, data, account_section, refs, user_id, kind, account_field):
    keyed = "Account Reference" in data.headers
    if keyed != (refs is not None):
        raise ValueError(f"{kind} account references require both account and contribution sections")
    accounts = refs if keyed else _accounts_by_name(account_section.model, data.rows, user_id)
    for row_num, (raw, values) in enumerate(zip(data.rows, _decode_rows(section, data)), 2):
        name = raw["Account Name"].strip()
        account = accounts.get(_account_reference(raw, kind) if keyed else name)
        if account is None or account.account_name != name:
            raise ValueError(f"Invalid {kind} account reference")
        if section is RRSP and values.get("is_unused_refund") and values["contribution_type"] != "Withdrawal":
            raise ValueError(f"RrspContribution row {row_num}: Unused contribution refunds must be withdrawals")
        yield section.model(user_id=user_id, **{account_field: account}, **values)


def _validate_registered_backup_transfers(model, entries, user_id, identity, account_field, clear_existing):
    pairs = defaultdict(list)
    for entry in entries:
        if entry.transfer_id is not None:
            pairs[entry.transfer_id].append(entry)
    if any(not valid_transfer_pair(pair, user_id, account_field) for pair in pairs.values()):
        raise ValueError("Invalid or incomplete registered-account transfer in backup")
    if clear_existing or not (pairs or any(is_legacy_transfer_memo(entry.memo) for entry in entries)):
        return

    def fingerprint(entry):
        return _fingerprint(identity, (getattr(entry, field) for field in identity))

    existing_pairs = defaultdict(Counter)
    existing_linked, existing_legacy = set(), set()
    for values in transfer_rows(model.objects.filter(user_id=user_id)).values_list(*identity).iterator():
        key = _fingerprint(identity, values)
        reference = key[-1]
        if reference is None:
            existing_legacy.add(key[:-1])
        else:
            existing_linked.add(key[:-1])
            existing_pairs[reference][key] += 1

    for reference, pair in pairs.items():
        existing = existing_pairs[reference]
        if existing and existing != Counter(fingerprint(entry) for entry in pair):
            raise ValueError("Registered-account transfer identity collision")
    for entry in entries:
        key = fingerprint(entry)[:-1]
        if ((entry.transfer_id is not None and key in existing_legacy)
                or (entry.transfer_id is None and is_legacy_transfer_memo(entry.memo) and key in existing_linked)):
            raise ValueError("Legacy and linked registered-account transfers overlap; reconcile before merging")


def _restore_registered_contributions(sections, section, account_section, user_id, clear_existing):
    kind = account_section.model.__name__.removesuffix("Account").upper()
    refs = None
    if account_section.name in sections:
        refs = _restore_registered_accounts(account_section, sections[account_section.name], user_id, kind)
    if section.name not in sections:
        return _counts()

    data = sections[section.name]
    account_field = f"{kind.lower()}_account"
    identity = (f"{account_field}_id", *_CONTRIBUTION_IDENTITY)
    if section is RRSP:
        identity += ("is_unused", "deducted_tax_year")
        if "Unused Contribution Refund" in data.headers:
            identity += ("is_unused_refund",)
    identity += ("transfer_id",)
    entries = list(_registered_entries(section, data, account_section, refs, user_id, kind, account_field))
    _validate_registered_backup_transfers(section.model, entries, user_id, identity, account_field, clear_existing)
    return _save_rows(section.model, entries, user_id, identity=() if clear_existing else identity)


def _restore_fhsa_settings(data, user_id, clear_existing):
    seen_keys = set()
    for row in data.rows:
        key, value = row["Key"].strip(), row["Value"].strip()
        if key not in _FHSA_SETTING_KEYS or key in seen_keys:
            raise ValueError("Invalid or duplicate FHSA setting")
        seen_keys.add(key)
        if key == "fhsa_opening_balance":
            balance = Decimal(value)
            if not balance.is_finite() or not 0 <= balance <= 40000:
                raise ValueError("Invalid FHSA opening balance")
        elif not 2023 <= int(value) <= 2100:
            raise ValueError("Invalid FHSA opening year")
        if not clear_existing:
            existing = AppSetting.objects.filter(user_id=user_id, key=key).first()
            if existing is not None:
                if existing.value != value:
                    raise ValueError(f"Conflicting FHSA setting: {key}")
                continue
        AppSetting.objects.update_or_create(user_id=user_id, key=key, defaults={"value": value})
    if clear_existing:
        AppSetting.objects.filter(user_id=user_id, key__in=_FHSA_SETTING_KEYS - seen_keys).delete()


def _restore_fhsa_accounts(data, user_id, replacing_accounts):
    keyed = "Account Reference" in data.headers
    refs = {}
    seen_names, seen_metadata = set(), set()
    for row in data.rows:
        name = row["Account Name"].strip()
        ref = row.get("Account Reference", "").strip()
        if keyed:
            if not ref or ref in refs:
                raise ValueError("Missing or duplicate FHSA account reference")
        elif name in seen_names:
            raise ValueError("Ambiguous duplicate FHSA account name")
        seen_names.add(name)
        balance = Decimal(row["Opening Balance"].strip())
        if not balance.is_finite():
            raise ValueError("Invalid FHSA account balance")
        number = row.get("Account Number", "").strip() or None
        metadata = (name, number, balance)
        if keyed and not replacing_accounts and metadata in seen_metadata:
            raise ValueError("Ambiguous FHSA account metadata in merge")
        seen_metadata.add(metadata)

        matches = [] if replacing_accounts else list(FhsaAccount.objects.filter(user_id=user_id, account_name=name))
        exact = [a for a in matches if (a.account_number or None) == number and a.opening_balance == balance]
        if len(exact) > 1 or (not keyed and len(matches) > 1):
            raise ValueError("Ambiguous existing FHSA account name")
        if not exact and matches:
            raise ValueError(f"Conflicting FHSA account metadata: {name}")
        account = exact[0] if exact else FhsaAccount.objects.create(
            user_id=user_id, account_name=name, account_number=number, opening_balance=balance,
        )
        if keyed:
            refs[ref] = account
    return keyed, refs


def _validate_fhsa_entry(entry):
    if (entry.amount <= 0 or entry.amount >= Decimal("100000000000000")
            or entry.amount != entry.amount.quantize(Decimal("0.000001"))):
        raise ValueError("Invalid FHSA amount or precision")
    kind = entry.contribution_type
    classification = entry.withdrawal_classification
    source = entry.contribution_source
    designated = entry.designated_type
    qualifying = entry.is_qualifying_withdrawal
    if kind not in ("Deposit", "Withdrawal"):
        raise ValueError("Invalid FHSA contribution type")
    if classification not in ("", "qualifying", "taxable", "designated") or (classification and kind != "Withdrawal"):
        raise ValueError("Invalid FHSA withdrawal classification")
    if source not in ("", "contribution", "rrsp") or (source and kind != "Deposit"):
        raise ValueError("Invalid FHSA contribution source")
    if designated not in ("", "withdrawal", "transfer") or bool(designated) != (classification == "designated"):
        raise ValueError("Invalid FHSA designation")
    if (qualifying and (kind != "Withdrawal" or classification not in ("", "qualifying"))
            or (classification == "qualifying" and not qualifying)):
        raise ValueError("Conflicting FHSA qualifying withdrawal")


def _fhsa_entries(data, user_id, keyed_accounts, refs):
    keyed = "Account Reference" in data.headers
    if keyed != keyed_accounts:
        raise ValueError("FHSA account references require both account and contribution sections")
    accounts = refs if keyed else _accounts_by_name(FhsaAccount, data.rows, user_id)
    account_column = "Account Reference" if keyed else "Account Name"
    for row_num, (raw, values) in enumerate(zip(data.rows, _decode_rows(FHSA, data)), 2):
        account = accounts.get(raw[account_column].strip())
        if account is None or account.account_name != raw["Account Name"].strip():
            raise ValueError("Invalid FHSA account reference")
        entry = FhsaContribution(user_id=user_id, fhsa_account=account, **values)
        try:
            _validate_fhsa_entry(entry)
        except (DecimalException, ValueError) as exc:
            raise ValueError(f"FhsaContribution row {row_num}: {exc}") from exc
        yield entry


def _validate_fhsa_transfers(entries, user_id):
    groups = defaultdict(list)
    for entry in entries:
        if entry.transfer_id is not None:
            groups[entry.transfer_id].append(entry)

    def signature(pair):
        return Counter(_fingerprint(_FHSA_IDENTITY, (getattr(entry, field) for field in _FHSA_IDENTITY)) for entry in pair)

    for transfer_id, pair in groups.items():
        if not valid_fhsa_transfer_pair(pair, user_id):
            raise ValueError("Invalid or incomplete FHSA transfer in backup")
        # Check the UUID across all users. A pair belonging to another user is a collision.
        existing = list(FhsaContribution.objects.filter(transfer_id=transfer_id).select_related("fhsa_account"))
        if existing and (not valid_fhsa_transfer_pair(existing, user_id) or signature(existing) != signature(pair)):
            raise ValueError("FHSA transfer identity collision")


def _restore_fhsa(sections, user_id, clear_existing):
    if FHSA_SETTINGS.name in sections:
        _restore_fhsa_settings(sections[FHSA_SETTINGS.name], user_id, clear_existing)
    keyed_accounts, refs = False, {}
    if FHSA_ACCOUNTS.name in sections:
        keyed_accounts, refs = _restore_fhsa_accounts(
            sections[FHSA_ACCOUNTS.name], user_id, clear_existing and FHSA.name in sections,
        )
    if FHSA.name not in sections:
        return _counts()
    data = sections[FHSA.name]
    entries = list(_fhsa_entries(data, user_id, keyed_accounts, refs))
    _validate_fhsa_transfers(entries, user_id)
    # Missing legacy classifications are unknown and must not silently match a different entry.
    unknown = {
        field for header, field in FHSA.columns.items()
        if field in _FHSA_IDENTITY and field != "fhsa_account_id" and header not in data.headers
    }
    return _save_rows(FhsaContribution, entries, user_id, identity=() if clear_existing else _FHSA_IDENTITY, unknown=unknown)


def _restore_room_settings(data, user_id, clear_existing):
    existing = dict(AppSetting.objects.filter(user_id=user_id, key__in=_ROOM_SETTINGS).values_list("key", "value"))
    imported = {}
    for row in data.rows:
        key, value = row["Key"].strip(), row["Value"].strip()
        if key not in _ROOM_SETTINGS or key in imported:
            raise ValueError("Invalid or duplicate registered-account setting")
        minimum, maximum = _ROOM_SETTINGS[key]
        try:
            numeric = int(value) if maximum is not None else Decimal(value)
        except (ValueError, DecimalException) as exc:
            raise ValueError(f"Invalid registered-account setting: {key}") from exc
        if (isinstance(numeric, Decimal) and not numeric.is_finite()) or numeric < minimum or (maximum is not None and numeric > maximum):
            raise ValueError(f"Invalid registered-account setting: {key}")
        if not clear_existing and key in existing and Decimal(existing[key]) != numeric:
            raise ValueError(f"Conflicting registered-account setting: {key}")
        imported[key] = value

    for key, value in imported.items():
        AppSetting.objects.update_or_create(user_id=user_id, key=key, defaults={"value": value})
    if clear_existing:
        AppSetting.objects.filter(user_id=user_id, key__in=_ROOM_SETTINGS.keys() - imported.keys()).delete()
    return _counts(len(imported.keys() - existing.keys()), len(imported.keys() & existing.keys()))


def _restore_plan(data, user_id):
    if len(data.rows) > 1:
        raise ValueError("Expected at most one retirement plan")
    if not data.rows:
        return None
    plan = data.rows[0]
    name = plan["Name"].strip()
    payload = json.loads(plan["Plan Data"])
    if len(name) > 128 or not isinstance(payload, dict):
        raise ValueError("Invalid retirement plan")
    _, created = RetirementPlan.objects.update_or_create(user_id=user_id, defaults={"name": name, "plan_data": payload})
    return _counts(int(created), int(not created))


def _clear_represented_sections(sections, user_id):
    for section in (
        TRANSACTIONS, HOLDINGS, NET_WORTH, CREDIT_CARDS, CREDIT_ACCOUNTS, CHEQUING, CHEQUING_ACCOUNTS,
        TFSA, RRSP, FHSA, PAYCHECKS, TFSA_LIMITS, RRSP_LIMITS, RETIREMENT_PLANS,
    ):
        if section.name in sections:
            section.model.objects.filter(user_id=user_id).delete()
    # Deleting accounts must not cascade into an unrepresented contribution section.
    for accounts, contributions in ((TFSA_ACCOUNTS, TFSA), (RRSP_ACCOUNTS, RRSP), (FHSA_ACCOUNTS, FHSA)):
        if accounts.name in sections and contributions.name in sections:
            accounts.model.objects.filter(user_id=user_id).delete()


class InvalidBackupRows(ValueError):
    def __init__(self, details):
        super().__init__("Backup contains invalid rows")
        self.details = details


@transaction.atomic
def restore_portfolio_backup(upload, user_id, *, clear_existing=False):
    sections = _read_archive(upload)
    lock_user_writes(user_id)
    if clear_existing:
        _clear_represented_sections(sections, user_id)

    summary = {
        domain: _counts()
        for domain in ("transactions", "holdings", "net_worth", "credit_cards", "chequing", "tfsa", "rrsp", "fhsa")
    }
    for section, identity in (
        (PAYCHECKS, ("pay_date", "cheque_number")),
        (TFSA_LIMITS, ("year",)),
        (RRSP_LIMITS, ("year",)),
    ):
        if section.name in sections:
            summary[section.name] = _upsert_rows(section, sections[section.name], user_id, identity)
    if REGISTERED_ROOM.name in sections:
        summary[REGISTERED_ROOM.name] = _restore_room_settings(sections[REGISTERED_ROOM.name], user_id, clear_existing)
    if RETIREMENT_PLANS.name in sections:
        result = _restore_plan(sections[RETIREMENT_PLANS.name], user_id)
        if result is not None:
            summary[RETIREMENT_PLANS.name] = result

    if TRANSACTIONS.name in sections:
        entries = _entries(TRANSACTIONS, sections[TRANSACTIONS.name], user_id)
        summary["transactions"] = _save_rows(
            Transaction, entries, user_id, identity=() if clear_existing else _TRADE_IDENTITY,
        )
    for section, identity in ((HOLDINGS, ("as_of", "account_number", "symbol")), (NET_WORTH, ("entry_date",))):
        if section.name in sections:
            summary[section.name] = _upsert_rows(section, sections[section.name], user_id, identity)
    _restore_credit_cards(sections, user_id, summary["credit_cards"], clear_existing)
    _restore_chequing(sections, user_id, summary["chequing"], clear_existing)

    summary["tfsa"] = _restore_registered_contributions(sections, TFSA, TFSA_ACCOUNTS, user_id, clear_existing)
    summary["rrsp"] = _restore_registered_contributions(sections, RRSP, RRSP_ACCOUNTS, user_id, clear_existing)
    summary["fhsa"] = _restore_fhsa(sections, user_id, clear_existing)

    errors = [f"{domain}: {error}" for domain, counts in summary.items() for error in counts["errors"][:3]]
    if errors:
        raise InvalidBackupRows(errors[:10])
    return {
        "success": True,
        "cleared": clear_existing,
        "total_inserted": sum(counts["inserted"] for counts in summary.values()),
        "total_updated": sum(counts["updated"] for counts in summary.values()),
        "summary": summary,
    }
