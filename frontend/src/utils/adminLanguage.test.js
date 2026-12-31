import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act } from "react";

for (const [lang, phrase, wrong] of [["en-ca", "OVERWRITE", "REMPLACER"], ["fr", "REMPLACER", "OVERWRITE"]]) {
  test("database restore requires the displayed confirmation in " + lang, async () => {
    const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    document.cookie = "django_language=" + lang;
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(document.getElementById("root"));
    const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
      server: { middlewareMode: true }, appType: "custom" });
    try {
      const { api } = await server.ssrLoadModule("/src/api.js");
      api.admin.getUsers = async () => [{ id: 2, username: "Synthetic", is_active: true }];
      api.admin.getAuditLogs = async () => [{
        id: 1, action_type: "DATABASE_RESTORE", actor_username: "Overview",
        details: { file_name: "Overview.sqlite3", size_bytes: 512 },
      }];
      const writes = [];
      api.admin.importDatabase = async file => { writes.push(file); throw new Error("Mock restore"); };
      const { AdminUsersView } = await server.ssrLoadModule("/src/views/AdminUsersView.jsx");
      await act(async () => root.render(React.createElement(AdminUsersView, { currentUser: {} })));
      const remove = document.querySelector(".admin-actions .destructive");
      assert.equal(remove.getAttribute("aria-label"), lang === "fr" ? "Supprimer le compte de Synthetic" : "Delete account for Synthetic");
      remove.focus();
      await act(async () => remove.click());
      const dialog = document.querySelector("[role=dialog]");
      assert.equal(document.activeElement, dialog);
      assert.equal(dialog.querySelector("button[type=submit]").disabled, true);
      await act(async () => dialog.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      assert.equal(document.activeElement, remove);
      assert.equal(document.querySelector("[role=dialog]"), null);
      await act(async () => document.querySelectorAll(".tab-btn")[1].click());
      const log = document.querySelector("tbody").textContent;
      assert.ok(log.includes(lang === "fr" ? "Base de données restaurée" : "Database restored"));
      assert.ok(log.includes(lang === "fr" ? "Overview.sqlite3 (512 octets)" : "Overview.sqlite3 (512 bytes)"));
      assert.doesNotMatch(log, /DATABASE_RESTORE/);
      await act(async () => document.querySelectorAll(".tab-btn")[2].click());
      const file = new window.File(["sample"], "sample.sqlite3");
      const picker = document.querySelector("input[type=file]");
      Object.defineProperty(picker, "files", { value: [file] });
      await act(async () => { picker.dispatchEvent(new window.Event("change", { bubbles: true })); });
      await act(async () => document.querySelector("button.danger").click());
      const input = document.querySelector(".modal-dialog input");
      const submit = document.querySelector(".modal-dialog button[type=submit]");
      assert.equal(input.placeholder, phrase);
      assert.ok(document.querySelector(".modal-dialog").textContent.includes(phrase));
      for (const value of [wrong, phrase]) {
        await act(async () => {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value);
          input.dispatchEvent(new window.Event("input", { bubbles: true }));
        });
        assert.equal(submit.disabled, value !== phrase);
        await act(async () => submit.click());
        assert.deepEqual(writes, value === phrase ? [file] : []);
      }
      assert.equal(document.querySelector(".modal-dialog [role=alert]").textContent, "Mock restore");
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
