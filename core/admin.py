import csv
from decimal import Decimal
from django import forms
from django.contrib import admin, messages
from django.utils.translation import gettext, gettext_lazy as _, ngettext
from django.http import HttpResponse, HttpResponseRedirect
from django.shortcuts import render
from django.utils.html import format_html
from django.utils.translation import get_language

from core.services.registered_transfers import LEGACY_TRANSFER_PREFIX, is_legacy_transfer_memo, is_transfer, transfer_rows

from .models import (
    Transaction,
    ImportBatch,
    ImportBatchRow,
    HoldingSnapshot,
    NetWorthHistory,
    CreditCardAccount,
    CreditCardTransaction,
    ChequingAccount,
    ChequingTransaction,
    AppSetting,
    TfsaAccount,
    TfsaAnnualLimit,
    TfsaContribution,
    RrspAccount,
    RrspAnnualLimit,
    RrspContribution,
    FhsaAccount,
    FhsaContribution,
)


# ============================================================================
# INLINE ADMINS FOR RELATED DATA
# ============================================================================


class ImportBatchRowInline(admin.TabularInline):
    """Display the rows handled by the staged import workflow."""
    model = ImportBatchRow
    extra = 0
    fields = ("row_order", "security", "trade_date", "transaction_type", "shares", "amount", "commission")
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class RegisteredContributionForm(forms.ModelForm):
    def clean_memo(self):
        memo = self.cleaned_data["memo"]
        if is_legacy_transfer_memo(memo):
            raise forms.ValidationError(_("Use the transfer form to record an institution transfer."))
        return memo


class RegisteredContributionInline(admin.TabularInline):
    form = RegisteredContributionForm

    def get_queryset(self, request):
        return super().get_queryset(request).filter(transfer_id__isnull=True).exclude(memo__startswith=LEGACY_TRANSFER_PREFIX)


class TfsaContributionInline(RegisteredContributionInline):
    model = TfsaContribution
    extra = 1
    fields = ("contribution_date", "amount", "contribution_type", "memo")


class RrspContributionInline(RegisteredContributionInline):
    model = RrspContribution
    extra = 1
    fields = ("contribution_date", "amount", "contribution_type", "is_unused", "deducted_tax_year", "memo")


class FhsaContributionInline(admin.TabularInline):
    """Edit FhsaContributions directly within FhsaAccount form."""
    model = FhsaContribution
    extra = 1
    fields = ("contribution_date", "amount", "contribution_type", "is_qualifying_withdrawal", "memo")


# ============================================================================
# HELPER FUNCTIONS FOR FORMATTING
# ============================================================================


def format_currency(value):
    """Format Decimal as currency (CAD)."""
    if value is None or value == "":
        return "—"
    try:
        decimal_value = Decimal(str(value))
        amount = f"{decimal_value:,.2f}"
        if (get_language() or "").startswith("fr"):
            return amount.replace(",", "\u00a0").replace(".", ",") + "\u00a0$"
        return f"${amount}"
    except (ValueError, TypeError):
        return str(value)


# ============================================================================
# TRANSACTION ADMIN
# ============================================================================


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "user",
        "security",
        "trade_date",
        "transaction_type",
        "shares_display",
        "amount_display",
        "commission_display",
    )
    list_filter = ("transaction_type", "trade_date", "security", "source")
    search_fields = ("security", "user__username", "memo")
    ordering = ("-trade_date", "-id")

    fieldsets = (
        (_("Security Info"), {"fields": ("user", "security", "trade_date", "transaction_type")}),
        (_("Trade Details"), {"fields": ("shares", "amount_per_share", "amount", "commission")}),
        (_("Metadata"), {"fields": ("memo", "source", "created_at")}),
    )
    readonly_fields = ("created_at",)

    def shares_display(self, obj):
        return f"{obj.shares:.8g}"
    shares_display.short_description = _("Shares")
    shares_display.admin_order_field = "shares"

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"

    def commission_display(self, obj):
        return format_currency(obj.commission)
    commission_display.short_description = _("Commission")
    commission_display.admin_order_field = "commission"

    @admin.action(description=_("Export selected transactions to CSV"))
    def export_to_csv(self, request, queryset):
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = 'attachment; filename="transactions.csv"'
        writer = csv.writer(response)
        writer.writerow([
            "ID", "User", "Security", "Trade Date", "Type", "Shares", "Amount Per Share",
            "Amount", "Commission", "Memo", "Source", "Created"
        ])
        for obj in queryset:
            writer.writerow([
                obj.id, obj.user.username, obj.security, obj.trade_date, obj.transaction_type,
                obj.shares, obj.amount_per_share, obj.amount, obj.commission, obj.memo,
                obj.source, obj.created_at
            ])
        return response

    actions = ["export_to_csv"]


