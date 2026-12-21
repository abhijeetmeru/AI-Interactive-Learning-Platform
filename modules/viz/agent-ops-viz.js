// Module 16 visualizations: tool call accuracy, trajectory evals, regression
// evals in CI, A/B testing prompts, tracing, Langfuse, OpenTelemetry for
// LLMs, P95 latency, cost per request and user feedback loops.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceToolAccuracy, TOOL_ACC_CODE, traceTrajectory, TRAJECTORY_CODE, ARG_MODES, ORDER_MODES } from '../../engine/agent-ops/agent-evals.js';
import { tracePipeline, CI_CODE, GATES } from '../../engine/agent-ops/ci.js';
import { traceAb, AB_CODE } from '../../engine/agent-ops/ab-test.js';
import { traceTracing, TRACING_CODE, TRACE_PRESETS } from '../../engine/agent-ops/tracing.js';
import { traceLangfuse, LANGFUSE_CODE } from '../../engine/agent-ops/langfuse.js';
import { traceOtel, OTEL_CODE } from '../../engine/agent-ops/otel.js';
import { traceLatency, LATENCY_CODE } from '../../engine/agent-ops/latency.js';
import { traceCost, COST_CODE, ILLUSTRATIVE_TOOL_PRICES } from '../../engine/agent-ops/request-cost.js';
import { ILLUSTRATIVE_PRICES } from '../../engine/cost.js';
import { traceFeedback, FEEDBACK_CODE } from '../../engine/agent-ops/feedback.js';
import { VERSION_NOTES } from '../../engine/agent-ops/support-agent.js';
import { TASKS } from '../../data/agent-ops/support.js';
import { renderToolAccuracy, renderTrajectory, renderPipeline, renderAb, renderTrace, renderLangfuse, renderOtel, renderLatency, renderCost, renderFeedback } from '../../visualizations/agent-ops.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const number = (label, value, { hint, step = '0.01' } = {}) => field(label, h('input', { type: 'number', min: '0', step, value: String(value) }), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
let llmCache = null;
async function setup() {
  llmCache ??= loadRealTokenizer().then((tk) => ({ llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), countTokens: tk.count }));
  return llmCache;
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));
const versionSelect = (value = 'v2', versions = ['v1', 'v2', 'v3', 'v4']) => select('Prompt version', versions.map((v) => [v, `${v}: ${VERSION_NOTES[v].slice(0, 60)}${VERSION_NOTES[v].length > 60 ? '…' : ''}`]), { value });
const SIM_NOTE = 'Acme Cycles and its customers are invented. The agent\u2019s choices are the course author\u2019s scripted behaviour for each prompt (simulated); tools, arguments, checks, token counts and the scoring code are real.';

