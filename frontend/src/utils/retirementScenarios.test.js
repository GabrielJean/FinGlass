import assert from "node:assert/strict";
import test from "node:test";
import { appendScenario, normalizeScenarios, scenarioDifferences, scenarioMetrics, scenarioPlan } from "./retirementScenarios.js";

const base = {
  household: { marital_status: "SINGLE", primary: { current_age: 50, retirement_age: 65, life_expectancy_age: 90 } },
  spending: { go_go_spending: 48000, slow_go_spending: 36000, no_go_spending: 30000 },
  allocation: { canadian_equities: 0.1, us_equities: 0.2, intl_equities: 0.2, mer: 0.002 },
  accounts: { non_reg_market_value: 50000, non_reg_acb: 30000 },
  macro: { general_inflation: 0.1 },
  strategy: { mode: "STANDARD" },
};

test("scenario changes keep the base intact and inherit subsequent base edits", () => {
  const changes = { "primary.retirement_age": 62, "spending.go_go_spending": 60000, mode: "RRSP_MELTDOWN", equities: 0.8 };
  const scenario = scenarioPlan(base, changes);
  assert.equal(base.household.primary.retirement_age, 65);
  assert.equal(scenario.household.primary.retirement_age, 62);
  assert.equal(base.spending.go_go_spending, 48000);
  assert.equal(scenario.spending.go_go_spending, 60000);
  assert.equal(scenario.strategy.withdrawal_priority, "CLAWBACK_SHIELD");
  const { mer, ...mix } = scenario.allocation;
  assert.equal(mer, base.allocation.mer);
  assert.ok(Math.abs(Object.values(mix).reduce((a, b) => a + b) - 1) < 1e-9);
  assert.equal(mix.us_equities, 2 * mix.canadian_equities);
  assert.equal(scenarioPlan({ ...base, macro: { general_inflation: 0.02 } }, changes).macro.general_inflation, 0.02);
  assert.deepEqual(scenarioPlan(base, { "primary.retirement_age": 200, "macro.general_inflation": null }), base);
});

test("scenario totals discount annual amounts separately and the estate at the horizon", () => {
  const simulation = { plan: base, result: {
    audit_table: [{ target_spending: 100, total_tax_and_clawback: 20 }, { target_spending: 110, total_tax_and_clawback: 22 }],
    scorecard: { net_after_tax_estate: 220, first_depletion_age: 70, first_depletion_year: 2046 }, monte_carlo: { probability_of_success: 80 },
  } };
  const today = scenarioMetrics(simulation, true);
  const future = scenarioMetrics(simulation, false);
  assert.equal(today.taxes, 40);
  assert.equal(Math.round(today.estate), 200);
  assert.deepEqual(future, { taxes: 42, estate: 220, depletionAge: 70, depletionYear: 2046, success: 80 });
});


test("old scenario libraries receive distinct IDs without changing valid saved IDs", () => {
  const items = normalizeScenarios([
    { name: "Early", changes: { "primary.retirement_age": 55 } },
    { id: 1, name: "Later", changes: {} },
    { id: 1, name: "Copy", changes: {} },
  ]);
  assert.deepEqual(items.map(({ id }) => id), [2, 1, 3]);
  assert.deepEqual(normalizeScenarios(items), items);
});

test("comparison shows changes relative to the current base and ignores unavailable overrides", () => {
  const changed = scenarioPlan(base, { "spouse.retirement_age": 60, "macro.general_inflation": 0.05, "spending.go_go_spending": 48000 });
  const differences = scenarioDifferences(base, changed);
  assert.deepEqual(differences.map(({ id }) => id), ["macro.general_inflation"]);
  assert.equal(differences[0].original, 0.1);
  assert.equal(differences[0].value, 0.05);
});

test("optimizer results become editable alternatives with their exact strategy and a relative savings top-up", () => {
  const changes = {
    mode: "RRSP_MELTDOWN", withdrawal_priority: "STANDARD", target_taxable_ceiling_type: "OAS_CLAWBACK",
    additional_savings: 10000, "spending.go_go_spending": 180000,
  };
  const original = { items: [{ id: 1, name: "Saved", changes: {} }], activeId: 1, selectedIds: [1] };
  const library = appendScenario(original, changes, "Optimizer alternative");
  assert.equal(original.items.length, 1);
  assert.deepEqual(library.selectedIds, [1, library.activeId]);
  const alternative = scenarioPlan(base, library.items.at(-1).changes);
  assert.deepEqual(alternative.strategy, {
    mode: "RRSP_MELTDOWN", withdrawal_priority: "STANDARD", target_taxable_ceiling_type: "OAS_CLAWBACK",
  });
  assert.equal(alternative.spending.go_go_spending, 180000);
  assert.deepEqual(alternative.accounts, { non_reg_market_value: 60000, non_reg_acb: 40000 });
  assert.deepEqual(base.accounts, { non_reg_market_value: 50000, non_reg_acb: 30000 });
  assert.equal(scenarioDifferences(base, alternative).find(({ id }) => id === "additional_savings").value, 10000);
  const updatedBase = { ...base, accounts: { non_reg_market_value: 75000, non_reg_acb: 31000 } };
  assert.deepEqual(scenarioPlan(updatedBase, changes).accounts, { non_reg_market_value: 85000, non_reg_acb: 41000 });
});

test("incomplete projections never imply a zero tax bill or estate", () => {
  for (const rows of [[], [{ total_tax_and_clawback: 25 }, { total_tax_and_clawback: null }]]) {
    const metrics = scenarioMetrics({ plan: base, result: { audit_table: rows, scorecard: { net_after_tax_estate: null } } }, true);
    assert.equal(metrics.taxes, null);
    assert.equal(metrics.estate, null);
  }
});
