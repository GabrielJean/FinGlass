import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('ledger distinguishes linked transfer identities from unverified legacy markers and confirms pair deletion', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {url: 'http://localhost/'});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', {value: dom.window.navigator, configurable: true});
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = (await import('react')).default;
  const {act} = React;
  const {createRoot} = await import('react-dom/client');
  const server = await createServer({configFile: false, server: {middlewareMode: true}, appType: 'custom', logLevel: 'silent'});
  const base = {contribution_date: '2024-01-01', amount: '100.000000', allocation_uncertain: true};
  let rows = [
    {...base, id: 1, account_name: 'Source', fhsa_account_id: 1, contribution_type: 'Withdrawal', transfer_id: '00000000-0000-4000-8000-000000000001', memo: 'no marker'},
    {...base, id: 2, account_name: 'Destination', fhsa_account_id: 2, contribution_type: 'Deposit', transfer_id: '00000000-0000-4000-8000-000000000001', memo: ''},
    {...base, id: 3, account_name: 'Legacy', contribution_type: 'Deposit', transfer_id: null, memo: '[Transfer from Old Bank]'},
    {...base, id: 4, account_name: 'Ordinary', contribution_type: 'Deposit', transfer_id: null, memo: 'Monthly'},
    {...base, id: 5, account_name: 'Incomplete', contribution_type: 'Withdrawal', transfer_id: '00000000-0000-4000-8000-000000000002', memo: ''},
  ];
  const deletes = [];
  let confirmResult = false;
  const confirmations = [];
  window.confirm = message => { confirmations.push(message); return confirmResult; };
  globalThis.fetch = async (url, options = {}) => {
    let result = {};
    let ok = true;
    if (url === '/api/fhsa/summary') result = {configured: true, room_calculation_uncertain: true};
    if (url === '/api/fhsa/opening-balance') result = {configured: true, opening_balance: 0, base_year: 2023};
    if (url === '/api/fhsa/accounts') result = [];
    if (url === '/api/fhsa/transactions') result = rows;
    if (options.method === 'DELETE') {
      deletes.push(url);
      if (url.endsWith('/5')) { ok = false; result = {error: 'Invalid or incomplete FHSA transfer; reconcile before deletion'}; }
      else { rows = rows.filter(row => row.id !== 1 && row.id !== 2); result = {deleted: 2}; }
    }
    return {ok, status: ok ? 200 : 400, headers: {get: () => 'application/json'}, json: async () => result};
  };
  const root = createRoot(document.getElementById('root'));
  const click = async element => { assert.ok(element); await act(async () => element.click()); };
  const row = name => [...document.querySelectorAll('tbody tr')].find(el => el.cells[1]?.textContent === name);
  try {
    const {FhsaView} = await server.ssrLoadModule('/src/views/FhsaView.jsx');
    await act(async () => root.render(React.createElement(FhsaView, {onImport: () => {}})));

    assert.match(row('Source').textContent, /linked transfer/i);
    assert.doesNotMatch(row('Source').textContent, /unclassified withdrawal/i);
    assert.match(row('Destination').textContent, /linked transfer/i);
    assert.doesNotMatch(row('Destination').textContent, /Source: Unknown/);
    assert.ok(!row('Source').querySelector('[aria-label^="Edit"]'), 'linked source is not editable');
    assert.ok(!row('Destination').querySelector('[aria-label^="Edit"]'), 'linked destination is not editable');
    assert.match(row('Legacy').textContent, /legacy.*identity.*unknown/i);
    assert.ok(!row('Legacy').querySelector('[aria-label^="Edit"]'), 'legacy transfer is not editable');
    assert.ok(!row('Legacy').querySelector('button[aria-label*="Delete"]'), 'legacy transfer is not deletable');
    assert.ok(row('Ordinary').querySelector('[aria-label^="Edit"]'));

    await click(row('Source').querySelector('button[aria-label*="Delete"]'));
    assert.match(confirmations.at(-1), /both.*(legs|records)/i);
    assert.deepEqual(deletes, []);

    confirmResult = true;
    await click(row('Incomplete').querySelector('button[aria-label*="Delete"]'));
    assert.match(document.body.textContent, /Invalid or incomplete FHSA transfer; reconcile before deletion/);

    await click(row('Source').querySelector('button[aria-label*="Delete"]'));
    assert.deepEqual(deletes, ['/api/fhsa/transactions/5', '/api/fhsa/transactions/1']);

    assert.equal(row('Source'), undefined);
    assert.equal(row('Destination'), undefined);
    assert.match(document.body.textContent, /both.*(legs|records).*deleted/i);
    assert.ok(row('Legacy'));
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
