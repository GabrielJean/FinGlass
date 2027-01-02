from uuid import uuid4

from django.conf import settings
from django.db import models
from django.utils.text import capfirst

from core.constants import CHEQUING_DEFAULT_PROVIDER
from core.services.net_worth import breakdown_total, validate_breakdown


class FinancialRecord(models.Model):
    """Use the record type and ID in admin links and selectors."""

    class Meta:
        abstract = True

    def __str__(self):
        label = capfirst(self._meta.verbose_name)
        if self.pk is None:
            return str(label)
        return f"{label} #{self.pk}"


class Transaction(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="transactions")
    security = models.CharField("Security", max_length=32)
    trade_date = models.DateField("Trade date")
    transaction_type = models.CharField("Transaction type", max_length=32)
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6, default=0)
    shares = models.DecimalField("Shares", max_digits=20, decimal_places=8, default=0)
    amount_per_share = models.DecimalField("Price per share", max_digits=20, decimal_places=8, null=True, blank=True)
    commission = models.DecimalField("Commission", max_digits=20, decimal_places=6, default=0)
    memo = models.TextField("Memo", null=True, blank=True)
    source = models.CharField("Source", max_length=64, default="manual")
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "investment transaction"
        verbose_name_plural = "investment transactions"
        indexes = [
            models.Index(fields=["security", "trade_date", "id"], name="idx_transactions_security_date"),
        ]


class ImportBatch(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="import_batches")
    source_type = models.CharField("Source type", max_length=64)
    source_filename = models.CharField("Source file", max_length=255, null=True, blank=True)
    status = models.CharField("Status", max_length=32, default="staged")
    created_at = models.DateTimeField("Created on", auto_now_add=True)
    committed_at = models.DateTimeField("Imported on", null=True, blank=True)

    class Meta:
        verbose_name = "import batch"
        verbose_name_plural = "import batches"


class ImportBatchRow(FinancialRecord):
    batch = models.ForeignKey(ImportBatch, verbose_name="Import batch", on_delete=models.CASCADE, related_name="rows")
    row_order = models.IntegerField("Row number")
    settlement_date = models.DateField("Settlement date", null=True, blank=True)
    file_index = models.PositiveIntegerField("File number", null=True, blank=True)
    security = models.CharField("Security", max_length=32)
    trade_date = models.DateField("Trade date")
    transaction_type = models.CharField("Transaction type", max_length=32)
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6, default=0)
    shares = models.DecimalField("Shares", max_digits=20, decimal_places=8, default=0)
    amount_per_share = models.DecimalField("Price per share", max_digits=20, decimal_places=8, null=True, blank=True)
    commission = models.DecimalField("Commission", max_digits=20, decimal_places=6, default=0)
    memo = models.TextField("Memo", blank=True, default="")
    source = models.CharField("Source", max_length=64, default="import_review")
    is_duplicate = models.BooleanField("Duplicate", default=False)
    duplicate_reason = models.CharField("Reason flagged as duplicate", max_length=64, null=True, blank=True, default="")

    class Meta:
        verbose_name = "import row"
        verbose_name_plural = "import rows"
        indexes = [models.Index(fields=["batch", "row_order", "id"], name="idx_import_batch_rows_batch")]


class HoldingSnapshot(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="holdings_snapshots")
    as_of = models.DateField("Valuation date")
    account_name = models.CharField("Account name", max_length=255)
    account_type = models.CharField("Account type", max_length=128, null=True, blank=True)
    account_classification = models.CharField("Account category", max_length=128, null=True, blank=True)
    account_number = models.CharField("Account number", max_length=64)
    symbol = models.CharField("Ticker symbol", max_length=32)
    exchange = models.CharField("Exchange", max_length=32, null=True, blank=True)
    mic = models.CharField("Market identifier code (MIC)", max_length=16, null=True, blank=True)
    security_name = models.CharField("Security name", max_length=255, null=True, blank=True)
    security_type = models.CharField("Security type", max_length=128, null=True, blank=True)
    quantity = models.DecimalField("Quantity", max_digits=20, decimal_places=8, default=0)
    market_price = models.DecimalField("Market price", max_digits=20, decimal_places=8, default=0)
    market_price_currency = models.CharField("Market price currency", max_length=8, null=True, blank=True)
    book_value_cad = models.DecimalField("Book value (CAD)", max_digits=20, decimal_places=6, default=0)
    market_value = models.DecimalField("Market Value", max_digits=20, decimal_places=6, default=0)
    market_value_currency = models.CharField("Market value currency", max_length=8, null=True, blank=True)
    unrealized_return = models.DecimalField("Unrealized Return", max_digits=20, decimal_places=6, default=0)
    source_filename = models.CharField("Source file", max_length=255, null=True, blank=True)
    imported_at = models.DateTimeField("Imported on", auto_now_add=True)

    class Meta:
        verbose_name = "holding"
        verbose_name_plural = "holdings"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "as_of", "account_number", "symbol"],
                name="holdings_unique_snapshot",
            )
        ]
        indexes = [models.Index(fields=["as_of", "account_number", "symbol"], name="idx_holdings_as_of_account")]


