import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const root = css.match(/:root\s*\{([^}]*)\}/s)[1];
const light = css.match(/:root\[data-theme="light"\]\s*\{([^}]*)\}/s)[1];

function value(block, name) {
  const match = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(match, `Missing hex token --${name}`);
  return match[1];
}

function contrast(a, b) {
  const luminance = hex => {
    const rgb = hex.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255)
      .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('dark and light themes use accessible sky-blue accents', () => {
  for (const [name, theme] of [['dark', root], ['light', light]]) {
    const accent = value(theme, 'accent');
    const [red, green, blue] = accent.slice(1).match(/../g).map(channel => parseInt(channel, 16));
    assert.ok(blue > green && green > red && green - red > 30, `${name} accent should be sky blue, not indigo`);
    for (const surface of ['bg-page', 'bg-panel', 'bg-selected', 'portfolio-surface']) {
      assert.ok(contrast(accent, value(theme, surface)) >= 4.5, `${name} accent needs readable contrast against ${surface}`);
    }
    assert.ok(contrast(value(theme, 'accent-text'), accent) >= 4.5, `${name} button text must be readable`);
    assert.ok(contrast(value(theme, 'accent-text'), value(theme, 'accent-hover')) >= 4.5, `${name} hovered button text must be readable`);
  }
});

test('reading surfaces keep labels, financial states and input boundaries distinct', () => {
  for (const theme of [root, light]) {
    for (const surface of ['bg-page', 'bg-panel', 'bg-subtle', 'portfolio-surface']) {
      for (const ink of ['text-main', 'text-muted', 'text-fine', 'positive', 'negative', 'warning-text']) {
        assert.ok(contrast(value(theme, ink), value(theme, surface)) >= 4.5, ink + ' on ' + surface);
      }
    }
    assert.ok(contrast(value(theme, 'border-input'), value(theme, 'bg-input')) >= 3);
    assert.ok(contrast(value(theme, 'border-focus'), value(theme, 'bg-panel')) >= 3);
  }
});

test('translucent controls retain text contrast over extreme scrolling backgrounds', () => {
  const opacity = Number(root.match(/--glass-opacity:\s*(\d+)%/)[1]) / 100;
  for (const [theme, backdrop] of [[root, 255], [light, 0]]) {
    const channels = value(theme, 'bg-panel').slice(1).match(/../g);
    const composite = '#' + channels.map(channel => {
      const mixed = opacity * parseInt(channel, 16) + (1 - opacity) * backdrop;
      return Math.round(mixed).toString(16).padStart(2, '0');
    }).join('');
    for (const ink of ['text-main', 'text-muted', 'accent', 'accent-mint']) {
      assert.ok(contrast(value(theme, ink), composite) >= 4.5, ink + ' on ' + composite);
    }
  }
});

test('glass corners keep card labels and balances readable in both themes', () => {
  for (const theme of [root, light]) {
    const [, red, green, blue, percent] = theme.match(/--glass-tint: rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/);
    const tint = [red, green, blue].map(Number);
    const alpha = Number(percent) / 100;
    for (const surface of ['bg-panel', 'bg-card']) {
      const composite = '#' + value(theme, surface).slice(1).match(/../g).map((channel, i) => {
        const mixed = alpha * tint[i] + (1 - alpha) * parseInt(channel, 16);
        return Math.round(mixed).toString(16).padStart(2, '0');
      }).join('');
      for (const ink of ['text-main', 'text-muted', 'positive', 'negative', 'accent']) {
        assert.ok(contrast(value(theme, ink), composite) >= 4.5, ink + ' on ' + composite);
      }
    }
  }
});

test('hover changes the base colour without clearing glass reflections', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  for (const selector of ['button:where(:hover)', 'button.secondary:hover', 'a.button-secondary:hover',
    'nav button.selected:hover', '.overview-room-card:hover', '.collapsible-charts-header-card:hover', '.import-types button']) {
    const hover = rules.filter(([, selectors]) => selectors.includes(selector) && selectors.includes(':hover'));
    assert.ok(hover.some(([, , body]) => body.includes('background-color:')), selector);
    for (const [, , body] of hover) assert.doesNotMatch(body, /\bbackground\s*:/, selector);
  }
});

test('overview frost is optional and only blurs the backdrop of each group', () => {
  const frost = css.slice(css.indexOf('/* Fixed-size reflections'), css.indexOf('/* Registered accounts */'));
  assert.match(frost, /@media not \(prefers-reduced-transparency: reduce\)[\s\S]*@media \(forced-colors: none\)[\s\S]*@supports \(backdrop-filter:/);
  const groups = frost.match(/\.overview-page :is\(\.portfolio-summary, \.overview-rooms\)\s*\{([^}]*backdrop-filter[^}]*)\}/)?.[1];
  assert.match(groups, /background-color: color-mix\([^;]*transparent\)/);
  assert.match(groups, /backdrop-filter: blur\(/);
  assert.doesNotMatch(groups, /\sfilter:|\sopacity:/);
});

test('shared frost keeps the stronger overlay tint and excludes transaction rows and inputs', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*backdrop-filter:[^{}]*)\}/g)];
  const shared = rules.find(([, selectors]) => selectors.includes('.registered-summary'));
  assert.ok(shared);
  for (const selector of ['.workspace-sidebar', '.workspace-drawer', '.modal-dialog', '.ledger-tools']) {
    assert.ok(shared[1].includes(selector), selector);
  }
  assert.match(shared[2], /var\(--frost-opacity,/);
  assert.match(css, /\.workspace-drawer, \.modal-dialog\s*\{\s*--frost-opacity: var\(--glass-opacity\)/);
  for (const [, selectors] of rules) {
    assert.doesNotMatch(selectors, /\.ledger-rows|\.registered-ledger|\b(?:table|input|textarea)\b/);
  }
});

test('import choices keep the selection accent without extra frost on each tile', () => {
  const frost = css.slice(css.indexOf('/* Fixed-size reflections'), css.indexOf('/* Registered accounts */'));
  assert.doesNotMatch(frost, /\.import-types\b|\.import-type-panel\b/);
  assert.match(css, /\.import-types button\[aria-pressed="true"\]\s*\{[^}]*border-color: var\(--accent\)/);
});
