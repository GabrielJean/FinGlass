import { bankCategoryLabel } from "../utils/bankCategories";
import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { TransactionPagination } from "../components/TransactionPagination";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { useBankingData } from "../utils/useBankingData";
import { formatMoney, formatDate, formatAmountInput, formatTransactionCount, transactionNotice } from "../utils/formatters";
import { QUICK_DATE_RANGES, computeQuickDateRange } from "../utils/dateFilters";
import { Search, Eye, EyeOff, Trash2, Plus, Edit2, RotateCcw, PieChart, Settings, Check, X, CreditCard, CircleAlert } from "lucide-react";
import { Bar, Doughnut } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";

export function CreditCardView({ onImport }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, CHART_PALETTE, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  // Date & Filter state
  const [quickDateRange, setQuickDateRange] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedCard, setSelectedCard] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [includeHidden, setIncludeHidden] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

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

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const params = new URLSearchParams();
  if (startDate) params.set("start_date", startDate);
  if (endDate) params.set("end_date", endDate);
  if (selectedCard) params.set("card_label", selectedCard);
  if (selectedCategory) params.set("category", selectedCategory);
  if (debouncedSearch.trim()) {
    params.set("search", debouncedSearch.trim());
    params.set("merchant", debouncedSearch.trim());
  }
  if (includeHidden) params.set("include_hidden", "1");
  const filters = params.toString();
  const {
    accounts: cards, categories, dashboard, transactions,
    loading, loadingMore, hasMore, readError, transactionError, refreshData, refreshMetadata, loadMore, retryTransactions,
  } = useBankingData(api.creditCard, api.creditCard.getCardsManage, filters);
  useEffect(() => {
    setSelectedIds(new Set());
    setError("");
  }, [filters]);

  const refreshTransactions = () => {
    setSelectedIds(new Set());
    setError("");
    refreshData();
  };

  const displayError = error || readError?.message;

  const handleQuickDateSelect = (rangeId) => {
    setQuickDateRange(rangeId);
    const { startDate: s, endDate: e } = computeQuickDateRange(rangeId);
    setStartDate(s);
    setEndDate(e);
  };

  const handleCustomStartDateChange = (e) => {
    setStartDate(e.target.value);
    setQuickDateRange("");
  };

  const handleCustomEndDateChange = (e) => {
    setEndDate(e.target.value);
    setQuickDateRange("");
  };

  const handleResetFilters = () => {
    setQuickDateRange("all");
    setStartDate("");
    setEndDate("");
    setSelectedCard("");
    setSelectedCategory("");
    setSearchQuery("");
    setDebouncedSearch("");
    setIncludeHidden(false);
  };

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
        setSelectedCard("");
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
        setSelectedCard(trimmed);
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
  const listedTxCount = summary.transactions ?? summary.transaction_count ?? dashboard?.transaction_count;
  const totalTxCount = listedTxCount ?? transactions.length;

  // Chart 1: Monthly expenses
  const monthlyChartData = useMemo(() => {
    const list = dashboard?.monthly || [];
    return {
      labels: list.map((m) => m.month),
      datasets: [
        {
          label: translate("Expenses"),
          data: list.map((m) => Number(m.expenses || 0)),
          backgroundColor: CHART_COLORS.negativeFill,
          borderColor: CHART_COLORS.negative,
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

  // Chart 2: Category breakdown
  const categoryChartData = useMemo(() => {
    const rawCategories = dashboard?.categories || [];
    if (!rawCategories.length) return null;

    const sortedCats = [...rawCategories].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
    const topCats = sortedCats.slice(0, 7);
    const otherAmount = sortedCats.slice(7).reduce((sum, c) => sum + Number(c.amount || 0), 0);

    const labels = topCats.map((c) => bankCategoryLabel(c.merchant_category) || translate("Uncategorized"));
    const data = topCats.map((c) => Number(c.amount || 0));

    if (otherAmount > 0) {
      labels.push(translate("Other Categories"));
      data.push(otherAmount);
    }

    return {
      labels,
      datasets: [
        {
          data,
          backgroundColor: CHART_PALETTE.slice(0, labels.length),
          borderColor: "transparent",
          borderWidth: 0,
          spacing: 3,
        },
      ],
    };
  }, [chartTheme, dashboard?.categories]);

  const categoryChartOptions = useMemo(() => {
    const total = (dashboard?.categories || []).reduce((sum, c) => sum + Number(c.amount || 0), 0);
    return {
      responsive: true,
      color: CHART_COLORS.text,
      borderColor: CHART_COLORS.border,
      maintainAspectRatio: false,
      cutout: "68%",
      plugins: {
        legend: {
          position: "right",
          labels: {
            boxWidth: 10,
            boxHeight: 10,
            usePointStyle: true,
            color: CHART_COLORS.text,
            font: { size: 11 },
            padding: 8,
          },
        },
        tooltip: {
          ...commonTooltipOptions,
          callbacks: {
            label: (ctx) => {
              const val = Number(ctx.raw || 0);
              const pct = total > 0 ? formatFixed((val / total) * 100, 1) : formatFixed(0, 1);
              return `${ctx.label}: ${formatMoney(val)} (${pct}%)`;
            },
          },
        },
      },
    };
  }, [chartTheme, dashboard?.categories]);

  // Chart 3: Top Merchants
  const merchantChartData = useMemo(() => {
    const rawMerchants = dashboard?.top_merchants || dashboard?.merchants || [];
    if (!rawMerchants.length) return null;

    const topMerchants = [...rawMerchants]
      .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0))
      .slice(0, 7);

    return {
      labels: topMerchants.map((m) => m.merchant_name || translate("Unknown")),
      datasets: [
        {
          label: translate("Spend"),
          data: topMerchants.map((m) => Number(m.amount || 0)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.5,
          borderRadius: 5,
        },
      ],
    };
  }, [chartTheme, dashboard?.top_merchants, dashboard?.merchants]);

  const merchantChartOptions = useMemo(() => {
    return {
      indexAxis: "y",
      responsive: true,
      color: CHART_COLORS.text,
      borderColor: CHART_COLORS.border,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...commonTooltipOptions,
          callbacks: {
            label: (ctx) => `${translate("Spend:")} ${formatMoney(ctx.raw)}`,
          },
        },
      },
      scales: {
        y: {
          ...commonScaleOptions,
          grid: { display: false },
        },
        x: {
          ...commonScaleOptions,
          ticks: {
            ...commonScaleOptions.ticks,
            callback: (val) => formatCompactMoney(val),
          },
        },
      },
    };
  }, [chartTheme]);

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("LIABILITIES & SPENDING")}</p>
          <h1>{translate("Credit Card Tracker")}</h1>
          <p>{translate("Credit & spend card tracking, merchant categories, and cash back rewards.")}</p>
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

      {displayError && <div className="error-banner" style={{ marginBottom: "1rem" }}>{displayError}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">💳</div>
        <div>
          <h4 className="friendly-explainer-title">{translate("Credit Card & Expense Overview")}</h4>
          <p className="friendly-explainer-text">
            {translate("Track all your card statements, store purchases, and cash back rewards in one place. By watching your top merchants and monthly trends, you can easily spot subscription leaks and keep your budget lean without any guesswork!")}
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{translate("Period Spending")}</span>
          <span className="kpi-val text-negative">
            {formatMoney(totalSpending)}
          </span>
          <span className="kpi-sub">{translate("Total posted charges")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Rewards Earned")}</span>
          <span className="kpi-val text-positive">
            {formatMoney(totalRewards)}
          </span>
          <span className="kpi-sub">{translate("Cash back / loyalty points")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Transactions")}</span>
          <span className="kpi-val">{totalTxCount.toLocaleString(locale)}</span>
          <span className="kpi-sub">{translate("In selected filter")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Cards Tracked")}</span>
          <span className="kpi-val">{(cards.length || 1).toLocaleString(locale)}</span>
          <span className="kpi-sub">{translate("Active payment instruments")}</span>
        </div>
      </section>

      {/* Filter and Bulk Bar */}
      <section className="panel" style={{ padding: "1.1rem 1.25rem", marginBottom: "1.25rem" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          {/* Quick Date Presets & Reset Button */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
            <div className="quick-date-row">
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginRight: "0.25rem", fontWeight: 600 }}>{translate("Period:")}</span>
              {QUICK_DATE_RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`pill-btn ${quickDateRange === r.id ? "active" : ""}`}
                  onClick={() => handleQuickDateSelect(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn-reset-filters"
              onClick={handleResetFilters}
              title={translate("Reset all filters")}
            >
              <RotateCcw size={13} /> {translate("Reset Filters")}
            </button>
          </div>

          {/* Date Pickers, Selects, Search, and Show Hidden */}
          <div className="filter-bar" style={{ marginBottom: 0, gap: "0.65rem" }}>
            <div className="filter-group">
              <div className="date-filter-group">
                <span>{translate("From")}</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={handleCustomStartDateChange}
                  aria-label={translate("From date")}
                />
                <span>{translate("To")}</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={handleCustomEndDateChange}
                  aria-label={translate("To date")}
                />
              </div>

              <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                <select
                  value={selectedCard}
                  onChange={(e) => {
                    if (e.target.value === "__manage__") {
                      setIsManageCardsOpen(true);
                    } else {
                      setSelectedCard(e.target.value);
                    }
                  }}
                >
                  <option value="">{translate("All Credit Cards")}</option>
                  {(Array.isArray(cards) ? cards : []).map((c, idx) => {
                    const label = c.label || c.name || c;
                    const count = c.transactions !== undefined ? c.transactions : null;
                    return (
                      <option key={c.id || label || idx} value={label}>
                        {label} {count !== null ? `(${count})` : ""}
                      </option>
                    );
                  })}
                  <option value="__manage__">{translate("⚙️ Manage / Remove Cards...")}</option>
                </select>
                <button
                  type="button"
                  className="secondary icon-only"
                  style={{ padding: "0.55rem", borderRadius: "8px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                  title={translate("Manage, rename, merge, or remove credit cards")}
                  onClick={() => setIsManageCardsOpen(true)}
                >
                  <Settings size={14} />
                </button>
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
              >
                <option value="">{translate("All Categories")}</option>
                {(Array.isArray(categories) ? categories : []).map((c) => (
                  <option key={c} value={c}>{bankCategoryLabel(c)}</option>
                ))}
              </select>

              <label className="checkbox-label" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={includeHidden}
                  onChange={(e) => setIncludeHidden(e.target.checked)}
                />
                {translate("Show Hidden")}
              </label>
            </div>

            <div className="search-input-wrap">
              <Search size={15} />
              <input
                type="text"
                placeholder={translate("Search merchant...")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Bulk Action Controls */}
        {selectedIds.size > 0 && (
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", marginTop: "1rem", paddingTop: "0.8rem", borderTop: "1px solid var(--border-dim)", flexWrap: "wrap" }}>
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
            <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
              <select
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
      </section>

      {/* Collapsible Spending Analytics Section */}
      <CollapsibleChartSection
        title={translate("Spending Analytics & Trends")}
        subtitle={translate("Monthly outflow velocity, category breakdown, and top merchants")}
        storageKey="finglass_collapse_creditcard_charts"
        chartCount={3}
        icon={PieChart}
      >
        <div className="chart-grid">
          <ChartCard
            title={translate("Monthly Spending Trend")}
            subtitle={translate("Posted expenses per billing month")}
            height={260}
            empty={!monthlyChartData.labels.length}
            emptyMessage={translate("No monthly spend data available for the active filters.")}
          >
            {monthlyChartData.labels.length > 0 && (
              <Bar data={monthlyChartData} options={monthlyChartOptions} />
            )}
          </ChartCard>

          <ChartCard
            title={translate("Top Spending Categories")}
            subtitle={translate("Outflow distributed by merchant classification")}
            height={260}
            empty={!categoryChartData}
            emptyMessage={translate("No categorized transactions available.")}
          >
            {categoryChartData && (
              <Doughnut data={categoryChartData} options={categoryChartOptions} />
            )}
          </ChartCard>

          <ChartCard
            title={translate("Top Merchants by Outflow")}
            subtitle={translate("Largest spend destinations")}
            height={260}
            empty={!merchantChartData}
            emptyMessage={translate("No merchant spend data available.")}
          >
            {merchantChartData && (
              <Bar data={merchantChartData} options={merchantChartOptions} />
            )}
          </ChartCard>
        </div>
      </CollapsibleChartSection>

      {/* Transactions Table */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading transactions...")}</div>
        ) : !transactions.length && !transactionError && !filters ? (
          <EmptyState icon={CreditCard}>
            <h3>{translate("No credit card transactions yet")}</h3>
            <p>{translate("Import a statement to see purchases and spending categories.")}</p>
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
          <div className="table-wrap banking-transactions" tabIndex={0} role="region" aria-label={translate("Credit card transactions")}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: "35px", textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={selectedIds.size === transactions.length && transactions.length > 0}
                      onChange={handleSelectAll}
                    />
                  </th>
                  <th>{translate("Date")}</th>
                  <th>{translate("Merchant")}</th>
                  <th>{translate("Category")}</th>
                  <th>{translate("Card")}</th>
                  <th className="num">{translate("Amount")}</th>
                  <th style={{ textAlign: "center" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(transactions) ? transactions : []).map((t) => {
                  const amt = Number(t.amount || 0);
                  const isSelected = selectedIds.has(t.id);

                  return (
                    <tr key={t.id} style={{ opacity: t.is_hidden ? 0.45 : 1, background: isSelected ? "var(--bg-selected)" : undefined }}>
                      <td style={{ textAlign: "center" }}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(t.id)}
                        />
                      </td>
                      <td className="mono">{formatDate(t.transaction_date)}</td>
                      <td>
                        <strong>{t.merchant_name || t.description || "-"}</strong>
                        {t.is_hidden && <span className="fine" style={{ marginLeft: 6 }}>{translate("(hidden)")}</span>}
                      </td>
                      <td>
                        <span className="status info">{bankCategoryLabel(t.merchant_category || t.category) || translate("Uncategorized")}</span>
                      </td>
                      <td>{t.card_label || t.provider || translate("Card")}</td>
                      <td className="num font-bold text-negative">
                        {formatMoney(amt)}
                      </td>
                      <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          className="link"
                          onClick={() => handleOpenEdit(t)}
                          title={translate("Edit transaction")}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          className="link"
                          onClick={() => handleToggleHide(t.id, t.is_hidden)}
                          title={t.is_hidden ? translate("Unhide transaction") : translate("Hide transaction")}
                        >
                          {t.is_hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                        <button
                          type="button"
                          className="link destructive"
                          onClick={() => handleDeleteOne(t.id)}
                          title={translate("Delete transaction")}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
        <div className="modal-overlay" onClick={() => !savingEdit && setEditingTx(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("EDIT TRANSACTION")}</p>
            <h2>{translate("Edit Transaction #")}{editingTx.id}</h2>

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
          </div>
        </div>
      )}

      {/* Batch Edit Transactions Modal */}
      {isBatchEditOpen && (
        <div className="modal-overlay" onClick={() => !savingBatch && setIsBatchEditOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("BULK ACTION")}</p>
            <h2>{translate("Batch Edit ({count} selected)", { count: selectedIds.size.toLocaleString(locale) })}</h2>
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
          </div>
        </div>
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
