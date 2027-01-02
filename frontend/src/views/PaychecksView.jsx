import React, { useEffect, useState } from "react";
import { Banknote, ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { translate, locale } from "../i18n.js";
import { DataTable, TableBody } from "../components/DataTable";
import { CompactSort, SortHeader, useTableSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort";
import { EmptyState } from "../components/EmptyState";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { ImportButton } from "../components/ImportButton";
import { formatDate, formatMoney } from "../utils/formatters";

const amounts = [
  ["gross", translate("Gross pay")],
  ["taxes", translate("Taxes")],
  ["deductions", translate("Deductions")],
  ["net", translate("Net pay")],
];
const monthName = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
const percent = new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

function total(rows, key) {
  // Sum the workbook fields independently in cents, including adjustments.
  let cents = 0;
  for (const row of rows) {
    if (row[key] == null || row[key] === "" || !Number.isFinite(Number(row[key]))) return null;
    cents += Math.round(Number(row[key]) * 100);
  }
  return cents / 100;
}

function money(value) {
  return value == null || value === "" || !Number.isFinite(Number(value)) ? translate("Not available") : formatMoney(value);
}

function MonthlyPay({ rows }) {
  const groups = Array.from({ length: 12 }, () => []);
  for (const row of rows) groups[Number(row.pay_date.slice(5, 7)) - 1].push(row);
  const months = groups.map((group, index) => {
    const name = monthName.format(Date.UTC(2000, index, 1));
    return group.length ? { name, gross: total(group, "gross"), net: total(group, "net") } : { name };
  });
  const values = months.flatMap(month => [month.gross, month.net]).filter(Number.isFinite);
  const min = Math.min(0, ...values);
  const range = Math.max(0, ...values) - min || 1;
  const zero = -min / range * 100;

  return (
    <details className="paycheck-months">
      <summary>{translate("Monthly pay")}</summary>
      {months.map(month => (
        <div className="paycheck-month" key={month.name}>
          <strong>{month.name}</strong>
          {month.gross === undefined ? <span>{translate("No imported paychecks")}</span> :
            [amounts[0], amounts[3]].map(([key, label]) => {
              const value = month[key];
              const size = value == null ? 0 : value / range * 100;
              return (
                <div className="paycheck-series" key={key}>
                  <span>{label}</span>
                  <span className="paycheck-track" aria-hidden="true">
                    <i style={{ left: zero + Math.min(0, size) + "%", width: Math.abs(size) + "%" }} />
                  </span>
                  <b>{money(value)}</b>
                </div>
              );
            })}
        </div>
      ))}
    </details>
  );
}

function PaySummary({ rows, year }) {
  const net = money(total(rows, "net"));
  const gross = total(rows, "gross");
  // The collection is ordered by descending pay date, then descending ID.
  const first = rows.at(-1).pay_date;
  const last = rows[0].pay_date;
  return (
    <section className="registered-summary">
      <div className="registered-headline">
        <div className="registered-primary">
          <h2>{translate("Net pay in {year} (CAD)", { year })}</h2>
          <strong className="registered-amount" style={{ "--characters": net.length }}>{net}</strong>
          <div className="registered-status">
            {rows.length === 1 ? translate("1 imported paycheck") :
              translate("{count} imported paychecks", { count: rows.length.toLocaleString(locale) })}
            <br />
            {first === last ? translate("Paid on {date}", { date: formatDate(first) }) :
              translate("Pay dates from {first} to {last}", { first: formatDate(first), last: formatDate(last) })}
          </div>
        </div>
        <dl>
          {amounts.slice(0, 3).map(([key, label]) => {
            const value = key === "gross" ? gross : total(rows, key);
            return <div key={key}>
              <dt>{label}{key !== "gross" && gross > 0 && value != null &&
                <span>({translate("{rate} of gross", { rate: percent.format(value / gross) })})</span>}</dt>
              <dd>{money(value)}</dd>
            </div>;
          })}
        </dl>
      </div>
      {!(gross > 0) && <p>{translate("Percentages require positive gross pay.")}</p>}
      <MonthlyPay rows={rows} />
    </section>
  );
}

function PaycheckRow({ row, busy, remove, columnCount }) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <>
      <tr>
        <td className="paycheck-date">
          <time dateTime={row.pay_date}>{formatDate(row.pay_date)}</time>
          {row.pay_week && <span>{translate("Pay week")} · {row.pay_week}</span>}
        </td>
        {amounts.map(([key, label]) => (
          <td key={key} className="num" data-label={label}>{money(row[key])}</td>
        ))}
        <td>
          <button type="button" className="link paycheck-toggle" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            <Chevron size={16} aria-hidden="true" />
            {translate("Cheque {number}", { number: row.cheque_number })}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="paycheck-details">
          <td colSpan={columnCount}>
            <div>
              <dl>
                <div><dt>{translate("Pay type")}</dt><dd>{row.pay_type || "—"}</dd></div>
                <div><dt>{translate("Pay group")}</dt><dd>{row.pay_group || "—"}</dd></div>
                <div><dt>{translate("Department")}</dt><dd>{row.department || "—"}</dd></div>
              </dl>
              <button type="button" className="link destructive" disabled={busy}
                aria-label={translate("Delete cheque {number} dated {date}", { number: row.cheque_number, date: formatDate(row.pay_date) })}
                onClick={() => remove(row)}>
                <Trash2 size={16} aria-hidden="true" /> {translate("Delete cheque")}
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function PayHistory({ rows, busy, remove }) {
  const sort = useTableSort();
  const labels = [translate("Pay date"), ...amounts.map(([, label]) => label), translate("Cheque number")];
  const fields = [row => row.pay_date, ...amounts.map(([key]) => numeric(key)), row => row.cheque_number];

  return (
    <section className="panel ledger-results paycheck-history">
      <h2 className="ledger-heading" id="pay-history">{translate("Pay history")}</h2>
      <DataTable tabIndex={0} role="region" aria-labelledby="pay-history"
        controls={<CompactSort sort={sort} labels={labels} />}>
        <thead>
          <tr>
            {labels.map((label, index) => (
              <SortHeader key={index} sort={sort} column={index}
                className={index > 0 && index <= amounts.length ? "num" : ""}>{label}</SortHeader>
            ))}
          </tr>
        </thead>
        <TableBody rows={sort.ordered(rows, fields)}>
          {row => <PaycheckRow key={row.id} row={row} busy={busy} remove={remove} columnCount={labels.length} />}
        </TableBody>
      </DataTable>
    </section>
  );
}

export function PaychecksView({ onImport }) {
  const [paychecks, setPaychecks] = useState(null);
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  useEffect(() => {
    let active = true;
    api.paychecks.list().then(({ paychecks }) => {
      if (active) setPaychecks(paychecks);
    }).catch(err => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [attempt]);

  const years = [...new Set(paychecks?.map(row => row.pay_date.slice(0, 4)))];
  const selectedYear = years.includes(year) ? year : years[0];
  const rows = paychecks?.filter(row => row.pay_date.slice(0, 4) === selectedYear) || [];
  const empty = paychecks?.length === 0;

  async function remove(paycheck) {
    if (busy || !window.confirm(translate("Delete cheque {number} dated {date}?", {
      number: paycheck.cheque_number, date: formatDate(paycheck.pay_date),
    }))) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.paychecks.remove(paycheck.id);
      setPaychecks(current => current.filter(row => row.id !== paycheck.id));
      setNotice(translate("Paycheck deleted."));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="paychecks-page">
      <header className="top-bar">
        <div><h1>{translate("Government of Canada Paychecks")}</h1></div>
        <div className="page-actions">
          {selectedYear && <label className="paycheck-year">
            {translate("Pay year")}
            <select value={selectedYear} onChange={event => setYear(event.target.value)}>
              {years.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>}
          {!empty && <ImportButton onClick={onImport} />}
        </div>
      </header>
      {error && <div role="alert" className="error-banner">
        {error}
        {!paychecks && <button type="button" className="secondary" onClick={() => {
          setError("");
          setAttempt(attempt + 1);
        }}>{translate("Try again")}</button>}
      </div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />
      {paychecks === null && !error && <p role="status">{translate("Loading paychecks…")}</p>}
      {empty && (
        <section className="panel">
          <EmptyState icon={Banknote}>
            <h2>{translate("No pay history yet")}</h2>
            <p>{translate("Your Government of Canada pay history workbook (.xlsx) provides the annual totals and individual paychecks shown here.")}</p>
            <ImportButton onClick={onImport} />
          </EmptyState>
        </section>
      )}
      {rows.length > 0 && <>
        <PaySummary rows={rows} year={selectedYear} />
        <PayHistory key={selectedYear} rows={rows} busy={busy} remove={remove} />
      </>}
    </div>
  );
}
