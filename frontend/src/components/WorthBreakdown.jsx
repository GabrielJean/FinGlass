import React from "react";
import { Plus, X } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { formatDate, formatMoney } from "../utils/formatters";

const suggestions = [translate("Home"), translate("Vehicle"), translate("Cash"),
  translate("Investments"), translate("Mortgage"), translate("Car loan"), translate("Credit card balance")];

export function seriesKey(item) {
  return JSON.stringify([item.kind, item.name.trim().toLowerCase()]);
}

export function itemLabel(item) {
  return item.kind === "debt" ? translate("Debt · {name}", { name: item.name })
    : translate("Asset · {name}", { name: item.name });
}

// Use integer cents for the preview, including amounts beyond safe float precision.
const toDecimal = new Intl.NumberFormat("en-CA", {
  useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function cents(value) {
  if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) >= 1e14) return 0n;
  return BigInt(toDecimal.format(value || 0).replace(".", ""));
}

function dollars(value) {
  const digits = (value < 0n ? -value : value).toString().padStart(3, "0");
  return (value < 0n ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
}

export function breakdownAmounts(items) {
  let assets = 0n;
  let debts = 0n;
  for (const item of items) {
    if (item.kind === "debt") debts += cents(item.amount);
    else assets += cents(item.amount);
  }
  return { assets: dollars(assets), debts: dollars(debts), net: dollars(assets - debts) };
}

export function BreakdownSummary({ items, showItems = false }) {
  const { assets, debts, net } = breakdownAmounts(items);
  return (
    <dl className="worth-composition" aria-live={showItems ? undefined : "polite"}>
      {showItems && items.map(item => (
        <div key={seriesKey(item)}><dt>{itemLabel(item)}</dt><dd>{formatMoney(item.amount)}</dd></div>
      ))}
      <div><dt>{translate("Total assets")}</dt><dd>{formatMoney(assets)}</dd></div>
      <div><dt>{translate("Total liabilities")}</dt><dd>{formatMoney(debts)}</dd></div>
      <div><dt>{translate("Calculated net worth")}</dt><dd>{formatMoney(net)}</dd></div>
    </dl>
  );
}

export function BreakdownEditor({ items, previous, onChange }) {
  function update(index, patch) {
    onChange(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  }
  return (
    <fieldset className="worth-editor">
      <legend>{translate("Assets and debts (optional)")}</legend>
      <p className="fine">{translate("Add all assets and debts as positive amounts. Their difference replaces the manual total. Reuse names to track items over time.")}</p>
      <datalist id="worth-names">
        {suggestions.map(name => <option key={name} value={name} />)}
      </datalist>
      {items.map((item, index) => (
        <div className="worth-item" key={index}>
          <label>{translate("Type")}
            <select value={item.kind} onChange={e => update(index, { kind: e.target.value })}>
              <option value="asset">{translate("Asset")}</option>
              <option value="debt">{translate("Debt")}</option>
            </select>
          </label>
          <label>{translate("Item name")}
            <input required maxLength={100} list="worth-names" value={item.name}
              placeholder={item.kind === "asset" ? translate("Home") : translate("Mortgage")}
              onChange={e => update(index, { name: e.target.value })} />
          </label>
          <label>{translate("Amount (CAD)")}
            <input type="number" required min="0" step="0.01" value={item.amount}
              onChange={e => update(index, { amount: e.target.value })} />
          </label>
          <button type="button" className="ghost" aria-label={translate("Remove item {number}", { number: (index + 1).toLocaleString(locale) })}
            onClick={() => onChange(items.filter((_, i) => i !== index))}><X size={16} /></button>
        </div>
      ))}
      <div className="page-actions">
        <button type="button" className="secondary" onClick={() => onChange([...items, { kind: "asset", name: "", amount: "" }])}>
          <Plus size={16} />{translate("Add item")}
        </button>
        {!items.length && previous && <button type="button" className="secondary"
          onClick={() => onChange(previous.breakdown)}>
          {translate("Copy items from {date}", { date: formatDate(previous.entry_date) })}
        </button>}
      </div>
      {items.length > 0 && <BreakdownSummary items={items} />}
    </fieldset>
  );
}
