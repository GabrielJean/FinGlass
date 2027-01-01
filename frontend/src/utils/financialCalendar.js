// ISO date for API fields and date inputs, independent of browser locale.
const quebecDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function financialToday(instant = new Date()) {
  return quebecDate.format(instant);
}
