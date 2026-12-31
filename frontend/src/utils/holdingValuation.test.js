import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("Holdings displays native prices and excludes foreign values from its CAD total", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });

  const React = (await import("react")).default;
  const { act } = React;
  const { createRoot } = await import("react-dom/client");
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    ssr: { noExternal: ["react-chartjs-2"] },
    plugins: [{
      name: "stub-chart-canvas",
      enforce: "pre",
      resolveId: (id) => id === "react-chartjs-2" ? "\0chart-test" : null,
      load: (id) => id === "\0chart-test" ? "export const Bar = () => null, Doughnut = () => null;" : null,
    }],
  });
  const root = createRoot(document.getElementById("root"));
  const common = { as_of: "2025-01-10", account_name: "Synthetic account", quantity: 2, book_value_cad: 200 };
  const usd = {
    ...common, id: 1, symbol: "SYNUS", market_price: 100, market_price_currency: "USD",
    market_value: 275, market_value_currency: "CAD",
  };
  const gbp = {
    ...common, id: 2, symbol: "SYNLSE", market_price: 150, market_price_currency: "GBP",
    market_value: 300, market_value_currency: "GBP",
  };
  const zero = {
    ...common, id: 3, symbol: "SYNZERO", account_name: "Sample cash", book_value_cad: 0,
    market_value: 0, market_value_currency: "CAD",
  };
  let update;
  globalThis.fetch = async (url, options) => {
    if (options.method === "PUT") {
      assert.equal(url, "/api/holdings/1");
      update = JSON.parse(options.body);
    } else {
      assert.equal(url, "/api/holdings");
    }
    return {
      ok: true,
      headers: { get: () => "application/json" },
      json: async () => ({ rows: [usd, gbp, zero] }),
    };
  };

  try {
    const { HoldingsView } = await server.ssrLoadModule("/src/views/HoldingsView.jsx");
    const { ThemeProvider } = await server.ssrLoadModule("/src/ThemeContext.jsx");
    await act(async () => root.render(React.createElement(ThemeProvider, null, React.createElement(HoldingsView))));
    assert.equal(document.querySelector(".kpi-val").textContent, "$275.00");
    assert.match(document.body.textContent, /CAD totals exclude one position in another currency/);
    assert.equal(document.querySelector("time").dateTime, common.as_of);
    assert.match(document.querySelector(".holdings-ranks").textContent, /SYNUS/);
    assert.doesNotMatch(document.querySelector(".holdings-ranks").textContent, /SYNLSE/);
    await act(async () => document.querySelector(".portfolio-summary button").click());
    assert.equal(document.querySelectorAll("tbody tr").length, 1);
    assert.match(document.querySelector("tbody").textContent, /SYNLSE/);
    assert.equal(document.activeElement, document.querySelector(".holdings-heading h2"));
    await act(async () => document.querySelector(".holdings-heading button").click());
    const select = document.querySelector(".holdings-filters select");
    await act(async () => {
      select.selectedIndex = 2;
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(document.querySelector(".kpi-val").textContent, "$0.00");
    assert.match(document.querySelector(".portfolio-basis").textContent, /Unavailable/);
    assert.doesNotMatch(document.querySelector(".holdings-ranks").textContent, /SYNUS/);
    await act(async () => document.querySelector(".holdings-filters button").click());
    const search = document.querySelector(".holdings-filters input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(search, "synlse");
      search.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    assert.equal(document.querySelector(".kpi-val").textContent, "Unavailable");
    assert.equal(document.querySelector(".holdings-ranks"), null);
    await act(async () => document.querySelector(".holdings-filters button").click());
    const rows = [...document.querySelectorAll("tbody tr")];
    const usdRow = rows.find((row) => row.textContent.includes("SYNUS"));
    assert.match(usdRow.textContent, /100\.00 USD/);
    const gbpRow = rows.find((row) => row.textContent.includes("SYNLSE"));
    assert.match(gbpRow.textContent, /300\.00 GBP/);
    assert.match(gbpRow.textContent, /No CAD valuation/);

    await act(async () => usdRow.querySelector('[title="Edit Position"]').click());
    const form = document.querySelector(".modal-dialog form");
    await act(async () => form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
    assert.deepEqual(
      [update.market_price, update.market_price_currency, update.market_value, update.market_value_currency],
      [100, "USD", "275.00", "CAD"],
    );
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
