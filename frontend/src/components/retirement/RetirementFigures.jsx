import React from "react";
import { locale, translate } from "../../i18n.js";
import { formatMoney } from "../../utils/formatters";

export const amount = value => Number.isFinite(value) ? formatMoney(value) : translate("Not available");
const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 });
export const percentage = value => Number.isFinite(value) ? percent.format(value / 100) : translate("Not available");

export function ProjectionPeriod({ rows }) {
  const first = rows?.[0]?.year;
  const last = rows?.at(-1)?.year;
  if (!first || !last) return null;
  return <span className="projection-period">{first === last ? first : `${first}–${last}`}</span>;
}

export function Figures({ rows }) {
  return (
    <dl className="retirement-figures">
      {rows.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}
