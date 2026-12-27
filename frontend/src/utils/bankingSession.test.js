import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('banking views discard previous sessions, filters, and pagination responses', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'localStorage', { value: dom.window.localStorage, configurable: true });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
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
      name: 'stub-banking-charts',
      enforce: 'pre',
      resolveId: (id) => id === 'react-chartjs-2' ? '\0banking-chart-test' : null,
      load: (id) => id === '\0banking-chart-test'
        ? 'export function Bar() { return null; } export function Doughnut() { return null; }'
        : null,
    }],
  });
  const root = createRoot(document.getElementById('root'));
  let pending = [];
  globalThis.fetch = (url, { signal, cache }) => new Promise((resolve) => {
    assert.equal(cache, "no-store");
    pending.push({ url: new URL(url, 'http://localhost'), signal, resolve });
  });

  const takeRequests = () => pending.splice(0);
  const render = (element) => act(async () => root.render(element));
  const finish = (requests, label, count = 1) => act(async () => {
    for (const req of requests) {
      const path = req.url.pathname;
      let body = [];
      if (path.endsWith('/dashboard')) body = { summary: { transaction_count: count } };
      if (path.endsWith('/transactions')) {
        body = [{
          id: 1, transaction_date: '2025-01-01', amount: 10,
          description: label, merchant_name: label, account_label: label, card_label: label,
        }];
      }
      if (path.endsWith('/accounts') || path.endsWith('/cards/manage')) body = [{ label: `${label} account` }];
      req.resolve({ ok: true, headers: { get: () => 'application/json' }, json: async () => body });
    }
  });
  const findButton = (text) => [...document.querySelectorAll('button')].find((button) => button.textContent.includes(text));
  const click = async (element) => {
    assert.ok(element);
    await act(async () => element.click());
  };
  const toggleHidden = () => click([...document.querySelectorAll('label')]
    .find((label) => label.textContent.includes('Show Hidden'))?.querySelector('input[type=checkbox]'));
  const text = () => document.getElementById('root').textContent;

  try {
    const { ThemeProvider } = await server.ssrLoadModule('/src/ThemeContext.jsx');
    for (const name of ['ChequingView', 'CreditCardView']) {
      const { [name]: View } = await server.ssrLoadModule(`/src/views/${name}.jsx`);
      const signedIn = (user) => React.createElement(ThemeProvider, null, React.createElement(View, { key: user }));

      await render(signedIn(1));
      await finish(takeRequests(), 'Synthetic first user', 200);
      assert.match(text(), /Synthetic first user/);

      await click(findButton('Load More Transactions'));
      const oldPage = takeRequests();
      assert.equal(oldPage.length, 1);
      assert.equal(oldPage[0].url.searchParams.get('limit'), '200');
      await render(null);
      assert.ok(oldPage.every(({ signal }) => signal.aborted));

      await render(signedIn(2));
      const initial = takeRequests();
      assert.doesNotMatch(text(), /Synthetic first user/);
      await finish(oldPage, 'Synthetic previous-session page');
      assert.doesNotMatch(text(), /Synthetic previous-session page/);
      await finish(initial, 'Synthetic current user', 200);
      assert.match(text(), /Synthetic current user/);

      await click(findButton('Load More Transactions'));
      const stalePage = takeRequests();
      await toggleHidden();
      const staleFilter = takeRequests();
      assert.equal(staleFilter.length, 2);
      assert.ok(stalePage.every(({ signal }) => signal.aborted));
      assert.ok(staleFilter.every(({ url }) => url.searchParams.get('include_hidden') === '1'));
      assert.doesNotMatch(document.querySelector("tbody")?.textContent || "", /Synthetic current user/);

      await toggleHidden();
      const latestFilter = takeRequests();
      assert.ok(staleFilter.every(({ signal }) => signal.aborted));
      await finish(latestFilter, 'Synthetic current filter', 7);
      await finish(staleFilter, 'Synthetic old filter', 99);
      await finish(stalePage, 'Synthetic old page');
      assert.match(text(), /Synthetic current filter/);
      assert.ok(findButton("Load More Transactions (1 of 7)"));
      assert.doesNotMatch(text(), /Synthetic old filter|Synthetic old page/);
      await render(null);
    }
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
  }
});
