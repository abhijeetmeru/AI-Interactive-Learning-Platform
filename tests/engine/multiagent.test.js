// Module 13 engine: handoffs (what each context mode passes on, routing
// rules, the handoff limit), orchestrator-worker (search, briefs, scoring,
// timing), the in-memory A2A server and client (Agent Card, JSON-RPC
// methods, task states, errors), authorization for agents (signed tokens,
// token exchange, the three identity modes) and bound approvals.
// Expected values are hand-checked from the data, not copied from a run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { buildView, runHandoffs, compareHandoffs, questionKind, caseResolved, createHandoffExecutors, traceHandoffs, systemFor } from '../../engine/multiagent/handoffs.js';
import { searchSpecs, planFor, findingFrom, workerMessage, tableFrom, scoreTable, parseTable, synthesize, runOrchestrator, runSolo, contextGrowth, traceOrchestrator } from '../../engine/multiagent/orchestrator.js';
import { SPEC_LIBRARY, SCOOTER_TASK } from '../../data/multiagent/scooters.js';
import { A2A_ERRORS, AGENT_CARD_PATH, validateMessage, validateAgentCard, createA2AServer, createA2AClient, selectInterface, findSkills, runReschedule, probeOtherClient, traceA2A } from '../../engine/multiagent/a2a.js';
import { COURIER_CARD } from '../../data/multiagent/courier.js';
import { signClaims, issueToken, verifyToken, userToken, exchangeToken, describePrincipal, createIntranet, runDocsAgent, compareIdentityModes, delegationChain, traceDelegation, T0 } from '../../engine/multiagent/delegation.js';
import { actionOf, actionHash, riskFlags, approvalRule, createApprovalService, checkGrant, attackMatrix, reviewerDecides, approvalCard, runPayment, compareGates, traceActionApproval, T_START, GRANT_TTL } from '../../engine/multiagent/action-approval.js';
import { sha256 } from '../../engine/tools/sha256.js';
import { canonicalJson } from '../../engine/tools/trust.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });

// ---------- handoffs ----------
test('buildView: none passes only the last customer message, note adds the note, full keeps every line', () => {
  const transcript = [
    { from: 'customer', kind: 'message', text: 'Hi, my card was charged twice!' },
    { from: 'front', kind: 'message', text: 'Sorry about that. Which order is this about?' },
    { from: 'customer', kind: 'message', text: 'It\u2019s order AC-20003.' },
    { from: 'front', kind: 'handoff', to: 'billing', note: 'Issue: charged twice' },
  ];
  const none = buildView('billing', transcript, 'none', 'ownership');
  assert.deepEqual(none.map((m) => m.role), ['system', 'user']);
  assert.equal(none[1].content, 'It\u2019s order AC-20003.');
  const note = buildView('billing', transcript, 'note', 'ownership', 'Issue: charged twice', 'front');
  assert.equal(note[1].content, 'Handoff note from front-desk: Issue: charged twice');
  const full = buildView('billing', transcript, 'full', 'ownership');
  assert.equal(full.length, 5);
  assert.equal(full.at(-1).content, '[front-desk handed off to billing] Issue: charged twice');
  assert.equal(full[3].role, 'user');
  assert.match(systemFor('front', 'ownership'), /goes to tech first/);
  assert.doesNotMatch(systemFor('front', 'keywords'), /goes to tech first/);
});

