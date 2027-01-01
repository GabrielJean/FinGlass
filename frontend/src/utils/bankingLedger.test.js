import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

for (const lang of ["en", "fr"]) {
  test(`Banking ledgers distinguish charges, payments and refunds in ${lang}`, async () => {
    const dom = new JSDOM(`<html lang="${lang}"></html>`, { url: "http://localhost/" });
    globalThis.document = dom.window.document;
    const server = await createServer({
      configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom",
    });
    try {
      const { BankingLedger } = await server.ssrLoadModule("/src/components/BankingLedger.jsx");
      const payment = { id: 1, description: "Sample Cafe", transaction_date: "2026-06-30",
        category: "Dining", account_label: "Sample Cash", amount: -14.25 };
      const ledger = JSDOM.fragment(renderToStaticMarkup(React.createElement(BankingLedger, {
        rows: [payment, { ...payment, id: 2, amount: 14.25 }, { ...payment, id: 3, currency: "USD" }],
        sort: { index: 0, descending: true }, selectedIds: new Set([1]), onSelect() {}, onSelectAll() {},
      })));
      assert.equal(ledger.querySelectorAll("thead button").length, 5);
      assert.equal(ledger.querySelector("th:nth-child(2)").getAttribute("aria-sort"), "descending");
      const [debit, refund, usd] = ledger.querySelectorAll("tbody tr");
      assert.equal(debit.querySelector("input").checked, true);
      assert.match(debit.querySelector("button").getAttribute("aria-label"), lang === "fr" ? /^Consulter Sample Cafe/ : /^View Sample Cafe/);
      assert.equal(debit.querySelector(".num").textContent, lang === "fr" ? "-14,25 $" : "-$14.25");
      assert.equal(refund.querySelector(".num").textContent, lang === "fr" ? "+14,25 $" : "+$14.25");
      assert.match(usd.querySelector(".num").textContent, /USD$/);
      assert.equal(debit.querySelector(".ledger-account").textContent, "Sample Cash");

      const card = { id: 1, merchant_name: "Sample Cafe", transaction_date: "2026-06-30",
        merchant_category: "Dining", card_label: "Sample Card", amount: 14.25, activity_type: "Purchase" };
      const cards = JSDOM.fragment(renderToStaticMarkup(React.createElement(BankingLedger, {
        card: true, rows: [card, { ...card, id: 2, amount: -14.25, activity_type: "Refund" },
          { ...card, id: 3, amount: -20, activity_type: "Payment" }],
        sort: { index: 0, descending: true }, selectedIds: new Set(), onSelect() {}, onSelectAll() {},
      })));
      const [charge, credit, paid] = cards.querySelectorAll("tbody tr");
      assert.equal(charge.querySelector(".num").textContent, lang === "fr" ? "14,25 $" : "$14.25");
      assert.equal(credit.querySelector(".num").textContent, lang === "fr" ? "-14,25 $" : "-$14.25");
      assert.match(credit.querySelector(".ledger-account").textContent, lang === "fr" ? /Remboursement/ : /Refund/);
      assert.match(paid.querySelector(".ledger-account").textContent, lang === "fr" ? /Paiement/ : /Payment/);
      assert.equal(paid.querySelector(".ledger-name button").textContent, "Sample Cafe");
    } finally {
      await server.close();
      dom.window.close();
      delete globalThis.document;
    }
  });
}
