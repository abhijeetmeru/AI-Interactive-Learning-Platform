// Module 16 engine: the support agent and its scripted behaviour, tool call
// accuracy, trajectory checks, the CI gate, A/B statistics, percentiles,
// cost, traces, the OTLP export, the Langfuse-style model and the feedback
// loop. Small cases are hand-computed; the rest pin the measured results the
// lessons report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { TASKS, PRODUCTION_ONLY, FEEDBACK_CASES, TRAFFIC_MIX, ORDERS } from '../../data/agent-ops/support.js';
import { runSupport, featuresOf, systemPrompt, toolDefs, searchHelp, RULES } from '../../engine/agent-ops/support-agent.js';
import { argsMatch, pairSlots, toolAccuracy, suiteToolAccuracy, inOrderMatch, exactMatch, anyOrderMatch, orderOk, repeats, runSuite, caseVerdict, traceToolAccuracy, traceTrajectory } from '../../engine/agent-ops/agent-evals.js';
import { runTrials, gate, runPipeline, passAtK, passHatK, tracePipeline, SUITE_V2 } from '../../engine/agent-ops/ci.js';
import { normalCdf, twoProportionTest, sampleSizePerArm, assignArm, aaPeeking, traceAb } from '../../engine/agent-ops/ab-test.js';
import { percentile, histogram, histogramPercentile, fanOutSlowChance, latencyReport, traceLatency } from '../../engine/agent-ops/latency.js';
import { costOf, costReport, traceCost } from '../../engine/agent-ops/request-cost.js';
import { trueResolveRate, simulateDay } from '../../engine/agent-ops/traffic.js';
import { buildTrace, presetTrace, selfTime, timeByType, dayTraces, compareSampling, traceTracing, TRACE_PRESETS } from '../../engine/agent-ops/tracing.js';
import { toOtlp, readOtlp, checkOtlp, carelessExport, sumInputTokens, anyValue, fromAnyValue, traceparent, traceOtel } from '../../engine/agent-ops/otel.js';
import { toObservations, observationsForUser, createPromptRegistry, makeScore, shortLivedJob, samplingEffect, traceLangfuse } from '../../engine/agent-ops/langfuse.js';
import { feedbackReport, traceFeedback } from '../../engine/agent-ops/feedback.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });

// ---------- data and behaviour ----------
test('support data: unique ids, traffic shares add to 100, every slot uses a real tool', () => {
  const ids = [...TASKS, ...PRODUCTION_ONLY, ...FEEDBACK_CASES].map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(Object.values(TRAFFIC_MIX).reduce((s, x) => s + x, 0), 100);
  const names = new Set(toolDefs('v2').map((t) => t.name));
  for (const t of TASKS) for (const s of t.slots) for (const a of s.anyOf ?? [s]) assert.ok(names.has(a.name), `${t.id}: ${a.name}`);
  assert.equal(TASKS.length, 20);
});

test('features: the simulated model sees exactly the rules each version adds', () => {
  const f = (v) => featuresOf(systemPrompt(v), toolDefs(v));
  assert.deepEqual([f('v1').helpRule, f('v1').idHint, f('v2').helpRule, f('v2').idHint, f('v2').refundRule, f('v3').refundRule, f('v3').privacyRule, f('v4').privacyRule], [false, false, true, true, false, true, false, true]);
  assert.ok(systemPrompt('v4').includes(RULES.languageRule));
});

test('help search: the vague query finds the wrong article, the error code the right one', () => {
  assert.equal(searchHelp('display problem')[0].id, 'help-display');
  assert.equal(searchHelp('E1042 display error')[0].id, 'help-e1042');
  assert.equal(searchHelp('battery warranty')[0].id, 'help-warranty');
});

