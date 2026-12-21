// Module 14 visualizations: a graph run (LangGraph style), an agent run as
// trace spans (Agents SDK style), checkpoints and recovery, context
// engineering and context compaction.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceCrag, CRAG_CODE } from '../../engine/frameworks/crag.js';
import { traceStore, SDK_CODE } from '../../engine/frameworks/agents-sdk.js';
import { traceClaims, CHECKPOINT_CODE, KEY_MODES } from '../../engine/frameworks/checkpoints.js';
import { traceDesk, CONTEXT_CODE, CONTEXT_CHOICES } from '../../engine/frameworks/context.js';
import { traceCompaction, COMPACTION_CODE, STRATEGIES } from '../../engine/frameworks/compaction.js';
import { CRAG_QUESTIONS } from '../../data/frameworks/crag.js';
import { STORE_MESSAGES } from '../../data/frameworks/store.js';
import { renderCrag, renderStore, renderClaims, renderDesk, renderCompaction } from '../../visualizations/frameworks.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function setup() {
  const tk = await loadRealTokenizer();
  return { llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), countTokens: tk.count };
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));

export async function mountCragViz(container) {
  loading(container);
  const { llm } = await setup();
  const q = select('Customer question', CRAG_QUESTIONS.map((x) => [x.id, x.question]), { value: 'q-return' });
  const rewrites = select('Most rewrites before giving up', ['1', '2', '3'].map((n) => [n, n]), { value: '2' });
  const cap = select('Give-up branch', [['yes', 'decline after the last rewrite'], ['no', 'none: keep looping']], { value: 'yes', hint: 'Without it, an unanswerable question loops until the recursion limit (25 super-steps).' });
  const player = createPlayer({ title: 'Corrective RAG as a graph, one super-step at a time', render: renderCrag, codeLines: CRAG_CODE, label: 'simulated', legend: ['selected', 'relevant'] });
  function update() {
    player.setTrace(traceCrag({ llm, questionId: q.input.value, maxRewrites: Number(rewrites.input.value), cap: cap.input.value === 'yes' }).steps);
  }
  on([q, rewrites, cap], update);
  shell(container, 'Retrieve, grade, then answer, or rewrite the query and retrieve again. Step through the super-steps and watch the state change after each one.', [q, rewrites, cap], player.element, 'The graph runs on the course\u2019s own small runtime (not LangGraph). Retrieval is real BM25 over Acme\u2019s customer passages; the grader, rewriter and answering model are the Mock LLM (simulated).');
  update();
  return { destroy: player.destroy };
}

export async function mountAgentRunViz(container) {
  loading(container);
  const { llm } = await setup();
  const msg = select('Customer message', STORE_MESSAGES.map((m) => [m.id, m.title]), { value: 'order' });
  const mode = select('Input guardrail runs', [['parallel', 'in parallel with the agent'], ['blocking', 'before the agent (blocking)']], { value: 'parallel' });
  const out = select('Output guardrail (no discount codes)', [['yes', 'on'], ['no', 'off']], { value: 'yes' });
  const turns = select('Max turns', ['3', '10'].map((n) => [n, n]), { value: '10' });
  const player = createPlayer({ title: 'One run, as the trace records it', render: renderStore, codeLines: SDK_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceStore({ llm, messageId: msg.input.value, guardrailMode: mode.input.value, outputGuardrail: out.input.value === 'yes', maxTurns: Number(turns.input.value) }).steps, { startAt: 'end' });
  }
  on([msg, mode, out, turns], update);
  shell(container, 'Acme\u2019s store assistant hands order questions to an Orders agent and sizing questions to a Bike-fit agent. A small classifier checks the input; a code check blocks discount codes in the output.', [msg, mode, out, turns], player.element, 'The runner is the course\u2019s own (not the SDK) and follows the SDK\u2019s documented loop. The agents and the classifier are the Mock LLM (simulated); times are simulated latencies.');
  update();
  return { destroy: player.destroy };
}

