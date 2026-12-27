import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("Net worth history discards responses after leaving the screen", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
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
    server: { middlewareMode: true },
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
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
