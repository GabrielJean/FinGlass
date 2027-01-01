import { SortHeader, CompactSort, useTableSort } from "./TableSort";
import { bankCategoryLabel } from "../utils/bankCategories";
import { formatDate } from "../utils/formatters";
import { locale, translate, translateFeedback } from "../i18n.js";
import React, { useEffect, useMemo, useRef, useState, Fragment } from "react";
import { CheckCircle, Copy, FileText, Search, ChevronDown, Trash2, AlertTriangle } from "lucide-react";
import "./ImportPreview.css";

const pageSize = 50;
const priority = [
  "transaction_date", "contribution_date", "trade_date", "pay_date", "cheque_number", "as_of", "year",
  "description", "merchant_name", "security", "contribution_type", "symbol", "amount", "currency",
  "shares", "quantity", "market_value", "market_value_currency", "net", "gross", "location",
  "category", "account_type", "account_name", "account_label", "card_label", "transaction_type",
];
// Keep the identifying fields and value together. Additional source fields
// remain searchable and available in each row's disclosure.
const primaryFields = {
  holdings: ["symbol", "as_of", "market_value", "market_value_currency", "account_number"],
  paychecks: ["pay_date", "cheque_number", "net", "gross", "location"],
  chequing: ["transaction_date", "description", "amount", "currency", "account_label"],
  credit: ["transaction_date", "merchant_name", "amount", "currency", "card_label"],
  acb: ["trade_date", "symbol", "transaction_type", "quantity", "amount_per_share"],
};
const hidden = new Set(["id", "row_order", "batch_id", "file_index", "is_duplicate", "duplicate_reason", "conflict_reason", "superseded"]);
const numeric = new Set(["amount", "balance", "gross", "net", "taxes", "deductions", "market_value", "book_value_cad",
  "quantity", "shares", "amount_per_share", "commission", "market_price", "rewards", "unrealized_return"]);
const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 10 });
const titles = {
  transaction_date: translate("Date"), trade_date: translate("Date"), contribution_date: translate("Date"), contribution_type: translate("Type"),
  amount_per_share: translate("Price/share"), source_filename: translate("File"), card_last4: translate("Card ending"), book_value_cad: translate("Book value (CAD)"),
};

function title(key) {
  return titles[key] || translate(key.replaceAll("_", " ").replace(/^./, c => c.toUpperCase()));
}

const reviewLabels = {
  activity_type: { Payment: translate("Payment"), Purchase: translate("Purchase"), Refund: translate("Refund") },
  status: { Pending: translate("Pending"), Posted: translate("Posted"), Completed: translate("Completed") },
  withdrawal_classification: { qualifying: translate("Qualifying withdrawal"), taxable: translate("Taxable withdrawal"), designated: translate("Designated withdrawal") },
  contribution_source: { rrsp: translate("RRSP transfer"), contribution: translate("Contribution") },
  designated_type: { transfer: translate("Transfer"), withdrawal: translate("Withdrawal") },
};

function display(key, value) {
  if (Object.hasOwn(reviewLabels, key) && Object.hasOwn(reviewLabels[key], value)) return reviewLabels[key][value];
  if (value == null || value === "") return "—";
  if (key === "category" || key === "merchant_category") return bankCategoryLabel(value);
  if (key === "location") return translateFeedback(value);
  if (["transaction_date", "posted_date", "pay_date", "trade_date", "contribution_date", "as_of"].includes(key)) return formatDate(value);
  if (typeof value === "boolean") return value ? translate("Yes") : translate("No");
  if (["contribution_type", "transaction_type", "account_type"].includes(key)) return translate(value);
  return numeric.has(key) ? decimal.format(value) : String(value);
}

function statusOf(row) {
  if (row.conflict_reason) return "conflict";
  if (row.superseded) return "replaced";
  return row.is_duplicate ? "duplicate" : "ready";
}

