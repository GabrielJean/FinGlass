import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

for (const lang of ["en", "fr"]) {
  test(`Annual audit, strategy and optimizer context in ${lang}`, async () => {
    const dom = new JSDOM(`<html lang="${lang}"></html>`, { url: "http://localhost/" });
    globalThis.document = dom.window.document;
    const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom" });
    try {
      const render = (component, props) => JSDOM.fragment(renderToStaticMarkup(React.createElement(component, props)));
      const { RetirementAudit } = await server.ssrLoadModule("/src/components/retirement/RetirementAudit.jsx");
      const { RetirementStrategy } = await server.ssrLoadModule("/src/components/retirement/RetirementStrategy.jsx");
      const { optimizerMessage } = await server.ssrLoadModule("/src/utils/optimizerMessages.js");
      const { getProjectionSeries } = await server.ssrLoadModule("/src/utils/projectionSeries.js");
      const french = lang === "fr";
      const missing = french ? "Non disponible" : "Not available";
      const auditTable = [{ year: 2030, age_primary: 60, age_spouse: 58, employment_income: 0, qpp: null }];
      const audit = render(RetirementAudit, { auditTable });
      assert.match(audit.textContent, french ? /dollars canadiens de chaque année/ : /each year’s dollars/);
      assert.equal(audit.querySelector("tbody th").textContent, "2030");
      const cells = [...audit.querySelectorAll("td")].map(cell => cell.textContent);
      assert.deepEqual(cells.slice(0, 2), ["60", "58"]);
      assert.match(cells[2], french ? /0,00/ : /0\.00/);
      assert.equal(cells[3], missing);
      assert.equal(render(RetirementAudit, { auditTable: [] }).querySelector("table"), null);
      const plan = { strategy: { mode: "STANDARD", target_taxable_ceiling_type: "BRACKET_2" } };
      const strategy = render(RetirementStrategy, { plan, comparison: {
        taxes_saved: 350, final_estate_delta: 0, baseline_shortfall_age: null, withdrawal_schedule: auditTable,
      } });
      const changes = strategy.querySelectorAll(".strategy-difference dd");
      assert.match(changes[0].textContent, french ? /-350,00/ : /-\$350\.00/);
      assert.match(changes[1].textContent, /0[.,]00/);
      assert.equal(strategy.querySelector(".retirement-schedule-table td.num").textContent, missing);
      const range = optimizerMessage("Ages 60–75 in one-year steps, plus the base plan");
      assert.match(range, french ? /De 60 à 75 ans/ : /Ages 60–75/);
      const draft = optimizerMessage("The current draft starts at age 60 and projects through age 95 with 2.10% expected inflation.");
      assert.match(draft, french ? /2,10\s%/ : /2\.10%/);
      assert.match(optimizerMessage("$0–$15,000/month, refined in $100 steps near the screened threshold, plus the base plan"),
        french ? /15\s000\s\$ par mois/ : /\$15,000 per month/);
      const result = { audit_table: auditTable, projection_details: [{ year: 2030, tfsa_balance: 300, tfsa_withdrawals: 12 }] };
      for (const [mode, id] of [["accounts", "tfsaBalance"], ["withdrawals", "tfsaWithdrawals"]]) {
        const series = getProjectionSeries({ plan, result }, null, false, mode);
        assert.equal(series.entries.find(entry => entry.id === id).label, french ? "CELI" : "TFSA");
      }
    } finally {
      await server.close();
      dom.window.close();
      delete globalThis.document;
    }
  });
}
