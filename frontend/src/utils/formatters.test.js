import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAmountInput, formatMoney, formatPercent, formatCompactMoney } from './formatters.js';

test('money input trims padding but preserves significant precision', () => {
  assert.equal(formatAmountInput('1234.000000'), '1234.00');
  assert.equal(formatAmountInput('1.230000'), '1.23');
  assert.equal(formatAmountInput('1.234500'), '1.2345');
  assert.equal(formatAmountInput('0'), '0.00');
  assert.equal(formatAmountInput(null), '');
  assert.equal(formatAmountInput('9007199254740993.123400'), '9007199254740993.1234');
});

test('financial labels retain cents and distinguish Canadian and US dollars', () => {
  assert.equal(formatMoney("9007199254740993.12"), "$9,007,199,254,740,993.12");
  assert.equal(formatMoney(-1234.5, "USD"), "-US$1,234.50");
  assert.equal(formatMoney(-0.001), "$0.00");
  assert.equal(formatCompactMoney(-1250000), "-$1.3M");
  assert.equal(formatCompactMoney(999999.99), "$1M");
});

test('percentages use points, grouping and signs only for visible changes', () => {
  assert.equal(formatPercent(1234.5), "+1,234.50%");
  assert.equal(formatPercent(-12.5), "-12.50%");
  assert.equal(formatPercent(0.001), "0.00%");
  assert.equal(formatPercent(-0.001), "0.00%");
});
