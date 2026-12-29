import test from "node:test";
import assert from "node:assert/strict";
import { applyLiveValues, restoreManualValues } from "./retirementLiveData.js";

const manual = { accounts: { rrsp: 100, tfsa: 50 }, household: { primary: { earned_income_current: 1000 } } };
const suggestion = (path, value) => ({ path, value, source: "Sample record", as_of: "2026-01-01" });

test("reviewed values retain original manual assumptions through refresh and save", () => {
  const first = applyLiveValues(manual, [suggestion("accounts.rrsp", 120), suggestion("accounts.tfsa", 0)]);
  const refreshed = applyLiveValues(first, [
    suggestion("accounts.rrsp", 130), suggestion("household.primary.earned_income_current", 1100),
  ]);
  const saved = JSON.parse(JSON.stringify(refreshed));
  assert.deepEqual(saved.accounts, { rrsp: 130, tfsa: 0 });
  assert.equal(saved.live_data["accounts.rrsp"].source, "Sample record");
  assert.deepEqual(restoreManualValues(saved), manual);
  assert.deepEqual(manual.accounts, { rrsp: 100, tfsa: 50 });
});

test("return to manual keeps newer edits and a refresh captures them", () => {
  const first = applyLiveValues(manual, [suggestion("accounts.rrsp", 120)]);
  const edited = { ...first, accounts: { ...first.accounts, rrsp: 200 } };
  assert.equal(restoreManualValues(edited).accounts.rrsp, 200);
  const refreshed = applyLiveValues(edited, [suggestion("accounts.rrsp", 125)]);
  assert.equal(restoreManualValues(refreshed).accounts.rrsp, 200);
});
