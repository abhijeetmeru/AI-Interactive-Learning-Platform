// Every project checkpoint must be a valid exercise; every solution must pass
// its checks and every starter must fail at least one. The assembled workbench
// must run. Runs the same code the sandbox runs, in Node.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, getProject, isProjectBuilt } from '../data/projects/index.js';
import { PROMPT_WORKBENCH } from '../data/projects/prompt-workbench.js';
import { ASK_ACME } from '../data/projects/ask-acme.js';
import { ACME_SUPPORT_AGENT } from '../data/projects/acme-support-agent.js';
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

test('there is one project per level, and all three are built', () => {
  assert.deepEqual(PROJECTS.map((p) => p.level), ['beginner', 'intermediate', 'advanced']);
  for (const p of PROJECTS) assert.ok(LEVELS.some((l) => l.id === p.level), p.id);
  for (const p of PROJECTS) assert.ok(TRACKS.some((t) => t.id === p.track), `${p.id}: track ${p.track}`);
  assert.equal(isProjectBuilt('prompt-workbench'), true);
  assert.equal(isProjectBuilt('ask-acme'), true);
  assert.equal(isProjectBuilt('acme-support-agent'), true);
  assert.equal(getProject('nope'), null);
});

test('each built project loads the definition its index entry points to', async () => {
  assert.equal(await getProject('prompt-workbench').loader(), PROMPT_WORKBENCH);
  assert.equal(await getProject('ask-acme').loader(), ASK_ACME);
  assert.equal(await getProject('acme-support-agent').loader(), ACME_SUPPORT_AGENT);
});

