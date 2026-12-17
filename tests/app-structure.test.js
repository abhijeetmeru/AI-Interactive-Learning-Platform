// Structural checks: data consistency, navigation ↔ routes ↔ pages, and the
// rule that /engine contains no DOM code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS, countTopics } from '../data/levels.js';
import { TRACKS } from '../data/tracks.js';
import { NAVIGATION } from '../data/navigation.js';
import { PLANNED_SECTIONS, MILESTONES, CURRENT_MILESTONE } from '../data/build-status.js';
import { ROUTES, buildHash, parseRoute } from '../modules/router.js';
import { PAGE_LOADERS } from '../modules/pages/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the curriculum has exactly 120 topics, numbered 1..120 without gaps', () => {
  assert.equal(countTopics(), 120);
  const modules = LEVELS.flatMap((l) => l.modules);
  let expected = 1;
  modules.forEach((m, i) => {
    assert.equal(m.number, i + 1, 'modules numbered in order');
    assert.equal(m.firstTopic, expected, `module ${m.number} starts where the previous ended`);
    assert.ok(m.lastTopic >= m.firstTopic);
    expected = m.lastTopic + 1;
  });
  assert.equal(modules.length, 20);
});

test('six tracks with unique ids', () => {
  assert.equal(TRACKS.length, 6);
  assert.equal(new Set(TRACKS.map((t) => t.id)).size, 6);
});

test('every navigation item resolves to its own route', () => {
  for (const item of NAVIGATION.flatMap((g) => g.items)) {
    assert.ok(item.route in ROUTES, `route ${item.route} exists`);
    const hash = buildHash(item.route, item.params);
    assert.equal(parseRoute(hash).name, item.route);
  }
});

test('every route (and not-found) has a page loader', () => {
  for (const name of [...Object.keys(ROUTES), 'not-found']) {
    assert.equal(typeof PAGE_LOADERS[name], 'function', `page for ${name}`);
  }
});

test('planned sections point at real, future milestones', () => {
  const numbers = MILESTONES.map((m) => m.number);
  for (const [name, p] of Object.entries(PLANNED_SECTIONS)) {
    assert.ok(numbers.includes(p.milestone), `${name} milestone exists`);
    assert.ok(p.milestone > CURRENT_MILESTONE, `${name} is still planned (else build it or remove it)`);
  }
});

function jsFiles(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? jsFiles(p) : p.endsWith('.js') ? [p] : [];
  });
}

test('/engine has no DOM or browser-global code', () => {
  const forbidden = /\b(document|window|localStorage|navigator)\s*\.|\bHTMLElement\b/;
  for (const file of jsFiles(join(root, 'engine'))) {
    const code = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '') // block comments
      .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""') // string literals (prose may mention "window" etc.)
      .replace(/\/\/.*$/gm, ''); // line comments
    assert.doesNotMatch(code, forbidden, file);
  }
});

test('UI code never assigns innerHTML (data must not inject markup)', () => {
  for (const dir of ['modules', 'visualizations', 'playground', 'exercises']) {
    for (const file of jsFiles(join(root, dir))) {
      assert.doesNotMatch(readFileSync(file, 'utf8'), /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML/, file);
    }
  }
  assert.doesNotMatch(readFileSync(join(root, 'app.js'), 'utf8'), /\.innerHTML\s*=/);
});
