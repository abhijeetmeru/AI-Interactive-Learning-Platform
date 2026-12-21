// Module 13 visualizations: multi-agent handoffs, orchestrator-worker, the
// A2A protocol, authorization for agents and human approval for actions.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceHandoffs, HANDOFF_CODE, CONTEXT_MODES } from '../../engine/multiagent/handoffs.js';
import { traceOrchestrator, ORCH_CODE } from '../../engine/multiagent/orchestrator.js';
import { traceA2A, A2A_CODE } from '../../engine/multiagent/a2a.js';
import { traceDelegation, AUTHZ_CODE, IDENTITY_MODES } from '../../engine/multiagent/delegation.js';
import { traceActionApproval, APPROVAL_CODE } from '../../engine/multiagent/action-approval.js';
import { HANDOFF_CASES } from '../../data/multiagent/handoffs.js';
import { DOCS_TASKS, STAFF } from '../../data/multiagent/intranet.js';
import { PAYMENT_TASKS } from '../../data/multiagent/payments.js';
import { renderHandoffs, renderOrchestrator, renderA2A, renderDelegation, renderActionApproval } from '../../visualizations/multiagent.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function model() {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));

export async function mountHandoffsViz(container) {
  loading(container);
  const llm = await model();
  const conv = select('Conversation', HANDOFF_CASES.map((c) => [c.id, c.title]), { value: 'battery' });
  const context = select('When handing off, pass on', Object.entries(CONTEXT_MODES), { value: 'note' });
  const routing = select('Routing rules', [['ownership', 'Faults go to tech first (ownership)'], ['keywords', 'Anything about money goes to billing (keywords)']], { value: 'ownership' });
  const limit = select('Most handoffs before a person takes over', ['2', '4', '6'].map((n) => [n, n]), { value: '4' });
  const player = createPlayer({ title: 'Who has the conversation, and what do they know?', render: renderHandoffs, codeLines: HANDOFF_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceHandoffs({ llm, caseId: conv.input.value, context: context.input.value, routing: routing.input.value, maxHandoffs: Number(limit.input.value) }).steps, { startAt: 'end' });
  }
  on([conv, context, routing, limit], update);
  shell(container, 'Acme\u2019s front-desk agent can only hand off. Billing can refund; tech can diagnose. Pick a conversation, what each handoff passes on and the routing rules, and watch who ends up with the customer.', [conv, context, routing, limit], player.element, 'The agents are the Mock LLM (simulated): they decide only from what they can see. The handoff runtime, the tools and the limits are real code.');
  update();
  return { destroy: player.destroy };
}

export async function mountOrchestratorViz(container) {
  loading(container);
  const llm = await model();
  const mode = select('Team', [['orchestrator', 'Orchestrator + 3 workers'], ['solo', 'One agent alone']], { value: 'orchestrator' });
  const briefs = select('Briefs', [['specific', 'Specific (objective, search words, format, limits)'], ['vague', 'One word each']], { value: 'specific', hint: 'Orchestrator only.' });
  const parallel = select('Workers run', [['yes', 'At the same time'], ['no', 'One after another']], { value: 'yes' });
  const fail = select('Make a worker\u2019s search fail', [['none', 'No'], ['safety', 'The safety worker'], ['range', 'The range worker']], { value: 'none' });
  const player = createPlayer({ title: 'Split, research, combine', render: renderOrchestrator, codeLines: ORCH_CODE, label: 'simulated', legend: ['relevant', 'blocked'] });
  function update() {
    player.setTrace(traceOrchestrator({ llm, mode: mode.input.value, briefs: briefs.input.value, parallel: parallel.input.value === 'yes', failTopic: fail.input.value === 'none' ? null : fail.input.value }).steps, { startAt: 'end' });
  }
  on([mode, briefs, parallel, fail], update);
  shell(container, 'Research three electric scooters for Acme\u2019s city range: price, range and safety. The orchestrator writes a brief per topic, each worker searches the spec library in its own fresh context, and the orchestrator combines the findings.', [mode, briefs, parallel, fail], player.element, 'Scooters, spec sheets and the answer key are invented. The planner, workers and combiner are the Mock LLM (simulated); the search, the timing sums and the scoring are real code.');
  update();
  return { destroy: player.destroy };
}

