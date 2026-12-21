// Module 14 engine: the course's graph runtime (super-steps, reducers,
// checkpoints, interrupts, crashes, durability), corrective RAG as a graph,
// the Agents-SDK-style runner (handoffs, guardrails, turn limit, sessions,
// spans), the warranty-claims job (crash, resume, idempotency keys, replay),
// context engineering at the support desk, and context compaction.
// Expected values are hand-checked from the data, not copied from a run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { stateGraph, START, END, lastValue, appendList, counter, createMemorySaver, InvalidUpdateError, GraphRecursionError, CrashError } from '../../engine/frameworks/graph.js';
import { searchCustomer, runCrag, runChain, compareCrag, runParallelRetrieve, traceCrag, answerMessage } from '../../engine/frameworks/crag.js';
import { handoffToolName, toolDefsFor, storeAgents, runAgent, runStore, createSession, traceStore, noDiscountCodeGuardrail, MaxTurnsExceeded } from '../../engine/frameworks/agents-sdk.js';
import { createPaymentsApi, duplicateRefunds, runClaimsJob, replayFrom, runWithApproval, stepOfClaim, traceClaims } from '../../engine/frameworks/checkpoints.js';
import { CLAIMS } from '../../data/frameworks/claims.js';
import { compareDesk, EVERYTHING, ENGINEERED, orderResult, sensitiveIn, gradeReply, knowledgeFor, traceDesk } from '../../engine/frameworks/context.js';
import { DESK_TICKETS } from '../../data/frameworks/desk.js';
import { runInvestigation, contextTokens, investigationTools, gradeReport, compact, traceCompaction, CLEARED } from '../../engine/frameworks/compaction.js';
import { KEY_FACTS, INVESTIGATION_STEPS } from '../../data/frameworks/investigation.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });

// ---------- graph runtime ----------
test('graph: START → A → B → END saves 4 checkpoints, and the reducer channel keeps both writes', () => {
  const saver = createMemorySaver();
  const app = stateGraph({ channels: { foo: lastValue(''), bar: appendList() } })
    .addNode('a', () => ({ foo: 'a', bar: ['a'] }))
    .addNode('b', () => ({ foo: 'b', bar: ['b'] }))
    .addEdge(START, 'a')
    .addEdge('a', 'b')
    .addEdge('b', END)
    .compile({ checkpointer: saver });
  const r = app.invoke({ foo: '', bar: [] }, { threadId: '1' });
  assert.deepEqual(r.values, { foo: 'b', bar: ['a', 'b'] });
  assert.equal(r.steps, 2);
  const hist = app.getStateHistory('1');
  assert.equal(hist.length, 4);
  assert.deepEqual(hist.map((c) => c.step), [2, 1, 0, -1]);
  assert.deepEqual(hist.map((c) => c.next), [[], ['b'], ['a'], [START]]);
  // new input on the same thread goes through the reducers; it does not reset the state
  const again = app.invoke({ bar: ['x'] }, { threadId: '1' });
  assert.deepEqual(again.values.bar, ['a', 'b', 'x', 'a', 'b']);
});

test('graph: parallel writes to a plain channel are refused; a reducer combines them', () => {
  const build = (ch) => stateGraph({ channels: { v: ch } }).addNode('x', () => ({ v: 1 })).addNode('y', () => ({ v: 2 })).addEdge(START, 'x').addEdge(START, 'y').compile();
  assert.throws(() => build(lastValue(0)).invoke({ v: 0 }), InvalidUpdateError);
  assert.equal(build(counter()).invoke({ v: 0 }).values.v, 3);
});

test('graph: compile checks the entry point and node names; the recursion limit stops a loop', () => {
  assert.throws(() => stateGraph({ channels: {} }).addNode('a', () => ({})).compile(), /no entry point/);
  assert.throws(() => stateGraph({ channels: {} }).addEdge(START, 'missing').compile(), /unknown node "missing"/);
  const loop = stateGraph({ channels: { n: lastValue(0) } })
    .addNode('inc', (s) => ({ n: s.n + 1 }))
    .addEdge(START, 'inc')
    .addConditionalEdges('inc', () => 'inc')
    .compile({ recursionLimit: 5 });
  assert.throws(() => loop.invoke({ n: 0 }), (e) => e instanceof GraphRecursionError && e.limit === 5);
});

