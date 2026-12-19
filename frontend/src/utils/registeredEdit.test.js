import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('TFSA and RRSP edit existing transactions without editing transfer legs', async () => {
  const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', {value: dom.window.navigator, configurable: true});
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = (await import('react')).default;
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const server = await createServer({configFile: false, server: {middlewareMode: true}, appType: 'custom', logLevel: 'silent'});
  const root = createRoot(document.getElementById('root'));
  const writes = [];
  globalThis.fetch = async (url, options = {}) => {
    const kind = url.includes('/tfsa/') ? 'tfsa' : 'rrsp';
    if (options.method === 'PUT') writes.push({url, body: JSON.parse(options.body)});
    let result = {};
    if (url.endsWith('/accounts')) result = [{id: 1, account_name: 'Synthetic account'}];
    if (url.endsWith('/annual-limits')) result = [];
    if (url.endsWith('/opening-balance')) result = {opening_balance: 1000, base_year: 2023};
    if (url.endsWith('/transactions')) result = [
      {id: 1, [`${kind}_account_id`]: 1, contribution_date: '2023-03-01', contribution_type: 'Deposit', amount: '123.000000', memo: 'Synthetic', is_unused: kind === 'rrsp', deducted_tax_year: null},
      {id: 2, [`${kind}_account_id`]: 1, contribution_date: '2023-03-01', contribution_type: 'Withdrawal', amount: 10, memo: '[Transfer to Synthetic account]'},
    ];
    return {ok: true, headers: {get: () => 'application/json'}, json: async () => result};
  };
  try {
    for (const [kind, name] of [['tfsa', 'TfsaView'], ['rrsp', 'RrspView']]) {
      const module = await server.ssrLoadModule(`/src/views/${name}.jsx`);
      await act(async () => { root.render(React.createElement(module[name], {onImport: () => {}})); });
      const buttons = [...document.querySelectorAll('button[aria-label^="Edit transaction"]')];
      assert.equal(buttons.length, 1);
      await act(async () => buttons[0].click());
      assert.match(document.body.textContent, new RegExp(`Edit ${kind.toUpperCase()} Transaction`));
      assert.equal(document.querySelector('input[type=number][step="0.01"]').value, '123.00');
      await act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})));
      const request = writes.at(-1);
      assert.equal(request.url, `/api/${kind}/transactions/1`);
      assert.equal(request.body.amount, 123);
      assert.equal(request.body.memo, 'Synthetic');
      if (kind === 'rrsp') assert.equal(request.body.is_unused, true);
    }
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
