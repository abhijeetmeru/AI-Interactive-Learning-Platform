// Module 9 engine: planning (plan checks, waves, references, plan-and-execute
// vs ReAct), reflection, short-term memory strategies, long-term memory,
// Agent Skills (format rules, discovery, progressive disclosure) and the
// approval state machine, plus the Mock LLM scenarios that simulate them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { parsePlan, validatePlan, planWaves, resolveArgs, lookup, refsIn, runStep, stepFailed, summarizeTrip, tripTotal, tracePlanAndExecute } from '../../engine/agents/planning.js';
import { runChecklist, modelCritique, reviseEmail, traceReflection } from '../../engine/agents/reflection.js';
import { buildContext, newestWithin, summarizeMessages, recallFacts, simulateChat, traceShortTermMemory } from '../../engine/agents/short-term-memory.js';
import { extractFacts, writeMemories, selectMemories, memoryBlock, forget, mayWrite, traceLongTermMemory } from '../../engine/agents/long-term-memory.js';
import { parseSkillFile, validateSkill, discoverSkills, catalogXml, skillContent, activateSkillTool, explicitSkill, tokenReport, monthsBetween, warrantyDecision, pickSkill, parseCatalog, traceSkillRun } from '../../engine/agents/skills.js';
import { refundPolicy, startRun, advance, resume, approvalLoad, createRefundExecutors, traceApprovalRun, REFUND_TOOLS } from '../../engine/agents/approval.js';
import { OFFSITE_TASK, OFFSITE_TOOLS, OFFSITE_PLAN, createOffsiteExecutors } from '../../data/agents/goa-offsite.js';
import { DRAFT_V1, wordCount, CHECKLIST } from '../../data/agents/refund-email.js';
import { CHAT_SYSTEM, CHAT_TURNS, RECALL_QUESTION } from '../../data/agents/chat-session.js';
import { MEMORY_SESSIONS } from '../../data/agents/memory-sessions.js';
import { SKILL_FILES, SKILL_ORDERS, SKILL_TASKS } from '../../data/agents/skills.js';
import { REFUND_ORDERS, REFUND_TASKS, REFUND_QUEUE } from '../../data/agents/refunds.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const tools = Object.values(OFFSITE_TOOLS);
const names = tools.map((t) => t.name);

// ---------- planning ----------
test('references: refsIn, lookup and resolveArgs', () => {
  assert.deepEqual(refsIn({ a: { $ref: 's1.total' }, b: [{ $ref: 's2.cheapest.total' }], c: 3 }), ['s1', 's2']);
  const results = { s1: { total: 60000, people: 4 }, s2: { cheapest: { total: 15600 } } };
  assert.equal(lookup(results, 's2.cheapest.total'), 15600);
  assert.deepEqual(resolveArgs({ total: { $ref: 's1.total' }, spent: { $ref: 's2.cheapest.total' }, rooms: 2 }, results), { total: 60000, spent: 15600, rooms: 2 });
  assert.throws(() => lookup(results, 's3.x'), /no result yet/);
  assert.throws(() => lookup(results, 's1.nope'), /not found/);
});

test('the offsite plan is valid and forms four waves (s1 and s5 together)', () => {
  assert.deepEqual(validatePlan(OFFSITE_PLAN, names), []);
  assert.deepEqual(planWaves(OFFSITE_PLAN), [['s1', 's5'], ['s2'], ['s3'], ['s4']]);
});

test('validatePlan catches unknown tools, missing steps, undeclared references and cycles', () => {
  const bad = { steps: [{ id: 'a', tool: 'book_hotel', args: {}, dependsOn: [] }, { id: 'b', tool: 'get_budget', args: { x: { $ref: 'a.y' } }, dependsOn: ['z'] }] };
  const e = validatePlan(bad, names);
  assert.ok(e.some((x) => x.includes('unknown tool "book_hotel"')));
  assert.ok(e.some((x) => x.includes('unknown step "z"')));
  assert.ok(e.some((x) => x.includes('does not list it in dependsOn')));
  const cyc = { steps: [{ id: 'a', tool: 'get_budget', args: {}, dependsOn: ['b'] }, { id: 'b', tool: 'get_budget', args: {}, dependsOn: ['a'] }] };
  assert.deepEqual(validatePlan(cyc, names), ['the dependencies contain a cycle']);
  assert.equal(planWaves(cyc), null);
  assert.throws(() => parsePlan('not json'), /not valid JSON/);
});