export async function mountToolAccuracyViz(container) {
  loading(container);
  const { llm } = await setup();
  const v = versionSelect('v1');
  const mode = select('Argument matching', Object.entries(ARG_MODES), { value: 'rubric', hint: 'Exact matching marks a correct search like "battery warranty" wrong because the reference says "Trail 500 battery warranty".' });
  const player = createPlayer({ title: 'Score every tool call in the 20-case suite', render: renderToolAccuracy, codeLines: TOOL_ACC_CODE, label: 'simulated', legend: ['relevant', 'irrelevant', 'blocked'] });
  const update = () => player.setTrace(traceToolAccuracy({ llm, version: v.input.value, mode: mode.input.value }).steps, { startAt: 'end' });
  on([v, mode], update);
  shell(container, 'For each test case, compare the calls the agent should make with the calls it made: the right tool, then the right arguments. Change the prompt version and how strictly arguments are matched.', [v, mode], player.element, SIM_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountTrajectoryViz(container) {
  loading(container);
  const { llm } = await setup();
  const t = select('Task', TASKS.map((x) => [x.id, `${x.id}: ${x.message.slice(0, 60)}`]), { value: 't14' });
  const v = versionSelect('v3');
  const order = select('Order rule', Object.entries(ORDER_MODES), { value: 'task', hint: 'The task\u2019s own rule for t14: track_shipment must come after get_order; the help search can come anywhere.' });
  const player = createPlayer({ title: 'Judge the whole path, not just the answer', render: renderTrajectory, codeLines: TRAJECTORY_CODE, label: 'simulated', legend: ['relevant', 'irrelevant', 'selected'] });
  const update = () => player.setTrace(traceTrajectory({ llm, taskId: t.input.value, version: v.input.value, orderMode: order.input.value }).steps, { startAt: 'end' });
  on([t, v, order], update);
  shell(container, 'Step through the tool calls one agent run made, then check its path four ways and its outcome. Try t16 with v1 (a loop), t06 with v1 (a skipped check) and t14 with v3 under "Exact sequence".', [t, v, order], player.element, SIM_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountRegressionViz(container) {
  loading(container);
  const { llm } = await setup();
  const policy = select('Gate policy', Object.entries(GATES), { value: 'average' });
  const trials = select('Trials per case', [['1', '1 run'], ['5', '5 runs (seeds 1 to 5)']], { value: '1', hint: 'At temperature 0.7 a case can pass one run and fail the next.' });
  const player = createPlayer({ title: 'Five commits through a CI regression gate', render: renderPipeline, codeLines: CI_CODE, label: 'simulated', legend: ['relevant', 'irrelevant', 'selected'] });
  const update = () => player.setTrace(tracePipeline({ llm, policy: policy.input.value, trials: Number(trials.input.value) }).steps, { startAt: 'end' });
  on([policy, trials], update);
  shell(container, 'Each commit runs the suite and is compared case by case with main. ★ marks critical cases, ✓ pass, ✗ fail, ~ flaky (passed some trials). Which gate lets the refund bug in commit c2 through?', [policy, trials], player.element, SIM_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountAbViz(container) {
  loading(container);
  const { llm } = await setup();
  const users = select('Users per day (both arms)', [['100', '100'], ['150', '150'], ['400', '400']], { value: '150' });
  const stopping = select('When to decide', [['fixed', 'At the planned end (day 14)'], ['peek', 'Check every day, stop at the first p < 0.05']], { value: 'fixed' });
  const arms = select('Arms', [['v2-v3', 'A = v2, B = v3'], ['v3-v3', 'A = v3, B = v3 (an A/A test)']], { value: 'v2-v3' });
  const player = createPlayer({ title: 'Prompt A versus prompt B on simulated users', render: renderAb, codeLines: AB_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => {
    const [a, b] = arms.input.value.split('-');
    player.setTrace(traceAb({ llm, a, b, usersPerDay: Number(users.input.value), stopping: stopping.input.value }).steps, { startAt: 'end' });
  };
  on([users, stopping, arms], update);
  shell(container, 'Users are split by a hash of their ID; each conversation is resolved or not. Watch the difference and its 95% interval settle as users arrive.', [users, stopping, arms], player.element, 'Simulated users. Resolution chances are illustrative: 90% when the scripted run passes its checks, 30% when it fails, mixed by the traffic share of each request type.');
  update();
  return { destroy: player.destroy };
}

export async function mountTracingViz(container) {
  loading(container);
  const { llm } = await setup();
  const preset = select('Request', Object.entries(TRACE_PRESETS).map(([k, p]) => [k, p.label]), { value: 'normal' });
  const player = createPlayer({ title: 'One request as a trace of spans', render: renderTrace, codeLines: TRACING_CODE, label: 'simulated', legend: ['selected', 'irrelevant'] });
  const update = () => player.setTrace(traceTracing({ llm, preset: preset.input.value }).steps, { startAt: 'end' });
  on([preset], update);
  shell(container, 'Every step of the request becomes a span with a start, an end, attributes and a status. Bars show when each span ran inside the whole request.', [preset], player.element, `${SIM_NOTE} Times come from the Mock LLM\u2019s latency model and illustrative tool times.`);
  update();
  return { destroy: player.destroy };
}

export async function mountLangfuseViz(container) {
  loading(container);
  const { llm } = await setup();
  const prop = select('User and session IDs', [['yes', 'On every observation'], ['no', 'On the root only']], { value: 'yes', hint: 'Langfuse filters work on observations; set trace attributes on every span.' });
  const promote = select('Prompt labels', [['none', 'v3 has "production"'], ['promote', 'Promote v4 to production'], ['rollback', 'Roll back production to v2']], { value: 'none' });
  const player = createPlayer({ title: 'A trace, its scores, a session and prompt labels, Langfuse-style', render: renderLangfuse, codeLines: LANGFUSE_CODE, label: 'simulated', legend: ['selected', 'irrelevant'] });
  const update = () => player.setTrace(traceLangfuse({ llm, propagate: prop.input.value === 'yes', promote: promote.input.value }).steps, { startAt: 'end' });
  on([prop, promote], update);
  shell(container, 'How Langfuse organizes the same request: typed observations in a trace, scores on the trace, traces grouped into a session, and prompt versions served by label.', [prop, promote], player.element, 'An offline model of Langfuse\u2019s concepts (checked against its docs on 2026-12-21), not Langfuse itself. Costs use the illustrative prices.');
  update();
  return { destroy: player.destroy };
}

export async function mountOtelViz(container) {
  loading(container);
  const { llm } = await setup();
  const preset = select('Request', Object.entries(TRACE_PRESETS).filter(([k]) => k !== 'slowest').map(([k, p]) => [k, p.label]), { value: 'help' });
  const content = select('Capture message content', [['no', 'No (the default)'], ['yes', 'Yes (opt in)']], { value: 'no' });
  const careless = select('Exporter', [['good', 'Following the conventions'], ['careless', 'A careless hand-written export']], { value: 'good' });
  const player = createPlayer({ title: 'Export the trace as OTLP with the GenAI conventions', render: renderOtel, codeLines: OTEL_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  const update = () => player.setTrace(traceOtel({ llm, preset: preset.input.value, captureContent: content.input.value === 'yes', careless: careless.input.value === 'careless' }).steps, { startAt: 'end' });
  on([preset, content, careless], update);
  shell(container, 'Each span becomes an OTLP span: hex IDs, an integer kind, nanosecond times and gen_ai.* attributes. A checker flags anything that breaks the rules.', [preset, content, careless], player.element, 'Conventions: OpenTelemetry GenAI semantic conventions v0.1.0 (status: Development) and opentelemetry-proto 1.12.0, read on 2026-12-21. "acme.mock" is not a registered provider name.');
  update();
  return { destroy: player.destroy };
}

export async function mountLatencyViz(container) {
  loading(container);
  const { llm } = await setup();
  const v = versionSelect('v3', ['v1', 'v3']);
  const method = select('Percentile method', [['nearest-rank', 'Nearest rank'], ['linear', 'Linear interpolation']], { value: 'nearest-rank' });
  const player = createPlayer({ title: 'A day of 2,000 requests: mean, p50, p95, p99', render: renderLatency, codeLines: LATENCY_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceLatency({ llm, version: v.input.value, method: method.input.value }).steps, { startAt: 'end' });
  on([v, method], update);
  shell(container, 'Sort the day\u2019s request times and read off the percentiles. v1 has an agent that sometimes loops; compare its tail with v3\u2019s.', [v, method], player.element, 'Simulated traffic: the scripted runs with illustrative random variation (call times, 2% provider retries with a 2 s back-off, a slow carrier API 6% of the time, busier evenings).');
  update();
  return { destroy: player.destroy };
}

export async function mountCostViz(container) {
  loading(container);
  const { llm } = await setup();
  const t = select('Request', TASKS.map((x) => [x.id, `${x.id}: ${x.message.slice(0, 60)}`]), { value: 't14' });
  const v = versionSelect('v3', ['v1', 'v3']);
  const inP = number('Input price ($ per million tokens)', ILLUSTRATIVE_PRICES.inputPricePerMillion, { hint: 'Illustrative default: enter your provider\u2019s real price.' });
  const outP = number('Output price ($ per million tokens)', ILLUSTRATIVE_PRICES.outputPricePerMillion);
  const trackP = number('Carrier API ($ per tracking call)', ILLUSTRATIVE_TOOL_PRICES.track_shipment, { step: '0.0001' });
  const update = () => {
    const prices = { inputPricePerMillion: Math.max(0, Number(inP.input.value) || 0), outputPricePerMillion: Math.max(0, Number(outP.input.value) || 0) };
    const toolPrices = { ...ILLUSTRATIVE_TOOL_PRICES, track_shipment: Math.max(0, Number(trackP.input.value) || 0) };
    player.setTrace(traceCost({ llm, taskId: t.input.value, version: v.input.value, prices, toolPrices }).steps, { startAt: 'end' });
  };
  const player = createPlayer({ title: 'Add up one request, then a day of traffic', render: renderCost, codeLines: COST_CODE, label: 'illustrative', legend: ['selected'] });
  on([t, v, inP, outP, trackP], update);
  shell(container, 'Every model call pays for its input and output tokens; some tools cost money too. Then multiply by a day of simulated traffic.', [t, v, inP, outP, trackP], player.element, 'Prices are illustrative until you enter real ones. Token counts are real (o200k tokenizer); traffic is simulated.');
  update();
  return { destroy: player.destroy };
}

export async function mountFeedbackViz(container) {
  loading(container);
  const { llm } = await setup();
  const per = select('Conversations per day', [['300', '300'], ['500', '500'], ['1000', '1,000']], { value: '500' });
  const player = createPlayer({ title: 'A week of feedback, from thumbs down to a regression test', render: renderFeedback, codeLines: FEEDBACK_CODE, label: 'simulated', legend: ['selected', 'irrelevant'] });
  const update = () => player.setTrace(traceFeedback({ llm, perDay: Number(per.input.value) }).steps, { startAt: 'end' });
  on([per], update);
  shell(container, 'Collect explicit and implicit feedback, review the thumbs-down conversations, turn real agent errors into test cases, fix the prompt and rerun the suite.', [per], player.element, 'Simulated users with illustrative feedback rates: unhappy customers rate more often, and a correct "no" still earns thumbs down.');
  update();
  return { destroy: player.destroy };
}
