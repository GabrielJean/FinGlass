import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("retirement editor and audit use the normalized, calculated assumptions", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { default: React, act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const server = await createServer({
    configFile: false, server: { middlewareMode: true }, appType: "custom", logLevel: "silent",
  });
  const root = createRoot(document.getElementById("root"));
  const spouseDefaults = { current_age: 58, retirement_age: 65, life_expectancy_age: 95, qpp_monthly_at_65: 1100 };
  const normalizedPlan = {
    household: {
      marital_status: "COUPLE",
      primary: {
        current_age: 65, retirement_age: 65, life_expectancy_age: 95, qpp_monthly_at_65: 0, qpp_start_age: 65,
        oas_start_age: 65, db_pension_annual: 0, db_bridge_annual: 0, db_indexation: "FULL_CPI",
      },
      spouse: null, has_private_drug_insurance: false, has_autonomous_senior: true, has_notarized_will: false,
    },
    accounts: {
      rrsp: 0, lif: 0, tfsa: 0, spouse_rrsp: 0, spouse_tfsa: 0, non_reg_market_value: 0,
      non_reg_acb: 0, primary_residence_value: 0, mortgage_balance: 0,
    },
    spending: {
      go_go_spending: 0, slow_go_spending: 52000, no_go_spending: 46000,
      monthly_rpa_rent: 4500, rpa_transition_age: null,
    },
    strategy: { mode: "STANDARD", enable_pension_splitting: false, cash_wedge_years: 0, target_taxable_ceiling_type: "BRACKET_2" },
    macro: {}, allocation: {}, lumpy_events: [],
  };
  const simulated = [];
  const exported = [];
  const pending = {};
  const jsonResponse = (payload) => ({
    ok: true, headers: { get: () => "application/json" }, json: async () => payload, blob: async () => new Blob(),
  });
  dom.window.URL.createObjectURL = () => "blob:synthetic";
  dom.window.URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = () => {};
  globalThis.fetch = async (url, options = {}) => {
    let payload = {};
    if (url.endsWith("/plan")) {
      if (options.method === "PUT") {
        return new Promise((resolve) => { pending.save = { resolve, plan: JSON.parse(options.body).plan_data }; });
      }
      payload = { name: "Synthetic retirement plan", plan_data: normalizedPlan, spouse_defaults: spouseDefaults };
      payload.is_example = true;
    } else if (url.endsWith("/simulate")) {
      simulated.push(JSON.parse(options.body).plan_data);
      if (pending.deferSimulation) {
        return new Promise((resolve) => { pending.simulation = { resolve, signal: options.signal }; });
      }
      payload = {
        scorecard: { plan_success: true, shortfall_age: null },
        audit_table: [{ year: 2026, age_primary: 65, actual_after_tax_cash: 36000, target_spending: 48000 }],
        comparison: {
          baseline_lifetime_taxes: 15000, optimized_lifetime_taxes: 12000,
          baseline_final_estate: 25000, optimized_final_estate: 28000,
          baseline_shortfall_age: null, meltdown_shortfall_age: null,
          withdrawal_schedule: [{ year: 2026, age: 65, baseline_registered_withdrawals: 4000, meltdown_registered_withdrawals: 9000 }],
        },
      };
    } else if (url.endsWith("/export-csv")) {
      exported.push(JSON.parse(options.body));
    } else {
      throw new Error(`Unexpected request ${url}`);
    }
    return jsonResponse(payload);
  };
  const click = async (label) => {
    const button = [...document.querySelectorAll("button")].find((element) => element.textContent.trim() === label);
    assert.ok(button, `Expected button ${label}`);
    await act(async () => button.click());
  };
  const field = (label) => {
    const container = [...document.querySelectorAll("label")].find((element) => element.textContent.trim().startsWith(label));
    return container?.querySelector("input, select");
  };

  try {
    const { RetirementView } = await server.ssrLoadModule("/src/views/RetirementView.jsx");
    const { ThemeProvider } = await server.ssrLoadModule("/src/ThemeContext.jsx");
    await act(async () => root.render(React.createElement(ThemeProvider, null, React.createElement(RetirementView))));
    assert.deepEqual(simulated, [normalizedPlan]);
    assert.match(document.body.textContent, /This example uses sample ages/);
    assert.match(document.body.textContent, /About \$1,000\.00 per month short/);
    await click("Set up my plan");
    assert.ok(field("Your age now"));
    assert.equal(document.querySelector("[aria-current=step]").textContent.trim(), "1 Household");
    await click("Continue");
    assert.ok(field("Monthly spending before age 75"));

    await click("Details & analysis");
    await click("Detailed assumptions");
    assert.equal(field("Primary QPP Benchmark at 65").value, "0");
    assert.equal(field("Annual spending before age 75").value, "0");
    assert.equal(field("RPA Transition Age").value, "");
    assert.equal(field("Strategy Mode").value, "STANDARD");
    assert.equal(field("Spouse Current Age"), undefined);

    await click("Add Spouse Details");
    assert.equal(field("Spouse Current Age").value, "58");
    assert.equal(simulated.length, 1);
    await click("Year-by-Year Audit");
    await click("Export CSV");
    assert.deepEqual(exported, [simulated[0]]);

    await click("Recalculate");
    assert.deepEqual(simulated[1].household.spouse, spouseDefaults);
    await click("Export CSV");
    assert.deepEqual(exported[1], simulated[1]);

    await click("Detailed assumptions");
    pending.deferSimulation = true;
    await click("Recalculate");
    await click("Save Plan");
    const status = field("Marital Status");
    await act(async () => {
      status.value = "SINGLE";
      status.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(pending.simulation.signal.aborted, true);
    await act(async () => pending.simulation.resolve(jsonResponse({})));
    assert.match(document.body.textContent, /Results and CSV exports use the last calculation/);

    pending.deferSimulation = false;
    await click("Recalculate");
    assert.equal(simulated.at(-1).household.marital_status, "SINGLE");
    await act(async () => pending.save.resolve(jsonResponse({ plan_data: pending.save.plan })));
    assert.equal(simulated.length, 4);
    assert.match(document.body.textContent, /Newer edits are still unsaved/);
    assert.doesNotMatch(document.body.textContent, /Results and CSV exports use the last calculation/);
    assert.equal(status.value, "SINGLE");
    await click("Year-by-Year Audit");
    await click("Export CSV");
    assert.equal(exported.at(-1).household.marital_status, "SINGLE");

    await click("RRSP meltdown");
    assert.match(document.body.textContent, /Lifetime taxes and benefit reductions/);
    assert.match(document.querySelector(".retirement-schedule-table").textContent, /\$9,000\.00/);
    await click("Use this meltdown plan");
    assert.equal(simulated.at(-1).strategy.mode, "RRSP_MELTDOWN");
    assert.equal(simulated.at(-1).strategy.withdrawal_priority, "CLAWBACK_SHIELD");
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
