import { bankCategoryLabel } from "../utils/bankCategories";
import { locale, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo, useRef, useLayoutEffect } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { TransactionPagination } from "../components/TransactionPagination";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { useBankingData } from "../utils/useBankingData";
import { formatMoney, formatAmountInput, formatTransactionCount, transactionNotice } from "../utils/formatters";
import { LedgerFilters, useLedgerFilters } from "../components/LedgerFilters";
import { BankingLedger } from "../components/BankingLedger";
import { Search, Eye, EyeOff, Trash2, Plus, Edit2, PieChart, Settings, Check, X, CreditCard, CircleAlert } from "lucide-react";
import { Bar } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { RankedValues } from "../components/charts/RankedValues";
import { ChartCard } from "../components/charts/ChartCard";

const monthLabel = new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" });

function EditDialog({ title, busy, onDismiss, error, children }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={dialog} className="modal-dialog card-edit" aria-labelledby="card-edit-title"
      onCancel={e => { e.preventDefault(); if (!busy) onDismiss(); }}
      onClick={e => { if (!busy && e.target === dialog.current) onDismiss(); }}>
      <div>
        <h2 id="card-edit-title">{title}</h2>
        {error && <p className="error-banner" role="alert">{error}</p>}
        {children}
      </div>
    </dialog>
  );
}