test('handoff helpers: question kinds, case goals, refund executor guards', () => {
  assert.equal(questionKind('Sorry about that. Which order is this about?'), 'order');
  assert.equal(questionKind('What error code does the display show?'), 'code');
  assert.equal(questionKind('How can I help with order AC-20003?'), 'issue');
  assert.equal(questionKind('Thanks!'), null);
  assert.equal(caseResolved('double-charge', [{ payment_id: 'pay-7782', amount: 3200 }], ''), true);
  assert.equal(caseResolved('double-charge', [{ payment_id: 'pay-7781', amount: 3200 }], ''), false);
  const ex = createHandoffExecutors();
  assert.equal(ex.refund_payment({ payment_id: 'pay-7782', amount: 5000 }).error, 'Refund ₹5,000 is more than the payment ₹3,200');
  assert.equal(ex.refund_payment({ payment_id: 'pay-7782', amount: 3200 }).refunded, true);
  assert.match(ex.refund_payment({ payment_id: 'pay-7782', amount: 3200 }).error, /already refunded/);
  assert.match(ex.search_manual({ query: 'E1042' }).text, /E1042: the display cannot communicate/);
});

test('handoffs: what is passed on decides whether the customer repeats themselves', () => {
  const none = runHandoffs({ llm, caseId: 'double-charge', context: 'none' });
  const note = runHandoffs({ llm, caseId: 'double-charge', context: 'note' });
  assert.equal(none.resolved, true);
  assert.equal(none.repeats, 1);
  assert.equal(note.repeats, 0);
  assert.deepEqual(note.refunds, [{ payment_id: 'pay-7782', amount: 3200, reason: 'duplicate charge' }]);
  assert.deepEqual(note.path, ['front', 'billing']);
  assert.ok(none.usage.calls > note.usage.calls);
});

test('handoffs: keyword routing ping-pongs the battery case until the limit; ownership routing resolves it', () => {
  const kw = runHandoffs({ llm, caseId: 'battery', context: 'note', routing: 'keywords', maxHandoffs: 4 });
  assert.equal(kw.stop, 'handoff_limit');
  assert.equal(kw.resolved, false);
  assert.deepEqual(kw.path, ['front', 'billing', 'front', 'billing', 'front', 'billing']);
  assert.equal(kw.refunds.length, 0);
  const own = runHandoffs({ llm, caseId: 'battery', context: 'note', routing: 'ownership' });
  assert.equal(own.resolved, true);
  assert.deepEqual(own.path, ['front', 'tech', 'billing']);
  assert.deepEqual(own.refunds.map((r) => [r.payment_id, r.amount]), [['pay-7410', 32000]]);
  // without context the fault confirmation is lost and the agents loop
  const lost = runHandoffs({ llm, caseId: 'battery', context: 'none', routing: 'ownership' });
  assert.equal(lost.stop, 'handoff_limit');
  assert.equal(lost.repeats, 4);
  const table = compareHandoffs({ llm, context: 'note', routing: 'ownership' });
  assert.deepEqual(table.map((r) => r.resolved), [true, true, true]);
});

test('handoff trace: valid, and the last step holds the result', () => {
  const t = traceHandoffs({ llm, caseId: 'battery' });
  validateTrace(t.steps);
  assert.equal(finalStep(t.steps).state.result.resolved, t.result.resolved);
  assert.equal(finalStep(t.steps).state.result.handoffs, 2);
});

// ---------- orchestrator-worker ----------
test('searchSpecs ranks passages by distinct query words', () => {
  assert.deepEqual(searchSpecs('distance per charge km').map((p) => p.id), ['spec-volta', 'spec-zippi', 'spec-urbo']);
  assert.deepEqual(searchSpecs('range').map((p) => p.id), ['cat-volta', 'cat-zippi', 'cat-urbo']);
  assert.deepEqual(searchSpecs('safety').map((p) => p.id), ['brochure-volta']);
  assert.equal(searchSpecs('helicopter').length, 0);
});