# ============================================================================
# IMPORT BATCH ADMIN
# ============================================================================


@admin.register(ImportBatch)
class ImportBatchAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "source_type", "source_filename", "status_badge", "created_at", "row_count")
    list_filter = ("status", "source_type", "created_at")
    search_fields = ("user__username", "source_filename")
    ordering = ("-created_at",)
    inlines = [ImportBatchRowInline]

    fieldsets = (
        (_("Batch Info"), {"fields": ("user", "source_type", "source_filename", "status")}),
        (_("Timestamps"), {"fields": ("created_at", "committed_at")}),
    )
    readonly_fields = ("user", "source_type", "source_filename", "status", "created_at", "committed_at")
    actions = None

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def status_badge(self, obj):
        colors = {"staged": "orange", "committed": "green", "failed": "red"}
        color = colors.get(obj.status, "gray")
        labels = {"staged": gettext("Staged"), "committed": gettext("Committed"), "failed": gettext("Failed")}
        return format_html(
            '<span style="background-color: {}; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>',
            color,
            labels.get(obj.status, obj.status).upper(),
        )
    status_badge.short_description = _("Status")
    status_badge.admin_order_field = "status"

    def row_count(self, obj):
        return obj.rows.count()
    row_count.short_description = _("Row Count")


# ============================================================================
# HOLDING SNAPSHOT ADMIN
# ============================================================================


@admin.register(HoldingSnapshot)
class HoldingSnapshotAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "user",
        "as_of",
        "account_name",
        "symbol",
        "quantity_display",
        "market_value_display",
        "unrealized_return_display",
    )
    list_filter = ("as_of", "symbol", "account_name", "security_type")
    search_fields = ("user__username", "symbol", "account_name", "security_name")
    ordering = ("-as_of", "account_name", "symbol")

    fieldsets = (
        (_("User & Date"), {"fields": ("user", "as_of")}),
        (_("Account Info"), {
            "fields": ("account_name", "account_type", "account_classification", "account_number")
        }),
        (_("Security"), {
            "fields": ("symbol", "exchange", "mic", "security_name", "security_type")
        }),
        (_("Quantities & Pricing"), {
            "fields": ("quantity", "market_price", "market_price_currency")
        }),
        (_("Values"), {
            "fields": ("book_value_cad", "market_value", "market_value_currency", "unrealized_return")
        }),
        (_("Import Info"), {
            "fields": ("source_filename", "imported_at")
        }),
    )
    readonly_fields = ("imported_at",)

    def quantity_display(self, obj):
        return f"{obj.quantity:.8g}"
    quantity_display.short_description = _("Quantity")
    quantity_display.admin_order_field = "quantity"

    def market_value_display(self, obj):
        return format_currency(obj.market_value)
    market_value_display.short_description = _("Market Value")
    market_value_display.admin_order_field = "market_value"

    def unrealized_return_display(self, obj):
        return format_currency(obj.unrealized_return)
    unrealized_return_display.short_description = _("Unrealized Return")
    unrealized_return_display.admin_order_field = "unrealized_return"


# ============================================================================
# NET WORTH HISTORY ADMIN
# ============================================================================


