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
    assert.match(document.body.textContent, /Repeated in upload/);
    await act(async () => document.querySelector('[data-status="duplicate"]').click());
    assert.equal(document.querySelectorAll("tbody tr").length, 1);
    assert.match(document.body.textContent, /1 duplicate will be skipped/);
    await act(async () => document.querySelector('[data-status="all"]').click());
    await remove();
    assert.equal(calls.at(-1).url, "/api/import/review/10/rows/1");
    assert.equal(calls.at(-1).method, "DELETE");
    assert.equal(commitButton().disabled, true);
    await act(async () => finishDelete({ deleted: 1, duplicate_reasons: { 2: "" } }));
    assert.equal(document.querySelectorAll('button[title="Remove row"]').length, 1);
    assert.doesNotMatch(document.body.textContent, /Repeated in upload/);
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

test("wizard previews parsed files and only writes after confirmation", async () => {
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
  const posts = [];
  let failCommit = false;
  const rows = Array.from({ length: 51 }, (_, index) => ({ description: `Sample Cafe ${index}`, amount: 0 }));
  globalThis.fetch = async (url, options = {}) => {
    const data = options.body;
    if (data) posts.push({ url, data });
    const preview = data?.get("preview_only") === "true";
    const failed = data && !preview && failCommit;
    return {
      ok: !failed, status: failed ? 409 : 200, headers: { get: () => "application/json" },
      json: async () => !data ? [] : preview ? { rows } : failed ? { error: "Conflict" } : { imported: 51 },
    };
  };
  const button = label => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === label);
  const click = label => act(async () => button(label).click());
  const upload = async (category, name = "synthetic.csv") => {
    const { ImportWizardView } = await server.ssrLoadModule("/src/views/ImportWizardView.jsx");
    await act(async () => root.render(React.createElement(ImportWizardView, {
      key: category, initialCategory: category, initialAccountLabel: "Sample account",
    })));
    await act(async () => {
      const input = document.querySelector("#import-files");
      Object.defineProperty(input, "files", { configurable: true, value: [new window.File(["Synthetic"], name)] });
      input.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(posts.at(-1).data.get("preview_only"), "true");
    assert.equal(posts.at(-1).data.has("overwrite_confirm"), false);
    assert.equal(document.querySelectorAll("tbody tr").length, 50);
    assert.match(document.body.textContent, /Sample Cafe 0/);
  };

  try {
    await upload("chequing");
    await click("Next");
    assert.match(document.body.textContent, /Sample Cafe 50/);
    await click("Cancel");
    assert.equal(posts.length, 1);
    assert.equal(document.querySelector("table"), null);
    await upload("chequing");
    failCommit = true;
    await click("Confirm import");
    assert.match(document.body.textContent, /Conflict/);
    assert.equal(posts.at(-1).data.get("account_label"), "Sample account");
    assert.equal(posts.at(-1).data.get("file"), posts.at(-2).data.get("file"));
    failCommit = false;
    await click("Confirm import");
    assert.match(document.body.textContent, /Imported 51/);
    for (const category of ["tfsa", "rrsp", "fhsa", "holdings"]) {
      await upload(category);
      assert.equal(button("Replace and import").disabled, true);
      await act(async () => document.querySelector('input[type="checkbox"]').click());
      await click("Replace and import");
      const { url, data } = posts.at(-1);
      assert.equal(url, posts.at(-2).url);
      assert.equal(data.has("preview_only"), false);
      if (category !== "holdings") {
        assert.equal(data.get("overwrite_mode"), "replace_all");
        assert.equal(data.get("overwrite_confirm"), "REPLACE");
      }
    }
    rows.forEach(row => { row.is_duplicate = true; row.duplicate_reason = "already_in_ledger"; });
    await upload("credit");
    assert.match(document.body.textContent, /Already imported/);
    assert.equal(button("Confirm import").disabled, true);
    await click("Cancel");
    rows.forEach(row => { row.is_duplicate = false; });
    rows[0].conflict_reason = "Synthetic conflict";
    await upload("paychecks", "sample.xlsx");
    assert.match(document.body.textContent, /Import blocked/);
    assert.equal(button("Confirm import").disabled, true);
    await click("Cancel");
    delete rows[0].conflict_reason;
    await upload("auto", "synthetic.xlsx");
    assert.equal(posts.at(-1).url, "/api/import/paychecks");
    await click("Confirm import");
    assert.equal(posts.at(-1).data.has("preview_only"), false);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
