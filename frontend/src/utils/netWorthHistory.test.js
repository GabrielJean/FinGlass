import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

for (const lang of ["en", "fr"]) test(`Net worth history, date comparisons and snapshot actions in ${lang}`, async () => {
  const french = lang === "fr";
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
  dom.window.document.documentElement.lang = lang;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const React = (await import("react")).default;
  const { act } = React;
  const { createRoot } = await import("react-dom/client");
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
    logLevel: "silent",
    ssr: { noExternal: ["react-chartjs-2"] },
    plugins: [{
      name: "stub-net-worth-chart",
      enforce: "pre",
      resolveId: (id) => id === "react-chartjs-2" ? "\0net-worth-chart" : null,
      load: (id) => id === "\0net-worth-chart" ? "export function Line() { return null; }" : null,
    }],
  });
  const root = createRoot(document.getElementById("root"));
  const pending = [];
  globalThis.fetch = (url, { signal, cache }) => new Promise((resolve) => {
    assert.equal(url, "/api/net-worth");
    assert.equal(cache, "no-store");
    pending.push({ signal, resolve });
  });
  const respond = (request, note) => act(async () => request.resolve({
    ok: true,
    headers: { get: () => "application/json" },
    json: async () => [{ id: 1, entry_date: "2026-01-10", amount: 100, note }],
  }));

  try {
    const { NetWorthView } = await server.ssrLoadModule("/src/views/NetWorthView.jsx");
    const { ThemeProvider } = await server.ssrLoadModule("/src/ThemeContext.jsx");
    const screen = () => React.createElement(ThemeProvider, null, React.createElement(NetWorthView));
    await act(async () => root.render(screen()));
    await act(async () => root.render(null));
    assert.equal(pending[0].signal.aborted, true);
    await act(async () => root.render(screen()));
    await respond(pending[1], "Synthetic current snapshot");
    await respond(pending[0], "Synthetic stale snapshot");
    assert.match(document.body.textContent, /Synthetic current snapshot/);
    assert.doesNotMatch(document.body.textContent, /Synthetic stale snapshot/);
    const find = selector => document.querySelector(selector);
    const click = selector => act(async () => find(selector).click());
    assert.equal(find(".registered-summary dl"), null);
    assert.match(find(".registered-summary").textContent, french ? /autre bilan/ : /another snapshot/);
    const { api } = await server.ssrLoadModule("/src/api.js");
    const items = [
      { id: 2, entry_date: "2026-03-02", amount: 12.34, note: "Sample" },
      { id: 1, entry_date: "2026-01-01", amount: 0, note: "" },
    ];
    api.netWorth.getHistory = async () => items;
    async function compare(prior, latest) {
      items[0].amount = latest;
      items[1].amount = prior;
      await act(async () => root.render(null));
      await act(async () => root.render(screen()));
      return find(".registered-summary");
    }
    for (const prior of [0, -25]) {
      const summary = await compare(prior, 12.34);
      assert.match(summary.textContent, french ? /nul ou négatif/ : /zero or negative/);
      assert.doesNotMatch(summary.textContent, /%/);
      assert.match(summary.querySelectorAll("dd")[1].textContent,
        prior === 0 ? /12[.,]34/ : /37[.,]34/);
    }
    const rounded = await compare(-1.005, 0);
    assert.match(rounded.querySelectorAll("dd")[1].textContent, /1[.,]01/);
    const subCent = await compare(0.000001, 1);
    assert.doesNotMatch(subCent.textContent, /%/);
    const same = await compare(12.34, 12.34);
    assert.match(same.textContent, french ? /0,00\s%/ : /0\.00%/);
    assert.equal(same.querySelector(".text-positive"), null);
    const loss = await compare(100, 75);
    assert.match(loss.textContent, french ? /-25,00\s%/ : /-25\.00%/);
    assert.equal(find("tbody time").dateTime, "2026-03-02");
    const missing = await compare(null, 10);
    assert.match(missing.textContent, french ? /Non disponible/ : /Not available/);
    assert.doesNotMatch(missing.textContent, /%/);

    const record = find(".top-bar button");
    record.focus();
    await click(".top-bar button");
    globalThis.fetch = async () => ({
      ok: false, status: 400, headers: { get: () => "application/json" },
      json: async () => ({ error: "A net worth snapshot already exists for that date" }),
    });
    await act(async () => find("form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })));
    assert.match(find("[role=dialog] [role=alert]").textContent, french ? /Un bilan existe déjà/ : /already exists/);
    await act(async () => find("form").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    assert.equal(document.activeElement, record);
    let deleted;
    api.netWorth.deleteEntry = async id => { deleted = id; items.shift(); };
    window.confirm = message => {
      assert.match(message, french ? /Supprimer le bilan/ : /Delete the snapshot/);
      assert.match(message, /10[.,]00/);
      return false;
    };
    await click("tbody button");
    assert.equal(deleted, undefined);
    window.confirm = () => true;
    await click("tbody button");
    assert.equal(deleted, 2);
    assert.equal(find(".registered-summary dl"), null);
    await click("tbody button");
    assert.equal(find(".registered-summary"), null);
    assert.equal(find("table"), null);
    assert.match(find("h2").textContent, french ? /Aucun bilan/ : /No net worth snapshots/);
    api.netWorth.getHistory = async () => { throw new Error("Offline"); };
    await act(async () => root.render(null));
    await act(async () => root.render(screen()));
    assert.equal(find("[role=alert] button").textContent, french ? "Réessayer" : "Try again");
    let intersect;
    globalThis.IntersectionObserver = class {
      constructor(callback) { intersect = visible => callback([{ isIntersecting: visible }]); }
      observe(target) { assert.equal(target, find("tbody tr:last-child")); }
      disconnect() {}
    };
    api.netWorth.getHistory = async () => Array.from({ length: 105 }, (_, index) => ({
      id: index + 1, entry_date: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
      amount: index + 1, note: "Sample",
    }));
    await click("[role=alert] button");
    assert.equal(find("[role=alert]"), null);
    const rowCount = () => document.querySelectorAll(".table-wrap tbody tr").length;
    assert.equal(rowCount(), 50);
    await act(async () => intersect(false));
    assert.equal(rowCount(), 50);
    const firstBatch = intersect;
    await act(async () => firstBatch(true));
    assert.equal(rowCount(), 100);
    await act(async () => firstBatch(true));
    assert.equal(rowCount(), 100);
    await act(async () => intersect(true));
    assert.equal(rowCount(), 105);
  } finally {
    delete globalThis.IntersectionObserver;
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
