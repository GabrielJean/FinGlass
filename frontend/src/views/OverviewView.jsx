import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo, useCallback } from "react";
import { api } from "../api";
import { ImportButton } from "../components/ImportButton";
import { ActionNotice } from "../components/ActionNotice";
import { EmptyState } from "../components/EmptyState";
import { formatMoney, formatPercent, formatDate } from "../utils/formatters";
import { describeExcludedPositions, describeQuoteRefresh } from "../utils/holdingValuation";
import { useActionNotice } from "../utils/useActionNotice";
import { getFhsaSummaryDisplay } from "../utils/fhsaDisplay";
import {
  TrendingUp,
  Wallet,
  CreditCard,
  RefreshCw,
  ArrowUpRight,
  Landmark,
  Layers,
  PieChart,
} from "lucide-react";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";
import { PortfolioSparkline } from "../components/charts/PortfolioSparkline";

export function FhsaOverviewCard({ summary, onNavigate }) {
  const room = getFhsaSummaryDisplay(summary);
  const money = (amount) => amount == null ? translate("Not available") : formatMoney(amount);
  return (
    <button type="button" className="kpi-card overview-room-card" onClick={() => onNavigate("fhsa")} title={translate("Click to view FHSA details")}>
      <span className="overview-card-heading">
        <span className="kpi-label">{translate("FHSA Room")}</span>
        {summary?.room_calculation_uncertain && <span className="status info">{translate("Reconciliation needed")}</span>}
      </span>
      <span className="kpi-val">{money(room.regularRoomRemaining)}</span>
      <span className="kpi-sub">{translate("Regular room remaining")}</span>
      <span className="kpi-sub">{translate("Re-participation room:")} {money(room.reParticipationRoomRemaining)}</span>
      <span className="kpi-sub">{translate("Lifetime room:")} {money(room.lifetimeRemaining)}</span>
    </button>
  );
}