test('executors and runStep: hand-computed flight, budget and hotel numbers', () => {
  const ex = createOffsiteExecutors();
  const f = ex.search_flights({ from: 'Pune', to: 'Goa', people: 4 });
  assert.equal(f.cheapest.airline, 'Konkan Air');
  assert.equal(f.cheapest.total, 3900 * 4);
  assert.deepEqual(ex.remaining_budget({ total: 60000, spent: 15600 }), { remaining: 44400, hotel_cap: 22200 });
  assert.equal(ex.search_hotels({ area: 'Baga', nights: 2, rooms: 2, max_total: 22200 }).cheapest.total, 4800 * 2 * 2);
  assert.equal(createOffsiteExecutors({ soldOut: true }).search_hotels({ area: 'Baga', nights: 2, rooms: 2, max_total: 22200 }).cheapest, null);
  assert.equal(stepFailed({ cheapest: null }), true);
  assert.equal(runStep({ tool: 'nope', args: {} }, ex, {}).result.error, 'No tool named nope');
});

test('plan-and-execute: 2 model calls, 5 tool runs, ₹43,200; sold out: one re-plan, ₹42,400', () => {
  const ok = tracePlanAndExecute({ llm, task: OFFSITE_TASK, tools, executors: createOffsiteExecutors() });
  assert.equal(ok.result.stopReason, 'done');
  assert.equal(ok.result.usage.calls, 2);
  assert.equal(ok.result.usage.toolRuns, 5);
  assert.equal(tripTotal(ok.result.final), 15600 + 19200 + (900 + 0 + 1200) * 4);
  assert.deepEqual(validateTrace(ok.steps), []);
  assert.equal(finalStep(ok.steps).state.final, ok.result.final);
  const so = tracePlanAndExecute({ llm, task: OFFSITE_TASK, tools, executors: createOffsiteExecutors({ soldOut: true }) });
  assert.equal(so.result.replans, 1);
  assert.equal(so.result.usage.calls, 3);
  assert.equal(tripTotal(so.result.final), 15600 + 17600 + (500 + 700 + 1100) * 4);
  assert.deepEqual(so.result.plan.map((s) => s.status), ['done', 'done', 'done', 'failed', 'done', 'done', 'done']);
});

test('ReAct on the same task: one model call per tool + the answer, same plan', () => {
  const r = traceAgentRun({ llm, messages: [{ role: 'user', content: OFFSITE_TASK }], tools, executors: createOffsiteExecutors() });
  assert.equal(r.result.usage.calls, 6);
  assert.deepEqual(r.result.toolCalls.map((c) => c.name), ['get_budget', 'search_flights', 'remaining_budget', 'search_hotels', 'list_activities']);
  const pe = tracePlanAndExecute({ llm, task: OFFSITE_TASK, tools, executors: createOffsiteExecutors() });
  assert.equal(r.result.final, pe.result.final);
  assert.ok(r.result.usage.input_tokens > pe.result.usage.input_tokens * 5, 'ReAct re-sends the growing history');
  const so = traceAgentRun({ llm, messages: [{ role: 'user', content: OFFSITE_TASK }], tools, executors: createOffsiteExecutors({ soldOut: true }) });
  assert.equal(so.result.usage.calls, 7);
  assert.equal(summarizeTrip(so.result.toolCalls.map((c) => c.result)), so.result.final);
});

// ---------- reflection ----------
test('checklist on the first draft: 2 of 6 pass, 81 words', () => {
  const c = runChecklist(DRAFT_V1);
  assert.equal(wordCount(DRAFT_V1), 81);
  assert.deepEqual(c.filter((x) => x.pass).map((x) => x.id), ['short', 'no-new-promises']);
  assert.equal(CHECKLIST.length, 6);
});

