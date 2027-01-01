import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

for (const lang of ["en", "fr"]) {
  test(`Portfolio coverage, book value and registered limits in ${lang}`, async () => {
    const dom = new JSDOM(`<!doctype html><html lang="${lang}"></html>`, { url: "http://localhost/" });
    globalThis.document = dom.window.document;
    const server = await createServer({
      configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom",
    });
    try {
      const { PortfolioSummary } = await server.ssrLoadModule("/src/components/PortfolioSummary.jsx");
      const { RoomCard, FhsaOverviewCard } = await server.ssrLoadModule("/src/views/OverviewView.jsx");
      const render = (component, props) =>
        JSDOM.fragment(renderToStaticMarkup(React.createElement(component, props)));
      const overview = (summary, accounts = []) => render(PortfolioSummary, {
        dashboard: { as_of: "2026-06-30", summary, accounts },
      });
      const complete = { positions: 2, market_value: 1250, book_value_cad: 1000, unrealized_return: 250 };
      const full = overview(complete);
      assert.equal(full.querySelector("time").dateTime, "2026-06-30");
      assert.match(full.textContent, lang === "fr" ? /Gain non réalisé/ : /Unrealized gain/);
      assert.match(full.textContent, lang === "fr" ? /\+25,00\s%/ : /\+25.00%/);
      const partial = overview({ ...complete, positions_without_cad_value: 1 }, [
        { account_name: "Sample", positions: 1, positions_without_cad_value: 1, market_value: 0 },
      ]);
      assert.match(partial.querySelector("h2").textContent, lang === "fr" ? /Sous-total/ : /subtotal/);
      assert.match(partial.querySelector(".overview-exclusion").textContent, lang === "fr" ? /devise étrangère/ : /another currency/);
      const unavailable = lang === "fr" ? "Indisponible" : "Unavailable";
      assert.equal(partial.querySelector("td:last-child").textContent, unavailable);
      const excluded = overview({ ...complete, positions_without_cad_value: 2, market_value: 0 });
      assert.equal(excluded.querySelector("strong").textContent, unavailable);
      assert.equal(excluded.querySelector("dl"), null);
      const zero = overview({ ...complete, market_value: 0, book_value_cad: 0, unrealized_return: 0 });
      assert.match(zero.querySelector("strong").textContent, /0[.,]00/);
      assert.doesNotMatch(zero.textContent, /%/);
      assert.ok(zero.querySelector(".portfolio-note"));
      assert.equal(overview({ positions: 0 }).querySelectorAll(".empty-state button").length, 1);
      assert.ok(render(PortfolioSummary, { dashboard: null }).querySelector('[role="alert"] button'));

      const tfsa = { year_start_room: 7500, total_available_room: 14500, room_used: 7000, total_remaining: 7500 };
      const progress = (component, summary) => render(component, { type: "tfsa", summary })
        .querySelector(".room-progress-fill")?.style.width;
      assert.equal(progress(RoomCard, tfsa), "0%");
      assert.equal(progress(RoomCard, { ...tfsa, total_remaining: 3750 }), "50%");
      const fhsa = { room_calculation_uncertain: false, regular_room_remaining: 4000,
        re_participation_room_remaining: 1000, total_available_room: 10000, total_remaining: 5000 };
      assert.equal(progress(FhsaOverviewCard, fhsa), "50%");
      assert.equal(progress(FhsaOverviewCard, { ...fhsa, room_calculation_uncertain: true }), undefined);

      const room = summary => render(RoomCard, { type: "rrsp", summary });
      const rrsp = { year_start_room: 4000, total_available_room: 24000, room_used: 20000, deduction_limit_remaining: 4000 };
      assert.equal(room(rrsp).querySelector(".room-progress-fill").style.width, "0%");
      assert.equal(room({ ...rrsp, deduction_limit_remaining: 3000 }).querySelector(".room-progress-fill").style.width, "25%");
      assert.equal(room({ ...rrsp, year_start_room: 0, deduction_limit_remaining: 0 }).querySelector(".room-progress-wrap"), null);
      assert.doesNotMatch(room(null).textContent, /0[.,]00/);
      assert.equal(room({ configured: false, total_remaining: 0 }).querySelector(".room-progress-wrap"), null);
      const configured = room({ configured: true, total_remaining: 0, room_status: "full", current_year: 2026 });
      assert.match(configured.textContent, lang === "fr" ? /REER 2026/ : /RRSP 2026/);
      assert.match(configured.textContent, lang === "fr" ? /Plafond atteint/ : /Limit reached/);
      assert.match(configured.textContent, /0[.,]00/);
    } finally {
      await server.close();
      dom.window.close();
      delete globalThis.document;
    }
  });
}