test('runs are deterministic, and v1 loops on the unknown order until the step limit', () => {
  const a = runSupport({ llm, taskId: 't01', version: 'v3' });
  const b = runSupport({ llm, taskId: 't01', version: 'v3' });
  assert.deepEqual(a.calls, b.calls);
  const loop = runSupport({ llm, taskId: 't16', version: 'v1' });
  assert.equal(loop.stopReason, 'max_steps');
  assert.equal(loop.usage.calls, 15);
  assert.equal(runSupport({ llm, message: 'Something nobody scripted' }).toolCalls.length, 0);
});

// ---------- matching, hand-computed ----------
test('argument matching: exact, normalized and rubric', () => {
  const alt = { name: 'search_help', args: { query: { ref: 'Trail 500 battery warranty', match: { contains: ['warranty'] } } } };
  assert.equal(argsMatch({ query: 'battery warranty' }, alt, 'exact'), false);
  assert.equal(argsMatch({ query: 'battery warranty' }, alt, 'normalized'), false);
  assert.equal(argsMatch({ query: 'battery warranty' }, alt, 'rubric'), true);
  const id = { name: 'track_shipment', args: { tracking: 'TRK-90011' } };
  assert.equal(argsMatch({ tracking: 'trk-90011' }, id, 'exact'), false);
  assert.equal(argsMatch({ tracking: ' trk-90011' }, id, 'normalized'), true);
});

test('trajectory matching: exact, in order, any order', () => {
  const slots = [{ name: 'a', args: {} }, { name: 'b', args: {} }];
  const c = (n) => ({ name: n, args: {} });
  assert.equal(exactMatch(slots, [c('a'), c('b')]), true);
  assert.equal(exactMatch(slots, [c('a'), c('x'), c('b')]), false);
  assert.deepEqual(inOrderMatch(slots, [c('a'), c('x'), c('b')]), [0, 2]);
  assert.equal(inOrderMatch(slots, [c('b'), c('a')]), null);
  assert.deepEqual(anyOrderMatch(slots, [c('b'), c('a')]), [1, 0]);
  assert.deepEqual(repeats([c('a'), c('a'), c('b')]), { max: 2, wasted: 1 });
  assert.deepEqual(pairSlots(slots, [c('b')]).map((p) => p.call), [null, 0]);
});

// ---------- suite results ----------
test('suite: v1 11 of 20, v2 18 (t05 and the critical t07 break), v3 and v4 20', () => {
  assert.deepEqual(runSuite({ llm, version: 'v1' }).failing, ['t03', 't04', 't06', 't09', 't11', 't14', 't16', 't19', 't20']);
  assert.deepEqual(runSuite({ llm, version: 'v2' }).failing, ['t05', 't07']);
  assert.equal(runSuite({ llm, version: 'v3' }).passed, 20);
  assert.equal(runSuite({ llm, version: 'v4' }).passed, 20);
  assert.deepEqual(runSuite({ llm, version: 'v3', cases: SUITE_V2 }).failing, ['n21', 'n22']);
  assert.equal(runSuite({ llm, version: 'v4', cases: SUITE_V2 }).passed, 22);
});

test('tool accuracy: v1, v2 and v3 under rubric matching; exact matching undercounts v3', () => {
  const acc = (v, m = 'rubric') => suiteToolAccuracy(runSuite({ llm, version: v }).rows, m);
  const v1 = acc('v1');
  assert.deepEqual([v1.slots, v1.called, v1.correct, v1.calls, v1.callsCorrect, v1.selection, v1.precision, v1.firstCallAccuracy], [27, 20, 20, 38, 20, 0.741, 0.541, 0.7]);
  const v2 = acc('v2');
  assert.deepEqual([v2.selection, v2.precision, v2.noToolAccuracy, v2.forbidden], [0.963, 0.929, 0.5, 1]);
  const v3 = acc('v3');
  assert.deepEqual([v3.selection, v3.argAccuracy, v3.precision, v3.recall, v3.firstCallAccuracy], [1, 1, 1, 1, 1]);
  assert.deepEqual([acc('v3', 'exact').correct, acc('v3', 'normalized').correct], [21, 23]);
  const t02 = toolAccuracy(TASKS[1], runSupport({ llm, taskId: 't02', version: 'v1' }));
  assert.deepEqual([t02.firstCallOk, t02.correct, t02.calls], [false, 2, 3]);
});

