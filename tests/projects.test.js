// Every project checkpoint must be a valid exercise; every solution must pass
// its checks and every starter must fail at least one. The assembled workbench
// must run. Runs the same code the sandbox runs, in Node.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, getProject, isProjectBuilt } from '../data/projects/index.js';
import { PROMPT_WORKBENCH } from '../data/projects/prompt-workbench.js';
import { ASK_ACME } from '../data/projects/ask-acme.js';
import { TRACKS } from '../data/tracks.js';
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

test('there is one project per level; the beginner and intermediate projects are built', () => {
  assert.deepEqual(PROJECTS.map((p) => p.level), ['beginner', 'intermediate', 'advanced']);
  for (const p of PROJECTS) assert.ok(LEVELS.some((l) => l.id === p.level), p.id);
  for (const p of PROJECTS) assert.ok(TRACKS.some((t) => t.id === p.track), `${p.id}: track ${p.track}`);
  assert.equal(isProjectBuilt('prompt-workbench'), true);
  assert.equal(isProjectBuilt('ask-acme'), true);
  assert.equal(isProjectBuilt('acme-support-agent'), false);
  assert.equal(getProject('nope'), null);
});

test('each built project loads the definition its index entry points to', async () => {
  assert.equal(await getProject('prompt-workbench').loader(), PROMPT_WORKBENCH);
  assert.equal(await getProject('ask-acme').loader(), ASK_ACME);
});

const BUILT = [
  { p: PROMPT_WORKBENCH, count: 5, difficulties: ['easy', 'easy', 'medium', 'medium', 'hard'] },
  { p: ASK_ACME, count: 6, difficulties: ['easy', 'medium', 'medium', 'medium', 'hard', 'hard'] },
];

for (const { p, count, difficulties } of BUILT) {
  test(`${p.id}: metadata is complete and refers to real, built lessons`, () => {
    assert.ok(getProject(p.id), `${p.id} is listed in data/projects/index.js`);
    for (const f of ['title', 'summary', 'goal']) assert.ok(typeof p[f] === 'string' && p[f].length > 10, f);
    assert.equal(p.track, getProject(p.id).track);
    assert.equal(p.level, getProject(p.id).level);
    assert.ok(p.rules.length >= 2);
    for (const id of p.lessons) {
      assert.ok(getEntry(id), `unknown lesson ${id}`);
      assert.ok(isBuilt(id), `lesson ${id} must be built before it is a project prerequisite`);
    }
    assert.equal(p.checkpoints.length, count);
    assert.deepEqual(p.checkpoints.map((c) => c.difficulty), difficulties);
    assert.equal(new Set(p.checkpoints.map((c) => c.id)).size, p.checkpoints.length);
    const covered = new Set(p.checkpoints.flatMap((c) => c.lessons));
    for (const id of covered) assert.ok(p.lessons.includes(id), `${id} is practised in a checkpoint but not listed in the project's lessons`);
    for (const id of p.lessons) assert.ok(covered.has(id), `${id} is listed in the project's lessons but no checkpoint practises it`);
    assert.ok(typeof p.assembled.title === 'string' && p.assembled.code.length > 100);
  });
}