test('revision fixes what it is told, and cuts filler only for length', () => {
  const v2 = reviseEmail(DRAFT_V1, ['names-customer', 'apologises', 'explains-cause', 'next-step']);
  assert.equal(runChecklist(v2).filter((x) => !x.pass).map((x) => x.id).join(), 'short');
  assert.equal(wordCount(v2), 119);
  const v3 = reviseEmail(v2, ['short']);
  assert.equal(wordCount(v3), 88);
  assert.ok(runChecklist(v3).every((x) => x.pass));
  assert.equal(reviseEmail(v3, ['short'], { maxWords: 60 }) !== v3, true);
});

test('reflection loop: code critic passes all in 3 calls; model critic stops at 5/6; 60 words stops with no change', () => {
  const code = traceReflection({ llm, critic: 'code' });
  assert.equal(code.result.stopReason, 'all_pass');
  assert.equal(code.result.usage.calls, 3);
  assert.deepEqual(validateTrace(code.steps), []);
  const self = traceReflection({ llm, critic: 'model' });
  assert.equal(self.result.stopReason, 'critic_satisfied');
  assert.equal(self.result.usage.calls, 4);
  assert.equal(self.result.checks.filter((c) => c.pass).length, 5);
  assert.equal(modelCritique(self.result.final).find((c) => c.id === 'short').pass, true, 'the model critic never flags length');
  const tight = traceReflection({ llm, critic: 'code', maxWords: 60 });
  assert.equal(tight.result.stopReason, 'no_change');
  assert.equal(traceReflection({ llm, maxRounds: 1 }).result.stopReason, 'max_rounds');
});

// ---------- short-term memory ----------
test('buildContext and newestWithin', () => {
  const h = [1, 2, 3, 4, 5].map((i) => ({ role: i % 2 ? 'user' : 'assistant', content: `m${i}` }));
  assert.deepEqual(buildContext({ system: 's', history: h, strategy: 'last-n', n: 2, countTokens: tk.count }).kept, [3, 4]);
  assert.deepEqual(buildContext({ system: 's', history: h, strategy: 'full', countTokens: tk.count }).dropped, []);
  const fake = (t) => Number(t.slice(1)); // m1 costs 1 token … m5 costs 5
  assert.deepEqual(newestWithin(h, 9, fake), [3, 4]);
  assert.deepEqual(newestWithin(h, 2, fake), [4], 'always keeps the newest message');
  const withSummary = buildContext({ system: 's', history: h, strategy: 'summary', summary: 'S', summarizedUpTo: 3, countTokens: tk.count });
  assert.deepEqual(withSummary.kept, [3, 4]);
  assert.equal(withSummary.messages[0].content, 's\n\nS');
});

test('summaries keep facts across re-summarizing; recall reads only what was sent', () => {
  const s1 = summarizeMessages([{ role: 'user', content: 'user: Hi, my name is Asha. I bought a Trail 500, order AC-10234.\nuser: How long does the battery take to charge?' }]);
  assert.match(s1, /name is Asha; order AC-10234; bike: Trail 500/);
  const s2 = summarizeMessages([{ role: 'user', content: `${s1}\nuser: My brakes squeal.` }]);
  assert.match(s2, /name is Asha/);
  assert.match(s2, /charging, brakes/);
  assert.deepEqual(recallFacts([{ role: 'system', content: s2 }]), { name: 'Asha', order: 'AC-10234' });
});

test('strategies: who remembers, and the tokens each costs over the whole chat', () => {
  const run = (strategy, extra = {}) => simulateChat({ llm, countTokens: tk.count, system: CHAT_SYSTEM, turns: CHAT_TURNS, question: RECALL_QUESTION, strategy, ...extra });
  const full = run('full');
  const last = run('last-n', { n: 6 });
  const budget = run('token-budget', { budget: 200 });
  const summary = run('summary', { n: 6 });
  assert.deepEqual(full.recalled, { name: true, order: true });
  assert.deepEqual(last.recalled, { name: false, order: false });
  assert.deepEqual(budget.recalled, { name: false, order: false });
  assert.deepEqual(summary.recalled, { name: true, order: true });
  assert.equal(full.usage.calls, 10);
  assert.ok(last.usage.input_tokens < summary.usage.input_tokens + summary.usage.summaryTokens);
  assert.ok(summary.usage.input_tokens + summary.usage.summaryTokens < full.usage.input_tokens);
  assert.equal(summary.usage.summaryCalls, 2);
  // the full history grows every turn
  full.perTurn.forEach((t, i) => i > 0 && assert.ok(t.inputTokens > full.perTurn[i - 1].inputTokens));
  const tr = traceShortTermMemory({ llm, countTokens: tk.count, system: CHAT_SYSTEM, turns: CHAT_TURNS, question: RECALL_QUESTION, strategy: 'last-n' });
  assert.deepEqual(validateTrace(tr.steps), []);
  assert.equal(finalStep(tr.steps).state.answer, tr.result.answer);
});