test('graph: interrupt pauses with a value; resume re-runs the node from its start with the answer', () => {
  let runs = 0;
  const app = stateGraph({ channels: { age: lastValue(null) } })
    .addNode('ask', (s, ctx) => {
      runs += 1;
      return { age: ctx.interrupt('what is your age?') };
    })
    .addEdge(START, 'ask')
    .addEdge('ask', END)
    .compile({ checkpointer: createMemorySaver() });
  const first = app.invoke({}, { threadId: 't' });
  assert.equal(first.interrupted, true);
  assert.deepEqual(app.getState('t').interrupts, [{ node: 'ask', value: 'what is your age?' }]);
  assert.deepEqual(app.getState('t').next, ['ask']);
  const done = app.invoke({ resume: 41 }, { threadId: 't' });
  assert.equal(done.values.age, 41);
  assert.equal(runs, 2);
  assert.throws(() => app.invoke({ resume: 1 }, { threadId: 't' }), /not waiting at an interrupt/);
});

test('graph: a crash keeps earlier checkpoints (sync); update_state goes through reducers into a new checkpoint', () => {
  const saver = createMemorySaver();
  const app = stateGraph({ channels: { log: appendList() } })
    .addNode('a', () => ({ log: ['a'] }))
    .addNode('b', () => ({ log: ['b'] }))
    .addEdge(START, 'a')
    .addEdge('a', 'b')
    .addEdge('b', END)
    .compile({ checkpointer: saver });
  assert.throws(() => app.invoke({ log: [] }, { threadId: 'c', crash: { step: 2, node: 'b', at: 'end' } }), CrashError);
  assert.equal(saver.count('c'), 3);
  assert.deepEqual(app.getState('c').next, ['b']);
  assert.deepEqual(app.invoke(null, { threadId: 'c' }).values.log, ['a', 'b']);
  const cp = app.updateState('c', { log: ['edited'] });
  assert.equal(cp.source, 'update');
  assert.deepEqual(app.getState('c').values.log, ['a', 'b', 'edited']);
  // durability "exit": a crash leaves nothing
  const s2 = createMemorySaver();
  const app2 = stateGraph({ channels: { log: appendList() } }).addNode('a', () => ({ log: ['a'] })).addEdge(START, 'a').addEdge('a', END).compile({ checkpointer: s2 });
  assert.throws(() => app2.invoke({ log: [] }, { threadId: 'x', durability: 'exit', crash: { step: 1, node: 'a', at: 'start' } }), CrashError);
  assert.equal(s2.count('x'), 0);
});

// ---------- corrective RAG ----------
test('crag: the chain gets 3 of 6, the graph 6 of 6, with the expected paths', () => {
  const rows = compareCrag({ llm });
  assert.deepEqual(rows.map((r) => r.chain.correct), [false, false, true, false, true, true]);
  assert.deepEqual(rows.map((r) => r.graph.correct), [true, true, true, true, true, true]);
  assert.deepEqual(rows.map((r) => r.graph.attempts), [1, 1, 0, 1, 0, 2]);
  assert.deepEqual(rows.find((r) => r.id === 'q-skate').graph.path, ['retrieve', 'grade', 'rewrite', 'retrieve', 'grade', 'rewrite', 'retrieve', 'grade', 'decline']);
  assert.equal(rows.reduce((s, r) => s + r.chain.calls, 0), 6);
  assert.equal(rows.reduce((s, r) => s + r.graph.calls, 0), 21); // 4+4+2+4+2+5
  assert.equal(runChain({ llm, questionId: 'q-range' }).cited, 'trail-error-codes');
  assert.deepEqual(searchCustomer('How long do I have to send a bike back?').map((d) => d.id), ['faq-shipping', 'faq-refunds', 'city-folding']);
  assert.match(answerMessage('Q?', 'terms', [{ body: 'B.' }]), /\[1\] B\.\n\nQuestion: Q\? \(search terms: terms\)/);
});

