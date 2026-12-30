import { locale, translate } from "../i18n.js";
import { formatMoney } from "./formatters";

export function isCadMarketValue(holding) {
  const currency = holding.market_value_currency?.trim().toUpperCase();
  return !currency || currency === "CAD";
}

const nativeNumber = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatPositionValue(value, currency) {
  return currency && currency.trim().toUpperCase() !== "CAD"
    ? `${nativeNumber.format(Number(value))} ${currency}`
    : formatMoney(value);
}

export function describeQuoteRefresh({ rows_updated, rows_skipped }) {
  const updated = rows_updated === 1
    ? translate("Updated one position in CAD.")
    : translate("Updated {count} positions in CAD.", { count: rows_updated.toLocaleString(locale) });
  if (!rows_skipped) return updated;
  const skipped = rows_skipped === 1
    ? translate("Kept the previous value for one position.")
    : translate("Kept the previous values for {count} positions.", { count: rows_skipped.toLocaleString(locale) });
  return `${updated} ${skipped}`;
}

export function describeExcludedPositions(count) {
  return count === 1
    ? translate("CAD totals exclude one position in another currency.")
    : translate("CAD totals exclude {count} positions in other currencies.", { count: count.toLocaleString(locale) });
}