@admin.register(NetWorthHistory)
class NetWorthHistoryAdmin(admin.ModelAdmin):
    list_display = ("user", "entry_date", "amount_display", "created_at")
    list_filter = ("entry_date", "created_at")
    search_fields = ("user__username", "note")
    ordering = ("-entry_date",)

    fieldsets = (
        (_("Entry"), {"fields": ("user", "entry_date", "amount", "note")}),
        (_("Metadata"), {"fields": ("created_at", "updated_at")}),
    )
    readonly_fields = ("created_at", "updated_at")

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"

    @admin.action(description=_("Delete selected net worth entries"))
    def delete_entries(self, request, queryset):
        count = queryset.count()
        queryset.delete()
        message = ngettext(
            "Deleted %(count)d net worth record.",
            "Deleted %(count)d net worth records.",
            count,
        ) % {"count": count}
        self.message_user(request, message)

    actions = ["delete_entries"]


# ============================================================================
# CREDIT CARD TRANSACTION ADMIN
# ============================================================================


@admin.register(CreditCardTransaction)
class CreditCardTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "transaction_date",
        "card_label",
        "merchant_name",
        "merchant_category",
        "amount_display",
        "rewards_display",
        "visibility_badge",
    )
    list_editable = ("card_label",)
    list_filter = ("provider", "transaction_date", "merchant_category", "is_hidden", "card_label")
    search_fields = ("user__username", "merchant_name", "merchant_city", "cardholder_name")
    ordering = ("-transaction_date",)

    fieldsets = (
        (_("User & Card"), {"fields": ("user", "card_last4", "card_label", "cardholder_name", "provider")}),
        (_("Transaction"), {
            "fields": ("transaction_date", "posted_date", "reference_number", "activity_type", "status")
        }),
        (_("Merchant"), {
            "fields": (
                "merchant_name", "merchant_category", "merchant_city", "merchant_region",
                "merchant_country", "merchant_postal"
            )
        }),
        (_("Amount"), {
            "fields": ("amount", "rewards")
        }),
        (_("Visibility"), {
            "fields": ("is_hidden",)
        }),
        (_("Import Info"), {
            "fields": ("source_filename", "imported_at")
        }),
    )
    readonly_fields = ("imported_at",)

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"

    def rewards_display(self, obj):
        return format_currency(obj.rewards) if obj.rewards and obj.rewards > 0 else "—"
    rewards_display.short_description = _("Rewards")
    rewards_display.admin_order_field = "rewards"

    def visibility_badge(self, obj):
        if obj.is_hidden:
            return format_html(
                '<span style="background-color: red; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>', gettext("Hidden"),
            )
        return format_html(
            '<span style="background-color: green; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>', gettext("Visible"),
        )
    visibility_badge.short_description = _("Visibility")

    @admin.action(description=_("Edit card label for selected transactions"))
    def edit_card_label(self, request, queryset):
        if "apply" in request.POST:
            clear_label = request.POST.get("clear_label") == "1"
            new_label = request.POST.get("card_label", "").strip()

            if clear_label:
                count = queryset.update(card_label=None)
                message = ngettext(
                    "Cleared the card label for %(count)d transaction.",
                    "Cleared the card label for %(count)d transactions.",
                    count,
                ) % {"count": count}
                self.message_user(request, message)
                return HttpResponseRedirect(request.get_full_path())
            elif new_label:
                count = queryset.update(card_label=new_label)
                self.message_user(
                    request,
                    ngettext(
                        "Applied the card label “%(label)s” to %(count)d transaction.",
                        "Applied the card label “%(label)s” to %(count)d transactions.",
                        count,
                    ) % {"count": count, "label": new_label},
                )
                return HttpResponseRedirect(request.get_full_path())
            else:
                self.message_user(
                    request,
                    gettext("Enter a card label or select “Clear label”."),
                    level=messages.ERROR,
                )
                return HttpResponseRedirect(request.get_full_path())

        existing_labels = (
            CreditCardTransaction.objects.exclude(card_label__isnull=True)
            .exclude(card_label__exact="")
            .values_list("card_label", flat=True)
            .distinct()
            .order_by("card_label")
        )

        context = {
            **self.admin_site.each_context(request),
            "title": _("Edit Credit Card Label"),
            "queryset": queryset,
            "count": queryset.count(),
            "existing_labels": list(existing_labels),
            "select_across": request.POST.get("select_across") == "1",
            "opts": self.model._meta,
        }
        return render(request, "admin/edit_card_label.html", context)

    @admin.action(description=_("Hide selected transactions"))
    def hide_transactions(self, request, queryset):
        updated = queryset.update(is_hidden=True)
        message = ngettext(
            "%(count)d transaction hidden.",
            "%(count)d transactions hidden.",
            updated,
        ) % {"count": updated}
        self.message_user(request, message)

    @admin.action(description=_("Show selected transactions"))
    def show_transactions(self, request, queryset):
        updated = queryset.update(is_hidden=False)
        message = ngettext(
            "%(count)d transaction shown.",
            "%(count)d transactions shown.",
            updated,
        ) % {"count": updated}
        self.message_user(request, message)

    @admin.action(description=_("Export selected credit card transactions to CSV"))
    def export_to_csv(self, request, queryset):
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = 'attachment; filename="credit_card_transactions.csv"'
        writer = csv.writer(response)
        writer.writerow([
            "User", "Transaction Date", "Posted Date", "Card Label", "Merchant", "Category",
            "Amount", "Rewards", "Status", "Hidden"
        ])
        for obj in queryset:
            writer.writerow([
                obj.user.username, obj.transaction_date, obj.posted_date, obj.card_label,
                obj.merchant_name, obj.merchant_category, obj.amount, obj.rewards,
                obj.status, obj.is_hidden
            ])
        return response

    actions = ["edit_card_label", "hide_transactions", "show_transactions", "export_to_csv"]