class NetWorthHistory(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="net_worth_history")
    entry_date = models.DateField("Entry date")
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6)
    note = models.TextField("Note", null=True, blank=True)
    breakdown = models.JSONField(blank=True, default=list, editable=False)
    created_at = models.DateTimeField("Created on", auto_now_add=True)
    updated_at = models.DateTimeField("Last updated", auto_now=True)

    def save(self, *args, **kwargs):
        # Apply the same rule to API edits, admin changes and backup restores.
        self.breakdown = validate_breakdown(self.breakdown)
        if self.breakdown:
            self.amount = breakdown_total(self.breakdown)
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = set(kwargs["update_fields"]) | {"amount"}
        super().save(*args, **kwargs)

    class Meta:
        verbose_name = "net worth record"
        verbose_name_plural = "net worth history"
        constraints = [models.UniqueConstraint(fields=["user", "entry_date"], name="networth_user_date_unique")]
        indexes = [models.Index(fields=["entry_date"], name="idx_net_worth_entry_date")]


class CreditCardTransaction(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="credit_card_transactions")
    provider = models.CharField("Financial institution", max_length=64)
    transaction_date = models.DateField("Transaction date")
    posted_date = models.DateField("Posting date", null=True, blank=True)
    reference_number = models.CharField("Reference number", max_length=128, default="")
    activity_type = models.CharField("Activity type", max_length=128, null=True, blank=True)
    status = models.CharField("Status", max_length=64, null=True, blank=True)
    card_last4 = models.CharField("Last four digits of card", max_length=8, null=True, blank=True)
    merchant_category = models.CharField("Merchant category", max_length=128, null=True, blank=True)
    merchant_name = models.CharField("Merchant name", max_length=255, null=True, blank=True)
    merchant_city = models.CharField("Merchant city", max_length=128, null=True, blank=True)
    merchant_region = models.CharField("Merchant region", max_length=128, null=True, blank=True)
    merchant_country = models.CharField("Merchant country", max_length=128, null=True, blank=True)
    merchant_postal = models.CharField("Merchant postal code", max_length=32, null=True, blank=True)
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6)
    rewards = models.DecimalField("Rewards", max_digits=20, decimal_places=6, default=0)
    card_label = models.CharField("Card label", max_length=128, null=True, blank=True)
    is_hidden = models.BooleanField("Hidden transaction", default=False)
    cardholder_name = models.CharField("Cardholder name", max_length=255, null=True, blank=True)
    source_filename = models.CharField("Source file", max_length=255, null=True, blank=True)
    backup_reference = models.UUIDField("Backup reference", default=uuid4, editable=False)
    imported_at = models.DateTimeField("Imported on", auto_now_add=True)

    class Meta:
        verbose_name = "credit card transaction"
        verbose_name_plural = "credit card transactions"
        constraints = [
            models.UniqueConstraint(fields=["user", "backup_reference"], name="credit_card_tx_user_backup_ref"),
        ]
        indexes = [
            models.Index(fields=["provider", "transaction_date", "id"], name="idx_cc_provider_date"),
            models.Index(fields=["provider", "merchant_category"], name="idx_cc_provider_category"),
        ]


class CreditCardAccount(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="credit_card_accounts")
    provider = models.CharField("Financial institution", max_length=64)
    label = models.CharField("Label", max_length=128)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "credit card account"
        verbose_name_plural = "credit card accounts"
        constraints = [models.UniqueConstraint(fields=["user", "label"], name="credit_card_accounts_user_label_unique")]