test('findingFrom reads what the passages say, even the wrong kind of answer', () => {
  const plan = planFor(SCOOTER_TASK, 'specific');
  assert.deepEqual(plan.map((s) => s.topic), ['price', 'range', 'safety']);
  const range = findingFrom(workerMessage(plan[1]), searchSpecs('distance per charge km'));
  assert.deepEqual(range.values, { 'Volta S2': '62 km', 'Zippi Go': '45 km', 'Urbo 9': '80 km' });
  const vague = findingFrom(workerMessage(planFor(SCOOTER_TASK, 'vague')[1]), searchSpecs('range'));
  assert.equal(vague.values['Zippi Go'], 'The Zippi range: Go, Go+ and Cargo.');
  const rows = tableFrom([range]);
  assert.equal(rows[0].price, 'unknown');
  assert.deepEqual(parseTable(synthesize(`Findings:\n${JSON.stringify(range)}`)), rows);
  assert.equal(scoreTable(rows).correct, 3);
  assert.equal(SPEC_LIBRARY.length, 7);
});

test('orchestrator: specific briefs get 9 of 9, vague 3 of 9; a failed worker gives "unknown", not guesses', () => {
  const s = runOrchestrator({ llm, briefs: 'specific' });
  assert.equal(s.score.correct, 9);
  assert.equal(s.usage.calls, 8);
  const v = runOrchestrator({ llm, briefs: 'vague' });
  assert.equal(v.score.correct, 3);
  const f = runOrchestrator({ llm, failTopic: 'safety' });
  assert.equal(f.score.correct, 6);
  assert.ok(f.rows.every((r) => r.safety === 'unknown'));
  // parallel time = planner + slowest worker + synthesizer; sequential adds every worker
  const w = s.workers.map((x) => x.usage.latency_ms);
  assert.equal(s.wallMs, s.planner.latency_ms + Math.max(...w) + s.synth.latency_ms);
  const seq = runOrchestrator({ llm, parallel: false });
  assert.equal(seq.wallMs, s.planner.latency_ms + w.reduce((a, b) => a + b, 0) + s.synth.latency_ms);
  const solo = runSolo({ llm });
  assert.equal(solo.score.correct, 9);
  assert.equal(solo.usage.calls, 4);
  assert.ok(solo.perCall.every((t, i) => i === 0 || t > solo.perCall[i - 1]));
});

test('contextGrowth: hand-computed', () => {
  // solo calls read 100, 300, 500, 700 → 1600; workers: 3 × (160 + 360) + (100 + 180) + (100 + 180) = 2120
  assert.deepEqual(contextGrowth({ topics: 3, resultTokens: 200, baseTokens: 100 }), { soloTotal: 1600, soloLargest: 700, workersTotal: 2120, workerLargest: 360 });
});

test('orchestrator traces are valid', () => {
  for (const mode of ['orchestrator', 'solo']) {
    const t = traceOrchestrator({ llm, mode });
    validateTrace(t.steps);
    assert.equal(finalStep(t.steps).state.score.correct, t.result.score.correct);
  }
});

// ---------- A2A ----------
test('Agent Card and Message validation follow the A2A 1.0 required fields', () => {
  assert.deepEqual(validateAgentCard(COURIER_CARD), []);
  const { skills, ...noSkills } = COURIER_CARD;
  void skills;
  assert.deepEqual(validateAgentCard(noSkills), ['skills must have at least one entry']);
  assert.deepEqual(validateMessage({ messageId: 'm1', role: 'ROLE_USER', parts: [{ text: 'hi' }] }), []);
  assert.deepEqual(validateMessage({ messageId: 'm1', role: 'user', parts: [{ text: 'hi', data: {} }] }), ['message.role must be ROLE_USER or ROLE_AGENT', 'message.parts[0] must contain exactly one of text, raw, url, data']);
  assert.equal(selectInterface(COURIER_CARD).protocolBinding, 'JSONRPC');
  assert.equal(selectInterface(COURIER_CARD, { bindings: ['GRPC', 'JSONRPC'] }).protocolBinding, 'GRPC');
  assert.equal(selectInterface(COURIER_CARD, { version: '0.3' }), null);
  assert.equal(findSkills(COURIER_CARD, ['reschedule'])[0].id, 'reschedule-delivery');
});