export function OverviewView({ features = {}, onNavigate, onImport }) {
  const {
    holdings_overview: showHoldings = true, tfsa_tracker: showTfsa = true,
    rrsp_tracker: showRrsp = true, fhsa_tracker: showFhsa = true,
    credit_card: showCredit = true, chequing_tracker: showChequing = true,
    net_worth: showNetWorth = true, acb_tracker: showAcb = true,
    retirement_planner: showRetirement = true,
  } = features;
  const chartTheme = useChartTheme();
  const { CHART_COLORS, CHART_PALETTE, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dashboard, setDashboard] = useState(null);
  const [tfsaSummary, setTfsaSummary] = useState(null);
  const [rrspSummary, setRrspSummary] = useState(null);
  const [fhsaSummary, setFhsaSummary] = useState(null);
  const [ccDashboard, setCcDashboard] = useState(null);
  const [cheqDashboard, setCheqDashboard] = useState(null);
  const [netWorthHistory, setNetWorthHistory] = useState([]);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [refreshNotice, setRefreshNotice] = useActionNotice();

  const loadData = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const [dash, tfsa, rrsp, fhsa, cc, cheq, nw] = await Promise.allSettled([
        showHoldings ? api.holdings.getDashboard() : null,
        showTfsa ? api.tfsa.getSummary() : null,
        showRrsp ? api.rrsp.getSummary() : null,
        showFhsa ? api.fhsa.getSummary() : null,
        showCredit ? api.creditCard.getDashboard() : null,
        showChequing ? api.chequing.getDashboard() : null,
        showNetWorth ? api.netWorth.getHistory() : null,
      ]);

      if (signal?.aborted) return;
      if (dash.status === "fulfilled") setDashboard(dash.value);
      if (tfsa.status === "fulfilled") setTfsaSummary(tfsa.value);
      if (rrsp.status === "fulfilled") setRrspSummary(rrsp.value);
      setFhsaSummary(fhsa.status === "fulfilled" ? fhsa.value : null);
      if (cc.status === "fulfilled") setCcDashboard(cc.value);
      if (cheq.status === "fulfilled") setCheqDashboard(cheq.value);
      if (nw.status === "fulfilled") {
        const rows = Array.isArray(nw.value) ? nw.value : (nw.value?.history || nw.value?.rows || []);
        setNetWorthHistory(rows);
      }
    } catch (err) {
      if (!signal?.aborted) setError(err.message || translate("Failed to load portfolio overview."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [showHoldings, showTfsa, showRrsp, showFhsa, showCredit, showChequing, showNetWorth]);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleRefreshQuotes = async () => {
    setRefreshingQuotes(true);
    setRefreshNotice("");
    try {
      const res = await api.holdings.refreshMarketValues();
      setRefreshNotice(describeQuoteRefresh(res), res.rows_skipped ? "warning" : "success");
      loadData();
    } catch (err) {
      setRefreshNotice(`${translate("Could not refresh quotes.")} ${err.message}`, "warning");
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const summary = dashboard?.summary || {};
  const totalMarket = Number(summary.market_value || 0);
  const totalBook = Number(summary.book_value_cad || 0);
  const unrealizedReturn = Number(summary.unrealized_return || 0);
  const unrealizedPct = totalBook > 0 ? (unrealizedReturn / totalBook) * 100 : 0;
  const isPositive = unrealizedReturn >= 0;
  const hasCadTotals = !summary.positions_without_cad_value || summary.positions_without_cad_value < summary.positions;

  // Registered account metrics
  const tfsaAvailable = Number(tfsaSummary?.total_available_room || 0);
  const tfsaRemaining = Number(tfsaSummary?.total_remaining ?? tfsaSummary?.current_year_room ?? 0);
  const tfsaUsed = Number(tfsaSummary?.room_used ?? tfsaSummary?.total_deposits ?? 0);
  const tfsaUsedPct = tfsaAvailable > 0 ? Math.min(100, Math.max(0, (tfsaUsed / tfsaAvailable) * 100)) : 0;
  const tfsaStatus = tfsaSummary?.room_status || null;
  const tfsaRoomEstimated = tfsaSummary?.opening_balance_confirmed === false;
  const tfsaBarColor = tfsaRoomEstimated ? "var(--text-fine)" : tfsaStatus === "over-limit" ? "var(--negative)" : tfsaStatus === "near-limit" ? "var(--warning-text)" : "var(--text-fine)";

  const rrspAvailable = Number(rrspSummary?.total_available_room || 0);
  const rrspRemaining = Number(rrspSummary?.total_remaining ?? rrspSummary?.current_year_room ?? 0);
  const rrspUsed = Number(rrspSummary?.room_used ?? rrspSummary?.total_deposits ?? 0);
  const rrspUsedPct = rrspAvailable > 0 ? Math.min(100, Math.max(0, (rrspUsed / rrspAvailable) * 100)) : 0;
  const rrspStatus = rrspSummary?.room_status || null;
  const rrspBarColor = rrspStatus === "over-limit" ? "var(--negative)" : rrspStatus === "near-limit" ? "var(--warning-text)" : "var(--text-fine)";


  // Chart 1: Allocation by Symbol
  const allocationChartData = useMemo(() => {
    const symbolAllocations = dashboard?.symbol_allocations || [];
    const topHoldings = dashboard?.top_holdings || [];

    let items = [];
    if (symbolAllocations.length > 0) {
      items = symbolAllocations.map((item) => ({
        label: item.symbol,
        value: Number(item.market_value || 0),
        pct: Number(item.percentage || 0),
      }));
    } else if (topHoldings.length > 0) {
      const total = topHoldings.reduce((sum, h) => sum + Number(h.market_value || 0), 0);
      items = topHoldings.map((h) => ({
        label: h.symbol,
        value: Number(h.market_value || 0),
        pct: total > 0 ? (Number(h.market_value || 0) / total) * 100 : 0,
      }));
    }

    if (!items.length) return null;

    const sorted = [...items].sort((a, b) => b.value - a.value);
    const top = sorted.slice(0, 7);
    const otherVal = sorted.slice(7).reduce((sum, item) => sum + item.value, 0);

    const labels = top.map((item) => item.label);
    const data = top.map((item) => item.value);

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
  }, [chartTheme, dashboard?.symbol_allocations, dashboard?.top_holdings]);

  const allocationChartOptions = useMemo(() => {
    const total = Number(dashboard?.summary?.market_value || 0);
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
  }, [chartTheme, dashboard?.summary?.market_value]);

  // Chart 2: Accounts Breakdown
  const accountsChartData = useMemo(() => {
    const accounts = (dashboard?.accounts || []).filter(
      (account) => !account.positions_without_cad_value || account.positions_without_cad_value < account.positions,
    );
    if (!accounts.length) return null;
    return {
      labels: accounts.map((a) => a.account_name),
      datasets: [
        {
          label: translate("Market Value"),
          data: accounts.map((a) => Number(a.market_value || 0)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    };
  }, [chartTheme, dashboard?.accounts]);

  const accountsChartOptions = useMemo(() => {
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

  // Chart 3: Chequing Cash Flow
  const cheqFlowChartData = useMemo(() => {
    const monthly = cheqDashboard?.monthly || [];
    if (!monthly.length) return null;
    return {
      labels: monthly.map((m) => m.month),
      datasets: [
        {
          label: translate("Money In"),
          data: monthly.map((m) => Number(m.in || 0)),
          backgroundColor: CHART_COLORS.positiveFill,
          borderColor: CHART_COLORS.positive,
          borderWidth: 1.2,
          borderRadius: 5,
        },
        {
          label: translate("Money Out"),
          data: monthly.map((m) => Number(m.out || 0)),
          backgroundColor: CHART_COLORS.negativeFill,
          borderColor: CHART_COLORS.negative,
          borderWidth: 1.2,
          borderRadius: 5,
        },
        {
          label: translate("Saving Money"),
          data: monthly.map((m) => Number(m.internal_out || 0)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.2,
          borderRadius: 5,
        },
      ],
    };
  }, [chartTheme, cheqDashboard?.monthly]);

  const cheqFlowChartOptions = useMemo(() => {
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
            boxWidth: 9,
            boxHeight: 9,
            usePointStyle: true,
            color: CHART_COLORS.text,
            font: { size: 10 },
            padding: 8,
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

  // Chart 4: Credit Card Monthly Expenses
  const ccMonthlyChartData = useMemo(() => {
    const monthly = ccDashboard?.monthly || [];
    if (!monthly.length) return null;
    return {
      labels: monthly.map((m) => m.month),
      datasets: [
        {
          label: translate("Spend"),
          data: monthly.map((m) => Number(m.expenses || 0)),
          backgroundColor: CHART_COLORS.negativeFill,
          borderColor: CHART_COLORS.negative,
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    };
  }, [chartTheme, ccDashboard?.monthly]);

  const ccMonthlyChartOptions = useMemo(() => {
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
            label: (ctx) => `${translate("Card Spend:")} ${formatMoney(ctx.raw)}`,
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

  // Chart 5: Net Worth Growth (if history recorded)
  const netWorthChronological = useMemo(() => {
    return [...(Array.isArray(netWorthHistory) ? netWorthHistory : [])].sort(
      (a, b) => a.entry_date.localeCompare(b.entry_date)
    );
  }, [chartTheme, netWorthHistory]);

  const netWorthChartData = useMemo(() => {
    if (!netWorthChronological.length) return null;
    return {
      labels: netWorthChronological.map((item) => formatDate(item.entry_date)),
      datasets: [
        {
          label: translate("Net Worth"),
          data: netWorthChronological.map((item) => Number(item.amount || 0)),
          borderColor: CHART_COLORS.positive,
          backgroundColor: CHART_COLORS.lineFill,
          fill: true,
          tension: 0.3,
          pointRadius: netWorthChronological.length > 25 ? 2 : 4,
          pointHoverRadius: 6,
          pointBackgroundColor: CHART_COLORS.positive,
          pointBorderColor: CHART_COLORS.surface,
          pointBorderWidth: 2,
        },
      ],
    };
  }, [chartTheme, netWorthChronological]);

  const netWorthChartOptions = useMemo(() => {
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
            label: (ctx) => `${translate("Net Worth:")} ${formatMoney(ctx.raw)}`,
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

  const showNetWorthChart = showNetWorth && netWorthChronological.length > 1;
  const totalChartCount = (showHoldings ? 2 : 0) + Number(showChequing) + Number(showCredit) + Number(showNetWorthChart);
  const quickLinks = [
    { enabled: showChequing, view: "chequing", label: translate("Chequing & cash flow"), icon: Wallet },
    { enabled: showCredit, view: "credit-card", label: translate("Credit card spending"), icon: CreditCard },
    { enabled: showAcb, view: "acb", label: translate("ACB & capital gains"), icon: TrendingUp },
  ].filter(({ enabled }) => enabled);

  if (loading) {
    return <div className="loading">{translate("Loading portfolio overview...")}</div>;
  }

  return (
    <div className="overview-page">
      <header className="overview-header">
        <div>
          <h1>{translate("Portfolio Overview")}</h1>
          <p>{translate("Your investments, returns, and contribution room at a glance.")}</p>
        </div>
        {showHoldings && <div className="overview-snapshot">
          <span>
            {dashboard?.as_of ? `${translate("Snapshot:")} ${formatDate(dashboard.as_of)}` : translate("No snapshot yet")}
          </span>
          <button
            type="button"
            className="secondary"
            disabled={refreshingQuotes}
            onClick={handleRefreshQuotes}
          >
            <RefreshCw size={14} className={refreshingQuotes ? "spin" : ""} />
            {refreshingQuotes ? translate("Refreshing…") : translate("Refresh quotes")}
          </button>
        </div>}
      </header>

      {error && <div className="error-banner" style={{ marginBottom: "1.5rem" }}>{error}</div>}
      {showHoldings && <ActionNotice notice={refreshNotice} onDismiss={() => setRefreshNotice("")} />}

      {showHoldings && summary.positions_without_cad_value > 0 && (
        <p className="notice">
          {describeExcludedPositions(summary.positions_without_cad_value)}
        </p>
      )}

      {/* Primary KPI Row */}
      {showHoldings && <section className="kpi-grid overview-portfolio-metrics">
        <div className="kpi-card overview-portfolio-total">
          <span className="kpi-label"><Wallet size={17} aria-hidden="true" />{translate("Portfolio Value (CAD)")}</span>
          <span className="kpi-val">{hasCadTotals ? formatMoney(totalMarket) : translate("Unavailable")}</span>
          <span className="kpi-sub">
            {translate("Book Value:")} <strong className="num">{hasCadTotals ? formatMoney(totalBook) : translate("Unavailable")}</strong>
          </span>
          {hasCadTotals && <PortfolioSparkline history={dashboard?.portfolio_history ?? []} chartTheme={chartTheme} />}
        </div>

        <div className="kpi-card">
          <span className="kpi-label"><TrendingUp size={17} aria-hidden="true" />{translate("Unrealized Return")}</span>
          <span className={`kpi-val ${isPositive ? "text-positive" : "text-negative"}`}>
            {hasCadTotals ? formatMoney(unrealizedReturn) : translate("Unavailable")}
          </span>
          <span className={`kpi-sub ${isPositive ? "positive" : "negative"}`}>
            {hasCadTotals && `${formatPercent(unrealizedPct)} ${translate("lifetime gain/loss")}`}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label"><Layers size={17} aria-hidden="true" />{translate("Active Positions")}</span>
          <span className="kpi-val">{(summary.positions || 0).toLocaleString(locale)}</span>
          <span className="kpi-sub">{summary.accounts === 1
            ? translate("Across one account")
            : translate("Across {count} accounts", { count: (summary.accounts || 0).toLocaleString(locale) })}</span>
        </div>
      </section>}

      {/* Registered Accounts Room Glances */}
      {(showTfsa || showRrsp || showFhsa) && <h2 className="overview-section-title">
        {translate("Contribution room")} <span>{translate("Registered accounts · CRA limits")}</span>
      </h2>}
      {(showTfsa || showRrsp || showFhsa) && <section className="kpi-grid">
        {showTfsa && <button
          type="button"
          className="kpi-card overview-room-card"
          onClick={() => onNavigate("tfsa")}
          title={translate("Click to view TFSA details")}
        >
          <span className="overview-card-heading">
            <span className="kpi-label">{translate("TFSA Room")}</span>
            {tfsaRoomEstimated ? (
              <span className="status info">{translate("Estimate")}</span>
            ) : tfsaStatus && tfsaStatus !== "normal" ? (
              <span className={`room-badge ${tfsaStatus}`}>{tfsaStatus.replace("-", " ")}</span>
            ) : (
              <span className="status info">{translate("Tax-Free")}</span>
            )}
          </span>
          <span className="kpi-val">
            {formatMoney(tfsaRemaining)}
          </span>
          <span className="kpi-sub">
            {translate("of")} <strong className="num">{formatMoney(tfsaAvailable)}</strong> {translate("in opening room and annual limits")}
          </span>
          {tfsaStatus === "over-limit" && (
            <span className={tfsaRoomEstimated ? "kpi-sub" : "kpi-sub negative"}>
              <strong className="num">{formatMoney(tfsaSummary.over_contribution_amount)}</strong> {tfsaRoomEstimated ? translate("possible excess") : translate("over the limit")}
            </span>
          )}
          <span className="room-progress-wrap">
            <span className="room-progress-track">
              <span className="room-progress-fill" style={{ width: `${tfsaUsedPct}%`, background: tfsaBarColor }} />
            </span>
            <span className="room-progress-meta">
              <span>{formatFixed(tfsaUsedPct, 1)}{translate("% utilized")}</span>
              <span>{formatFixed(100 - tfsaUsedPct, 1)}{translate("% left")}</span>
            </span>
          </span>
        </button>}

        {showRrsp && <button
          type="button"
          className="kpi-card overview-room-card"
          onClick={() => onNavigate("rrsp")}
          title={translate("Click to view RRSP details")}
        >
          <span className="overview-card-heading">
            <span className="kpi-label">{translate("RRSP Room")}</span>
            {rrspStatus && rrspStatus !== "normal" ? (
              <span className={`room-badge ${rrspStatus}`}>{rrspStatus.replace("-", " ")}</span>
            ) : (
              <span className="status info">{translate("Tax-Deferred")}</span>
            )}
          </span>
          <span className="kpi-val">
            {formatMoney(rrspRemaining)}
          </span>
          <span className="kpi-sub">
            {translate("of")} <strong className="num">{formatMoney(rrspAvailable)}</strong> {translate("deduction limit")}
          </span>
          <span className="room-progress-wrap">
            <span className="room-progress-track">
              <span className="room-progress-fill" style={{ width: `${rrspUsedPct}%`, background: rrspBarColor }} />
            </span>
            <span className="room-progress-meta">
              <span>{formatFixed(rrspUsedPct, 1)}{translate("% utilized")}</span>
              <span>{formatFixed(100 - rrspUsedPct, 1)}{translate("% left")}</span>
            </span>
          </span>
        </button>}

        {showFhsa && <FhsaOverviewCard summary={fhsaSummary} onNavigate={onNavigate} />}
      </section>}

      {(showTfsa || showRrsp || showRetirement) && <details className="overview-guidance">
        <summary>{translate("About registered accounts & retirement")}</summary>
        <div className="overview-guidance-grid">
          {showTfsa && <div>
            <h3>{translate("TFSA")}</h3>
            <p>{translate("Growth, interest, and dividends earned inside your TFSA are tax-free.")}</p>
            <button type="button" className="link" onClick={() => onNavigate("tfsa")}>{translate("View TFSA details")} <ArrowUpRight size={13} /></button>
          </div>}
          {showRrsp && <div>
            <h3>{translate("RRSP")}</h3>
            <p>{translate("Eligible contributions can reduce your taxable income. Withdrawals are generally taxable.")}</p>
            <button type="button" className="link" onClick={() => onNavigate("rrsp")}>{translate("View RRSP details")} <ArrowUpRight size={13} /></button>
          </div>}
          {showRetirement && <div>
            <h3>{translate("Retirement planning")}</h3>
            <p>{translate("Explore how QPP, Old Age Security, and your savings work together.")}</p>
            <button type="button" className="link" onClick={() => onNavigate("retirement")}>{translate("View retirement plan")} <ArrowUpRight size={13} /></button>
          </div>}
        </div>
      </details>}

      {/* Collapsible Portfolio & Wealth Analytics Section */}
      {totalChartCount > 0 && <CollapsibleChartSection
        title={translate("Charts & trends")}
        subtitle={translate("Allocation, balances, cash flow, and spending")}
        storageKey="finglass_collapse_overview_charts"
        defaultOpen={false}
        chartCount={totalChartCount}
        icon={TrendingUp}
        style={{ marginTop: "2rem", marginBottom: "2rem" }}
      >
        <div className="chart-grid">
          {showHoldings && <ChartCard
            title={translate("Portfolio Allocation")}
            subtitle={translate("Market value distribution by symbol")}
            height={260}
            empty={!allocationChartData}
            emptyIcon={PieChart}
            emptyMessage={translate("No holdings available to compute allocation.")}
          >
            {allocationChartData && (
              <Doughnut data={allocationChartData} options={allocationChartOptions} />
            )}
          </ChartCard>}

          {showHoldings && <ChartCard
            title={translate("Market Value by Account")}
            subtitle={translate("Current asset valuation across brokerages")}
            height={260}
            empty={!accountsChartData}
            emptyIcon={Landmark}
            emptyMessage={translate("No investment accounts configured.")}
          >
            {accountsChartData && (
              <Bar data={accountsChartData} options={accountsChartOptions} />
            )}
          </ChartCard>}

          {showChequing && <ChartCard
            title={translate("Monthly Cash Flow")}
            subtitle={translate("WealthSimple chequing flow (in vs out vs savings)")}
            height={260}
            empty={!cheqFlowChartData}
            emptyIcon={Wallet}
            emptyMessage={translate("No chequing transaction data imported yet.")}
          >
            {cheqFlowChartData && (
              <Bar data={cheqFlowChartData} options={cheqFlowChartOptions} />
            )}
          </ChartCard>}

          {showCredit && <ChartCard
            title={translate("Credit Card Spend Trend")}
            subtitle={translate("Total monthly expenses across credit cards")}
            height={260}
            empty={!ccMonthlyChartData}
            emptyIcon={CreditCard}
            emptyMessage={translate("No credit card statement data imported yet.")}
          >
            {ccMonthlyChartData && (
              <Bar data={ccMonthlyChartData} options={ccMonthlyChartOptions} />
            )}
          </ChartCard>}

          {showNetWorthChart && (
            <ChartCard
              title={translate("Net Worth Growth Curve")}
              subtitle={translate("Milestones timeline over recorded snapshots")}
              badge={`${netWorthChronological.length} ${translate("snapshots")}`}
              height={260}
              style={{ gridColumn: "1 / -1" }}
            >
              <Line data={netWorthChartData} options={netWorthChartOptions} />
            </ChartCard>
          )}
        </div>
      </CollapsibleChartSection>}

      {/* Top Holdings & Accounts Grid */}
      {showHoldings && <div className="overview-tables">
        {/* Top Holdings Panel */}
        <section className="panel" style={{ margin: 0 }}>
          <div className="panel-header">
            <h3>{translate("Top Holdings")}</h3>
            <button type="button" className="link" onClick={() => onNavigate("holdings")}>
              {translate("View All Positions →")}
            </button>
          </div>

          {!dashboard?.top_holdings?.length ? (
            <EmptyState icon={Layers}>
              <p>{translate("Your holdings will show up here once you add a position.")}</p>
              <button type="button" onClick={() => onNavigate("holdings")}>{translate("Set up holdings")}</button>
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Symbol")}</th>
                    <th>{translate("Security Name")}</th>
                    <th className="num">{translate("Shares")}</th>
                    <th className="num">{translate("Market Val")}</th>
                    <th className="num">{translate("Return")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(dashboard?.top_holdings || []).slice(0, 7).map((h) => {
                    const ret = Number(h.unrealized_return || 0);
                    return (
                      <tr key={h.symbol}>
                        <td>
                          {showAcb ? <button
                            type="button"
                            className="link mono"
                            style={{ padding: 0, fontWeight: 700 }}
                            onClick={() => onNavigate("acb", { symbol: h.symbol })}
                          >
                            {h.symbol}
                          </button> : <span className="mono">{h.symbol}</span>}
                        </td>
                        <td style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {h.security_name || "-"}
                        </td>
                        <td className="num">{formatFixed(Number(h.quantity), 2)}</td>
                        <td className="num font-bold">{formatMoney(h.market_value)}</td>
                        <td className={`num ${ret >= 0 ? "text-positive" : "text-negative"}`}>
                          {formatMoney(ret)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Accounts Breakdown */}
        <section className="panel" style={{ margin: 0 }}>
          <div className="panel-header">
            <h3>{translate("Accounts Breakdown")}</h3>
            <button type="button" className="link" onClick={() => onNavigate("holdings")}>
              {translate("Manage Accounts →")}
            </button>
          </div>

          {!dashboard?.accounts?.length ? (
            <EmptyState icon={Landmark}>
              <p>{translate("Account totals will appear after you add your first position.")}</p>
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Account")}</th>
                    <th>{translate("Type")}</th>
                    <th className="num">{translate("Positions")}</th>
                    <th className="num">{translate("Market Value")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(dashboard?.accounts || []).map((acc, idx) => (
                    <tr key={idx}>
                      <td>
                        <strong>{acc.account_name}</strong>
                      </td>
                      <td>
                        <span className="status info">{translate(acc.account_type) || translate("Standard")}</span>
                      </td>
                      <td className="num">{acc.positions}</td>
                      <td className="num font-bold">{formatMoney(acc.market_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>}

      <h2 className="overview-section-title">{translate("Quick access")}</h2>
      <div className="overview-quick-links">
        {quickLinks.map(({ view, label, icon: Icon }) => (
          <button key={view} type="button" className="overview-quick-link" onClick={() => onNavigate(view)}>
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        ))}
        <ImportButton onClick={onImport} className="overview-quick-link" />
        {!quickLinks.length && !onImport && (
          <button type="button" className="overview-quick-link" onClick={() => onNavigate("settings")}>
            {translate("Settings & Features")} <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