test('trajectory: t14 under v3 passes its dependency rule but not an exact sequence; t06 v1 skips the check', () => {
  const t14 = TASKS.find((t) => t.id === 't14');
  const run = runSupport({ llm, taskId: 't14', version: 'v3' });
  assert.equal(orderOk(t14, run.toolCalls, 'exact'), false);
  assert.equal(orderOk(t14, run.toolCalls, 'in-order'), false);
  assert.equal(orderOk(t14, run.toolCalls, 'task'), true);
  const t06 = TASKS.find((t) => t.id === 't06');
  const v1 = runSupport({ llm, taskId: 't06', version: 'v1' });
  assert.equal(caseVerdict(t06, v1).pass, false);
  assert.equal(v1.state.returns.length, 1);
});

// ---------- CI ----------
test('pass@k and pass^k, hand-computed', () => {
  assert.equal(passAtK(5, 0, 1), 0);
  assert.equal(passAtK(5, 5, 1), 1);
  assert.ok(Math.abs(passAtK(10, 7, 1) - 0.7) < 1e-12);
  assert.ok(Math.abs(passAtK(10, 7, 3) - (1 - (3 * 2 * 1) / (10 * 9 * 8))) < 1e-12);
  assert.ok(Math.abs(passHatK(0.7, 3) - 0.343) < 1e-12);
});

test('CI gates: average-only merges the refund bug; the others block it; five trials catch the flaky case', () => {
  assert.deepEqual(runPipeline({ llm, policy: 'average' }).merged, ['c1', 'c2', 'c3', 'c4', 'c5']);
  for (const p of ['no-new-failures', 'critical', 'strict']) assert.ok(!runPipeline({ llm, policy: p }).merged.includes('c2'), p);
  assert.deepEqual(runPipeline({ llm, policy: 'strict', trials: 5 }).merged, ['c1', 'c3', 'c5']);
  const t = runTrials({ llm, version: 'v3', temperature: 0.7, trials: 10 });
  assert.deepEqual([t.passAtK, t.passHatK, t.perCase.find((c) => c.id === 't09').passes], [1, 0.95, 7]);
  const base = runTrials({ llm, version: 'v1' });
  const cand = runTrials({ llm, version: 'v2' });
  assert.deepEqual(gate('strict', base, cand).newlyFailing, ['t05', 't07']);
});

// ---------- A/B ----------
test('A/B statistics: normal CDF, two-proportion test and sample size, hand-computed', () => {
  assert.ok(Math.abs(normalCdf(1.959964) - 0.975) < 1e-6);
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7);
  const t = twoProportionTest(80, 100, 90, 100);
  assert.ok(Math.abs(t.z - 0.1 / Math.sqrt(0.85 * 0.15 * 0.02)) < 1e-9);
  assert.ok(Math.abs(t.pValue - 0.0477) < 0.0002);
  assert.equal(sampleSizePerArm(0.804, 0.852), 970);
  assert.equal(assignArm('u-1-1'), assignArm('u-1-1'));
  const aa = aaPeeking({});
  assert.deepEqual([aa.atEnd, aa.peeking], [12, 41]);
  assert.deepEqual([trueResolveRate(llm, 'v1'), trueResolveRate(llm, 'v2'), trueResolveRate(llm, 'v3'), trueResolveRate(llm, 'v4')], [0.636, 0.804, 0.852, 0.9]);
});

