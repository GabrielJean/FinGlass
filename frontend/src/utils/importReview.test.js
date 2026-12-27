import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("the import wizard removes rows by batch and waits for deletion before committing", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.FormData = dom.window.FormData;
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  const { default: React, act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const server = await createServer({
    configFile: false, server: { middlewareMode: true }, appType: "custom", logLevel: "silent",
  });
  const root = createRoot(document.getElementById("root"));
  const calls = [];
  const trade = {
    trade_date: "2025-01-10", security: "TEST.TO", transaction_type: "Buy",
    shares: 1, amount: 100, amount_per_share: 100, commission: 0,
  };
  const review = {
    batch_id: 10, rows: [
      { ...trade, id: 1, is_duplicate: false },
      { ...trade, id: 2, is_duplicate: true, duplicate_reason: "duplicate_in_upload" },
    ],
  };
  const response = (body, status = 200) => ({
    ok: status === 200, status, headers: { get: () => "application/json" }, json: async () => body,
  });
  let finishDelete;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method, body: options.body });
    if (url === "/api/import/review") return response(review);
    if (url === "/api/import/review/10/rows/1") {
      return new Promise((resolve) => {
        finishDelete = (body, status) => resolve(response(body, status));
      });
    }
    if (url === "/api/import/review/commit") return response({ already_committed: true, inserted: 0 });
    return response([]);
  };

  const importStatement = () => act(async () => {
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, "files", { configurable: true, value: [new window.File(["Synthetic"], "synthetic.csv")] });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  const remove = () => act(async () => document.querySelector('button[title="Remove row"]').click());
  const commitButton = () => [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Commit to Ledger");

  try {
    const { ImportWizardView } = await server.ssrLoadModule("/src/views/ImportWizardView.jsx");
    await act(async () => root.render(React.createElement(ImportWizardView, { initialCategory: "acb" })));
    await importStatement();
    await remove();
    assert.equal(calls.at(-1).url, "/api/import/review/10/rows/1");
    assert.equal(calls.at(-1).method, "DELETE");
    assert.equal(commitButton().disabled, true);
    await act(async () => finishDelete({ deleted: 1 }));
    assert.equal(document.querySelectorAll('button[title="Remove row"]').length, 1);
    assert.equal(commitButton().disabled, false);
    await act(async () => commitButton().click());
    assert.deepEqual(JSON.parse(calls.at(-1).body), { batch_id: 10 });
    assert.match(document.body.textContent, /This batch was already committed/);

    await importStatement();
    await remove();
    await act(async () => finishDelete({ error: "This import review is read-only" }, 409));
    assert.equal(commitButton(), undefined);
    assert.match(document.body.textContent, /This import review is read-only/);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
