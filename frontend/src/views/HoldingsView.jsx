import { formatFixed, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatMoney, formatPercent, formatAmountInput } from "../utils/formatters";
import { describeExcludedPositions, describeQuoteRefresh, formatPositionValue, isCadMarketValue } from "../utils/holdingValuation";
import { RefreshCw, Plus, Search, Trash2, Edit2, DollarSign, PieChart } from "lucide-react";
import { Bar, Doughnut } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";

export function HoldingsView({ onNavigate, onImport }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, CHART_PALETTE, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [holdings, setHoldings] = useState([]);
  const [filterAccount, setFilterAccount] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);

  // Quote lookup
  const [lookupSymbol, setLookupSymbol] = useState("");
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  // Modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [editingHolding, setEditingHolding] = useState(null);

  // Form state
  const [form, setForm] = useState({
    as_of: new Date().toISOString().split("T")[0],
    account_name: "",
    account_type: "TFSA",
    account_classification: "Registered",
    symbol: "",
    security_name: "",
    quantity: "",
    book_value_cad: "",
    market_value: "",
    market_price: "",
  });

  // Cash form state
  const [cashForm, setCashForm] = useState({
    as_of: new Date().toISOString().split("T")[0],
    balance: "",
  });

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const holdingsRes = await api.holdings.list();
      const rows = Array.isArray(holdingsRes) ? holdingsRes : (holdingsRes?.rows || []);
      setHoldings(rows);
    } catch (err) {
      setError(err.message || translate("Failed to load holdings."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefreshQuotes = async () => {
    setRefreshingQuotes(true);
    setNotice("");
    try {
      const res = await api.holdings.refreshMarketValues();
      setNotice(describeQuoteRefresh(res), res.rows_skipped ? "warning" : "success");
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to refresh quotes."));
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const handleLookupQuote = async (e) => {
    e.preventDefault();
    if (!lookupSymbol.trim()) return;
    setLookupLoading(true);
    setLookupResult(null);
    try {
      const quote = await api.holdings.getQuote(lookupSymbol.trim());
      setLookupResult(quote);
    } catch (err) {
      setError(`${translate("Quote lookup:")} ${err.message}`);
    } finally {
      setLookupLoading(false);
    }
  };

  const handleDelete = async (id, symbol) => {
    if (!window.confirm(`${translate("Are you sure you want to delete position")} ${symbol}?`)) return;
    try {
      await api.holdings.delete(id);
      setNotice(`${translate("Deleted position")} ${symbol}.`);
      setHoldings(holdings.filter((h) => h.id !== id));
    } catch (err) {
      setError(err.message || translate("Failed to delete holding."));
    }
  };

  const handleSaveHolding = async (e) => {
    e.preventDefault();
    setError("");
    try {
      if (editingHolding) {
        await api.holdings.update(editingHolding.id, form);
      } else {
        await api.holdings.create(form);
      }
      setNotice(`${translate("Position saved for")} ${form.symbol.trim().toUpperCase()}.`);
      setIsAddModalOpen(false);
      setEditingHolding(null);
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to save position."));
    }
  };

  const handleSaveCash = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await api.holdings.upsertCashAccount({
        as_of: cashForm.as_of,
        amount: Number(cashForm.balance),
      });
      setNotice(translate("Saved cash position."));
      setIsCashModalOpen(false);
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to save cash position."));
    }
  };

  const openEditModal = (h) => {
    setEditingHolding(h);
    setForm({
      as_of: h.as_of,
      account_name: h.account_name,
      account_type: h.account_type || "TFSA",
      account_classification: h.account_classification || "Registered",
      symbol: h.symbol,
      security_name: h.security_name || "",
      quantity: h.quantity,
      book_value_cad: formatAmountInput(h.book_value_cad),
      market_value: formatAmountInput(h.market_value),
      market_price: h.market_price || (h.market_value / (h.quantity || 1)).toFixed(2),
      market_price_currency: (h.market_price && h.market_price_currency) || h.market_value_currency || "CAD",
      market_value_currency: h.market_value_currency || "CAD",
    });
    setIsAddModalOpen(true);
  };

  const openNewPosition = () => {
    setEditingHolding(null);
    setForm({
      as_of: new Date().toISOString().split("T")[0],
      account_name: "",
      account_type: "TFSA",
      account_classification: "Registered",
      symbol: "",
      security_name: "",
      quantity: "",
      book_value_cad: "",
      market_value: "",
      market_price: "",
    });
    setIsAddModalOpen(true);
  };

  const rawHoldings = Array.isArray(holdings) ? holdings : [];

  const filteredHoldings = rawHoldings.filter((h) => {
    if (filterAccount !== "all" && h.account_type !== filterAccount && h.account_name !== filterAccount) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        h.symbol?.toLowerCase().includes(q) ||
        h.security_name?.toLowerCase().includes(q) ||
        h.account_name?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const cadHoldings = useMemo(() => rawHoldings.filter(isCadMarketValue), [rawHoldings]);
  const filteredCadHoldings = filteredHoldings.filter(isCadMarketValue);
  const excludedPositions = filteredHoldings.length - filteredCadHoldings.length;
  const hasCadTotals = filteredCadHoldings.length > 0 || excludedPositions === 0;
  const totalMarketVal = filteredCadHoldings.reduce((sum, h) => sum + Number(h.market_value || 0), 0);
  const totalBookVal = filteredCadHoldings.reduce((sum, h) => sum + Number(h.book_value_cad || 0), 0);
  const totalReturn = totalMarketVal - totalBookVal;
  const returnPct = totalBookVal > 0 ? (totalReturn / totalBookVal) * 100 : 0;

  // Account types list for filter
  const accountTypes = Array.from(new Set(rawHoldings.map((h) => h.account_type || h.account_name).filter(Boolean)));

  // Chart 1: Symbol Allocation
  const symbolAllocationData = useMemo(() => {
    if (!cadHoldings.length) return null;
    const symbolMap = {};
    cadHoldings.forEach((h) => {
      const sym = h.symbol || translate("Unknown");
      symbolMap[sym] = (symbolMap[sym] || 0) + Number(h.market_value || 0);
    });

    const sorted = Object.entries(symbolMap)
      .map(([symbol, val]) => ({ symbol, val }))
      .sort((a, b) => b.val - a.val);

    const top = sorted.slice(0, 7);
    const otherVal = sorted.slice(7).reduce((sum, item) => sum + item.val, 0);

    const labels = top.map((item) => item.symbol);
    const data = top.map((item) => item.val);
    if (otherVal > 0) {
      labels.push(translate("Other Holdings"));
      data.push(otherVal);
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
  }, [chartTheme, cadHoldings]);

  const symbolAllocationOptions = useMemo(() => {
    const total = cadHoldings.reduce((sum, h) => sum + Number(h.market_value || 0), 0);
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
  }, [chartTheme, cadHoldings]);

  // Chart 2: Account Breakdown
  const accountBreakdownData = useMemo(() => {
    if (!cadHoldings.length) return null;
    const accMap = {};
    cadHoldings.forEach((h) => {
      const name = h.account_name || translate(h.account_type) || translate("Standard");
      accMap[name] = (accMap[name] || 0) + Number(h.market_value || 0);
    });

    const entries = Object.entries(accMap)
      .map(([name, val]) => ({ name, val }))
      .sort((a, b) => b.val - a.val);

    return {
      labels: entries.map((e) => e.name),
      datasets: [
        {
          label: translate("Market Value"),
          data: entries.map((e) => e.val),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    };
  }, [chartTheme, cadHoldings]);

  const accountBreakdownOptions = useMemo(() => {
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
            label: (ctx) => `${translate("Market Value:")} ${formatMoney(ctx.raw)}`,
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

  return (
    <div style={{ width: "100%", maxWidth: "100%", minWidth: 0 }}>
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("PORTFOLIO POSITIONS")}</p>
          <h1>{translate("Holdings & Positions")}</h1>
          <p>{translate("Real-time tracked positions with automated market quote feeds.")}</p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            disabled={refreshingQuotes}
            onClick={handleRefreshQuotes}
          >
            <RefreshCw size={15} className={refreshingQuotes ? "spin" : ""} />
            {refreshingQuotes ? translate("Refreshing...") : translate("Refresh Quotes")}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const existingCash = rawHoldings.find((h) => h.symbol === "CASH" && isCadMarketValue(h));
              setCashForm({
                as_of: existingCash ? existingCash.as_of : new Date().toISOString().split("T")[0],
                balance: existingCash ? formatAmountInput(existingCash.market_value) : "",
              });
              setIsCashModalOpen(true);
            }}
          >
            <DollarSign size={15} />
            {translate("Cash Position")}
          </button>
          <button
            type="button"
            onClick={openNewPosition}
          >
            <Plus size={15} />
            {translate("Add Position")}
          </button>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">💼</div>
        <div>
          <h4 className="friendly-explainer-title">{translate("Portfolio Holdings & Live Quotes")}</h4>
          <p className="friendly-explainer-text">
            {translate("View your stocks, ETFs, mutual funds, and cash balances across brokerage accounts. Use")} <strong>{translate("Import data")}</strong> {translate("to open the holdings import wizard and replace your snapshot, or")} <strong>{translate("Refresh Quotes")}</strong> {translate("to update market prices.")}
          </p>
        </div>
      </div>

      {/* KPI Row */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{translate("Holdings Value (CAD)")}</span>
          <span className="kpi-val">{hasCadTotals ? formatMoney(totalMarketVal) : translate("Unavailable")}</span>
          <span className="kpi-sub">{translate("Book:")} <strong className="num">{hasCadTotals ? formatMoney(totalBookVal) : translate("Unavailable")}</strong></span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{translate("Unrealized Gain / Loss")}</span>
          <span className={`kpi-val ${totalReturn >= 0 ? "text-positive" : "text-negative"}`}>
            {hasCadTotals ? formatMoney(totalReturn) : translate("Unavailable")}
          </span>
          <span className={`kpi-sub ${totalReturn >= 0 ? "positive" : "negative"}`}>
            {hasCadTotals && `${formatPercent(returnPct)} ${translate("overall return")}`}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{translate("Total Positions")}</span>
          <span className="kpi-val">{filteredHoldings.length}</span>
          <span className="kpi-sub">{translate("In selected view")}</span>
        </div>
      </section>

      {excludedPositions > 0 && (
        <p className="notice">
          {describeExcludedPositions(excludedPositions)}
        </p>
      )}

      {/* Quote Quick Checker Bar */}
      <section className="panel" style={{ padding: "1rem 1.25rem", marginBottom: "1.5rem" }}>
        <form onSubmit={handleLookupQuote} style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <span className="fine" style={{ fontWeight: 600, color: "var(--text-main)" }}>
            {translate("Market Quote Lookup:")}
          </span>
          <input
            type="text"
            placeholder={translate("e.g. VFV.TO, AAPL")}
            value={lookupSymbol}
            onChange={(e) => setLookupSymbol(e.target.value)}
            style={{ width: "160px", padding: "0.5rem 0.75rem" }}
          />
          <button type="submit" className="secondary" disabled={lookupLoading} style={{ padding: "0.5rem 0.9rem" }}>
            {lookupLoading ? translate("Looking up...") : translate("Get Quote")}
          </button>

          {lookupResult && (
            <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginLeft: "auto" }}>
              <span className="status positive">{lookupResult.symbol}</span>
              <strong className="num" style={{ fontSize: "1.1rem" }}>
                {lookupResult.currency && lookupResult.currency_verified !== false
                  ? formatPositionValue(lookupResult.price, lookupResult.currency)
                  : `${formatFixed(Number(lookupResult.price), 2)} ${translate("(currency unverified)")}`}
              </strong>
              {lookupResult.change_pct !== undefined && (
                <span className={`fine ${lookupResult.change_pct >= 0 ? "text-positive" : "text-negative"}`}>
                  {formatPercent(lookupResult.change_pct)}
                </span>
              )}
            </div>
          )}
        </form>
      </section>

      {/* Collapsible Portfolio Allocation Section */}
      <CollapsibleChartSection
        title={translate("Portfolio Allocation & Distribution")}
        subtitle={translate("Visual breakdown of assets and account holdings")}
        storageKey="finglass_collapse_holdings_charts"
        chartCount={2}
        icon={PieChart}
      >
        <div className="chart-grid">
          <ChartCard
            title={translate("Asset Allocation by Symbol")}
            subtitle={translate("Market value distribution by stock/ETF symbol")}
            height={260}
            empty={!symbolAllocationData}
            emptyMessage={translate("No positions recorded to display allocation.")}
          >
            {symbolAllocationData && (
              <Doughnut data={symbolAllocationData} options={symbolAllocationOptions} />
            )}
          </ChartCard>

          <ChartCard
            title={translate("Market Value by Account")}
            subtitle={translate("Total value held across investment accounts")}
            height={260}
            empty={!accountBreakdownData}
            emptyMessage={translate("No accounts recorded to display breakdown.")}
          >
            {accountBreakdownData && (
              <Bar data={accountBreakdownData} options={accountBreakdownOptions} />
            )}
          </ChartCard>
        </div>
      </CollapsibleChartSection>

      {/* Filter and Search Bar */}
      <div className="filter-bar">
        <div className="filter-group">
          <select
            value={filterAccount}
            onChange={(e) => setFilterAccount(e.target.value)}
          >
            <option value="all">{translate("All Accounts (")}{holdings.length})</option>
            {accountTypes.map((t) => (
              <option key={t} value={t}>{translate(t)}</option>
            ))}
          </select>
        </div>

        <div className="search-input-wrap">
          <Search size={15} />
          <input
            type="text"
            placeholder={translate("Search symbol or name...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Holdings Table */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading holdings...")}</div>
        ) : !rawHoldings.length ? (
          <EmptyState icon={PieChart}>
            <h3>{translate("No positions yet")}</h3>
            <p>{translate("Add your first position to start tracking its value and return.")}</p>
            <button type="button" onClick={openNewPosition}>{translate("Add position")}</button>
          </EmptyState>
        ) : filteredHoldings.length === 0 ? (
          <EmptyState icon={Search}>
            <h3>{translate("No matching positions")}</h3>
            <p>{translate("Try a different account, symbol, or security name.")}</p>
          </EmptyState>
        ) : (
          <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("Holdings positions")}>
            <table>
              <thead>
                <tr>
                  <th>{translate("Symbol")}</th>
                  <th>{translate("Security")}</th>
                  <th>{translate("Account")}</th>
                  <th className="num">{translate("Shares")}</th>
                  <th className="num">{translate("Price")}</th>
                  <th className="num">{translate("Book Value")}</th>
                  <th className="num">{translate("Market Value")}</th>
                  <th className="num">{translate("Return")}</th>
                  <th style={{ textAlign: "center", width: "70px" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredHoldings.map((h) => {
                  const ret = Number(h.unrealized_return || 0);
                  const isPos = ret >= 0;
                  const price = Number(h.quantity) > 0 ? (Number(h.market_value) / Number(h.quantity)) : 0;
                  const retPct = Number(h.book_value_cad) > 0 ? (ret / Number(h.book_value_cad)) * 100 : 0;

                  return (
                    <tr key={h.id}>
                      <td>
                        <button
                          type="button"
                          className="link mono"
                          style={{ fontWeight: 800, padding: 0 }}
                          onClick={() => onNavigate("acb", { symbol: h.symbol })}
                          title={translate("View ACB Ledger for this security")}
                        >
                          {h.symbol}
                        </button>
                      </td>
                      <td style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={h.security_name || ""}>
                        {h.security_name || "-"}
                      </td>
                      <td>
                        <span
                          className="status info"
                          style={{
                            maxWidth: 130,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            display: "inline-block",
                            verticalAlign: "middle",
                          }}
                          title={h.account_name || translate(h.account_type)}
                        >
                          {h.account_name || translate(h.account_type)}
                        </span>
                      </td>
                      <td className="num">{formatFixed(Number(h.quantity), 4)}</td>
                      <td className="num">{formatPositionValue(
                        h.market_price || price, h.market_price ? h.market_price_currency : h.market_value_currency,
                      )}</td>
                      <td className="num">{formatMoney(h.book_value_cad)}</td>
                      <td className="num font-bold">{formatPositionValue(h.market_value, h.market_value_currency)}</td>
                      {isCadMarketValue(h) ? (
                        <td className={`num ${isPos ? "text-positive" : "text-negative"}`}>
                          <strong>{formatMoney(ret)}</strong>
                          <div className="fine" style={{ color: isPos ? "var(--positive)" : "var(--negative)" }}>
                            {formatPercent(retPct)}
                          </div>
                        </td>
                      ) : <td className="num fine">{translate("No CAD valuation")}</td>}
                      <td style={{ textAlign: "center", whiteSpace: "nowrap", width: "70px" }}>
                        <button
                          type="button"
                          className="link"
                          onClick={() => openEditModal(h)}
                          title={translate("Edit Position")}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          className="link destructive"
                          onClick={() => handleDelete(h.id, h.symbol)}
                          title={translate("Delete Position")}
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
      </section>

      {/* Add / Edit Holding Modal */}
      {isAddModalOpen && (
        <div className="modal-overlay" onClick={() => setIsAddModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{editingHolding ? translate("UPDATE POSITION") : translate("NEW HOLDING")}</p>
            <h2>{editingHolding ? `${translate("Edit")} ${form.symbol}` : translate("Add Investment Position")}</h2>

            <form onSubmit={handleSaveHolding} className="stack">
              <div className="form-grid-2">
                <label>
                  <span>{translate("Ticker Symbol")}</span>
                  <input
                    type="text"
                    required
                    placeholder={translate("e.g. VFV.TO")}
                    value={form.symbol}
                    onChange={(e) => setForm({ ...form, symbol: e.target.value.toUpperCase() })}
                  />
                </label>
                <label>
                  <span>{translate("Account Name")}</span>
                  <input
                    type="text"
                    required
                    placeholder={translate("e.g. Wealthsimple TFSA")}
                    value={form.account_name}
                    onChange={(e) => setForm({ ...form, account_name: e.target.value })}
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Account Type")}</span>
                  <select
                    value={form.account_type}
                    onChange={(e) => setForm({ ...form, account_type: e.target.value })}
                  >
                    <option value="TFSA">{translate("TFSA")}</option>
                    <option value="RRSP">{translate("RRSP")}</option>
                    <option value="FHSA">{translate("FHSA")}</option>
                    <option value="Non-Registered">{translate("Non-Registered / Margin")}</option>
                    <option value="Corporate">{translate("Corporate")}</option>
                  </select>
                </label>

                <label>
                  <span>{translate("Security Name")}</span>
                  <input
                    type="text"
                    placeholder={translate("e.g. Vanguard S&P 500 ETF")}
                    value={form.security_name}
                    onChange={(e) => setForm({ ...form, security_name: e.target.value })}
                  />
                </label>
              </div>

              <div className="form-grid-3">
                <label>
                  <span>{translate("Quantity (Shares)")}</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="100"
                    value={form.quantity}
                    onChange={(e) => {
                      const qty = e.target.value;
                      const unitValue = form.quantity && form.market_value !== ""
                        ? Number(form.market_value) / Number(form.quantity)
                        : 0;
                      const mv = qty && Number.isFinite(unitValue) && unitValue !== 0
                        ? (Number(qty) * unitValue).toFixed(2) : form.market_value;
                      setForm({ ...form, quantity: qty, market_value: mv });
                    }}
                  />
                </label>

                <label>
                  <span>{translate("Book Value (Cost)")}</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder={translate("CAD $")}
                    value={form.book_value_cad}
                    onChange={(e) => setForm({ ...form, book_value_cad: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Market Value (")}{form.market_value_currency || "CAD"})</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder={form.market_value_currency || "CAD"}
                    value={form.market_value}
                    onChange={(e) => setForm({ ...form, market_value: e.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>{translate("As of Date")}</span>
                <input
                  type="date"
                  required
                  value={form.as_of}
                  onChange={(e) => setForm({ ...form, as_of: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsAddModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">
                  {editingHolding ? translate("Save Changes") : translate("Create Position")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cash Account Modal */}
      {isCashModalOpen && (
        <div className="modal-overlay" onClick={() => setIsCashModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("CASH POSITION")}</p>
            <h2>{translate("Manage Cash Balance")}</h2>
            <p className="fine" style={{ marginBottom: "1rem" }}>
              {translate("Set your overall cash reserve for this snapshot date. Set balance to 0 to remove.")}
            </p>

            <form onSubmit={handleSaveCash} className="stack">
              <label>
                <span>{translate("Cash Balance (CAD)")}</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={cashForm.balance}
                  onChange={(e) => setCashForm({ ...cashForm, balance: e.target.value })}
                />
              </label>

              <label>
                <span>{translate("As of Date")}</span>
                <input
                  type="date"
                  required
                  value={cashForm.as_of}
                  onChange={(e) => setCashForm({ ...cashForm, as_of: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsCashModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Save Cash Position")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

