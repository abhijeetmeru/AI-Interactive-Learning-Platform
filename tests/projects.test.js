// Every project checkpoint must be a valid exercise; every solution must pass
// its checks and every starter must fail at least one. The assembled workbench
// must run. Runs the same code the sandbox runs, in Node.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, getProject, isProjectBuilt } from '../data/projects/index.js';
import { PROMPT_WORKBENCH } from '../data/projects/prompt-workbench.js';
import { validateExerciseObject } from '../engine/lesson-schema.js';
import { getEntry } from '../data/curriculum.js';
import { isBuilt } from '../data/lessons/index.js';
import { LEVELS } from '../data/levels.js';
import { createAI } from '../playground/ai-lib.js';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

async function run(code, checkCode = '') {
  const ai = createAI();
  const logs = [];
  const console_ = { log: (...a) => logs.push(a), info() {}, warn() {}, error() {} };
  try {
    await new AsyncFunction('ai', 'console', `${code}\n;{\n${checkCode}\n}`)(ai, console_);
  } catch (err) {
    return { checks: [{ name: 'runs without throwing', pass: false, detail: err.message }], logs };
  }
  return { checks: ai.checkResults(), logs };
}

test('there is one project per level and the beginner project is built', () => {
  assert.deepEqual(PROJECTS.map((p) => p.level), ['beginner', 'intermediate', 'advanced']);
  for (const p of PROJECTS) assert.ok(LEVELS.some((l) => l.id === p.level), p.id);
  assert.equal(isProjectBuilt('prompt-workbench'), true);
  assert.equal(isProjectBuilt('ask-acme'), false);
  assert.equal(getProject('nope'), null);
});

test('prompt workbench: metadata is complete and refers to real, built lessons', () => {
  const p = PROMPT_WORKBENCH;
  for (const f of ['id', 'title', 'summary', 'goal']) assert.ok(typeof p[f] === 'string' && p[f].length > 10, f);
  assert.ok(p.rules.length >= 2);
  for (const id of p.lessons) {
    assert.ok(getEntry(id), `unknown lesson ${id}`);
    assert.ok(isBuilt(id), `lesson ${id} must be built before it is a project prerequisite`);
  }
  assert.equal(p.checkpoints.length, 5);
  assert.deepEqual(p.checkpoints.map((c) => c.difficulty), ['easy', 'easy', 'medium', 'medium', 'hard']);
  assert.equal(new Set(p.checkpoints.map((c) => c.id)).size, p.checkpoints.length);
  const covered = new Set(p.checkpoints.flatMap((c) => c.lessons));
  for (const id of covered) assert.ok(p.lessons.includes(id), `${id} is practised in a checkpoint but not listed in the project's lessons`);
});

for (const cp of PROMPT_WORKBENCH.checkpoints) {
  test(`checkpoint "${cp.id}" is a valid exercise; its solution passes and its starter fails`, async () => {
    assert.deepEqual(validateExerciseObject(cp), []);
    const solved = await run(cp.solution.code, cp.checkCode);
    assert.ok(solved.checks.length >= 4, `${cp.id}: has several checks`);
    for (const c of solved.checks) assert.ok(c.pass, `${cp.id}: solution fails "${c.name}": ${c.detail}`);
    const starter = await run(cp.starter, cp.checkCode);
    assert.ok(starter.checks.some((c) => !c.pass), `${cp.id}: the starter must fail at least one check`);
    assert.ok(starter.checks.length >= 4 && !starter.checks.some((c) => c.name === 'runs without throwing'), `${cp.id}: an unfinished starter must report which checks fail, not crash (got ${starter.checks.map((c) => c.name).join(' | ')})`);
  });
}

test('the assembled workbench runs and shows the safety layer working', async () => {
  const { checks, logs } = await run(PROMPT_WORKBENCH.assembled.code);
  assert.deepEqual(checks, []);
  const text = logs.map((l) => l.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')).join('\n');
  assert.match(text, /1\. estimate/);
  assert.match(text, /2\. classify\s+Positive/);
  assert.match(text, /3\. extract\s+\{"name":"Asha Rao"|name: 'Asha Rao'/);
  assert.match(text, /\[REDACTED\]/);
  assert.doesNotMatch(text, /ACME-STAFF-50\./);
});
