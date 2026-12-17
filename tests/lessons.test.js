// Curriculum completeness and lesson correctness:
// - all 120 topics exist with track, module and easy example
// - every built lesson validates against the schema
// - every numeric claim (lesson.checks) matches what the engine computes
// - every calculate/predict exercise answer matches the engine
// - every build solution passes its checks; every starter fails at least one
// - every quiz question has exactly one correct answer (schema)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURRICULUM, ORIENTATION, ALL_ENTRIES, getEntry } from '../data/curriculum.js';
import { LEVELS } from '../data/levels.js';
import { LESSON_LOADERS, loadLesson } from '../data/lessons/index.js';
import { validateLesson, TRACK_IDS, SECTIONS } from '../engine/lesson-schema.js';
import { createAI } from '../playground/ai-lib.js';

test('curriculum has all 120 topics, numbered 1–120, plus orientation', () => {
  assert.equal(CURRICULUM.length, 120);
  CURRICULUM.forEach((t, i) => assert.equal(t.topic, i + 1));
  assert.equal(ORIENTATION.topic, 0);
  assert.equal(new Set(ALL_ENTRIES.map((e) => e.id)).size, ALL_ENTRIES.length, 'ids are unique');
});

test('every topic has a valid track, a module matching levels.js, a title and an easy example', () => {
  for (const t of ALL_ENTRIES) {
    assert.ok(TRACK_IDS.includes(t.track), `${t.id}: track ${t.track}`);
    assert.ok(t.title.length > 2 && t.easyExample.length > 20, `${t.id}: title/easy example`);
    assert.match(t.id, /^[a-z0-9-]+$/, `${t.id}: id is a URL-safe slug`);
    if (t.topic > 0) {
      const mod = LEVELS.flatMap((l) => l.modules).find((m) => m.number === t.module);
      assert.ok(t.topic >= mod.firstTopic && t.topic <= mod.lastTopic, `${t.id} in module ${t.module}`);
    }
  }
});

test('every track has topics, and tool/standard topics are flagged', () => {
  for (const id of TRACK_IDS) assert.ok(CURRICULUM.some((t) => t.track === id), `track ${id} has topics`);
  for (const id of ['pgvector', 'langgraph', 'openai-agents-sdk', 'mcp-servers', 'a2a-protocol', 'agent-skills', 'vllm', 'langfuse', 'opentelemetry-llms', 'owasp-top-10-llm']) {
    assert.equal(getEntry(id).tool, true, `${id} is flagged as a tool lesson`);
  }
});

test('every registered lesson is in the curriculum', () => {
  for (const id of Object.keys(LESSON_LOADERS)) assert.ok(getEntry(id), id);
});

/** Compare numbers (with tolerance), arrays and strings. */
function assertMatches(actual, expected, tol, label) {
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual) || ArrayBuffer.isView(actual), `${label}: expected an array`);
    assert.equal(actual.length, expected.length, `${label}: length`);
    expected.forEach((e, i) => assertMatches(actual[i], e, tol, `${label}[${i}]`));
  } else if (typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) <= (tol ?? 1e-9) + 1e-12, `${label}: ${actual} ≈ ${expected} (±${tol ?? 0})`);
  } else assert.deepEqual(actual, expected, label);
}

/** Run exercise code with check code the way the sandbox does; return the recorded checks. */
async function runChecks(code, checkCode) {
  const ai = createAI();
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const quiet = { log() {}, info() {}, warn() {}, error() {} };
  try {
    await new AsyncFunction('ai', 'console', `${code}\n;{\n${checkCode}\n}`)(ai, quiet);
  } catch (err) {
    return [{ name: 'runs without throwing', pass: false, detail: err.message }];
  }
  return ai.checkResults();
}

for (const id of Object.keys(LESSON_LOADERS)) {
  test(`lesson "${id}" validates against the schema`, async () => {
    const lesson = await loadLesson(id);
    assert.deepEqual(validateLesson(lesson, getEntry(id)), []);
    for (const ref of [...lesson.prerequisites, ...lesson.related]) assert.ok(getEntry(ref), `${id} refers to unknown lesson "${ref}"`);
    // every section is present in the canonical order
    assert.deepEqual(Object.keys(lesson.sections), SECTIONS.map((s) => s.key));
  });

  test(`lesson "${id}": numeric claims match the engine`, async () => {
    const lesson = await loadLesson(id);
    for (const c of lesson.checks ?? []) assertMatches(await c.compute(), c.expected, c.tolerance, `${id}/${c.id}`);
  });

  test(`lesson "${id}": exercise answers match the engine`, async () => {
    const lesson = await loadLesson(id);
    for (const ex of lesson.exercises) {
      if (ex.type === 'calculate') assert.ok(Math.abs((await ex.verify()) - ex.answer) <= ex.tolerance, `${ex.id}: answer ${ex.answer} vs engine ${await ex.verify()}`);
      if ((ex.type === 'predict' || ex.type === 'design') && ex.verify) {
        assert.equal(await ex.verify(), ex.options.find((o) => o.correct).text, `${ex.id}: the marked correct option is what the engine computes`);
      }
    }
  });

  test(`lesson "${id}": build solutions pass, starters fail`, async () => {
    const lesson = await loadLesson(id);
    for (const ex of lesson.exercises.filter((e) => e.type === 'build' || e.type === 'fix-bug')) {
      const solved = await runChecks(ex.solution.code, ex.checkCode);
      assert.ok(solved.length > 0, `${ex.id}: check code records checks`);
      for (const c of solved) assert.ok(c.pass, `${ex.id}: solution fails "${c.name}": ${c.detail}`);
      const starter = await runChecks(ex.starter, ex.checkCode);
      assert.ok(starter.some((c) => !c.pass), `${ex.id}: the starter code should fail at least one check`);
    }
  });
}

test('validateLesson catches common mistakes', () => {
  const errors = validateLesson({ id: 'embeddings', topic: 17, title: 'x', track: 'rag', level: 'beginner', module: 4, summary: 's' }, getEntry('embeddings'));
  assert.ok(errors.some((e) => e.includes('sections')));
  assert.ok(validateLesson({ id: 'pgvector', topic: 30, track: 'rag', level: 'intermediate', module: 7 }, getEntry('pgvector')).some((e) => e.includes('checked')));
});