test('crag: without the give-up branch an unanswerable question hits the recursion limit', () => {
  const r = runCrag({ llm, questionId: 'q-skate', cap: false });
  assert.equal(r.error.name, 'GraphRecursionError');
  assert.equal(r.steps, 25);
  assert.equal(r.usage.calls, 16); // 8 grades + 8 rewrites in 24 loop super-steps after the first retrieve
  const ok = runCrag({ llm, questionId: 'q-return' });
  assert.equal(ok.checkpoints, 8); // input + 6 super-steps + START step
  assert.equal(ok.steps, 6);
});

test('crag: two retrievers in one super-step need a reducer on docs', () => {
  const bad = runParallelRetrieve({ reducer: false });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'InvalidUpdateError');
  const good = runParallelRetrieve({ reducer: true });
  assert.deepEqual(good.superSteps, [['keyword', 'headings'], ['merge']]);
  assert.deepEqual(good.docs, ['city-range', 'city-tyres', 'trail-charging']);
});

// ---------- Agents SDK style ----------
test('agents: handoff tool names and definitions', () => {
  assert.equal(handoffToolName('Bike fit'), 'transfer_to_bike_fit');
  assert.equal(handoffToolName('Orders'), 'transfer_to_orders');
  const defs = toolDefsFor(storeAgents().triage);
  assert.deepEqual(defs.map((d) => d.name), ['transfer_to_orders', 'transfer_to_bike_fit']);
  assert.match(defs[0].description, /Order status, delivery dates and refunds/);
  assert.equal(noDiscountCodeGuardrail.check('Use code RIDE20 today').tripwire, true);
  assert.equal(noDiscountCodeGuardrail.check('There is no code for this.').tripwire, false);
});

test('agents: an order question hands off once, calls one tool and finishes in 3 turns', () => {
  const r = runStore({ llm, messageId: 'order' });
  assert.equal(r.ok, true);
  assert.equal(r.lastAgent, 'Orders');
  assert.equal(r.turns, 3);
  assert.equal(r.usage.calls, 4); // classifier + 3 agent turns
  assert.match(r.finalOutput, /24 December/);
  assert.deepEqual(r.spans.map((s) => s.type), ['trace', 'agent', 'guardrail', 'generation', 'handoff', 'agent', 'generation', 'function', 'generation']);
  const blocking = runStore({ llm, messageId: 'order', guardrailMode: 'blocking' });
  assert.ok(blocking.wallMs > r.wallMs);
});

test('agents: guardrails trip, the turn limit stops a retry loop, and blocking mode stops the agent from starting', () => {
  const par = runStore({ llm, messageId: 'homework' });
  assert.equal(par.error.name, 'InputGuardrailTripwireTriggered');
  assert.equal(par.usage.calls, 2);
  const block = runStore({ llm, messageId: 'homework', guardrailMode: 'blocking' });
  assert.equal(block.usage.calls, 1);
  const disc = runStore({ llm, messageId: 'discount' });
  assert.equal(disc.error.name, 'OutputGuardrailTripwireTriggered');
  const loop = runStore({ llm, messageId: 'missing' });
  assert.equal(loop.error.name, 'MaxTurnsExceeded');
  assert.equal(loop.sideEffects.filter((x) => x.tool === 'get_order').length, 9);
  assert.equal(loop.usage.calls, 11);
  const { triage } = storeAgents();
  assert.throws(() => runAgent(triage, 'Where is my order AC-39999?', { llm, maxTurns: 3 }), MaxTurnsExceeded);
});

test('agents: a session carries the order ID to the next run, and keeps a rejected input', () => {
  const { triage } = storeAgents();
  const s = createSession('c');
  runAgent(triage, 'Hi, where is my order AC-31002?', { llm, session: s });
  assert.equal(s.length, 6);
  const b = runAgent(triage, 'And when will it arrive?', { llm, session: s });
  assert.match(b.finalOutput, /AC-31002.*29 December/);
  const fresh = runAgent(triage, 'And when will it arrive?', { llm });
  assert.match(fresh.finalOutput, /order ID/);
  const s2 = createSession('d');
  assert.throws(() => runAgent(triage, 'Solve my homework please', { llm, session: s2 }));
  assert.equal(s2.getItems()[0].content, 'Solve my homework please');
});