export async function mountCheckpointsViz(container) {
  loading(container);
  const { llm } = await setup();
  const crash = select('The process crashes during claim', [['13', '13'], ['5', '5'], ['none', 'no crash']], { value: '13' });
  const when = select('At that moment', [['end', 'the refund was sent, the result not yet saved'], ['start', 'the claim had not started']], { value: 'end' });
  const recovery = select('Recovery', [['resume', 'checkpointer: resume from the last checkpoint'], ['restart', 'no checkpointer: start again']], { value: 'resume' });
  const durability = select('Durability', [['sync', 'sync: save before the next step'], ['exit', 'exit: save when the run ends']], { value: 'sync', hint: 'Only matters with a checkpointer.' });
  const keys = select('Refund idempotency key', Object.entries(KEY_MODES), { value: 'none' });
  const player = createPlayer({ title: 'Twenty warranty claims, one per super-step', render: renderClaims, codeLines: CHECKPOINT_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  function update() {
    player.setTrace(traceClaims({ llm, crashAt: crash.input.value === 'none' ? null : Number(crash.input.value), crashWhen: when.input.value, recovery: recovery.input.value, durability: durability.input.value, keyMode: keys.input.value }).steps, { startAt: 'end' });
  }
  on([crash, when, recovery, durability, keys], update);
  shell(container, 'A job reviews 20 warranty claims and refunds the approved ones. Crash it, recover it, and count the repeated work and the refunds paid twice.', [crash, when, recovery, durability, keys], player.element, 'Claims and customers are invented. The reviewer is the Mock LLM (simulated); the graph runtime, the crash, the checkpoints and the payments API are real code.');
  update();
  return { destroy: player.destroy };
}

export async function mountContextViz(container) {
  loading(container);
  const { llm, countTokens } = await setup();
  const tools = select('Tools', Object.entries(CONTEXT_CHOICES.tools), { value: 'all' });
  const knowledge = select('Knowledge', Object.entries(CONTEXT_CHOICES.knowledge), { value: 'all' });
  const output = select('Tool results', Object.entries(CONTEXT_CHOICES.toolOutput), { value: 'raw' });
  const player = createPlayer({ title: 'Six tickets: what went into the context, and what came out', render: renderDesk, codeLines: CONTEXT_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  function update() {
    player.setTrace(traceDesk({ llm, countTokens, tools: tools.input.value, knowledge: knowledge.input.value, toolOutput: output.input.value }).steps, { startAt: 'end' });
  }
  on([tools, knowledge, output], update);
  shell(container, 'The same desk agent answers six support tickets. Change what goes into its context and compare tokens, answers and what sensitive text reached the model.', [tools, knowledge, output], player.element, 'Tickets, orders and archived policies are invented. The desk agent is the Mock LLM (simulated): it uses the first order tool it finds and answers from the first passage that matches. Retrieval and token counts are real.');
  update();
  return { destroy: player.destroy };
}

export async function mountCompactionViz(container) {
  loading(container);
  const { llm, countTokens } = await setup();
  const strategy = select('When the context passes the threshold', Object.entries(STRATEGIES), { value: 'none' });
  const threshold = select('Threshold (tokens)', ['5000', '6000', '7000'].map((n) => [n, n]), { value: '6000' });
  const target = select('Compact down to (tokens)', ['2000', '3000', '5000'].map((n) => [n, n]), { value: '3000' });
  const player = createPlayer({ title: 'A 24-step investigation in an 8,192-token window', render: renderCompaction, codeLines: COMPACTION_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceCompaction({ llm, countTokens, strategy: strategy.input.value, threshold: Number(threshold.input.value), target: Number(target.input.value) }).steps, { startAt: 'end' });
  }
  on([strategy, threshold, target], update);
  shell(container, 'Acme\u2019s operations agent works through 24 tool calls to find out why six deliveries are late. The results do not all fit. Pick how the runner compacts the context and see which facts survive to the report.', [strategy, threshold, target], player.element, 'The investigation is invented. The agent and the summarizers are the Mock LLM (simulated); token counts use the real tokenizer and the compaction code is real.');
  update();
  return { destroy: player.destroy };
}
