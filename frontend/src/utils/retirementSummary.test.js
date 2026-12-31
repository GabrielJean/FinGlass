import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

for (const lang of ["en", "fr"]) {
  test(`Retirement overview distinguishes annual and monthly amounts in ${lang}`, async () => {
    const dom = new JSDOM(`<html lang="${lang}"></html>`, { url: "http://localhost/" });
    globalThis.document = dom.window.document;
    const server = await createServer({
      configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom",
    });
    try {
      const { RetirementSummary } = await server.ssrLoadModule("/src/components/retirement/RetirementSummary.jsx");
      const plan = { household: { primary: { retirement_age: 65, life_expectancy_age: 95 } }, macro: { general_inflation: 0.02 } };
      const render = result => JSDOM.fragment(renderToStaticMarkup(React.createElement(RetirementSummary, { plan, result })));
      const first = { age_primary: 65, year: 2045, actual_after_tax_cash: 24000, target_spending: 30000 };
      const view = render({ audit_table: [{ age_primary: 64 }, first], scorecard: {
        plan_success: false, shortfall_age: 65, shortfall: { first_year: 2045, first_amount: 5882.35 },
      } });
      const hero = view.querySelector(".retirement-hero").textContent;
      assert.match(hero, lang === "fr" ? /5\s882,35.*dollars d’aujourd’hui/ : /5,882.35.*today’s dollars/);
      assert.match(hero, lang === "fr" ? /2,00\s%/ : /2\.00%/);
      const projection = view.querySelector(".retirement-projection").textContent;
      assert.match(projection, lang === "fr" ? /dollars de 2045/ : /2045 dollars/);
      assert.match(projection, lang === "fr" ? /2\s000,00.*2\s500,00.*500,00/ : /2,000\.00.*2,500\.00.*500\.00/);
      const incomplete = render({ audit_table: [{ ...first, actual_after_tax_cash: null }], scorecard: {} });
      assert.equal(incomplete.querySelector(".retirement-monthly"), null);
      assert.match(incomplete.querySelector("[role=status]").textContent, /incomplet/);
      const funded = render({ audit_table: [{ ...first, actual_after_tax_cash: 0, target_spending: 0 }], scorecard: { plan_success: true } });
      assert.match(funded.querySelector("h2").textContent, lang === "fr" ? /Dépenses financées/ : /Spending funded/);
      assert.match(funded.querySelector(".retirement-monthly dd").textContent, /0[.,]00/);
    } finally {
      await server.close();
      dom.window.close();
      delete globalThis.document;
    }
  });
}
