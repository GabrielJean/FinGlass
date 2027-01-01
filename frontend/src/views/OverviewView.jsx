import { SortHeader, useTableSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort.js";
import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo, useCallback } from "react";
import { api } from "../api";
import { ImportButton } from "../components/ImportButton";
import { ActionNotice } from "../components/ActionNotice";
import { EmptyState } from "../components/EmptyState";
import { formatMoney, formatDate } from "../utils/formatters";
import { describeQuoteRefresh } from "../utils/holdingValuation";
import { useActionNotice } from "../utils/useActionNotice";
import { getFhsaSummaryDisplay } from "../utils/fhsaDisplay";
import {
  TrendingUp,
  Wallet,
  CreditCard,
  RefreshCw,
  ArrowUpRight,
  Landmark,
  Banknote,
  Compass,
  Scale,
  PieChart,
} from "lucide-react";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";
import { PortfolioSummary, hasValuedPositions } from "../components/PortfolioSummary";

const statusLabels = {
  "over-limit": translate("Over limit"),
  "near-limit": translate("Near limit"),
  full: translate("Limit reached"),
};

function RoomProgress({ limit, used, rrsp = false }) {
  const percent = limit > 0 && Number.isFinite(used) ? Math.min(100, Math.max(0, used / limit * 100)) : null;
  if (percent == null) return null;
  return (
    <span className="room-progress-wrap">
      <span className="room-progress-track">
        <span className="room-progress-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="room-progress-meta">
        <span>{formatFixed(percent, 1)}{translate("% utilized")}</span>
        <span>{!rrsp ? translate("Total room {amount}", { amount: formatMoney(limit) }) : translate("Limit {amount}", { amount: formatMoney(limit) })}</span>
      </span>
    </span>
  );
}

export function RoomCard({ type, summary, onNavigate }) {
  const tfsa = type === "tfsa";
  const remaining = (tfsa ? null : summary?.deduction_limit_remaining) ?? summary?.total_remaining ?? summary?.current_year_room;
  const configured = summary?.configured ?? summary?.opening_balance_configured;
  const available = configured !== false && Number.isFinite(remaining);
  const estimated = tfsa && summary?.opening_balance_confirmed === false;
  const status = summary?.room_status;
  // A refund of prior RRSP contributions can restore more than the opening room.
  const limit = Math.max(summary?.year_start_room, remaining);
  const used = limit - remaining;
  return (
    <button type="button" className="kpi-card overview-room-card" onClick={() => onNavigate(type)}>
      <span className="overview-card-heading">
        <span className="kpi-label">{tfsa ? translate("TFSA") : translate("RRSP")} {summary?.current_year}</span>
        <ArrowUpRight size={16} aria-hidden="true" />
      </span>
      <span className="kpi-sub">{tfsa ? translate("Contribution room remaining") : translate("Deduction limit remaining")}</span>
      <span className="kpi-val">{available ? formatMoney(remaining) : translate("Not available")}</span>
      {configured === false && <span className="kpi-sub">{tfsa ? translate("Set your starting room") : translate("Set your deduction limit")}</span>}
      {available && <>
        {estimated && <span className="status info">{translate("Estimate")}</span>}
        {statusLabels[status] && <span className={`room-badge ${status}`}>{statusLabels[status]}</span>}
        {tfsa && status === "over-limit" && summary.over_contribution_amount != null && (
          <span className="kpi-sub negative">
            {formatMoney(summary.over_contribution_amount)} {estimated ? translate("possible excess") : translate("over the limit")}
          </span>
        )}
        <RoomProgress limit={limit} used={used} rrsp={!tfsa} />
      </>}
    </button>
  );
}

export function FhsaOverviewCard({ summary, onNavigate }) {
  const room = getFhsaSummaryDisplay((summary?.configured ?? summary?.opening_balance_configured) === false ? null : summary);
  const money = (amount) => amount == null ? translate("Not available") : formatMoney(amount);
  return (
    <button type="button" className="kpi-card overview-room-card" onClick={() => onNavigate("fhsa")} title={translate("Click to view FHSA details")}>
      <span className="overview-card-heading">
        <span className="kpi-label">{translate("FHSA")} {summary?.current_year}</span>
        <ArrowUpRight size={16} aria-hidden="true" />
      </span>
      <span className="kpi-sub">{translate("Regular participation room remaining")}</span>
      <span className="kpi-val">{money(room.regularRoomRemaining)}</span>
      {summary?.room_calculation_uncertain && <span className="status info">{translate("Reconciliation needed")}</span>}
      <span className="kpi-sub">{translate("Re-participation room:")} {money(room.reParticipationRoomRemaining)}</span>
      <span className="kpi-sub">{translate("Lifetime room:")} {money(room.lifetimeRemaining)}</span>
      {room.regularRoomRemaining != null && Number.isFinite(summary?.total_remaining) && (
        <RoomProgress limit={summary.total_available_room} used={summary.total_available_room - summary.total_remaining} />
      )}
    </button>
  );
}

