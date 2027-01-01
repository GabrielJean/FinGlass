import { SortHeader, useTableSort, CompactSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort.js";
import { financialToday } from "../utils/financialCalendar.js";
import { locale, translate } from "../i18n.js";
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

import { FormDialog } from "../components/FormDialog";

const sharesFormat = new Intl.NumberFormat(locale, { minimumFractionDigits: 4, maximumFractionDigits: 6 });
const priceFormat = new Intl.NumberFormat(locale, {
  style: "currency", currency: "CAD", minimumFractionDigits: 4, maximumFractionDigits: 8,
});

function number(value) {
  return value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
}

function display(value, format = formatMoney) {
  return number(value) == null ? translate("Not available") : format(Number(value));
}

function sum(rows, key) {
  // Both endpoints return monetary figures rounded to four decimal places.
  if (rows.some(row => number(row[key]) == null)) return null;
  return rows.reduce((total, row) => total + Math.round(row[key] * 10000), 0) / 10000;
}

function perShare(row) {
  return number(row.share_balance) === 0 ? translate("No shares held") : display(row.acb_per_share, priceFormat.format);
}

function gainClass(value) {
  return value < 0 ? "text-negative" : value > 0 ? "text-positive" : "";
}

function CostSummary({ symbol, rows }) {
  const latest = rows.at(-1);
  const acb = display(symbol ? latest.acb : sum(rows, "acb"));
  const gain = sum(rows, symbol ? "capital_gain" : "realized_capital_gain");
  return (
    <section className="registered-summary">
      <div className="registered-headline">
        <div className="registered-primary">
          <h2>{translate("Adjusted cost base (CAD)")}</h2>
          <strong className="registered-amount" style={{ "--characters": acb.length }}>{acb}</strong>
          <span className="registered-status">{symbol
            ? translate("After the trade on {date}", { date: formatDate(latest.trade_date) })
            : translate("Across tracked non-registered securities")}</span>
        </div>
        <dl>
          {symbol ? <>
            <div><dt>{translate("Current Shares")}</dt><dd>{display(latest.share_balance, sharesFormat.format)}</dd></div>
            <div><dt>{translate("ACB Per Share")}</dt><dd>{perShare(latest)}</dd></div>
          </> : <div><dt>{translate("Tracked Securities")}</dt><dd>{rows.length.toLocaleString(locale)}</dd></div>}
          <div><dt>{translate("Realized gain or loss · all years")}</dt><dd className={gainClass(gain)}>{display(gain)}</dd></div>
        </dl>
      </div>
      <details>
        <summary>{translate("How Cost Basis (ACB) Works")}</summary>
        <p>{translate("A purchase adds the amount and commission to ACB. A sale removes the average cost of the shares sold. The ledger subtracts that cost and the selling commission from the proceeds to calculate the gain or loss.")}</p>
        <p>{translate("A return of capital reduces ACB. The ledger records any amount beyond the remaining ACB as a gain.")}</p>
      </details>
    </section>
  );
}

function CostTable({ symbol, rows, select, remove, busy }) {
  const label = symbol ? translate("Security transaction ledger") : translate("Securities cost basis");
  const sort = useTableSort();
  const fields = symbol ? [
    row => row.trade_date, row => translate(row.transaction_type), numeric("shares"), numeric("amount_per_share"),
    numeric("commission"), numeric("amount"), numeric("share_balance"), numeric("acb"), numeric("capital_gain"),
  ] : [
    row => row.security, numeric("transaction_count"), numeric("share_balance"), numeric("acb"),
    numeric("acb_per_share"), numeric("realized_capital_gain"),
  ];
  const columns = symbol ? [
    translate("Trade date"), translate("Transaction type"), translate("Shares"), translate("Price"),
    translate("Fee"), translate("Amount"), translate("Share balance"), translate("Running ACB"),
    translate("Gain/Loss"), translate("Actions"),
  ] : [
    translate("Symbol"), translate("Transactions"), translate("Current Shares"), translate("Total ACB"),
    translate("ACB Per Share"), translate("Realized Gain/Loss"), translate("Ledger"),
  ];
  return (
    <section className="acb-table">
      <h2>{label}</h2>
      <div className="table-wrap table-scroll" tabIndex={0} role="region" aria-label={label}>
        <CompactSort sort={sort} labels={columns.slice(0, -1)} />
        <table>
          <thead><tr>{columns.map((title, index) => (
            index === fields.length ? <th key={title} scope="col">{title}</th> :
              <SortHeader key={title} sort={sort} column={index} className={index >= (symbol ? 2 : 1) ? "num" : ""}>{title}</SortHeader>
          ))}</tr></thead>
          <tbody>
            {sort.ordered(rows, fields).map(row => {
              if (!symbol) return (
                <tr key={row.security}>
                  <td><strong>{row.security}</strong></td>
                  <td className="num" data-label={columns[1]}>{display(row.transaction_count, n => n.toLocaleString(locale))}</td>
                  <td className="num" data-label={columns[2]}>{display(row.share_balance, sharesFormat.format)}</td>
                  <td className="num" data-label={columns[3]}><strong>{display(row.acb)}</strong></td>
                  <td className="num" data-label={columns[4]}>{perShare(row)}</td>
                  <td className={`num ${gainClass(row.realized_capital_gain)}`} data-label={columns[5]}>{display(row.realized_capital_gain)}</td>
                  <td><button type="button" className="secondary" onClick={() => select(row.security)}
                    aria-label={translate("View ledger for {symbol}", { symbol: row.security })}>{translate("View Ledger →")}</button></td>
                </tr>
              );
              const date = formatDate(row.trade_date);
              const type = translate(row.transaction_type);
              const split = row.transaction_type === "Split";
              return (
                <tr key={row.id}>
                  <td><time dateTime={row.trade_date}>{date}</time></td>
                  <td>{type}</td>
                  <td className="num" data-label={split ? translate("Split ratio") : columns[2]}>
                    {split ? translate("× {ratio}", { ratio: display(row.shares, sharesFormat.format) }) : display(row.shares, sharesFormat.format)}
                  </td>
                  <td className="num" data-label={columns[3]}>{row.amount_per_share == null ? "—" : display(row.amount_per_share, priceFormat.format)}</td>
                  <td className="num" data-label={columns[4]}>{display(row.commission)}</td>
                  <td className="num" data-label={columns[5]}>{display(row.amount)}</td>
                  <td className="num" data-label={columns[6]}>{display(row.share_balance, sharesFormat.format)}</td>
                  <td className="num" data-label={columns[7]}><strong>{display(row.acb)}</strong></td>
                  <td className={`num ${gainClass(row.capital_gain)}`} data-label={columns[8]}>{display(row.capital_gain)}</td>
                  <td><button type="button" className="ghost destructive" disabled={busy}
                    title={translate("Delete trade")} aria-label={translate("Delete {type} for {symbol} on {date}", { type, symbol, date })}
                    onClick={() => remove(row)}><Trash2 size={16} aria-hidden="true" /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CostCharts({ symbol, rows }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, commonTooltipOptions, commonScaleOptions } = chartTheme;

  // Chart 1: Securities ACB Distribution
  const securitiesChartData = useMemo(() => {
    if (symbol) return null;
    const sorted = [...rows].sort(
      (a, b) => number(b.acb) - number(a.acb)
    );
    return {
      labels: sorted.map((s) => s.security),
      datasets: [
        {
          label: translate("Adjusted Cost Base"),
          data: sorted.map((s) => number(s.acb)),
          backgroundColor: CHART_COLORS.accentFill,
          borderColor: CHART_COLORS.accent,
          borderWidth: 1.5,
          borderRadius: 6,
        },
      ],
    };
  }, [chartTheme, rows, symbol]);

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
    if (!symbol) return null;
    return {
      labels: rows.map((r) => formatDate(r.trade_date)),
      datasets: [
        {
          label: translate("Running ACB ($)"),
          data: rows.map((r) => number(r.acb)),
          borderColor: CHART_COLORS.accent,
          backgroundColor: CHART_COLORS.accentLineFill,
          fill: true,
          stepped: "before",
          yAxisID: "y",
          pointRadius: 4,
          pointBackgroundColor: CHART_COLORS.accent,
        },
        {
          label: translate("Shares"),
          data: rows.map((r) => number(r.share_balance)),
          borderColor: CHART_COLORS.secondary,
          backgroundColor: "transparent",
          borderDash: [5, 5],
          stepped: "before",
          yAxisID: "y1",
          pointRadius: 3,
          pointBackgroundColor: CHART_COLORS.secondary,
        },
      ],
    };
  }, [chartTheme, rows, symbol]);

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
              return `${translate("Shares:")} ${sharesFormat.format(ctx.raw)}`;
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
    <CollapsibleChartSection
      title={symbol ? translate("Cost Basis & Share History") : translate("Cost Basis Distribution")}
      subtitle={symbol ? translate("Balances after each transaction") : translate("Securities by Adjusted Cost Base")}
      storageKey={symbol ? `finglass_collapse_acb_ledger_${symbol}` : "finglass_collapse_acb_securities_chart"}
      defaultOpen={false} icon={TrendingUp}>
      <ChartCard title={symbol ? translate("Running ACB vs Share Position") : translate("Adjusted cost base (CAD)")}>
        {symbol
          ? <Line data={ledgerChartData} options={ledgerChartOptions} aria-label={translate("Running ACB vs Share Position")} />
          : <Bar data={securitiesChartData} options={securitiesChartOptions} aria-label={translate("Securities by Adjusted Cost Base")} />}
      </ChartCard>
    </CollapsibleChartSection>
  );
}

export function AcbView({ initialSymbol = null, onImport }) {
  const [selectedSecurity, setSelectedSecurity] = useState(initialSymbol);
  const [rows, setRows] = useState(null);
  const [transactionTypes, setTransactionTypes] = useState([]);
  const [typeError, setTypeError] = useState("");
  const [typeAttempt, setTypeAttempt] = useState(0);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [txForm, setTxForm] = useState(null);

  function refresh() {
    setRows(null);
    setError("");
    setRevision(current => current + 1);
  }

  const [snapshot, setSnapshot] = useState(null);

  function select(symbol) {
    setSelectedSecurity(symbol);
    setNotice("");
    refresh();
  }

  useEffect(() => {
    let active = true;
    api.acb.getTransactionTypes().then(types => {
      if (active) setTransactionTypes(Array.isArray(types) ? types : types.transaction_types);
    }).catch(err => {
      if (active) setTypeError(err.message || translate("Failed to load ACB data."));
    });
    return () => { active = false; };
  }, [typeAttempt]);

  useEffect(() => {
    let active = true;
    const request = selectedSecurity ? api.acb.getLedger(selectedSecurity) : api.acb.getSecurities();
    request.then(data => {
      if (!active) return;
      setSnapshot(data.snapshot ?? null);
      setRows(Array.isArray(data) ? data : selectedSecurity ? data.rows : data.securities);
    }).catch(err => {
      if (active) setError(err.message || translate("Failed to load ACB data."));
    });
    return () => { active = false; };
  }, [selectedSecurity, revision]);

  const handleSaveTransaction = async (e) => {
    e.preventDefault();
    if (busy) return;
    setFormError("");
    if (txForm.transaction_type === "Split" && !(Number(txForm.shares) > 0)) {
      setFormError(translate("Enter a split ratio greater than zero."));
      return;
    }
    setBusy(true);
    try {
      const payload = {
        ...txForm,
        security: txForm.security.trim().toUpperCase(),
        shares: Number(txForm.shares),
        amount: Number(txForm.amount),
        commission: Number(txForm.commission),
      };
      await api.acb.createTransaction(payload);
      setNotice(translate("Added transaction for {symbol}.", { symbol: payload.security }));
      setTxForm(null);
      refresh();
    } catch (err) {
      setFormError(err.message || translate("Failed to save transaction."));
    } finally {
      setBusy(false);
    }
  };

  async function remove(row) {
    if (busy || !window.confirm(translate("Delete {type} for {symbol} on {date}? Later balances may change.", {
      type: translate(row.transaction_type), symbol: selectedSecurity, date: formatDate(row.trade_date),
    }))) return;
    setBusy(true);
    setNotice("");
    try {
      await api.acb.deleteTransaction(row.id);
      setNotice(translate("Transaction deleted."));
      refresh();
    } catch (err) {
      setError(err.message || translate("Failed to delete transaction."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteLedger() {
    if (busy || !snapshot || !rows?.length) return;
    if (!window.confirm(translate("Delete the {symbol} ledger? Transactions to permanently delete: {count}. This cannot be undone.", {
      symbol: selectedSecurity, count: rows.length.toLocaleString(locale),
    }))) return;
    setBusy(true);
    setNotice("");
    try {
      await api.acb.deleteLedger(selectedSecurity, snapshot);
      select(null);
      setNotice(translate("Deleted the {symbol} ledger.", { symbol: selectedSecurity }));
    } catch (err) {
      if (err.status === 412) {
        setRows(null);
        setSnapshot(null);
        setError(translate("Ledger changed. Reload it before deleting."));
      } else {
        setError(translate("Failed to delete the ledger."));
      }
    } finally {
      setBusy(false);
    }
  }

  function openAddModal() {
    setFormError("");
    setTxForm({
      security: selectedSecurity || "",
      trade_date: financialToday(),
      transaction_type: transactionTypes.includes("Buy") ? "Buy" : transactionTypes[0],
      shares: "", amount: "", commission: "0", memo: "",
    });
  }

  const closeForm = () => { if (!busy) setTxForm(null); };
  const split = txForm?.transaction_type === "Split";
  return (
    <div className="acb-view">
      <header className="top-bar">
        <div>
          {selectedSecurity && <button type="button" className="link" disabled={busy} onClick={() => select(null)}>
            <ArrowLeft size={16} aria-hidden="true" />{translate("All Securities")}
          </button>}
          <h1>{selectedSecurity || translate("ACB & capital gains")}</h1>
        </div>
        <div className="page-actions">
          <ImportButton onClick={onImport} />
          <button type="button" onClick={openAddModal} disabled={busy || !transactionTypes.length}>
            <Plus size={16} aria-hidden="true" />{translate("Record Trade")}
          </button>
          {selectedSecurity && snapshot && rows?.length > 0 && (
            <button type="button" className="danger" onClick={deleteLedger} disabled={busy}>
              <Trash2 size={16} aria-hidden="true" />{translate("Delete Ledger")}
            </button>
          )}
        </div>
      </header>
      {typeError && <div className="error-banner" role="alert">{typeError}
        <button type="button" className="secondary" onClick={() => {
          setTypeError("");
          setTypeAttempt(value => value + 1);
        }}>{translate("Try again")}</button>
      </div>}
      {error && <div className="error-banner" role="alert">{error}
        {!rows && <button type="button" className="secondary" onClick={refresh}>{translate("Try again")}</button>}
      </div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />
      {!rows && !error && <p role="status">{translate("Loading ACB history…")}</p>}
      {rows?.length === 0 && <section className="panel">
        <EmptyState icon={TrendingUp}>
          <h2>{translate("No ACB transactions yet")}</h2>
          <p>{onImport ? translate("Record a trade above or import your brokerage activities CSV to calculate cost basis.")
            : translate("Record a trade to start tracking adjusted cost base.")}</p>
        </EmptyState>
      </section>}
      {rows?.length > 0 && <>
        <CostSummary symbol={selectedSecurity} rows={rows} />
        <CostCharts symbol={selectedSecurity} rows={rows} />
        <CostTable key={selectedSecurity} symbol={selectedSecurity} rows={rows} select={select} remove={remove} busy={busy} />
      </>}
      {txForm && (
        <FormDialog title={translate("Add Trade Transaction")} onClose={closeForm}>
          <form onSubmit={handleSaveTransaction} className="stack">
            <div className="form-grid-2">
              <label>
                <span>{translate("Security Ticker")}</span>
                <input
                  type="text"
                  required maxLength={32}
                  placeholder={translate("e.g. VFV.TO")}
                  value={txForm.security}
                  onChange={(e) => setTxForm({ ...txForm, security: e.target.value.toUpperCase() })}
                />
              </label>

              <label>
                <span>{translate("Transaction Type")}</span>
                <select
                  value={txForm.transaction_type}
                  onChange={event => {
                    const type = event.target.value;
                    setFormError("");
                    const fields = type === "Split" || split
                      ? { shares: "", amount: type === "Split" ? "0" : "", commission: "0" }
                      : {};
                    setTxForm({ ...txForm, transaction_type: type, ...fields });
                  }}
                >
                  {transactionTypes.map(type => <option key={type} value={type}>{translate(type)}</option>)}
                </select>
              </label>
            </div>

            <div className="form-grid-2">
              <label>
                <span>{split ? translate("Split ratio") : translate("Shares")}</span>
                {split && <small>{translate("For a two-for-one split, enter 2.")}</small>}
                <input
                  type="number"
                  step="any"
                  required
                  placeholder={split ? "2" : translate("e.g. 50")}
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
                  readOnly={split} value={txForm.amount}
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
                  readOnly={split} value={txForm.commission}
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

            {formError && <div className="error-banner" role="alert">{formError}</div>}
            <div className="modal-footer">
              <button type="button" className="secondary" disabled={busy} onClick={closeForm}>
                {translate("Cancel")}
              </button>
              <button type="submit" disabled={busy}>{translate("Save Trade")}</button>
            </div>
          </form>
        </FormDialog>
      )}
    </div>
  );
}
