import React from "react";
import { PieChart } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { formatMoney } from "../utils/formatters";
import { CollapsibleChartSection } from "./charts/CollapsibleChartSection";

const share = new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

function rank(rows, groupBy) {
  const totals = new Map();
  for (const row of rows) {
    const key = groupBy(row);
    totals.set(key, (totals.get(key) ?? 0) + Number(row.market_value));
  }
  return [...totals].sort((a, b) => b[1] - a[1]);
}

function RankedValues({ title, sorted, label, range }) {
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

export function HoldingsAllocation({ rows, accountKey, accounts }) {
  if (!rows.length) return null;
  const symbols = rank(rows, row => row.symbol || translate("Unknown"));
  const byAccount = rank(rows, accountKey);
  // Both charts use the same scale, including when positions cross zero.
  const low = Math.min(0, symbols.at(-1)[1], byAccount.at(-1)[1]);
  const high = Math.max(0, symbols[0][1], byAccount[0][1]);
  const range = { low, scale: 100 / (high - low || 1), total: symbols.reduce((sum, [, value]) => sum + value, 0) };
  return (
    <CollapsibleChartSection title={translate("Market value breakdown")}
      subtitle={translate("Only matching positions valued in CAD are included.")}
      storageKey="finglass_collapse_holdings_charts" icon={PieChart}
      style={{ marginBottom: "var(--space-4)" }}>
      <div className="holdings-ranks">
        <RankedValues title={translate("By symbol")} sorted={symbols} range={range} label={key => key} />
        <RankedValues title={translate("By account")} sorted={byAccount} range={range} label={key => accounts.get(key)} />
      </div>
    </CollapsibleChartSection>
  );
}