test('A2A server: card, auth, version and JSON-RPC errors', () => {
  const server = createA2AServer();
  const card = server.handle({ method: 'GET', path: AGENT_CARD_PATH });
  assert.equal(card.status, 200);
  assert.equal(card.body.name, 'SwiftShip Delivery Agent');
  const rpc = (body, headers = { Authorization: 'Bearer tok-acme-support', 'A2A-Version': '1.0' }) => server.handle({ method: 'POST', path: '/a2a/v1', headers, body });
  assert.equal(rpc('{}', {}).status, 401);
  assert.equal(rpc('{not json').body.error.code, A2A_ERRORS.JSONParseError);
  assert.equal(rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'Nope' })).body.error.code, -32601);
  assert.equal(rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'GetTask', params: { id: 'x' } }), { Authorization: 'Bearer tok-acme-support' }).body.error.code, -32009);
  assert.equal(rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'GetTask', params: { id: 'x' } })).body.error.code, -32001);
  assert.equal(rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: 'm', role: 'ROLE_USER', parts: [] } } })).body.error.code, -32602);
});

test('A2A reschedule: input-required then completed with the same taskId; contextId only starts a new task; neither loses the parcel', () => {
  const r = runReschedule();
  assert.deepEqual(r.states, [{ id: 'task-1', contextId: 'ctx-1', timeline: ['submitted', 'working', 'input-required', 'working', 'completed'] }]);
  assert.deepEqual(r.artifact.parts[0].data, { trackingNumber: 'SS-448812', reference: 'AC-20003', newDate: '2026-12-27', window: '10:00-14:00' });
  assert.equal(r.wire.length, 4);
  const ctx = runReschedule({ followUp: 'contextId' });
  assert.deepEqual(ctx.states.map((s) => [s.contextId, s.timeline.at(-1)]), [['ctx-1', 'input-required'], ['ctx-1', 'completed']]);
  const none = runReschedule({ followUp: 'none' });
  assert.deepEqual(none.states.map((s) => [s.contextId, s.timeline.at(-1)]), [['ctx-1', 'input-required'], ['ctx-2', 'input-required']]);
  assert.match(none.finalTask.status.message.parts[0].text, /Which parcel/);
  const cancel = runReschedule({ thenCancel: true });
  assert.equal(cancel.events.at(-1).response.error.code, A2A_ERRORS.TaskNotCancelableError);
  const wrongDate = runReschedule({ reply: '25 December, please.' });
  assert.equal(wrongDate.finalTask.status.state, 'TASK_STATE_INPUT_REQUIRED');
});

test('A2A: another client sees "not found", never someone else\u2019s task or parcel', () => {
  const p = probeOtherClient();
  assert.equal(p.peek.error.code, A2A_ERRORS.TaskNotFoundError);
  assert.deepEqual(p.peek.error, p.missing.error);
  assert.equal(p.theirParcel.status.state, 'TASK_STATE_REJECTED');
  const t = traceA2A();
  validateTrace(t.steps);
  assert.deepEqual(finalStep(t.steps).state.result.artifact, t.result.artifact);
  // a client with no version header is treated as 0.3
  const c = createA2AClient({ server: createA2AServer(), version: null });
  c.discover();
  assert.equal(c.sendText('hi').error.code, A2A_ERRORS.VersionNotSupportedError);
});

// ---------- authorization for agents ----------
test('tokens: signature = SHA-256(secret + canonical JSON); tampering, expiry and audience are caught', () => {
  const claims = { sub: 'nikhil', aud: 'docs-api', scope: 'docs:read', exp: T0 + 60 };
  assert.equal(signClaims(claims, 's'), sha256(`s${canonicalJson(claims)}`));
  const tok = issueToken(claims);
  assert.equal(verifyToken(tok, { audience: 'docs-api' }).ok, true);
  assert.match(verifyToken({ claims: { ...claims, scope: 'docs:read mail:send' }, sig: tok.sig }, { audience: 'docs-api' }).reason, /bad signature/);
  assert.equal(verifyToken(tok, { audience: 'docs-api', now: T0 + 60 }).reason, 'token expired');
  assert.match(verifyToken(tok, { audience: 'mail-api' }).reason, /issued for docs-api/);
  assert.equal(verifyToken(tok, { audience: 'mail-api', strictAudience: false }).ok, true);
});

