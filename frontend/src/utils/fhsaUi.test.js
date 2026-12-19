import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

// Synthetic API responses exercise the actual component, controls and request serialization.
test("FHSA reconciliation is voluntary, visible, and invalidated by ledger changes", async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {url: 'http://localhost/'});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', {value: dom.window.navigator, configurable: true});
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  window.confirm = () => true;
  const React = (await import('react')).default;
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const server = await createServer({configFile: false, server: {middlewareMode: true}, appType: 'custom', logLevel: 'silent'});
  let attested = false;
  let balance = 0;
  const writes = [];
  globalThis.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    if (url === '/api/fhsa/opening-balance' && options.method === 'PUT') {
      writes.push(body); balance = body.opening_balance; attested = body.history_complete;
    } else if (url === '/api/fhsa/accounts' && options.method === 'POST') {
      attested = false;
    }
    let result = {};
    if (url === '/api/fhsa/summary') result = {configured: true, history_complete_attested: attested, room_calculation_uncertain: !attested, regular_room_remaining: 8000, room_is_conservative: attested, room_calculation_warning: 'Conservative estimate: same-year taxable withdrawal attribution is unresolved; check CRA before contributing.'};
    if (url === '/api/fhsa/opening-balance' && !options.method) result = {configured: true, opening_balance: balance, base_year: 2023, history_complete_attested: attested};
    if (url === '/api/fhsa/accounts' && !options.method) result = [];
    if (url === '/api/fhsa/transactions') result = [];
    return {ok: true, headers: {get: () => 'application/json'}, json: async () => result};
  };
  const root = createRoot(document.getElementById('root'));
  const click = async (button) => { assert.ok(button); await act(async () => { button.click(); }); };
  const button = (text) => [...document.querySelectorAll('button')].find(el => el.textContent.includes(text));
  try {
    const { FhsaView } = await server.ssrLoadModule('/src/views/FhsaView.jsx');
    await act(async () => { root.render(React.createElement(FhsaView, {onImport: () => {}})); });
    assert.match(document.body.textContent, /age 71.*not.*check/i);
    await click(button('Reconcile FHSA settings'));
    let checkbox = document.querySelector('input[type=checkbox]');
    assert.ok(checkbox, 'explicit history acknowledgement is visible');
    assert.equal(checkbox.checked, false);
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.equal(writes[0].history_complete, false);
    await click(button('Reconcile FHSA settings'));
    checkbox = document.querySelector('input[type=checkbox]');
    await click(checkbox);
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.equal(writes[1].history_complete, true);
    assert.match(document.body.textContent, /Conservative estimate: same-year taxable withdrawal attribution is unresolved/i);
    assert.match(document.body.textContent, /estimate/i);
    assert.match(document.body.textContent, /CRA/);
    await click(button('Add institution'));
    const name = document.querySelector('input[placeholder="e.g. WealthSimple FHSA"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(name, 'Synthetic bank');
      name.dispatchEvent(new window.Event('input', {bubbles: true}));
    });
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.match(document.body.textContent, /attestation.*invalidat/i);
    assert.ok(button('Reconcile FHSA settings'));
    await click(button('Reconcile FHSA settings'));
    assert.equal(document.querySelector('input[type=checkbox]').checked, false);
    const amount = document.querySelector('input[placeholder="Enter the tracked baseline"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(amount, '100');
      amount.dispatchEvent(new window.Event('input', {bubbles: true}));
    });
    assert.equal(document.querySelector('input[type=checkbox]').disabled, true);
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.equal(writes[2].history_complete, false);
    assert.equal(writes[2].opening_balance, 100);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