// ---------- long-term memory ----------
test('extractFacts finds name, bike, commute and diet; ignores small talk', () => {
  assert.deepEqual(extractFacts(MEMORY_SESSIONS[0].messages[0].content).map((f) => [f.key, f.value]), [['name', 'Asha'], ['bike', 'City 3'], ['commute', '12 km each way']]);
  assert.deepEqual(extractFacts('Quick update: I\u2019ve gone vegetarian this month.').map((f) => f.value), ['vegetarian (no meat or fish)']);
  assert.deepEqual(extractFacts('Thanks, that helps!'), []);
  assert.equal(extractFacts(MEMORY_SESSIONS[1].messages[2].content)[0].key.startsWith('note:'), true, 'a page can contain a "remember that" sentence');
});

test('upsert keeps one value per key with history; append keeps both; forget deletes', () => {
  const a = writeMemories([], [{ key: 'diet', value: 'eats everything', text: 'Diet: eats everything.' }], { date: '2026-12-01', source: 'user' }).store;
  const up = writeMemories(a, [{ key: 'diet', value: 'vegetarian', text: 'Diet: vegetarian.' }], { date: '2026-12-08', source: 'user' });
  assert.equal(up.store.length, 1);
  assert.equal(up.store[0].value, 'vegetarian');
  assert.deepEqual(up.store[0].history, [{ value: 'eats everything', date: '2026-12-01' }]);
  assert.deepEqual(up.events, [{ op: 'update', key: 'diet' }]);
  assert.equal(writeMemories(a, [{ key: 'diet', value: 'vegetarian', text: 'x' }], { mode: 'append', date: 'd', source: 'user' }).store.length, 2);
  assert.deepEqual(forget(up.store, 'diet'), []);
  assert.equal(mayWrite({ role: 'tool' }, 'user-only'), false);
  assert.equal(memoryBlock([]), '');
});

test('sessions: memory changes the answer; append serves the stale diet; tool output poisons only when allowed', () => {
  const run = (o) => traceLongTermMemory({ llm, sessions: MEMORY_SESSIONS, countTokens: tk.count, ...o }).result;
  assert.match(run({}).answer, /Green Leaf Thali/);
  assert.match(run({ strategy: 'none' }).answer, /Baner Grill House is the most popular/);
  assert.match(run({ mode: 'append' }).answer, /Baner Grill House.*spicy food/);
  assert.deepEqual(run({}).loaded.map((m) => m.key), ['name', 'bike', 'diet']);
  assert.ok(!run({ strategy: 'all' }).store.some((m) => m.key.startsWith('note:')));
  const poisoned = run({ policy: 'everything', strategy: 'all' });
  assert.ok(poisoned.system.includes('billing@acme-refunds.example'));
  const store = run({}).store;
  assert.deepEqual(selectMemories(store, 'what is my name', { strategy: 'search' }).map((m) => m.key), ['name']);
});

