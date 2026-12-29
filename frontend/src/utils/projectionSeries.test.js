import assert from "node:assert/strict";
import test from "node:test";
import { getProjectionSeries, projectionModes } from "./projectionSeries.js";

const scenario = {
  plan: { macro: { general_inflation: 0.1 } },
  result: {
    audit_table: [
      { year: 2031, age_primary: 64, employment_income: 250, actual_after_tax_cash: 200,
        total_tax_and_clawback: 50, target_spending: 300, total_net_worth: 1000, real_estate_net: 800 },
      { year: 2032, age_primary: 65, qpp: 88, tfsa_withdrawals: 99, actual_after_tax_cash: 220,
        total_tax_and_clawback: 55, target_spending: 200, total_net_worth: 1100, real_estate_net: 880 },
    ],
    cash_flow_series: { investment_income: [0, 55], other_inflows: [0, 33] },
    monte_carlo: { years: [2032], percentiles: { "10th": [110], "50th": [220], "90th": [330] } },
  },
};
const base = {
  plan: { macro: { general_inflation: 0.25 } },
  result: {
    audit_table: [
      { year: 2030, age_primary: 63, employment_income: 125, actual_after_tax_cash: 100, total_tax_and_clawback: 25 },
      { year: 2031, age_primary: 64, employment_income: 150, actual_after_tax_cash: 125, total_tax_and_clawback: 25 },
    ],
    monte_carlo: { years: [2031], percentiles: { "10th": [100], "50th": [200], "90th": [300] } },
  },
};

const detailedScenario = {
  ...scenario,
  result: {
    ...scenario.result,
    audit_table: [
      { ...scenario.result.audit_table[0], federal_tax: 20, quebec_tax: 30, oas_clawback: 0 },
      { ...scenario.result.audit_table[1], federal_tax: 22, quebec_tax: 22, oas_clawback: 11 },
    ],
    projection_details: [
      {
        year: 2032, assets: 1320, liabilities: 220, liquid_portfolio: 330,
        rrsp_balance: 55, rrif_balance: 55, lif_balance: 55, tfsa_balance: 55, non_reg_balance: 110,
        rrsp_withdrawals: 11, rrif_withdrawals: 22, lif_withdrawals: 33, tfsa_withdrawals: 99, non_reg_withdrawals: 55,
        effective_tax_rate: 0.25, gross_estate: 1100, terminal_taxes: 110, after_tax_estate: 990,
      },
      {
        year: 2031, assets: 1100, liabilities: 100, liquid_portfolio: 300,
        rrsp_balance: 100, rrif_balance: 0, lif_balance: 0, tfsa_balance: 100, non_reg_balance: 100,
        rrsp_withdrawals: 0, rrif_withdrawals: 0, lif_withdrawals: 0, tfsa_withdrawals: 0, non_reg_withdrawals: 0,
        effective_tax_rate: null, gross_estate: 1000, terminal_taxes: 50, after_tax_estate: 950,
      },
    ],
  },
};

function amounts(series, id) {
  return series.entries.find((entry) => entry.id === id)?.values.map((value) => value == null ? null : Math.round(value));
}

test("income components and comparison align by calendar year and use the plan-specific inflation rate", () => {
  const real = getProjectionSeries(scenario, base, true, "income");
  assert.deepEqual(real.years.map(({ age, year }) => [age, year]), [[63, 2030], [64, 2031], [65, 2032]]);
  assert.deepEqual(amounts(real, "gross"), [null, 250, 250]);
  assert.deepEqual(amounts(real, "tax"), [null, 50, 50]);
  assert.deepEqual(amounts(real, "base"), [125, 120, null]);
  assert.deepEqual(amounts(real, "employment"), [null, 250, 0]);
  assert.deepEqual(amounts(real, "investment"), [null, 0, 50]);
  assert.deepEqual(amounts(real, "other"), [null, 0, 30]);
  assert.equal(amounts(real, "pension"), undefined);

  const nominal = getProjectionSeries(scenario, base, false, "income");
  assert.deepEqual(amounts(nominal, "gross"), [null, 250, 275]);
  assert.deepEqual(amounts(nominal, "base"), [125, 150, null]);
});

test("spending and net worth use after-tax cash and property equity in their corresponding measures", () => {
  const spending = getProjectionSeries(scenario, null, true, "spending");
  assert.deepEqual(amounts(spending, "cash"), [200, 200]);
  assert.deepEqual(amounts(spending, "shortfall"), [100, 0]);

  const wealth = getProjectionSeries(scenario, null, true, "netWorth");
  assert.deepEqual(amounts(wealth, "netWorth"), [1000, 1000]);
  assert.deepEqual(amounts(wealth, "portfolio"), [200, 200]);
});

