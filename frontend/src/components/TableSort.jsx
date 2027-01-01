import React, { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { sortRows } from "../utils/tableSort.js";

export function useTableSort(initial = null, onChange) {
  const [index, setIndex] = useState(initial);
  const [descending, setDescending] = useState(initial !== null);
  function change(next) {
    onChange?.();
    setIndex(next);
    setDescending(next === index && !descending);
  }
  function ordered(rows, fields) {
    return sortRows(rows, fields[index], descending, locale);
  }
  return { index, descending, change, ordered };
}

export function SortHeader({ sort, column, children, ...props }) {
  const active = sort.index === column;
  const Icon = !active ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp;
  return (
    <th {...props} scope="col" aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}>
      <button type="button" className="column-sort" onClick={event => {
        const frame = event.currentTarget.closest(".table-scroll, .import-review .table-wrap");
        if (frame) frame.scrollTop = 0;
        const ledger = event.currentTarget.closest(".ledger-rows");
        if (ledger && ledger.getBoundingClientRect().top < 0) ledger.scrollIntoView({ block: "start" });
        sort.change(column);
      }}>
        {children}<Icon size={14} aria-hidden="true" />
      </button>
    </th>
  );
}

export function CompactSort({ sort, labels }) {
  const Icon = sort.descending ? ArrowDown : ArrowUp;
  return (
    <div className="compact-sort">
      <select aria-label={translate("Sort by")} value={sort.index ?? ""}
        onChange={event => sort.change(Number(event.target.value))}>
        <option disabled value="">{translate("Sort by")}</option>
        {labels.map((label, index) => label && <option key={index} value={index}>{label}</option>)}
      </select>
      {sort.index !== null && <button type="button" className="secondary"
        aria-label={sort.descending ? translate("Sort ascending") : translate("Sort descending")}
        onClick={() => sort.change(sort.index)}><Icon size={16} aria-hidden="true" /></button>}
    </div>
  );
}
