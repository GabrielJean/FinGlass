import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

for (const lang of ["en", "fr"]) {
  test(`First login keeps setup details separate from tool selection (${lang})`, async () => {
    const dom = new JSDOM(`<!doctype html><html lang="${lang}"><body><div id="root"></div></body></html>`, {
      url: "http://localhost/",
    });
    globalThis.window = dom.window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; };
    const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
    const root = createRoot(document.getElementById("root"));
    const find = selector => document.querySelector(selector);
    const click = selector => act(async () => { find(selector).click(); });
    const features = { imports: false, net_worth: true };
    const saves = [];
    try {
      const { AuthView } = await server.ssrLoadModule("/src/views/AuthView.jsx");
      await act(async () => root.render(React.createElement(AuthView, { hasUsers: true })));
      assert.equal(find("h1").textContent, lang === "fr" ? "Connexion à FinGlass" : "Sign in to FinGlass");
      assert.ok(find("input[autocomplete=current-password]"));
      await click(".auth-card .link");
      assert.equal(document.querySelectorAll("input[autocomplete=new-password]").length, 2);

      const { FeatureSetupDialog } = await server.ssrLoadModule("/src/components/FeatureSetupDialog.jsx");
      await act(async () => root.render(React.createElement(FeatureSetupDialog, {
        features, onComplete: selection => {
          saves.push(selection);
          if (saves.length === 1) throw new Error();
        },
      })));
      assert.equal(find("h2").textContent, lang === "fr" ? "Choisissez vos outils" : "Choose your tools");
      assert.equal(find("#tool-imports").parentElement.querySelector("input").checked, true);
      assert.equal(document.querySelectorAll(".feature-setup-option input:checked").length, 1);
      assert.equal(find("#description-imports b"), null);
      await click(".feature-setup-toolbar input");
      assert.ok(find("#description-imports b"));
      await click(".feature-setup-toolbar button");
      assert.equal(document.querySelectorAll(".feature-setup-option input:not(:checked)").length, 0);
      await click(".feature-setup-toolbar button");
      await click("#tool-tfsa_tracker");
      await click("button.secondary");
      assert.deepEqual(saves[0], features);
      assert.ok(find("[role=alert]"));
      await click("button[type=submit]");
      assert.deepEqual(Object.keys(saves[1]).filter(key => saves[1][key]), ["tfsa_tracker"]);

      const { SettingsView } = await server.ssrLoadModule("/src/views/SettingsView.jsx");
      const { api } = await server.ssrLoadModule("/src/api.js");
      api.settings.updateFeatures = async changes => ({ features: { ...saves[1], ...changes } });
      await act(async () => root.render(React.createElement(SettingsView, {
        features: saves[1], onFeaturesChanged: updated => saves.push(updated),
      })));
      const toggle = find('input[aria-labelledby="setting-tfsa_tracker"]');
      assert.ok(toggle.checked);
      assert.equal(toggle.closest("fieldset").querySelector("legend").textContent, lang === "fr" ? "Comptes enregistrés" : "Registered accounts");
      await act(async () => toggle.click());
      assert.equal(saves[2].tfsa_tracker, false);
      assert.match(document.body.textContent, lang === "fr" ? /Préférences enregistrées/ : /Feature preferences saved/);
    } finally {
      await act(async () => root.unmount());
      await server.close();
      window.close();
    }
  });
}