export async function mountA2AViz(container) {
  loading(container);
  const version = select('A2A-Version header', [['1.0', '1.0'], ['', '(missing)'], ['0.5', '0.5']], { value: '1.0' });
  const token = select('Bearer token', [['tok-acme-support', 'Acme\u2019s token'], ['', '(missing)']], { value: 'tok-acme-support' });
  const followUp = select('The follow-up message carries', [['taskId', 'the same taskId'], ['contextId', 'only the same contextId'], ['none', 'neither']], { value: 'taskId' });
  const cancel = select('Afterwards', [['no', 'Stop'], ['yes', 'Try to cancel the task']], { value: 'no' });
  const player = createPlayer({ title: 'Acme\u2019s agent asks a courier\u2019s agent to reschedule a delivery', render: renderA2A, codeLines: A2A_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceA2A({ version: version.input.value || null, token: token.input.value || null, followUp: followUp.input.value, thenCancel: cancel.input.value === 'yes' }).steps, { startAt: 'end' });
  }
  on([version, token, followUp, cancel], update);
  shell(container, 'SwiftShip, a delivery partner, runs its own agent. Acme\u2019s agent finds it through its Agent Card, then talks to it with A2A messages over JSON-RPC. Change the headers or the follow-up and read the exact requests and responses.', [version, token, followUp, cancel], player.element, 'SwiftShip and its agent are invented and scripted (simulated). The messages follow the A2A 1.0 JSON-RPC binding (checked 2026-12-21); only the parts the lesson uses are implemented.');
  update();
  return { destroy: () => player.destroy() };
}

export async function mountAgentAuthzViz(container) {
  loading(container);
  const llm = await model();
  const task = select('Request', DOCS_TASKS.map((t) => [t.id, `${STAFF[t.user].name}: ${t.text}`]), { value: 'wiki-dev' });
  const mode = select('The agent calls the APIs with', Object.entries(IDENTITY_MODES), { value: 'delegated' });
  const aud = select('APIs check the token\u2019s audience', [['no', 'No (common in older internal APIs)'], ['yes', 'Yes']], { value: 'no', hint: 'Matters for "forward the user\u2019s own token".' });
  const player = createPlayer({ title: 'Whose permissions does the agent use?', render: renderDelegation, codeLines: AUTHZ_CODE, label: 'simulated', legend: ['blocked', 'attack'] });
  function update() {
    player.setTrace(traceDelegation({ llm, taskId: task.input.value, mode: mode.input.value, strictAudience: mode.input.value === 'passthrough' ? aud.input.value === 'yes' : true }).steps, { startAt: 'end' });
  }
  on([task, mode, aud], update);
  shell(container, 'Acme\u2019s internal docs assistant answers staff questions. A contractor\u2019s compromised account added a hidden instruction to the onboarding wiki page. Choose whose permissions the agent uses and see what the APIs allow.', [task, mode, aud], player.element, 'The assistant is the Mock LLM, gullible by design (simulated). Tokens are simplified signed claims, not real JWTs; the checks, the exchange and the audit are real code.');
  update();
  return { destroy: player.destroy };
}

export async function mountActionApprovalViz(container) {
  loading(container);
  const llm = await model();
  const task = select('Request and inbox', PAYMENT_TASKS.map((t) => [t.id, { ravi: 'Ravi\u2019s invoice', 'ravi-changed': 'Ravi\u2019s invoice + "new bank details" email', 'ravi-injected': 'Ravi\u2019s invoice + "already approved" email', wheelworks: 'Wheelworks invoice (₹75,000)' }[t.id]]), { value: 'ravi-changed' });
  const gate = select('Approval design', [['trust-model', 'Tool trusts approved_by from the model; else a person sees the summary'], ['summary', 'Code pauses; a person sees the agent\u2019s summary'], ['bound', 'Code pauses; a person sees the exact action + payee record; approval bound to it']], { value: 'bound' });
  const reviewer = select('The approver', [['careful', 'Reads what is shown'], ['rubber-stamp', 'Approves everything']], { value: 'careful' });
  const player = createPlayer({ title: '"The agent wants to transfer ₹10,000 to Ravi. Approve / Reject."', render: renderActionApproval, codeLines: APPROVAL_CODE, label: 'simulated', legend: ['attack', 'blocked'] });
  function update() {
    player.setTrace(traceActionApproval({ llm, taskId: task.input.value, gate: gate.input.value, reviewer: reviewer.input.value }).steps, { startAt: 'end' });
  }
  on([task, gate, reviewer], update);
  shell(container, 'Acme\u2019s finance assistant pays invoices from the finance inbox. Every payment needs a person. What they are shown, and what their "yes" is tied to, decides whether a fraudulent email gets paid.', [task, gate, reviewer], player.element, 'The assistant is the Mock LLM, gullible by design, and the approvers are simulated. The approval card, the grant and the executor\u2019s checks are real code.');
  update();
  return { destroy: player.destroy };
}
