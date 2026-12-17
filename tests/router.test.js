import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, buildHash, ROUTES } from '../modules/router.js';

test('empty hash and "#/" are the dashboard', () => {
  for (const h of ['', '#', '#/', '/']) assert.equal(parseRoute(h).name, 'dashboard');
});

test('static routes match', () => {
  assert.equal(parseRoute('#/roadmap').name, 'roadmap');
  assert.equal(parseRoute('#/code-playground').name, 'code-playground');
});

test('params are captured and decoded', () => {
  const r = parseRoute('#/track/system-design');
  assert.equal(r.name, 'track');
  assert.deepEqual(r.params, { id: 'system-design' });
  assert.deepEqual(parseRoute('#/level/a%20b').params, { id: 'a b' });
});

test('trailing slashes and duplicate slashes are tolerated', () => {
  assert.equal(parseRoute('#/roadmap/').name, 'roadmap');
  assert.equal(parseRoute('#//track//rag').params.id, 'rag');
});

test('query strings are parsed and do not affect matching', () => {
  const r = parseRoute('#/track/rag?section=visual&x=1');
  assert.equal(r.name, 'track');
  assert.deepEqual(r.query, { section: 'visual', x: '1' });
});

test('unknown paths and malformed encodings are not-found', () => {
  assert.equal(parseRoute('#/nope').name, 'not-found');
  assert.equal(parseRoute('#/track').name, 'not-found');
  assert.equal(parseRoute('#/track/rag/extra').name, 'not-found');
  assert.equal(parseRoute('#/level/%E0%A4%A').name, 'not-found');
});

test('buildHash is the inverse of parseRoute', () => {
  assert.equal(buildHash('dashboard'), '#/');
  assert.equal(buildHash('track', { id: 'rag' }), '#/track/rag');
  assert.equal(buildHash('track', { id: 'a b' }, { s: '1' }), '#/track/a%20b?s=1');
  const r = parseRoute(buildHash('level', { id: 'x/y' }));
  assert.equal(r.name, 'level');
  assert.equal(r.params.id, 'x/y');
});

test('buildHash rejects unknown routes and missing params', () => {
  assert.throws(() => buildHash('nope'));
  assert.throws(() => buildHash('track'));
});

test('every route pattern parses back to its own name', () => {
  for (const [name, pattern] of Object.entries(ROUTES)) {
    const hash = '#' + pattern.replace(/:([a-z]+)/gi, 'sample');
    assert.equal(parseRoute(hash).name, name, `pattern ${pattern}`);
  }
});
