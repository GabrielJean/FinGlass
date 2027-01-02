import { translate, localizeMessages } from "./i18n.js";
function getCookie(name) {
  if (typeof document === "undefined" || !document.cookie) return "";
  const cookieName = `${name}=`;
  const entries = document.cookie.split(";");
  for (let entry of entries) {
    const trimmed = entry.trim();
    if (trimmed.startsWith(cookieName)) {
      return decodeURIComponent(trimmed.slice(cookieName.length));
    }
  }
  return "";
}

export function getCsrfToken() {
  return getCookie("csrf_token") || getCookie("csrftoken");
}

export async function request(path, options = {}) {
  const url = path.startsWith("http") || path.startsWith("/") ? path : `/${path}`;
  const headers = {
    ...(options.headers || {}),
  };

  const method = (options.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    const token = getCsrfToken();
    if (token) {
      headers["X-CSRF-TOKEN"] = token;
      headers["X-CSRFToken"] = token;
    }
  }

  if (options.body && typeof options.body === "object" && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers,
  });

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");

  let body = null;
  if (isJson) {
    body = localizeMessages(await response.json());
  } else {
    const text = await response.text();
    let errText = text;
    if (text && text.trim().startsWith("<")) {
      errText = `${translate("Request failed with status")} ${response.status}${response.statusText ? ` (${response.statusText})` : ""}`;
    }
    body = { text, error: !response.ok ? (errText || translate("Unexpected server error")) : undefined };
  }

  if (!response.ok) {
    const errorMsg = body?.error || body?.detail || body?.message || `${translate("Request failed with status")} ${response.status}`;
    const error = new Error(errorMsg);
    error.status = response.status;
    error.data = body;
    throw error;
  }

  return body;
}

async function createLedgerEntry(path, data) {
  try {
    return await request(path, { method: "POST", body: data });
  } catch (error) {
    if (error.status !== 409 || error.data?.code !== "duplicate_transaction") throw error;
    if (!window.confirm(translate("A matching transaction already exists. Add another one?"))) throw error;
    return request(path, { method: "POST", body: { ...data, allow_duplicate: true } });
  }
}

