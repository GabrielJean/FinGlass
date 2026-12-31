import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

for (const lang of ["en", "fr"]) {
  test(`Registered room, setup and reconciliation in ${lang}`, async () => {
    const dom = new JSDOM(`<html lang="${lang}"></html>`, { url: "http://localhost/" });
    globalThis.document = dom.window.document;
    const server = await createServer({
      configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom",
    });
    try {
      const { TfsaSummary, RrspSummary, FhsaSummary } = await server.ssrLoadModule("/src/components/RegisteredSummary.jsx");
      const { RoomCard } = await server.ssrLoadModule("/src/views/OverviewView.jsx");
      const render = (component, summary, configured = true) => JSDOM.fragment(renderToStaticMarkup(
        React.createElement(component, { type: "rrsp", summary: { current_year: 2026, configured, ...summary }, configured })
      ));
      const missing = lang === "fr" ? "Non disponible" : "Not available";
      const zero = lang === "fr" ? /0,00/ : /0\.00/;
      const rrsp = { deduction_limit_remaining: -2500, total_remaining: 0, total_unused_contributions: 125,
        cushion_remaining: 0, cra_over_contribution_amount: 2500, taxable_excess_amount: 500 };
      const limit = render(RrspSummary, rrsp);
      assert.match(limit.querySelector("h2").textContent, lang === "fr" ? /2026 · Plafond/ : /2026 · Deduction/);
      assert.equal(limit.querySelector("strong").textContent, render(RoomCard, rrsp).querySelector(".kpi-val").textContent);
      assert.match(limit.querySelector("strong").textContent, /^-/);
      assert.match(limit.querySelector("dd").textContent, /125/);
      assert.match(limit.querySelector(".registered-headline dl div:last-child dd").textContent, zero);
      assert.match(limit.querySelector("[role=alert]").textContent, lang === "fr" ? /excédent imposable/ : /Taxable excess/);
      assert.equal(render(RrspSummary, {}).querySelector("dd").textContent, missing);
      assert.equal(render(RrspSummary, rrsp, false).querySelector("strong").textContent, missing);
      assert.equal(render(RrspSummary, rrsp, false).querySelector("[role=alert]"), null);

      const tfsa = render(TfsaSummary, { total_remaining: 0, opening_balance_confirmed: false,
        opening_balance_base_year: 2024, base_year_annual_room_included: true, over_contribution_amount: 25,
        room_withdrawals_eligible: 0, room_withdrawals_pending: 300, available_annual_limits: [{year: 2025, annual_limit: 7000}] });
      assert.match(tfsa.querySelector("strong").textContent, zero);
      assert.match(tfsa.querySelector("p").textContent, /2024/);
      assert.match(tfsa.querySelector("[role=alert]").textContent, lang === "fr" ? /possibles/ : /Possible/);
      assert.match(tfsa.querySelector("details").textContent, /2025/);
      assert.match(tfsa.querySelector("dd").textContent, zero);
      assert.match(tfsa.querySelector(".registered-headline").textContent, /300/);
      assert.equal(render(TfsaSummary, { total_remaining: 0 }, false).querySelector("strong").textContent, missing);

      const fhsa = render(FhsaSummary, { room_calculation_uncertain: true, regular_room_remaining: 8000,
        room_calculation_warning: "Reconcile the complete FHSA history with CRA and institution records before relying on room." });
      assert.match(fhsa.querySelector("[role=status]").textContent, lang === "fr" ? /historique complet de votre CELIAPP/ : /complete FHSA history/);
      assert.equal(fhsa.querySelector("strong").textContent, missing);
      assert.doesNotMatch(fhsa.textContent, /8[ ,\s]000/);
      const known = render(FhsaSummary, { room_calculation_uncertain: false, regular_room_remaining: 0,
        re_participation_room_remaining: 150, lifetime_contribution_remaining: 900, excess_contributions: 75 });
      assert.match(known.querySelector("strong").textContent, zero);
      assert.match(known.querySelector(".registered-headline").textContent, /150.*900/);
      assert.match(known.querySelector("[role=alert]").textContent, /75/);
    } finally {
      await server.close();
      dom.window.close();
      delete globalThis.document;
    }
  });
}
