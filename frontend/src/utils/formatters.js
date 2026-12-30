import { locale, translate } from "../i18n.js";
const currencyFormatter = new Intl.NumberFormat(locale, {
  style: "currency",
  currency: "CAD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Normalize a decimal string for editing without converting it to a floating
// point number or discarding significant digits beyond cents.
export const formatAmountInput = (value) => {
  if (value == null || value === "") return "";
  const text = String(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  const [whole, fraction = ""] = text.split(".");
  return `${whole}.${fraction.replace(/0+$/, "").padEnd(2, "0")}`;
};

export const formatMoney = (val, currency = "CAD") => {
  const num = Number(val || 0);
  if (currency === "USD") {
    return new Intl.NumberFormat(locale === "fr-CA" ? locale : "en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  }
  return currencyFormatter.format(num);
};

export function formatTransactionCount(count) {
  const params = { count: count.toLocaleString(locale) };
  return count === 1 ? translate("{count} transaction", params) : translate("{count} transactions", params);
}

export const formatPercent = (val) => {
  const num = Number(val || 0);
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}${locale === "fr-CA" ? " " : ""}%`;
};

export const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  try {
    const parts = dateStr.split("T")[0].split("-");
    if (parts.length === 3) {
      const [year, month, day] = parts;
      const d = new Date(Number(year), Number(month) - 1, Number(day));
      return new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(d);
    }
    return dateStr;
  } catch {
    return dateStr;
  }
};

export const formatDateTime = (val) => {
  if (!val) return "-";
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(val));
  } catch {
    return val;
  }
};


export function formatYears(count) {
  return count === 1 ? translate("1 year") : translate("{count} years", { count: Number(count).toLocaleString(locale) });
}

export function formatShortfallDuration(shortfall) {
  return translate("{duration} initially · {total} total", {
    duration: formatYears(shortfall.first_episode_years),
    total: formatYears(shortfall.years_affected),
  });
}

export function transactionNotice(action, count) {
  const params = { count: count.toLocaleString(locale) };
  switch (action) {
    case "hidden":
      return count === 1 ? translate("Hidden {count} transaction.", params) : translate("Hidden {count} transactions.", params);
    case "unhidden":
      return count === 1 ? translate("Unhidden {count} transaction.", params) : translate("Unhidden {count} transactions.", params);
    case "deleted":
      return count === 1 ? translate("Deleted {count} transaction.", params) : translate("Deleted {count} transactions.", params);
    case "updated":
      return count === 1 ? translate("Updated {count} transaction.", params) : translate("Updated {count} transactions.", params);
    default:
      throw new Error("Unknown transaction notice");
  }
}
