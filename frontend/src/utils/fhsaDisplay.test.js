import test from "node:test";
import assert from "node:assert/strict";
import { getFhsaSummaryDisplay, getFhsaTransactionDisplay, buildFhsaContributionPayload } from "./fhsaDisplay.js";
import * as fhsaDisplay from "./fhsaDisplay.js";

test("historical recording is opt-in and only explicitly true is sent", () => {
  const base = {account_id: 1, contribution_date: "2024-01-01", amount: 100, contribution_type: "Deposit", contribution_source: "contribution", memo: ""};
  assert.equal(buildFhsaContributionPayload(base).record_historical, undefined);
  assert.equal(buildFhsaContributionPayload({...base, record_historical: false}).record_historical, undefined);
  assert.equal(buildFhsaContributionPayload({...base, record_historical: true}).record_historical, true);
});

test("opening balance API sends the explicit voluntary history acknowledgement", async () => {
  const { api } = await import("../api.js");
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({url, method: options.method, body: JSON.parse(options.body)});
    return {ok: true, headers: {get: () => "application/json"}, json: async () => ({success: true})};
  };
  try {
    await api.fhsa.setOpeningBalance(0, 2023, true);
    await api.fhsa.setOpeningBalance(100, 2023, false);
    assert.deepEqual(calls, [
      {url: "/api/fhsa/opening-balance", method: "PUT", body: {opening_balance: 0, base_year: 2023, history_complete: true}},
      {url: "/api/fhsa/opening-balance", method: "PUT", body: {opening_balance: 100, base_year: 2023, history_complete: false}},
    ]);
  } finally { globalThis.fetch = originalFetch; }
});

test("legacy summaries without an uncertainty flag do not display unverified figures", () => {
  assert.equal(getFhsaSummaryDisplay({regular_room_remaining: 8000}).regularRoomRemaining, null);
});

test("summary keeps zero and separates regular, re-participation and excess amounts", () => {
  const display = getFhsaSummaryDisplay({
    room_calculation_uncertain: false,
    regular_room_remaining: 0,
    re_participation_room_remaining: "1200.50",
    lifetime_contribution_remaining: 5000,
    regular_contributions: 7000,
    re_participation_contributions: 1000,
    excess_contributions: 250,
  });
  assert.deepEqual(display, {
    regularRoomRemaining: 0,
    reParticipationRoomRemaining: 1200.5,
    lifetimeRemaining: 5000,
    regularContributions: 7000,
    reParticipationContributions: 1000,
    excess: 250,
  });
});

test("uncertain room calculations hide numeric estimates even when the server supplies them", () => {
  const display = getFhsaSummaryDisplay({room_calculation_uncertain: true, regular_room_remaining: 8000, re_participation_room_remaining: 0, lifetime_contribution_remaining: 40000, regular_contributions: 0, re_participation_contributions: 0, excess_contributions: 0});
  assert.deepEqual(display, {regularRoomRemaining: null, reParticipationRoomRemaining: null, lifetimeRemaining: null, regularContributions: null, reParticipationContributions: null, excess: null});
});

test("uncertain ledger allocations do not appear as known values", () => {
  const row = getFhsaTransactionDisplay({allocation_uncertain: true, regular_amount: 500, re_participation_amount: 100, excess_amount: 0, excess_correction_amount: 0, re_participation_room_generated: 100, contribution_classification: "mixed"});
  assert.equal(row.regularAmount, null);
  assert.equal(row.reParticipationAmount, null);
  assert.equal(row.excessAmount, null);
  assert.equal(row.excessCorrectionAmount, null);
  assert.equal(row.reParticipationRoomGenerated, null);
  assert.equal(row.contributionClassification, null);
});

test("overview FHSA card renders unknown and uncertain data without fabricated amounts", async () => {
  const { createServer } = await import("vite");
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({configFile: false, server: {middlewareMode: true}, appType: "custom", logLevel: "silent"});
  try {
    const { FhsaOverviewCard } = await server.ssrLoadModule("/src/views/OverviewView.jsx");
    const html = renderToStaticMarkup(React.createElement(FhsaOverviewCard, {summary: {room_calculation_uncertain: true, regular_room_remaining: 8000, re_participation_room_remaining: 0, lifetime_contribution_remaining: 40000}, onNavigate: () => {}}));
    assert.match(html, /Reconciliation needed/);
    assert.doesNotMatch(html, /Do not rely on estimates/);
    assert.match(html, /Re-participation room: Not available/);
    assert.doesNotMatch(html, /\$8,000|\$40,000|\$0\.00/);
    const missing = renderToStaticMarkup(React.createElement(FhsaOverviewCard, {summary: null, onNavigate: () => {}}));
    assert.match(missing, /Not available/);
    assert.doesNotMatch(missing, /\$0\.00|\$40,000/);
    const known = renderToStaticMarkup(React.createElement(FhsaOverviewCard, {summary: {room_calculation_uncertain: false, regular_room_remaining: 0, re_participation_room_remaining: 1200, lifetime_contribution_remaining: 5000}, onNavigate: () => {}}));
    assert.match(known, /\$0\.00/);
    assert.match(known, /Re-participation room: \$1,200\.00/);
    assert.match(known, /\$5,000\.00/);
    assert.doesNotMatch(known, /Estimate only|check with CRA/i);
  } finally {
    await server.close();
  }
});

