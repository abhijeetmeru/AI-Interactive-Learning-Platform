// Module 19 engine: models and costs, routing (a logistic regression trained
// for real), fallbacks, the semantic cache, token budgets, GPU vs API cost,
// batch jobs, the job queue, token-bucket rate limits, tenancy, context
// packing and the cost waterfall. Small cases are hand-computed; the rest pin
// the measured results the lessons report, and every trace is checked for
// shape and for a final step that matches the result.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { MODELS, quality, callCost, callLatency, pct, uniform } from '../../engine/production/models.js';
import { productionTraffic, HOURLY_SHAPE } from '../../data/production/workload.js';
import { routerFeatures, ruleRoute, trainRouter, runStrategy, routingExperiment, calibrateThreshold, traceRouting } from '../../engine/production/routing.js';
import { attempt, runFallbacks, fallbackComparison, traceFallbacks } from '../../engine/production/fallbacks.js';
import { questionVector, exactKey, isPersonal, simulateCache, traceSemanticCache, contentWords } from '../../engine/production/semantic-cache.js';
import { perRequestCaps, userBudgets, concurrentSpend, agentLoop, traceBudgets } from '../../engine/production/budgets.js';
import { monthlyCost, breakEven, traceGpuCost } from '../../engine/production/gpu-cost.js';
import { splitBatches, checkCustomIds, runBatch, reviewJob, matchResults, batchExperiment, traceBatch } from '../../engine/production/batch.js';
import { jobStream, runSync, runQueue, workersNeeded, traceJobs } from '../../engine/production/jobs.js';
import { createBucket, runRateLimits, traceRateLimits } from '../../engine/production/rate-limits.js';
import { tenancyComparison, retrievalLeaks, cacheLeaks, tenantBill, traceTenancy } from '../../engine/production/tenancy.js';
import { buildChat, packContext, simulateChat, edgeOrder, traceContext, WINDOW, RESERVE_OUTPUT } from '../../engine/production/context-window.js';
import { costDay, waterfall, standalone, traceOptimization } from '../../engine/production/optimization.js';
import { productionSetup } from '../../engine/production/setup.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const traceOk = (t) => assert.deepEqual(validateTrace(t.steps), []);

test('models: hand-computed cost, latency and quality; seeded traffic', () => {
  close(callCost('large', 1000, 100), (1000 * 1 + 100 * 4) / 1e6);
  close(callCost('small', 1000, 100), (1000 * 0.1 + 100 * 0.4) / 1e6);
  assert.equal(callLatency('large', 100), MODELS.large.ttftMs + 100 * MODELS.large.msPerOutputToken);
  close(quality('small', 0.5), 0.535);
  close(quality('large', 0.5), 0.885);
  assert.equal(pct([5, 1, 4, 2, 3], 50), 3);
  assert.equal(uniform('a', 1), uniform('a', 1));
  assert.notEqual(uniform('a', 1), uniform('a', 2));
  const a = productionTraffic({ n: 50, seed: 'x' });
  assert.deepEqual(a, productionTraffic({ n: 50, seed: 'x' }));
  close(HOURLY_SHAPE.reduce((s, x) => s + x, 0), 1);
});

test('routing: the router is trained for real and beats chance; measured strategies', () => {
  const tiny = [
    { id: 'a', text: 'What are your store hours?', inputTokens: 600 },
    { id: 'b', text: 'Compare the City 300 and the Trail 500 and explain which battery I need.', inputTokens: 3000 },
  ];
  assert.equal(ruleRoute(tiny[0]), 'small');
  assert.equal(ruleRoute(tiny[1]), 'large');
  assert.equal(routerFeatures(tiny[1]).complexWords, 3);
  const e = routingExperiment();
  assert.ok(e.router.score(tiny[1]) > e.router.score(tiny[0]));
  assert.equal(e.small.accuracy, 0.724);
  assert.equal(e.large.accuracy, 0.92);
  assert.equal(e.learned.accuracy, 0.804);
  assert.equal(e.cascade.accuracy, 0.884);
  assert.equal(e.oracle.accuracy, e.large.accuracy, 'a perfect router matches the large model');
  assert.ok(e.oracle.costPer1k < e.large.costPer1k / 2);
  const t = calibrateThreshold(e.train, e.router, 0.3);
  assert.equal(Math.round(runStrategy(e.train, 'learned', { router: e.router, threshold: t }).largeShare * 100), 30);
  const tr = traceRouting();
  traceOk(tr);
  assert.equal(finalStep(tr.steps).state.summary.accuracy, tr.result.accuracy);
});

