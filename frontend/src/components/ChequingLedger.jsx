import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, Eye, EyeOff, Trash2, X } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { bankCategoryLabel } from "../utils/bankCategories";
import { formatDate } from "../utils/formatters";

const signed = new Intl.NumberFormat(locale, {
  style: "currency", currency: "CAD", signDisplay: "exceptZero",
});

function amountLabel(row) {
  if (!row.currency || row.currency === "CAD") return signed.format(row.amount);
  return new Intl.NumberFormat(locale, {
    signDisplay: "exceptZero", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(row.amount) + " " + row.currency;
}

function Amount({ row }) {
  return <strong className={row.amount < 0 ? "text-negative" : "text-positive"}>{amountLabel(row)}</strong>;
}

const description = row => row.description || row.memo || translate("No description");
const category = row => bankCategoryLabel(row.category) || translate("Uncategorized");
const account = row => row.account_label || translate("Chequing");

export function ChequingLedger({ rows, selectedIds, onSelectAll, onSelect, onHide, onDelete }) {
  const [item, setItem] = useState(null);
  const dialog = useRef(null);
  useEffect(() => {
    if (item) dialog.current.showModal();
  }, [item]);
  const close = () => dialog.current.close();
  const selectAll = translate("Select all loaded transactions");

  return (
    <>
      <div className="ledger-rows">
        <table aria-label={translate("Chequing transactions")}>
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
              <th>{translate("Date")}</th>
              <th>{translate("Description")}</th>
              <th>{translate("Category")}</th>
              <th>{translate("Account")}</th>
              <th className="num">{translate("Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const label = description(row);
              const date = formatDate(row.transaction_date);
              const identity = { description: label, date, amount: amountLabel(row) };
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
                  <td className="ledger-account">{account(row)}</td>
                  <td className="num"><Amount row={row} /></td>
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
            <div className="ledger-detail-value"><Amount row={item} /></div>
            <strong>{description(item)} {item.is_hidden && translate("(hidden)")}</strong>
            <dl>
              <dt>{translate("Date")}</dt><dd>{formatDate(item.transaction_date)}</dd>
              <dt>{translate("Account")}</dt><dd>{account(item)}</dd>
              <dt>{translate("Category")}</dt><dd>{category(item)}</dd>
              <dt>{translate("Currency")}</dt><dd>{item.currency || "CAD"}</dd>
              {item.transaction_code && <><dt>{translate("Transaction code")}</dt><dd>{item.transaction_code}</dd></>}
            </dl>
            <div className="page-actions">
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
