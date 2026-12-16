import React, { useEffect, useState } from "react";
import { Banknote, CalendarDays, FileUp, Trash2 } from "lucide-react";
import { Bar } from "react-chartjs-2";
import { api } from "../api";
import { ChartCard } from "../components/charts/ChartCard";
import { commonScaleOptions, commonTooltipOptions, formatCompactMoney } from "../components/charts/chartSetup";
import { formatDate, formatMoney } from "../utils/formatters";

const amountColumns = [
  ["gross", "Gross pay"],
  ["taxes", "Taxes"],
  ["deductions", "Deductions"],
  ["net", "Net pay"],
];
const summaryColumns = [amountColumns[3], ...amountColumns.slice(0, 3)];
const monthNames = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat("en-CA", { month: "short", timeZone: "UTC" }).format(Date.UTC(2000, index, 1))
);
const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { position: "bottom", labels: { usePointStyle: true } },
    tooltip: { ...commonTooltipOptions, callbacks: { label: (item) => `${item.dataset.label}: ${formatMoney(item.raw)}` } },
  },
  scales: {
    x: { ...commonScaleOptions, grid: { display: false } },
    y: { ...commonScaleOptions, ticks: { ...commonScaleOptions.ticks, callback: formatCompactMoney } },
  },
};

function chartData(rows) {
  const months = monthNames.map(() => ({ gross: 0, net: 0 }));
  for (const row of rows) {
    const month = months[Number(row.pay_date.slice(5, 7)) - 1];
    month.gross += Math.round(Number(row.gross) * 100);
    month.net += Math.round(Number(row.net) * 100);
  }
  return {
    labels: monthNames,
    datasets: [
      { label: "Gross pay", data: months.map((month) => month.gross / 100), backgroundColor: "#356599", borderRadius: 4 },
      { label: "Net pay", data: months.map((month) => month.net / 100), backgroundColor: "#38bdf8", borderRadius: 4 },
    ],
  };
}

export function PaychecksView({ onImport }) {
  const [paychecks, setPaychecks] = useState(null);
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api.paychecks.list().then(({ paychecks }) => setPaychecks(paychecks)).catch((err) => setError(err.message));
  }, []);

  const years = [...new Set(paychecks?.map((row) => row.pay_date.slice(0, 4)))];
  const selectedYear = years.includes(year) ? year : (years[0] || "");
  const rows = paychecks?.filter((row) => row.pay_date.slice(0, 4) === selectedYear) || [];
  const empty = paychecks?.length === 0;

  async function remove(paycheck) {
    if (busy || !window.confirm(`Delete cheque ${paycheck.cheque_number} from ${formatDate(paycheck.pay_date)}?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.paychecks.remove(paycheck.id);
      setPaychecks((current) => current.filter((row) => row.id !== paycheck.id));
      setNotice("Paycheck deleted.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const importButton = (
    <button type="button" onClick={onImport}><FileUp size={17} aria-hidden="true" /> Import pay history</button>
  );

  return (
    <div className="paychecks-page">
      <header className="panel paycheck-heading">
        <div className="paycheck-heading-copy">
          <span className="paycheck-icon" aria-hidden="true"><Banknote size={24} /></span>
          <div>
            <h1>Government of Canada Paychecks</h1>
            <p>Track your take-home pay, taxes, and deductions by year.</p>
          </div>
        </div>
        {!empty && importButton}
      </header>

      {error && <p className="error-banner" role="alert">{error}</p>}
      {notice && <p className="success-banner" role="status">{notice}</p>}
      {paychecks === null && !error && <p role="status">Loading paychecks…</p>}

      {empty && (
        <section className="panel paycheck-empty">
          <div className="paycheck-empty-icon" aria-hidden="true"><FileUp size={30} /></div>
          <h2>No pay history yet</h2>
          <p>Import your Government of Canada pay history workbook to see annual totals and individual paychecks.</p>
          {importButton}
          <span className="fine">Excel (.xlsx) or CSV</span>
        </section>
      )}

      {!empty && rows.length > 0 && (
        <>
          <div className="paycheck-overview">
            <h2>Annual overview</h2>
            <label className="paycheck-year">
              <CalendarDays size={16} aria-hidden="true" />
              <span>Pay year</span>
              <select value={selectedYear} onChange={(event) => setYear(event.target.value)}>
                {years.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          </div>

          <section className="kpi-grid paycheck-kpis" aria-label={`${selectedYear} totals in Canadian dollars`}>
            {summaryColumns.map(([key, label]) => {
              const cents = rows.reduce((total, row) => total + Math.round(Number(row[key]) * 100), 0);
              return (
                <div className={`kpi-card paycheck-kpi paycheck-kpi--${key}`} key={key}>
                  <span className="kpi-label">{label}</span>
                  <span className="kpi-val">{formatMoney(cents / 100)}</span>
                </div>
              );
            })}
          </section>

          <ChartCard title="Monthly pay" subtitle="Gross and net totals from imported paychecks"
            height={210} className="paycheck-chart">
            <Bar data={chartData(rows)} options={chartOptions} aria-label={`Monthly gross and net pay for ${selectedYear}`} />
          </ChartCard>

          <section className="panel paycheck-history">
            <div className="panel-header">
              <h2>Pay history</h2>
              <span className="fine">{rows.length} {rows.length === 1 ? "paycheck" : "paychecks"}</span>
            </div>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Pay history table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Pay date / period</th><th scope="col">Pay details</th><th scope="col">Cheque / group</th>
                    {amountColumns.map(([key, label]) => <th className="paycheck-money" scope="col" key={key}>{label}</th>)}
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td><strong>{formatDate(row.pay_date)}</strong><span className="paycheck-cell-note">{row.pay_week}</span></td>
                      <td>{row.pay_type || "—"}<span className="paycheck-cell-note">{row.department}</span></td>
                      <td>{row.cheque_number}<span className="paycheck-cell-note">{row.pay_group}</span></td>
                      {amountColumns.map(([key]) => (
                        <td className={`paycheck-money ${key === "net" ? "paycheck-net" : ""}`} key={key}>{formatMoney(row[key])}</td>
                      ))}
                      <td>
                        <button type="button" className="ghost" disabled={busy}
                          aria-label={`Delete cheque ${row.cheque_number}`} onClick={() => remove(row)}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