class ChequingTransaction(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="chequing_transactions")
    account_label = models.CharField("Account label", max_length=128)
    transaction_date = models.DateField("Transaction date")
    transaction_code = models.CharField("Transaction code", max_length=64, null=True, blank=True)
    description = models.CharField("Description", max_length=255, null=True, blank=True)
    category = models.CharField("Category", max_length=64, default="Other")
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6)
    balance = models.DecimalField("Balance", max_digits=20, decimal_places=6, null=True, blank=True)
    currency = models.CharField("Currency", max_length=8, default="CAD")
    is_hidden = models.BooleanField("Hidden transaction", default=False)
    source_filename = models.CharField("Source file", max_length=255, null=True, blank=True)
    backup_reference = models.UUIDField("Backup reference", default=uuid4, editable=False)
    imported_at = models.DateTimeField("Imported on", auto_now_add=True)

    class Meta:
        verbose_name = "chequing account transaction"
        verbose_name_plural = "chequing account transactions"
        constraints = [
            models.UniqueConstraint(fields=["user", "backup_reference"], name="chequing_tx_user_backup_ref"),
        ]
        indexes = [
            models.Index(fields=["transaction_date", "id"], name="idx_chequing_tx_date"),
            models.Index(fields=["category", "transaction_date"], name="idx_chequing_category_date"),
        ]


class ChequingAccount(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="chequing_accounts")
    provider = models.CharField("Financial institution", max_length=64, default=CHEQUING_DEFAULT_PROVIDER)
    label = models.CharField("Label", max_length=128)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "chequing account"
        verbose_name_plural = "chequing accounts"
        constraints = [models.UniqueConstraint(fields=["user", "label"], name="chequing_accounts_user_label_unique")]


class AppSetting(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="app_settings")
    key = models.CharField("Setting name", max_length=128)
    value = models.TextField("Value")
    updated_at = models.DateTimeField("Last updated", auto_now=True)

    class Meta:
        verbose_name = "application setting"
        verbose_name_plural = "application settings"
        constraints = [models.UniqueConstraint(fields=["user", "key"], name="app_settings_user_key_pk")]


class TfsaAccount(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="tfsa_accounts")
    account_name = models.CharField("Account name", max_length=255)
    account_number = models.CharField("Account number", max_length=64, null=True, blank=True)
    opening_balance = models.DecimalField("Opening Balance", max_digits=20, decimal_places=6, default=0)
    backup_reference = models.UUIDField("Backup reference", default=uuid4, editable=False)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "TFSA account"
        verbose_name_plural = "TFSA accounts"
        constraints = [
            models.UniqueConstraint(fields=["user", "backup_reference"], name="tfsa_user_backup_ref_unique"),
        ]


class TfsaAnnualLimit(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="tfsa_annual_limits")
    year = models.IntegerField("Year")
    annual_limit = models.DecimalField("Annual Limit", max_digits=20, decimal_places=6)
    created_at = models.DateTimeField("Created on", auto_now_add=True)
    updated_at = models.DateTimeField("Last updated", auto_now=True)

    class Meta:
        verbose_name = "TFSA annual limit"
        verbose_name_plural = "TFSA annual limits"
        constraints = [models.UniqueConstraint(fields=["user", "year"], name="tfsa_user_year_unique")]


class TfsaContribution(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="tfsa_contributions")
    tfsa_account = models.ForeignKey(TfsaAccount, verbose_name="TFSA account", on_delete=models.CASCADE, related_name="contributions")
    contribution_date = models.DateField("Transaction date")
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6)
    contribution_type = models.CharField("Transaction type", max_length=64)
    memo = models.TextField("Memo", null=True, blank=True)
    transfer_id = models.UUIDField("Transfer ID", null=True, blank=True, editable=False)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "TFSA transaction"
        verbose_name_plural = "TFSA transactions"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "transfer_id", "contribution_type"], name="tfsa_unique_transfer_leg",
            ),
            models.CheckConstraint(
                condition=models.Q(transfer_id__isnull=True) | models.Q(contribution_type__in=["Deposit", "Withdrawal"]),
                name="tfsa_valid_transfer_leg_type",
            ),
        ]
        indexes = [models.Index(fields=["contribution_date", "id"], name="idx_tfsa_contributions_date")]


class RrspAccount(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="rrsp_accounts")
    account_name = models.CharField("Account name", max_length=255)
    account_number = models.CharField("Account number", max_length=64, null=True, blank=True)
    opening_balance = models.DecimalField("Opening Balance", max_digits=20, decimal_places=6, default=0)
    backup_reference = models.UUIDField("Backup reference", default=uuid4, editable=False)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "RRSP account"
        verbose_name_plural = "RRSP accounts"
        constraints = [
            models.UniqueConstraint(fields=["user", "backup_reference"], name="rrsp_user_backup_ref_unique"),
        ]


class RrspAnnualLimit(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="rrsp_annual_limits")
    year = models.IntegerField("Year")
    annual_limit = models.DecimalField("Annual Limit", max_digits=20, decimal_places=6)
    created_at = models.DateTimeField("Created on", auto_now_add=True)
    updated_at = models.DateTimeField("Last updated", auto_now=True)

    class Meta:
        verbose_name = "RRSP annual limit"
        verbose_name_plural = "RRSP annual limits"
        constraints = [models.UniqueConstraint(fields=["user", "year"], name="rrsp_user_year_unique")]