test('fallbacks: incidents are deterministic; strategies measured', () => {
  const req = { id: 'q1', outputTokens: 100 };
  assert.deepEqual(attempt('primary', req, 0, 700), attempt('primary', req, 0, 700));
  assert.equal(attempt('primary', req, 0, 1400).ttftMs >= 25000, true, 'slowdown hangs before the first token');
  const [none, retry, fallback, timeout, breaker] = fallbackComparison();
  assert.equal(none.failed, 538);
  assert.equal(retry.failed, 273);
  assert.equal(fallback.success, 1);
  assert.ok(timeout.ttftP95Ms < 3600 && fallback.ttftP95Ms > 30000);
  assert.ok(breaker.primaryAttempts < timeout.primaryAttempts);
  assert.deepEqual(runFallbacks({ strategy: 'none' }).failed, 538);
  const tr = traceFallbacks();
  traceOk(tr);
  assert.equal(finalStep(tr.steps).state.summary.success, tr.result.success);
});

test('semantic cache: exact keys, personal questions, thresholds', async () => {
  const { store } = await productionSetup();
  assert.equal(exactKey('Hi,  Do you SHIP to Pune?'), 'hi do you ship to pune');
  assert.ok(isPersonal('Where is my order AC-20417?'));
  assert.deepEqual(contentWords(store, 'Can I send my bike back?').used, ['bike', 'back']);
  assert.deepEqual(questionVector(store, 'Where is my order AC-1?'), questionVector(store, 'Where is my order AC-2?'), 'order numbers carry no meaning for the vector');
  assert.equal(simulateCache(store, { mode: 'exact' }).wrong, 0);
  const t90 = simulateCache(store, { threshold: 0.9, skipPersonal: true });
  const t99 = simulateCache(store, { threshold: 0.99, skipPersonal: true });
  assert.equal(t90.wrong, 112);
  assert.equal(t99.wrong, 0);
  assert.ok(t90.hitRate > t99.hitRate);
  assert.equal(simulateCache(store, { threshold: 0.9 }).leaks, 210);
  const tr = traceSemanticCache(store);
  traceOk(tr);
  assert.equal(finalStep(tr.steps).state.summary.wrong, tr.result.wrong);
});

test('budgets: caps, reservations and loop budgets', () => {
  assert.deepEqual(concurrentSpend({}), { admitted: 8, spent: 9600, overspend: 4600, remainingAfter: -4600 });
  assert.deepEqual(concurrentSpend({ mode: 'reserve' }), { admitted: 2, spent: 2400, overspend: 0, remainingAfter: 2600 });
  const loop = agentLoop({ taskBudget: 30000 });
  assert.equal(loop.steps, 8);
  // step k sends 1400 + k × 570 input and 120 output tokens
  assert.equal(loop.tokens, Array.from({ length: 8 }, (_, k) => 1400 + k * 570 + 120).reduce((a, b) => a + b, 0));
  assert.equal(perRequestCaps({ maxTokens: 800 }).truncated, 88);
  assert.equal(perRequestCaps({ maxTokens: 512 }).truncatedGood, 967);
  const b = userBudgets({ policy: 'hard', dailyTokens: 150000 });
  assert.equal(b.realUsersBlocked, 0);
  assert.equal(b.botServed, 214);
  const tr = traceBudgets();
  traceOk(tr);
  close(finalStep(tr.steps).state.hours.reduce((s, h) => s + h.cost, 0), tr.result.cost, 1e-9);
});

test('GPU vs API: hand-computed month and break-even', () => {
  const mix = { inputTokens: 1000, outputTokens: 100 };
  const c = monthlyCost({ requestsPerDay: 100000, mix, gpuHourly: 2, opsMonthly: 0, minGpus: 1, apiInput: 1, apiOutput: 4, capacity: 45 });
  close(c.api, ((1000 + 400) / 1e6) * 100000 * 30);
  assert.equal(c.gpus, 1);
  close(c.gpu, 2 * 720);
  assert.equal(breakEven(), 854127);
  const before = monthlyCost({ requestsPerDay: breakEven() - 1 });
  const at = monthlyCost({ requestsPerDay: breakEven() });
  assert.ok(before.api <= before.gpu && at.api > at.gpu);
  const tr = traceGpuCost();
  traceOk(tr);
  assert.equal(finalStep(tr.steps).state.breakEven, tr.result.breakEven);
});