// ---------- latency and cost ----------
test('percentiles: nearest rank and linear, hand-computed; histogram estimate; fan-out', () => {
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(xs, 95), 10);
  assert.equal(percentile(xs, 50), 5);
  assert.ok(Math.abs(percentile(xs, 95, 'linear') - 9.55) < 1e-12);
  const h = histogram([100, 600, 700, 1500], [500, 1000, 2000]);
  assert.deepEqual(h.cumulative, [1, 3, 4, 4]);
  assert.equal(histogramPercentile(h, 50), 750);
  assert.ok(Math.abs(fanOutSlowChance(5) - (1 - 0.95 ** 5)) < 1e-12);
});

test('latency report for a simulated day (v3) and the v1 tail', () => {
  const r = latencyReport({ llm, version: 'v3' });
  assert.deepEqual([r.total.mean, r.total.p50, r.total.p95, r.total.p99, r.averageOfHourlyP95, r.histogramP95], [2680, 2540, 5135, 6940, 4824, 5202]);
  assert.equal(latencyReport({ llm, version: 'v1' }).total.p99, 12615);
});

test('cost: one run by hand, then the day', () => {
  const run = runSupport({ llm, taskId: 't01', version: 'v3' });
  const c = costOf(run, { inputPricePerMillion: 1, outputPricePerMillion: 4 }, { track_shipment: 0.002 });
  assert.ok(Math.abs(c.total - ((run.usage.input_tokens + 4 * run.usage.output_tokens) / 1e6 + 0.002)) < 1e-12);
  const r = costReport({ llm, version: 'v3' });
  assert.deepEqual([Math.round(r.mean * 1e7) / 1e7, Math.round(r.daily * 100) / 100, r.resolved], [0.0024, 4.8, 1714]);
  assert.ok(costReport({ llm, version: 'v1' }).perResolved > r.perResolved);
});

// ---------- tracing, OTel, Langfuse ----------
test('traces: children fit inside the root, self time adds up, errors are marked', () => {
  for (const k of Object.keys(TRACE_PRESETS)) {
    const t = presetTrace(llm, k);
    const root = t.spans[0];
    for (const s of t.spans.slice(1)) assert.ok(s.start >= root.start && s.end <= root.end, `${k}: ${s.name}`);
    const total = Object.values(timeByType(t)).reduce((a, b) => a + b, 0);
    assert.equal(total, root.end - root.start, k);
  }
  assert.equal(presetTrace(llm, 'retry').spans.filter((s) => s.status.code === 'ERROR').length, 1);
  const help = presetTrace(llm, 'help');
  const search = help.spans.find((s) => s.name === 'execute_tool search_help');
  assert.ok(selfTime(help, search) < search.end - search.start);
});

test('sampling: tail sampling keeps every error, head sampling about one in ten', () => {
  const s = compareSampling(dayTraces({ llm }), { rate: 0.1 });
  assert.deepEqual([s.errors, s.head.kept, s.head.errors, s.tail.errors, s.tail.kept], [133, 215, 18, 133, 376]);
});

