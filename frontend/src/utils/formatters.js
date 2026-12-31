import { locale, translate } from "../i18n.js";

const moneyOptions = {
  style: "currency",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "negative",
};
const cad = new Intl.NumberFormat(locale, { ...moneyOptions, currency: "CAD" });
const usd = new Intl.NumberFormat(locale, { ...moneyOptions, currency: "USD" });
const compactCad = new Intl.NumberFormat(locale, {
  ...moneyOptions, currency: "CAD", notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1,
});
const percentPoints = new Intl.NumberFormat(locale, {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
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

// Pass decimal strings directly to Intl to keep precision when rounding to cents.
export const formatMoney = (val, currency = "CAD") => (currency === "USD" ? usd : cad).format(val || 0);

export const formatCompactMoney = (val) => compactCad.format(val || 0);

export function formatTransactionCount(count) {
  const params = { count: count.toLocaleString(locale) };
  return count === 1 ? translate("{count} transaction", params) : translate("{count} transactions", params);
}

// Callers supply percentage points, e.g. 12.5 for 12.50%.
export const formatPercent = (val) => `${percentPoints.format(val || 0)}${locale === "fr-CA" ? "\u00a0" : ""}%`;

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
