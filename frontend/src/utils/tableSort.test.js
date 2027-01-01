import assert from "node:assert/strict";
import test from "node:test";
import { numeric, sortRows } from "./tableSort.js";

test("numeric sorting preserves input order, keeps ties stable and puts missing values last", () => {
  const rows = ["12.12", null, "-4", "2", "2.00"].map(amount => ({ amount }));
  const values = descending => sortRows(rows, numeric("amount"), descending, "fr-CA").map(row => row.amount);
  assert.deepEqual(values(false), ["-4", "2", "2.00", "12.12", null]);
  assert.deepEqual(values(true), ["12.12", "2", "2.00", "-4", null]);
  assert.equal(rows[1].amount, null);
});
