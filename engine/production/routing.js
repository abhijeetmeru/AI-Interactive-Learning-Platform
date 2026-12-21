// Model routing (Module 19): send each request to the small or the large
// model. Four strategies on the same simulated traffic: always one model, a
// keyword rule, a learned router (logistic regression on features of the
// request, trained for real on labelled examples), and a cascade (try the
// small model, check the answer, escalate). Quality is simulated (see
// models.js); the router never sees the hidden difficulty, only the text.

import { makeStep } from '../trace.js';
import { productionTraffic } from '../../data/production/workload.js';
import { answer, isCorrect, pct, avg, sum, round, uniform } from './models.js';

const COMPLEX_WORDS = /\b(compare|which|why|what could|wrong|explain|options|safe|steps|check first|cuts out|error|e\d{4})\b/i;
const POLICY_WORDS = /\b(warranty|covered|refund|return|serviced|damage|damaged)\b/i;

/** Features a router can see before calling a model (names, values). */
export function routerFeatures(req) {
  const words = req.text.split(/\s+/).filter(Boolean).length;
  const sentences = (req.text.match(/[.?!](\s|$)/g) ?? []).length;
  return {
    words: words / 10,
    sentences,
    complexWords: (req.text.match(new RegExp(COMPLEX_WORDS.source, 'gi')) ?? []).length,
    policyWords: POLICY_WORDS.test(req.text) ? 1 : 0,
    orderNumber: /AC-\d+/.test(req.text) ? 1 : 0,
    promptK: req.inputTokens / 1000,
  };
}
export const FEATURE_NAMES = Object.freeze(Object.keys(routerFeatures({ text: 'x', inputTokens: 0 })));

/** The keyword rule: anything that looks like troubleshooting or a comparison goes to the large model. */
export const ruleRoute = (req) => (COMPLEX_WORDS.test(req.text) || req.text.length > 140 ? 'large' : 'small');

/** Label for training: 1 when the small model gets it wrong (the request "needs" the large model). */
export const needsLarge = (req) => (isCorrect(req, 'small') ? 0 : 1);

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/**
 * Train a logistic-regression router: P(small model is wrong | features).
 * Full-batch gradient descent on standardized features, fixed steps, so the
 * result is the same every run.
 */
export function trainRouter(train, { steps = 2000, lr = 0.5, l2 = 0.001 } = {}) {
  const X = train.map((r) => FEATURE_NAMES.map((f) => routerFeatures(r)[f]));
  const y = train.map(needsLarge);
  const mu = FEATURE_NAMES.map((_, j) => avg(X.map((x) => x[j])));
  const sd = FEATURE_NAMES.map((_, j) => Math.sqrt(avg(X.map((x) => (x[j] - mu[j]) ** 2))) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mu[j]) / sd[j]));
  let w = FEATURE_NAMES.map(() => 0);
  let b = 0;
  const n = Z.length;
  for (let s = 0; s < steps; s++) {
    const gw = w.map(() => 0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const p = sigmoid(b + Z[i].reduce((a, v, j) => a + v * w[j], 0));
      const e = p - y[i];
      gb += e;
      for (let j = 0; j < w.length; j++) gw[j] += e * Z[i][j];
    }
    w = w.map((wj, j) => wj - lr * (gw[j] / n + l2 * wj));
    b -= lr * (gb / n);
  }
  const score = (req) => {
    const f = routerFeatures(req);
    return sigmoid(b + FEATURE_NAMES.reduce((a, name, j) => a + ((f[name] - mu[j]) / sd[j]) * w[j], 0));
  };
  return { weights: Object.fromEntries(FEATURE_NAMES.map((f, j) => [f, w[j]])), bias: b, score, positiveRate: avg(y) };
}

/**
 * The cascade's answer check (simulated): it flags a wrong small-model answer
 * with probability `recall`, and a right one with probability `falseAlarm`.
 * Seeded by the request id, so it is the same every run.
 */
export function checkFlags(req, { recall = 0.8, falseAlarm = 0.1 } = {}) {
  const v = uniform('check', req.id);
  return isCorrect(req, 'small') ? v < falseAlarm : v < recall;
}

/** Run one strategy on a list of requests. */
export function runStrategy(requests, strategy, { router, threshold = 0.5, check, prices } = {}) {
  const rows = requests.map((req) => {
    if (strategy === 'cascade') {
      const first = answer(req, 'small', prices);
      if (!checkFlags(req, check)) return { id: req.id, route: 'small', ...first, calls: 1 };
      const second = answer(req, 'large', prices);
      return { id: req.id, route: 'small → large', model: 'large', cost: first.cost + second.cost, latencyMs: first.latencyMs + second.latencyMs, correct: second.correct, calls: 2 };
    }
    let model;
    if (strategy === 'small' || strategy === 'large') model = strategy;
    else if (strategy === 'oracle') model = isCorrect(req, 'small') || !isCorrect(req, 'large') ? 'small' : 'large';
    else if (strategy === 'rule') model = ruleRoute(req);
    else if (strategy === 'learned') model = router.score(req) > threshold ? 'large' : 'small';
    else throw new RangeError(`unknown strategy ${strategy}`);
    return { id: req.id, route: model, ...answer(req, model, prices), calls: 1 };
  });
  return summarizeRun(rows);
}

export function summarizeRun(rows) {
  const n = rows.length;
  return {
    rows,
    n,
    accuracy: rows.filter((r) => r.correct).length / n,
    cost: sum(rows.map((r) => r.cost)),
    costPer1k: (sum(rows.map((r) => r.cost)) / n) * 1000,
    largeShare: rows.filter((r) => r.model === 'large').length / n,
    escalated: rows.filter((r) => r.calls === 2).length,
    p50Ms: pct(rows.map((r) => r.latencyMs), 50),
    p95Ms: pct(rows.map((r) => r.latencyMs), 95),
  };
}

