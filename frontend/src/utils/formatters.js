const currencyFormatter = new Intl.NumberFormat("en-CA", {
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
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  }
  return currencyFormatter.format(num);
};

export const formatTransactionCount = (count) => `${count} ${count === 1 ? "transaction" : "transactions"}`;

export const formatPercent = (val) => {
  const num = Number(val || 0);
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toFixed(2)}%`;
};

export const formatDate = (dateStr) => {
  if (!dateStr) return "-";
  try {
    const parts = dateStr.split("T")[0].split("-");
    if (parts.length === 3) {
      const [year, month, day] = parts;
      const d = new Date(Number(year), Number(month) - 1, Number(day));
      return new Intl.DateTimeFormat("en-CA", {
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
    return new Intl.DateTimeFormat("en-CA", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(val));
  } catch {
    return val;
  }
};

