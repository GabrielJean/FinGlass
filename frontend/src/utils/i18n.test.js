import test from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { parse } from "@babel/parser";
import { createServer } from "vite";
import { JSDOM } from "jsdom";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { feedbackTemplates } from "../feedbackTemplates.js";
import english from "../en-CA.json" with { type: "json" };
import { translate, translateFeedback } from "../i18n.js";
import french from "../fr-CA.json" with { type: "json" };

test("English and French catalogs cover the same keys and parameters", () => {
  assert.deepEqual(Object.keys(english).sort(), Object.keys(french).sort());
  const params = text => (text.match(/\{\w+\}/g) || []).sort();
  for (const [key, message] of Object.entries(english)) {
    assert.ok(message.trim() && french[key].trim(), key);
    assert.deepEqual(params(message), params(french[key]), key);
    assert.deepEqual(params(message), params(key), key);
  }
});

test("English uses the English catalog for controls and server feedback", () => {
  assert.equal(translate("language.selector"), "Language");
  assert.equal(translate("language.french"), "Français");
  assert.equal(translateFeedback("This transaction exceeds FHSA room by $1,245.67."),
    "This transaction exceeds FHSA room by $1,245.67.");
});

test("every literal message is in both catalogs", () => {
  for (const file of globSync("src/**/*.{js,jsx}")) {
    if (file.endsWith(".test.js")) continue;
    const tree = parse(readFileSync(file, "utf8"), { sourceType: "module", plugins: ["jsx"] });
    function check(node) {
      if (!node || typeof node !== "object") return;
      if (node.type === "CallExpression" && node.callee.name === "translate" && node.arguments[0]?.type === "StringLiteral") {
        const key = node.arguments[0].value;
        assert.ok(french[key]?.trim(), file + " — " + key);
        assert.ok(english[key]?.trim(), file + " — " + key);
      }
      if (node.type === "JSXAttribute" && ["title", "aria-label", "placeholder", "alt", "label", "hint", "subtitle", "emptyMessage"].includes(node.name.name)
        && node.value?.type === "StringLiteral" && /[a-zA-Z]/.test(node.value.value)) {
        assert.fail(file + " — " + node.value.value);
      }
      if (node.type === "JSXText" && /[a-zA-Z]/.test(node.value)) {
        assert.match(node.value.trim(), /^(Fin|Glass|v|Deposit|Withdrawal|Transfer|OpeningBalance|AnnualLimit|amount|year|YYYY-MM-DD|SYMBOL-T3-2025.pdf)$/, file + " — " + node.value);
      }
      for (const key of Object.keys(node)) if (key !== "loc") check(node[key]);
    }
    check(tree.program);
  }
});

