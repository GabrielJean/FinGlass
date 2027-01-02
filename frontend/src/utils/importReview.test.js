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
  let commitResult = { already_committed: true, inserted: 0 };
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method, body: options.body });
    if (url === "/api/import/review") return response(review);
    if (url === "/api/import/review/10/rows/1") {
      return new Promise((resolve) => {
        finishDelete = (body, status) => resolve(response(body, status));
      });
    }
    if (url === "/api/import/review/commit") return response(commitResult);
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
    assert.match(document.querySelector(".action-notice-info [role='status']").textContent, /This batch was already committed/);
    assert.equal(document.activeElement, document.querySelector("h1"));

    await importStatement();
    commitResult = { committed_rows: 0, skipped_duplicates: 2 };
    await act(async () => commitButton().click());
    assert.match(
      document.querySelector(".action-notice-info [role='status']").textContent,
      /No new transactions were added to the ACB ledger. Skipped 2 duplicates./,
    );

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
  let commitResult = { imported: 51 };
  let previewMetadata = {};
  const rows = Array.from({ length: 51 }, (_, index) => ({ description: `Sample Cafe ${index}`, amount: 0 }));
  globalThis.fetch = async (url, options = {}) => {
    const data = options.body;
    if (data) posts.push({ url, data });
    const preview = data?.get("preview_only") === "true";
    const failed = data && !preview && failCommit;
    return {
      ok: !failed, status: failed ? 409 : 200, headers: { get: () => "application/json" },
      json: async () => {
        if (!data) return [];
        if (url === "/api/import/review") return { batch_id: 10, rows };
        if (preview) return { rows, ...previewMetadata };
        return failed ? { error: "Conflict" } : commitResult;
      },
    };
  };
  const button = label => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === label);
  const click = label => act(async () => button(label).click());
  const selectCategory = async (category) => {
    const { ImportWizardView } = await server.ssrLoadModule("/src/views/ImportWizardView.jsx");
    await act(async () => root.render(React.createElement(ImportWizardView, {
      key: category, initialCategory: category, initialAccountLabel: "Sample account",
    })));
  };
  const selectFile = (name, contents) => act(async () => {
    const input = document.querySelector("#import-files");
    const file = new window.File([contents], name);
    file.text = async () => contents;
    file.slice = (start, end) => ({ text: async () => contents.slice(start, end) });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  let reveal;
  globalThis.IntersectionObserver = class {
    constructor(callback) { reveal = () => callback([{ isIntersecting: true }]); }
    observe(target) { assert.equal(target.tagName, "TR"); }
    disconnect() {}
  };
  const upload = async (category, name = "synthetic.csv", contents = "Synthetic") => {
    await selectCategory(category);
    await selectFile(name, contents);
    assert.equal(posts.at(-1).data.get("preview_only"), "true");
    assert.equal(posts.at(-1).data.has("overwrite_confirm"), false);
    assert.equal(document.querySelectorAll("tbody tr").length, 50);
    assert.ok(document.querySelector("tbody").textContent.includes(rows[0].cheque_number ?? rows[0].description));
  };

  try {
    await upload("chequing");
    await act(async () => reveal());
    assert.equal(document.querySelectorAll("tbody tr").length, 51);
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
    assert.match(document.querySelector(".action-notice-success [role='status']").textContent, /Imported 51 rows/);
    await upload("chequing");
    commitResult = { imported: 0, skipped: 51 };
    await click("Confirm import");
    assert.match(
      document.querySelector(".action-notice-info [role='status']").textContent,
      /No new rows were imported. Skipped 51 duplicates./,
    );
    commitResult = { imported: 51 };
    for (const category of ["tfsa", "rrsp", "fhsa", "holdings"]) {
      if (category !== "holdings") {
        await selectCategory(category);
        const selected = document.querySelector('.import-types [aria-pressed="true"]');
        assert.match(selected.textContent, /Registered accounts/);
        const guide = document.querySelector(".import-upload-panel");
        assert.deepEqual([...guide.querySelectorAll("select")].map(select => select.value), ["custom", category]);
        assert.match(guide.textContent, new RegExp(`Create your ${category.toUpperCase()} CSV by hand`));
        assert.equal(guide.querySelector("a[download]").download, `finglass-${category}-template.csv`);
      }
      await upload(category);
      assert.equal(button("Replace and import").disabled, true);
      await act(async () => document.querySelector('input[type="checkbox"]').click());
      if (category === "holdings") commitResult = { inserted: 50, updated: 1, imported: 51, overwritten: true };
      await click("Replace and import");
      const { url, data } = posts.at(-1);
      assert.equal(url, posts.at(-2).url);
      assert.equal(data.has("preview_only"), false);
      if (category !== "holdings") {
        assert.equal(data.get("overwrite_mode"), "replace_all");
        assert.equal(data.get("overwrite_confirm"), "REPLACE");
      } else {
        assert.match(
          document.querySelector(".action-notice-success [role='status']").textContent,
          /Replaced your holdings snapshot. Imported 50 positions. Applied 1 holdings update./,
        );
        commitResult = { imported: 51 };
      }
    }
    rows.forEach(row => { row.is_duplicate = true; row.duplicate_reason = "already_in_ledger"; });
    await upload("credit");
    assert.match(document.body.textContent, /Already recorded/);
    assert.equal(button("Confirm import").disabled, true);
    await click("Cancel");
    rows.forEach(row => { row.is_duplicate = false; });
    const originalRows = rows.slice();
    for (let index = 0; index < rows.length; index++) {
      rows[index] = {
        pay_date: "2026-01-02", cheque_number: "SAMPLE-" + index,
        location: "Worksheet 1, row " + (index + 2), net: 100, gross: 125, department: "Sample department",
      };
    }
    rows[50] = { ...rows[50], cheque_number: "SAMPLE-0", net: 105, conflict_reason: "Synthetic conflict" };
    await upload("paychecks", "sample.xlsx");
    assert.match(document.body.textContent, /Import blocked/);
    assert.equal(button("Confirm import").disabled, true);
    const beforeReview = posts.length;
    await act(async () => document.querySelector('[data-status="ready"]').click());
    const search = document.querySelector(".review-toolbar input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(search, "SAMPLE-1");
      search.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    assert.equal(document.querySelectorAll("tbody tr").length, 11);
    assert.equal(button("Confirm import").disabled, true);
    assert.equal(document.querySelector('[data-status="conflict"] b').textContent, "1");
    await click("Show conflict");
    assert.equal(search.value, "");
    assert.equal(document.activeElement, document.querySelector(".import-review .table-wrap"));
    assert.equal(document.querySelectorAll("tbody tr").length, 1);
    assert.match(document.querySelector("tbody").textContent, /Synthetic conflict/);
    assert.match(document.querySelector("tbody").textContent, /Worksheet 1, row 52/);
    await click("Details");
    assert.match(document.querySelector(".review-fields").textContent, /Sample department/);
    await click("Show all rows");
    assert.equal(document.querySelectorAll("tbody tr").length, 50);
    assert.equal(button("Confirm import").disabled, true);
    assert.equal(posts.length, beforeReview);
    await click("Cancel");
    rows.splice(0, rows.length, ...originalRows);
    await upload("auto", "synthetic.xlsx");
    assert.equal(posts.at(-1).url, "/api/import/paychecks");
    await click("Confirm import");
    assert.equal(posts.at(-1).data.has("preview_only"), false);

    const header = '\uFEFF"account_type","effective_date","activity_type","net_cash_amount","description"\r\n';
    const fhsa = '"FHSA",2025-01-01,Deposit,100,"Synthetic, memo with ""quotes""\r\nand a second line"\r\n';
    previewMetadata = {
      import_mode: "append", skipped_activity: 3, ignored_other_accounts: 2,
      unclassified_activity: 1, review_withdrawals: 1,
    };
    await upload("auto", "activities-export-synthetic.csv", header + fhsa);
    assert.equal(posts.at(-1).url, "/api/fhsa/import-csv");
    assert.equal(document.querySelector('input[type="checkbox"]'), null);
    assert.match(document.body.textContent, /Skipped 3 investment or other activity rows/);
    assert.match(document.body.textContent, /Review 1 unclassified money movement/);
    assert.match(document.body.textContent, /Skipped 2 rows from other account types/);
    assert.match(document.body.textContent, /Review and classify 1 FHSA withdrawal/);
    await click("Confirm import");
    assert.equal(posts.at(-1).data.get("overwrite_mode"), "append");
    assert.equal(posts.at(-1).data.has("overwrite_confirm"), false);

    const longRow = `Non-registered,2025-01-01,Buy,-20,"${"A".repeat(4096)}"\r\n`;
    const rrsp = "RRSP,2025-01-01,Deposit,100,Sample\r\n";
    rows[0].account_type = "FHSA";
    rows[1].account_type = "RRSP";
    await selectFile("activities-export-synthetic.csv", header + longRow + fhsa + rrsp);
    assert.equal(posts.at(-1).url, "/api/import/wealthsimple-registered");
    assert.match(document.querySelector("tbody").textContent, /FHSA/);
    assert.match(document.querySelector("tbody").textContent, /RRSP/);
    assert.match(document.body.textContent, /Choose Capital gains & ACB separately/);
    await click("Confirm import");
    assert.equal(posts.at(-1).url, "/api/import/wealthsimple-registered");
    assert.equal(posts.at(-1).data.get("overwrite_mode"), "append");
    assert.equal(posts.at(-1).data.has("overwrite_confirm"), false);

    await selectCategory("registered-wealthsimple");
    assert.match(document.body.textContent, /Upload the original CSV/);
    assert.match(document.body.textContent, /Download CSV/);
    const changeOption = (index, value) => act(async () => {
      const select = document.querySelectorAll(".import-upload-options select")[index];
      select.value = value;
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    await changeOption(0, "custom");
    assert.match(document.body.textContent, /Create your TFSA CSV by hand/);
    await changeOption(1, "fhsa");
    assert.match(document.body.textContent, /Create your FHSA CSV by hand/);
    await changeOption(0, "wealthsimple");
    assert.match(document.body.textContent, /Upload the original CSV/);

    await selectCategory("auto");
    await selectFile("activities-export-synthetic.csv", header + longRow);
    assert.equal(posts.at(-1).url, "/api/import/review");
  } finally {
    delete globalThis.IntersectionObserver;
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
