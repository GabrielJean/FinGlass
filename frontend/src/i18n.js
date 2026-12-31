import { feedbackTemplates } from "./feedbackTemplates.js";
import english from "./en-CA.json" with { type: "json" };
import french from "./fr-CA.json" with { type: "json" };

// Use one locale throughout the document, including module-level chart and
// date formatters. Django also understands this preference cookie.
const preference = typeof document === "undefined" ? null
  : document.cookie.match(/(?:^|;\s*)django_language=(fr|en-ca)(?:;|$)/)?.[1];
const initialLanguage = preference ?? (typeof document === "undefined" ? "en" : document.documentElement.lang);
export const language = initialLanguage.startsWith("fr") ? "fr" : "en";
export const locale = language === "fr" ? "fr-CA" : "en-CA";
const catalog = language === "fr" ? french : english;
if (typeof document !== "undefined") document.documentElement.lang = locale;

export function setLanguage(value) {
  if (!["en", "fr"].includes(value) || value === language) return;
  document.cookie = `django_language=${value === "en" ? "en-ca" : "fr"}; Path=/; Max-Age=31536000; SameSite=Lax`;
  window.location.reload();
}

export function translate(text, params) {
  const message = Object.hasOwn(catalog, text) ? catalog[text] : text;
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (token, key) => Object.hasOwn(params, key) ? params[key] : token);
}

// Localize only server-authored feedback. Account names, transaction
// descriptions, serialized plans and enum values must remain untouched.
const feedback = new Set(["error", "detail", "message", "warning", "warnings",
  "validation_error", "conflict_reason", "room_calculation_warning"]);

// Match complete API messages, keeping user-supplied values separate from the
// translatable sentence. Only known numeric and date parameters are formatted.
const fieldPatterns = {
  money: "[0-9,]+[.][0-9]{2}", count: "[0-9,]+", row: "[0-9]+", sheet: "[0-9]+",
  year: "[0-9]{4}", last: "[0-9]{4}", other: "[0-9]{4}",
  date: "[0-9]{4}-[0-9]{2}-[0-9]{2}", end: "[0-9]{4}-[0-9]{2}-[0-9]{2}",
  bank: "chequing|credit card", account: "TFSA|RRSP|FHSA|TFSA, RRSP or FHSA", section: "[A-Za-z_]+",
  field: "[A-Za-z0-9_ .()/-]+", type: "[A-Za-z_]+",
};
const patterns = feedbackTemplates.map(template => {
  const parts = template.split(/\{(\w+)\}/);
  const source = parts.map((part, i) => i % 2
    ? `(?<${part}>${fieldPatterns[part] ?? ".+"})`
    : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return { template, pattern: new RegExp(`^${source}$`) };
});

function matchFeedback(text, depth) {
  for (const { template, pattern } of patterns) {
    const params = pattern.exec(text)?.groups;
    if (!params) continue;
    if (language === "fr" && params.bank) params.bank = params.bank === "chequing" ? translate("Chequing accounts") : translate("Credit cards");
    if (params.account) params.account = translate(params.account);
    if (params.detail) params.detail = translateFeedback(params.detail, depth + 1);
    if (params.count) params.count = Number(params.count.replaceAll(",", "")).toLocaleString(locale);
    if (params.money) params.money = Number(params.money.replaceAll(",", "")).toLocaleString(locale, {
      style: "currency", currency: "CAD",
    });
    for (const key of ["date", "end"]) {
      if (params[key]) params[key] = new Date(params[key]).toLocaleDateString(locale, {
        timeZone: "UTC", day: "numeric", month: "long", year: "numeric",
      }).replace(/^1 /, "1er ");
    }
    return translate(template, params);
  }
  return null;
}

// Import errors can include a file, a row, then a field error. Only parse
// those known wrappers. Keep filenames and supplied field values verbatim.
export function translateFeedback(text, depth = 0) {
  if (typeof text !== "string" || depth > 5) return text;
  if (Object.hasOwn(catalog, text)) return translate(text);
  const file = text.match(/^File (\d+): malformed CSV$/);
  if (file) return translate("File {number}: malformed CSV", { number: file[1] });
  const failed = text.match(/^Failed to parse import file '(.+)': (.+)$/);
  if (failed) return translate("Failed to parse import file '{file}': {detail}", {
    file: failed[1], detail: translateFeedback(failed[2], depth + 1),
  });
  const row = text.match(/^(File|Row) (\d+)[:,] (.+)$/);
  if (row) {
    const params = { number: row[2], detail: translateFeedback(row[3], depth + 1) };
    return row[1] === "File" ? translate("File {number}: {detail}", params)
      : translate("Row {number}: {detail}", params);
  }
  const badDate = text.match(/^invalid date '(.*)'\. Use YYYY-MM-DD or M\/D\/YYYY$/);
  if (badDate) return translate("invalid date '{value}'. Use YYYY-MM-DD or M/D/YYYY", { value: badDate[1] });
  const badField = text.match(/^invalid (date|amount|deducted_tax_year) '(.*)'$/);
  if (badField) return translate("invalid {field} '{value}'", { field: badField[1], value: badField[2] });
  const opening = text.match(/^opening balance must be <= (\d+)$/);
  if (opening) return translate("opening balance must be <= {limit}", { limit: Number(opening[1]).toLocaleString(locale) });
  const range = text.match(/^base_year must be between (\d+) and (\d+)$/);
  if (range) return translate("base_year must be between {min} and {max}", { min: range[1], max: range[2] });
  const limit = text.match(/^opening_balance must be <= (\d+)$/);
  if (limit) return translate("opening_balance must be <= {limit}", { limit: Number(limit[1]).toLocaleString(locale) });
  const year = text.match(/^year must be greater than opening balance base year \((\d+)\)$/);
  if (year) return translate("year must be greater than opening balance base year ({year})", { year: year[1] });
  const matched = matchFeedback(text, depth);
  if (matched) return matched;
  const symbol = /^([A-Z0-9._-]+): (.+)$/.exec(text);
  const colon = language === "fr" ? " : " : ": ";
  if (symbol) return `${symbol[1]}${colon}${translateFeedback(symbol[2], depth + 1)}`;
  const separator = text.indexOf(": ");
  if (separator > 0 && Object.hasOwn(catalog, text.slice(0, separator))) {
    return `${translate(text.slice(0, separator))}${colon}${translateFeedback(text.slice(separator + 2), depth + 1)}`;
  }
  return text;
}

export function localizeMessages(data) {
  if (!data || typeof data !== "object") return data;
  for (const [key, value] of Object.entries(data)) {
    if (feedback.has(key) && typeof value === "string") data[key] = translateFeedback(value);
    else if (["warnings", "errors"].includes(key) && Array.isArray(value)) data[key] = value.map(item => typeof item === "string" ? translateFeedback(item) : localizeMessages(item));
    else if (value && typeof value === "object") localizeMessages(value);
  }
  return data;
}

// Fixed precision for display only. Keep form inputs and API values decimal.
export function formatFixed(value, digits, currency = false) {
  return new Intl.NumberFormat(locale, {
    signDisplay: "negative",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...(currency ? { style: "currency", currency: "CAD" } : {}),
  }).format(value);
}