export function CreditCardView({ onImport }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  const scope = useLedgerFilters("card");
  const { filters, period, reset: handleResetFilters } = scope;
  const selectedCard = scope.values.account;

  // Multi-select
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkCategory, setBulkCategory] = useState("");

  // Single Transaction Edit Modal
  const [editingTx, setEditingTx] = useState(null);
  const [editForm, setEditForm] = useState({
    transaction_date: "",
    merchant_name: "",
    amount: "",
    card_label: "",
    merchant_category: "",
    is_hidden: false,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Batch Transactions Edit Modal
  const [isBatchEditOpen, setIsBatchEditOpen] = useState(false);
  const [batchForm, setBatchForm] = useState({
    card_label: "",
    merchant_category: "",
    merchant_name: "",
    transaction_date: "",
    visibility: "",
  });
  const [savingBatch, setSavingBatch] = useState(false);

  // Modals
  const [isAddCardOpen, setIsAddCardOpen] = useState(false);
  const [newCardForm, setNewCardForm] = useState({ label: "", provider: "rogers_bank" });
  const [isManageCardsOpen, setIsManageCardsOpen] = useState(false);
  const [editingCardLabel, setEditingCardLabel] = useState(null);
  const [renameTargetLabel, setRenameTargetLabel] = useState("");
  const [cardActionLoading, setCardActionLoading] = useState(false);

  const {
    accounts: cards, categories, dashboard, transactions,
    sort, loading, loadingMore, hasMore, readError, transactionError, refreshData, refreshMetadata, loadMore, retryTransactions,
  } = useBankingData(api.creditCard, api.creditCard.getCardsManage, filters);
  useEffect(() => {
    setSelectedIds(new Set());
    setError("");
  }, [filters, sort.index, sort.descending]);

  const refreshTransactions = () => {
    setSelectedIds(new Set());
    setError("");
    refreshData();
  };

  const displayError = error || readError?.message;

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      const list = Array.isArray(transactions) ? transactions : [];
      setSelectedIds(new Set(list.map((t) => t.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleSelectOne = (id) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleToggleHide = async (id, currentHidden) => {
    try {
      await api.creditCard.setHidden(id, !currentHidden);
      setNotice(currentHidden ? translate("Transaction unhidden.") : translate("Transaction hidden."));
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to update visibility."));
    }
  };

  const handleBulkHide = async (hideState) => {
    if (!selectedIds.size) return;
    try {
      const { updated } = await api.creditCard.hideMany(Array.from(selectedIds), hideState);
      setNotice(updated ? transactionNotice(hideState ? "hidden" : "unhidden", updated) : translate("No transactions were updated."), updated ? "success" : "info");
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Bulk hide failed."));
    }
  };

  const handleBulkRecategorize = async () => {
    if (!selectedIds.size || !bulkCategory) return;
    try {
      const result = await api.creditCard.recategorize(Array.from(selectedIds), bulkCategory);
      setNotice(result.updated ? translate('Recategorized {count} to "{category}".', { count: formatTransactionCount(result.updated), category: bankCategoryLabel(result.merchant_category) }) : translate("No transactions were recategorized."), result.updated ? "success" : "info");
      setBulkCategory("");
      refreshTransactions();
      refreshMetadata();
    } catch (err) {
      setError(err.message || translate("Bulk recategorize failed."));
    }
  };

  const handleBulkDelete = async () => {
    if (!selectedIds.size) return;
    if (!window.confirm(selectedIds.size === 1
      ? translate("Delete {count} selected transaction?", { count: selectedIds.size.toLocaleString(locale) })
      : translate("Delete {count} selected transactions?", { count: selectedIds.size.toLocaleString(locale) }))) return;
    try {
      const { deleted } = await api.creditCard.deleteMany(Array.from(selectedIds));
      setNotice(deleted ? transactionNotice("deleted", deleted) : translate("No transactions were deleted."), deleted ? "success" : "info");
      refreshTransactions();
      refreshMetadata();
    } catch (err) {
      setError(err.message || translate("Bulk delete failed."));
    }
  };

  const handleDeleteOne = async (id) => {
    if (!window.confirm(translate("Delete this transaction?"))) return;
    try {
      await api.creditCard.deleteTransaction(id);
      setNotice(translate("Transaction deleted."));
      refreshTransactions();
      refreshMetadata();
    } catch (err) {
      setError(err.message || translate("Failed to delete transaction."));
    }
  };

  const handleOpenEdit = (tx) => {
    setError("");
    setEditingTx(tx);
    setEditForm({
      transaction_date: tx.transaction_date ? tx.transaction_date.slice(0, 10) : "",
      merchant_name: tx.merchant_name || tx.description || "",
      amount: formatAmountInput(tx.amount),
      card_label: tx.card_label || tx.provider || "",
      merchant_category: tx.merchant_category || tx.category || "",
      is_hidden: Boolean(tx.is_hidden),
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingTx) return;
    setSavingEdit(true);
    setError("");
    try {
      const amtVal = parseFloat(editForm.amount);
      if (isNaN(amtVal)) {
        throw new Error(translate("Amount must be a valid number."));
      }
      await api.creditCard.updateTransaction(editingTx.id, {
        transaction_date: editForm.transaction_date,
        merchant_name: editForm.merchant_name,
        amount: amtVal,
        card_label: editForm.card_label,
        merchant_category: editForm.merchant_category,
        is_hidden: editForm.is_hidden,
      });
      setNotice(translate("Transaction saved."));
      setEditingTx(null);
      refreshTransactions();
      refreshMetadata();
    } catch (err) {
      setError(err.message || translate("Failed to update transaction."));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenBatchEdit = () => {
    setError("");
    setBatchForm({
      card_label: "",
      merchant_category: "",
      merchant_name: "",
      transaction_date: "",
      visibility: "",
    });
    setIsBatchEditOpen(true);
  };

  const handleSaveBatchEdit = async (e) => {
    e.preventDefault();
    if (!selectedIds.size) return;
    setSavingBatch(true);
    setError("");
    try {
      const payload = {};
      if (batchForm.card_label.trim()) payload.card_label = batchForm.card_label.trim();
      if (batchForm.merchant_category.trim()) payload.merchant_category = batchForm.merchant_category.trim();
      if (batchForm.merchant_name.trim()) payload.merchant_name = batchForm.merchant_name.trim();
      if (batchForm.transaction_date.trim()) payload.transaction_date = batchForm.transaction_date.trim();
      if (batchForm.visibility === "hidden") payload.is_hidden = true;
      if (batchForm.visibility === "visible") payload.is_hidden = false;

      if (Object.keys(payload).length === 0) {
        throw new Error(translate("Please specify at least one field to update."));
      }

      const { updated } = await api.creditCard.updateMany(Array.from(selectedIds), payload);
      setNotice(updated ? transactionNotice("updated", updated) : translate("No transactions were updated."), updated ? "success" : "info");
      setIsBatchEditOpen(false);
      setSelectedIds(new Set());
      refreshTransactions();
      refreshMetadata();
    } catch (err) {
      setError(err.message || translate("Failed to batch update transactions."));
    } finally {
      setSavingBatch(false);
    }
  };

  const handleCreateCard = async (e) => {
    e.preventDefault();
    if (!newCardForm.label.trim()) return;
    try {
      await api.creditCard.createCard({
        label: newCardForm.label.trim(),
        provider: newCardForm.provider,
      });
      setNotice(translate("Created card \"{label}\".", { label: newCardForm.label }));
      setNewCardForm({ label: "", provider: "rogers_bank" });
      setIsAddCardOpen(false);
      refreshMetadata();
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to create card."));
    }
  };

  const handleDeleteCard = async (label, txCount) => {
    const count = txCount !== undefined ? txCount : 0;
    const confirmMsg = count > 0
      ? translate('Are you sure you want to remove the credit card "{label}" and DELETE its {count} transaction(s)? This action cannot be undone.', { label, count: count.toLocaleString(locale) })
      : translate('Are you sure you want to remove the credit card "{label}"?', { label });
    if (!window.confirm(confirmMsg)) return;

    setCardActionLoading(true);
    setError("");
    setNotice("");
    try {
      await api.creditCard.deleteCard(label);
      if (selectedCard === label) {
        scope.update({ account: "" });
      }
      setNotice(translate("Successfully removed credit card \"{label}\".", { label }));
      refreshMetadata();
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to delete card \"{label}\".", { label }));
    } finally {
      setCardActionLoading(false);
    }
  };

  const handleRenameCard = async (oldLabel) => {
    const trimmed = renameTargetLabel.trim();
    if (!trimmed || trimmed === oldLabel) {
      setEditingCardLabel(null);
      setRenameTargetLabel("");
      return;
    }

    setCardActionLoading(true);
    setError("");
    setNotice("");
    try {
      const res = await api.creditCard.renameCard(oldLabel, trimmed);
      const isMerge = res.merged || (Array.isArray(cards) && cards.some((c) => (c.label || c) === trimmed));
      if (selectedCard === oldLabel) {
        scope.update({ account: trimmed });
      }
      setNotice(isMerge
        ? translate('Merged "{old}" into "{name}". All transactions reassigned.', { old: oldLabel, name: trimmed })
        : translate('Renamed "{old}" to "{name}".', { old: oldLabel, name: trimmed })
      );
      setEditingCardLabel(null);
      setRenameTargetLabel("");
      refreshMetadata();
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to rename card \"{label}\".", { label: oldLabel }));
    } finally {
      setCardActionLoading(false);
    }
  };

  const summary = dashboard?.summary || {};
  const insights = dashboard?.insights || {};
  const totalSpending = Number(summary.total_expenses ?? summary.total_spending ?? dashboard?.total_spending ?? 0);
  const totalRewards = Number(insights.total_rewards ?? dashboard?.total_rewards ?? 0);
  const listedTxCount = scope.values.includePayments ? summary.listed_transactions
    : summary.transactions ?? summary.transaction_count ?? dashboard?.transaction_count;

  // Chart 1: Monthly expenses
  const monthlyChartData = useMemo(() => {
    const list = dashboard?.monthly || [];
    return {
      labels: list.map(m => monthLabel.format(new Date(m.month + "-01T00:00:00Z"))),
      datasets: [
        {
          label: translate("Expenses"),
          data: list.map((m) => Number(m.expenses || 0)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    };
  }, [chartTheme, dashboard?.monthly]);

  const monthlyChartOptions = useMemo(() => {
    return {
      responsive: true,
      color: CHART_COLORS.text,
      borderColor: CHART_COLORS.border,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...commonTooltipOptions,
          callbacks: {
            label: (ctx) => `${translate("Expenses:")} ${formatMoney(ctx.raw)}`,
          },
        },
      },
      scales: {
        x: {
          ...commonScaleOptions,
          grid: { display: false },
        },
        y: {
          ...commonScaleOptions,
          ticks: {
            ...commonScaleOptions.ticks,
            callback: (val) => formatCompactMoney(val),
          },
        },
      },
    };
  }, [chartTheme]);

  const byCategory = (dashboard?.categories || []).map(row => [row.merchant_category, row.amount]);
  const byMerchant = (dashboard?.top_merchants || []).map(row => [row.merchant_name, row.amount]);
  const largest = Math.max(byCategory[0]?.[1] || 0, byMerchant[0]?.[1] || 0);
  const range = { low: 0, total: totalSpending, scale: 100 / (largest || 1) };

  return (
    <div className="banking-view">
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("LIABILITIES & SPENDING")}</p>
          <h1>{translate("Credit cards and spending")}</h1>
        </div>

        <div className="page-actions">
          <ImportButton onClick={onImport && (() => onImport({ cardLabel: selectedCard }))} />
          <button
            type="button"
            className="secondary"
            onClick={() => setIsManageCardsOpen(true)}
            title={translate("Manage, rename, merge, or remove credit cards")}
          >
            <Settings size={15} />
            {translate("Manage Cards")}
          </button>
          <button
            type="button"
            onClick={() => setIsAddCardOpen(true)}
          >
            <Plus size={15} />
            {translate("Add Card")}
          </button>
        </div>
      </div>

      {displayError && !editingTx && !isBatchEditOpen && <div className="error-banner" style={{ marginBottom: "1rem" }}>{displayError}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      <LedgerFilters state={scope} accounts={cards} categories={categories}>
        <dl className="ledger-totals">
          <div>
            <dt>{translate("Total charges")}</dt>
            <dd>{dashboard ? formatMoney(totalSpending) : "—"}</dd>
          </div>
          <div>
            <dt>{translate("Average charge")}</dt>
            <dd>{summary.transactions && insights.avg_transaction != null ? formatMoney(insights.avg_transaction) : "—"}</dd>
          </div>
          <div>
            <dt>{translate("Rewards Earned")}</dt>
            <dd className={totalRewards > 0 ? "text-positive" : ""}>{dashboard ? formatMoney(totalRewards) : "—"}</dd>
          </div>
        </dl>
        <p>{translate("Spending and rewards include charges only. Payments and refunds appear as negative amounts when included.")}</p>
      </LedgerFilters>

      {/* Collapsible Spending Analytics Section */}
      <CollapsibleChartSection
        title={translate("Spending Analytics & Trends")}
        subtitle=""
        defaultOpen={false}
        style={{ marginBottom: "var(--space-4)" }}
        storageKey="finglass_collapse_creditcard_charts"
        chartCount={3}
        icon={PieChart}
      >
        <div className="card-spending">
          <ChartCard title={translate("Monthly Spending Trend")} subtitle={translate("Charges by transaction month")}
            height={210} empty={!monthlyChartData.labels.length}
            emptyMessage={translate("No monthly spend data available for the active filters.")}>
            {monthlyChartData.labels.length > 0 && <Bar data={monthlyChartData} options={monthlyChartOptions} />}
          </ChartCard>
          {byCategory.length > 0 && <div className="ranked-values">
            <RankedValues title={translate("By category")} sorted={byCategory} range={range} label={bankCategoryLabel} />
            <RankedValues title={translate("By merchant")} sorted={byMerchant} range={range} />
          </div>}
        </div>
      </CollapsibleChartSection>

      {/* Transactions Table */}
      <section className="panel ledger-results">
        <div className="ledger-heading">
          <h2 aria-live="polite">{!loading && !transactionError && listedTxCount != null
            ? formatTransactionCount(listedTxCount) : translate("Transactions")}</h2>
          <span>{selectedCard || scope.allAccounts} · {period}</span>
        </div>
        {/* Bulk Action Controls */}
        {selectedIds.size > 0 && (
          <div className="ledger-bulk">
            <span className="status info">{translate("{count} selected", { count: selectedIds.size.toLocaleString(locale) })}</span>
            <button
              type="button"
              className="secondary"
              onClick={handleOpenBatchEdit}
              style={{ padding: "0.45rem 0.8rem", fontSize: "0.82rem" }}
            >
              <Edit2 size={13} /> {translate("Batch Edit")}
            </button>
            <button type="button" className="secondary" onClick={() => handleBulkHide(true)} style={{ padding: "0.45rem 0.8rem", fontSize: "0.82rem" }}>
              <EyeOff size={13} /> {translate("Hide Selected")}
            </button>
            <button type="button" className="secondary" onClick={() => handleBulkHide(false)} style={{ padding: "0.45rem 0.8rem", fontSize: "0.82rem" }}>
              <Eye size={13} /> {translate("Unhide Selected")}
            </button>
            <div className="ledger-bulk-category">
              <select
                aria-label={translate("Choose Category...")}
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                style={{ padding: "0.45rem 0.6rem", fontSize: "0.82rem", width: "auto" }}
              >
                <option value="">{translate("Choose Category...")}</option>
                {(Array.isArray(categories) ? categories : []).map((c) => (
                  <option key={c} value={c}>{bankCategoryLabel(c)}</option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                disabled={!bulkCategory}
                onClick={handleBulkRecategorize}
                style={{ padding: "0.45rem 0.8rem", fontSize: "0.82rem" }}
              >
                {translate("Apply Category")}
              </button>
            </div>
            <button
              type="button"
              className="danger"
              onClick={handleBulkDelete}
              style={{ padding: "0.45rem 0.8rem", fontSize: "0.82rem", marginLeft: "auto" }}
            >
              <Trash2 size={13} /> {translate("Delete Selected")}
            </button>
          </div>
        )}

        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading transactions...")}</div>
        ) : !transactions.length && !transactionError && !filters ? (
          <EmptyState icon={CreditCard}>
            <h3>{translate("No charges to show")}</h3>
            <p>{translate("Include payments and refunds in Filters to see credits, or import a card statement.")}</p>
            <ImportButton onClick={onImport} />
          </EmptyState>
        ) : transactions.length === 0 ? (
          <EmptyState icon={transactionError ? CircleAlert : Search}>
            <h3>{transactionError ? translate("Transactions unavailable") : translate("No matching transactions")}</h3>
            {!transactionError && <p>{translate("Try resetting the filters to see more transactions.")}</p>}
            <button type="button" className="secondary" onClick={transactionError ? refreshTransactions : handleResetFilters}>
              {transactionError ? translate("Reload transactions") : translate("Reset filters")}
            </button>
          </EmptyState>
        ) : (
          <BankingLedger sort={sort} card rows={transactions} selectedIds={selectedIds} onSelectAll={handleSelectAll}
            onSelect={toggleSelectOne} onHide={handleToggleHide} onDelete={handleDeleteOne} onEdit={handleOpenEdit} />
        )}

        {transactions.length > 0 && (transactionError || (hasMore && (listedTxCount == null || transactions.length < listedTxCount))) && (
          <TransactionPagination
            loading={loadingMore}
            error={transactionError}
            onLoadMore={loadMore}
            onRetry={retryTransactions}
          />
        )}
      </section>

      {/* Add Card Modal */}
      {isAddCardOpen && (
        <div className="modal-overlay" onClick={() => setIsAddCardOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("NEW CREDIT CARD")}</p>
            <h2>{translate("Add Card")}</h2>
            <form onSubmit={handleCreateCard} className="stack">
              <label>
                <span>{translate("Card Provider")}</span>
                <select
                  value={newCardForm.provider}
                  onChange={(e) => setNewCardForm({ ...newCardForm, provider: e.target.value })}
                >
                  <option value="rogers_bank">{translate("Rogers Bank")}</option>
                  <option value="wealthsimple">{translate("Wealthsimple")}</option>
                </select>
              </label>

              <label>
                <span>{translate("Card Label")}</span>
                <input
                  type="text"
                  required
                  placeholder={translate("e.g. Rogers Red World Elite")}
                  value={newCardForm.label}
                  onChange={(e) => setNewCardForm({ ...newCardForm, label: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsAddCardOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Create Card")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Transaction Modal */}
      {editingTx && (
        <EditDialog title={translate("Edit transaction")} busy={savingEdit}
          error={error} onDismiss={() => setEditingTx(null)}>

            <form onSubmit={handleSaveEdit} className="stack">
              <label>
                <span>{translate("Transaction Date")}</span>
                <input
                  type="date"
                  required
                  value={editForm.transaction_date}
                  onChange={(e) => setEditForm({ ...editForm, transaction_date: e.target.value })}
                />
              </label>

              <label>
                <span>{translate("Merchant / Payee Name")}</span>
                <input
                  type="text"
                  required
                  placeholder={translate("e.g. Costco Wholesale")}
                  value={editForm.merchant_name}
                  onChange={(e) => setEditForm({ ...editForm, merchant_name: e.target.value })}
                />
              </label>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Amount ($ CAD)")}</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editForm.amount}
                    onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Credit Card")}</span>
                  <input
                    type="text"
                    list="edit-card-options"
                    placeholder={translate("Select or enter card label...")}
                    value={editForm.card_label}
                    onChange={(e) => setEditForm({ ...editForm, card_label: e.target.value })}
                  />
                  <datalist id="edit-card-options">
                    {(Array.isArray(cards) ? cards : []).map((c, idx) => {
                      const label = c.label || c.name || c;
                      return <option key={c.id || label || idx} value={label} />;
                    })}
                  </datalist>
                </label>
              </div>

              <label>
                <span>{translate("Merchant Category")}</span>
                <input
                  type="text"
                  list="edit-category-options"
                  placeholder={translate("Select or enter category...")}
                  value={editForm.merchant_category}
                  onChange={(e) => setEditForm({ ...editForm, merchant_category: e.target.value })}
                />
                <datalist id="edit-category-options">
                  {(Array.isArray(categories) ? categories : []).map((cat) => (
                    <option key={cat} value={cat} label={bankCategoryLabel(cat)} />
                  ))}
                </datalist>
              </label>

              <label className="checkbox-label" style={{ marginTop: "0.25rem" }}>
                <input
                  type="checkbox"
                  checked={editForm.is_hidden}
                  onChange={(e) => setEditForm({ ...editForm, is_hidden: e.target.checked })}
                />
                <span>{translate("Hide transaction from spending summaries & charts")}</span>
              </label>

              <div className="modal-footer">
                <button
                  type="button"
                  className="secondary"
                  disabled={savingEdit}
                  onClick={() => setEditingTx(null)}
                >
                  {translate("Cancel")}
                </button>
                <button type="submit" disabled={savingEdit}>
                  {savingEdit ? translate("Saving...") : translate("Save Changes")}
                </button>
              </div>
            </form>
        </EditDialog>
      )}

      {/* Batch Edit Transactions Modal */}
      {isBatchEditOpen && (
        <EditDialog title={translate("Batch Edit ({count} selected)", { count: selectedIds.size.toLocaleString(locale) })} busy={savingBatch}
          error={error} onDismiss={() => setIsBatchEditOpen(false)}>
            <p className="fine" style={{ marginBottom: "1.25rem" }}>
              {translate("Changes apply to all selected transactions. Leave a field blank or choose “(No change)” to keep its current value.")}
            </p>

            <form onSubmit={handleSaveBatchEdit} className="stack">
              <label>
                <span>{translate("Reassign Credit Card")}</span>
                <input
                  type="text"
                  list="batch-card-options"
                  placeholder={translate("(No change) or select/type card...")}
                  value={batchForm.card_label}
                  onChange={(e) => setBatchForm({ ...batchForm, card_label: e.target.value })}
                />
                <datalist id="batch-card-options">
                  {(Array.isArray(cards) ? cards : []).map((c, idx) => {
                    const label = c.label || c.name || c;
                    return <option key={c.id || label || idx} value={label} />;
                  })}
                </datalist>
              </label>

              <label>
                <span>{translate("Change Category")}</span>
                <input
                  type="text"
                  list="batch-category-options"
                  placeholder={translate("(No change) or select/type category...")}
                  value={batchForm.merchant_category}
                  onChange={(e) => setBatchForm({ ...batchForm, merchant_category: e.target.value })}
                />
                <datalist id="batch-category-options">
                  {(Array.isArray(categories) ? categories : []).map((cat) => (
                    <option key={cat} value={cat} label={bankCategoryLabel(cat)} />
                  ))}
                </datalist>
              </label>

              <label>
                <span>{translate("Rename Merchant / Payee")}</span>
                <input
                  type="text"
                  placeholder={translate("(No change) or enter common payee name...")}
                  value={batchForm.merchant_name}
                  onChange={(e) => setBatchForm({ ...batchForm, merchant_name: e.target.value })}
                />
              </label>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Set Transaction Date")}</span>
                  <input
                    type="date"
                    value={batchForm.transaction_date}
                    onChange={(e) => setBatchForm({ ...batchForm, transaction_date: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Visibility Status")}</span>
                  <select
                    value={batchForm.visibility}
                    onChange={(e) => setBatchForm({ ...batchForm, visibility: e.target.value })}
                  >
                    <option value="">{translate("(No change)")}</option>
                    <option value="hidden">{translate("Hide Transactions")}</option>
                    <option value="visible">{translate("Unhide Transactions")}</option>
                  </select>
                </label>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="secondary"
                  disabled={savingBatch}
                  onClick={() => setIsBatchEditOpen(false)}
                >
                  {translate("Cancel")}
                </button>
                <button type="submit" disabled={savingBatch}>
                  {savingBatch ? translate("Applying...") : translate("Apply to {transactions}", { transactions: formatTransactionCount(selectedIds.size) })}
                </button>
              </div>
            </form>
        </EditDialog>
      )}

      {/* Manage Cards Modal */}
      {isManageCardsOpen && (
        <div className="modal-overlay" onClick={() => { setIsManageCardsOpen(false); setEditingCardLabel(null); }}>
          <div className="modal-dialog" style={{ maxWidth: "560px", width: "95%" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.25rem" }}>
              <p className="eyebrow" style={{ margin: 0 }}>{translate("CREDIT CARDS")}</p>
              <button
                type="button"
                className="link"
                style={{ padding: "0.2rem", color: "var(--text-quiet)" }}
                onClick={() => { setIsManageCardsOpen(false); setEditingCardLabel(null); }}
              >
                <X size={18} />
              </button>
            </div>
            <h2>{translate("Manage Credit Cards")}</h2>
            <p className="fine" style={{ marginBottom: "1.25rem" }}>
              {translate("Rename, merge, or delete your credit cards. Deleting a card removes its label and all associated transactions.")}
            </p>

            <div className="stack" style={{ gap: "0.75rem", marginBottom: "1.5rem", maxHeight: "360px", overflowY: "auto" }}>
              {(Array.isArray(cards) && cards.length > 0) ? (
                cards.map((c, idx) => {
                  const label = c.label || c.name || c;
                  const txCount = c.transactions !== undefined ? c.transactions : 0;
                  const providerRaw = c.provider || "";
                  const providerDisplay = providerRaw === "rogers_bank" ? translate("Rogers Bank") : providerRaw === "wealthsimple" ? "Wealthsimple" : providerRaw;
                  const isEditing = editingCardLabel === label;

                  return (
                    <div
                      key={c.id || label || idx}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "0.85rem 1rem",
                        background: "var(--bg-card)",
                        border: "1px solid var(--border-panel)",
                        borderRadius: "8px",
                        gap: "0.75rem",
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: "flex", gap: "0.5rem", flex: 1, alignItems: "center", flexWrap: "wrap" }}>
                          <input
                            type="text"
                            value={renameTargetLabel}
                            onChange={(e) => setRenameTargetLabel(e.target.value)}
                            placeholder={translate("New name or existing card to merge")}
                            style={{ flex: 1, minWidth: "180px", padding: "0.45rem 0.65rem", fontSize: "0.88rem" }}
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleRenameCard(label);
                              if (e.key === "Escape") setEditingCardLabel(null);
                            }}
                          />
                          <button
                            type="button"
                            disabled={cardActionLoading || !renameTargetLabel.trim()}
                            onClick={() => handleRenameCard(label)}
                            style={{ padding: "0.45rem 0.75rem", fontSize: "0.82rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                          >
                            <Check size={14} /> {translate("Save")}
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setEditingCardLabel(null)}
                            style={{ padding: "0.45rem 0.75rem", fontSize: "0.82rem" }}
                          >
                            {translate("Cancel")}
                          </button>
                        </div>
                      ) : (
                        <>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{label}</div>
                            <span className="fine" style={{ fontSize: "0.78rem", color: "var(--text-quiet)" }}>
                              {providerDisplay ? `${providerDisplay} • ` : ""}{formatTransactionCount(txCount)}
                            </span>
                          </div>

                          <div style={{ display: "flex", gap: "0.4rem" }}>
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: "0.35rem 0.65rem", fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                              onClick={() => {
                                setEditingCardLabel(label);
                                setRenameTargetLabel(label);
                              }}
                              title={translate("Rename or merge into another card")}
                            >
                              <Edit2 size={13} /> {translate("Rename / Merge")}
                            </button>
                            <button
                              type="button"
                              className="destructive"
                              style={{ padding: "0.35rem 0.65rem", fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                              disabled={cardActionLoading}
                              onClick={() => handleDeleteCard(label, txCount)}
                              title={translate("Delete card and all its transactions")}
                            >
                              <Trash2 size={13} /> {translate("Delete")}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="fine" style={{ fontStyle: "italic" }}>{translate("No credit cards found.")}</p>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--border-panel)", paddingTop: "1rem" }}>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setIsManageCardsOpen(false);
                  setIsAddCardOpen(true);
                }}
              >
                <Plus size={14} /> {translate("Add New Card")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsManageCardsOpen(false);
                  setEditingCardLabel(null);
                }}
              >
                {translate("Done")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
