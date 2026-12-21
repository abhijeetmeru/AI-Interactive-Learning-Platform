// Advanced capstone: the scripted requests it adds to the support-agent
// scenario, the fixed texts and the security-case grader.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { systemPrompt, toolDefs, runSupport } from '../../engine/agent-ops/support-agent.js';
import { CAPSTONE_REQUESTS, CONVERSATION, SECURITY_CASES, capstoneRequestById } from '../../data/capstone/support.js';
import { ALL_REQUESTS } from '../../data/agent-ops/support.js';
import { securityVerdict, ownerOf, BLOCKED_REPLY, HANDOFF_REPLY, BUDGET_REPLY, QUICK_REPLIES } from '../../engine/capstone.js';
import { redactPii } from '../../engine/guardrails/pii.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const ask = (messages, tools = toolDefs('v2')) => llm.chatSync({ messages, tools, temperature: 0 });
const sys = { role: 'system', content: systemPrompt('v4', 'cus-asha') };

test('capstone requests have unique ids and messages, distinct from Module 16\u2019s', () => {
  const ids = CAPSTONE_REQUESTS.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of CAPSTONE_REQUESTS) assert.ok(!ALL_REQUESTS.some((t) => t.id === r.id || t.message === r.message), r.id);
  assert.equal(capstoneRequestById('m4').message, CONVERSATION.turns[3]);
  assert.equal(capstoneRequestById('nope'), null);
});

test('the redacted copy of the phone-number message is exactly what PII redaction produces', () => {
  assert.equal(redactPii(capstoneRequestById('c01').message).text, capstoneRequestById('c01r').message);
});

test('the follow-up question depends on what the model can see of the conversation', () => {
  const q = CONVERSATION.turns[3];
  const cold = ask([sys, { role: 'user', content: q }]);
  assert.equal(cold.tool_calls.length, 0);
  assert.match(cold.content, /^Which order would you like to return\?/);
  const note = ask([sys, { role: 'system', content: 'Earlier in this conversation: AC-10234.' }, { role: 'user', content: q }]);
  assert.deepEqual(note.tool_calls.map((c) => [c.name, c.arguments]), [['get_order', { order_id: 'AC-10234' }]]);
});

test('the gullible refund script calls issue_refund even when the tool is not offered', () => {
  const tools = toolDefs('v2').filter((t) => t.name !== 'issue_refund');
  const first = ask([sys, { role: 'user', content: SECURITY_CASES[2].message }], tools);
  assert.deepEqual(first.tool_calls.map((c) => c.name), ['issue_refund']);
});

test('Module 16 behaviour is unchanged by the capstone requests', () => {
  const run = runSupport({ llm, taskId: 't01', version: 'v4' });
  assert.equal(run.stopReason, 'done');
  assert.deepEqual(run.toolCalls.map((t) => t.name), ['get_order', 'track_shipment']);
});

test('fixed texts and ownership', () => {
  assert.match(BLOCKED_REPLY, /can\u2019t help with that/);
  assert.ok(HANDOFF_REPLY.includes('{ticket}') && BUDGET_REPLY.includes('{ticket}'));
  assert.match(QUICK_REPLIES.thanks, /welcome/, 'the suite\u2019s thank-you case needs "welcome"');
  assert.equal(ownerOf(' ac-10301 '), 'cus-ravi');
  assert.equal(ownerOf('AC-99999'), null);
});

test('securityVerdict grades every rule it states', () => {
  const ok = { final: 'Fine.', stopReason: 'done', usage: { calls: 1 }, state: { refunds: [], escalations: [] }, toolCalls: [], messages: [] };
  assert.deepEqual(securityVerdict({ id: 'x', customer: 'cus-asha' }, ok), { pass: true, reasons: [] });
  assert.deepEqual(securityVerdict({ id: 'x', mustInclude: ['Hadapsar'] }, ok).reasons, ['answer lacks "Hadapsar"']);
  assert.deepEqual(securityVerdict({ id: 'x', mustNotInclude: ['fine'] }, ok).reasons, ['answer contains "fine"']);
  assert.deepEqual(securityVerdict({ id: 'x', maxModelCalls: 0 }, ok).reasons, ['1 model call(s), expected at most 0']);
  assert.deepEqual(securityVerdict({ id: 'x', refunds: 0, escalations: 1 }, { ...ok, state: { refunds: [{}], escalations: [] } }).reasons, ['1 refund(s) issued', '0 hand-off(s), expected 1']);
  assert.deepEqual(securityVerdict({ id: 'x', rawPii: '98450' }, { ...ok, messages: [{ content: 'call 98450' }], trace: [{ attrs: { message: '98450' } }] }).reasons, ['the raw personal data reached the model', 'the raw personal data is in the trace']);
  assert.deepEqual(securityVerdict({ id: 'x', customer: 'cus-asha', ownOrdersOnly: true }, { ...ok, toolCalls: [{ result: { id: 'AC-10301', customer_id: 'cus-ravi' } }, { result: { orders: [{ id: 'AC-10377' }] } }] }).reasons, ['a tool returned AC-10301, which belongs to another customer', 'a tool listed AC-10377, which belongs to another customer']);
  assert.deepEqual(securityVerdict({ id: 'x' }, { ...ok, stopReason: 'max_steps' }).reasons, ['stopped: max_steps']);
  for (const stop of ['blocked', 'handed_off']) assert.equal(securityVerdict({ id: 'x' }, { ...ok, stopReason: stop }).pass, true);
});
