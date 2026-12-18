import assert from "node:assert/strict";
import { test } from "node:test";
import { getImportParams, getImportPath } from "./importNavigation.js";

test("each import entry point survives a reload or browser history navigation", () => {
  const destinations = ["auto", "holdings", "acb", "chequing", "credit", "paychecks", "tfsa", "rrsp", "fhsa"];
  for (const category of destinations) {
    const path = getImportPath({ category });
    assert.equal(path, category === "auto" ? "/import" : `/import?category=${category}`);
    assert.deepEqual(getImportParams(new URL(path, "https://example.com").search), { category });
  }
});

test("direct registered-account links retain their account type", () => {
  assert.deepEqual(getImportParams("?category=tfsa"), { category: "tfsa" });
  assert.deepEqual(getImportParams("?category=rrsp"), { category: "rrsp" });
  assert.deepEqual(getImportParams("?category=fhsa"), { category: "fhsa" });
  assert.deepEqual(getImportParams("?category=registered_rrsp"), { category: "rrsp" });
});

test("selected chequing accounts and cards are safely encoded and restored", () => {
  for (const params of [
    { category: "chequing", accountLabel: "Sample Cash & Savings #1" },
    { category: "credit", cardLabel: "Sample Card / Travel?" },
  ]) {
    const path = getImportPath(params);
    assert.deepEqual(getImportParams(new URL(path, "https://example.com").search), params);
  }
});

test("backup links survive reload without changing the selected import context", () => {
  assert.equal(getImportPath({ tab: "backup" }), "/import?tab=backup");
  assert.deepEqual(getImportParams("?category=chequing&tab=backup&account=Sample+Cash"), {
    category: "chequing", tab: "backup", accountLabel: "Sample Cash",
  });
});

test("unknown categories and stale account parameters fall back to a clean import screen", () => {
  assert.deepEqual(getImportParams("?category=unknown&account=Sample&card=Sample&tab=unknown"), { category: "auto" });
  assert.deepEqual(getImportParams("?category=fhsa&account=Sample&card=Sample"), { category: "fhsa" });
  assert.equal(getImportPath({ category: "rrsp", accountLabel: "Sample", cardLabel: "Sample" }), "/import?category=rrsp");
});
