// Batch inference (Module 19): send many independent requests as one batch
// job, get the results later at a lower price. The batch service here is a
// simulation shaped like the documented Message Batches and OpenAI Batch
// APIs (custom_id per request, results in any order, four result types,
// a 24-hour window, a 50% price as both providers documented on 2026-12-21).
// The reviews, timings and error rates are invented and seeded.

import { makeStep } from '../trace.js';
import { callCost, sum, round, uniform } from './models.js';

/** Documented facts used by the simulation (read 2026-12-21; see the lesson's checked list). */
export const BATCH_LIMITS = Object.freeze({
  anthropic: Object.freeze({ maxRequests: 100000, maxBytes: 256 * 1024 * 1024, windowHours: 24, discount: 0.5 }),
  openai: Object.freeze({ maxRequests: 50000, maxBytes: 200 * 1024 * 1024, windowHours: 24, discount: 0.5 }),
});

export const CUSTOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;

const INSTRUCTION = 'Classify this Acme Cycles product review. Reply with JSON: {"sentiment":"positive|neutral|negative","topic":"delivery|quality|price|service|other"}.';
const OPENERS = ['Great bike,', 'Arrived late and', 'Decent value but', 'Terrible support:', 'Love the battery,', 'The brakes squeal and', 'Fast delivery,', 'Paint was scratched,'];
const MIDDLES = ['the assembly took an hour', 'the charger stopped working after a week', 'customer service answered within a day', 'the price was lower than in the store', 'the saddle is uncomfortable on long rides', 'the app keeps losing the connection'];

/** 10,000 invented reviews (id, text, about how many tokens). */
export function reviewJob({ n = 10000, seed = 'reviews' } = {}) {
  return Array.from({ length: n }, (_, i) => {
    const a = OPENERS[Math.floor(uniform(seed, 'a', i) * OPENERS.length)];
    const b = MIDDLES[Math.floor(uniform(seed, 'b', i) * MIDDLES.length)];
    const extra = Math.floor(uniform(seed, 'len', i) * 160);
    return { id: `review-${String(i + 1).padStart(5, '0')}`, text: `${a} ${b}.`, inputTokens: 60 + 40 + extra, outputTokens: 18 };
  });
}

/** One JSONL line for a review, in the Message Batches shape (custom_id + params). */
export function batchLine(review, { model = 'small-model', maxTokens = 50 } = {}) {
  return JSON.stringify({ custom_id: review.id, params: { model, max_tokens: maxTokens, system: INSTRUCTION, messages: [{ role: 'user', content: review.text }] } });
}

