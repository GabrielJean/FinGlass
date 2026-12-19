import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAmountInput } from './formatters.js';

test('money input trims padding but preserves significant precision', () => {
  assert.equal(formatAmountInput('1234.000000'), '1234.00');
  assert.equal(formatAmountInput('1.230000'), '1.23');
  assert.equal(formatAmountInput('1.234500'), '1.2345');
  assert.equal(formatAmountInput('0'), '0.00');
  assert.equal(formatAmountInput(null), '');
  assert.equal(formatAmountInput('9007199254740993.123400'), '9007199254740993.1234');
});