function RowStatus({ row }) {
  if (row.conflict_reason) return <span className="review-issue"><strong>{translate("Conflict")}</strong>{row.conflict_reason}</span>;
  if (row.superseded) return <span className="review-skip"><strong>{translate("Superseded")}</strong>{translate("Later position wins")}</span>;
  if (!row.is_duplicate) return <span className="review-ready"><CheckCircle size={14} /> {translate("Ready")}</span>;
  return <span className="review-skip"><strong><Copy size={13} /> {translate("Skip duplicate")}</strong>
    {row.duplicate_reason === "duplicate_in_upload" ? translate("Repeated in upload") : translate("Already recorded")}
  </span>;
}

export function ImportPreview({ preview, loading, onCancel, onConfirm, onRemove }) {
  const { type, files, rows, importMode, skippedActivity, unclassifiedActivity, ignoredOtherAccounts, reviewWithdrawals } = preview;
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const heading = useRef(null);
  const results = useRef(null);
  const resetScroll = () => {
    results.current.scrollTop = 0;
    results.current.scrollLeft = 0;
  };
  const showRows = (key) => {
    setQuery("");
    setFilter(key);
    setPage(0);
    setExpanded(null);
    resetScroll();
    results.current.focus();
  };
  useEffect(() => { heading.current.focus(); }, []);

  const { records, columns, counts } = useMemo(() => {
    const keys = new Set();
    const counts = { all: rows.length, ready: 0, duplicate: 0, conflict: 0, replaced: 0 };
    const records = rows.map((row, index) => {
      const status = statusOf(row);
      counts[status]++;
      const values = { ...row };
      if (files.length === 1) delete values.source_filename;
      else if (row.file_index) values.source_filename = files[row.file_index - 1]?.name;
      for (const key of Object.keys(values)) {
        if (!hidden.has(key) && values[key] != null && values[key] !== "") keys.add(key);
      }
      return { values, status, index };
    });
    const ordered = new Set([...(primaryFields[type.id] || []), ...priority, ...keys]);
    const columns = [...ordered].filter(key => keys.has(key));
    return { records, columns, counts };
  }, [rows, files, type.id]);
  const sort = useTableSort(null, () => {
    setPage(0);
    setExpanded(null);
  });
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => records.filter(({ values, status }) =>
    (filter === "all" || status === filter) &&
    (!needle || columns.some(key => String(values[key] ?? "").toLowerCase().includes(needle)))
  ), [records, columns, filter, needle]);
  const current = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
  useEffect(resetScroll, [current, filter, query]);
  const start = current * pageSize;
  const end = Math.min(matches.length, start + pageSize);
  const account = translate(type.id.toUpperCase());
  const replacement = importMode === "replace_all"
    ? translate("I understand this will replace all my {account} accounts, transactions and room settings. Data missing from this file will be lost.", { account })
    : type.id === "holdings"
      ? translate("I understand this will replace my current holdings snapshot. Positions missing from this file will be removed.")
      : null;
  const mainColumns = columns.slice(0, 5);
  const ordered = sort.ordered(matches, [
    row => row.status,
    ...mainColumns.map(key => ({ values }) => {
      const value = values[key];
      return numeric.has(key) && value != null && value !== "" ? Number(value) : value;
    }),
  ]);
  const detailColumns = columns.slice(5);
  const blocked = counts.conflict > 0;
  const showingConflicts = filter === "conflict" && !needle;
  const ready = counts.ready.toLocaleString(locale);
  const headline = blocked
    ? counts.conflict === 1 ? translate("Resolve one conflict before importing.")
      : translate("Resolve {count} conflicts before importing.", { count: counts.conflict.toLocaleString(locale) })
    : !counts.ready ? translate("Nothing to import")
    : replacement ? translate("Review the replacement")
    : translate("{count} ready to import", { count: ready });
  const StatusIcon = blocked || replacement ? AlertTriangle : counts.ready ? CheckCircle : FileText;
  const combinedRegistered = type.id === "registered-wealthsimple";
  const filters = { all: translate("All rows"), ready: translate("Ready rows"), duplicate: translate("Duplicates"), conflict: translate("Conflicts"), replaced: translate("Superseded") };

  return (
    <section className="panel import-review" aria-label={translate("Import preview")}>
      <header className="review-summary" data-state={blocked ? "blocked" : replacement ? "replace" : "normal"}>
        <StatusIcon size={22} aria-hidden="true" />
        <div>
          <p className="fine">{type.label} · {files.map(file => file.name).join(" · ")}</p>
          <h2 tabIndex={-1} ref={heading} aria-live="polite">{headline}</h2>
          {blocked && <p>{translate("No rows can be imported until every conflict is resolved.")}</p>}
        </div>
        {blocked && <button type="button" className="secondary" onClick={() => showRows(showingConflicts ? "all" : "conflict")}>
          {showingConflicts ? translate("Show all rows") : counts.conflict === 1 ? translate("Show conflict") : translate("Show conflicts")}
        </button>}
      </header>
      {type.id === "fhsa" && replacement && <p className="fine">{translate("FHSA imports keep repeated transactions. Check the file for unintended repeats before replacing your history.")}</p>}
      {importMode === "append" && (
        <div className="notice">
          <p>{combinedRegistered
            ? translate("Eligible deposits and withdrawals will be added to your registered account history.")
            : translate("Eligible deposits and withdrawals will be added to your {account} history.", { account })}</p>
          {skippedActivity > 0 && <p>{skippedActivity === 1
            ? translate("Skipped {count} investment or other activity row, such as a trade or dividend.", { count: skippedActivity.toLocaleString(locale) })
            : translate("Skipped {count} investment or other activity rows, such as trades or dividends.", { count: skippedActivity.toLocaleString(locale) })}</p>}
          {unclassifiedActivity > 0 && <p>{unclassifiedActivity === 1
            ? translate("Review {count} unclassified money movement in the statement and record any required entries manually.", { count: unclassifiedActivity.toLocaleString(locale) })
            : translate("Review {count} unclassified money movements in the statement and record any required entries manually.", { count: unclassifiedActivity.toLocaleString(locale) })}</p>}
          {reviewWithdrawals > 0 && <p>{reviewWithdrawals === 1
            ? translate("Review and classify {count} FHSA withdrawal in your FHSA history after importing.", { count: reviewWithdrawals.toLocaleString(locale) })
            : translate("Review and classify {count} FHSA withdrawals in your FHSA history after importing.", { count: reviewWithdrawals.toLocaleString(locale) })}</p>}
          {ignoredOtherAccounts > 0 && (
            <p>{ignoredOtherAccounts === 1
              ? translate("Skipped {count} row from other account types.", { count: ignoredOtherAccounts.toLocaleString(locale) })
              : translate("Skipped {count} rows from other account types.", { count: ignoredOtherAccounts.toLocaleString(locale) })} {combinedRegistered
              ? translate("Choose Capital gains & ACB separately to import taxable investing activity.")
              : translate("Choose Wealthsimple under Registered accounts to import other registered types, or Capital gains & ACB for taxable investing activity.")}</p>
          )}
        </div>
      )}
      <div className="review-toolbar">
        <div role="group" aria-label={translate("Filter rows")}>
          {Object.entries(filters).map(([key, label]) => (
            (counts[key] > 0 || ["all", "ready", "duplicate", filter].includes(key)) &&
            <button key={key} type="button" aria-pressed={filter === key} data-status={key}
              onClick={() => { setFilter(key); setPage(0); setExpanded(null); }}>{label} <b>{counts[key].toLocaleString(locale)}</b></button>
          ))}
        </div>
        <label><Search size={16} /><input type="search" aria-label={translate("Search rows")} placeholder={translate("Search rows")}
          value={query} onChange={event => { setQuery(event.target.value); setPage(0); setExpanded(null); }} /></label>
      </div>
      {counts.replaced > 0 && <p className="notice">{translate("For repeated positions on the same date and account, only the last value is kept.")}</p>}
      <CompactSort sort={sort} labels={[translate("Status"), ...mainColumns.map(title)]} />
      <div className="table-wrap" ref={results} tabIndex={0} role="region" aria-label={translate("Preview rows")}>
        <table aria-label={type.label}>
          <thead><tr>
            <SortHeader sort={sort} column={0}>{translate("Status")}</SortHeader>
            {mainColumns.map((key, index) => <SortHeader sort={sort} column={index + 1} key={key} className={numeric.has(key) ? "num" : ""}>
              {title(key)}
            </SortHeader>)}
            {onRemove && <th>{translate("Remove")}</th>}
          </tr></thead>
          <tbody>
            {ordered.slice(start, end).map(({ values, index, status }) => {
              const id = values.id ?? index;
              const open = expanded === id;
              const number = (index + 1).toLocaleString(locale);
              return (
                <Fragment key={id}>
                  <tr className={open ? "expanded" : ""} data-row-status={status}>
                    <td>
                      <div className="review-state">
                        <RowStatus row={values} />
                        {(detailColumns.length > 0 || (columns.length > 3 && status !== "conflict")) && <button type="button"
                          aria-label={open ? translate("Hide details for row {number}", { number }) : translate("Show details for row {number}", { number })}
                          className={detailColumns.length ? "review-details" : "review-details mobile-only"}
                          aria-expanded={open} onClick={() => setExpanded(open ? null : id)}>
                          {open ? translate("Show less") : translate("Details")} <ChevronDown size={14} />
                        </button>}
                      </div>
                    </td>
                    {mainColumns.map(key => <td key={key} data-label={title(key)} className={numeric.has(key) ? "num" : ""}>
                      {display(key, values[key])}
                    </td>)}
                    {onRemove && <td className="review-remove"><button type="button" className="link destructive" disabled={loading}
                      onClick={() => onRemove(values.id)} title={translate("Remove row")} aria-label={translate("Remove row {number}", { number })}><Trash2 size={16} /></button></td>}
                  </tr>
                  {open && detailColumns.length > 0 && (
                    <tr className="review-fields"><td colSpan={1 + mainColumns.length + Number(Boolean(onRemove))}>
                      <dl>{detailColumns.map(key => (
                        <div key={key}><dt>{title(key)}</dt><dd>{display(key, values[key])}</dd></div>
                      ))}</dl>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!matches.length && <div className="review-empty">
          <p>{counts.all ? translate("No rows match this view.") : translate("Nothing to import")}</p>
          {counts.all > 0 && <button type="button" className="secondary" onClick={() => showRows("all")}>{translate("Show all rows")}</button>}
        </div>}
      </div>
      <div className="review-pages">
        <span aria-live="polite">{matches.length ? translate("Rows {start}–{end} of {total}", { start: (start + 1).toLocaleString(locale), end: end.toLocaleString(locale), total: matches.length.toLocaleString(locale) }) : translate("0 rows")}</span>
        {matches.length > pageSize && <>
          <button type="button" className="secondary" disabled={!current} onClick={() => setPage(current - 1)}>{translate("Previous")}</button>
          <button type="button" className="secondary" disabled={end === matches.length} onClick={() => setPage(current + 1)}>{translate("Next")}</button>
        </>}
      </div>
      {replacement && (
        <label className="notice">
          <input type="checkbox" checked={confirmed} disabled={loading} onChange={event => setConfirmed(event.target.checked)} />
          {replacement}
        </label>
      )}
      <footer>
        <div>
          <strong>{blocked ? translate("Import blocked") : counts.ready
            ? counts.ready === 1 ? translate("One row will be imported.") : translate("{count} rows will be imported.", { count: ready })
            : translate("Nothing to import")}</strong>
          <p className="fine">{counts.duplicate > 0 && (counts.duplicate === 1
              ? translate("{count} duplicate will be skipped.", { count: counts.duplicate.toLocaleString(locale) })
              : translate("{count} duplicates will be skipped.", { count: counts.duplicate.toLocaleString(locale) }))}{" "}
            {counts.all > 0 && translate("Filters only change what you see.")}</p>
        </div>
        <div>
          <button type="button" className="secondary" disabled={loading} onClick={onCancel}>{translate("Cancel")}</button>
          <button type="button" disabled={loading || !counts.ready || blocked || Boolean(replacement && !confirmed)} onClick={onConfirm}>
            {replacement && <AlertTriangle size={15} />}
            {onRemove ? translate("Commit to Ledger") : loading ? translate("Working…") : replacement ? translate("Replace and import") : translate("Confirm import")}
          </button>
        </div>
      </footer>
    </section>
  );
}