test("French login, import status, and money preserve source data", async () => {
  const dom = new JSDOM("<html lang='en'>", { url: "http://localhost/" });
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  document.cookie = "django_language=fr";
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true }, appType: "custom" });
  try {
    const { AuthView } = await server.ssrLoadModule("/src/views/AuthView.jsx");
    const { ImportPreview } = await server.ssrLoadModule("/src/components/ImportPreview.jsx");
    const { formatMoney, formatPercent, formatCompactMoney, transactionNotice } = await server.ssrLoadModule("/src/utils/formatters.js");
    const { localizeMessages, formatFixed, translate } = await server.ssrLoadModule("/src/i18n.js");
    assert.equal(translate("language.selector"), "Langue");
    const feedback = error => localizeMessages({ error }).error;
    const sample = {
      money: "1,025.60", count: "12", sheet: "2", row: "2", year: "2024", last: "2025",
      other: "2026", date: "2025-02-14", end: "2025-06-01", account: "RRSP", bank: "credit card",
    };
    for (const template of feedbackTemplates) {
      const text = template.replace(/\{(\w+)\}/g, (_, field) => sample[field] ?? "Sample");
      assert.notEqual(feedback(text), text, template);
      assert.doesNotMatch(feedback(text), /\{\w+\}/, template);
    }
    const { bankCategoryLabel, bankCategories } = await server.ssrLoadModule("/src/utils/bankCategories.js");
    for (const category of bankCategories) assert.ok(french[category], category);
    assert.equal(bankCategoryLabel("Groceries"), "Épicerie");
    assert.equal(bankCategoryLabel("Overview"), "Overview");
    assert.equal(feedback("This transaction exceeds FHSA room by $1,245.67.").replace(/\s/g, " "),
      "Cette opération dépasserait vos droits de participation au CELIAPP de 1 245,67 $.");
    assert.equal(feedback("File 2: Worksheet 1, row 4: invalid Pay Date."),
      "Fichier 2 : Feuille 1, ligne 4 : valeur invalide dans la colonne « Pay Date ».");
    assert.equal(feedback("Invalid backup: Missing required headers in Overview.csv"),
      "Sauvegarde non valide : Des en-têtes obligatoires manquent dans le fichier « Overview.csv ».");
    assert.match(feedback("Annualized gross pay from 5 months with paycheck activity, 2025-01-01 to 2025-05-31."),
      /5 mois, du 1er janvier 2025 au 31 mai 2025/);
    assert.equal(feedback("SAMPLE.TO: No quote returned for SAMPLE.TO"), "SAMPLE.TO : Aucun cours disponible pour SAMPLE.TO.");
    assert.equal(feedback("This deposit would leave an estimated TFSA excess of $45.50 on its recorded date.").includes("45,50"), true);
    assert.match(translate("Couldn’t reset tips. Try again."), /^Impossible de réinitialiser/);
    assert.equal(translate("OVERWRITE"), "REMPLACER");
    assert.equal(translate("Reset the password for {username}.", { username: "Overview" }),
      "Le mot de passe de « Overview » a été réinitialisé.");
    assert.match(renderToStaticMarkup(React.createElement(AuthView, { hasUsers: true })), /Se connecter/);
    assert.equal(document.documentElement.lang, "fr-CA");
    assert.equal(formatMoney(-1234.5, "USD").replace(/\s/g, " "), "-1 234,50 $ US");
    assert.equal(formatPercent(12.5), "+12,50\u00a0%");
    assert.equal(formatCompactMoney(-1250000).replace(/\s/g, " "), "-1,3 M $");
    assert.match(formatMoney(1234.5), /234,50\s*\$/);
    assert.match(formatFixed(2.125, 4, true), /2,1250\s*\$/);
    assert.equal(localizeMessages({ error: "File 3: malformed CSV" }).error, "Fichier 3 : format CSV incorrect");
    assert.equal(transactionNotice("hidden", 1), "1 opération masquée.");
    assert.equal(transactionNotice("updated", 2), "2 opérations mises à jour.");
    assert.equal(localizeMessages({ error: "File 2, Row 4: amount must be > 0" }).error,
      "Fichier 2 : Ligne 4 : Le montant doit être supérieur à 0.");
    const error = "Failed to parse import file 'Overview.csv': Row 7: invalid amount 'Deposit'";
    assert.equal(localizeMessages({ error }).error,
      "Impossible de lire le fichier « Overview.csv » : Ligne 7 : Valeur invalide dans la colonne « amount » : « Deposit ».");
    const { FhsaOverviewCard } = await server.ssrLoadModule("/src/views/OverviewView.jsx");
    const renderCard = uncertain => renderToStaticMarkup(React.createElement(FhsaOverviewCard, {
      summary: { room_calculation_uncertain: uncertain },
    }));
    assert.match(renderCard(true), /Droits à vérifier/);
    assert.doesNotMatch(renderCard(false), /Droits à vérifier/);
    const { describeExcludedPositions } = await server.ssrLoadModule("/src/utils/holdingValuation.js");
    assert.match(describeExcludedPositions(1), /Une position en devise étrangère/);
    assert.match(describeExcludedPositions(2), /2 positions en devises étrangères/);
    const { RetirementMonteCarlo } = await server.ssrLoadModule("/src/components/retirement/RetirementMonteCarlo.jsx");
    const monte_carlo = {
      successful_trials: 755, total_trials: 1000, probability_of_success: 75.5,
      historical_replays: [{ label: "Global financial crisis (2008–2010)", years_replayed: 3, success: true }],
    };
    const results = renderToStaticMarkup(React.createElement(RetirementMonteCarlo, {
      simulation: { result: { monte_carlo } }, cashReserveYears: 1,
    }));
    assert.match(results, /75,5\s%/);
    assert.match(results, /Crise financière mondiale/);
    assert.match(results, /réserve cible de 1 an de dépenses/);
    assert.match(results, /Période simulée de 3 ans/);
    const preview = { type: { id: "tfsa", label: "CELI" }, files: [{ name: "test.csv" }],
      rows: [{ description: "Overview", contribution_type: "Deposit", is_duplicate: true }] };
    const markup = renderToStaticMarkup(React.createElement(ImportPreview, { preview }));
    assert.match(markup, /Doublons <b>1/);
    assert.match(markup, /Dépôt/);
    assert.match(markup, /1 doublon sera ignoré/);
    const renderReview = overrides => renderToStaticMarkup(React.createElement(ImportPreview, {
      preview: { ...preview, ...overrides },
    }));
    const banking = renderReview({ rows: [{ merchant_name: "Overview", merchant_category: "Dining",
      posted_date: "2025-02-14", merchant_city: "Sample", status: "Pending" }] });
    assert.match(banking, /Restaurants/);
    assert.match(banking, /14 févr. 2025/);
    assert.match(banking, /Ville du commerçant/);
    assert.match(banking, /En attente/);
    assert.match(banking, /Overview/);
    const blocked = renderReview({ rows: [{ conflict_reason: "Conflit de test" }, { amount: 25 }] });
    assert.match(blocked, /Réglez le conflit/);
    assert.match(blocked, /Afficher le conflit/);
    assert.match(blocked, /Aucune ligne ne peut être importée/);
    const replacement = renderReview({ importMode: "replace_all" });
    assert.match(replacement, /remplacera tous mes comptes de type CELI/);
    assert.match(replacement, /Les données absentes du fichier seront perdues/);
    const append = renderReview({ importMode: "append", reviewWithdrawals: 2, unclassifiedActivity: 1 });
    assert.match(append, /classez les 2 retraits/);
    assert.match(append, /1 mouvement de fonds non classé/);
    assert.doesNotMatch(append, /seront perdues/);
    assert.match(markup, /Overview/);
    assert.equal(preview.rows[0].contribution_type, "Deposit");
    assert.deepEqual(localizeMessages({ error: "Invalid username or password", account_name: "Overview" }),
      { error: "Nom d’utilisateur ou mot de passe incorrect", account_name: "Overview" });
  } finally {
    await server.close();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
  }
});

test("translations preserve all digits in financial examples and limits", () => {
  for (const [english, translated] of Object.entries(french)) {
    assert.equal(translated.replace(/\D/g, ""), english.replace(/\D/g, ""), english);
  }
});

test("French import messages preserve file sizes and provider names", () => {
  for (const [english, translated] of Object.entries(french)) {
    if (/\bWealthsimple\b/i.test(english)) assert.match(translated, /\bWealthsimple\b/i, english);
    if (/\bMiB\b/.test(english)) assert.match(translated, /\bMio\b/, english);
  }
});

test("dynamic server feedback has matching French placeholders", () => {
  const fields = text => text.match(/\{\w+\}/g)?.sort();
  for (const message of feedbackTemplates) {
    assert.ok(french[message], message);
    assert.deepEqual(fields(french[message]), fields(message), message);
  }
});
