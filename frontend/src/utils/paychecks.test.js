import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

for (const lang of ["en", "fr"]) {
  test(`Imported pay dates, monthly amounts and cheque actions in ${lang}`, async () => {
    const dom = new JSDOM(`<html lang="${lang}"><body><main></main></body></html>`, { url: "http://localhost/" });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(document.querySelector("main"));
    const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom" });
    try {
      const { api } = await server.ssrLoadModule("/src/api.js");
      const { PaychecksView } = await server.ssrLoadModule("/src/views/PaychecksView.jsx");
      const french = lang === "fr";
      const find = selector => document.querySelector(selector);
      const click = selector => act(async () => find(selector).click());
      const base = { pay_week: "W-52", gross: "100.00", taxes: "20.00", deductions: "5.00" };
      const paychecks = [
        { ...base, id: 3, pay_date: "2026-01-15", cheque_number: "0003", net: "75.11" },
        { ...base, id: 2, pay_date: "2026-01-01", cheque_number: "0002", net: "-0.10" },
        { ...base, id: 1, pay_date: "2025-12-31", cheque_number: "0001", gross: "0", taxes: null, net: "0" },
      ];
      let attempts = 0;
      let imports = 0;
      const removed = [];
      api.paychecks.list = async () => {
        if (!attempts++) throw new Error("Offline");
        return { paychecks };
      };
      api.paychecks.remove = async id => removed.push(id);
      await act(async () => root.render(React.createElement(PaychecksView, { onImport: () => imports++ })));
      assert.equal(find('[role="alert"] button').textContent, french ? "Réessayer" : "Try again");
      await click('[role="alert"] button');
      await click(".page-actions button");
      assert.equal(imports, 1);
      assert.equal(find("select").value, "2026");
      assert.match(find(".registered-status").textContent, french ? /2 paies importées/ : /2 imported paychecks/);
      assert.match(find(".registered-amount").textContent, french ? /75,01/ : /75\.01/);
      assert.match(find(".registered-summary dt span").textContent, french ? /20,0\s% du brut/ : /20\.0% of gross/);
      assert.match(find(".paycheck-history.ledger-results > .table-wrap tbody tr").textContent, /W-52/);
      assert.equal(find("thead button").textContent, french ? "Date de paie" : "Pay date");
      assert.equal(find(".paycheck-toggle").getAttribute("aria-expanded"), "false");
      assert.equal(find(".paycheck-details"), null);
      await click("thead th:nth-child(5) button");
      assert.match(find(".paycheck-toggle").textContent, /0002/);
      await click("thead th:nth-child(5) button");
      assert.match(find(".paycheck-toggle").textContent, /0003/);
      const months = document.querySelectorAll(".paycheck-month");
      assert.equal(months.length, 12);
      assert.match(months[0].textContent, french ? /75,01/ : /75\.01/);
      assert.match(months[1].textContent, french ? /Aucune paie importée/ : /No imported paychecks/);
      await act(async () => {
        find("select").value = "2025";
        find("select").dispatchEvent(new window.Event("change", { bubbles: true }));
      });
      assert.match(find(".registered-amount").textContent, /0[.,]00/);
      assert.match(find(".registered-summary dl").textContent, french ? /Non disponible/ : /Not available/);
      assert.doesNotMatch(find(".registered-summary").textContent, /%/);
      assert.match(months[11].textContent, /0[.,]00/);
      await click(".paycheck-toggle");
      assert.equal(find(".paycheck-toggle").getAttribute("aria-expanded"), "true");
      assert.equal(find("tbody tr + .paycheck-details td").colSpan, 6);
      assert.equal(find("tbody tr:first-child dl"), null);
      await click(".paycheck-toggle");
      assert.equal(find(".paycheck-details"), null);
      await click(".paycheck-toggle");
      window.confirm = message => {
        assert.match(message, french ? /Supprimer le chèque 0001 du .*2025/ : /Delete cheque 0001 dated .*2025/);
        return false;
      };
      await click(".paycheck-details button");
      assert.deepEqual(removed, []);
      window.confirm = () => true;
      await click(".paycheck-details button");
      assert.deepEqual(removed, [1]);
      assert.equal(find("select").value, "2026");
      await click(".paycheck-toggle");
      await click(".paycheck-details button");
      await click(".paycheck-toggle");
      await click(".paycheck-details button");

      assert.equal(find("select"), null);
      assert.match(find("h2").textContent, french ? /Aucun historique/ : /No pay history/);
    } finally {
      await act(async () => root.unmount());
      await server.close();
      dom.window.close();
      delete globalThis.window;
      delete globalThis.document;
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    }
  });
}