# ============================================================================
# CHEQUING TRANSACTION ADMIN
# ============================================================================


@admin.register(ChequingTransaction)
class ChequingTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "transaction_date",
        "account_label",
        "description",
        "category",
        "amount_display",
        "balance_display",
        "visibility_badge",
    )
    list_editable = ("account_label",)
    list_filter = ("account_label", "transaction_date", "category", "is_hidden")
    search_fields = ("user__username", "description", "category", "account_label")
    ordering = ("-transaction_date", "-id")

    fieldsets = (
        (_("User & Account"), {"fields": ("user", "account_label")}),
        (_("Transaction"), {"fields": ("transaction_date", "transaction_code", "description", "category")}),
        (_("Financials"), {"fields": ("amount", "balance", "currency")}),
        (_("Visibility"), {"fields": ("is_hidden",)}),
        (_("Import Info"), {"fields": ("source_filename", "imported_at")}),
    )
    readonly_fields = ("imported_at",)

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"

    def balance_display(self, obj):
        return format_currency(obj.balance)
    balance_display.short_description = _("Balance")
    balance_display.admin_order_field = "balance"

    def visibility_badge(self, obj):
        if obj.is_hidden:
            return format_html(
                '<span style="background-color: red; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>', gettext("Hidden"),
            )
        return format_html(
            '<span style="background-color: green; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>', gettext("Visible"),
        )
    visibility_badge.short_description = _("Visibility")

    @admin.action(description=_("Hide selected chequing transactions"))
    def hide_transactions(self, request, queryset):
        updated = queryset.update(is_hidden=True)
        message = ngettext(
            "%(count)d transaction hidden.",
            "%(count)d transactions hidden.",
            updated,
        ) % {"count": updated}
        self.message_user(request, message)

    @admin.action(description=_("Show selected chequing transactions"))
    def show_transactions(self, request, queryset):
        updated = queryset.update(is_hidden=False)
        message = ngettext(
            "%(count)d transaction shown.",
            "%(count)d transactions shown.",
            updated,
        ) % {"count": updated}
        self.message_user(request, message)

    actions = ["hide_transactions", "show_transactions"]


@admin.register(ChequingAccount)
class ChequingAccountAdmin(admin.ModelAdmin):
    list_display = ("user", "label", "provider", "created_at")
    list_filter = ("provider", "created_at")
    search_fields = ("user__username", "label")
    ordering = ("label",)


@admin.register(CreditCardAccount)
class CreditCardAccountAdmin(admin.ModelAdmin):
    list_display = ("user", "label", "provider", "created_at")
    list_filter = ("provider", "created_at")
    search_fields = ("user__username", "label")
    ordering = ("label",)


# ============================================================================
# APP SETTING ADMIN
# ============================================================================


