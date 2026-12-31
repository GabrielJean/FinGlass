import React, { useEffect, useState } from "react";
import { RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { bankCategoryLabel } from "../utils/bankCategories";
import { QUICK_DATE_RANGES, computeQuickDateRange } from "../utils/dateFilters";
import { formatDate } from "../utils/formatters";

const initial = {
  range: "all", startDate: "", endDate: "", account: "", category: "", direction: "",
  includeHidden: false, includePayments: false, search: "",
};

export function useLedgerFilters(kind) {
  const [values, setValues] = useState(initial);
  const [query, setQuery] = useState("");
  const card = kind === "card";
  const { startDate, endDate, account, category, direction, includeHidden, includePayments, search } = values;
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const params = new URLSearchParams();
  if (startDate) params.set("start_date", startDate);
  if (endDate) params.set("end_date", endDate);
  if (account) params.set(card ? "card_label" : "account_label", account);
  if (category) params.set("category", category);
  if (direction) params.set("direction", direction);
  if (query) params.set("search", query);
  if (card && query) params.set("merchant", query);
  if (includeHidden) params.set("include_hidden", "1");
  if (includePayments) params.set("include_payments", "1");

  const period = startDate && endDate ? [formatDate(startDate), formatDate(endDate)].join(" – ")
    : startDate ? translate("From {date}", { date: formatDate(startDate) })
    : endDate ? translate("Through {date}", { date: formatDate(endDate) })
    : translate("All Time");
  const allAccounts = card ? translate("All Credit Cards") : translate("All Chequing Accounts");
  const update = patch => setValues(previous => ({ ...previous, ...patch }));
  const reset = () => { setValues(initial); setQuery(""); };
  return { values, card, allAccounts, update, reset, period, filters: params.toString() };
}

export function LedgerFilters({ state, accounts, categories, children }) {
  const [more, setMore] = useState(false);
  const { values, card, allAccounts, update, reset, period, filters } = state;
  const { range, startDate, endDate, account, category, direction, includeHidden, includePayments, search } = values;
  const searchLabel = card ? translate("Search merchant...") : translate("Search description...");
  const extras = [
    category && bankCategoryLabel(category),
    direction && (direction === "inflow" ? translate("Money In") : translate("Money Out")),
    includePayments && translate("Include payments and refunds"),
    includeHidden && translate("Show Hidden"),
  ].filter(Boolean);
  function selectPeriod(event) {
    const range = event.target.value;
    update(range ? { range, ...computeQuickDateRange(range) } : { range });
  }

  return (
    <section className="panel ledger-tools" aria-label={translate("Transaction filters")}>
      <div className="ledger-filters">
        <select aria-label={card ? translate("Card") : translate("Account")} value={account} onChange={e => update({ account: e.target.value })}>
          <option value="">{allAccounts}</option>
          {accounts.map(a => {
            const label = a.label || a.name || a;
            return <option key={a.id || label} value={label}>{label}</option>;
          })}
        </select>
        <select aria-label={translate("Period")} value={range} onChange={selectPeriod}>
          {QUICK_DATE_RANGES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          <option value="">{translate("Custom dates")}</option>
        </select>
        <div className="search-input-wrap">
          <Search size={16} />
          <input type="search" aria-label={searchLabel} placeholder={searchLabel}
            value={search} onChange={e => update({ search: e.target.value })} />
        </div>
        <button type="button" className="secondary" aria-expanded={more} aria-controls="ledger-extra" onClick={() => setMore(!more)}>
          <SlidersHorizontal size={16} /> {translate("Filters")}
          {extras.length > 0 && <span>{extras.length.toLocaleString(locale)}</span>}
        </button>
      </div>
      {!range && <div className="ledger-options">
        <label>{translate("From")}<input type="date" value={startDate} onChange={e => update({ startDate: e.target.value })} /></label>
        <label>{translate("To")}<input type="date" value={endDate} onChange={e => update({ endDate: e.target.value })} /></label>
      </div>}
      <div id="ledger-extra" className="ledger-options" hidden={!more}>
        <select aria-label={translate("Category")} value={category} onChange={e => update({ category: e.target.value })}>
          <option value="">{translate("All Categories")}</option>
          {categories.map(c => <option key={c} value={c}>{bankCategoryLabel(c)}</option>)}
        </select>
        {card ? (
          <label className="checkbox-label">
            <input type="checkbox" checked={includePayments} onChange={e => update({ includePayments: e.target.checked })} />
            {translate("Include payments and refunds")}
          </label>
        ) : (
          <select aria-label={translate("Direction")} value={direction} onChange={e => update({ direction: e.target.value })}>
            <option value="">{translate("All Directions")}</option>
            <option value="inflow">{translate("Inflow (Money In)")}</option>
            <option value="outflow">{translate("Outflow (Money Out)")}</option>
          </select>
        )}
        <label className="checkbox-label">
          <input type="checkbox" checked={includeHidden} onChange={e => update({ includeHidden: e.target.checked })} />
          {translate("Show Hidden")}
        </label>
      </div>
      {(filters || search || range !== "all") && <div className="ledger-scope">
        {range && startDate && <span>{period}</span>}
        {!more && extras.map((filter, i) => <span key={i}>{filter}</span>)}
        <button type="button" className="btn-reset-filters" onClick={reset}>
          <RotateCcw size={14} /> {translate("Reset filters")}
        </button>
      </div>}
      {children}
    </section>
  );
}