test("missing summary values are unknown, not fabricated room", () => {
  const display = getFhsaSummaryDisplay(null);
  assert.equal(display.regularRoomRemaining, null);
  assert.equal(display.reParticipationRoomRemaining, null);
  assert.equal(display.excess, null);
  assert.equal(getFhsaSummaryDisplay({regular_room_remaining: "not a number"}).regularRoomRemaining, null);
});

test("ledger distinguishes classified withdrawals and unknown legacy withdrawals", () => {
  assert.equal(getFhsaTransactionDisplay({contribution_type: "Withdrawal", withdrawal_classification: "taxable"}).classification, "Taxable withdrawal");
  assert.equal(getFhsaTransactionDisplay({contribution_type: "Withdrawal", withdrawal_classification: "designated", designated_type: "withdrawal"}).classification, "Designated withdrawal (RC727)");
  assert.equal(getFhsaTransactionDisplay({contribution_type: "Withdrawal", is_qualifying_withdrawal: true}).classification, "Qualifying withdrawal");
  assert.equal(getFhsaTransactionDisplay({contribution_type: "Withdrawal", is_qualifying_withdrawal: false}).classification, "Unclassified withdrawal");
});

test("unknown designated subtype is not presented as a withdrawal", () => {
  assert.equal(getFhsaTransactionDisplay({contribution_type: "Withdrawal", withdrawal_classification: "designated"}).classification, "Designated withdrawal or transfer (RC727; subtype unknown)");
});

test("withdrawal ledger does not label its classification as a contribution", () => {
  const row = getFhsaTransactionDisplay({contribution_type: "Withdrawal", withdrawal_classification: "taxable", contribution_classification: "taxable"});
  assert.equal(row.contributionClassification, null);
});

test("ledger exposes the reported allocation and available year without inventing values", () => {
  const row = getFhsaTransactionDisplay({ contribution_year: 2025, contribution_classification: "mixed", regular_amount: "200", re_participation_amount: 100, taxable_amount: 0, re_participation_room_generated: 75, re_participation_available_year: 2026 });
  assert.equal(row.contributionYear, 2025);
  assert.equal(row.contributionClassification, "mixed");
  assert.equal(row.regularAmount, 200);
  assert.equal(row.reParticipationAmount, 100);
  assert.equal(row.taxableAmount, 0);
  assert.equal(row.reParticipationRoomGenerated, 75);
  assert.equal(row.reParticipationAvailableYear, 2026);
  assert.equal(getFhsaTransactionDisplay({}).regularAmount, null);
});

test("deposit payload preserves the chosen source without sending derived allocations", () => {
  const payload = buildFhsaContributionPayload({account_id: "1", contribution_date: "2025-06-01", amount: "100", contribution_type: "Deposit", contribution_source: "rrsp", memo: ""});
  assert.equal(payload.contribution_source, "rrsp");
  assert.equal("regular_amount" in payload, false);
});

test("editing historical transactions retains original values without guessing unknown source", () => {
  assert.equal(typeof fhsaDisplay.getFhsaEditForm, "function");
  const form = fhsaDisplay.getFhsaEditForm({id: 7, fhsa_account_id: 1, contribution_date: "2025-06-01", amount: "100.00", contribution_type: "Deposit", contribution_source: "", memo: "test"});
  assert.equal(form.account_id, 1);
  assert.equal(form.contribution_source, "");
  assert.equal(form.amount, "100.00");
  const withdrawal = fhsaDisplay.getFhsaEditForm({contribution_type: "Withdrawal", is_qualifying_withdrawal: true});
  assert.equal(withdrawal.withdrawal_classification, "qualifying");
});

test("designated withdrawals send the required RC727 subtype", () => {
  const payload = buildFhsaContributionPayload({account_id: "1", contribution_date: "2025-06-01", amount: "100", contribution_type: "Withdrawal", withdrawal_classification: "designated", designated_type: "withdrawal", memo: ""});
  assert.equal(payload.designated_type, "withdrawal");
});

test("ledger distinguishes designated transfer and exposes uncertainty and validation errors", () => {
  const row = getFhsaTransactionDisplay({contribution_type: "Withdrawal", withdrawal_classification: "designated", designated_type: "transfer", allocation_uncertain: true, validation_error: "Check designation"});
  assert.equal(row.classification, "Designated transfer (RC727)");
  assert.equal(row.allocationUncertain, true);
  assert.equal(row.validationError, "Check designation");
});

test("ledger exposes excess and correction allocations", () => {
  const row = getFhsaTransactionDisplay({excess_amount: 40, excess_correction_amount: 25});
  assert.equal(row.excessAmount, 40);
  assert.equal(row.excessCorrectionAmount, 25);
});

test("withdrawal payload retains legacy boolean while sending explicit classification only for withdrawals", () => {
  const form = {account_id: "1", contribution_date: "2025-06-01", amount: "100", contribution_type: "Withdrawal", withdrawal_classification: "designated", memo: ""};
  assert.deepEqual(buildFhsaContributionPayload(form), {fhsa_account_id: 1, contribution_date: "2025-06-01", amount: 100, contribution_type: "Withdrawal", withdrawal_classification: "designated", is_qualifying_withdrawal: false, memo: ""});
  const qualifying = buildFhsaContributionPayload({...form, withdrawal_classification: "qualifying"});
  assert.equal(qualifying.is_qualifying_withdrawal, true);
  const deposit = buildFhsaContributionPayload({...form, contribution_type: "Deposit"});
  assert.equal(deposit.is_qualifying_withdrawal, false);
  assert.equal("withdrawal_classification" in deposit, false);
});
