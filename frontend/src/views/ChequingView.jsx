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
import { formatMoney, formatDate, formatTransactionCount, transactionNotice } from "../utils/formatters";
import { QUICK_DATE_RANGES, computeQuickDateRange } from "../utils/dateFilters";
import { Search, Eye, EyeOff, Trash2, Plus, RotateCcw, Wallet, Settings, Edit2, Check, X, CircleAlert } from "lucide-react";
import { Bar, Doughnut } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";

export function ChequingView({ onImport }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, CHART_PALETTE, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  // Date & Filter state
  const [quickDateRange, setQuickDateRange] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [direction, setDirection] = useState("");
  const [includeHidden, setIncludeHidden] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Multi-select
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkCategory, setBulkCategory] = useState("");

  // Modals
  const [isAddAccountOpen, setIsAddAccountOpen] = useState(false);
  const [newAccountLabel, setNewAccountLabel] = useState("");
  const [isManageAccountsOpen, setIsManageAccountsOpen] = useState(false);
  const [editingAccountLabel, setEditingAccountLabel] = useState(null);
  const [renameTargetLabel, setRenameTargetLabel] = useState("");
  const [accountActionLoading, setAccountActionLoading] = useState(false);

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
  if (selectedAccount) params.set("account_label", selectedAccount);
  if (selectedCategory) params.set("category", selectedCategory);
  if (direction) params.set("direction", direction);
  if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
  if (includeHidden) params.set("include_hidden", "1");
  const filters = params.toString();
  const {
    accounts, categories, dashboard, transactions,
    loading, loadingMore, hasMore, readError, transactionError, refreshData, refreshMetadata, loadMore, retryTransactions,
  } = useBankingData(api.chequing, api.chequing.getAccounts, filters);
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
    setSelectedAccount("");
    setSelectedCategory("");
    setDirection("");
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
      await api.chequing.setHidden(id, !currentHidden);
      setNotice(currentHidden ? translate("Transaction unhidden.") : translate("Transaction hidden."));
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to update visibility."));
    }
  };

  const handleBulkHide = async (hideState) => {
    if (!selectedIds.size) return;
    try {
      const { updated } = await api.chequing.hideMany(Array.from(selectedIds), hideState);
      setNotice(updated ? transactionNotice(hideState ? "hidden" : "unhidden", updated) : translate("No transactions were updated."), updated ? "success" : "info");
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Bulk hide failed."));
    }
  };

  const handleBulkRecategorize = async () => {
    if (!selectedIds.size || !bulkCategory) return;
    try {
      const result = await api.chequing.recategorize(Array.from(selectedIds), bulkCategory);
      setNotice(result.updated ? translate('Recategorized {count} to "{category}".', { count: formatTransactionCount(result.updated), category: bankCategoryLabel(result.category) }) : translate("No transactions were recategorized."), result.updated ? "success" : "info");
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
      const { deleted } = await api.chequing.deleteMany(Array.from(selectedIds));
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
      await api.chequing.deleteTransaction(id);
      setNotice(translate("Transaction deleted."));
      refreshTransactions();
      refreshMetadata();
    } catch (err) {
      setError(err.message || translate("Failed to delete transaction."));
    }
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    if (!newAccountLabel.trim()) return;
    try {
      await api.chequing.createAccount({ label: newAccountLabel.trim(), provider: "Wealthsimple" });
      setNotice(translate("Created account \"{label}\".", { label: newAccountLabel }));
      setNewAccountLabel("");
      setIsAddAccountOpen(false);
      refreshMetadata();
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to create account."));
    }
  };

  const handleDeleteAccount = async (label, txCount) => {
    const count = txCount !== undefined ? txCount : 0;
    const confirmMsg = count > 0
      ? translate('Are you sure you want to remove the chequing account "{label}" and DELETE its {count} transaction(s)? This action cannot be undone.', { label, count: count.toLocaleString(locale) })
      : translate('Are you sure you want to remove the chequing account "{label}"?', { label });
    if (!window.confirm(confirmMsg)) return;

    setAccountActionLoading(true);
    setError("");
    setNotice("");
    try {
      await api.chequing.deleteAccount(label);
      if (selectedAccount === label) {
        setSelectedAccount("");
      }
      setNotice(translate("Successfully removed chequing account \"{label}\".", { label }));
      refreshMetadata();
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to delete account \"{label}\".", { label }));
    } finally {
      setAccountActionLoading(false);
    }
  };

  const handleRenameAccount = async (oldLabel) => {
    const trimmed = renameTargetLabel.trim();
    if (!trimmed || trimmed === oldLabel) {
      setEditingAccountLabel(null);
      setRenameTargetLabel("");
      return;
    }

    setAccountActionLoading(true);
    setError("");
    setNotice("");
    try {
      const res = await api.chequing.renameAccount(oldLabel, trimmed);
      const isMerge = res.merged || (Array.isArray(accounts) && accounts.some((a) => (a.label || a) === trimmed));
      if (selectedAccount === oldLabel) {
        setSelectedAccount(trimmed);
      }
      setNotice(isMerge
        ? translate('Merged "{old}" into "{name}". All transactions reassigned.', { old: oldLabel, name: trimmed })
        : translate('Renamed "{old}" to "{name}".', { old: oldLabel, name: trimmed })
      );
      setEditingAccountLabel(null);
      setRenameTargetLabel("");
      refreshMetadata();
      refreshTransactions();
    } catch (err) {
      setError(err.message || translate("Failed to rename account \"{label}\".", { label: oldLabel }));
    } finally {
      setAccountActionLoading(false);
    }
  };

  const summary = dashboard?.summary || {};
  const moneyIn = Number(summary.total_in ?? summary.money_in ?? 0);
  const moneyOut = Number(summary.total_out ?? summary.money_out ?? 0);
  const netFlow = Number(summary.net_flow ?? (moneyIn - moneyOut));
  const listedTxCount = summary.listed_transactions ?? summary.transactions ?? summary.transaction_count;
  const txCount = summary.transactions ?? summary.transaction_count ?? transactions.length;

  // Chart 1: Monthly Cash Flow (In, Out, Savings)
  const monthlyFlowChartData = useMemo(() => {
    const list = dashboard?.monthly || [];
    return {
      labels: list.map((m) => m.month),
      datasets: [
        {
          label: translate("Money In"),
          data: list.map((m) => Number(m.in || 0)),
          backgroundColor: CHART_COLORS.positiveFill,
          borderColor: CHART_COLORS.positive,
          borderWidth: 1.2,
          borderRadius: 5,
        },
        {
          label: translate("Money Out"),
          data: list.map((m) => Number(m.out || 0)),
          backgroundColor: CHART_COLORS.negativeFill,
          borderColor: CHART_COLORS.negative,
          borderWidth: 1.2,
          borderRadius: 5,
        },
        {
          label: translate("Saving Money"),
          data: list.map((m) => Number(m.internal_out || 0)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.2,
          borderRadius: 5,
        },
      ],
    };
  }, [chartTheme, dashboard?.monthly]);

  const monthlyFlowChartOptions = useMemo(() => {
    return {
      responsive: true,
      color: CHART_COLORS.text,
      borderColor: CHART_COLORS.border,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: {
            boxWidth: 10,
            boxHeight: 10,
            usePointStyle: true,
            color: CHART_COLORS.text,
            font: { size: 11 },
            padding: 12,
          },
        },
        tooltip: {
          ...commonTooltipOptions,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatMoney(ctx.raw)}`,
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

  // Chart 2: Category Breakdown
  const categoryChartData = useMemo(() => {
    const rawCategories = dashboard?.categories || [];
    const spendingCats = rawCategories
      .filter((c) => Number(c.total_out || 0) > 0)
      .sort((a, b) => Number(b.total_out || 0) - Number(a.total_out || 0));

    if (!spendingCats.length) return null;

    const topCats = spendingCats.slice(0, 7);
    const otherAmount = spendingCats.slice(7).reduce((sum, c) => sum + Number(c.total_out || 0), 0);

    const labels = topCats.map((c) => bankCategoryLabel(c.category) || translate("Other"));
    const data = topCats.map((c) => Number(c.total_out || 0));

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
    const total = (dashboard?.categories || []).reduce(
      (sum, c) => sum + Number(c.total_out || 0),
      0
    );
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

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("CASH & EXPENSES")}</p>
          <h1>{translate("Chequing & Cash Flow")}</h1>
          <p>{translate("Wealthsimple chequing activity, recurring savings, and transaction categories.")}</p>
        </div>

        <div className="page-actions">
          <ImportButton onClick={onImport && (() => onImport({ accountLabel: selectedAccount }))} />
          <button
            type="button"
            className="secondary"
            onClick={() => setIsManageAccountsOpen(true)}
            title={translate("Manage, rename, merge, or remove chequing accounts")}
          >
            <Settings size={15} />
            {translate("Manage Accounts")}
          </button>
          <button
            type="button"
            onClick={() => setIsAddAccountOpen(true)}
          >
            <Plus size={15} />
            {translate("Add Account")}
          </button>
        </div>
      </div>

      {displayError && <div className="error-banner" style={{ marginBottom: "1rem" }}>{displayError}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">🏦</div>
        <div>
          <h4 className="friendly-explainer-title">{translate("Understanding Your Cash Flow")}</h4>
          <p className="friendly-explainer-text">
            {translate("Cash flow is simple:")} <strong>{translate("Money Coming In")}</strong> {translate("(paychecks, transfers) minus")} <strong>{translate("Money Going Out")}</strong> {translate("(bills, day-to-day spending). When you have positive net flow, that surplus automatically builds your investment accounts and strengthens your financial security!")}
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{translate("Money In")}</span>
          <span className="kpi-val text-positive">
            {formatMoney(moneyIn)}
          </span>
          <span className="kpi-sub">{translate("Total credits/income")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Money Out")}</span>
          <span className="kpi-val text-negative">
            {formatMoney(moneyOut)}
          </span>
          <span className="kpi-sub">{translate("Total debits/spending")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Net Flow")}</span>
          <span className={`kpi-val ${netFlow >= 0 ? "text-positive" : "text-negative"}`}>
            {formatMoney(netFlow)}
          </span>
          <span className="kpi-sub">{translate("Period cash movement")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Transactions")}</span>
          <span className="kpi-val">{txCount}</span>
          <span className="kpi-sub">{translate("In selected filter")}</span>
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
                  value={selectedAccount}
                  onChange={(e) => {
                    if (e.target.value === "__manage__") {
                      setIsManageAccountsOpen(true);
                    } else {
                      setSelectedAccount(e.target.value);
                    }
                  }}
                >
                  <option value="">{translate("All Chequing Accounts")}</option>
                  {(Array.isArray(accounts) ? accounts : []).map((a, idx) => {
                    const label = a.label || a.name || a;
                    const count = a.transactions !== undefined ? a.transactions : null;
                    return (
                      <option key={a.id || label || idx} value={label}>
                        {label} {count !== null ? `(${count})` : ""}
                      </option>
                    );
                  })}
                  <option value="__manage__">{translate("⚙️ Manage / Remove Accounts...")}</option>
                </select>
                <button
                  type="button"
                  className="secondary icon-only"
                  style={{ padding: "0.55rem", borderRadius: "8px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                  title={translate("Manage, rename, merge, or remove chequing accounts")}
                  onClick={() => setIsManageAccountsOpen(true)}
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

              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
              >
                <option value="">{translate("All Directions")}</option>
                <option value="inflow">{translate("Inflow (Money In)")}</option>
                <option value="outflow">{translate("Outflow (Money Out)")}</option>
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
                placeholder={translate("Search description...")}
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

      {/* Collapsible Cash Flow & Spending Analytics Section */}
      <CollapsibleChartSection
        title={translate("Cash Flow & Spending Analytics")}
        subtitle={translate("Monthly income velocity, spending outflows, internal savings, and category distribution")}
        storageKey="finglass_collapse_chequing_charts"
        chartCount={2}
        icon={Wallet}
      >
        <div className="chart-grid">
          <ChartCard
            title={translate("Monthly Cash Flow")}
            subtitle={translate("Money in, money out, and transfers to savings")}
            height={260}
            empty={!monthlyFlowChartData.labels.length}
            emptyMessage={translate("No monthly cash flow data available for the active filters.")}
          >
            {monthlyFlowChartData.labels.length > 0 && (
              <Bar data={monthlyFlowChartData} options={monthlyFlowChartOptions} />
            )}
          </ChartCard>

          <ChartCard
            title={translate("Outflow by Category")}
            subtitle={translate("Expenses distributed by category tag")}
            height={260}
            empty={!categoryChartData}
            emptyMessage={translate("No categorized expenses available.")}
          >
            {categoryChartData && (
              <Doughnut data={categoryChartData} options={categoryChartOptions} />
            )}
          </ChartCard>
        </div>
      </CollapsibleChartSection>

      {/* Transactions Table */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading transactions...")}</div>
        ) : !transactions.length && !transactionError && !filters ? (
          <EmptyState icon={Wallet}>
            <h3>{translate("No chequing transactions yet")}</h3>
            <p>{translate("Imported transactions will appear here and in your cash flow charts.")}</p>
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
          <div className="table-wrap banking-transactions" tabIndex={0} role="region" aria-label={translate("Chequing transactions")}>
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
                  <th>{translate("Description")}</th>
                  <th>{translate("Category")}</th>
                  <th>{translate("Account")}</th>
                  <th className="num">{translate("Amount")}</th>
                  <th style={{ textAlign: "center" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(transactions) ? transactions : []).map((t) => {
                  const amt = Number(t.amount || 0);
                  const isCredit = amt >= 0;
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
                        <strong>{t.description || t.memo || "-"}</strong>
                        {t.is_hidden && <span className="fine" style={{ marginLeft: 6 }}>{translate("(hidden)")}</span>}
                      </td>
                      <td>
                        <span className="status info">{bankCategoryLabel(t.category) || translate("Uncategorized")}</span>
                      </td>
                      <td>{t.account_label || translate("Chequing")}</td>
                      <td className={`num font-bold ${isCredit ? "text-positive" : "text-negative"}`}>
                        {formatMoney(amt)}
                      </td>
                      <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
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

      {/* Add Account Modal */}
      {isAddAccountOpen && (
        <div className="modal-overlay" onClick={() => setIsAddAccountOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("NEW CHEQUING ACCOUNT")}</p>
            <h2>{translate("Add Account")}</h2>
            <form onSubmit={handleCreateAccount} className="stack">
              <label>
                <span>{translate("Account Label")}</span>
                <input
                  type="text"
                  required
                  placeholder={translate("e.g. Wealthsimple Chequing")}
                  value={newAccountLabel}
                  onChange={(e) => setNewAccountLabel(e.target.value)}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsAddAccountOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Create Account")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Accounts Modal */}
      {isManageAccountsOpen && (
        <div className="modal-overlay" onClick={() => { setIsManageAccountsOpen(false); setEditingAccountLabel(null); }}>
          <div className="modal-dialog" style={{ maxWidth: "560px", width: "95%" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.25rem" }}>
              <p className="eyebrow" style={{ margin: 0 }}>{translate("CHEQUING ACCOUNTS")}</p>
              <button
                type="button"
                className="link"
                style={{ padding: "0.2rem", color: "var(--text-quiet)" }}
                onClick={() => { setIsManageAccountsOpen(false); setEditingAccountLabel(null); }}
              >
                <X size={18} />
              </button>
            </div>
            <h2>{translate("Manage Chequing Accounts")}</h2>
            <p className="fine" style={{ marginBottom: "1.25rem" }}>
              {translate("Rename, merge, or delete your chequing accounts. Deleting an account removes its label and all associated cash flow transactions.")}
            </p>

            <div className="stack" style={{ gap: "0.75rem", marginBottom: "1.5rem", maxHeight: "360px", overflowY: "auto" }}>
              {(Array.isArray(accounts) && accounts.length > 0) ? (
                accounts.map((acc) => {
                  const label = acc.label || acc.name || acc;
                  const txCount = acc.transactions !== undefined ? acc.transactions : 0;
                  const isEditing = editingAccountLabel === label;

                  return (
                    <div
                      key={label}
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
                            placeholder={translate("New name or existing account to merge")}
                            style={{ flex: 1, minWidth: "180px", padding: "0.45rem 0.65rem", fontSize: "0.88rem" }}
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleRenameAccount(label);
                              if (e.key === "Escape") setEditingAccountLabel(null);
                            }}
                          />
                          <button
                            type="button"
                            disabled={accountActionLoading || !renameTargetLabel.trim()}
                            onClick={() => handleRenameAccount(label)}
                            style={{ padding: "0.45rem 0.75rem", fontSize: "0.82rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                          >
                            <Check size={14} /> {translate("Save")}
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setEditingAccountLabel(null)}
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
                              {txCount} {translate("transaction")}{txCount === 1 ? "" : "s"}
                            </span>
                          </div>

                          <div style={{ display: "flex", gap: "0.4rem" }}>
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: "0.35rem 0.65rem", fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                              onClick={() => {
                                setEditingAccountLabel(label);
                                setRenameTargetLabel(label);
                              }}
                              title={translate("Rename or merge into another account")}
                            >
                              <Edit2 size={13} /> {translate("Rename / Merge")}
                            </button>
                            <button
                              type="button"
                              className="destructive"
                              style={{ padding: "0.35rem 0.65rem", fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                              disabled={accountActionLoading}
                              onClick={() => handleDeleteAccount(label, txCount)}
                              title={translate("Delete account and all its transactions")}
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
                <p className="fine" style={{ fontStyle: "italic" }}>{translate("No chequing accounts found.")}</p>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--border-panel)", paddingTop: "1rem" }}>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setIsManageAccountsOpen(false);
                  setIsAddAccountOpen(true);
                }}
              >
                <Plus size={14} /> {translate("Add New Account")}
              </button>
              <button
                type="button"
                onClick={() => { setIsManageAccountsOpen(false); setEditingAccountLabel(null); }}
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