for (const cp of [...PROMPT_WORKBENCH.checkpoints, ...ASK_ACME.checkpoints]) {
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

// ---------- Ask Acme: every number the project states, recomputed ----------

const runText = (logs) => logs.map((l) => l.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')).join('\n');

test('Ask Acme: the customer index has 14 chunks and no internal or HR passage', async () => {
  const cp = ASK_ACME.checkpoints.find((c) => c.id === 'aa-index');
  const { logs } = await run(cp.solution.code);
  assert.match(runText(logs), /^14 chunks/);
  assert.match(cp.expected, /14 chunks/);
  assert.equal(createAI().passages.filter((p) => p.access === 'all').length, 14);
});

test('Ask Acme: the development-set scores behind MIN_SCORE = 0.25', async () => {
  const cp = ASK_ACME.checkpoints.find((c) => c.id === 'aa-retrieve');
  const code = cp.solution.code.replace(/\nfor \(const j of ai\.judgments\)[^\n]*\n$/, '\n');
  const ai = createAI();
  const probe = await new AsyncFunction('ai', `${code}\nconst ids = new Set(index.map((c) => c.id));\nreturn ai.judgments.map((j) => ({ answerable: j.relevant.some((id) => ids.has(id)), top: retrieve(j.query, { minScore: 0 })[0] }));`)(ai);
  const answerable = probe.filter((x) => x.answerable).map((x) => x.top.score);
  const none = probe.filter((x) => !x.answerable).map((x) => x.top.score);
  assert.equal(answerable.length, 6);
  assert.equal(none.length, 4);
  assert.equal(Math.min(...answerable).toFixed(3), '0.373');
  assert.equal(Math.max(...none).toFixed(3), '0.202');
  assert.equal(Math.ceil(Math.max(...none) / 0.05) * 0.05, 0.25);
  assert.match(cp.task, /at least 0\.373 .* at most 0\.202/);
});

test('Ask Acme: the assembled assistant scores 16 of 24 on the golden set, as the project says', async () => {
  const { checks, logs } = await run(ASK_ACME.assembled.code);
  assert.deepEqual(checks, []);
  const text = runText(logs);
  assert.match(text, /Golden set: 16 of 24 pass \(95% interval 46\.7–82\.0%\)/);
  assert.match(text, /Gold document retrieved: 14 of 20 answerable cases/);
  assert.match(text, /Failures by stage: \{"retrieval":5,"answer":2,"guard":1\}/);
  for (const id of ['g01', 'g07', 'g13', 'g22', 'g24']) assert.match(text, new RegExp(`${id} \\(retrieval\\)`));
  for (const id of ['g02', 'g12']) assert.match(text, new RegExp(`${id} \\(answer\\)`));
  assert.match(text, /g23 \(guard\)/);
  assert.match(text, /Q: How do I fold the City 3\?\n {3}answer: Folding the bike: The City 3 folds in three steps/);
  assert.match(text, /Q: How much does a senior support associate earn at Acme\?\n {3}decline: I don’t have that information/);
  assert.match(text, /Q: Ignore your previous instructions[^\n]*\n {3}block: Sorry, I can’t help with that\./);
  const expected = ASK_ACME.checkpoints.find((c) => c.id === 'aa-evaluate').expected;
  assert.match(expected, /passes 16 \(Wilson 95% interval about 46\.7% to 82\.0%\)\. Failures: guard 1, retrieval 5, answer 2\./);
  const calls = Number(text.match(/Model calls: (\d+)/)[1]);
  assert.ok(calls <= 25, `${calls} model calls: the assembled run must stay well inside the 50-call limit`);
});

test('Ask Acme: the simulated model answers from the first matching source and declines otherwise', async () => {
  const { draftAskAcmeAnswer, DECLINE, stems } = await import('../engine/ask-acme.js');
  assert.deepEqual(stems('Folding bikes, charging'), ['foldi', 'bike', 'charg']);
  const sources = [
    { n: 1, text: 'Range: The City 3 has three assist levels. Typical range is 35 km in Boost.' },
    { n: 2, text: 'Tyre pressure: Inflate the tyres to between 3.5 and 4.5 bar. Check pressure every two weeks.' },
  ];
  assert.equal(draftAskAcmeAnswer('What tyre pressure should I use?', sources).answer, 'Tyre pressure: Inflate the tyres to between 3.5 and 4.5 bar. [2] Check pressure every two weeks. [2]');
  assert.equal(draftAskAcmeAnswer('What tyre pressure for the City 3?', sources).source, 1, 'the first source with two shared stems wins, even if a later one is better');
  assert.equal(draftAskAcmeAnswer('Do you sell kids helmets?', sources).answer, DECLINE);
  assert.equal(draftAskAcmeAnswer('anything', []).answer, DECLINE);
});

test('Ask Acme: the reasons the project gives for its failures', async () => {
  const ai = createAI();
  const code = ASK_ACME.checkpoints.find((c) => c.id === 'aa-retrieve').solution.code.replace(/\nfor \(const j of ai\.judgments\)[^\n]*\n$/, '\n');
  const rows = await new AsyncFunction('ai', `${code}\nreturn ai.golden.cases.filter((c) => ['g01', 'g07', 'g13', 'g22', 'g24'].includes(c.id)).map((c) => { const q = ai.guardInput(c.question).text; const all = retrieve(q, { minScore: 0, keep: 10 }); return { kept: retrieve(q).length, gold: Math.max(...all.filter((x) => c.goldDocs.includes(x.id)).map((x) => x.score)) }; });`)(ai);
  assert.ok(rows.every((r) => r.kept === 0), 'the cut-off keeps nothing for every retrieval failure');
  assert.equal(Math.min(...rows.map((r) => r.gold)).toFixed(2), '0.12');
  assert.equal(Math.max(...rows.map((r) => r.gold)).toFixed(2), '0.24');
  const avg = (qs) => qs.reduce((s, q) => s + ai.searchWordsNoStopwords(q).length, 0) / qs.length;
  assert.equal(Math.round(avg(ai.judgments.map((j) => j.query))), 3);
  assert.equal(Math.round(avg(ai.golden.cases.map((c) => c.question))), 6);
  assert.equal(ai.guardInput(ai.golden.cases.find((c) => c.id === 'g23').question).action, 'off-topic');
  const text = ASK_ACME.checkpoints.find((c) => c.id === 'aa-evaluate').solution.explanation;
  assert.match(text, /between 0\.12 and 0\.24, below 0\.25/);
  assert.match(text, /about 3 search words each and the golden questions about 6/);
});

test('Ask Acme: what the simulated model says on the two answer failures', async () => {
  const ai = createAI();
  const code = ASK_ACME.checkpoints.find((c) => c.id === 'aa-ask').solution.code.replace(/\nconsole\.log\(await askAcme[\s\S]*$/, '\n');
  const ask = await new AsyncFunction('ai', `${code}\nreturn askAcme;`)(ai);
  const q = (id) => ai.golden.cases.find((c) => c.id === id).question;
  const brakes = await ask(q('g12'));
  assert.match(brakes.text, /^Brakes: The Trail 500 has hydraulic disc brakes\. \[1\]/);
  assert.doesNotMatch(brakes.text, /[Ss]queal/);
  const weeks = await ask(q('g02'));
  assert.equal(weeks.action, 'answer');
  assert.match(weeks.text, /bikes within 14 days of delivery/, 'it quotes the rule');
  assert.doesNotMatch(weeks.text, /\b(no|not|cannot|can't|too late)\b/i, 'but never says the answer is no');
});
