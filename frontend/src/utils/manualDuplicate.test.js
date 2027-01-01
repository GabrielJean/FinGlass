import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../api.js";
import french from "../fr-CA.json" with { type: "json" };

test("manual ledger entries retry only after explicit confirmation", async (t) => {
  const prompt = "A matching transaction already exists. Add another one?";
  assert.match(french[prompt], /transaction identique/);
  const calls = [];
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; delete globalThis.window; });
  globalThis.fetch = async (path, options) => {
    const payload = JSON.parse(options.body);
    calls.push(payload);
    return payload.allow_duplicate
      ? Response.json({ success: true }, { status: 201 })
      : Response.json({ code: "duplicate_transaction", error: "A matching transaction already exists. No transaction was added." }, { status: 409 });
  };
  globalThis.window = { confirm(message) { assert.equal(message, prompt); return false; } };
  await assert.rejects(api.acb.createTransaction({ amount: 5 }), /No transaction was added/);
  assert.deepEqual(calls, [{ amount: 5 }]);
  window.confirm = () => true;
  for (const ledger of [api.tfsa, api.rrsp, api.fhsa]) {
    for (const create of [ledger.createContribution, ledger.createTransfer]) {
      await create({ amount: 10 });
      assert.deepEqual(calls.slice(-2), [{ amount: 10 }, { amount: 10, allow_duplicate: true }]);
    }
  }
});
