// The sidebar's Curriculum menu: tree, counts, locating the current page and
// the level that opens by default.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../data/levels.js';
import { topicsInModule, ALL_ENTRIES } from '../data/curriculum.js';
import { isBuilt } from '../data/lessons/index.js';
import { NAVIGATION } from '../data/navigation.js';
import { ICON_NAMES } from '../modules/icons.js';
import { buildCurriculumMenu, locateInMenu, defaultOpenLevel, moduleLabel, progressLabel } from '../engine/curriculum-menu.js';

const menu = (done = {}) => buildCurriculumMenu(LEVELS, topicsInModule, isBuilt, done);
const allDone = (ids) => Object.fromEntries(ids.map((id) => [id, { completedAt: '2026-12-21T00:00:00.000Z' }]));

test('the menu lists three levels, all 20 modules and every lesson once', () => {
  const m = menu();
  assert.deepEqual(m.map((l) => l.name), ['Beginner', 'Intermediate', 'Advanced']);
  const modules = m.flatMap((l) => l.modules);
  assert.equal(modules.length, 20);
  assert.deepEqual(modules.map((x) => x.number), Array.from({ length: 20 }, (_, i) => i + 1));
  const ids = modules.flatMap((x) => x.lessons.map((l) => l.id));
  assert.equal(ids.length, ALL_ENTRIES.length, '120 topics plus orientation');
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(modules[0].lessons[0].id, 'orientation', 'orientation is listed first in Module 1');
});

test('modules are numbered with two digits across the whole course', () => {
  assert.equal(moduleLabel(1), '01');
  assert.equal(moduleLabel(7), '07');
  assert.equal(moduleLabel(20), '20');
  const m = menu();
  assert.deepEqual(m[1].modules.map((x) => x.label), ['07', '08', '09', '10', '11', '12']);
});

test('counts are lessons completed out of lessons in the module', () => {
  const fresh = menu();
  const m1 = fresh[0].modules[0];
  assert.equal(m1.total, 6, 'orientation + topics 1–5');
  assert.equal(m1.done, 0);
  assert.equal(fresh[0].modules[5].total, 5, 'Module 6: topics 25–29');

  const done = menu({ orientation: {}, tokenization: {}, embeddings: {} });
  assert.equal(done[0].modules[0].done, 2);
  assert.equal(done[0].modules[3].done, 1);
  assert.equal(done[0].done, 3);
  assert.equal(done[0].modules[0].lessons.find((l) => l.id === 'tokenization').done, true);
  assert.equal(done[0].modules[0].lessons.find((l) => l.id === 'self-attention').done, false);
});

test('progress records for unknown or inherited keys are not counted', () => {
  const m = menu({ 'not-a-lesson': {}, ['__proto__']: {} });
  assert.equal(m.reduce((n, l) => n + l.done, 0), 0);
  const viaProto = menu(Object.create({ tokenization: {} }));
  assert.equal(viaProto[0].modules[0].done, 0);
});

test('a lesson route opens its level and module; a level route opens its level', () => {
  const m = menu();
  assert.deepEqual(locateInMenu(m, { name: 'lesson', params: { id: 'tokenization' } }), { levelId: 'beginner', moduleNumber: 1 });
  assert.deepEqual(locateInMenu(m, { name: 'lesson', params: { id: 'orientation' } }), { levelId: 'beginner', moduleNumber: 1 });
  assert.deepEqual(locateInMenu(m, { name: 'lesson', params: { id: 'bm25' } }), { levelId: 'intermediate', moduleNumber: 7 });
  assert.deepEqual(locateInMenu(m, { name: 'level', params: { id: 'advanced' } }), { levelId: 'advanced', moduleNumber: null });
  assert.equal(locateInMenu(m, { name: 'level', params: { id: 'expert' } }), null);
  assert.equal(locateInMenu(m, { name: 'lesson', params: { id: 'no-such-lesson' } }), null);
  assert.equal(locateInMenu(m, { name: 'dashboard', params: {} }), null);
});

test('by default the first level with an unfinished lesson opens', () => {
  assert.equal(defaultOpenLevel(menu()), 'beginner');
  const beginnerIds = LEVELS[0].modules.flatMap((x) => topicsInModule(x.number).map((t) => t.id));
  assert.equal(defaultOpenLevel(menu(allDone(beginnerIds))), 'intermediate');
  assert.equal(defaultOpenLevel(menu(allDone(ALL_ENTRIES.map((e) => e.id)))), 'beginner', 'all done: back to the start');
  assert.equal(defaultOpenLevel([]), null);
});

test('screen-reader progress text', () => {
  assert.equal(progressLabel(0, 7), '0 of 7 lessons done');
  assert.equal(progressLabel(1, 1), '1 of 1 lesson done');
});

test('every level names an icon that exists', () => {
  for (const level of LEVELS) assert.ok(ICON_NAMES.includes(level.icon), `${level.id} icon ${level.icon}`);
  assert.ok(ICON_NAMES.includes('chevron'));
});

test('navigation places the Curriculum menu once, after Learn, with no separate Levels group', () => {
  const headings = NAVIGATION.map((g) => g.heading);
  assert.equal(NAVIGATION.filter((g) => g.curriculum).length, 1);
  assert.equal(headings.indexOf('Curriculum'), headings.indexOf('Learn') + 1);
  assert.ok(!headings.includes('Levels'));
  assert.ok(!NAVIGATION.flatMap((g) => g.items).some((i) => i.route === 'level'), 'levels are reached through the Curriculum menu');
});
