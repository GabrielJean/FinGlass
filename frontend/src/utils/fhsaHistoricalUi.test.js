import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createServer} from 'vite';

test('historical recording is an explicitly selected unverified path', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {url: 'http://localhost/'});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', {value: dom.window.navigator, configurable: true});
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = (await import('react')).default;
  const {act} = React;
  const {createRoot} = await import('react-dom/client');
  const server = await createServer({configFile:false, server:{middlewareMode:true}, appType:'custom', logLevel:'silent'});
  const writes = [];
  globalThis.fetch = async (url, options = {}) => {
    let result = {};
    if (url === '/api/fhsa/summary') result = {configured:true, supports_historical_recording:true, room_calculation_uncertain:true};
    if (url === '/api/fhsa/opening-balance') result = {configured:true, opening_balance:0, base_year:2023};
    if (url === '/api/fhsa/accounts') result = [{id:1, account_name:'Synthetic bank'}];
    if (url === '/api/fhsa/transactions') result = [];
    if (url === '/api/fhsa/contributions') { writes.push(JSON.parse(options.body)); result = {warning:'Recorded as unverified history'}; }
    return {ok:true, headers:{get:()=> 'application/json'}, json:async()=>result};
  };
  const root = createRoot(document.getElementById('root'));
  const button = text => [...document.querySelectorAll('button')].find(el => el.textContent.includes(text));
  const click = async el => {assert.ok(el); await act(async()=>{el.click();});};
  const change = async (el, value) => {assert.ok(el); await act(async()=>{const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value); el.dispatchEvent(new window.Event('change',{bubbles:true})); el.dispatchEvent(new window.Event('input',{bubbles:true}));});};
  try {
    const {FhsaView} = await server.ssrLoadModule('/src/views/FhsaView.jsx');
    await act(async()=>root.render(React.createElement(FhsaView,{onImport:()=>{}})));
    await click(button('Add Transaction'));
    const form = document.querySelector('form');
    const checkbox = form.querySelector('input[type=checkbox]');
    assert.ok(checkbox, 'explicit historical recording control is available');
    assert.equal(checkbox.checked, false);
    assert.match(form.textContent, /unverified/i);
    await change(form.querySelector('select'), '1');
    await change(form.querySelector('input[type=number]'), '100');
    await change(form.querySelector('input[type=date]'), '2024-01-01');
    const source = [...form.querySelectorAll('select')].find(el => [...el.options].some(o => o.value === 'contribution'));
    await change(source, 'contribution');
    await click(checkbox);
    await act(async()=>form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));
    assert.equal(writes.length,1);
    assert.equal(writes[0].record_historical,true);
    assert.match(document.body.textContent,/unverified/i);
  } finally {
    await act(async()=>root.unmount());
    await server.close();
    dom.window.close();
  }
});
