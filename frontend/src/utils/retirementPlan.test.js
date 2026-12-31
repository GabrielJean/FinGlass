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
    macro: { general_inflation: 0.021, wage_growth: 0.031, inflation_sigma: 0.01 },
    allocation: { cash: 0.15, fixed_income: 0.85, mer: 0 },
    lumpy_events: [],
  };
  const years = Array.from({ length: 7 }, (_, index) => 2026 + index);
  const simulated = [];
  const optimized = [];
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
      payload = {
        name: "Synthetic retirement plan",
        plan_data: {
          ...normalizedPlan,
          scenarios: [
            { name: "Keep working", changes: { "primary.retirement_age": 67 } },
            { name: "Higher spending", changes: { "spending.go_go_spending": 60000 } },
          ],
        },
        spouse_defaults: spouseDefaults,
      };
      payload.is_example = true;
    } else if (url.endsWith("/live-data")) {
      payload = {
        suggestions: [{ path: "accounts.tfsa", value: 1234, source: "Holdings", as_of: "2026-12-01" }],
        housing: null, notes: [],
      };
    } else if (url.endsWith("/simulate")) {
      simulated.push(JSON.parse(options.body).plan_data);
      if (pending.deferSimulation) {
        return new Promise((resolve) => { pending.simulation = { resolve, signal: options.signal }; });
      }
      payload = {
        scorecard: { plan_success: false, shortfall_age: 65, first_depletion_age: 80, first_depletion_year: 2041 },
        audit_table: years.map((year, index) => ({
          year, age_primary: 65 + index, actual_after_tax_cash: 36000, target_spending: 48000,
          federal_tax: 3000, quebec_tax: 2000, oas_clawback: 100, total_tax_and_clawback: 5100,
        })),
        projection_details: years.map((year) => ({
          year, effective_tax_rate: 0.125, gross_estate: 250000, terminal_taxes: 25000, after_tax_estate: 220000,
        })),
        monte_carlo: {
          years, percentiles: { "10th": years.map(() => 12000), "50th": years.map(() => 16000), "90th": years.map(() => 25000) },
          probability_of_success: 75, successful_trials: 750, total_trials: 1000, depleted_trials: 100,
          shortfall: { first_year: 2036, first_age: 75, first_amount: 480, years_affected: 4, first_episode_years: 2 },
          historical_replays: [{
            label: "Synthetic replay", source_url: "https://example.com/data", success: true, ending_balance: 16000,
            shortfall: null, first_depletion_year: null, first_depletion_age: null, years_replayed: 5,
          }],
        },
        comparison: {
          baseline_lifetime_taxes: 15000, optimized_lifetime_taxes: 12000,
          baseline_final_estate: 25000, optimized_final_estate: 28000,
          baseline_shortfall_age: null, meltdown_shortfall_age: null,
          withdrawal_schedule: [{ year: 2026, age: 65, baseline_registered_withdrawals: 4000, meltdown_registered_withdrawals: 9000 }],
        },
      };
    } else if (url.endsWith("/optimize")) {
      const body = JSON.parse(options.body);
      optimized.push(body);
      payload = {
        goal: body.goal, target: body.target, benefit_objective: body.benefit_objective,
        screening_trials: 40, confirmation_trials: 1000, screened_candidates: 9, confirmed_candidates: 4,
        search_range: "$0–$5,000,000 upfront", assumptions: ["Synthetic assumptions"],
        baseline: { changes: {}, values: { additional_savings: 0 }, success_rate: 75, successful_trials: 750,
          total_trials: 1000, lifetime_taxes: 50000, after_tax_estate: 40000 },
        result: { changes: { additional_savings: 20000 }, values: { additional_savings: 20000 }, success_rate: 89,
          successful_trials: 890, total_trials: 1000, lifetime_taxes: 54000, after_tax_estate: 50000 },
        meets_target: false, gap_percentage_points: 6,
      };
      if (pending.deferOptimizer) {
        return new Promise((resolve) => {
          pending.optimizer = { resolve: () => resolve(jsonResponse(payload)), signal: options.signal };
        });
      }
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
  const setNumber = async (input, value) => {
    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setValue.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  };

  try {
    const { RetirementView } = await server.ssrLoadModule("/src/views/RetirementView.jsx");
    const { ThemeProvider } = await server.ssrLoadModule("/src/ThemeContext.jsx");
    await act(async () => root.render(React.createElement(ThemeProvider, null, React.createElement(RetirementView))));
    assert.deepEqual(simulated, [normalizedPlan]);
    assert.match(document.body.textContent, /This example uses sample ages/);
    assert.match(document.body.textContent, /The projected monthly shortfall is \$1,000\.00/);
    await click("Set up my plan");
    assert.ok(field("Your age now"));
    assert.equal(document.querySelector("[aria-current=step]").textContent.trim(), "1 Household");
    await click("Continue");
    assert.ok(field("Monthly spending before age 75"));

    await click("Details & analysis");
    await click("Market scenarios");
    assert.match(document.body.textContent, /750 of 1,000 trials funded their allowed spending target/);
    assert.match(document.body.textContent, /2036 · Age 75/);
    assert.match(document.body.textContent, /2 years initially · 4 years total/);
    assert.equal(document.querySelector("table a").href, "https://example.com/data");
    assert.match(document.body.textContent, /5 years replayed/);
    await click("Income & taxes");
    const chart = document.querySelector(".projection-chart");
    const yearMenu = () => chart.querySelector(".projection-chart-year select");
    const zoomRange = () => chart.querySelector(".projection-chart-zoom span").textContent;
    assert.equal(zoomRange(), "2026–2032");
    await click("Zoom in");
    assert.equal(zoomRange(), "2026–2029");
    await act(async () => {
      yearMenu().value = "2031";
      yearMenu().dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(zoomRange(), "2028–2031");
    await click("Taxes");
    assert.equal(yearMenu().value, "2031");
    assert.match(chart.querySelector(".projection-chart-values").textContent, /12.5%/);
    const taxLegend = chart.querySelector('button[aria-pressed="true"]:has(.projection-chart-swatch)');
    assert.equal(taxLegend.textContent, "Total taxes & clawbacks");
    await act(async () => taxLegend.click());
    assert.equal(taxLegend.getAttribute("aria-pressed"), "false");
    assert.doesNotMatch(chart.querySelector(".projection-chart-values").textContent, /Total taxes & clawbacks/);
    await click("Future dollars");
    assert.match(chart.querySelector(".projection-chart-values").textContent, /12.5%/);
    await click("Estate");
    assert.equal(yearMenu().value, "2031");
    assert.match(chart.querySelector(".projection-chart-values").textContent, /\$220,000/);
    await click("Reset zoom");
    assert.equal(zoomRange(), "2026–2032");
    await click("Market scenarios");
    assert.equal(document.querySelector(".projection-chart-year select").value, "2031");
    assert.match(document.querySelector(".projection-chart-values").textContent, /Median \(50th percentile\)/);
    await click("Detailed assumptions");
    assert.equal(field("Primary QPP Benchmark at 65").value, "0");
    assert.equal(field("Annual spending before age 75").value, "0");
    assert.equal(field("RPA Transition Age").value, "");
    assert.equal(field("Strategy Mode").value, "STANDARD");
    assert.equal(field("Spouse Current Age"), undefined);
    assert.equal(field("Annual wage growth").value, "3.1");
    assert.equal(field("Annual inflation volatility").value, "1");
    assert.equal(field("Your annual investment contribution cap").value, "");
    assert.equal(field("Partner’s annual investment contribution cap"), undefined);

    await click("Add Spouse Details");
    assert.equal(field("Spouse Current Age").value, "58");
    assert.equal(field("Partner’s annual investment contribution cap").value, "");
    await setNumber(field("Your annual investment contribution cap"), "250.50");
    const tfsaAllocation = [...document.querySelectorAll("legend")].find((legend) => legend.textContent === "TFSA").parentElement;
    await act(async () => tfsaAllocation.querySelector('input[type="checkbox"]').click());
    assert.equal(tfsaAllocation.querySelector('input[type="number"]').value, "15");
    await setNumber(tfsaAllocation.querySelector('input[type="number"]'), "20");
    assert.equal(simulated.length, 1);
    await click("RRSP meltdown");
    assert.equal(document.querySelector(".strategy-difference"), null, "edited assumptions invalidate strategy results");
    await click("Details & analysis");
    await click("Year-by-Year Audit");
    const group = field("Show columns");
    await act(async () => {
      group.value = "Taxes";
      group.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    const audit = document.querySelector(".retirement-audit");
    assert.equal(audit.querySelector("[aria-current] th").textContent, "2031");
    assert.equal(audit.querySelectorAll("thead th").length, 7);
    assert.match(audit.textContent, /Total taxes & clawbacks/);
    assert.doesNotMatch(audit.textContent, /Employment/);
    await click("Export CSV");
    assert.deepEqual(exported, [simulated[0]]);

    await click("Recalculate");
    assert.deepEqual(simulated[1].household.spouse, spouseDefaults);
    assert.equal(simulated[1].household.primary.annual_investment_contribution, 250.5);
    assert.deepEqual(simulated[1].account_allocations.tfsa, { cash: 0.20, fixed_income: 0.85, mer: 0 });
    await click("Export CSV");
    assert.deepEqual(exported[1], simulated[1]);

    await click("Detailed assumptions");
    await setNumber(field("Your annual investment contribution cap"), "");
    const customAllocation = [...document.querySelectorAll("legend")].find((legend) => legend.textContent === "TFSA").parentElement;
    await act(async () => customAllocation.querySelector('input[type="checkbox"]').click());
    pending.deferSimulation = true;
    await click("Recalculate");
    assert.equal(simulated.at(-1).household.primary.annual_investment_contribution, null);
    assert.deepEqual(simulated.at(-1).account_allocations, {});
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

    const requestsBeforeComparison = simulated.length;
    await click("Scenarios");
    const comparison = document.querySelector(".scenario-comparison table");
    const columnNames = () => [...comparison.querySelectorAll("thead th")].map((header) =>
      header.querySelector(".scenario-result-name")?.textContent ?? header.textContent.trim());
    assert.deepEqual(columnNames(), ["Metric", "Base plan", "Keep working"]);
    assert.match(comparison.textContent, /Calculating/);
    await act(async () => field("Higher spending").click());
    assert.deepEqual(columnNames(), ["Metric", "Base plan", "Keep working", "Higher spending"]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 220)); });
    assert.equal(simulated.length, requestsBeforeComparison + 2);

    assert.equal(simulated.at(-2).household.primary.retirement_age, 67);
    assert.equal(simulated.at(-1).spending.go_go_spending, 60000);
    assert.equal(comparison.querySelectorAll("[data-changed]").length, 2);
    assert.match(comparison.textContent, /Monte Carlo trials/);
    assert.match(comparison.textContent, /75%/);
    assert.equal(document.querySelectorAll(".projection-chart-values small").length, 2);
    assert.match(document.querySelector(".projection-chart-values small").textContent, /\$0 vs. base/);
    const legend = document.querySelector(".projection-chart-legend");
    assert.deepEqual([...legend.children].map((row) => row.textContent),
      ["Base plan", "Keep working", "Higher spending"]);
    assert.deepEqual([...legend.querySelectorAll(".projection-chart-swatch")].map((swatch) => swatch.style.cssText),
      [...comparison.querySelectorAll(".projection-chart-swatch")].map((swatch) => swatch.style.cssText));
    await click("Future dollars");
    assert.match(comparison.caption.textContent, /Future dollars/);
    await act(async () => field("Keep working").click());
    assert.deepEqual(columnNames(), ["Metric", "Base plan", "Higher spending"]);
    await act(async () => field("Keep working").click());
    assert.deepEqual(columnNames(), ["Metric", "Base plan", "Keep working", "Higher spending"]);
    assert.equal(simulated.length, requestsBeforeComparison + 2);
    const choose = async (label, value) => {
      const select = field(label);
      await act(async () => {
        select.value = value;
        select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      });
    };
    await click("Optimizer");
    await choose("Goal", "savings");
    pending.deferOptimizer = true;
    await click("Run optimizer");
    await choose("Simulation success target", "95");
    assert.equal(pending.optimizer.signal.aborted, true);
    await act(async () => pending.optimizer.resolve());
    assert.equal(document.querySelector(".retirement-optimizer-results"), null);
    pending.deferOptimizer = false;
    await click("Run optimizer");
    assert.equal(optimized.at(-1).goal, "savings");
    assert.equal(optimized.at(-1).target, 95);
    assert.equal(optimized.at(-1).plan_data.accounts.non_reg_market_value, 0);
    assert.match(document.querySelector(".retirement-optimizer-results").textContent, /6 percentage points short/);
    await click("Inspect as scenario");
    assert.match(document.querySelector(".scenario-comparison table").textContent, /Additional savings needed/);
    assert.match(document.querySelector(".scenario-comparison table").textContent, /Additional upfront savings/);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 220)); });
    assert.equal(simulated.findLast(({ accounts }) => accounts.non_reg_market_value === 20000).accounts.non_reg_acb, 20000);
    await click("Export base CSV");
    assert.equal(exported.at(-1).accounts.non_reg_market_value, 0);

    await click("Data sources");
    const beforeReview = simulated.length;
    await act(async () => field("Live financial data").click());
    assert.match(document.querySelector(".retirement-live table").textContent, /Holdings · Dec 1, 2026/);
    assert.equal(document.querySelector(".retirement-live time").dateTime, "2026-12-01");
    assert.equal(simulated.length, beforeReview);
    await act(async () => document.querySelector('[aria-label="Use TFSA savings"]').click());
    await click("Apply selected values");
    assert.equal(simulated.at(-1).accounts.tfsa, 1234);
    assert.equal(simulated.at(-1).live_data["accounts.tfsa"].manual, 0);
    await act(async () => field("Manual assumptions").click());
    assert.equal(simulated.at(-1).accounts.tfsa, 0);
    assert.equal(simulated.at(-1).live_data, undefined);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