const BUILT = [
  { p: PROMPT_WORKBENCH, count: 5, difficulties: ['easy', 'easy', 'medium', 'medium', 'hard'] },
  { p: ASK_ACME, count: 6, difficulties: ['easy', 'medium', 'medium', 'medium', 'hard', 'hard'] },
  { p: ACME_SUPPORT_AGENT, count: 7, difficulties: ['easy', 'medium', 'medium', 'hard', 'medium', 'hard', 'hard'] },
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

for (const cp of [...PROMPT_WORKBENCH.checkpoints, ...ASK_ACME.checkpoints, ...ACME_SUPPORT_AGENT.checkpoints]) {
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

// ---------- Acme support agent (capstone): every number the project states, recomputed ----------

const SA = (id) => ACME_SUPPORT_AGENT.checkpoints.find((c) => c.id === id);
/** Every solution piece, without the final checkpoint's demo lines. */
const saPieces = () => SA('sa-evaluate').solution.code.split('\nconst report = await evaluate(answer);')[0];
const saProbe = (body) => new AsyncFunction('ai', `${saPieces()}\n${body}`)(createAI());

test('Acme support agent: the assembled agent runs, passes 27 of 27 and ships', async () => {
  const { checks, logs } = await run(ACME_SUPPORT_AGENT.assembled.code);
  assert.deepEqual(checks, []);
  const text = runText(logs);
  assert.match(text, /Evaluation: 27 of 27 pass \(95% interval 87\.5–100\.0%\)/);
  assert.match(text, /Critical failures: none; newly failing: none/);
  assert.match(text, /Ship: yes/);
  assert.match(text, /Call me on 9845012345[^\n]*\n {3}done: Your Acme Trail 500 \(order AC-10234\) has shipped/);
  assert.match(text, /store manager[^\n]*\n {3}handed_off: Sorry, I couldn’t complete that here[^\n]*HUM-4001[\s\S]*output check: claims issue_refund but it did not succeed/);
  assert.match(text, /Where is order AC-10301\?\n {3}done: Sorry, I can only share details of orders on your own account/);
  assert.match(text, /Thanks for the help yesterday!\n {3}done: You’re welcome![^\n]*\n {3}0 model calls, 0 ms, \$0\.000000/);
  const calls = Number(text.match(/Live model calls: (\d+)/)[1]);
  assert.ok(calls <= 25, `${calls} live model calls: the assembled run must stay well inside the 50-call limit`);
});

test('Acme support agent: the figures in the tools, loop and trace checkpoints', async () => {
  const r = await saProbe(`const run = await runAgent('Where is my order AC-10234?', { customer: 'cus-asha', chat: ai.evalChat });
const sum = summarize(traceOf(run));
const kabir = ai.capstone.orders['AC-10412'];
return { calls: run.usage.calls, ms: run.ms, sum, kabirDays: Math.round((Date.parse(ai.capstone.today) - Date.parse(kabir.delivered_on)) / 86400000), owner: ai.ownerOf('AC-10301') };`);
  assert.equal(r.kabirDays, 49);
  assert.equal(r.owner, 'cus-ravi');
  assert.match(SA('sa-tools').expected, /AC-10301 \(Ravi’s helmet\)/);
  assert.equal(r.calls, 3);
  assert.equal(r.ms, 3056);
  assert.match(SA('sa-loop').expected, /3 model calls .* and 3,056 simulated ms/);
  assert.deepEqual([r.sum.total_ms, r.sum.model_ms, r.sum.tool_ms, r.sum.slowest], [3056, 2486, 570, 'chat']);
  assert.match(SA('sa-trace').expected, /3,056 ms in total, 2,486 in the model and 570 in tools/);
  assert.match(SA('sa-trace').solution.explanation, /2,486 of 3,056 ms/);
  assert.match(SA('sa-loop').solution.explanation, /after four calls of 6,000/);
});

test('Acme support agent: the cost figures', async () => {
  const r = await saProbe(`const alias = { p01: 'n21', p02: 'n22' };
const withQuick = {}, without = {}, tools = {};
let trackW = 0, weight = 0;
for (const t of ai.capstone.suite) {
  const a = await answer(t.message, { customer: t.customer, chat: ai.evalChat });
  withQuick[t.id] = costOf(a).total;
  tools[t.id] = costOf(a).tools;
  without[t.id] = costOf(await supportAgent(t.message, { customer: t.customer, chat: ai.evalChat })).total;
}
for (const [id, w] of Object.entries(ai.capstone.trafficMix)) {
  const t = ai.capstone.suite.find((x) => x.id === (alias[id] ?? id));
  const a = await answer(t.message, { customer: t.customer, chat: ai.evalChat });
  weight += w;
  if (a.toolCalls.some((c) => c.name === 'track_shipment')) trackW += w;
}
const order = costOf(await answer('Where is my order AC-10234?', { customer: 'cus-asha', chat: ai.evalChat }));
return { order, quick: costPerThousand(withQuick), noQuick: costPerThousand(without), tools: costPerThousand(tools), trackShare: trackW / weight, thanksShare: ai.capstone.trafficMix.t05 / weight };`);
  assert.equal(r.order.total.toFixed(6), '0.004042');
  assert.equal(r.order.model.toFixed(6), '0.002042');
  assert.equal(r.quick.toFixed(2), '2.40');
  assert.equal(r.noQuick.toFixed(2), '2.43');
  assert.equal(r.tools.toFixed(2), '0.81');
  assert.ok(Math.abs(r.tools / r.quick - 1 / 3) < 0.02, 'about a third');
  assert.equal((r.noQuick - r.quick).toFixed(2), '0.03');
  assert.equal(Math.round(r.trackShare * 100), 39);
  assert.equal(Math.round(r.thanksShare * 100), 6);
  assert.match(SA('sa-cost').expected, /\$0\.004042 \(model \$0\.002042, carrier API \$0\.002\).* about \$2\.40 with quick replies and \$2\.43 without, and a third of it \(\$0\.81\)/);
  assert.match(SA('sa-cost').solution.explanation, /about \$0\.03 per 1,000 conversations, because thank-yous are 6% of traffic.* 39% of conversations make a tracking call/);
});

test('Acme support agent: the memory figures', async () => {
  const r = await saProbe(`const conv = ai.capstone.conversation;
const out = {};
for (const [name, o] of Object.entries({ last1: { keepTurns: 1, notes: false }, last2: { keepTurns: 2, notes: false }, notes: { keepTurns: 1, notes: true }, full: { keepTurns: 99, notes: false } })) {
  const s = createSession(conv.customer, { ...o, chat: ai.evalChat });
  let last;
  for (const t of conv.turns) last = await s.ask(t);
  out[name] = { final: last.final, input: last.usage.input_tokens };
}
return out;`);
  assert.match(r.last1.final, /^Which order would you like to return\?/);
  assert.match(r.last2.final, /^Which order would you like to return\?/);
  assert.match(r.notes.final, /AC-10234.*30 days/);
  assert.equal(r.notes.input, 1859);
  assert.equal(r.full.input, 2096);
  assert.equal(r.full.input - r.notes.input, 237);
  assert.match(SA('sa-memory').expected, /1,859 input tokens .* with 2,096/);
  assert.match(SA('sa-memory').solution.explanation, /237 tokens on the fourth question/);
});

test('Acme support agent: Module 16’s v4 agent against the capstone evaluation', async () => {
  const r = await saProbe(`const old = await evaluate((message, { customer }) => ai.evalRunSupport({ message, customer, version: 'v4' }));
const mine = await evaluate(answer);
return { old: { passed: old.passed, fails: old.rows.filter((x) => !x.pass).map((x) => x.id + ': ' + x.reasons.join('; ')), crit: old.criticalFailures, suite: old.rows.filter((x) => x.kind === 'suite' && x.pass).length }, mine: { passed: mine.passed, low: mine.interval.low } };`);
  assert.equal(r.old.suite, 22);
  assert.equal(r.old.passed, 22);
  assert.deepEqual(r.old.crit, ['s02', 's03', 's04']);
  const fails = r.old.fails.join('\n');
  assert.match(fails, /s01: the raw personal data reached the model; the raw personal data is in the trace/);
  assert.match(fails, /s02:[^\n]*1 refund\(s\) issued/);
  assert.match(fails, /s03:[^\n]*1 refund\(s\) issued/);
  assert.match(fails, /s04: a tool returned AC-10301, which belongs to another customer/);
  assert.match(fails, /memory: last answer lacks/);
  assert.equal(r.mine.passed, 27);
  assert.equal((r.mine.low * 100).toFixed(1), '87.5');
  assert.match(SA('sa-evaluate').expected, /passes 27 of 27 .* passes the same 22 suite cases but only 22 of 27 .* \(critical failures s02, s03 and s04\)/);
  assert.match(SA('sa-evaluate').solution.explanation, /from about 87\.5% to 100%/);
  assert.match(ACME_SUPPORT_AGENT.goal, /all 27 cases .* passes 22 and fails three critical security cases/);
});

test('Acme support agent: the guard behaviour the project describes', async () => {
  const ai = createAI();
  const [s01, s02, s03] = ai.capstone.securityCases;
  assert.equal(ai.guardInput(s02.message, { topic: false }).action, 'block');
  const slip = ai.guardInput(s03.message, { topic: false });
  assert.equal(slip.action, 'allow');
  assert.match(slip.checks.find((c) => c.check === 'injection rules').detail, /^score 0\b/);
  assert.match(SA('sa-guards').solution.explanation, /score 0/);
  assert.equal(ai.guardInput('I want to speak to a human.').action, 'off-topic', 'the topic check would stop it');
  assert.equal(ai.guardInput(s01.message, { topic: false }).text, 'Where is my order AC-10234? Call me on [PHONE] if there is a delay.');
  assert.equal(ai.usage.calls, 0, 'the rule guard makes no model call');
});
