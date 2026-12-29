export const IMPORT_TYPES = [
  { id: "auto", label: "Auto-detect", formats: [".csv", ".pdf", ".xlsx"], multiple: true },
  { id: "holdings", label: "Holdings snapshot", formats: [".csv"], multiple: false },
  { id: "acb", label: "Capital gains & ACB", formats: [".csv", ".pdf"], multiple: true },
  { id: "chequing", label: "Chequing transactions", formats: [".csv"], multiple: true },
  { id: "credit", label: "Credit card transactions", formats: [".csv"], multiple: true },
  { id: "paychecks", label: "Pay history", formats: [".xlsx"], multiple: true },
  { id: "registered-wealthsimple", label: "Wealthsimple registered accounts", formats: [".csv"], multiple: false },
  { id: "tfsa", label: "TFSA contributions & withdrawals", formats: [".csv"], multiple: false },
  { id: "rrsp", label: "RRSP contributions", formats: [".csv"], multiple: false },
  { id: "fhsa", label: "FHSA contributions & withdrawals", formats: [".csv"], multiple: false },
];

export function normalizeImportCategory(category) {
  const aliases = { "credit-card": "credit", registered: "tfsa", registered_tfsa: "tfsa", registered_rrsp: "rrsp", registered_fhsa: "fhsa" };
  const value = aliases[category] || category;
  return IMPORT_TYPES.some((type) => type.id === value) ? value : "auto";
}

export function getImportParams(search) {
  const query = new URLSearchParams(search);
  const category = normalizeImportCategory(query.get("category"));
  return {
    category,
    ...(query.get("tab") === "backup" ? { tab: "backup" } : {}),
    ...(category === "chequing" && query.get("account") ? { accountLabel: query.get("account") } : {}),
    ...(category === "credit" && query.get("card") ? { cardLabel: query.get("card") } : {}),
  };
}

export function getImportPath(params = {}) {
  const category = normalizeImportCategory(params.category);
  const query = new URLSearchParams();
  if (category !== "auto") query.set("category", category);
  if (params.tab === "backup") query.set("tab", "backup");
  if (category === "chequing" && params.accountLabel) query.set("account", params.accountLabel);
  if (category === "credit" && params.cardLabel) query.set("card", params.cardLabel);
  return `/import${query.size ? `?${query}` : ""}`;
}
