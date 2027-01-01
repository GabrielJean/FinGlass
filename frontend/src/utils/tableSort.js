const missing = x => x == null || x === "" || Number.isNaN(x);

export function sortRows(rows, value, descending, locale) {
  if (!value) return rows;
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return rows.map(row => ({ row, key: value(row) })).sort(({ key: a }, { key: b }) => {
    if (missing(a) || missing(b)) return Number(missing(a)) - Number(missing(b));
    const order = typeof a === "number" && typeof b === "number" ? a - b : collator.compare(a, b);
    return descending ? -order : order;
  }).map(item => item.row);
}

export const numeric = field => row => row[field] == null ? null : Number(row[field]);
