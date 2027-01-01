import assert from "node:assert/strict";
import test from "node:test";
import { financialToday } from "./financialCalendar.js";

for (const locale of ["en-CA", "fr-CA"]) {
  test(`Quebec financial dates in ${locale}`, async () => {
    globalThis.document = { cookie: "", documentElement: { lang: locale } };
    const i18n = await import(`../i18n.js?${locale}`);
    delete globalThis.document;
    assert.equal(i18n.locale, locale);
    assert.equal(financialToday(new Date("2027-01-01T04:59:59Z")), "2026-12-31");
    assert.equal(financialToday(new Date("2027-01-01T05:00:00Z")), "2027-01-01");
    assert.equal(financialToday(new Date("2027-07-01T03:59:59Z")), "2027-06-30");
    assert.equal(financialToday(new Date("2027-07-01T04:00:00Z")), "2027-07-01");
  });
}
