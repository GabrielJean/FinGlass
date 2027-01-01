import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

for (const lang of ['en', 'fr']) test(`ACB totals, ledger order, chart balances and split validation in ${lang}`, async () => {
  const french = lang === 'fr';
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  dom.window.document.documentElement.lang = lang;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = (await import('react')).default;
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'silent',
    ssr: { noExternal: ['react-chartjs-2'] },
    plugins: [{
      name: 'stub-chart-canvas',
      enforce: 'pre',
      resolveId: (id) => id === 'react-chartjs-2' ? '\0chart-test' : null,
      load: (id) => id === '\0chart-test' ? `
        import React from 'react';
        export function Bar() { return null; }
        export function Line({ data }) {
          return React.createElement('div', {
            'data-balances': JSON.stringify(data.datasets.map(dataset => dataset.data)),
          });
        }
      ` : null,
    }],
  });
  const root = createRoot(document.getElementById('root'));
  const responses = {
    '/api/securities': [{
      security: 'TEST.TO', transaction_count: 2, share_balance: 10,
      acb: 125.75, acb_per_share: 12.575, realized_capital_gain: 4.85,
    }, {
      security: 'CLOSED', transaction_count: 3, share_balance: 0, acb: 0, acb_per_share: 0, realized_capital_gain: -10,
    }],
    '/api/transaction-types': ['Buy', 'Return of Capital', 'Split'],
    '/api/ledger?security=TEST.TO&snapshot=1': { snapshot: 'revision', rows: [
      { id: 1, trade_date: '2025-01-01', transaction_type: 'Buy', shares: 10, amount: 125,
        amount_per_share: 12.5, commission: 1, share_balance: 10, acb: 126, acb_per_share: 12.6, capital_gain: 0 },
      { id: 2, trade_date: '2025-01-01', transaction_type: 'Return of Capital', shares: 10, amount: 0.25,
        amount_per_share: null, commission: 0, share_balance: 10, acb: 125.75, acb_per_share: 12.575, capital_gain: 0 },
    ] },
  };
  globalThis.fetch = async (url) => ({
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => responses[url],
  });

  try {
    const { AcbView } = await server.ssrLoadModule('/src/views/AcbView.jsx');
    const { ThemeProvider } = await server.ssrLoadModule('/src/ThemeContext.jsx');
    await act(async () => root.render(React.createElement(ThemeProvider, null, React.createElement(AcbView))));
    const dashboard = [...document.querySelectorAll('tbody td')].map(cell => cell.textContent.trim());
    const find = selector => document.querySelector(selector);
    const click = selector => act(async () => find(selector).click());
    assert.match(find('.registered-summary dl').textContent, french ? /-5,15/ : /-\$5\.15/);
    assert.equal(dashboard[11], french ? 'Aucune action détenue' : 'No shares held');
    if (french) assert.match(dashboard[4], /12,5750/);
    else assert.deepEqual(dashboard.slice(0, 6), ['TEST.TO', '2', '10.0000', '$125.75', '$12.5750', '$4.85']);
    const total = 'thead th:nth-child(4)';
    await click(total + ' button');
    assert.equal(find(total).getAttribute('aria-sort'), 'ascending');
    assert.equal(find('tbody td').textContent, 'CLOSED');
    await click(total + ' button');
    assert.equal(find(total).getAttribute('aria-sort'), 'descending');
    assert.equal(find('tbody td').textContent, 'TEST.TO');
    await click('tbody button');
    assert.equal(find('h1').textContent, 'TEST.TO');
    assert.match(find('.registered-summary').textContent, french ? /toutes les années/ : /all years/);
    const rows = [...document.querySelectorAll('tbody tr')].map(row => [...row.cells].map(cell => cell.textContent.trim()));
    if (french) {
      assert.match(rows[0][3], /12,5000/);
      assert.equal(rows[1][1], 'Remboursement de capital');
    } else {
      assert.deepEqual(rows[0].slice(3, 8), ['$12.5000', '$1.00', '$125.00', '10.0000', '$126.00']);
      assert.deepEqual(rows[1].slice(3, 8), ['—', '$0.00', '$0.25', '10.0000', '$125.75']);
    }
    await click('.collapsible-charts-header-card');
    assert.deepEqual(JSON.parse(find('[data-balances]').dataset.balances), [[126, 125.75], [10, 10]]);
    assert.match(find('.registered-summary').textContent, /12[.,]5750/);
    const trigger = find('.page-actions button');
    trigger.focus();
    await click('.page-actions button');
    const types = find('form select');
    assert.deepEqual([...types.options].map(option => option.value), responses['/api/transaction-types']);
    await act(async () => {
      types.value = 'Split';
      types.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    assert.match(find('form').textContent, french ? /Ratio de fractionnement/ : /Split ratio/);
    await act(async () => find('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
    assert.match(find('form [role=alert]').textContent, french ? /supérieur à zéro/ : /greater than zero/);
    await act(async () => types.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal(document.activeElement, trigger);

    const { api } = await server.ssrLoadModule('/src/api.js');
    const deleted = [];
    api.acb.deleteTransaction = async id => deleted.push(id);
    window.confirm = message => {
      assert.match(message, french ? /Les soldes ultérieurs/ : /Later balances/);
      assert.match(message, /TEST\.TO/);
      return false;
    };
    await click('tbody tr:last-child button');
    assert.deepEqual(deleted, []);
    window.confirm = () => true;
    await click('tbody tr:last-child button');
    assert.deepEqual(deleted, [2]);

    const ledgerDeletes = [];
    api.acb.deleteLedger = async (...args) => ledgerDeletes.push(args);
    const danger = '.page-actions .danger';
    assert.equal(find(danger).textContent, french ? 'Supprimer le registre' : 'Delete Ledger');
    window.confirm = message => {
      assert.match(message, /TEST[.]TO.*2/);
      assert.match(message, french ? /irréversible/ : /cannot be undone/);
      return false;
    };
    await click(danger);
    assert.deepEqual(ledgerDeletes, []);
    window.confirm = () => true;
    await click(danger);
    assert.deepEqual(ledgerDeletes, [['TEST.TO', 'revision']]);
    assert.equal(find(danger), null);
    await click('tbody button');

    // A slow ledger must never replace the list after the user returns.
    await click('.top-bar .link');
    let finish;
    responses['/api/ledger?security=TEST.TO&snapshot=1'] = new Promise(resolve => { finish = resolve; });
    await click('tbody button');
    assert.equal(find('table'), null);
    await click('.top-bar .link');
    await act(async () => finish([]));
    assert.equal(find('tbody strong').textContent, 'TEST.TO');
    api.acb.getLedger = async () => { throw new Error('Offline'); };
    await click('tbody button');
    assert.equal(find('table'), null);
    assert.equal(find('[role=alert] button').textContent, french ? 'Réessayer' : 'Try again');
    api.acb.getLedger = async () => [];
    await click('[role=alert] button');
    assert.equal(find('[role=alert]'), null);
    assert.equal(find('.registered-amount'), null);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