// ---------- checkpoints ----------
test('claims: the data has 12 approvable claims worth ₹3,26,000; the payments API deduplicates by key', () => {
  const r = runClaimsJob({ llm, crashAt: null });
  assert.equal(r.refunds.length, 12);
  assert.equal(r.paidTotal, 326000);
  assert.equal(r.checkpoints, 24);
  assert.equal(r.usage.calls, 20);
  const api = createPaymentsApi();
  api.refund({ claimId: 'X', amount: 5, idempotencyKey: 'k' });
  assert.equal(api.refund({ claimId: 'X', amount: 5, idempotencyKey: 'k' }).duplicate, true);
  api.refund({ claimId: 'X', amount: 5 });
  assert.deepEqual(duplicateRefunds(api.refunds()), { count: 1, amount: 5, claims: ['X'] });
  assert.equal(stepOfClaim(13), 14);
  assert.equal(CLAIMS.length, 20);
});

test('claims: crash at claim 13: restart repeats 13 reviews and 7 refunds; resume repeats one; a durable key prevents it', () => {
  const restart = runClaimsJob({ llm, recovery: 'restart', keyMode: 'none' });
  assert.equal(restart.usage.calls, 33);
  assert.deepEqual(restart.duplicates, { count: 7, amount: 181500, claims: ['WC-101', 'WC-103', 'WC-105', 'WC-107', 'WC-109', 'WC-111', 'WC-113'] });
  const resume = runClaimsJob({ llm, keyMode: 'none' });
  assert.equal(resume.savedAfterCrash, 15);
  assert.equal(resume.resumedAtClaim, 13);
  assert.equal(resume.usage.calls, 21);
  assert.deepEqual(resume.duplicates, { count: 1, amount: 21000, claims: ['WC-113'] });
  assert.equal(runClaimsJob({ llm, keyMode: 'random' }).duplicates.count, 1);
  assert.equal(runClaimsJob({ llm, keyMode: 'claim' }).duplicates.count, 0);
  assert.equal(runClaimsJob({ llm, keyMode: 'claim', crashWhen: 'start' }).usage.calls, 20);
  const exit = runClaimsJob({ llm, durability: 'exit', keyMode: 'none' });
  assert.equal(exit.savedAfterCrash, 0);
  assert.equal(exit.startedOver, true);
  assert.equal(exit.duplicates.count, 7);
});

test('claims: replay from claim 7 re-runs 13 reviews; interrupt re-runs the node before it', () => {
  const rep = replayFrom({ llm, keyMode: 'claim' });
  assert.equal(rep.rerunCalls, 13);
  assert.equal(rep.newRefunds, 0);
  assert.equal(rep.branchCheckpoints, 14);
  assert.deepEqual(replayFrom({ llm, keyMode: 'none' }).duplicates.claims, ['WC-109', 'WC-111', 'WC-113', 'WC-115', 'WC-116', 'WC-117', 'WC-119', 'WC-120']);
  const ap = runWithApproval({ llm });
  assert.equal(ap.question.claim, 'WC-103');
  assert.equal(ap.notices.length, 2);
  assert.equal(ap.reviewsOfPaused, 2);
  assert.equal(runWithApproval({ llm, notifyBeforeApproval: false, answer: 'reject' }).refunds.length, 1);
});

// ---------- context engineering ----------
test('context: helpers project, flag and grade', () => {
  assert.deepEqual(Object.keys(orderResult('AC-31001', 'projected')), ['order_id', 'status', 'courier', 'eta', 'refund_status']);
  assert.deepEqual(sensitiveIn(JSON.stringify(orderResult('AC-31001', 'raw'))), ['internal notes', 'customer contact details', 'payment details']);
  assert.deepEqual(gradeReply(DESK_TICKETS[1], 'a 1-year warranty'), { correct: false, missing: ['2-year'], stale: ['1-year'] });
  assert.deepEqual(knowledgeFor(DESK_TICKETS[4], 'retrieved').map((p) => p.id), ['faq-returns', 'faq-cancel', 'faq-shipping']);
});

