import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  CURRENT_VERSION,
  createDefaultState,
  parseStored,
  migrate,
  normalizeState,
  serializeState,
} from '../engine/store-core.js';

test('storage key is the single versioned key', () => {
  assert.equal(STORAGE_KEY, 'ai-learn:v1');
});

test('empty storage gives defaults', () => {
  for (const raw of [null, undefined, '']) {
    const r = parseStored(raw);
    assert.equal(r.status, 'empty');
    assert.deepEqual(r.state, createDefaultState());
  }
});

test('corrupted JSON gives defaults and reports corruption', () => {
  const r = parseStored('{not json');
  assert.equal(r.status, 'corrupted');
  assert.deepEqual(r.state, createDefaultState());
});

test('non-object JSON is invalid', () => {
  for (const raw of ['42', '"x"', '[1,2]', 'null']) {
    assert.equal(parseStored(raw).status, raw === 'null' ? 'invalid' : 'invalid');
  }
});

test('round trip keeps data', () => {
  const s = createDefaultState();
  s.settings.theme = 'dark';
  s.bookmarks.push('embeddings');
  s.progress.lessons.embeddings = { completedAt: '2026-12-17' };
  const r = parseStored(serializeState(s));
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.state, s);
});

test('version 0 (unversioned) data is migrated and keeps valid fields', () => {
  const r = migrate({ settings: { theme: 'light' }, bookmarks: ['a', 3, 'b'] });
  assert.equal(r.status, 'migrated');
  assert.equal(r.state.version, CURRENT_VERSION);
  assert.equal(r.state.settings.theme, 'light');
  assert.deepEqual(r.state.bookmarks, ['a', 'b']);
});

test('data from a newer app version is not interpreted', () => {
  const r = migrate({ version: CURRENT_VERSION + 1, settings: { theme: 'dark' } });
  assert.equal(r.status, 'newer-version');
  assert.deepEqual(r.state, createDefaultState());
});

test('invalid fields are replaced with defaults, valid ones kept', () => {
  const s = normalizeState({
    version: 1,
    settings: { theme: 'purple' },
    progress: { lessons: [], quizzes: { q: 1 } },
    recent: 'nope',
  });
  assert.equal(s.settings.theme, 'system');
  assert.deepEqual(s.progress.lessons, {});
  assert.deepEqual(s.progress.quizzes, { q: 1 });
  assert.deepEqual(s.recent, []);
});

test('createDefaultState returns independent objects', () => {
  const a = createDefaultState();
  a.bookmarks.push('x');
  assert.deepEqual(createDefaultState().bookmarks, []);
});