/** Split lines into batches that respect both limits (requests and bytes). */
export function splitBatches(lines, { maxRequests, maxBytes }) {
  const batches = [];
  let cur = [];
  let bytes = 0;
  const enc = new TextEncoder();
  for (const line of lines) {
    const b = enc.encode(line).length + 1;
    if (cur.length && (cur.length >= maxRequests || bytes + b > maxBytes)) {
      batches.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(line);
    bytes += b;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

/** Problems with custom_ids: invalid format or duplicates. */
export function checkCustomIds(ids) {
  const seen = new Set();
  const invalid = [];
  const duplicates = [];
  for (const id of ids) {
    if (!CUSTOM_ID.test(id)) invalid.push(id);
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
  }
  return { invalid, duplicates, ok: invalid.length === 0 && duplicates.length === 0 };
}

/** Simulated rates: a request fails validation (not billed, must be fixed) or hits a server error (not billed, can be retried). */
export const ERROR_RATES = Object.freeze({ invalid: 0.001, server: 0.002 });

/**
 * Run a batch through the simulated service. Each request finishes at a time
 * drawn so that most finish within the hour and a few take several hours;
 * results come back in finishing order, not input order.
 * @returns {{ results: {custom_id, type, finishedAtMin, label?}[], endedAtMin, counts, cost, fullPriceCost }}
 */
export function runBatch(reviews, { attempt = 0, discount = 0.5, slowShare = 0.02, windowHours = 24, model = 'large' } = {}) {
  const results = reviews.map((r) => {
    const u = uniform('batch-time', r.id, attempt);
    const slow = uniform('batch-slow', r.id, attempt) < slowShare;
    const finishedAtMin = slow ? 60 + u * 360 : 5 + 50 * u ** 1.5;
    const e = uniform('batch-err', r.id, attempt);
    const tooLong = r.text.length > 2000; // validation would reject it
    let type = 'succeeded';
    if (tooLong || e < ERROR_RATES.invalid) type = 'errored-invalid';
    else if (e < ERROR_RATES.invalid + ERROR_RATES.server) type = 'errored-server';
    if (finishedAtMin > windowHours * 60) type = 'expired';
    return { custom_id: r.id, type, finishedAtMin, label: type === 'succeeded' ? labelFor(r) : null, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
  });
  results.sort((a, b) => a.finishedAtMin - b.finishedAtMin);
  const ok = results.filter((r) => r.type === 'succeeded');
  const fullPriceCost = sum(ok.map((r) => callCost(model, r.inputTokens, r.outputTokens)));
  const counts = { succeeded: ok.length, 'errored-invalid': results.filter((r) => r.type === 'errored-invalid').length, 'errored-server': results.filter((r) => r.type === 'errored-server').length, expired: results.filter((r) => r.type === 'expired').length };
  return { results, endedAtMin: Math.max(...results.map((r) => r.finishedAtMin)), counts, cost: fullPriceCost * (1 - discount), fullPriceCost };
}

/** The label a review "should" get (the simulated model's answer). */
export function labelFor(review) {
  const t = review.text.toLowerCase();
  const sentiment = /terrible|late|scratched|squeal|stopped|losing|uncomfortable/.test(t) ? 'negative' : /great|love|fast|lower|answered within/.test(t) ? 'positive' : 'neutral';
  const topic = /deliver|arrived/.test(t) ? 'delivery' : /support|service/.test(t) ? 'service' : /price|value/.test(t) ? 'price' : /brake|charger|battery|paint|saddle|app/.test(t) ? 'quality' : 'other';
  return { sentiment, topic };
}

/**
 * Send the same reviews through the real-time API instead: full price, limited by
 * requests per minute; every request is answered within seconds of being sent.
 */
export function syncRun(reviews, { rpm = 1000, model = 'large' } = {}) {
  const cost = sum(reviews.map((r) => callCost(model, r.inputTokens, r.outputTokens)));
  return { minutes: reviews.length / rpm, cost };
}

/** Match results to reviews: by custom_id (right) or by position (the bug). Returns how many labels land on the wrong review. */
export function matchResults(reviews, results, by = 'custom_id') {
  const byId = new Map(reviews.map((r) => [r.id, r]));
  let wrong = 0;
  results.forEach((res, i) => {
    if (res.type !== 'succeeded') return;
    const review = by === 'custom_id' ? byId.get(res.custom_id) : reviews[i];
    const truth = labelFor(review);
    if (truth.sentiment !== res.label.sentiment || truth.topic !== res.label.topic) wrong += 1;
  });
  return wrong;
}

let memo = null;
/** The standard job: 10,000 reviews, one batch, then a second batch for the retryable failures. */
export function batchExperiment() {
  if (memo) return memo;
  const reviews = reviewJob();
  const first = runBatch(reviews);
  const retryIds = new Set(first.results.filter((r) => r.type === 'errored-server' || r.type === 'expired').map((r) => r.custom_id));
  const second = runBatch(reviews.filter((r) => retryIds.has(r.id)), { attempt: 1 });
  const lines = reviews.map((r) => batchLine(r));
  const bytes = sum(lines.map((l) => new TextEncoder().encode(l).length + 1));
  const finishedWithinHour = first.results.filter((r) => r.finishedAtMin <= 60).length / first.results.length;
  memo = { reviews, first, second, retried: retryIds.size, sync: syncRun(reviews), bytes, finishedWithinHour, wrongByPosition: matchResults(reviews, first.results, 'position'), wrongById: matchResults(reviews, first.results, 'custom_id') };
  return memo;
}

export const BATCH_CODE = ['build one line per request with a unique custom_id', 'split into batches under the request and size limits', 'create the batch; poll until processing has ended', 'stream results; match each by custom_id (any order)', 'retry server errors and expired requests; fix invalid ones'];

/** Trace: the first batch hour by hour, then the retry. */
export function traceBatch() {
  const e = batchExperiment();
  const steps = [];
  const marks = [10, 20, 30, 45, 60, 120, 240, Math.ceil(e.first.endedAtMin)];
  for (const m of marks) {
    const done = e.first.results.filter((r) => r.finishedAtMin <= m);
    steps.push(
      makeStep({
        state: { minute: m, total: e.reviews.length, done: done.length, counts: { succeeded: done.filter((r) => r.type === 'succeeded').length, errored: done.filter((r) => r.type.startsWith('errored')).length }, recent: done.slice(-4).map((r) => ({ custom_id: r.custom_id, type: r.type, label: r.label })), phase: 'first' },
        operation: `minute ${m}`,
        codeLine: m === marks.at(-1) ? 4 : 3,
        highlights: [m],
        metrics: { finished: `${done.length.toLocaleString('en-US')} of ${e.reviews.length.toLocaleString('en-US')}`, status: m >= e.first.endedAtMin ? 'ended' : 'in_progress' },
        explanation: m >= e.first.endedAtMin ? `All requests have finished after ${Math.round(e.first.endedAtMin)} minutes: the batch has ended and the results can be downloaded. The last few came out in a different order from the input, so they are matched by custom_id.` : `After ${m} minutes ${done.length.toLocaleString('en-US')} requests have finished. The batch is still in progress, and results are only available once it ends.`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { minute: Math.round(e.first.endedAtMin), total: e.reviews.length, done: e.reviews.length, counts: e.first.counts, recent: [], phase: 'retry', retried: e.retried, second: e.second.counts },
      operation: 'retry and totals',
      codeLine: 5,
      metrics: { succeeded: e.first.counts.succeeded + e.second.counts.succeeded, 'to fix': e.first.counts['errored-invalid'] + e.second.counts['errored-invalid'], cost: `$${(e.first.cost + e.second.cost).toFixed(2)}`, 'real-time API': `$${e.sync.cost.toFixed(2)}` },
      explanation: `${e.first.counts['errored-server']} server errors and ${e.first.counts.expired} expired requests go into a second batch; ${e.first.counts['errored-invalid']} invalid requests need fixing first. The job costs $${(e.first.cost + e.second.cost).toFixed(2)}, half of the $${e.sync.cost.toFixed(2)} the real-time API would charge (illustrative large-model prices).`,
    }),
  );
  return { steps, result: e };
}

export { round };