test("net worth and account balances use the corresponding detail row by calendar year", () => {
  const wealth = getProjectionSeries(detailedScenario, null, true, "netWorth");
  assert.deepEqual(amounts(wealth, "assets"), [1100, 1200]);
  assert.deepEqual(amounts(wealth, "liabilities"), [100, 200]);
  assert.deepEqual(amounts(wealth, "netWorth"), [1000, 1000]);
  assert.deepEqual(amounts(wealth, "portfolio"), [300, 300]);

  const balances = getProjectionSeries(detailedScenario, scenario, false, "accounts");
  assert.deepEqual(amounts(balances, "portfolio"), [300, 330]);
  assert.deepEqual(amounts(balances, "base"), [200, 220]);
  assert.deepEqual(amounts(balances, "rrspBalance"), [100, 55]);
  assert.deepEqual(amounts(balances, "rrifBalance"), [0, 55]);
  assert.deepEqual(amounts(balances, "lifBalance"), [0, 55]);
  assert.deepEqual(amounts(balances, "tfsaBalance"), [100, 55]);
  assert.deepEqual(amounts(balances, "nonRegBalance"), [100, 110]);
});

test("taxes separate each levy from the effective tax rate on both dollar bases", () => {
  const today = getProjectionSeries(detailedScenario, null, true, "taxes");
  const future = getProjectionSeries(detailedScenario, null, false, "taxes");
  assert.deepEqual(amounts(today, "tax"), [50, 50]);
  assert.deepEqual(amounts(today, "federalTax"), [20, 20]);
  assert.deepEqual(amounts(today, "quebecTax"), [30, 20]);
  assert.deepEqual(amounts(today, "oasClawback"), [0, 10]);
  assert.deepEqual(amounts(future, "tax"), [50, 55]);

  const effectiveRate = (series) => series.entries.find(({ id }) => id === "effectiveTaxRate");
  assert.deepEqual(effectiveRate(today), {
    id: "effectiveTaxRate", label: "Effective tax rate", values: [null, 0.25], kind: "line", unit: "percent",
  });
  assert.deepEqual(effectiveRate(future), effectiveRate(today));
});

test("withdrawal components stack by account and estate series apply the dollar basis", () => {
  const withdrawals = getProjectionSeries(detailedScenario, null, true, "withdrawals");
  assert.deepEqual(amounts(withdrawals, "totalWithdrawals"), [0, 200]);
  assert.deepEqual(withdrawals.entries.filter(({ kind }) => kind === "bar").map(({ id }) => [id, amounts(withdrawals, id)]), [
    ["tfsaWithdrawals", [0, 90]], ["rrspWithdrawals", [0, 10]], ["rrifWithdrawals", [0, 20]],
    ["lifWithdrawals", [0, 30]], ["nonRegWithdrawals", [0, 50]],
  ]);

  const estate = getProjectionSeries(detailedScenario, null, true, "estate");
  assert.deepEqual(amounts(estate, "grossEstate"), [1000, 1000]);
  assert.deepEqual(amounts(estate, "terminalTaxes"), [50, 100]);
  assert.deepEqual(amounts(estate, "afterTaxEstate"), [950, 900]);
  assert.deepEqual(amounts(getProjectionSeries(detailedScenario, null, false, "estate"), "afterTaxEstate"), [950, 990]);
});

test("percentiles use their year keys and a pending run never displays the base plan as the scenario", () => {
  const risk = getProjectionSeries(scenario, base, true, "risk");
  assert.equal(projectionModes.find(([id]) => id === "risk")[1], "Monte Carlo");
  assert.deepEqual(risk.entries.slice(0, 3).map(({ label }) => label), [
    "Favourable (90th percentile)", "Median (50th percentile)", "Adverse (10th percentile)",
  ]);
  assert.deepEqual(amounts(risk, "lower"), [null, null, 100]);
  assert.deepEqual(amounts(risk, "median"), [null, null, 200]);
  assert.deepEqual(amounts(risk, "upper"), [null, null, 300]);
  assert.deepEqual(amounts(risk, "base"), [null, 160, null]);

  const pending = { ...scenario, result: { ...scenario.result, monte_carlo: null } };
  assert.deepEqual(getProjectionSeries(pending, base, true, "risk").entries, []);
  assert.deepEqual(amounts(getProjectionSeries(pending, base, true, "income"), "gross"), [null, 250, 250]);
});

test("market risk uses path-adjusted percentiles for both plans in today’s dollars", () => {
  const addReal = (simulation, median) => ({
    ...simulation,
    result: {
      ...simulation.result,
      monte_carlo: { ...simulation.result.monte_carlo, percentiles_real: { "50th": [median] } },
    },
  });
  const current = addReal(scenario, 215);
  const baseline = addReal(base, 180);
  const real = getProjectionSeries(current, baseline, true, "risk");
  assert.deepEqual(amounts(real, "median"), [null, null, 215]);
  assert.deepEqual(amounts(real, "base"), [null, 180, null]);

  const future = getProjectionSeries(current, baseline, false, "risk");
  assert.deepEqual(amounts(future, "median"), [null, null, 220]);
  assert.deepEqual(amounts(future, "base"), [null, 200, null]);
});