let memo = null;
/** The standard experiment: 1,500 requests, the first 1,000 to train the router, the last 500 to test. */
export function routingExperiment() {
  if (memo) return memo;
  const all = productionTraffic({ n: 1500, seed: 'routing' });
  const train = all.slice(0, 1000);
  const test = all.slice(1000);
  const router = trainRouter(train);
  const res = {
    train,
    test,
    router,
    small: runStrategy(test, 'small'),
    large: runStrategy(test, 'large'),
    rule: runStrategy(test, 'rule'),
    learned: runStrategy(test, 'learned', { router, threshold: 0.5 }),
    cascade: runStrategy(test, 'cascade'),
    oracle: runStrategy(test, 'oracle'),
  };
  memo = res;
  return res;
}

/** Accuracy and cost of the learned router at each threshold. */
export function thresholdSweep(thresholds = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.01]) {
  const { test, router } = routingExperiment();
  return thresholds.map((t) => {
    const r = runStrategy(test, 'learned', { router, threshold: t });
    return { threshold: t, accuracy: r.accuracy, costPer1k: r.costPer1k, largeShare: r.largeShare };
  });
}

/** The threshold that sends about `share` of the given requests to the large model (calibration, as RouteLLM does). */
export function calibrateThreshold(requests, router, share) {
  const scores = requests.map((r) => router.score(r)).sort((a, b) => b - a);
  const k = Math.round(share * scores.length);
  if (k <= 0) return 1.01;
  if (k >= scores.length) return 0;
  return (scores[k - 1] + scores[k]) / 2;
}

/** Summary rows of every strategy. */
export function strategyTable() {
  const e = routingExperiment();
  return ['small', 'large', 'rule', 'learned', 'cascade', 'oracle'].map((k) => ({ strategy: k, accuracy: e[k].accuracy, costPer1k: e[k].costPer1k, largeShare: e[k].largeShare, p50Ms: e[k].p50Ms, p95Ms: e[k].p95Ms, escalated: e[k].escalated }));
}

export const ROUTING_CODE = ['features = what the router can see (text, prompt size)', 'score = router(features)   // P(small model is wrong)', 'model = score > threshold ? large : small', 'cascade: answer with small; if the check flags it, ask large', 'measure accuracy, cost and latency on held-out requests'];

const LABELS = { small: 'Always small', large: 'Always large', rule: 'Keyword rule', learned: 'Learned router', cascade: 'Cascade (small, check, large)', oracle: 'Perfect router (knows the answers)' };
export const STRATEGY_LABELS = LABELS;

/** Trace: the first few test requests one by one, then the totals. */
export function traceRouting({ strategy = 'learned', threshold = 0.5, show = 8 } = {}) {
  const e = routingExperiment();
  const run = runStrategy(e.test, strategy, { router: e.router, threshold });
  const steps = [];
  const seen = [];
  for (let i = 0; i < show; i++) {
    const req = e.test[i];
    const row = run.rows[i];
    const score = e.router.score(req);
    seen.push({ id: req.id, text: req.text, kind: req.kind, score: round(score, 2), route: row.route, correct: row.correct, cost: row.cost });
    steps.push(
      makeStep({
        state: { strategy, threshold, rows: [...seen], summary: null },
        operation: `${req.id}: ${row.route}`,
        codeLine: strategy === 'cascade' ? 4 : strategy === 'learned' ? 3 : 1,
        highlights: [req.id],
        metrics: { 'router score': score.toFixed(2), model: row.route, correct: row.correct ? 'yes' : 'no', cost: `$${row.cost.toFixed(5)}` },
        explanation:
          strategy === 'cascade'
            ? `"${req.text}" goes to the small model first. ${row.calls === 2 ? 'The check flags its answer, so the large model answers too (both calls are paid).' : 'The check accepts it.'} ${row.correct ? 'The final answer is right.' : 'The final answer is wrong.'}`
            : strategy === 'learned'
              ? `"${req.text}" scores ${score.toFixed(2)} (estimated chance the small model gets it wrong). ${score > threshold ? `Above the threshold ${threshold}: large model.` : `At or below ${threshold}: small model.`} ${row.correct ? 'Right answer.' : 'Wrong answer.'}`
              : `"${req.text}" goes to the ${row.route} model (${LABELS[strategy]}). ${row.correct ? 'Right answer.' : 'Wrong answer.'}`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { strategy, threshold, rows: seen, summary: { accuracy: run.accuracy, costPer1k: run.costPer1k, largeShare: run.largeShare, p95Ms: run.p95Ms, large: e.large.accuracy, largeCost: e.large.costPer1k } },
      operation: `all ${run.n} test requests`,
      codeLine: 5,
      highlights: [],
      metrics: { accuracy: `${round(run.accuracy * 100, 1)}%`, 'cost per 1,000': `$${run.costPer1k.toFixed(3)}`, 'to large': `${round(run.largeShare * 100, 1)}%`, 'p95 latency': `${Math.round(run.p95Ms)} ms` },
      explanation: `${LABELS[strategy]} on ${run.n} held-out requests: ${round(run.accuracy * 100, 1)}% right at $${run.costPer1k.toFixed(3)} per 1,000 requests, against ${round(e.large.accuracy * 100, 1)}% at $${e.large.costPer1k.toFixed(3)} for always using the large model.`,
    }),
  );
  return { steps, result: run };
}
