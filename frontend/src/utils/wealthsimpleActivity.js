const registeredAccountTypes = new Set(["tfsa", "rrsp", "fhsa"]);

function* csvRows(text) {
  const fieldPattern = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n|[\r\n]|$)/gy;
  let row = [];
  while (fieldPattern.lastIndex <= text.length) {
    const field = fieldPattern.exec(text);
    if (!field) return;
    const [, value, separator] = field;
    row.push(value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value);
    if (separator !== ",") {
      yield row;
      row = [];
    }
    if (!separator) return;
  }
}

function normalizeHeader(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isWealthsimpleActivity(header) {
  const columns = csvRows(header.replace(/^\uFEFF/, "")).next().value?.map(normalizeHeader) ?? [];
  return ["accounttype", "effectivedate", "activitytype", "netcashamount"].every(column => columns.includes(column));
}

export function detectWealthsimpleActivityCategory(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  const header = rows.next().value;
  const accountTypeColumn = header.findIndex(column => normalizeHeader(column) === "accounttype");
  const accountTypes = new Set();
  for (const row of rows) {
    if (row.some(value => value.trim())) {
      accountTypes.add(row[accountTypeColumn]?.trim().toLowerCase() ?? "");
    }
  }
  const registered = [...accountTypes].find(type => registeredAccountTypes.has(type));
  if (!registered) return "acb";
  return accountTypes.size > 1 ? "registered-wealthsimple" : registered;
}
