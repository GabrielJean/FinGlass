import React from "react";
import { locale } from "../../i18n.js";
import { formatMoney } from "../../utils/formatters";
import "./RankedValues.css";

const share = new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function RankedValues({ title, sorted, label = key => key, range }) {
  const { low, scale, total } = range;
  return (
    <div>
      <h3>{title}</h3>
      <ol>
        {sorted.map(([key, value]) => (
          <li key={key}>
            <span>{label(key)}</span>
            <strong>
              {total > 0 && low === 0 && <span>{share.format(value / total)}</span>}
              {formatMoney(value)}
            </strong>
            <div aria-hidden="true">
              <i style={{ left: (Math.min(0, value) - low) * scale + "%", width: Math.abs(value) * scale + "%" }} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