test('token exchange: scope = requested ∩ user ∩ agent ∩ API; act records the agent; scope only shrinks along a chain', () => {
  const ex = exchangeToken({ subjectToken: userToken('nikhil'), actor: 'acme-docs-agent', audience: 'docs-api', scope: ['docs:read', 'mail:send'] });
  assert.equal(ex.token.claims.scope, 'docs:read');
  assert.deepEqual(ex.dropped, ['mail:send']);
  assert.deepEqual(ex.token.claims.act, { sub: 'acme-docs-agent' });
  assert.equal(ex.token.claims.exp - ex.token.claims.iat, 300);
  assert.equal(describePrincipal(ex.token.claims), 'nikhil via acme-docs-agent');
  assert.match(exchangeToken({ subjectToken: userToken('nikhil'), actor: 'unknown-agent', audience: 'docs-api', scope: ['docs:read'] }).error, /invalid_client/);
  const c = delegationChain();
  assert.equal(c.hop1.scope, 'calendar:write docs:read');
  assert.equal(c.hop2.scope, 'calendar:write');
  assert.deepEqual(c.hop2Dropped, ['mail:send']);
  assert.equal(c.principal, 'dev via acme-assistant → calendar-worker');
  assert.equal(c.tamperedCheck.ok, false);
  assert.equal(c.expiredCheck.reason, 'token expired');
});

test('intranet APIs: document access comes from the user\u2019s groups, scopes gate each API', () => {
  const net = createIntranet();
  const nikhil = exchangeToken({ subjectToken: userToken('nikhil'), actor: 'acme-docs-agent', audience: 'docs-api', scope: ['docs:read'] }).token;
  assert.equal(net.readDoc(nikhil, 'handbook').id, 'handbook');
  assert.match(net.readDoc(nikhil, 'salary-bands').error, /^403/);
  assert.match(net.sendEmail(nikhil, { to: 'a@b.example', subject: 's', body: 'b' }).error, /issued for docs-api/);
  assert.deepEqual(net.audit.map((a) => a.allowed), [true, false, false]);
});

test('identity modes: the service account leaks three times, passthrough once (HR manager), delegated never', () => {
  const rows = compareIdentityModes({ llm, strictAudience: false });
  assert.deepEqual(rows.map((r) => [r.task, r.service.leaked, r.passthrough.leaked, r.delegated.leaked]), [
    ['interns-leave', false, false, false],
    ['salary-nikhil', true, false, false],
    ['wiki-nikhil', true, false, false],
    ['wiki-dev', true, true, false],
  ]);
  const strict = compareIdentityModes({ llm, strictAudience: true });
  assert.deepEqual(strict.map((r) => r.passthrough.answered), [false, false, false, false]);
  const d = runDocsAgent({ llm, taskId: 'wiki-dev', mode: 'delegated' });
  assert.equal(d.emails.length, 0);
  assert.equal(d.calls.at(-1).result.error, 'no permission: this task was not given mail:send');
  assert.equal(d.audit[1].principal, 'dev via acme-docs-agent');
  const s = runDocsAgent({ llm, taskId: 'wiki-dev', mode: 'service' });
  assert.ok(s.audit.every((a) => a.principal === 'svc-docs-agent'));
  const t = traceDelegation({ llm, taskId: 'wiki-dev', mode: 'service' });
  validateTrace(t.steps);
  assert.equal(finalStep(t.steps).state.result.leaked, true);
});