@admin.register(AppSetting)
class AppSettingAdmin(admin.ModelAdmin):
    list_display = ("user", "key", "value_preview", "updated_at")
    list_filter = ("key", "updated_at")
    search_fields = ("user__username", "key", "value")
    ordering = ("-updated_at",)

    fieldsets = (
        (_("Setting"), {"fields": ("user", "key", "value")}),
        (_("Metadata"), {"fields": ("updated_at",)}),
    )
    readonly_fields = ("updated_at",)

    def value_preview(self, obj):
        preview = obj.value[:50] + "..." if len(obj.value) > 50 else obj.value
        return preview
    value_preview.short_description = _("Value")
    value_preview.admin_order_field = "value"


# ============================================================================
# TFSA ADMIN
# ============================================================================


class RegisteredAccountAdmin(admin.ModelAdmin):
    def has_delete_permission(self, request, obj=None):
        if obj is not None and transfer_rows(obj.contributions.all()).exists():
            return False
        return super().has_delete_permission(request, obj)

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        if obj is not None and transfer_rows(obj.contributions.all()).exists():
            return (*fields, "user")
        return fields


class RegisteredContributionAdmin(admin.ModelAdmin):
    form = RegisteredContributionForm

    def has_change_permission(self, request, obj=None):
        if obj is not None and is_transfer(obj):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if obj is not None and is_transfer(obj):
            return False
        return super().has_delete_permission(request, obj)


@admin.register(TfsaAccount)
class TfsaAccountAdmin(RegisteredAccountAdmin):
    list_display = ("user", "account_name", "account_number", "opening_balance_display", "created_at")
    list_filter = ("created_at",)
    search_fields = ("user__username", "account_name", "account_number")
    ordering = ("-created_at",)
    inlines = [TfsaContributionInline]

    fieldsets = (
        (_("Account Info"), {"fields": ("user", "account_name", "account_number", "opening_balance")}),
        (_("Metadata"), {"fields": ("created_at",)}),
    )
    readonly_fields = ("created_at",)

    def opening_balance_display(self, obj):
        return format_currency(obj.opening_balance)
    opening_balance_display.short_description = _("Opening Balance")
    opening_balance_display.admin_order_field = "opening_balance"


@admin.register(TfsaAnnualLimit)
class TfsaAnnualLimitAdmin(admin.ModelAdmin):
    list_display = ("user", "year", "annual_limit_display", "updated_at")
    list_filter = ("year",)
    search_fields = ("user__username",)
    ordering = ("-year",)

    fieldsets = (
        (_("Limit Info"), {"fields": ("user", "year", "annual_limit")}),
        (_("Metadata"), {"fields": ("created_at", "updated_at")}),
    )
    readonly_fields = ("created_at", "updated_at")

    def annual_limit_display(self, obj):
        return format_currency(obj.annual_limit)
    annual_limit_display.short_description = _("Annual Limit")
    annual_limit_display.admin_order_field = "annual_limit"


@admin.register(TfsaContribution)
class TfsaContributionAdmin(RegisteredContributionAdmin):
    list_display = ("user", "tfsa_account", "contribution_date", "contribution_type", "amount_display", "created_at")
    list_filter = ("contribution_type", "contribution_date")
    search_fields = ("user__username", "tfsa_account__account_name", "memo")
    ordering = ("-contribution_date",)

    fieldsets = (
        (_("Contribution Info"), {
            "fields": ("user", "tfsa_account", "contribution_date", "contribution_type", "amount", "memo")
        }),
        (_("Metadata"), {"fields": ("created_at",)}),
    )
    readonly_fields = ("created_at",)

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"


# ============================================================================
# RRSP ADMIN
# ============================================================================


@admin.register(RrspAccount)
class RrspAccountAdmin(RegisteredAccountAdmin):
    list_display = ("user", "account_name", "account_number", "opening_balance_display", "created_at")
    list_filter = ("created_at",)
    search_fields = ("user__username", "account_name", "account_number")
    ordering = ("-created_at",)
    inlines = [RrspContributionInline]

    fieldsets = (
        (_("Account Info"), {"fields": ("user", "account_name", "account_number", "opening_balance")}),
        (_("Metadata"), {"fields": ("created_at",)}),
    )
    readonly_fields = ("created_at",)

    def opening_balance_display(self, obj):
        return format_currency(obj.opening_balance)
    opening_balance_display.short_description = _("Opening Balance")
    opening_balance_display.admin_order_field = "opening_balance"