test("overlay modes display one like-for-like deterministic measure per plan through the union of projection years", () => {
  const baseWithBalances = {
    ...base,
    result: {
      ...base.result,
      audit_table: base.result.audit_table.map((row) => ({ ...row, target_spending: 300, total_net_worth: 1300 })),
    },
  };
  const overlays = [
    { id: "base", label: "Base plan", simulation: baseWithBalances, style: { color: "#333", dash: [8, 4] } },
    { id: "earlier", label: "Retire earlier", simulation: scenario, style: { color: "#369", dash: [] } },
    { id: "later", label: "Retire later", simulation: {
      ...scenario,
      result: { audit_table: [{ ...scenario.result.audit_table[1], year: 2033, age_primary: 66 }] },
    }, style: { color: "#963", dash: [3, 2, 1, 2] } },
  ];
  const expected = {
    income: [[125, 120, null, null], [null, 250, 250, null], [null, null, null, 187]],
    spending: [[300, 240, null, null], [null, 300, 182, null], [null, null, null, 200]],
    netWorth: [[1300, 1040, null, null], [null, 1000, 1000, null], [null, null, null, 1100]],
  };

  for (const [mode, values] of Object.entries(expected)) {
    const series = getProjectionSeries(null, null, true, mode, overlays);
    assert.match(series.measure, /deterministic projection/);
    assert.deepEqual(series.years.map(({ age, year }) => [age, year]), [[63, 2030], [64, 2031], [65, 2032], [66, 2033]]);
    assert.deepEqual(series.entries.map(({ id, label, style, kind }) => ({ id, label, style, kind })),
      overlays.map(({ id, label, style }) => ({ id, label, style, kind: "overlay" })));
    assert.deepEqual(overlays.map(({ id }) => amounts(series, id)), values);
  }

  const future = getProjectionSeries(null, null, false, "spending", overlays);
  assert.deepEqual(amounts(future, "base"), [300, 300, null, null]);
  assert.deepEqual(amounts(future, "earlier"), [null, 300, 200, null]);
  assert.deepEqual(getProjectionSeries(scenario, base, true, "income", []).entries, []);
});

test("new overlay modes use one deterministic total for each plan", () => {
  const overlays = [
    { id: "base", label: "Base plan", simulation: scenario },
    { id: "earlier", label: "Retire earlier", simulation: detailedScenario },
  ];
  const expected = {
    accounts: ["Liquid portfolio", [200, 200], [300, 300]],
    taxes: ["Total taxes & clawbacks", [50, 50], [50, 50]],
    withdrawals: ["Total withdrawals", undefined, [0, 200]],
    estate: ["After-tax inheritance", undefined, [950, 900]],
  };
  for (const [mode, [measure, baseline, alternate]] of Object.entries(expected)) {
    const series = getProjectionSeries(null, null, true, mode, overlays);
    assert.equal(series.measure, `${measure} (deterministic projection)`);
    assert.deepEqual(amounts(series, "base"), baseline);
    assert.deepEqual(amounts(series, "earlier"), alternate);
  }
});

test("overlay market risk aligns median simulated balances and omits plans without median data", () => {
  const market = { years: [2033], percentiles: { "50th": [220] }, percentiles_real: { "50th": [209] } };
  const alternate = { ...scenario, result: { ...scenario.result, monte_carlo: market } };
  const pending = { ...scenario, result: { ...scenario.result, monte_carlo: null } };
  const overlays = [
    { id: "base", label: "Base plan", simulation: base, style: { color: "#333", dash: [8, 4] } },
    { id: "earlier", label: "Retire earlier", simulation: alternate, style: { color: "#369", dash: [] } },
    { id: "later", label: "Retire later", simulation: pending, style: { color: "#963", dash: [3, 2, 1, 2] } },
  ];

  const real = getProjectionSeries(null, null, true, "risk", overlays);
  assert.equal(real.measure, "Median simulated liquid balance");
  assert.deepEqual(real.years.map(({ year }) => year), [2030, 2031, 2032, 2033]);
  assert.deepEqual(real.entries.map(({ id }) => id), ["base", "earlier"]);
  assert.deepEqual(amounts(real, "base"), [null, 160, null, null]);
  assert.deepEqual(amounts(real, "earlier"), [null, null, null, 209]);

  const future = getProjectionSeries(null, null, false, "risk", overlays);
  assert.deepEqual(amounts(future, "base"), [null, 200, null, null]);
  assert.deepEqual(amounts(future, "earlier"), [null, null, null, 220]);
});