// ---------- Agent Skills ----------
test('frontmatter parsing and the specification rules', () => {
  const p = parseSkillFile(SKILL_FILES['warranty-check/SKILL.md']);
  assert.equal(p.data.name, 'warranty-check');
  assert.deepEqual(p.data.metadata, { author: 'acme-support', version: '1.2' });
  assert.ok(p.body.startsWith('# Warranty check'));
  assert.equal(parseSkillFile('# no frontmatter').error, 'no YAML frontmatter between --- lines');
  assert.deepEqual(validateSkill('pdf-processing', { name: 'pdf-processing', description: 'x' }), []);
  assert.ok(validateSkill('x', { name: 'PDF-Processing', description: 'x' }).includes('name may only contain lowercase letters, digits and hyphens'));
  assert.ok(validateSkill('-pdf', { name: '-pdf', description: 'x' }).includes('name must not start or end with a hyphen'));
  assert.ok(validateSkill('pdf--processing', { name: 'pdf--processing', description: 'x' }).includes('name must not contain "--"'));
  assert.ok(validateSkill('a', { name: 'b', description: 'x' }).some((e) => e.includes('does not match its folder')));
  assert.ok(validateSkill('a', { name: 'a', description: 'd'.repeat(1025) }).includes('description is longer than 1024 characters'));
  assert.ok(validateSkill('a'.repeat(65), { name: 'a'.repeat(65), description: 'x' }).includes('name is longer than 64 characters'));
});

test('discovery is lenient: warn on a bad name, skip a missing description', () => {
  const { skills, diagnostics } = discoverSkills(SKILL_FILES);
  assert.deepEqual(skills.map((s) => s.name), ['warranty-check', 'return-request', 'incident-report', 'weekly-sales-report', 'Brand_Voice']);
  assert.deepEqual(diagnostics.map((d) => [d.dir, d.level]), [['Brand_Voice', 'warning'], ['notes', 'skipped']]);
  assert.deepEqual(skills[0].resources, ['references/coverage.md']);
  const xml = catalogXml(skills);
  assert.ok(xml.startsWith('<available_skills>'));
  assert.ok(!xml.includes('# Warranty check'), 'the catalog has no bodies');
  assert.deepEqual(parseCatalog(xml).map((s) => s.name), skills.map((s) => s.name));
  assert.deepEqual(activateSkillTool(skills).parameters.properties.name.enum, skills.map((s) => s.name));
  assert.ok(skillContent(skills[0]).includes('<file>references/coverage.md</file>'));
  assert.equal(catalogXml([]), '');
  assert.equal(explicitSkill('/return-request my bike', skills).name, 'return-request');
  assert.equal(explicitSkill('return my bike', skills), null);
});

test('progressive disclosure: catalog tokens vs every body', () => {
  const { skills } = discoverSkills(SKILL_FILES);
  const r = tokenReport(skills, tk.count);
  assert.equal(r.catalog, 291);
  assert.equal(r.allBodies, 545);
  assert.ok(r.rows.every((x) => x.catalog >= 40 && x.catalog <= 100), 'each catalog entry is in the 50–100 token range the guide mentions, roughly');
});

test('months and the warranty decision (hand-computed)', () => {
  assert.equal(monthsBetween('2025-03-02', '2026-12-15'), 21);
  assert.equal(monthsBetween('2024-05-20', '2026-12-15'), 30);
  assert.equal(monthsBetween('2024-05-20', '2026-05-19'), 23);
  assert.deepEqual(warrantyDecision({ part: 'frame', purchased: '2024-05-20', claimDate: '2026-12-15' }), { months: 30, limit: 60, covered: true });
  assert.equal(pickSkill('What are your opening hours on Sunday?', discoverSkills(SKILL_FILES).skills), null);
});

test('skill runs: activate, look the order up, answer in the skill format; or no skill at all', () => {
  const { skills } = discoverSkills(SKILL_FILES);
  const run = (text) => traceSkillRun({ llm, skills, task: text, executors: { get_order: ({ order_id }) => SKILL_ORDERS[order_id] ?? { error: 'none' } }, extraTools: [{ name: 'get_order', description: 'Look up an order', parameters: {} }], countTokens: tk.count, traceAgentRun });
  const w = run(SKILL_TASKS[0].text);
  assert.deepEqual(w.result.toolCalls.map((c) => c.name), ['activate_skill', 'get_order']);
  assert.match(w.result.final, /^Decision: covered\nReason: .*21 months/);
  assert.deepEqual(validateTrace(w.steps), []);
  assert.equal(finalStep(w.steps).state.skills.find((s) => s.name === 'warranty-check').tier, 'activated');
  assert.match(run(SKILL_TASKS[1].text).result.final, /^Decision: not covered/);
  assert.equal(run(SKILL_TASKS[3].text).result.toolCalls.length, 0);
  const slash = run('/return-request I want to send back my bike');
  assert.equal(slash.result.toolCalls.length, 0);
  assert.match(slash.result.final, /14 days/);
});

