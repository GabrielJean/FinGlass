import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('banking views isolate sessions, filters, pagination and dialog focus', async (t) => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'localStorage', { value: dom.window.localStorage, configurable: true });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const observed = new Map();
  globalThis.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      this.target = target;
      observed.set(target, this.callback);
    }
    disconnect() {
      observed.delete(this.target);
    }
  };
  const React = (await import('react')).default;
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const createBankingServer = () => createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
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
  const server = await createBankingServer();
  const root = createRoot(document.getElementById('root'));
  let pending = [];
  globalThis.fetch = (url, { signal, cache }) => new Promise((resolve) => {
    assert.equal(cache, "no-store");
    pending.push({ url: new URL(url, 'http://localhost'), signal, resolve });
  });

  const takeRequests = () => pending.splice(0);
  const render = (element) => act(async () => root.render(element));
  const finish = (requests, label, count = 1, listedCount = count, rowId = 10, pageSize = 1) => act(async () => {
    for (const req of requests) {
      const path = req.url.pathname;
      let body = [];
      if (path.endsWith('/dashboard')) {
        body = { summary: { transaction_count: count, listed_transactions: listedCount } };
      }
      if (path.endsWith('/transactions')) {
        body = Array.from({ length: pageSize }, (_, index) => ({
          id: rowId + pageSize - index - 1, transaction_date: '2025-01-01', amount: 10,
          description: label, merchant_name: label, account_label: label, card_label: label,
        }));
      }
      if (path.endsWith('/accounts') || path.endsWith('/cards/manage')) body = [{ label: `${label} account` }];
      req.resolve({ ok: true, headers: { get: () => 'application/json' }, json: async () => body });
    }
  });
  const findButton = (text) => [...document.querySelectorAll('button')].find((button) => button.textContent.includes(text));
  const approachTableEnd = async () => {
    assert.equal(observed.size, 1);
    const [[target, callback]] = observed;
    assert.ok(target.matches('.transaction-pagination'));
    await act(async () => callback([{ target, isIntersecting: false }]));
    assert.equal(pending.length, 0);
    await act(async () => {
      callback([{ target, isIntersecting: true }]);
      callback([{ target, isIntersecting: true }]);
    });
    assert.equal(observed.size, 0);
  };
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
      const firstRequests = takeRequests();
      if (name === 'CreditCardView') {
        const dashboard = firstRequests.find(({ url }) => url.pathname.endsWith('/dashboard'));
        assert.equal(dashboard.url.searchParams.get('include_recent'), 'false');
      }
      await finish(firstRequests, 'Synthetic first user', 300, 300, 210, 100);
      assert.match(text(), /Synthetic first user/);
      assert.equal(document.querySelector('table').closest('.table-scroll'), null);
      assert.equal(findButton('Load More Transactions'), undefined);

      for (const order of ['amount', '-amount', 'date', '-date']) {
        const header = document.querySelector(order.endsWith('date') ? 'th:nth-child(2)' : 'th:last-child');
        await click(header.querySelector('button'));
        const pending = takeRequests();
        assert.equal(pending.length, 1);
        assert.equal(pending[0].url.searchParams.get('sort'), order);
        assert.equal(pending[0].url.searchParams.has('before_id'), false);
        await finish(pending, 'Synthetic sorted page', 300, 300, 210, 100);
        assert.equal(header.getAttribute('aria-sort'), order.startsWith('-') ? 'descending' : 'ascending');
      }
      await approachTableEnd();
      const oldPage = takeRequests();
      assert.equal(oldPage.length, 1);
      assert.equal(oldPage[0].url.searchParams.get('limit'), '100');
      assert.equal(oldPage[0].url.searchParams.get('before_id'), '210');
      assert.equal(oldPage[0].url.searchParams.get('before_date'), '2025-01-01');
      assert.match(text(), /Loading more transactions/);
      await render(null);
      assert.ok(oldPage.every(({ signal }) => signal.aborted));

      await render(signedIn(2));
      const initial = takeRequests();
      assert.doesNotMatch(text(), /Synthetic first user/);
      await finish(oldPage, 'Synthetic previous-session page');
      assert.doesNotMatch(text(), /Synthetic previous-session page/);
      await finish(initial, 'Synthetic current user', 300, 300, 210, 100);
      assert.match(text(), /Synthetic current user/);

      await approachTableEnd();
      const stalePage = takeRequests();
      await toggleHidden();
      const staleFilter = takeRequests();
      assert.equal(staleFilter.length, 2);
      assert.ok(stalePage.every(({ signal }) => signal.aborted));
      assert.ok(staleFilter.every(({ url }) => url.searchParams.get('include_hidden') === '1'));
      const firstFilteredPage = staleFilter.find(({ url }) => url.pathname.endsWith('/transactions'));
      assert.equal(firstFilteredPage.url.searchParams.get('limit'), '100');
      assert.equal(firstFilteredPage.url.searchParams.has('before_id'), false);
      assert.doesNotMatch(document.querySelector("tbody")?.textContent || "", /Synthetic current user/);

      await toggleHidden();
      const latestFilter = takeRequests();
      assert.ok(staleFilter.every(({ signal }) => signal.aborted));
      await finish(latestFilter, 'Synthetic current filter', 250, 250, 210, 100);
      await finish(staleFilter, 'Synthetic old filter', 99);
      await finish(stalePage, 'Synthetic old page');
      assert.match(text(), /Synthetic current filter/);
      assert.doesNotMatch(text(), /Synthetic old filter|Synthetic old page/);

      await approachTableEnd();
      const [failedPage] = takeRequests();
      await act(async () => failedPage.resolve({
        ok: false, status: 503,
        headers: { get: () => 'application/json' },
        json: async () => ({ error: 'Synthetic page failure' }),
      }));
      assert.match(text(), /Synthetic page failure/);
      assert.match(document.querySelector('tbody').textContent, /Synthetic current filter/);
      assert.equal(observed.size, 0);
      assert.deepEqual(takeRequests(), []);
      await click(findButton('Retry loading transactions'));
      const retry = takeRequests();
      assert.equal(retry.length, 1);
      assert.equal(retry[0].url.href, failedPage.url.href);
      await finish(retry, 'Synthetic older transaction', 250, 250, 110, 100);
      assert.match(document.querySelector('tbody').textContent, /Synthetic current filter.*Synthetic older transaction/);
      await approachTableEnd();
      const lastPage = takeRequests();
      assert.equal(lastPage.length, 1);
      assert.equal(lastPage[0].url.searchParams.get('before_id'), '110');
      await finish(lastPage, 'Synthetic oldest transaction', 250, 250, 109);
      assert.match(document.querySelector('tbody').lastElementChild.textContent, /Synthetic oldest transaction/);
      assert.equal(observed.size, 0);
      assert.equal(findButton('Retry loading transactions'), undefined);
      if (name === 'ChequingView') {
        await toggleHidden();
        await finish(takeRequests(), 'Synthetic nonzero transaction', 107, 100, 210, 100);
        assert.match(text(), /Synthetic nonzero transaction/);
        assert.equal(document.querySelector('.ledger-heading h2').textContent, '100 transactions');
        assert.equal(observed.size, 0);
      } else {
        await click(document.querySelector('#ledger-extra input'));
        const credits = takeRequests();
        assert.equal(credits.length, 2);
        assert.ok(credits.every(({ url }) => url.searchParams.get('include_payments') === '1'));
        await finish(credits, 'Sample card', 90, 110, 210, 100);
        assert.equal(document.querySelector('.ledger-heading h2').textContent, '110 transactions');
        assert.equal(observed.size, 1);
      }
      await render(null);
    }

    for (const [lang, title] of [['en', 'Add Account'], ['fr', 'Ajouter un compte']]) {
      await t.test(`chequing account dialog contains and restores focus in ${lang}`, async (context) => {
        document.documentElement.lang = lang;
        const localeServer = await createBankingServer();
        context.after(() => localeServer.close());
        const { ThemeProvider } = await localeServer.ssrLoadModule('/src/ThemeContext.jsx');
        const { ChequingView } = await localeServer.ssrLoadModule('/src/views/ChequingView.jsx');
        await render(React.createElement(ThemeProvider, null, React.createElement(ChequingView)));
        await finish(takeRequests(), 'Sample Cafe');
        const trigger = findButton(title);
        trigger.focus();
        await click(trigger);
        const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
        assert.equal(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, title);
        assert.equal(document.activeElement, dialog);
        const press = (key, shiftKey = false) => act(async () => {
          document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {
            key, shiftKey, bubbles: true, cancelable: true,
          }));
        });
        await press('Tab');
        assert.equal(document.activeElement, dialog.querySelector('input'));
        await press('Tab', true);
        assert.equal(document.activeElement, dialog.querySelector('button[type=submit]'));
        await press('Tab');
        assert.equal(document.activeElement, dialog.querySelector('input'));
        await press('Escape');
        assert.equal(dialog.isConnected, false);
        assert.equal(document.activeElement, trigger);
        await render(null);
      });
    }
  } finally {
    await act(async () => root.unmount());
    await server.close();
    dom.window.close();
    delete globalThis.IntersectionObserver;
  }
});
