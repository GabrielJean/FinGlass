import { SortHeader, useTableSort, CompactSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort.js";
import { financialToday } from "../utils/financialCalendar.js";
import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState, useRef } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatMoney, formatPercent, formatAmountInput } from "../utils/formatters";
import { describeQuoteRefresh, formatPositionValue, isCadMarketValue } from "../utils/holdingValuation";
import { RefreshCw, Plus, Search, Trash2, Edit2, DollarSign, PieChart } from "lucide-react";
import { PortfolioMetrics } from "../components/PortfolioSummary";
import { HoldingsAllocation } from "../components/HoldingsAllocation";
import "./HoldingsView.css";

const accountKey = row => row.account_number || JSON.stringify([row.account_name, row.account_type]);
const accountName = row => row.account_name || translate(row.account_type) || translate("Standard");

function inAccount(row, selection) {
  return selection === "all" || selection === "type:" + row.account_type || selection === "account:" + accountKey(row);
}

function accountLabels(rows) {
  const names = new Map();
  const accounts = new Map();
  for (const row of rows) {
    const key = accountKey(row);
    if (accounts.has(key)) continue;
    const name = accountName(row);
    const count = (names.get(name) ?? 0) + 1;
    names.set(name, count);
    accounts.set(key, count === 1 ? name : name + " · " + count.toLocaleString(locale));
  }
  return accounts;
}

