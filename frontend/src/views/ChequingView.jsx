import "./ChequingView.css";
import { bankCategoryLabel } from "../utils/bankCategories";
import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { ChequingLedger } from "../components/ChequingLedger";
import { TransactionPagination } from "../components/TransactionPagination";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { useBankingData } from "../utils/useBankingData";
import { formatMoney, formatDate, formatTransactionCount, transactionNotice } from "../utils/formatters";
import { QUICK_DATE_RANGES, computeQuickDateRange } from "../utils/dateFilters";
import { Search, SlidersHorizontal, Eye, EyeOff, Trash2, Plus, RotateCcw, Wallet, Settings, Edit2, Check, X, CircleAlert } from "lucide-react";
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

  const [moreFilters, setMoreFilters] = useState(false);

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
    if (!rangeId) return;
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
  const period = startDate && endDate ? [formatDate(startDate), formatDate(endDate)].join(" – ")
    : startDate ? translate("From {date}", { date: formatDate(startDate) })
    : endDate ? translate("Through {date}", { date: formatDate(endDate) })
    : translate("All Time");
  const extraFilters = [
    selectedCategory && bankCategoryLabel(selectedCategory),
    direction && (direction === "inflow" ? translate("Money In") : translate("Money Out")),
    includeHidden && translate("Show Hidden"),
  ].filter(Boolean);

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
    <div className="chequing">
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("CASH & EXPENSES")}</p>
          <h1>{translate("Chequing & Cash Flow")}</h1>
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

      <section className="panel ledger-tools" aria-label={translate("Transaction filters")}>
        <div className="ledger-filters">
          <select aria-label={translate("Account")} value={selectedAccount} onChange={e => setSelectedAccount(e.target.value)}>
            <option value="">{translate("All Chequing Accounts")}</option>
            {accounts.map(a => {
              const label = a.label || a.name || a;
              return <option key={a.id || label} value={label}>{label}</option>;
            })}
          </select>
          <select aria-label={translate("Period")} value={quickDateRange} onChange={e => handleQuickDateSelect(e.target.value)}>
            {QUICK_DATE_RANGES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
            <option value="">{translate("Custom dates")}</option>
          </select>
          <div className="search-input-wrap">
            <Search size={16} />
            <input type="search" aria-label={translate("Search description...")} placeholder={translate("Search description...")}
              value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <button type="button" className="secondary" aria-expanded={moreFilters} aria-controls="ledger-extra"
            onClick={() => setMoreFilters(!moreFilters)}>
            <SlidersHorizontal size={16} /> {translate("Filters")}
            {extraFilters.length > 0 && <span>{extraFilters.length}</span>}
          </button>
        </div>
        {!quickDateRange && <div className="ledger-options">
          <label>{translate("From")}<input type="date" value={startDate} onChange={handleCustomStartDateChange} /></label>
          <label>{translate("To")}<input type="date" value={endDate} onChange={handleCustomEndDateChange} /></label>
        </div>}
        <div id="ledger-extra" className="ledger-options" hidden={!moreFilters}>
          <select aria-label={translate("Category")} value={selectedCategory} onChange={e => setSelectedCategory(e.target.value)}>
            <option value="">{translate("All Categories")}</option>
            {categories.map(c => <option key={c} value={c}>{bankCategoryLabel(c)}</option>)}
          </select>
          <select aria-label={translate("Direction")} value={direction} onChange={e => setDirection(e.target.value)}>
            <option value="">{translate("All Directions")}</option>
            <option value="inflow">{translate("Inflow (Money In)")}</option>
            <option value="outflow">{translate("Outflow (Money Out)")}</option>
          </select>
          <label className="checkbox-label">
            <input type="checkbox" checked={includeHidden} onChange={e => setIncludeHidden(e.target.checked)} />
            {translate("Show Hidden")}
          </label>
        </div>
        {(filters || searchQuery || quickDateRange !== "all") && <div className="ledger-scope">
          {quickDateRange && startDate && <span>{period}</span>}
          {!moreFilters && extraFilters.map((filter, i) => <span key={i}>{filter}</span>)}
          <button type="button" className="btn-reset-filters" onClick={handleResetFilters}>
            <RotateCcw size={14} /> {translate("Reset filters")}
          </button>
        </div>}
        <dl className="ledger-totals">
          {[
            [translate("Net Flow"), netFlow, netFlow >= 0],
            [translate("Money In"), moneyIn, true],
            [translate("Money Out"), moneyOut, false],
          ].map(([label, amount, positive]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={positive ? "text-positive" : "text-negative"}>
                {dashboard?.summary ? formatMoney(amount) : "—"}
              </dd>
            </div>
          ))}
        </dl>
        <p>{translate("Cash flow excludes identified savings and investment transfers. These still appear in the list.")}</p>
      </section>

      {/* Collapsible Cash Flow & Spending Analytics Section */}
      <CollapsibleChartSection
        title={translate("Cash Flow & Spending Analytics")}
        subtitle=""
        defaultOpen={false}
        style={{ marginBottom: "var(--space-4)" }}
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
      <section className="panel ledger-results">
        <div className="ledger-heading">
          <h2 aria-live="polite">{!loading && !transactionError && listedTxCount != null
            ? formatTransactionCount(listedTxCount) : translate("Transactions")}</h2>
          <span>{selectedAccount || translate("All Chequing Accounts")} · {period}</span>
        </div>
        {/* Bulk Action Controls */}
        {selectedIds.size > 0 && (
          <div className="ledger-bulk">
            <span className="status info">{translate("{count} selected", { count: selectedIds.size.toLocaleString(locale) })}</span>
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
          <ChequingLedger rows={transactions} selectedIds={selectedIds} onSelectAll={handleSelectAll}
            onSelect={toggleSelectOne} onHide={handleToggleHide} onDelete={handleDeleteOne} />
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
                              {formatTransactionCount(txCount)}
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