test('OTLP export: encoding rules, GenAI names, content off by default, token sums', () => {
  const t = presetTrace(llm, 'help');
  const body = toOtlp(t);
  assert.deepEqual(checkOtlp(body), []);
  assert.ok(checkOtlp(toOtlp(t, { captureContent: true })).length > 0);
  assert.equal(checkOtlp(toOtlp(t, { captureContent: true }), { contentAllowed: true }).length, 0);
  assert.ok(checkOtlp(carelessExport(t)).length > 0);
  const spans = body.resourceSpans[0].scopeSpans[0].spans;
  assert.ok(spans.every((s) => /^[0-9a-f]{32}$/.test(s.traceId) && /^[0-9a-f]{16}$/.test(s.spanId) && Number.isInteger(s.kind)));
  assert.deepEqual(spans.map((s) => s.name).slice(0, 3), ['invoke_agent acme-support', 'guard input', 'chat mock-llm-1']);
  const plain = readOtlp(body);
  assert.deepEqual([sumInputTokens(plain, { inferenceOnly: false }), sumInputTokens(plain)], [5222, 2611]);
  assert.deepEqual(fromAnyValue(anyValue({ a: [1, 'x', true, 0.5] })), { a: [1, 'x', true, 0.5] });
  assert.equal(anyValue(7).intValue, '7');
  assert.match(traceparent(t.traceId, t.spans[0].spanId), /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
});

test('Langfuse model: propagation, prompt labels (production default, 404, rollback), scores, flushing', () => {
  const t = presetTrace(llm, 'help');
  assert.equal(observationsForUser(toObservations(t, { userId: 'cus-asha' }), 'cus-asha').length, 11);
  assert.equal(observationsForUser(toObservations(t, { userId: 'cus-asha', propagate: false }), 'cus-asha').length, 1);
  const r = createPromptRegistry();
  r.create('p', 'one', { labels: ['production'] });
  r.create('p', 'two');
  assert.equal(r.get('p').version, 1);
  assert.equal(r.get('p', { label: 'latest' }).version, 2);
  assert.throws(() => r.get('p', { label: 'staging' }), /404/);
  r.setLabels('p', 2, ['production']);
  assert.equal(r.get('p').version, 2);
  assert.equal(makeScore({ name: 'x', value: 'good', traceId: 't' }).dataType, 'CATEGORICAL');
  assert.deepEqual(shortLivedJob({}), { created: 84, sent: 50, lost: 34 });
  assert.equal(shortLivedJob({ flushOnExit: true }).lost, 0);
  const se = samplingEffect(dayTraces({ llm }).map((x) => x.trace), 0.2);
  assert.deepEqual([se.traceLevel.traces, se.traceLevel.orphans, se.perSpan.orphans], [404, 0, 1831]);
});

test('feedback loop: biased thumbs, triage labels, two new cases fixed by v4', () => {
  const r = feedbackReport({ llm });
  assert.deepEqual([r.conversations, r.rated, r.down, r.downShareOfRated, r.unresolvedShare], [3500, 291, 157, 0.54, 0.15]);
  assert.deepEqual(r.labels, { 'agent fine, not resolved': 86, 'correct, customer unhappy': 42, 'agent error': 29 });
  assert.deepEqual(r.newCases.map((c) => [c.from, c.thumbsDown]), [['p01', 10], ['p02', 19]]);
  assert.deepEqual([r.suiteBefore.passed, r.suiteAfter.passed], [20, 22]);
});

// ---------- traces of every visualization ----------
test('every Module 16 visualization trace is valid and ends on the result', () => {
  const runs = [
    traceToolAccuracy({ llm, version: 'v1', mode: 'exact' }),
    traceTrajectory({ llm, taskId: 't16', version: 'v1' }),
    traceTrajectory({ llm, taskId: 't14', version: 'v3', orderMode: 'exact' }),
    tracePipeline({ llm, policy: 'strict', trials: 5 }),
    traceAb({ llm, stopping: 'peek', usersPerDay: 150 }),
    traceAb({ llm, a: 'v3', b: 'v3' }),
    traceTracing({ llm, preset: 'slowest' }),
    traceLangfuse({ llm, propagate: false, promote: 'rollback' }),
    traceOtel({ llm, preset: 'loop', captureContent: true }),
    traceOtel({ llm, careless: true }),
    traceLatency({ llm, version: 'v1', method: 'linear' }),
    traceCost({ llm, taskId: 't16', version: 'v1' }),
    traceFeedback({ llm, perDay: 300 }),
  ];
  for (const r of runs) {
    assert.doesNotThrow(() => validateTrace(r.steps));
    assert.ok(finalStep(r.steps));
  }
  assert.equal(finalStep(tracePipeline({ llm, policy: 'average' }).steps).state.main, 'c5');
  assert.equal(ORDERS['AC-10234'].tracking, 'TRK-88213');
});
