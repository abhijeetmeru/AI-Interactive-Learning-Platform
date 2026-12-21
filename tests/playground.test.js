// Code Playground: module collection for the sandbox, console serialization,
// and every predefined example running cleanly against the `ai` library.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectModules, resolvePath } from '../playground/module-graph.js';
import { serialize, userLine } from '../playground/worker-runtime.js';
import { createAI, LIMITS } from '../playground/ai-lib.js';
import { PLAYGROUND_EXAMPLES } from '../playground/examples.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readText = (p) => readFile(join(root, p), 'utf8');

test('resolvePath follows relative specifiers', () => {
  assert.equal(resolvePath('playground/ai-lib.js', '../engine/cost.js'), 'engine/cost.js');
  assert.equal(resolvePath('engine/mock-llm/index.js', './scenarios.js'), 'engine/mock-llm/scenarios.js');
});

test('the ai library collects into dependency order with every import rewritten', async () => {
  const mods = await collectModules('playground/ai-lib.js', readText);
  assert.equal(mods.at(-1).path, 'playground/ai-lib.js');
  const index = new Map(mods.map((m, i) => [m.path, i]));
  for (const [i, m] of mods.entries()) {
    // No relative static imports remain; every placeholder points to an earlier module.
    assert.doesNotMatch(m.source, /^\s*(import|export)[^;]*from\s+['"]\.{1,2}\//m, `${m.path} still has a relative import`);
    for (const [, n] of m.source.matchAll(/@@MOD:(\d+)@@/g)) assert.ok(Number(n) < i, `${m.path} imports a later module`);
  }
  assert.ok(index.has('engine/mock-llm/index.js'));
  assert.ok(index.has('assets/vendor/js-tiktoken/o200k_base.js'));
  // No DOM modules leak into the sandbox library.
  assert.ok(![...index.keys()].some((p) => p.startsWith('modules/')));
});

test('collectModules detects import cycles', async () => {
  const files = { 'a.js': "import { b } from './b.js';", 'b.js': "import { a } from './a.js';" };
  await assert.rejects(collectModules('a.js', async (p) => files[p]), /cycle/);
});

test('serialize handles primitives, objects, arrays, maps, errors and cycles', () => {
  assert.deepEqual(serialize('hi'), { t: 'string', v: 'hi' });
  assert.deepEqual(serialize(NaN), { t: 'number', v: 'NaN' });
  assert.deepEqual(serialize(undefined), { t: 'undefined' });
  assert.equal(serialize(() => 1).t, 'function');
  assert.deepEqual(serialize(new TypeError('bad')), { t: 'error', name: 'TypeError', message: 'bad', code: undefined });
  const big = serialize(new Array(500).fill(1));
  assert.equal(big.len, 500);
  assert.equal(big.items.length, 100);
  const cyc = { a: 1 };
  cyc.self = cyc;
  assert.deepEqual(serialize(cyc).entries[1], ['self', { t: 'circular' }]);
  assert.equal(serialize(new Map([[1, 'x']])).size, 1);
  assert.equal(serialize(new Float32Array(3)).kind, 'Float32Array');
  assert.equal(serialize({ a: { b: { c: { d: { e: 1 } } } } }).entries[0][1].entries[0][1].entries[0][1].entries[0][1].t, 'truncated');
  // shared (non-circular) references are shown in full both times
  const shared = { x: 1 };
  assert.equal(serialize([shared, shared]).items[1].t, 'object');
});

test('userLine finds the line of an error in the learner module', () => {
  const stack = 'ReferenceError: x\n    at blob:null/abc-123:3:11\n    at async run (blob:null/lib:9:1)';
  assert.deepEqual(userLine(stack, 'blob:null/abc-123'), { line: 3, column: 11 });
  assert.equal(userLine(stack, 'blob:null/other'), null);
});

/** Run example code the way the sandbox does: `ai` global, top-level await. */
async function runExample(code) {
  const logs = [];
  const fakeConsole = { log: (...a) => logs.push(a), info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const ai = createAI();
  await new AsyncFunction('ai', 'console', code)(ai, fakeConsole);
  return { logs, ai };
}

for (const ex of PLAYGROUND_EXAMPLES.filter((e) => e.id !== 'infinite-loop')) {
  test(`example "${ex.title}" runs without errors and prints output`, async () => {
    const { logs } = await runExample(ex.code);
    assert.ok(logs.length > 0, 'prints something');
  });
}

test('examples are deterministic', async () => {
  const ex = PLAYGROUND_EXAMPLES.find((e) => e.id === 'temperature');
  const a = await runExample(ex.code);
  const b = await runExample(ex.code);
  assert.deepEqual(a.logs, b.logs);
});

test('example ids are unique and the infinite-loop example really loops', () => {
  assert.equal(new Set(PLAYGROUND_EXAMPLES.map((e) => e.id)).size, PLAYGROUND_EXAMPLES.length);
  assert.match(PLAYGROUND_EXAMPLES.find((e) => e.id === 'infinite-loop').code, /while \(true\) \{\}/);
});

test('ai library enforces the model call limit', async () => {
  const ai = createAI();
  for (let i = 0; i < LIMITS.modelCallsPerRun; i++) await ai.chat({ messages: [{ role: 'user', content: 'hi' }] });
  await assert.rejects(ai.chat({ messages: [{ role: 'user', content: 'hi' }] }), (e) => e.code === 'call_limit');
});

test('runAgent answers after a tool result, and stops at maxSteps otherwise', async () => {
  const ai = createAI();
  const r = await ai.runAgent({
    messages: [{ role: 'user', content: 'What is the weather in Pune?' }],
    tools: [{ name: 'get_weather', description: 'weather', parameters: {} }],
    executors: { get_weather: ({ city }) => ({ city, temp_c: 30, condition: 'hazy' }) },
    maxSteps: 3,
  });
  assert.equal(r.stopReason, 'answered');
  assert.equal(r.final, 'It is 30°C and hazy in Pune right now.');
  const capped = await ai.runAgent({ messages: [{ role: 'user', content: 'What is the weather in Pune?' }], tools: [{ name: 'get_weather' }], executors: {}, maxSteps: 1 });
  assert.equal(capped.stopReason, 'max_steps');
});

test('every lesson\u2019s playground examples run without errors and print output', async () => {
  const { LESSON_LOADERS, loadLesson } = await import('../data/lessons/index.js');
  for (const id of Object.keys(LESSON_LOADERS)) {
    const lesson = await loadLesson(id);
    for (const block of Object.values(lesson.sections).flat().filter((b) => b.type === 'playground')) {
      for (const ex of block.examples) {
        const logs = [];
        const c = { log: (...a) => logs.push(a), table: (...a) => logs.push(a), info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a), debug() {} };
        const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
        await assert.doesNotReject(new AsyncFunction('ai', 'console', ex.code)(createAI(), c), `${id}/${ex.id} throws`);
        assert.ok(logs.length > 0, `${id}/${ex.id} prints something`);
      }
    }
  }
});
