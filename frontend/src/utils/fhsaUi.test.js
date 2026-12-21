import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

// Synthetic API responses exercise the actual component, controls and request serialization.
test("FHSA settings save opening year without confirmation checkbox or uncertainty warning", async () => {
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
  let balance = 100;
  const writes = [];
  globalThis.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    if (url === '/api/fhsa/opening-balance' && options.method === 'PUT') {
      writes.push(body); balance = body.opening_balance; attested = body.history_complete;
    } else if (url === '/api/fhsa/accounts' && options.method === 'POST') {
      attested = false;
    }
    let result = {};
    if (url === '/api/fhsa/summary') result = {configured: true, history_complete_attested: attested, room_calculation_uncertain: true, regular_room_remaining: 8000, room_is_conservative: false, room_calculation_warning: 'Reconcile the complete FHSA history with CRA and institution records before relying on room.'};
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
    assert.doesNotMatch(document.body.textContent, /FHSA calculations are uncertain/i);
    await click(button('FHSA settings'));
    assert.equal(document.querySelector('input[type=checkbox]'), null, 'confirmation checkbox is removed');
    window.confirm = () => false;
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.equal(writes.length, 0, 'cancelling preserves the legacy value');
    window.confirm = () => true;
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.equal(writes[0].opening_balance, 0);
    await click(button('Add institution'));
    const name = document.querySelector('input[placeholder="e.g. WealthSimple FHSA"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(name, 'Synthetic bank');
      name.dispatchEvent(new window.Event('input', {bubbles: true}));
    });
    await act(async () => { document.querySelector('form').dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true})); });
    assert.doesNotMatch(document.body.textContent, /attestation/i);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
