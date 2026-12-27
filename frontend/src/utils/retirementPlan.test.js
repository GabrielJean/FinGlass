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
  dom.window.URL.createObjectURL = () => "blob:synthetic";
  dom.window.URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = () => {};
  globalThis.fetch = async (url, options = {}) => {
    let payload = {};
    if (url.endsWith("/plan")) {
      payload = { name: "Synthetic retirement plan", plan_data: normalizedPlan, spouse_defaults: spouseDefaults };
    } else if (url.endsWith("/simulate")) {
      simulated.push(JSON.parse(options.body).plan_data);
    } else if (url.endsWith("/export-csv")) {
      exported.push(JSON.parse(options.body));
    } else {
      throw new Error(`Unexpected request ${url}`);
    }
    return { ok: true, headers: { get: () => "application/json" }, json: async () => payload, blob: async () => new Blob() };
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

    await click("Advanced Financial View");
    await click("Household & Assumptions");
    assert.equal(field("Primary QPP Benchmark at 65").value, "0");
    assert.equal(field("Go-Go Phase Spending").value, "0");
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
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