export function HoldingsView({ onNavigate, onImport }) {
  const sort = useTableSort();
  const sortLabels = [translate("Security"), translate("Account"), translate("Shares"), translate("Price"), translate("Book value (CAD)"), translate("Market value"), translate("Unrealized Gain / Loss")];
  const [excludedOnly, setExcludedOnly] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const results = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [holdings, setHoldings] = useState([]);
  const [filterAccount, setFilterAccount] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);

  // Quote lookup
  const [lookupSymbol, setLookupSymbol] = useState("");
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  // Modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [editingHolding, setEditingHolding] = useState(null);

  // Form state
  const [form, setForm] = useState({
    as_of: financialToday(),
    account_name: "",
    account_type: "TFSA",
    account_classification: "Registered",
    symbol: "",
    security_name: "",
    quantity: "",
    book_value_cad: "",
    market_value: "",
    market_price: "",
  });

  // Cash form state
  const [cashForm, setCashForm] = useState({
    as_of: financialToday(),
    balance: "",
  });

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const holdingsRes = await api.holdings.list();
      const rows = Array.isArray(holdingsRes) ? holdingsRes : (holdingsRes?.rows || []);
      setHoldings(rows);
      setExcludedOnly(false);
      setFilterAccount(current => rows.some(row => inAccount(row, current)) ? current : "all");
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      setError(err.message || translate("Failed to load holdings."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefreshQuotes = async () => {
    setError("");
    setRefreshingQuotes(true);
    setNotice("");
    try {
      const res = await api.holdings.refreshMarketValues();
      setNotice(describeQuoteRefresh(res), res.rows_skipped ? "warning" : "success");
      await loadData();
    } catch (err) {
      setError(err.message || translate("Failed to refresh quotes."));
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const handleLookupQuote = async (e) => {
    e.preventDefault();
    if (!lookupSymbol.trim()) return;
    setLookupLoading(true);
    setLookupResult(null);
    try {
      const quote = await api.holdings.getQuote(lookupSymbol.trim());
      setLookupResult(quote);
    } catch (err) {
      setError(`${translate("Quote lookup:")} ${err.message}`);
    } finally {
      setLookupLoading(false);
    }
  };

  const handleDelete = async (id, symbol) => {
    if (!window.confirm(`${translate("Are you sure you want to delete position")} ${symbol}?`)) return;
    try {
      await api.holdings.delete(id);
      setNotice(`${translate("Deleted position")} ${symbol}.`);
      const remaining = holdings.filter(h => h.id !== id);
      setHoldings(remaining);
      setFilterAccount(current => remaining.some(row => inAccount(row, current)) ? current : "all");
    } catch (err) {
      setError(err.message || translate("Failed to delete holding."));
    }
  };

  const handleSaveHolding = async (e) => {
    e.preventDefault();
    setError("");
    try {
      if (editingHolding) {
        await api.holdings.update(editingHolding.id, form);
      } else {
        await api.holdings.create(form);
      }
      setNotice(`${translate("Position saved for")} ${form.symbol.trim().toUpperCase()}.`);
      setIsAddModalOpen(false);
      setEditingHolding(null);
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to save position."));
    }
  };

  const handleSaveCash = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await api.holdings.upsertCashAccount({
        as_of: cashForm.as_of,
        amount: Number(cashForm.balance),
      });
      setNotice(translate("Saved cash position."));
      setIsCashModalOpen(false);
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to save cash position."));
    }
  };

  const openEditModal = (h) => {
    setEditingHolding(h);
    setForm({
      as_of: h.as_of,
      account_name: h.account_name,
      account_type: h.account_type || "TFSA",
      account_classification: h.account_classification || "Registered",
      symbol: h.symbol,
      security_name: h.security_name || "",
      quantity: h.quantity,
      book_value_cad: formatAmountInput(h.book_value_cad),
      market_value: formatAmountInput(h.market_value),
      market_price: h.market_price || (h.market_value / (h.quantity || 1)).toFixed(2),
      market_price_currency: (h.market_price && h.market_price_currency) || h.market_value_currency || "CAD",
      market_value_currency: h.market_value_currency || "CAD",
    });
    setIsAddModalOpen(true);
  };

  const openNewPosition = () => {
    setEditingHolding(null);
    setForm({
      as_of: financialToday(),
      account_name: "",
      account_type: "TFSA",
      account_classification: "Registered",
      symbol: "",
      security_name: "",
      quantity: "",
      book_value_cad: "",
      market_value: "",
      market_price: "",
    });
    setIsAddModalOpen(true);
  };

  const accounts = accountLabels(holdings);
  const accountTypes = [...new Set(holdings.map(row => row.account_type).filter(Boolean))];
  const query = searchQuery.trim().toLocaleLowerCase(locale);
  const matches = holdings.filter(row => {
    if (!inAccount(row, filterAccount)) return false;
    return !query || [row.symbol, row.security_name, accounts.get(accountKey(row))]
      .some(value => value?.toLocaleLowerCase(locale).includes(query));
  });
  const valued = matches.filter(isCadMarketValue);
  const excluded = matches.length - valued.length;
  const market = valued.reduce((sum, row) => sum + Number(row.market_value), 0);
  const book = valued.reduce((sum, row) => sum + Number(row.book_value_cad), 0);
  const summary = {
    positions: matches.length, positions_without_cad_value: excluded, market_value: market,
    book_value_cad: book, unrealized_return: market - book,
  };
  const showExcluded = excludedOnly && excluded > 0;
  const positions = showExcluded ? matches.filter(row => !isCadMarketValue(row)) : matches;
  const reset = () => {
    setFilterAccount("all");
    setSearchQuery("");
    setExcludedOnly(false);
  };

  return (
    <div className="holdings-view">
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("PORTFOLIO POSITIONS")}</p>
          <h1>{translate("Holdings & Positions")}</h1>
        </div>

        <div className="page-actions">
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            disabled={refreshingQuotes}
            onClick={handleRefreshQuotes}
          >
            <RefreshCw size={15} className={refreshingQuotes ? "spin" : ""} />
            {refreshingQuotes ? translate("Refreshing...") : translate("Refresh all quotes")}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const existingCash = holdings.find((h) => h.symbol === "CASH" && isCadMarketValue(h));
              setCashForm({
                as_of: existingCash ? existingCash.as_of : financialToday(),
                balance: existingCash ? formatAmountInput(existingCash.market_value) : "",
              });
              setIsCashModalOpen(true);
            }}
          >
            <DollarSign size={15} />
            {translate("Cash Position")}
          </button>
          <button
            type="button"
            onClick={openNewPosition}
          >
            <Plus size={15} />
            {translate("Add Position")}
          </button>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {loadFailed && <button type="button" className="secondary" onClick={loadData} disabled={loading}>{translate("Try again")}</button>}

      {holdings.length > 0 && <>
        <div className="holdings-filters">
          <select aria-label={translate("Account")} value={filterAccount}
            onChange={event => { setFilterAccount(event.target.value); setExcludedOnly(false); }}>
            <option value="all">{translate("All accounts")}</option>
            <optgroup label={translate("Account")}>
              {[...accounts].map(([key, name]) => <option key={key} value={"account:" + key}>{name}</option>)}
            </optgroup>
            {accountTypes.length > 0 && <optgroup label={translate("Account type")}>
              {accountTypes.map(type => <option key={type} value={"type:" + type}>{translate(type)}</option>)}
            </optgroup>}
          </select>
          <div className="search-input-wrap">
            <Search size={16} />
            <input type="search" aria-label={translate("Search symbol or name...")} placeholder={translate("Search symbol or name...")}
              value={searchQuery} onChange={event => { setSearchQuery(event.target.value); setExcludedOnly(false); }} />
          </div>
          {(filterAccount !== "all" || searchQuery) && <button type="button" className="secondary" onClick={reset}>{translate("Reset filters")}</button>}
        </div>
        {matches.length > 0 && <section className="portfolio-summary" aria-labelledby="portfolio-value">
          <PortfolioMetrics summary={summary} as_of={matches[0].as_of} label={translate("Market value (CAD)")}>
            {excluded > 0 && <button type="button" className="link" onClick={() => {
              setExcludedOnly(true);
              results.current.focus();
            }}>{translate("Review excluded positions")}</button>}
          </PortfolioMetrics>
        </section>}
      </>}

      <details className="panel holdings-lookup">
        <summary>{translate("Look up a quote")}</summary>
        <form onSubmit={handleLookupQuote} style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <input
            type="text"
            aria-label={translate("Symbol")} placeholder={translate("e.g. VFV.TO, AAPL")}
            value={lookupSymbol}
            onChange={(e) => setLookupSymbol(e.target.value)}
            style={{ width: "160px", padding: "0.5rem 0.75rem" }}
          />
          <button type="submit" className="secondary" disabled={lookupLoading} style={{ padding: "0.5rem 0.9rem" }}>
            {lookupLoading ? translate("Looking up...") : translate("Get Quote")}
          </button>

          {lookupResult && (
            <div className="holdings-quote">
              <span className="status positive">{lookupResult.symbol}</span>
              <strong className="num" style={{ fontSize: "1.1rem" }}>
                {lookupResult.currency && lookupResult.currency_verified !== false
                  ? formatPositionValue(lookupResult.price, lookupResult.currency)
                  : `${formatFixed(Number(lookupResult.price), 2)} ${translate("(currency unverified)")}`}
              </strong>
              {lookupResult.change_pct !== undefined && (
                <span className={`fine ${lookupResult.change_pct >= 0 ? "text-positive" : "text-negative"}`}>
                  {formatPercent(lookupResult.change_pct)}
                </span>
              )}
            </div>
          )}
        </form>
      </details>
      <HoldingsAllocation rows={valued} accountKey={accountKey} accounts={accounts} />

      {(!loadFailed || holdings.length > 0) && <section className="panel holdings-results">
        {positions.length > 0 && <div className="holdings-heading">
          <h2 ref={results} tabIndex={-1} aria-live="polite">
            {showExcluded ? translate("Excluded positions") : positions.length === 1 ? translate("1 position")
              : translate("{count} positions", { count: positions.length.toLocaleString(locale) })}
          </h2>
          {showExcluded && <button type="button" className="secondary" onClick={() => {
            setExcludedOnly(false);
            results.current.focus();
          }}>{translate("Show matching positions")}</button>}
        </div>}
        {loading && !holdings.length ? (
          <div className="loading">{translate("Loading holdings...")}</div>
        ) : !holdings.length ? (
          <EmptyState icon={PieChart}>
            <h3>{translate("No positions yet")}</h3>
            <p>{translate("Add your first position to start tracking its value and return.")}</p>
            <button type="button" onClick={openNewPosition}>{translate("Add position")}</button>
          </EmptyState>
        ) : !positions.length ? (
          <EmptyState icon={Search}>
            <h3>{translate("No matching positions")}</h3>
            <p>{translate("Try a different account, symbol, or security name.")}</p>
            <button type="button" className="secondary" onClick={reset}>{translate("Reset filters")}</button>
          </EmptyState>
        ) : (
          <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("Holdings positions")}>
            <CompactSort sort={sort} labels={sortLabels} />
            <table>
              <thead>
                <tr>
                  <SortHeader sort={sort} column={0}>{sortLabels[0]}</SortHeader>
                  <SortHeader sort={sort} column={1}>{sortLabels[1]}</SortHeader>
                  <SortHeader sort={sort} column={2} className="num">{sortLabels[2]}</SortHeader>
                  <SortHeader sort={sort} column={3} className="num">{sortLabels[3]}</SortHeader>
                  <SortHeader sort={sort} column={4} className="num">{sortLabels[4]}</SortHeader>
                  <SortHeader sort={sort} column={5} className="num">{sortLabels[5]}</SortHeader>
                  <SortHeader sort={sort} column={6} className="num">{sortLabels[6]}</SortHeader>
                  <th>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {sort.ordered(positions, [
                  h => h.symbol, h => accounts.get(accountKey(h)), numeric("quantity"),
                  h => Number(h.market_price) || (h.quantity > 0 ? h.market_value / h.quantity : null),
                  numeric("book_value_cad"), numeric("market_value"),
                  h => isCadMarketValue(h) ? Number(h.unrealized_return ?? (h.market_value - h.book_value_cad)) : null,
                ]).map(h => {
                  const gain = Number(h.unrealized_return ?? (h.market_value - h.book_value_cad));
                  const price = h.market_price || (Number(h.quantity) > 0 ? h.market_value / h.quantity : null);
                  return (
                    <tr key={h.id}>
                      <td className="holding-security">
                        <button type="button" className="link" onClick={() => onNavigate("acb", { symbol: h.symbol })}
                          title={translate("View ACB Ledger for this security")}>{h.symbol}</button>
                        <div className="fine">{h.security_name}</div>
                      </td>
                      <td className="holding-account">{accounts.get(accountKey(h))}</td>
                      <td className="num" data-label={translate("Shares")}>{formatFixed(Number(h.quantity), 4)}</td>
                      <td className="num" data-label={translate("Price")}>{price === null ? "—" : formatPositionValue(
                        price, h.market_price ? h.market_price_currency : h.market_value_currency,
                      )}</td>
                      <td className="num" data-label={translate("Book value (CAD)")}>{formatMoney(h.book_value_cad)}</td>
                      <td className="num holding-value" data-label={translate("Market value")}>{formatPositionValue(h.market_value, h.market_value_currency)}</td>
                      <td className="num" data-label={translate("Unrealized Gain / Loss")}>
                        {isCadMarketValue(h) ? <div className={gain === 0 ? "" : gain > 0 ? "text-positive" : "text-negative"}>
                          <strong>{formatMoney(gain)}</strong>
                          {Number(h.book_value_cad) > 0 && <div>{formatPercent(gain / h.book_value_cad * 100)}</div>}
                        </div> : <span className="fine">{translate("No CAD valuation")}</span>}
                      </td>
                      <td className="holding-actions">
                        <button
                          type="button"
                          className="link"
                          onClick={() => openEditModal(h)}
                          title={translate("Edit Position")}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          className="link destructive"
                          onClick={() => handleDelete(h.id, h.symbol)}
                          title={translate("Delete Position")}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>}

      {/* Add / Edit Holding Modal */}
      {isAddModalOpen && (
        <div className="modal-overlay" onClick={() => setIsAddModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{editingHolding ? translate("UPDATE POSITION") : translate("NEW HOLDING")}</p>
            <h2>{editingHolding ? `${translate("Edit")} ${form.symbol}` : translate("Add Investment Position")}</h2>

            <form onSubmit={handleSaveHolding} className="stack">
              <div className="form-grid-2">
                <label>
                  <span>{translate("Ticker Symbol")}</span>
                  <input
                    type="text"
                    required
                    placeholder={translate("e.g. VFV.TO")}
                    value={form.symbol}
                    onChange={(e) => setForm({ ...form, symbol: e.target.value.toUpperCase() })}
                  />
                </label>
                <label>
                  <span>{translate("Account Name")}</span>
                  <input
                    type="text"
                    required
                    placeholder={translate("e.g. Wealthsimple TFSA")}
                    value={form.account_name}
                    onChange={(e) => setForm({ ...form, account_name: e.target.value })}
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Account Type")}</span>
                  <select
                    value={form.account_type}
                    onChange={(e) => setForm({ ...form, account_type: e.target.value })}
                  >
                    <option value="TFSA">{translate("TFSA")}</option>
                    <option value="RRSP">{translate("RRSP")}</option>
                    <option value="FHSA">{translate("FHSA")}</option>
                    <option value="Non-Registered">{translate("Non-Registered / Margin")}</option>
                    <option value="Corporate">{translate("Corporate")}</option>
                  </select>
                </label>

                <label>
                  <span>{translate("Security Name")}</span>
                  <input
                    type="text"
                    placeholder={translate("e.g. Vanguard S&P 500 ETF")}
                    value={form.security_name}
                    onChange={(e) => setForm({ ...form, security_name: e.target.value })}
                  />
                </label>
              </div>

              <div className="form-grid-3">
                <label>
                  <span>{translate("Quantity (Shares)")}</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="100"
                    value={form.quantity}
                    onChange={(e) => {
                      const qty = e.target.value;
                      const unitValue = form.quantity && form.market_value !== ""
                        ? Number(form.market_value) / Number(form.quantity)
                        : 0;
                      const mv = qty && Number.isFinite(unitValue) && unitValue !== 0
                        ? (Number(qty) * unitValue).toFixed(2) : form.market_value;
                      setForm({ ...form, quantity: qty, market_value: mv });
                    }}
                  />
                </label>

                <label>
                  <span>{translate("Book Value (Cost)")}</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder={translate("CAD $")}
                    value={form.book_value_cad}
                    onChange={(e) => setForm({ ...form, book_value_cad: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Market Value (")}{form.market_value_currency || "CAD"})</span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder={form.market_value_currency || "CAD"}
                    value={form.market_value}
                    onChange={(e) => setForm({ ...form, market_value: e.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>{translate("As of Date")}</span>
                <input
                  type="date"
                  required
                  value={form.as_of}
                  onChange={(e) => setForm({ ...form, as_of: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsAddModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">
                  {editingHolding ? translate("Save Changes") : translate("Create Position")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cash Account Modal */}
      {isCashModalOpen && (
        <div className="modal-overlay" onClick={() => setIsCashModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("CASH POSITION")}</p>
            <h2>{translate("Manage Cash Balance")}</h2>
            <p className="fine" style={{ marginBottom: "1rem" }}>
              {translate("Set your overall cash reserve for this snapshot date. Set balance to 0 to remove.")}
            </p>

            <form onSubmit={handleSaveCash} className="stack">
              <label>
                <span>{translate("Cash Balance (CAD)")}</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={cashForm.balance}
                  onChange={(e) => setCashForm({ ...cashForm, balance: e.target.value })}
                />
              </label>

              <label>
                <span>{translate("As of Date")}</span>
                <input
                  type="date"
                  required
                  value={cashForm.as_of}
                  onChange={(e) => setCashForm({ ...cashForm, as_of: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsCashModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Save Cash Position")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

