// Cost optimization (Module 19): combine the module's techniques on one
// simulated day of Acme traffic and measure what each one saves, alone and
// together, and what it does to accuracy. Prices are the illustrative
// large/small prices; the cached-input price, the cache hit rules and the
// effect of trimming on accuracy are stated assumptions, labelled in the
// lesson. Everything is seeded.

import { makeStep } from '../trace.js';
import { productionTraffic, SYSTEM_TOKENS } from '../../data/production/workload.js';
import { MODELS, isCorrect, quality, sum, round, uniform } from './models.js';
import { routingExperiment } from './routing.js';

/** Assumptions, each replaceable. */
export const ASSUMPTIONS = Object.freeze({
  cachedInputShare: 0.1, // cached prefix billed at 10% of the input price (illustrative)
  cacheTtlSeconds: 300, // provider prompt cache lifetime (5 minutes, refreshed on each hit)
  trimmedSystemTokens: 300, // the system prompt rewritten shorter
  trimmedPageShare: 0.65, // two retrieved pages instead of three: 65% of the page tokens
  trimDifficulty: 0.03, // the shorter context makes policy and complex questions slightly harder
  semanticHitRate: 0.8, // FAQ questions served from the semantic cache (lesson: 81.2% at threshold 0.95)
  semanticWrongShare: 0.012, // share of cache hits that are wrong (lesson: 19 of 1,624 hits)
  conciseOutputShare: 0.75, // "answer in at most 3 sentences": 75% of the output tokens for FAQ and order answers
  batchDiscount: 0.5, // documented by both batch APIs on 2026-12-21
});

/** The routing threshold used here: a cautious one (the routing lesson's 0.5 lost too much accuracy). */
export const ROUTER_THRESHOLD = 0.15;

const TECHNIQUES = Object.freeze({
  trim: 'Shorter prompt (system prompt and pages)',
  concise: 'Shorter answers (FAQ and orders)',
  promptCache: 'Provider prompt caching of the shared prefix',
  semantic: 'Semantic cache for FAQ questions',
  routing: 'Route easy requests to the small model',
  batch: 'Batch API for the nightly ticket summaries',
});
export { TECHNIQUES };

let dayMemo = null;
/** 10,000 chat requests over a day plus 1,500 nightly ticket summaries (offline work). */
export function optimizationDay() {
  if (dayMemo) return dayMemo;
  const chat = productionTraffic({ n: 10000, seed: 'opt-day', day: true });
  const offline = Array.from({ length: 1500 }, (_, i) => ({ id: `sum${i + 1}`, kind: 'summary', offline: true, arrival: 3600 + i * 2, inputTokens: SYSTEM_TOKENS + 2000 + Math.floor(uniform('sum', i) * 1500), outputTokens: 150, difficulty: 0.2, u: uniform('sum-u', i), text: 'Summarize this ticket thread.' }));
  dayMemo = [...chat, ...offline];
  return dayMemo;
}

/**
 * Cost and accuracy of the day with a set of techniques switched on.
 * @param {string[]} on technique keys
 */
export function costDay(on = [], { prices = MODELS, assumptions = ASSUMPTIONS, routerThreshold = ROUTER_THRESHOLD, requests } = {}) {
  const A = assumptions;
  const reqs = requests ?? optimizationDay();
  const set = new Set(on);
  const router = set.has('routing') ? routingExperiment().router : null;
  const lastPrefix = { at: -Infinity };
  let cost = 0;
  let correct = 0;
  let semanticHits = 0;
  let small = 0;
  const parts = { input: 0, cachedInput: 0, output: 0 };
  for (const r of reqs) {
    // 1. semantic cache: an FAQ answered from the cache costs (almost) nothing
    if (set.has('semantic') && r.kind === 'faq' && uniform('sem-hit', r.id) < A.semanticHitRate) {
      semanticHits += 1;
      // the cached answer is a copy of an earlier large-model answer, and sometimes the answer to a different question
      if (r.u < quality('large', r.difficulty) && uniform('sem-wrong', r.id) >= A.semanticWrongShare) correct += 1;
      continue;
    }
    // 2. prompt size
    let systemTokens = SYSTEM_TOKENS;
    let extra = r.inputTokens - SYSTEM_TOKENS;
    let difficulty = r.difficulty;
    if (set.has('trim')) {
      systemTokens = A.trimmedSystemTokens;
      if (r.kind === 'policy' || r.kind === 'complex') {
        extra = Math.round(extra * A.trimmedPageShare);
        difficulty = Math.min(1, difficulty + A.trimDifficulty);
      }
    }
    let output = r.outputTokens;
    if (set.has('concise') && (r.kind === 'faq' || r.kind === 'order')) output = Math.round(output * A.conciseOutputShare);
    // 3. which model
    const model = router && !r.offline && router.score(r) <= routerThreshold ? 'small' : 'large';
    if (model === 'small') small += 1;
    const p = prices[model];
    // 4. provider prompt cache: the shared system prompt is cached if the same prefix was sent within the TTL
    let cachedTokens = 0;
    if (set.has('promptCache') && !r.offline) {
      if (r.arrival - lastPrefix.at <= A.cacheTtlSeconds) cachedTokens = systemTokens;
      lastPrefix.at = r.arrival;
    }
    let c = ((systemTokens + extra - cachedTokens) * p.inputPrice + cachedTokens * p.inputPrice * A.cachedInputShare + output * p.outputPrice) / 1e6;
    if (set.has('batch') && r.offline) c *= 1 - A.batchDiscount;
    cost += c;
    parts.input += systemTokens + extra - cachedTokens;
    parts.cachedInput += cachedTokens;
    parts.output += output;
    if (r.u < quality(model, difficulty)) correct += 1;
  }
  return { on: [...set], cost, accuracy: correct / reqs.length, correct, costPerCorrect: cost / correct, semanticHits, smallShare: small / reqs.length, parts };
}

