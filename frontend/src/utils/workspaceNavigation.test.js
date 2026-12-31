import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act, createElement as element } from "react";
import { createRoot } from "react-dom/client";

for (const lang of ["en", "fr"]) {
  test(`Workspace menu closes on navigation and becomes a sidebar on desktop (${lang})`, async () => {
    const dom = new JSDOM(`<!doctype html><html lang="${lang}"><div id="root"></div></html>`, { url: "http://localhost/" });
    globalThis.window = dom.window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const media = new window.EventTarget();
    media.matches = true;
    window.matchMedia = () => media;
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; };
    const server = await createServer({
      configFile: false, server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true }, appType: "custom",
    });
    const root = createRoot(document.getElementById("root"));
    const find = selector => document.querySelector(selector);
    const click = selector => act(async () => { find(selector).click(); });
    try {
      const { WorkspaceNavigation } = await server.ssrLoadModule("/src/components/WorkspaceNavigation.jsx");
      const { ThemeProvider } = await server.ssrLoadModule("/src/ThemeContext.jsx");
      const render = viewPath => act(async () => root.render(element(ThemeProvider, null,
        element(WorkspaceNavigation, { viewPath }, element("nav", null, element("button", null, "Test"))))));
      await render("/");
      assert.equal(find(".menu-toggle").ariaLabel, lang === "fr" ? "Ouvrir le menu" : "Open menu");
      await click(".menu-toggle");
      assert.equal(find("dialog").open, true);
      await click("nav button");
      assert.equal(find("dialog").open, false);
      await click(".menu-toggle");
      await render("/settings");
      assert.equal(find("dialog").open, false);
      await act(async () => {
        media.matches = false;
        media.dispatchEvent(new window.Event("change"));
      });
      assert.equal(find("dialog"), null);
      assert.ok(find("aside nav button"));
    } finally {
      await act(async () => root.unmount());
      await server.close();
      window.close();
    }
  });
}
