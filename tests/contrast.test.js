// Reads colour tokens from styles.css and checks WCAG contrast for every
// foreground/background pair the UI uses, in both themes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'styles.css'), 'utf8');

function tokens(selector) {
  const start = css.indexOf(selector + ' {');
  assert.ok(start >= 0, `block ${selector} found`);
  const body = css.slice(start, css.indexOf('}', start));
  const out = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}

const light = tokens(':root');
const dark = { ...light, ...tokens(":root[data-theme='dark']") };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

test('contrast formula matches known values', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(1), '21.0');
  assert.equal(contrast('#777777', '#ffffff').toFixed(2), '4.48');
});

const TEXT_ON_SURFACES = [
  'text',
  'text-muted',
  'accent',
  'track-llm',
  'track-rag',
  'track-agents',
  'track-security',
  'track-system-design',
  'track-evals',
  'label-simulated',
  'label-precomputed',
  'label-illustrative',
];

for (const [name, t] of [['light', light], ['dark', dark]]) {
  test(`${name} theme: text tokens meet AA (4.5:1) on bg, surface and surface-2`, () => {
    for (const fg of TEXT_ON_SURFACES) {
      for (const bg of ['bg', 'surface', 'surface-2']) {
        const c = contrast(t[fg], t[bg]);
        assert.ok(c >= 4.5, `${fg} ${t[fg]} on ${bg} ${t[bg]} = ${c.toFixed(2)}`);
      }
    }
  });

  test(`${name} theme: accent button text meets AA`, () => {
    const c = contrast(t['accent-text'], t.accent);
    assert.ok(c >= 4.5, `accent-text on accent = ${c.toFixed(2)}`);
  });

  test(`${name} theme: accent on accent-soft (active nav) meets AA`, () => {
    const c = contrast(t.accent, t['accent-soft']);
    assert.ok(c >= 4.5, `accent on accent-soft = ${c.toFixed(2)}`);
  });

  test(`${name} theme: visualization state colours are distinguishable from the surface (3:1, non-text)`, () => {
    for (const s of ['selected', 'relevant', 'irrelevant', 'attack', 'blocked']) {
      const c = contrast(t[`viz-${s}`], t.surface);
      assert.ok(c >= 3, `viz-${s} on surface = ${c.toFixed(2)}`);
    }
  });
}

test('symbols on visualization swatches stay readable (3:1, large bold glyphs)', () => {
  for (const s of ['selected', 'relevant', 'irrelevant', 'attack', 'blocked']) {
    const cl = contrast('#ffffff', light[`viz-${s}`]);
    const cd = contrast('#0b1020', dark[`viz-${s}`]);
    assert.ok(cl >= 3, `white on light viz-${s} = ${cl.toFixed(2)}`);
    assert.ok(cd >= 3, `dark glyph on dark viz-${s} = ${cd.toFixed(2)}`);
  }
});
