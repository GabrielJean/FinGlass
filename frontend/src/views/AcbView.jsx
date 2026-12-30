import { formatFixed, translate } from "../i18n.js";
import React, { useEffect, useState, useMemo } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatMoney, formatDate } from "../utils/formatters";
import { TrendingUp, Plus, Trash2, ArrowLeft } from "lucide-react";
import { Bar, Line } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";
import { ChartCard } from "../components/charts/ChartCard";

export function AcbView({ initialSymbol = null, onImport }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, commonTooltipOptions, commonScaleOptions } = chartTheme;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  const [securities, setSecurities] = useState([]);
  const [transactionTypes, setTransactionTypes] = useState([]);
  const [selectedSecurity, setSelectedSecurity] = useState(initialSymbol);
  const [ledgerRows, setLedgerRows] = useState([]);
  const [ledgerSummary, setLedgerSummary] = useState(null);

  // Modal
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState(null);
  const [txForm, setTxForm] = useState({
    security: "",
    trade_date: new Date().toISOString().split("T")[0],
    transaction_type: "Buy",
    shares: "",
    amount: "",
    commission: "0",
    memo: "",
  });

  const loadSecurities = async () => {
    setLoading(true);
    setError("");
    try {
      const [secRes, typesRes] = await Promise.all([
        api.acb.getSecurities(),
        api.acb.getTransactionTypes(),
      ]);
      setSecurities(Array.isArray(secRes) ? secRes : (secRes?.securities || []));
      setTransactionTypes(Array.isArray(typesRes) ? typesRes : (typesRes?.transaction_types || []));
      if (selectedSecurity) {
        await loadLedger(selectedSecurity);
      }
    } catch (err) {
      setError(err.message || translate("Failed to load ACB data."));
    } finally {
      setLoading(false);
    }
  };

  const loadLedger = async (symbol) => {
    try {
      const res = await api.acb.getLedger(symbol);
      const rows = Array.isArray(res) ? res : (res.rows || []);
      setLedgerRows(rows);
      if (rows.length > 0) {
        const last = rows[rows.length - 1];
        const totalGains = rows.reduce((sum, r) => sum + Number(r.capital_gain || 0), 0);
        setLedgerSummary({
          shares: last.share_balance,
          acb: last.acb,
          acb_per_share: last.acb_per_share,
          capital_gain: totalGains,
        });
      } else {
        setLedgerSummary(null);
      }
    } catch (err) {
      setError(err.message || translate("Failed to load ledger for") + " " + symbol);
    }
  };

  useEffect(() => {
    loadSecurities();
  }, []);

  const handleSelectSecurity = async (sym) => {
    setSelectedSecurity(sym);
    if (sym) {
      await loadLedger(sym);
    } else {
      setLedgerRows([]);
      setLedgerSummary(null);
    }
  };

  const handleSaveTransaction = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        security: txForm.security.trim().toUpperCase(),
        trade_date: txForm.trade_date,
        transaction_type: txForm.transaction_type,
        shares: Number(txForm.shares || 0),
        amount: Number(txForm.amount || 0),
        commission: Number(txForm.commission || 0),
        memo: txForm.memo,
      };

      if (editingTx) {
        await api.acb.updateTransaction(editingTx.id, payload);
        setNotice(`${translate("Updated transaction for")} ${payload.security}.`);
      } else {
        await api.acb.createTransaction(payload);
        setNotice(`${translate("Added transaction for")} ${payload.security}.`);
      }

      setIsTxModalOpen(false);
      setEditingTx(null);
      loadSecurities();
      if (selectedSecurity) loadLedger(selectedSecurity);
    } catch (err) {
      setError(err.message || translate("Failed to save transaction."));
    }
  };

  const handleDeleteTx = async (id) => {
    if (!window.confirm(translate("Delete this transaction?"))) return;
    try {
      await api.acb.deleteTransaction(id);
      setNotice(translate("Transaction deleted."));
      if (selectedSecurity) loadLedger(selectedSecurity);
      loadSecurities();
    } catch (err) {
      setError(err.message || translate("Failed to delete transaction."));
    }
  };

  const openAddModal = (defaultSymbol = "") => {
    setEditingTx(null);
    setTxForm({
      security: defaultSymbol || selectedSecurity || "",
      trade_date: new Date().toISOString().split("T")[0],
      transaction_type: "Buy",
      shares: "",
      amount: "",
      commission: "0",
      memo: "",
    });
    setIsTxModalOpen(true);
  };

  // Chart 1: Securities ACB Distribution
  const securitiesChartData = useMemo(() => {
    if (!securities.length) return null;
    const sorted = [...securities].sort(
      (a, b) => Number(b.acb || b.total_acb || 0) - Number(a.acb || a.total_acb || 0)
    );
    return {
      labels: sorted.map((s) => s.security),
      datasets: [
        {
          label: translate("Adjusted Cost Base"),
          data: sorted.map((s) => Number(s.acb || s.total_acb || 0)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    };
  }, [chartTheme, securities]);

  const securitiesChartOptions = useMemo(() => {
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
            label: (ctx) => `${translate("ACB:")} ${formatMoney(ctx.raw)}`,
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

  // Chart 2: Detailed Security Ledger Progression
  const ledgerChartData = useMemo(() => {
    if (!ledgerRows.length) return null;
    return {
      labels: ledgerRows.map((r) => formatDate(r.trade_date)),
      datasets: [
        {
          label: translate("Running ACB ($)"),
          data: ledgerRows.map((r) => Number(r.acb || 0)),
          borderColor: CHART_COLORS.accent,
          backgroundColor: CHART_COLORS.accentLineFill,
          fill: true,
          tension: 0.25,
          yAxisID: "y",
          pointRadius: 4,
          pointBackgroundColor: CHART_COLORS.accent,
        },
        {
          label: translate("Shares"),
          data: ledgerRows.map((r) => Number(r.share_balance || 0)),
          borderColor: CHART_COLORS.secondary,
          backgroundColor: "transparent",
          borderDash: [5, 5],
          tension: 0.25,
          yAxisID: "y1",
          pointRadius: 3,
          pointBackgroundColor: CHART_COLORS.secondary,
        },
      ],
    };
  }, [chartTheme, ledgerRows]);

  const ledgerChartOptions = useMemo(() => {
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
          },
        },
        tooltip: {
          ...commonTooltipOptions,
          callbacks: {
            label: (ctx) => {
              if (ctx.datasetIndex === 0) {
                return `${translate("Running ACB:")} ${formatMoney(ctx.raw)}`;
              }
              return `${translate("Shares:")} ${formatFixed(Number(ctx.raw), 4)}`;
            },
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
          position: "left",
          ticks: {
            ...commonScaleOptions.ticks,
            callback: (val) => formatCompactMoney(val),
          },
        },
        y1: {
          ...commonScaleOptions,
          position: "right",
          grid: { display: false },
          ticks: {
            ...commonScaleOptions.ticks,
            color: CHART_COLORS.secondary,
          },
        },
      },
    };
  }, [chartTheme]);

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("CRA ADJUSTED COST BASE (ACB)")}</p>
          <h1>{translate("ACB & Capital Gains Tracker")}</h1>
          <p>
            {translate("Track tax basis, return of capital, and realized capital gains for Canadian non-registered portfolios.")}
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <ImportButton onClick={onImport} />
          {selectedSecurity && (
            <button
              type="button"
              className="secondary"
              onClick={() => handleSelectSecurity(null)}
            >
              <ArrowLeft size={15} />
              {translate("All Securities")}
            </button>
          )}
          <button
            type="button"
            onClick={() => openAddModal(selectedSecurity)}
          >
            <Plus size={15} />
            {translate("Record Trade")}
          </button>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">🧾</div>
        <div>
          <h4 className="friendly-explainer-title">{translate("How Cost Basis (ACB) Works")}</h4>
          <p className="friendly-explainer-text">
            <strong>{translate("ACB (Adjusted Cost Base)")}</strong> {translate("is simply the true total price you paid for your shares (including commissions and reinvested distributions). When you sell shares in a taxable account, the CRA only taxes your profit above your ACB. Tracking this accurately ensures you never pay tax twice on the same dollars!")}
          </p>
        </div>
      </div>

      {/* Main View: Security List vs Security Ledger Drill-down */}
      {!selectedSecurity ? (
        <>
          {/* Collapsible Securities ACB Chart */}
          <CollapsibleChartSection
            title={translate("Cost Basis Distribution")}
            subtitle={translate("Capital invested across non-registered securities")}
            storageKey="finglass_collapse_acb_securities_chart"
            chartCount={1}
            icon={TrendingUp}
          >
            <ChartCard
              title={translate("Securities by Adjusted Cost Base")}
              subtitle={translate("Total capital cost invested per security")}
              height={260}
              empty={!securitiesChartData}
              emptyMessage={translate("No securities recorded with ACB history.")}
            >
              {securitiesChartData && (
                <Bar data={securitiesChartData} options={securitiesChartOptions} />
              )}
            </ChartCard>
          </CollapsibleChartSection>

          <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div className="panel-header" style={{ padding: "1.25rem 1.5rem 0.75rem" }}>
              <h3>{translate("Tracked Securities")}</h3>
              <span className="fine">{securities.length} {translate("securities with cost-basis history")}</span>
            </div>

            {loading ? (
              <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading securities...")}</div>
            ) : securities.length === 0 ? (
              <EmptyState icon={TrendingUp}>
                <h3>{translate("No ACB transactions yet")}</h3>
                <p>{translate("Record a trade above or import your brokerage activities CSV to calculate cost basis.")}</p>
              </EmptyState>
            ) : (
                <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("Securities cost basis")}>
                <table>
                  <thead>
                    <tr>
                      <th>{translate("Symbol")}</th>
                      <th className="num">{translate("Transactions")}</th>
                      <th className="num">{translate("Current Shares")}</th>
                      <th className="num">{translate("Total ACB")}</th>
                      <th className="num">{translate("ACB Per Share")}</th>
                      <th className="num">{translate("Realized Gain/Loss")}</th>
                      <th style={{ textAlign: "center" }}>{translate("Ledger")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(securities) ? securities : []).map((s) => {
                      const realized = Number(s.realized_capital_gain || 0);
                      const shares = Number(s.share_balance || 0);
                      const acb = Number(s.acb || s.total_acb || 0);
                      const acbPerShare = Number(s.acb_per_share || 0);

                      return (
                        <tr key={s.security}>
                          <td>
                            <strong className="mono" style={{ fontSize: "1rem", color: "var(--accent)" }}>
                              {s.security}
                            </strong>
                          </td>
                          <td className="num">{s.transaction_count || s.count || "-"}</td>
                          <td className="num">{formatFixed(shares, 4)}</td>
                          <td className="num font-bold">{formatMoney(acb)}</td>
                          <td className="num">{formatFixed(acbPerShare, 4, true)}</td>
                          <td className={`num font-bold ${realized >= 0 ? "text-positive" : "text-negative"}`}>
                            {formatMoney(realized)}
                          </td>
                          <td style={{ textAlign: "center" }}>
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: "0.35rem 0.75rem", fontSize: "0.82rem" }}
                              onClick={() => handleSelectSecurity(s.security)}
                            >
                              {translate("View Ledger →")}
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
        </>
      ) : (
        /* Detailed Security Ledger */
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginBottom: "1.5rem" }}>
            <span className="status positive" style={{ fontSize: "1rem", padding: "0.4rem 0.8rem" }}>
              {selectedSecurity}
            </span>
            <span className="fine">{translate("CRA Chronological Ledger & Running Cost Basis")}</span>
          </div>

          {ledgerSummary && (
            <section className="kpi-grid">
              <div className="kpi-card">
                <span className="kpi-label">{translate("Current Shares")}</span>
                <span className="kpi-val">{formatFixed(Number(ledgerSummary.shares || 0), 4)}</span>
                <span className="kpi-sub">{translate("Total active position")}</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">{translate("Running ACB")}</span>
                <span className="kpi-val">{formatMoney(ledgerSummary.acb || 0)}</span>
                <span className="kpi-sub">
                  {translate("Per share:")} <strong className="num">{formatFixed(Number(ledgerSummary.acb_per_share || 0), 4, true)}</strong>
                </span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">{translate("Realized Capital Gain")}</span>
                <span className={`kpi-val ${Number(ledgerSummary.capital_gain || 0) >= 0 ? "text-positive" : "text-negative"}`}>
                  {formatMoney(ledgerSummary.capital_gain || 0)}
                </span>
                <span className="kpi-sub">{translate("Reportable on Schedule 3")}</span>
              </div>
            </section>
          )}

          {/* Collapsible Ledger Progression Chart */}
          <CollapsibleChartSection
            title={`${selectedSecurity} ${translate("Cost Basis & Share History")}`}
            subtitle={translate("Chronological progression of running ACB and position size")}
            storageKey={`finglass_collapse_acb_ledger_${selectedSecurity}`}
            chartCount={1}
            icon={TrendingUp}
          >
            <ChartCard
              title={translate("Running ACB vs Share Position")}
              subtitle={translate("Dual-axis trajectory tracking cumulative cost and units")}
              height={260}
              empty={!ledgerChartData}
              emptyMessage={translate("No ledger rows available.")}
            >
              {ledgerChartData && (
                <Line data={ledgerChartData} options={ledgerChartOptions} />
              )}
            </ChartCard>
          </CollapsibleChartSection>

          <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("Security transaction ledger")}>
              <table>
                <thead>
                  <tr>
                    <th>{translate("Date")}</th>
                    <th>{translate("Type")}</th>
                    <th className="num">{translate("Shares")}</th>
                    <th className="num">{translate("Price")}</th>
                    <th className="num">{translate("Fee")}</th>
                    <th className="num">{translate("Amount")}</th>
                    <th className="num">{translate("Run Shares")}</th>
                    <th className="num">{translate("Run ACB")}</th>
                    <th className="num">{translate("Gain/Loss")}</th>
                    <th style={{ textAlign: "center", width: "65px" }}>{translate("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(Array.isArray(ledgerRows) ? ledgerRows : []).map((r, idx) => {
                    const gain = Number(r.capital_gain || 0);

                    return (
                      <tr key={r.id || idx}>
                        <td className="mono">{formatDate(r.trade_date)}</td>
                        <td>
                          <span className={`status ${r.transaction_type === "Buy" ? "positive" : r.transaction_type === "Sell" ? "negative" : "info"}`}>
                            {translate(r.transaction_type)}
                          </span>
                        </td>
                        <td className="num">{formatFixed(Number(r.shares || 0), 4)}</td>
                        <td className="num">{r.amount_per_share == null ? "—" : formatFixed(Number(r.amount_per_share), 4, true)}</td>
                        <td className="num">{Number(r.commission || 0) > 0 ? formatMoney(r.commission) : "-"}</td>
                        <td className="num font-bold">{formatMoney(r.amount)}</td>
                        <td className="num mono">{formatFixed(Number(r.share_balance || 0), 4)}</td>
                        <td className="num mono font-bold">{formatMoney(r.acb || 0)}</td>
                        <td className={`num font-bold ${gain > 0 ? "text-positive" : gain < 0 ? "text-negative" : ""}`}>
                          {gain !== 0 ? formatMoney(gain) : "-"}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {r.id && (
                            <button
                              type="button"
                              className="link destructive"
                              onClick={() => handleDeleteTx(r.id)}
                              title={translate("Delete trade")}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Record Trade Modal */}
      {isTxModalOpen && (
        <div className="modal-overlay" onClick={() => setIsTxModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("TRADE RECORD")}</p>
            <h2>{translate("Add Trade Transaction")}</h2>
            <form onSubmit={handleSaveTransaction} className="stack">
              <div className="form-grid-2">
                <label>
                  <span>{translate("Security Ticker")}</span>
                  <input
                    type="text"
                    required
                    placeholder={translate("e.g. VFV.TO")}
                    value={txForm.security}
                    onChange={(e) => setTxForm({ ...txForm, security: e.target.value.toUpperCase() })}
                  />
                </label>

                <label>
                  <span>{translate("Transaction Type")}</span>
                  <select
                    value={txForm.transaction_type}
                    onChange={(e) => setTxForm({ ...txForm, transaction_type: e.target.value })}
                  >
                    {(Array.isArray(transactionTypes) && transactionTypes.length > 0) ? (
                      transactionTypes.map((t) => (
                        <option key={t} value={t}>{translate(t)}</option>
                      ))
                    ) : (
                      <>
                        <option value="Buy">{translate("Buy")}</option>
                        <option value="Sell">{translate("Sell")}</option>
                        <option value="Return of Capital">{translate("Return of Capital")}</option>
                        <option value="Capital Gains Dividend">{translate("Capital Gains Dividend")}</option>
                        <option value="Reinvested Dividend">{translate("Reinvested Dividend")}</option>
                        <option value="Split">{translate("Split")}</option>
                      </>
                    )}
                  </select>
                </label>
              </div>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Shares")}</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder={translate("e.g. 50")}
                    value={txForm.shares}
                    onChange={(e) => setTxForm({ ...txForm, shares: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Total Amount (CAD)")}</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Commission / Trading Fee")}</span>
                  <input
                    type="number"
                    step="0.01"
                    value={txForm.commission}
                    onChange={(e) => setTxForm({ ...txForm, commission: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Trade Date")}</span>
                  <input
                    type="date"
                    required
                    value={txForm.trade_date}
                    onChange={(e) => setTxForm({ ...txForm, trade_date: e.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>{translate("Memo / Notes")}</span>
                <input
                  type="text"
                  placeholder={translate("e.g. Questrade regular purchase")}
                  value={txForm.memo}
                  onChange={(e) => setTxForm({ ...txForm, memo: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsTxModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Save Trade")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
