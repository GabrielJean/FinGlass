import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle, Copy, FileText, Search, Trash2, AlertTriangle } from "lucide-react";
import "./ImportPreview.css";

const pageSize = 50;
const priority = [
  "transaction_date", "contribution_date", "trade_date", "pay_date", "as_of", "year",
  "description", "merchant_name", "security", "contribution_type", "symbol", "amount", "currency",
  "shares", "quantity", "market_value", "market_value_currency", "gross", "net",
  "category", "account_type", "account_name", "account_label", "card_label", "transaction_type",
];
const hidden = new Set(["id", "row_order", "batch_id", "file_index", "is_duplicate", "duplicate_reason", "conflict_reason", "superseded"]);
const numeric = new Set(["amount", "balance", "gross", "net", "taxes", "deductions", "market_value", "book_value_cad",
  "quantity", "shares", "amount_per_share", "commission", "market_price", "rewards", "unrealized_return"]);
const decimal = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 10 });
const titles = {
  transaction_date: "Date", trade_date: "Date", contribution_date: "Date", contribution_type: "Type",
  amount_per_share: "Price/share", source_filename: "File", card_last4: "Card ending", book_value_cad: "Book value (CAD)",
};

function title(key) {
  return titles[key] || key.replaceAll("_", " ").replace(/^./, c => c.toUpperCase());
}

function display(key, value) {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return numeric.has(key) ? decimal.format(value) : String(value);
}

function statusOf(row) {
  if (row.conflict_reason) return "conflict";
  if (row.superseded) return "replaced";
  return row.is_duplicate ? "duplicate" : "ready";
}

