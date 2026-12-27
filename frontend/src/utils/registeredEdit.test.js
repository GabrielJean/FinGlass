import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('TFSA and RRSP create accounts and transfers and edit ordinary transactions', async () => {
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
    if (options.method === 'DELETE') {
      writes.push({url});
      return {ok: true, headers: {get: () => 'application/json'}, json: async () => ({deleted: 2})};
    }
    if (options.method === 'PUT' || options.method === 'POST') {
      const body = JSON.parse(options.body);
      writes.push({url, body});
      if (url.endsWith('/transfers') && body.amount === 99) {
        return {
          ok: false, status: 400, headers: {get: () => 'application/json'},
          json: async () => ({error: 'Synthetic transfer rejected'}),
        };
      }
    }
    let result = {};
    if (url.endsWith('/accounts')) result = [
      {id: 1, account_name: 'Synthetic source'},
      {id: 2, account_name: 'Synthetic destination'},
    ];
    if (url.endsWith('/annual-limits')) result = [];
    if (url.endsWith('/opening-balance')) result = {opening_balance: 1000, base_year: 2023};
    if (url.endsWith('/transactions')) result = [
      {id: 1, [`${kind}_account_id`]: 1, contribution_date: '2023-03-01', contribution_type: 'Deposit', amount: '123.000000', memo: 'Synthetic', is_unused: kind === 'rrsp', deducted_tax_year: null},
      {id: 2, [`${kind}_account_id`]: 1, contribution_date: '2023-03-01', contribution_type: 'Withdrawal', amount: 10, transfer_id: '00000000-0000-4000-8000-000000000001', memo: 'Synthetic outgoing transfer'},
      {id: 3, [`${kind}_account_id`]: 2, contribution_date: '2023-03-01', contribution_type: 'Deposit', amount: 10, transfer_id: '00000000-0000-4000-8000-000000000001', memo: 'Synthetic incoming transfer'},
      {id: 4, [`${kind}_account_id`]: 2, contribution_date: '2023-03-02', contribution_type: 'Deposit', amount: 10, memo: '[Transfer from Synthetic legacy source]'},
    ];
    return {ok: true, headers: {get: () => 'application/json'}, json: async () => result};
  };
  const dialog = () => document.querySelector('[role="dialog"]');
  const click = async (label, within = document) => {
    const button = [...within.querySelectorAll('button')].find((element) => element.textContent.trim() === label);
    assert.ok(button, `Expected button ${label}`);
    await act(async () => button.click());
  };
  const setField = (control, value) => act(async () => {
    const select = control instanceof window.HTMLSelectElement;
    const prototype = select ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(control, value);
    control.dispatchEvent(new window.Event(select ? 'change' : 'input', {bubbles: true}));
  });

  try {
    for (const [kind, name] of [['tfsa', 'TfsaView'], ['rrsp', 'RrspView']]) {
      const module = await server.ssrLoadModule(`/src/views/${name}.jsx`);
      await act(async () => { root.render(React.createElement(module[name], {onImport: () => {}})); });
      const writesBefore = writes.length;

      await click('+ Add institution');
      assert.match(dialog().textContent, new RegExp(`Add ${kind.toUpperCase()} Account`));
      await click('Create Account', dialog());
      assert.equal(writes.length, writesBefore);
      await click('Cancel', dialog());
      assert.equal(dialog(), null);

      await click('+ Add institution');
      const [accountName, accountNumber] = dialog().querySelectorAll('input');
      await setField(accountName, 'Synthetic new account');
      await setField(accountNumber, `ACT_${kind.toUpperCase()}_001`);
      await click('Create Account', dialog());
      assert.deepEqual(writes.at(-1), {
        url: `/api/${kind}/accounts`,
        body: {account_name: 'Synthetic new account', account_number: `ACT_${kind.toUpperCase()}_001`, opening_balance: 0},
      });
      assert.equal(dialog(), null);

      await click('Transfer');
      const [source, destination] = dialog().querySelectorAll('select');
      await setField(source, '1');
      await setField(destination, '2');
      await setField(source, '2');
      assert.equal(destination.value, '');
      assert.equal(destination.querySelector('option[value="2"]'), null);
      await click('Cancel', dialog());
      assert.equal(dialog(), null);
      assert.equal(writes.length, writesBefore + 1);

      await click('Transfer');
      const [newSource, newDestination] = dialog().querySelectorAll('select');
      const [newAmount, newDate] = dialog().querySelectorAll('input');
      await setField(newSource, '1');
      await setField(newDestination, '2');
      await setField(newDate, '2024-02-03');
      await setField(newAmount, '0');
      await click('Record Transfer', dialog());
      assert.equal(writes.length, writesBefore + 1);
      await setField(newAmount, '99');
      await click('Record Transfer', dialog());
      assert.equal(dialog().querySelector('[role="alert"]').textContent, 'Synthetic transfer rejected');
      assert.equal(newAmount.value, '99');
      await setField(newAmount, '25');
      await click('Record Transfer', dialog());
      assert.deepEqual(writes.at(-1), {
        url: `/api/${kind}/transfers`,
        body: {
          [`from_${kind}_account_id`]: 1, [`to_${kind}_account_id`]: 2,
          amount: 25, transfer_date: '2024-02-03', memo: '',
        },
      });
      assert.equal(dialog(), null);

      const buttons = [...document.querySelectorAll('button[aria-label^="Edit transaction"]')];
      assert.equal(buttons.length, 1);
      await act(async () => buttons[0].click());
      assert.match(document.body.textContent, new RegExp(`Edit ${kind.toUpperCase()} Transaction`));
      await click('Cancel');
      assert.equal(document.querySelector('form'), null);
      assert.equal(writes.length, writesBefore + 3);
      await act(async () => buttons[0].click());
      assert.equal(document.querySelector('input[type=number][step="0.01"]').value, '123.00');
      await act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})));
      const request = writes.at(-1);
      assert.equal(request.url, `/api/${kind}/transactions/1`);
      assert.equal(request.body.amount, 123);
      assert.equal(request.body.memo, 'Synthetic');
      if (kind === 'rrsp') assert.equal(request.body.is_unused, true);
      const linked = [...document.querySelectorAll('button[aria-label="Delete linked transfer"]')];
      assert.equal(linked.length, 2);
      assert.equal(document.querySelectorAll('button[aria-label="Delete record"]').length, 1);
      const confirmed = [];
      window.confirm = (message) => { confirmed.push(message); return true; };
      await act(async () => linked[0].click());
      assert.match(confirmed[0], /both legs/);
      assert.equal(writes.at(-1).url, `/api/${kind}/transactions/2`);

    }
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
