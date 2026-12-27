import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('ACB view displays the API totals, trade price, and chart balances', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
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
    server: { middlewareMode: true },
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
    }],
    '/api/transaction-types': ['Buy', 'Return of Capital'],
    '/api/ledger?security=TEST.TO': [
      { id: 1, trade_date: '2025-01-01', transaction_type: 'Buy', shares: 10, amount: 125,
        amount_per_share: 12.5, commission: 1, share_balance: 10, acb: 126, acb_per_share: 12.6, capital_gain: 0 },
      { id: 2, trade_date: '2025-02-01', transaction_type: 'Return of Capital', shares: 10, amount: 0.25,
        amount_per_share: null, commission: 0, share_balance: 10, acb: 125.75, acb_per_share: 12.575, capital_gain: 0 },
    ],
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
    assert.deepEqual(dashboard.slice(0, 6), ['TEST.TO', '2', '10.0000', '$125.75', '$12.5750', '$4.85']);
    const ledgerButton = [...document.querySelectorAll('button')].find(button => button.textContent.includes('View Ledger'));
    await act(async () => ledgerButton.click());

    const rows = [...document.querySelectorAll('tbody tr')].map(row => [...row.cells].map(cell => cell.textContent.trim()));
    assert.deepEqual(rows[0].slice(3, 8), ['$12.5000', '$1.00', '$125.00', '10.0000', '$126.00']);
    assert.deepEqual(rows[1].slice(3, 8), ['—', '-', '$0.25', '10.0000', '$125.75']);
    assert.deepEqual(JSON.parse(document.querySelector('[data-balances]').dataset.balances), [[126, 125.75], [10, 10]]);
    assert.match(document.querySelector('.kpi-grid').textContent, /12\.5750/);
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