export function OverviewView({ features = {}, onNavigate, onImport }) {
  const sort = useTableSort();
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
      setDashboard(dash.status === "fulfilled" ? dash.value : null);
      setTfsaSummary(tfsa.status === "fulfilled" ? tfsa.value : null);
      setRrspSummary(rrsp.status === "fulfilled" ? rrsp.value : null);
      setFhsaSummary(fhsa.status === "fulfilled" ? fhsa.value : null);
      setCcDashboard(cc.status === "fulfilled" ? cc.value : null);
      setCheqDashboard(cheq.status === "fulfilled" ? cheq.value : null);
      if (nw.status === "fulfilled") {
        const rows = Array.isArray(nw.value) ? nw.value : (nw.value?.history || nw.value?.rows || []);
        setNetWorthHistory(rows);
      } else {
        setNetWorthHistory([]);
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
      // Keep the dated snapshot visible and preserve the open accounts and charts.
      const refreshed = await api.holdings.getDashboard();
      setDashboard(refreshed);
      setRefreshNotice(describeQuoteRefresh(res), res.rows_skipped ? "warning" : "success");
    } catch (err) {
      setRefreshNotice(`${translate("Could not refresh quotes.")} ${err.message}`, "warning");
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const hasHoldings = showHoldings && dashboard?.summary?.positions > 0;
  const showPortfolioData = hasHoldings && hasValuedPositions(dashboard.summary);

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
  const totalChartCount = (showPortfolioData ? 2 : 0) + Number(showChequing) + Number(showCredit) + Number(showNetWorthChart);
  const quickLinks = [
    { enabled: showChequing, view: "chequing", label: translate("Chequing & cash flow"), icon: Wallet },
    { enabled: showCredit, view: "credit-card", label: translate("Credit card spending"), icon: CreditCard },
    { enabled: showAcb, view: "acb", label: translate("ACB & capital gains"), icon: TrendingUp },
    { enabled: features.paycheck_tracker, view: "paychecks", label: translate("Paychecks"), icon: Banknote },
    { enabled: showNetWorth, view: "net-worth", label: translate("Net worth"), icon: Scale },
    { enabled: showRetirement, view: "retirement", label: translate("Retirement planning"), icon: Compass },
  ].filter(({ enabled }) => enabled);

  const hasRegistered = showTfsa || showRrsp || showFhsa;
  const quickAccess = !quickLinks.length && !onImport && !hasRegistered && !showHoldings ? (
    <section className="panel">
      <EmptyState icon={Compass}>
        <h2>{translate("Choose your tools")}</h2>
        <p>{translate("Choose which features appear in the sidebar and on your Overview.")}</p>
        <button type="button" onClick={() => onNavigate("settings")}>{translate("Settings & Features")}</button>
      </EmptyState>
    </section>
  ) : (
    <>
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
    </>
  );

  if (loading) {
    return <div className="loading">{translate("Loading overview…")}</div>;
  }

  return (
    <div className="overview-page">
      <header className="overview-header">
        <h1>{translate("Overview")}</h1>
        {hasHoldings && <div className="overview-snapshot">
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

      {!showHoldings && !hasRegistered && quickAccess}
      {showHoldings && <PortfolioSummary
        dashboard={dashboard}
        chartTheme={chartTheme}
        onOpen={() => onNavigate("holdings")}
        onImport={onImport && (() => onImport({ category: "holdings" }))}
        onRetry={() => loadData()}
      />}

      {hasRegistered && <>
        <h2 className="overview-section-title">{translate("Registered accounts")}</h2>
        <section className="overview-rooms">
          {showTfsa && <RoomCard type="tfsa" summary={tfsaSummary} onNavigate={onNavigate} />}
          {showRrsp && <RoomCard type="rrsp" summary={rrspSummary} onNavigate={onNavigate} />}
          {showFhsa && <FhsaOverviewCard summary={fhsaSummary} onNavigate={onNavigate} />}
        </section>
      </>}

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
        subtitle={null}
        storageKey="finglass_collapse_overview_charts"
        defaultOpen={false}
        chartCount={totalChartCount}
        icon={TrendingUp}
        style={{ marginTop: "2rem", marginBottom: "2rem" }}
      >
        <div className="chart-grid">
          {showPortfolioData && <ChartCard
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

          {showPortfolioData && <ChartCard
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

      {showPortfolioData && (
        <section className="panel overview-holdings">
          <div className="panel-header">
            <h3>{translate("Top Holdings")}</h3>
            <button type="button" className="link" onClick={() => onNavigate("holdings")}>
              {translate("View All Positions →")}
            </button>
          </div>

          {!dashboard?.top_holdings?.length ? (
            <EmptyState icon={PieChart}>
              <p>{translate("Your holdings will show up here once you add a position.")}</p>
              <button type="button" onClick={() => onNavigate("holdings")}>{translate("Set up holdings")}</button>
            </EmptyState>
          ) : (
            <div className="table-wrap table-scroll">
              <table>
                <thead>
                  <tr>
                    <SortHeader sort={sort} column={0}>{translate("Symbol")}</SortHeader>
                    <SortHeader sort={sort} column={1}>{translate("Security Name")}</SortHeader>
                    <SortHeader sort={sort} column={2} className="num">{translate("Shares")}</SortHeader>
                    <SortHeader sort={sort} column={3} className="num">{translate("Market value (CAD)")}</SortHeader>
                    <SortHeader sort={sort} column={4} className="num">{translate("Unrealized gain or loss")}</SortHeader>
                  </tr>
                </thead>
                <tbody>
                  {sort.ordered((dashboard?.top_holdings || []).slice(0, 7), [
                  h => h.symbol, h => h.security_name, numeric("quantity"), numeric("market_value"), numeric("unrealized_return"),
                ]).map((h) => {
                    const ret = h.unrealized_return;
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
                        <td className={`num ${ret > 0 ? "text-positive" : ret < 0 ? "text-negative" : ""}`}>
                          {ret == null ? translate("Unavailable") : formatMoney(ret)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {(showHoldings || hasRegistered) && quickAccess}
    </div>
  );
}