// ----------------- Auth API -----------------
export const api = {
  auth: {
    checkSetup: () => request("/api/auth/check-setup"),
    setupSuperuser: (username, password) =>
      request("/api/auth/setup-superuser", { method: "POST", body: { username, password } }),
    login: (username, password) =>
      request("/api/auth/login", { method: "POST", body: { username, password } }),
    register: (username, password) =>
      request("/api/auth/register", { method: "POST", body: { username, password } }),
    logout: () => request("/api/auth/logout", { method: "POST" }),
    me: () => request("/api/auth/me"),
    changePassword: (current_password, new_password) =>
      request("/api/auth/change-password", {
        method: "POST",
        body: { current_password, new_password },
      }),
  },

  admin: {
    getUsers: () => request("/api/auth/admin/users"),
    setUserPassword: (userId, password) =>
      request(`/api/auth/admin/users/${userId}/password`, {
        method: "POST",
        body: { new_password: password, password },
      }),
    setUserSuperuser: (userId, is_superuser) =>
      request(`/api/auth/admin/users/${userId}/superuser`, {
        method: "POST",
        body: { is_superuser },
      }),
    setUserActive: (userId, is_active) =>
      request(`/api/auth/admin/users/${userId}/active`, {
        method: "POST",
        body: { is_active },
      }),
    deleteUser: (userId, confirm_username) =>
      request(`/api/auth/admin/users/${userId}`, {
        method: "DELETE",
        body: { confirm_username },
      }),
    getAuditLogs: (limit = 100) => request(`/api/auth/admin/audit-logs?limit=${limit}`),
    exportDatabase: async () => {
      const response = await fetch("/api/auth/admin/database", {
        credentials: "same-origin",
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(translate(err.error) || `${translate("Export failed with status")} ${response.status}`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition");
      let filename = "finglass-backup.sqlite3";
      if (disposition && disposition.includes("filename=")) {
        const match = disposition.match(/filename=["']?([^"';]+)["']?/);
        if (match && match[1]) filename = match[1].trim();
      }
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    },
    importDatabase: (file) => {
      const formData = new FormData();
      formData.append("file", file);
      return request("/api/auth/admin/database", {
        method: "POST",
        body: formData,
      });
    },
  },

  settings: {
    getFeatures: () => request("/api/settings/features"),
    updateFeatures: (features, { completeOnboarding = false } = {}) =>
      request("/api/settings/features", {
        method: "PUT",
        body: { features, ...(completeOnboarding ? { complete_onboarding: true } : {}) },
      }),
    getTips: (signal) => request("/api/settings/tips", { signal, cache: "no-store" }),
    dismissTip: (tip, signal) => request("/api/settings/tips", { method: "PUT", body: { tip }, signal }),
    resetTips: (signal) => request("/api/settings/tips", { method: "DELETE", signal }),
  },

  holdings: {
    getDashboard: () => request("/api/accounts/dashboard"),
    list: (params = "") => request(`/api/holdings${params ? `?${params}` : ""}`),
    create: (data) => request("/api/holdings", { method: "POST", body: data }),
    update: (id, data) => request(`/api/holdings/${id}`, { method: "PUT", body: data }),
    delete: (id) => request(`/api/holdings/${id}`, { method: "DELETE" }),
    upsertCashAccount: (data) => request("/api/accounts/cash", { method: "PUT", body: data }),
    getQuote: (symbol) => request(`/api/market-data/quote?symbol=${encodeURIComponent(symbol)}`),
    refreshMarketValues: (as_of) =>
      request("/api/holdings/refresh-market-values", { method: "POST", body: { as_of } }),
    importHoldingsCsv: (formData) =>
      request("/api/import/holdings-csv", { method: "POST", body: formData }),
  },

  paychecks: {
    list: () => request("/api/paychecks"),
    remove: (id) => request(`/api/paychecks/${id}`, { method: "DELETE" }),
  },

  chequing: {
    getDashboard: (params = "", signal) => request(`/api/chequing/dashboard${params ? `?${params}` : ""}`, { signal, cache: "no-store" }),
    getAccounts: (signal) => request("/api/chequing/accounts", { signal, cache: "no-store" }),
    createAccount: (data) => request("/api/chequing/accounts/create", { method: "POST", body: data }),
    renameAccount: (label, new_label) =>
      request(`/api/chequing/accounts/${encodeURIComponent(label)}/rename`, { method: "POST", body: { label: new_label } }),
    deleteAccount: (label) => request(`/api/chequing/accounts/${encodeURIComponent(label)}`, { method: "DELETE" }),
    getCategories: (signal) => request("/api/chequing/categories", { signal, cache: "no-store" }),
    getTransactions: (params = "", signal) =>
      request(`/api/chequing/transactions${params ? `?${params}` : ""}`, { signal, cache: "no-store" }),
    deleteTransaction: (id) => request(`/api/chequing/transactions/${id}`, { method: "DELETE" }),
    setHidden: (id, is_hidden) =>
      request(`/api/chequing/transactions/${id}/hidden`, { method: "POST", body: { ids: [id], transaction_ids: [id], is_hidden, hidden: is_hidden } }),
    hideMany: (transaction_ids, is_hidden) =>
      request("/api/chequing/transactions/hide-many", {
        method: "POST",
        body: { ids: transaction_ids, transaction_ids, is_hidden, hidden: is_hidden },
      }),
    recategorize: (transaction_ids, category) =>
      request("/api/chequing/transactions/recategorize", {
        method: "POST",
        body: { ids: transaction_ids, transaction_ids, category },
      }),
    deleteMany: (transaction_ids) =>
      request("/api/chequing/transactions/delete-many", {
        method: "POST",
        body: { ids: transaction_ids, transaction_ids },
      }),
    importCsv: (formData) =>
      request("/api/import/chequing/courant-csv", { method: "POST", body: formData }),
  },

  creditCard: {
    getDashboard: (params = "", signal) => {
      const query = new URLSearchParams(params);
      query.set("include_recent", "false");
      return request(`/api/credit-card/dashboard?${query}`, { signal, cache: "no-store" });
    },
    getCards: () => request("/api/credit-card/cards"),
    getCardsManage: (signal) => request("/api/credit-card/cards/manage", { signal, cache: "no-store" }),
    createCard: (data) => request("/api/credit-card/cards/create", { method: "POST", body: data }),
    renameCard: (label, new_label) =>
      request(`/api/credit-card/cards/${encodeURIComponent(label)}/rename`, { method: "POST", body: { label: new_label, new_label } }),
    deleteCard: (label) => request(`/api/credit-card/cards/${encodeURIComponent(label)}`, { method: "DELETE" }),
    getCategories: (signal) => request("/api/credit-card/categories", { signal, cache: "no-store" }),
    getTransactions: (params = "", signal) =>
      request(`/api/credit-card/transactions${params ? `?${params}` : ""}`, { signal, cache: "no-store" }),
    updateTransaction: (id, data) =>
      request(`/api/credit-card/transactions/${id}`, { method: "PUT", body: data }),
    updateMany: (ids, data) =>
      request("/api/credit-card/transactions/update-many", {
        method: "POST",
        body: { ids, ...data },
      }),
    deleteTransaction: (id) =>
      request(`/api/credit-card/transactions/${id}`, { method: "DELETE" }),
    setHidden: (id, is_hidden) =>
      request(`/api/credit-card/transactions/${id}/hidden`, {
        method: "POST",
        body: { ids: [id], transaction_ids: [id], is_hidden, hidden: is_hidden },
      }),
    hideMany: (transaction_ids, is_hidden) =>
      request("/api/credit-card/transactions/hide-many", {
        method: "POST",
        body: { ids: transaction_ids, transaction_ids, is_hidden, hidden: is_hidden },
      }),
    recategorize: (transaction_ids, merchant_category) =>
      request("/api/credit-card/transactions/recategorize", {
        method: "POST",
        body: { ids: transaction_ids, transaction_ids, merchant_category },
      }),
    deleteMany: (transaction_ids) =>
      request("/api/credit-card/transactions/delete-many", {
        method: "POST",
        body: { ids: transaction_ids, transaction_ids },
      }),
    importRogersCsv: (formData) =>
      request("/api/import/credit-card/rogers-csv", { method: "POST", body: formData }),
    importWealthsimpleCsv: (formData) =>
      request("/api/import/credit-card/wealthsimple-csv", { method: "POST", body: formData }),
  },

  tfsa: {
    getSummary: () => request("/api/tfsa/summary"),
    getAccounts: () => request("/api/tfsa/accounts"),
    createAccount: (data) => request("/api/tfsa/accounts", { method: "POST", body: data }),
    deleteAccount: (id) => request(`/api/tfsa/accounts/${id}`, { method: "DELETE" }),
    getOpeningBalance: () => request("/api/tfsa/opening-balance"),
    setOpeningBalance: (amount, base_year) =>
      request("/api/tfsa/opening-balance", {
        method: "PUT",
        body: { opening_balance: amount, base_year },
      }),
    getAnnualLimits: () => request("/api/tfsa/annual-limits"),
    upsertAnnualLimit: (year, annual_limit) =>
      request(`/api/tfsa/annual-limits/${year}`, { method: "PUT", body: { annual_limit } }),
    deleteAnnualLimit: (year) =>
      request(`/api/tfsa/annual-limits/${year}`, { method: "DELETE" }),
    getTransactions: () => request("/api/tfsa/transactions"),
    updateTransaction: (id, data) => request(`/api/tfsa/transactions/${id}`, { method: "PUT", body: data }),
    createContribution: (data) =>
      createLedgerEntry("/api/tfsa/contributions", data),
    createTransfer: (data) => createLedgerEntry("/api/tfsa/transfers", data),
    deleteTransaction: (id) => request(`/api/tfsa/transactions/${id}`, { method: "DELETE" }),
    reset: () => request("/api/tfsa/reset", { method: "POST" }),
    importCsv: (formData) => request("/api/tfsa/import-csv", { method: "POST", body: formData }),
  },

  rrsp: {
    getSummary: () => request("/api/rrsp/summary"),
    getAccounts: () => request("/api/rrsp/accounts"),
    createAccount: (data) => request("/api/rrsp/accounts", { method: "POST", body: data }),
    deleteAccount: (id) => request(`/api/rrsp/accounts/${id}`, { method: "DELETE" }),
    getOpeningBalance: () => request("/api/rrsp/opening-balance"),
    setOpeningBalance: (amount, base_year) =>
      request("/api/rrsp/opening-balance", {
        method: "PUT",
        body: { opening_balance: amount, base_year },
      }),
    getAnnualLimits: () => request("/api/rrsp/annual-limits"),
    upsertAnnualLimit: (year, annual_limit) =>
      request(`/api/rrsp/annual-limits/${year}`, { method: "PUT", body: { annual_limit } }),
    deleteAnnualLimit: (year) =>
      request(`/api/rrsp/annual-limits/${year}`, { method: "DELETE" }),
    getTransactions: () => request("/api/rrsp/transactions"),
    updateTransaction: (id, data) => request(`/api/rrsp/transactions/${id}`, { method: "PUT", body: data }),
    createContribution: (data) =>
      createLedgerEntry("/api/rrsp/contributions", data),
    createTransfer: (data) => createLedgerEntry("/api/rrsp/transfers", data),
    deleteTransaction: (id) => request(`/api/rrsp/transactions/${id}`, { method: "DELETE" }),
    reset: () => request("/api/rrsp/reset", { method: "POST" }),
    importCsv: (formData) => request("/api/rrsp/import-csv", { method: "POST", body: formData }),
  },

  fhsa: {
    getSummary: () => request("/api/fhsa/summary"),
    getAccounts: () => request("/api/fhsa/accounts"),
    createAccount: (data) => request("/api/fhsa/accounts", { method: "POST", body: data }),
    deleteAccount: (id) => request(`/api/fhsa/accounts/${id}`, { method: "DELETE" }),
    getOpeningBalance: () => request("/api/fhsa/opening-balance"),
    setOpeningBalance: (amount, base_year, history_complete = false) =>
      request("/api/fhsa/opening-balance", {
        method: "PUT",
        body: { opening_balance: amount, base_year, history_complete: history_complete === true },
      }),
    getTransactions: () => request("/api/fhsa/transactions"),
    createContribution: (data) =>
      createLedgerEntry("/api/fhsa/contributions", data),
    createTransfer: (data) => createLedgerEntry("/api/fhsa/transfers", data),
    deleteTransaction: (id) => request(`/api/fhsa/transactions/${id}`, { method: "DELETE" }),
    reset: () => request("/api/fhsa/reset", { method: "POST" }),
    importCsv: (formData) => request("/api/fhsa/import-csv", { method: "POST", body: formData }),
  },

  acb: {
    getSecurities: () => request("/api/securities"),
    getLedger: (security) =>
      request(`/api/ledger?security=${encodeURIComponent(security)}&snapshot=1`),
    deleteLedger: (security, snapshot) =>
      request(`/api/ledger?security=${encodeURIComponent(security)}`, {
        method: "DELETE", headers: { "If-Match": `"${snapshot}"` },
      }),
    getTransactionTypes: () => request("/api/transaction-types"),
    getTransactions: (security) =>
      request(`/api/transactions${security ? `?security=${encodeURIComponent(security)}` : ""}`),
    createTransaction: (data) => createLedgerEntry("/api/transactions", data),
    updateTransaction: (id, data) =>
      request(`/api/transactions/${id}`, { method: "PUT", body: data }),
    deleteTransaction: (id) => request(`/api/transactions/${id}`, { method: "DELETE" }),
    deleteMany: (transaction_ids) =>
      request("/api/transactions/delete-many", { method: "POST", body: { ids: transaction_ids, transaction_ids } }),
    importCsv: (formData) =>
      request("/api/import/activities-csv", { method: "POST", body: formData }),
  },

  netWorth: {
    getHistory: (signal) => request("/api/net-worth", { signal, cache: "no-store" }),
    createEntry: (data) => request("/api/net-worth", { method: "POST", body: data }),
    updateBreakdown: (id, breakdown) => request(`/api/net-worth/${id}`, { method: "PATCH", body: { breakdown } }),
    deleteEntry: (id) => request(`/api/net-worth/${id}`, { method: "DELETE" }),
  },

  imports: {
    importPaychecks: (formData) => request("/api/import/paychecks", { method: "POST", body: formData }),
    importWealthsimpleRegistered: (formData) => request("/api/import/wealthsimple-registered", { method: "POST", body: formData }),
    createReview: (formData) => request("/api/import/review", { method: "POST", body: formData }),
    getReview: (batchId) => request(`/api/import/review/${batchId}`),
    updateReviewRow: (batchId, rowId, data) =>
      request(`/api/import/review/${batchId}/rows/${rowId}`, { method: "PUT", body: data }),
    deleteReviewRow: (batchId, rowId) =>
      request(`/api/import/review/${batchId}/rows/${rowId}`, { method: "DELETE" }),
    commitReview: (batchId) =>
      request("/api/import/review/commit", { method: "POST", body: { batch_id: batchId } }),
    importHoldingsCsv: (formData) =>
      request("/api/import/holdings-csv", { method: "POST", body: formData }),
    importBackup: (formData) =>
      request("/api/import/full-backup", { method: "POST", body: formData }),
  },

  retirement: {
    getLiveData: (signal) => request("/api/retirement/live-data", { signal, cache: "no-store" }),
    saveHousing: (body) => request("/api/retirement/housing", { method: "PUT", body }),
    getPlan: (signal) => request("/api/retirement/plan", { signal, cache: "no-store" }),
    savePlan: (data) => request("/api/retirement/plan", { method: "PUT", body: data }),
    simulate: (data, signal) => request("/api/retirement/simulate", { method: "POST", body: data, signal }),
    optimize: (data, signal) => request("/api/retirement/optimize", { method: "POST", body: data, signal }),
    getConfig: () => request("/api/retirement/config"),
    exportCsv: async (planData) => {
      const response = await fetch("/api/retirement/export-csv", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCsrfToken(),
        },
        credentials: "same-origin",
        body: JSON.stringify(planData),
      });
      if (!response.ok) {
        throw new Error(translate("Failed to export retirement audit CSV"));
      }
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = "quebec_retirement_audit_2026.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    },
  },
};