/** Each technique alone, against the baseline. */
export function standalone() {
  const base = costDay([]);
  return Object.keys(TECHNIQUES).map((k) => {
    const r = costDay([k]);
    return { technique: k, cost: r.cost, saving: 1 - r.cost / base.cost, accuracy: r.accuracy };
  });
}

/** Add techniques one at a time in `order`; each step's saving is measured on what is left. */
export function waterfall(order = ['batch', 'trim', 'concise', 'promptCache', 'semantic', 'routing']) {
  const base = costDay([]);
  const steps = [{ technique: 'baseline', cost: base.cost, stepSaving: 0, accuracy: base.accuracy }];
  const on = [];
  let prev = base.cost;
  for (const k of order) {
    on.push(k);
    const r = costDay(on);
    steps.push({ technique: k, cost: r.cost, stepSaving: prev - r.cost, stepShare: (prev - r.cost) / base.cost, accuracy: r.accuracy, costPerCorrect: r.costPerCorrect });
    prev = r.cost;
  }
  return { base, steps, final: costDay(order), total: 1 - prev / base.cost };
}

export const OPT_CODE = ['measure the baseline: cost and accuracy on real traffic', 'add one technique; measure cost AND accuracy again', 'keep it only if cost per correct answer improves', 'savings overlap: measure the combination, never add percentages', 'watch for drift: re-measure every week'];

/** Trace: the waterfall step by step. */
export function traceOptimization(order) {
  const w = waterfall(order);
  const steps = [];
  const rows = [];
  for (const s of w.steps) {
    rows.push({ technique: s.technique, label: s.technique === 'baseline' ? 'Baseline: large model, full prompts, no caching' : TECHNIQUES[s.technique], cost: s.cost, stepSaving: s.stepSaving, accuracy: s.accuracy });
    steps.push(
      makeStep({
        state: { rows: [...rows], base: w.base.cost },
        operation: s.technique === 'baseline' ? 'baseline' : `+ ${TECHNIQUES[s.technique]}`,
        codeLine: s.technique === 'baseline' ? 1 : 2,
        highlights: [s.technique],
        metrics: { 'cost per day': `$${s.cost.toFixed(2)}`, saved: `${round((1 - s.cost / w.base.cost) * 100, 1)}%`, accuracy: `${round(s.accuracy * 100, 2)}%` },
        explanation: s.technique === 'baseline' ? `The day costs $${s.cost.toFixed(2)} with every request on the large model, full prompts and no caching; ${round(s.accuracy * 100, 2)}% of answers are right.` : `${TECHNIQUES[s.technique]} saves another $${s.stepSaving.toFixed(2)} (${round(s.stepShare * 100, 1)}% of the original bill). Accuracy is now ${round(s.accuracy * 100, 2)}%.`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { rows, base: w.base.cost, final: true },
      operation: 'all together',
      codeLine: 4,
      metrics: { 'cost per day': `$${w.final.cost.toFixed(2)}`, saved: `${round(w.total * 100, 1)}%`, 'cost per correct answer': `$${w.final.costPerCorrect.toFixed(5)}` },
      explanation: `Together the techniques cut the day from $${w.base.cost.toFixed(2)} to $${w.final.cost.toFixed(2)} (${round(w.total * 100, 1)}%), with accuracy ${round(w.final.accuracy * 100, 2)}% instead of ${round(w.base.accuracy * 100, 2)}%.`,
    }),
  );
  return { steps, result: w };
}
