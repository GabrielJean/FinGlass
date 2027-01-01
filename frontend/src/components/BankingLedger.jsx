import { SortHeader, CompactSort } from "./TableSort";
import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, Edit2, Eye, EyeOff, Trash2, X } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { bankCategoryLabel } from "../utils/bankCategories";
import "./BankingLedger.css";
import { formatDate, formatMoney } from "../utils/formatters";

const signed = new Intl.NumberFormat(locale, {
  style: "currency", currency: "CAD", signDisplay: "exceptZero",
});

function amountLabel(row, card) {
  if (card) return formatMoney(row.amount);
  if (!row.currency || row.currency === "CAD") return signed.format(row.amount);
  return new Intl.NumberFormat(locale, {
    signDisplay: "exceptZero", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(row.amount) + " " + row.currency;
}

function Amount({ row, card }) {
  const tone = card ? (row.amount < 0 ? "text-positive" : "")
    : row.amount < 0 ? "text-negative" : "text-positive";
  return <strong className={Number(row.amount) ? tone : ""}>
    {amountLabel(row, card)}
  </strong>;
}

function CardDetails({ item }) {
  return <>
    {item.posted_date && <><dt>{translate("Posted date")}</dt><dd>{formatDate(item.posted_date)}</dd></>}
    {item.activity_type && <><dt>{translate("Activity type")}</dt><dd>{translate(item.activity_type)}</dd></>}
    {item.status && <><dt>{translate("Status")}</dt><dd>{translate(item.status)}</dd></>}
    {item.rewards != null && <><dt>{translate("Rewards")}</dt><dd>{formatMoney(item.rewards)}</dd></>}
  </>;
}

export function BankingLedger({ sort, card = false, rows, selectedIds, onSelectAll, onSelect, onHide, onDelete, onEdit }) {
  const description = row => (card && row.merchant_name) || row.description || row.memo || translate("No description");
  const category = row => bankCategoryLabel(row.merchant_category || row.category) || translate("Uncategorized");
  const account = row => card ? row.card_label || row.provider || translate("Card") : row.account_label || translate("Chequing");
  const accountHeading = card ? translate("Card") : translate("Account");
  const labels = [translate("Date"), card ? translate("Merchant") : translate("Description"),
    translate("Category"), accountHeading, translate("Amount")];
  const [item, setItem] = useState(null);
  const dialog = useRef(null);
  useEffect(() => {
    if (item) dialog.current.showModal();
  }, [item]);
  const close = () => dialog.current.close();
  const selectAll = translate("Select all loaded transactions");

  return (
    <>
      <CompactSort sort={sort} labels={labels} />
      <div className="ledger-rows">
        <table aria-label={card ? translate("Credit card transactions") : translate("Chequing transactions")}>
          <thead>
            <tr>
              <th>
                <label>
                  <input type="checkbox" aria-label={selectAll}
                    checked={selectedIds.size === rows.length}
                    ref={node => { if (node) node.indeterminate = selectedIds.size > 0 && selectedIds.size < rows.length; }}
                    onChange={onSelectAll} />
                  <span>{selectAll}</span>
                </label>
              </th>
              {labels.map((label, index) => (
                <SortHeader key={label} sort={sort} column={index} className={index === 4 ? "num" : ""}>{label}</SortHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const label = description(row);
              const date = formatDate(row.transaction_date);
              const identity = { description: label, date, amount: amountLabel(row, card) };
              return (
                <tr key={row.id} className={selectedIds.has(row.id) ? "is-selected" : ""}>
                  <td><label>
                    <input type="checkbox" checked={selectedIds.has(row.id)} onChange={() => onSelect(row.id)}
                      aria-label={translate("Select {description}, {date}, {amount}", identity)} />
                  </label></td>
                  <td className="ledger-date">{date}</td>
                  <td className="ledger-name">
                    <button type="button" onClick={() => setItem(row)}
                      aria-label={translate("View {description}, {date}, {amount}", identity)}>
                      <span>{row.is_hidden && <>{translate("(hidden)")} </>}{label}</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </td>
                  <td className="ledger-category">{category(row)}</td>
                  <td className="ledger-account">{account(row)}
                    {card && row.activity_type && row.activity_type !== "Purchase" && <> · {translate(row.activity_type)}</>}
                    {card && row.status === "Pending" && <> · {translate("Pending")}</>}
                  </td>
                  <td className="num"><Amount card={card} row={row} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <dialog className="modal-dialog ledger-dialog" ref={dialog} aria-labelledby="ledger-title"
        onClose={() => setItem(null)} onClick={event => { if (event.target === dialog.current) close(); }}>
        <div>
          <div className="ledger-heading">
            <h2 id="ledger-title">{translate("Transaction details")}</h2>
            <button type="button" className="secondary" aria-label={translate("Close details")} onClick={close}>
              <X size={18} />
            </button>
          </div>
          {item && <>
            <div className="ledger-detail-value"><Amount card={card} row={item} /></div>
            <strong>{description(item)} {item.is_hidden && translate("(hidden)")}</strong>
            <dl>
              <dt>{translate("Date")}</dt><dd>{formatDate(item.transaction_date)}</dd>
              <dt>{accountHeading}</dt><dd>{account(item)}</dd>
              <dt>{translate("Category")}</dt><dd>{category(item)}</dd>
              <dt>{translate("Currency")}</dt><dd>{item.currency || "CAD"}</dd>
              {card && <CardDetails item={item} />}
              {item.transaction_code && <><dt>{translate("Transaction code")}</dt><dd>{item.transaction_code}</dd></>}
            </dl>
            <div className="page-actions">
              {onEdit && <button type="button" onClick={() => { close(); onEdit(item); }}>
                <Edit2 size={16} /> {translate("Edit transaction")}
              </button>}
              <button type="button" className="secondary" onClick={() => { close(); onHide(item.id, item.is_hidden); }}>
                {item.is_hidden ? <Eye size={16} /> : <EyeOff size={16} />}
                {item.is_hidden ? translate("Unhide transaction") : translate("Hide transaction")}
              </button>
              <button type="button" className="danger" onClick={() => { close(); onDelete(item.id); }}>
                <Trash2 size={16} /> {translate("Delete transaction")}
              </button>
            </div>
          </>}
        </div>
      </dialog>
    </>
  );
}