class RrspContribution(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="rrsp_contributions")
    rrsp_account = models.ForeignKey(RrspAccount, verbose_name="RRSP account", on_delete=models.CASCADE, related_name="contributions")
    contribution_date = models.DateField("Transaction date")
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6)
    contribution_type = models.CharField("Transaction type", max_length=64)
    is_unused = models.BooleanField("Undeducted contribution", default=False)
    is_unused_refund = models.BooleanField("Refund of undeducted contributions", default=False)
    deducted_tax_year = models.IntegerField("Tax year of deduction", null=True, blank=True)
    memo = models.TextField("Memo", null=True, blank=True)
    transfer_id = models.UUIDField("Transfer ID", null=True, blank=True, editable=False)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "RRSP transaction"
        verbose_name_plural = "RRSP transactions"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "transfer_id", "contribution_type"], name="rrsp_unique_transfer_leg",
            ),
            models.CheckConstraint(
                condition=models.Q(transfer_id__isnull=True) | models.Q(contribution_type__in=["Deposit", "Withdrawal"]),
                name="rrsp_valid_transfer_leg_type",
            ),
        ]
        indexes = [models.Index(fields=["contribution_date", "id"], name="idx_rrsp_contributions_date")]


class FhsaAccount(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="fhsa_accounts")
    account_name = models.CharField("Account name", max_length=255)
    account_number = models.CharField("Account number", max_length=64, null=True, blank=True)
    opening_balance = models.DecimalField("Opening Balance", max_digits=20, decimal_places=6, default=0)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "FHSA account"
        verbose_name_plural = "FHSA accounts"


class FhsaContribution(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="fhsa_contributions")
    fhsa_account = models.ForeignKey(FhsaAccount, verbose_name="FHSA account", on_delete=models.CASCADE, related_name="contributions")
    contribution_date = models.DateField("Transaction date")
    amount = models.DecimalField("Amount", max_digits=20, decimal_places=6)
    contribution_type = models.CharField("Transaction type", max_length=64)
    is_qualifying_withdrawal = models.BooleanField("Qualifying withdrawal", default=False)
    withdrawal_classification = models.CharField("Withdrawal type", max_length=16, blank=True, default="")
    contribution_source = models.CharField("Source of contribution", max_length=16, blank=True, default="")
    designated_type = models.CharField("Designation type", max_length=16, blank=True, default="")
    transfer_id = models.UUIDField("Transfer ID", null=True, blank=True, db_index=True)
    memo = models.TextField("Memo", null=True, blank=True)
    created_at = models.DateTimeField("Created on", auto_now_add=True)

    class Meta:
        verbose_name = "FHSA transaction"
        verbose_name_plural = "FHSA transactions"
        indexes = [models.Index(fields=["contribution_date", "id"], name="idx_fhsa_contributions_date")]


class RetirementPlan(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="retirement_plans")
    name = models.CharField("Plan name", max_length=128, default="My Quebec Retirement Plan")
    plan_data = models.JSONField("Plan data", default=dict)
    created_at = models.DateTimeField("Created on", auto_now_add=True)
    updated_at = models.DateTimeField("Last updated", auto_now=True)

    class Meta:
        verbose_name = "retirement plan"
        verbose_name_plural = "retirement plans"
        indexes = [models.Index(fields=["user", "id"], name="idx_retirement_plan_user")]



class Paycheck(FinancialRecord):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="User", on_delete=models.CASCADE, related_name="paychecks")
    pay_date = models.DateField("Pay date")
    pay_week = models.CharField("Pay week", max_length=128, blank=True)
    cheque_number = models.CharField("Cheque number", max_length=64)
    pay_type = models.CharField("Pay type", max_length=128, blank=True)
    pay_group = models.CharField("Pay group", max_length=64, blank=True)
    department = models.CharField("Department", max_length=128, blank=True)
    gross = models.DecimalField("Gross pay", max_digits=12, decimal_places=2)
    taxes = models.DecimalField("Taxes withheld", max_digits=12, decimal_places=2)
    deductions = models.DecimalField("Deductions", max_digits=12, decimal_places=2)
    net = models.DecimalField("Net pay", max_digits=12, decimal_places=2)

    class Meta:
        verbose_name = "pay stub"
        verbose_name_plural = "pay stubs"
        constraints = [
            models.UniqueConstraint(fields=["user", "pay_date", "cheque_number"], name="paycheck_user_date_cheque_unique")
        ]