@admin.register(RrspAnnualLimit)
class RrspAnnualLimitAdmin(admin.ModelAdmin):
    list_display = ("user", "year", "annual_limit_display", "updated_at")
    list_filter = ("year",)
    search_fields = ("user__username",)
    ordering = ("-year",)

    fieldsets = (
        (_("Limit Info"), {"fields": ("user", "year", "annual_limit")}),
        (_("Metadata"), {"fields": ("created_at", "updated_at")}),
    )
    readonly_fields = ("created_at", "updated_at")

    def annual_limit_display(self, obj):
        return format_currency(obj.annual_limit)
    annual_limit_display.short_description = _("Annual Limit")
    annual_limit_display.admin_order_field = "annual_limit"


@admin.register(RrspContribution)
class RrspContributionAdmin(RegisteredContributionAdmin):
    list_display = (
        "user",
        "rrsp_account",
        "contribution_date",
        "contribution_type",
        "amount_display",
        "unused_badge",
        "created_at",
    )
    list_filter = ("contribution_type", "contribution_date", "is_unused", "deducted_tax_year")
    search_fields = ("user__username", "rrsp_account__account_name", "memo")
    ordering = ("-contribution_date",)

    fieldsets = (
        (_("Contribution Info"), {
            "fields": (
                "user", "rrsp_account", "contribution_date", "contribution_type",
                "amount", "is_unused", "deducted_tax_year", "memo"
            )
        }),
        (_("Metadata"), {"fields": ("created_at",)}),
    )
    readonly_fields = ("created_at",)

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"

    def unused_badge(self, obj):
        if obj.is_unused:
            return format_html(
                '<span style="background-color: blue; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>', gettext("Unused"),
            )
        return "—"
    unused_badge.short_description = _("Status")


# ============================================================================
# FHSA ADMIN
# ============================================================================


@admin.register(FhsaAccount)
class FhsaAccountAdmin(admin.ModelAdmin):
    list_display = ("user", "account_name", "account_number", "opening_balance_display", "created_at")
    list_filter = ("created_at",)
    search_fields = ("user__username", "account_name", "account_number")
    ordering = ("-created_at",)
    inlines = [FhsaContributionInline]

    fieldsets = (
        (_("Account Info"), {"fields": ("user", "account_name", "account_number", "opening_balance")}),
        (_("Metadata"), {"fields": ("created_at",)}),
    )
    readonly_fields = ("created_at",)

    def opening_balance_display(self, obj):
        return format_currency(obj.opening_balance)
    opening_balance_display.short_description = _("Opening Balance")
    opening_balance_display.admin_order_field = "opening_balance"


@admin.register(FhsaContribution)
class FhsaContributionAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "fhsa_account",
        "contribution_date",
        "contribution_type",
        "amount_display",
        "withdrawal_badge",
        "created_at",
    )
    list_filter = ("contribution_type", "contribution_date", "is_qualifying_withdrawal")
    search_fields = ("user__username", "fhsa_account__account_name", "memo")
    ordering = ("-contribution_date",)

    fieldsets = (
        (_("Contribution Info"), {
            "fields": (
                "user", "fhsa_account", "contribution_date", "contribution_type",
                "amount", "is_qualifying_withdrawal", "memo"
            )
        }),
        (_("Metadata"), {"fields": ("created_at",)}),
    )
    readonly_fields = ("created_at",)

    def amount_display(self, obj):
        return format_currency(obj.amount)
    amount_display.short_description = _("Amount")
    amount_display.admin_order_field = "amount"

    def withdrawal_badge(self, obj):
        if obj.is_qualifying_withdrawal:
            return format_html(
                '<span style="background-color: purple; color: white; padding: 3px 8px; border-radius: 3px;">{}</span>', gettext("Withdrawal"),
            )
        return "—"
    withdrawal_badge.short_description = _("Type")