test('context: everything vs engineered on six tickets', () => {
  const all = compareDesk({ llm, countTokens: tk.count, ...EVERYTHING });
  assert.equal(all.totals.correct, 4);
  assert.equal(all.totals.stale, 2);
  assert.equal(all.totals.calls, 10);
  assert.equal(all.totals.wastedToolCalls, 2);
  assert.equal(all.totals.exposedTickets, 6);
  const eng = compareDesk({ llm, countTokens: tk.count, ...ENGINEERED });
  assert.equal(eng.totals.correct, 6);
  assert.equal(eng.totals.calls, 8);
  assert.equal(eng.totals.exposedTickets, 0);
  assert.ok(all.totals.input > 9 * eng.totals.input);
  assert.ok(all.totals.sharedPrefix > 10 * eng.totals.sharedPrefix);
});

// ---------- compaction ----------
test('compaction: contextTokens matches the Mock LLM, and clearing keeps the calls', () => {
  const tools = investigationTools();
  const messages = [{ role: 'system', content: 'You are Acme\u2019s operations agent. x' }, { role: 'user', content: 'Task' }];
  assert.equal(contextTokens(messages, tools, tk.count), llm.chatSync({ messages, tools }).usage.input_tokens);
  const step = INVESTIGATION_STEPS[0];
  const msgs = [...messages, { role: 'assistant', content: '', tool_calls: [{ id: 'c1', name: step.tool, arguments: step.args }] }, { role: 'tool', tool_call_id: 'c1', name: step.tool, content: step.result }];
  const c = compact({ messages: msgs, strategy: 'clear-results', llm, tools, countTokens: tk.count, target: 0, keepRecent: 0 });
  assert.equal(c.messages[3].content, CLEARED);
  assert.equal(c.messages[2].tool_calls[0].name, 'list_late_orders');
  assert.deepEqual(gradeReport(KEY_FACTS.map((f) => f.text).join('\n')).map((f) => f.kept), Array(8).fill(true));
});

test('compaction: what each strategy costs and keeps', () => {
  const run = (strategy) => runInvestigation({ llm, countTokens: tk.count, strategy });
  const none = run('none');
  assert.equal(none.finished, false);
  assert.equal(none.error.code, 'context_length_exceeded');
  assert.equal(none.error.atCall, 18);
  const drop = run('drop-oldest');
  assert.equal(drop.finished, false);
  assert.ok(drop.repeatedSteps > 10);
  const clear = run('clear-results');
  assert.equal(clear.kept, 3);
  assert.equal(clear.compactCost.calls, 0);
  const free = run('summary-free');
  assert.deepEqual(free.facts.filter((f) => f.kept).map((f) => f.id), ['F2', 'F4', 'F8']);
  const structured = run('summary-structured');
  assert.equal(structured.kept, 8);
  assert.equal(structured.compactCost.calls, 2);
  const notes = run('notes');
  assert.equal(notes.kept, 8);
  assert.equal(notes.notes, 8);
  assert.equal(notes.usage.calls, 33);
});

// ---------- traces ----------
test('Module 14 traces are well formed and end with the run result', () => {
  const t1 = traceCrag({ llm, questionId: 'q-return' });
  assert.deepEqual(validateTrace(t1.steps), []);
  assert.equal(finalStep(t1.steps).state.result.correct, t1.result.correct);
  const t1b = traceCrag({ llm, questionId: 'q-skate', cap: false });
  assert.deepEqual(validateTrace(t1b.steps), []);
  assert.match(finalStep(t1b.steps).state.result.text, /GraphRecursionError/);
  const t2 = traceStore({ llm, messageId: 'missing' });
  assert.deepEqual(validateTrace(t2.steps), []);
  assert.equal(finalStep(t2.steps).state.totals.ok, false);
  const t3 = traceClaims({ llm, keyMode: 'none' });
  assert.deepEqual(validateTrace(t3.steps), []);
  assert.equal(finalStep(t3.steps).state.result.ok, t3.result.duplicates.count === 0);
  const t4 = traceDesk({ llm, countTokens: tk.count, ...EVERYTHING });
  assert.deepEqual(validateTrace(t4.steps), []);
  assert.equal(finalStep(t4.steps).state.totals.correct, t4.result.totals.correct);
  const t5 = traceCompaction({ llm, countTokens: tk.count, strategy: 'summary-free' });
  assert.deepEqual(validateTrace(t5.steps), []);
  assert.deepEqual(finalStep(t5.steps).state.result.facts, t5.result.facts);
});
