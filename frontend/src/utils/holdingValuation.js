import { formatMoney } from "./formatters";

export function isCadMarketValue(holding) {
  const currency = holding.market_value_currency?.trim().toUpperCase();
  return !currency || currency === "CAD";
}

const nativeNumber = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatPositionValue(value, currency) {
  return currency && currency.trim().toUpperCase() !== "CAD"
    ? `${nativeNumber.format(Number(value))} ${currency}`
    : formatMoney(value);
}

export function describeQuoteRefresh(result) {
  const updated = `Updated ${result.rows_updated} positions in CAD.`;
  if (!result.rows_skipped) return updated;
  return `${updated} Kept the previous value for ${result.rows_skipped} ${result.rows_skipped === 1 ? "position" : "positions"}.`;
}