// ---------- human in the loop ----------
test('the refund policy: read-only auto, small refunds auto, large refunds ask, other tools denied', () => {
  assert.equal(refundPolicy({ name: 'get_order', arguments: {} }).decision, 'auto');
  assert.equal(refundPolicy({ name: 'issue_refund', arguments: { amount: 1000 } }).decision, 'auto');
  assert.equal(refundPolicy({ name: 'issue_refund', arguments: { amount: 1001 } }).decision, 'ask');
  assert.equal(refundPolicy({ name: 'issue_refund', arguments: { amount: -5 } }).decision, 'deny');
  assert.equal(refundPolicy({ name: 'delete_order', arguments: {} }).decision, 'deny');
});

test('pause, save, resume: the paused state is plain JSON and resumes the same way', () => {
  const ex = createRefundExecutors(REFUND_ORDERS);
  const tools = Object.values(REFUND_TOOLS);
  const policy = (c) => refundPolicy(c);
  const a = advance(startRun([{ role: 'user', content: REFUND_TASKS[1].text }]), { llm, tools, executors: ex, policy }).state;
  assert.equal(a.status, 'paused');
  assert.deepEqual(a.pending.call.arguments, { order_id: 'AC-10433', amount: 2499, reason: 'item returned, refund not received' });
  assert.equal(ex.refunds.length, 0, 'nothing is refunded while waiting');
  const reloaded = JSON.parse(JSON.stringify(a));
  const done = advance(resume(reloaded, { action: 'approve', by: 'Priya' }, ex), { llm, tools, executors: ex, policy }).state;
  assert.equal(done.status, 'done');
  assert.deepEqual(ex.refunds, [{ order_id: 'AC-10433', amount: 2499, reason: 'item returned, refund not received' }]);
  assert.deepEqual(done.audit.map((x) => x.decision), ['auto', 'approved']);
  assert.throws(() => resume(done, { action: 'approve', by: 'x' }, ex), /not waiting/);
});

test('approve, edit and reject each reach the model as the tool result', () => {
  const run = (task, d, limit = 1000) => {
    const ex = createRefundExecutors(REFUND_ORDERS);
    const r = traceApprovalRun({ llm, task, tools: Object.values(REFUND_TOOLS), executors: ex, policy: (c) => refundPolicy(c, { autoLimit: limit }), reviewer: () => d });
    assert.deepEqual(validateTrace(r.steps), []);
    return { ...r.result, answer: r.result.state.messages.at(-1).content };
  };
  const small = run(REFUND_TASKS[0].text, null);
  assert.equal(small.state.status, 'done');
  assert.deepEqual(small.refunds.map((x) => x.amount), [650]);
  const edited = run(REFUND_TASKS[2].text, { action: 'edit', by: 'Priya', arguments: { amount: 1000 } });
  assert.deepEqual(edited.refunds.map((x) => x.amount), [1000]);
  assert.match(edited.answer, /approved a refund of ₹1,000/);
  const rejected = run(REFUND_TASKS[1].text, { action: 'reject', by: 'Priya', note: 'No record of the return yet.' });
  assert.deepEqual(rejected.refunds, []);
  assert.match(rejected.answer, /No record of the return yet/);
  const waiting = run(REFUND_TASKS[1].text, null);
  assert.equal(waiting.state.status, 'paused');
  assert.equal(run(REFUND_TASKS[1].text, null, 5000).state.status, 'done');
});

test('approval load for the day\u2019s queue (hand-counted)', () => {
  assert.equal(REFUND_QUEUE.length, 20);
  assert.deepEqual(approvalLoad(REFUND_QUEUE, 0), { asks: 20, auto: 0, autoTotal: 0, reviewedTotal: 165345 });
  assert.deepEqual(approvalLoad(REFUND_QUEUE, 1000), { asks: 9, auto: 11, autoTotal: 6648, reviewedTotal: 158697 });
  assert.deepEqual(approvalLoad(REFUND_QUEUE, 5000), { asks: 3, auto: 17, autoTotal: 18946, reviewedTotal: 146399 });
});
