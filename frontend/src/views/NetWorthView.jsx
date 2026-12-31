import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo } from "react";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { EmptyState } from "../components/EmptyState";
import { formatMoney, formatDate } from "../utils/formatters";
import { Plus, Trash2, TrendingUp } from "lucide-react";
import { Line } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";

export function NetWorthView() {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [history, setHistory] = useState([]);
  const [historyRevision, setHistoryRevision] = useState(0);

  // Modal
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState({
    entry_date: new Date().toISOString().split("T")[0],
    amount: "",
    note: "",
  });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api.netWorth.getHistory(controller.signal).then((res) => {
      if (!controller.signal.aborted) setHistory(Array.isArray(res) ? res : (res?.history || res?.rows || []));
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err.message || translate("Failed to load net worth history."));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [historyRevision]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      await api.netWorth.createEntry({
        entry_date: form.entry_date,
        amount: form.amount,
        note: form.note,
      });
      setNotice(translate("Net worth snapshot recorded."));
      setIsOpen(false);
      setForm({
        entry_date: new Date().toISOString().split("T")[0],
        amount: "",
        note: "",
      });
      setHistoryRevision((previous) => previous + 1);
    } catch (err) {
      setError(err.message || translate("Failed to save entry."));
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm(translate("Delete this net worth snapshot?"))) return;
    try {
      await api.netWorth.deleteEntry(id);
      setNotice(translate("Snapshot deleted."));
      setHistoryRevision((previous) => previous + 1);
    } catch (err) {
      setError(err.message || translate("Failed to delete entry."));
    }
  };

  const sorted = [...(Array.isArray(history) ? history : [])].sort((a, b) => new Date(b.entry_date) - new Date(a.entry_date));
  const latest = sorted[0];
  const previous = sorted[1];
  const diff = latest && previous ? Number(latest.amount) - Number(previous.amount) : 0;
  const diffPct = previous && Number(previous.amount) > 0 ? (diff / Number(previous.amount)) * 100 : 0;

  // Chronological order for chart
  const chartChronological = useMemo(() => {
    return [...(Array.isArray(history) ? history : [])].sort((a, b) =>
      a.entry_date.localeCompare(b.entry_date)
    );
  }, [chartTheme, history]);

  const chartData = useMemo(() => {
    return {
      labels: chartChronological.map((item) => formatDate(item.entry_date)),
      datasets: [
        {
          label: translate("Net Worth"),
          data: chartChronological.map((item) => Number(item.amount || 0)),
          borderColor: CHART_COLORS.positive,
          backgroundColor: CHART_COLORS.lineFill,
          fill: true,
          tension: 0.3,
          pointRadius: chartChronological.length > 25 ? 2 : 4,
          pointHoverRadius: 6,
          pointBackgroundColor: CHART_COLORS.positive,
          pointBorderColor: CHART_COLORS.surface,
          pointBorderWidth: 2,
        },
      ],
    };
  }, [chartTheme, chartChronological]);

  const chartOptions = useMemo(() => {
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
            callback: (value) => formatCompactMoney(value),
          },
        },
      },
    };
  }, [chartTheme]);

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("HISTORICAL WEALTH MILESTONES")}</p>
          <h1>{translate("Net Worth Tracker")}</h1>
          <p>{translate("Track your assets minus liabilities over time with periodic wealth snapshots.")}</p>
        </div>

        <button type="button" onClick={() => setIsOpen(true)}>
          <Plus size={15} />
          {translate("Record Snapshot")}
        </button>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">📈</div>
        <div>
          <h4 className="friendly-explainer-title">{translate("How Net Worth is Calculated")}</h4>
          <p className="friendly-explainer-text">
            {translate("Net worth is what you own (investments, bank accounts and property) minus what you owe (credit cards, loans and mortgages). Compare your snapshots to see how it changes over time.")}
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{translate("Latest Recorded Net Worth")}</span>
          <span className="kpi-val" style={{ color: "var(--accent)" }}>
            {formatMoney(latest?.amount ?? 0)}
          </span>
          <span className="kpi-sub">
            {latest ? `${translate("As of")} ${formatDate(latest.entry_date)}` : translate("No balance recorded")}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Change Since Prior Snapshot")}</span>
          <span className={`kpi-val ${diff >= 0 ? "text-positive" : "text-negative"}`}>
            {diff >= 0 ? `+${formatMoney(diff)}` : formatMoney(diff)}
          </span>
          <span className={`kpi-sub ${diff >= 0 ? "positive" : "negative"}`}>
            {diffPct ? `${formatFixed(diffPct, 2)}${translate("% period change")}` : "-"}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Snapshots Logged")}</span>
          <span className="kpi-val">{history.length.toLocaleString(locale)}</span>
          <span className="kpi-sub">{translate("Lifetime timeline records")}</span>
        </div>
      </section>

      {/* Collapsible Net Worth Trajectory Chart */}
      <CollapsibleChartSection
        title={translate("Net Worth Growth Trajectory")}
        subtitle={translate("Historical timeline and valuation milestone progression")}
        storageKey="finglass_collapse_networth_chart"
        chartCount={1}
        icon={TrendingUp}
      >
        <ChartCard
          title={translate("Historical Net Worth")}
          subtitle={translate("Assets minus liabilities valuation progression")}
          badge={chartChronological.length ? `${chartChronological.length} ${translate("snapshots")}` : undefined}
          height={300}
          empty={chartChronological.length === 0}
          emptyMessage={translate("No snapshots recorded yet. Record your first snapshot to view your wealth curve.")}
        >
          {chartChronological.length > 0 && <Line data={chartData} options={chartOptions} />}
        </ChartCard>
      </CollapsibleChartSection>

      {/* History Table */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="panel-header" style={{ padding: "1.25rem 1.5rem 0.75rem" }}>
          <h3>{translate("Net Worth Progression")}</h3>
        </div>

        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading net worth data...")}</div>
        ) : sorted.length === 0 ? (
          <EmptyState icon={TrendingUp}>
            <h3>{translate("No net worth snapshots yet")}</h3>
            <p>{translate("Record your assets minus liabilities to start tracking your net worth over time.")}</p>
            <button type="button" onClick={() => setIsOpen(true)}>{translate("Record snapshot")}</button>
          </EmptyState>
        ) : (
          <div className="table-wrap" style={{ border: "none" }}>
            <table>
              <thead>
                <tr>
                  <th>{translate("Date")}</th>
                  <th className="num">{translate("Recorded Amount")}</th>
                  <th>{translate("Notes / Milestone")}</th>
                  <th style={{ textAlign: "center" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((item) => (
                  <tr key={item.id}>
                    <td className="mono">{formatDate(item.entry_date)}</td>
                    <td className="num font-bold" style={{ fontSize: "1rem" }}>
                      {formatMoney(item.amount)}
                    </td>
                    <td className="fine">{item.note || "-"}</td>
                    <td style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        className="link destructive"
                        onClick={() => handleDelete(item.id)}
                        title={translate("Delete snapshot")}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Snapshot Modal */}
      {isOpen && (
        <div className="modal-overlay" onClick={() => setIsOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("NEW WEALTH SNAPSHOT")}</p>
            <h2>{translate("Record Net Worth")}</h2>
            <form onSubmit={handleSave} className="stack">
              <div className="form-grid-2">
                <label>
                  <span>{translate("Net Worth Total (CAD)")}</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder={translate("e.g. 150000.00")}
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Snapshot Date")}</span>
                  <input
                    type="date"
                    required
                    value={form.entry_date}
                    onChange={(e) => setForm({ ...form, entry_date: e.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>{translate("Milestone Note (optional)")}</span>
                <input
                  type="text"
                  placeholder={translate("e.g. Year-end financial review")}
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Record Milestone")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