test('batch: limits, ids, order and retries', () => {
  assert.deepEqual(splitBatches(['a', 'b', 'c', 'd', 'e'], { maxRequests: 2, maxBytes: 1e9 }).map((b) => b.length), [2, 2, 1]);
  assert.deepEqual(splitBatches(['aaaa', 'bbbb', 'cc'], { maxRequests: 10, maxBytes: 10 }).map((b) => b.length), [2, 1], 'bytes count the newline');
  assert.deepEqual(checkCustomIds(['ok-1', 'bad id', 'ok-1']), { invalid: ['bad id'], duplicates: ['ok-1'], ok: false });
  const small = reviewJob({ n: 200 });
  const r = runBatch(small);
  close(r.cost, r.fullPriceCost / 2);
  assert.equal(matchResults(small, r.results, 'custom_id'), 0);
  const e = batchExperiment();
  assert.deepEqual(e.first.counts, { succeeded: 9980, 'errored-invalid': 7, 'errored-server': 13, expired: 0 });
  assert.ok(e.wrongByPosition > 8000, 'matching by position mislabels most reviews');
  const tr = traceBatch();
  traceOk(tr);
});

test('jobs: synchronous timeouts fail, the queue completes; Little\u2019s law', () => {
  const jobs = jobStream();
  assert.equal(jobs.length, 400);
  const w = workersNeeded(jobs);
  close(w.busy, w.rate * w.meanWork);
  const s = runSync(jobs);
  assert.equal(s.failedForUser, 325);
  const q = runQueue(jobs);
  assert.equal(q.completed, 399);
  assert.equal(q.deadLettered, 1);
  assert.equal(q.duplicates, 0);
  assert.equal(runQueue(jobs, { idempotency: false }).duplicates, 4);
  const tr = traceJobs();
  traceOk(tr);
  assert.equal(finalStep(tr.steps).state.completed, tr.result.completed);
});

test('rate limits: a token bucket by hand; clients measured', () => {
  const b = createBucket(10, 2, 0);
  assert.equal(b.take(0, 1), false);
  assert.equal(b.waitFor(0, 3), 1.5);
  assert.equal(b.take(1.5, 3), true);
  assert.equal(b.level(100), 10, 'never above capacity');
  const none = runRateLimits({ client: 'none' });
  const limiter = runRateLimits({ client: 'limiter' });
  const immediate = runRateLimits({ client: 'immediate' });
  assert.equal(none.failed, 362);
  assert.equal(limiter.failed, 0);
  assert.ok(immediate.rejected429 > 10 * none.rejected429 / 2);
  const tr = traceRateLimits();
  traceOk(tr);
});

test('tenancy: noisy neighbour and isolation', () => {
  const [fifo, quota, fair] = tenancyComparison();
  assert.ok(fifo.chat.acme.p95 > 100 && fair.chat.acme.p95 < 2);
  assert.equal(quota.importDoneAt, null);
  assert.ok(fair.importDoneAt > fifo.importDoneAt);
  assert.equal(retrievalLeaks({ filter: true }).leaks, 0);
  assert.equal(retrievalLeaks({ filter: false }).leaks, 202);
  assert.equal(cacheLeaks({ tenantInKey: true }).leaks, 0);
  const bill = tenantBill();
  close(Object.values(bill.bill).reduce((s, x) => s + x.share, 0), 1);
  const tr = traceTenancy();
  traceOk(tr);
});

test('context window: packing never overflows; trimming from the front loses the system prompt', async () => {
  const { count } = await productionSetup();
  const chat = buildChat(count);
  const p = packContext(chat, 30, { strategy: 'budgeted', count });
  assert.ok(p.fits && p.hasSystem && p.tokens <= WINDOW - RESERVE_OUTPUT);
  assert.equal(simulateChat(chat, { strategy: 'everything' }).firstOverflow, 23);
  assert.equal(simulateChat(chat, { strategy: 'trim-front' }).missingSystem, 8);
  assert.equal(simulateChat(chat, { strategy: 'budgeted', count }).factsKept, 1);
  assert.deepEqual(edgeOrder([1, 2, 3, 4, 5]), [1, 3, 5, 4, 2]);
  const tr = traceContext(chat, { count });
  traceOk(tr);
  assert.equal(finalStep(tr.steps).state.summary.overflows, tr.result.overflows);
});

test('cost optimization: savings overlap and depend on order', () => {
  const base = costDay([]);
  const w = waterfall();
  close(w.steps.reduce((s, x) => s + x.stepSaving, 0), base.cost - w.final.cost, 1e-9);
  const sumAlone = standalone().reduce((s, x) => s + x.saving, 0);
  assert.ok(sumAlone > w.total, 'standalone savings add up to more than the combination');
  const tr = traceOptimization();
  traceOk(tr);
  close(finalStep(tr.steps).state.rows.at(-1).cost, w.final.cost);
});
