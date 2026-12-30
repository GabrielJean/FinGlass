import french from "./fr-CA.json" with { type: "json" };

// Use one locale throughout the document, including module-level chart and
// date formatters. Django also understands this preference cookie.
const preference = typeof document === "undefined" ? null
  : document.cookie.match(/(?:^|;\s*)django_language=(fr|en-ca)(?:;|$)/)?.[1];
const initialLanguage = preference ?? (typeof document === "undefined" ? "en" : document.documentElement.lang);
export const language = initialLanguage.startsWith("fr") ? "fr" : "en";
export const locale = language === "fr" ? "fr-CA" : "en-CA";
if (typeof document !== "undefined") document.documentElement.lang = locale;

export function setLanguage(value) {
  if (!["en", "fr"].includes(value) || value === language) return;
  document.cookie = `django_language=${value === "en" ? "en-ca" : "fr"}; Path=/; Max-Age=31536000; SameSite=Lax`;
  window.location.reload();
}

export function translate(text, params) {
  const message = language === "fr" && Object.hasOwn(french, text) ? french[text] : text;
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (token, key) => Object.hasOwn(params, key) ? params[key] : token);
}

// Localize only server-authored feedback. Account names, transaction
// descriptions, serialized plans and enum values must remain untouched.
const feedback = new Set(["error", "detail", "message", "warning", "warnings",
  "validation_error", "conflict_reason", "room_calculation_warning"]);

// Import errors can include a file, a row, then a field error. Only parse
// those known wrappers. Keep filenames and supplied field values verbatim.
function translateFeedback(text, depth = 0) {
  if (depth > 3) return text;
  if (Object.hasOwn(french, text)) return translate(text);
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
  const separator = text.indexOf(": ");
  if (separator > 0 && Object.hasOwn(french, text.slice(0, separator))) {
    return `${translate(text.slice(0, separator))} : ${translateFeedback(text.slice(separator + 2), depth + 1)}`;
  }
  return text;
}

export function localizeMessages(data) {
  if (language !== "fr" || !data || typeof data !== "object") return data;
  for (const [key, value] of Object.entries(data)) {
    if (feedback.has(key) && typeof value === "string") data[key] = translateFeedback(value);
    else if (key === "warnings" && Array.isArray(value)) data[key] = value.map(item => typeof item === "string" ? translateFeedback(item) : localizeMessages(item));
    else if (value && typeof value === "object") localizeMessages(value);
  }
  return data;
}

// Fixed precision for display only. Keep form inputs and API values decimal.
export function formatFixed(value, digits, currency = false) {
  return Number(value).toLocaleString(locale, {
    useGrouping: false,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...(currency ? { style: "currency", currency: "CAD" } : {}),
  });
}