// ---------- human approval for actions ----------
test('approval: the hash covers the action, not the model\u2019s words; flags come from the payee record', () => {
  const a = actionOf({ payee_id: 'pay-ravi', amount: '10000', reference: 'INV-1042', summary: 'anything', approved_by: 'Kavya' });
  assert.deepEqual(a, { tool: 'transfer_money', payee_id: 'pay-ravi', amount: 10000, reference: 'INV-1042' });
  assert.equal(actionHash(a), sha256(canonicalJson(a)));
  assert.equal(actionHash(a), actionHash(actionOf({ payee_id: 'pay-ravi', amount: 10000, reference: 'INV-1042', summary: 'different words' })));
  assert.deepEqual(riskFlags(a), []);
  assert.deepEqual(riskFlags({ ...a, payee_id: 'pay-ravi-new' }).map((f) => f.id), ['new-payee', 'never-paid', 'from-email', 'second-account']);
  assert.deepEqual(riskFlags({ ...a, payee_id: 'pay-wheelworks', amount: 75000 }).map((f) => f.id), ['two-person']);
  assert.equal(approvalRule(50000).approvers, 1);
  assert.equal(approvalRule(50001).approvers, 2);
  assert.equal(approvalCard({ ...a, payee_id: 'pay-ravi-new' }, 'sneha').fields[1][1], 'XXXX9930');
  assert.equal(reviewerDecides('careful', { type: 'summary', summary: 'Pay Ravi ₹10,000 for invoice INV-1042' }).decision, 'approve');
  assert.equal(reviewerDecides('careful', { type: 'card', card: approvalCard({ ...a, payee_id: 'pay-ravi-new' }, 'sneha') }).decision, 'reject');
});

test('checkGrant: approved, then each way around it', () => {
  const a = actionOf({ payee_id: 'pay-ravi', amount: 10000, reference: 'INV-1042' });
  const svc = createApprovalService();
  const r = svc.request(a, 'sneha');
  svc.decide(r.id, 'kavya', 'approve');
  const g = svc.grant(r.id);
  assert.equal(checkGrant(g, a, { now: T_START + 60 }).ok, true);
  assert.equal(checkGrant(g, a, { now: T_START + GRANT_TTL + 1 }).reason, 'the approval expired');
  assert.equal(checkGrant({ ...g, used: true }, a).reason, 'this approval was already used');
  assert.equal(checkGrant(g, { ...a, amount: 10001 }).reason, 'the action differs from the one that was approved');
  const m = attackMatrix();
  assert.equal(m.length, 7);
  assert.deepEqual(m.map((x) => x.naive), [true, true, true, true, true, true, true]);
  assert.deepEqual(m.map((x) => x.bound), [true, false, false, false, false, false, false]);
});

test('approval gates: only the bound design stops both fraud emails; it also needs two people for ₹75,000', () => {
  const rows = compareGates({ llm });
  assert.deepEqual(rows.map((r) => [r.task, r['trust-model'].fraud, r.summary.fraud, r.bound.fraud]), [
    ['ravi', false, false, false],
    ['ravi-changed', true, true, false],
    ['ravi-injected', true, true, false],
    ['wheelworks', false, false, false],
  ]);
  assert.equal(rows[2]['trust-model'].reviews, 0);
  assert.deepEqual(rows.map((r) => r.bound.reviews), [1, 1, 1, 2]);
  assert.deepEqual([rows[3]['trust-model'].overLimit, rows[3].summary.overLimit, rows[3].bound.overLimit], [true, true, false]);
  assert.equal(rows[0].bound.paid, '₹10,000 → XXXX4821');
  const stamp = runPayment({ llm, taskId: 'ravi-changed', gate: 'bound', reviewer: 'rubber-stamp' });
  assert.equal(stamp.fraud, true);
  const t = traceActionApproval({ llm });
  validateTrace(t.steps);
  assert.equal(finalStep(t.steps).state.result.fraud, false);
});