function RowStatus({ row }) {
  if (row.conflict_reason) return <span className="review-issue"><strong>Conflict</strong>{row.conflict_reason}</span>;
  if (row.superseded) return <span className="review-skip"><strong>Superseded</strong>Later position wins</span>;
  if (!row.is_duplicate) return <span className="review-ready"><CheckCircle size={14} /> Ready</span>;
  return <span className="review-skip"><strong><Copy size={13} /> Skip duplicate</strong>
    {row.duplicate_reason === "duplicate_in_upload" ? "Repeated in upload" : "Already imported"}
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
    const columns = [...priority.filter(key => keys.has(key)), ...[...keys].filter(key => !priority.includes(key))];
    return { records, columns, counts };
  }, [rows, files]);
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => records.filter(({ values, status }) =>
    (filter === "all" || status === filter) &&
    (!needle || columns.some(key => String(values[key] ?? "").toLowerCase().includes(needle)))
  ), [records, columns, filter, needle]);
  const current = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
  const start = current * pageSize;
  const end = Math.min(matches.length, start + pageSize);
  const replacement = importMode === "replace_all"
    ? `all your ${type.id.toUpperCase()} accounts, transactions and room settings`
    : type.id === "holdings" ? "your current holdings snapshot" : null;
  const combinedRegistered = type.id === "registered-wealthsimple";
  const filters = { all: "All rows", ready: "Ready", duplicate: "Duplicates", conflict: "Conflicts", replaced: "Superseded" };

  return (
    <section className="panel import-review" aria-label="Import preview">
      <header>
        <h2 tabIndex={-1} ref={heading}>{type.label}</h2>
        <p className="fine"><FileText size={15} /> {files.map(file => file.name).join(" · ")}</p>
      </header>
      {type.id === "fhsa" && replacement && <p className="fine">FHSA imports keep repeated transactions. Check the file for unintended repeats before replacing your history.</p>}
      {importMode === "append" && (
        <div className="notice">
          <p>Eligible deposits and withdrawals will be added to your {combinedRegistered ? "registered account" : type.id.toUpperCase()} history.</p>
          {skippedActivity > 0 && <p>Skipped {skippedActivity} investment or other activity {skippedActivity === 1 ? "row" : "rows"}, such as trades or dividends.</p>}
          {unclassifiedActivity > 0 && <p>Review {unclassifiedActivity} unclassified money {unclassifiedActivity === 1 ? "movement" : "movements"} in the statement and record any required entries manually.</p>}
          {reviewWithdrawals > 0 && <p>Review and classify {reviewWithdrawals} FHSA {reviewWithdrawals === 1 ? "withdrawal" : "withdrawals"} in your FHSA history after importing.</p>}
          {ignoredOtherAccounts > 0 && (
            <p>Skipped {ignoredOtherAccounts} {ignoredOtherAccounts === 1 ? "row" : "rows"} from other account types. {combinedRegistered
              ? "Choose Capital gains & ACB separately to import taxable investing activity."
              : "Choose Wealthsimple under Registered accounts to import other registered types, or Capital gains & ACB for taxable investing activity."}</p>
          )}
        </div>
      )}
      <div className="review-toolbar">
        <div role="group" aria-label="Filter rows">
          {Object.entries(filters).map(([key, label]) => (
            (counts[key] > 0 || ["all", "ready", "duplicate", filter].includes(key)) &&
            <button key={key} type="button" aria-pressed={filter === key} data-status={key}
              onClick={() => { setFilter(key); setPage(0); }}>{label} <b>{counts[key]}</b></button>
          ))}
        </div>
        <label><Search size={16} /><input type="search" aria-label="Search rows" placeholder="Search rows"
          value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
      </div>
      {counts.conflict > 0 && <p className="error-banner" role="alert">Resolve the flagged conflicts before importing.</p>}
      {counts.replaced > 0 && <p className="notice">For repeated positions on the same date and account, only the last value is kept.</p>}
      <div className="table-wrap" tabIndex={0} key={`${filter}-${current}-${query}`}>
        <table aria-label={type.label}>
          <thead><tr>
            <th>Status</th>
            {columns.map(key => <th key={key} className={numeric.has(key) ? "num" : ""}>
              {title(key)}
            </th>)}
            {onRemove && <th>Remove</th>}
          </tr></thead>
          <tbody>
            {matches.slice(start, end).map(({ values, index }) => (
              <tr key={values.id ?? index} className={expanded === index ? "expanded" : ""}>
                <td>
                  <RowStatus row={values} />
                  {columns.length > 3 && <button type="button" className="link review-details"
                    aria-expanded={expanded === index} onClick={() => setExpanded(expanded === index ? null : index)}>
                    {expanded === index ? "Show less" : "Details"}
                  </button>}
                </td>
                {columns.map(key => <td key={key} data-label={title(key)} className={numeric.has(key) ? "num" : ""}>{display(key, values[key])}</td>)}
                {onRemove && <td className="review-remove"><button type="button" className="link destructive" disabled={loading}
                  onClick={() => onRemove(values.id)} title="Remove row" aria-label={`Remove row ${index + 1}`}><Trash2 size={16} /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && <p className="fine">No rows match this view.</p>}
      </div>
      <div className="review-pages">
        <span aria-live="polite">{matches.length ? `Rows ${start + 1}–${end} of ${matches.length}` : "0 rows"}</span>
        {matches.length > pageSize && <>
          <button type="button" className="secondary" disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
          <button type="button" className="secondary" disabled={end === matches.length} onClick={() => setPage(current + 1)}>Next</button>
        </>}
      </div>
      {replacement && (
        <label className="notice">
          <input type="checkbox" checked={confirmed} disabled={loading} onChange={event => setConfirmed(event.target.checked)} />
          I understand this will replace {replacement}, including data missing from this file.
        </label>
      )}
      <footer>
        <div>
          <strong>{counts.conflict ? "Import blocked" : counts.ready ? `${counts.ready} ready to import` : "Nothing to import"}</strong>
          <p className="fine">{counts.duplicate > 0 && `${counts.duplicate} duplicate${counts.duplicate === 1 ? "" : "s"} will be skipped. `}
            Filters only change what you see.</p>
        </div>
        <div>
          <button type="button" className="secondary" disabled={loading} onClick={onCancel}>Cancel</button>
          <button type="button" disabled={loading || !counts.ready || counts.conflict > 0 || Boolean(replacement && !confirmed)} onClick={onConfirm}>
            {replacement && <AlertTriangle size={15} />}
            {onRemove ? "Commit to Ledger" : loading ? "Working…" : replacement ? "Replace and import" : "Confirm import"}
          </button>
        </div>
      </footer>
    </section>
  );
}
