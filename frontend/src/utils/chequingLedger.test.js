import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

for (const lang of ["en", "fr"]) {
  test(`Chequing ledger distinguishes debits and refunds in ${lang}`, async () => {
    const dom = new JSDOM(`<html lang="${lang}"></html>`, { url: "http://localhost/" });
    globalThis.document = dom.window.document;
    const server = await createServer({
      configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom",
    });
    try {
      const { ChequingLedger } = await server.ssrLoadModule("/src/components/ChequingLedger.jsx");
      const payment = { id: 1, description: "Sample Cafe", transaction_date: "2026-06-30",
        category: "Dining", account_label: "Sample Cash", amount: -14.25 };
      const ledger = JSDOM.fragment(renderToStaticMarkup(React.createElement(ChequingLedger, {
        rows: [payment, { ...payment, id: 2, amount: 14.25 }, { ...payment, id: 3, currency: "USD" }],
        selectedIds: new Set([1]), onSelect() {}, onSelectAll() {},
      })));
      const [debit, refund, usd] = ledger.querySelectorAll("tbody tr");
      assert.equal(debit.querySelector("input").checked, true);
      assert.match(debit.querySelector("button").getAttribute("aria-label"), lang === "fr" ? /^Consulter Sample Cafe/ : /^View Sample Cafe/);
      assert.equal(debit.querySelector(".num").textContent, lang === "fr" ? "-14,25 $" : "-$14.25");
      assert.equal(refund.querySelector(".num").textContent, lang === "fr" ? "+14,25 $" : "+$14.25");
      assert.match(usd.querySelector(".num").textContent, /USD$/);
      assert.equal(debit.querySelector(".ledger-account").textContent, "Sample Cash");
    } finally {
      await server.close();
      dom.window.close();
      delete globalThis.document;
    }
  });
}
