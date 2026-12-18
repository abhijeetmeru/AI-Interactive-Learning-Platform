// Token pricing and prompt caching arithmetic, with traces for the cost
// visualization. All prices are supplied by the caller (the learner); the
// app never states real provider prices.

import { makeStep } from './trace.js';
import { requestCost, formatCost } from './cost.js';

/** Default demo stream: questions arrive at these times (seconds), each sending the same long prefix. */
export const DEFAULT_ARRIVALS = Object.freeze([0, 40, 95, 180, 230, 600, 640, 660]);

/**
 * Trace of one request's cost, scaled up to a month.
 * @param {{ inputTokens: number, outputTokens: number, inputPricePerMillion: number, outputPricePerMillion: number, requestsPerDay: number, days?: number }} p
 */
export function traceRequestCost({ inputTokens, outputTokens, inputPricePerMillion, outputPricePerMillion, requestsPerDay, days = 30 }) {
  const c = requestCost({ inputTokens, outputTokens, inputPricePerMillion, outputPricePerMillion });
  if (!(requestsPerDay >= 0)) throw new RangeError('requestsPerDay must be ≥ 0');
  const perDay = c.total * requestsPerDay;
  const perMonth = perDay * days;
  const base = { inputTokens, outputTokens, inputPricePerMillion, outputPricePerMillion, requestsPerDay, days, inputCost: null, outputCost: null, perRequest: null, perDay: null, perMonth: null };
  const steps = [
    makeStep({
      state: base,
      operation: 'count the tokens',
      codeLine: 1,
      metrics: { 'input tokens': inputTokens, 'output tokens': outputTokens },
      explanation: `One request sends ${inputTokens.toLocaleString('en-US')} input tokens (prompt, history, documents) and gets ${outputTokens.toLocaleString('en-US')} output tokens back.`,
    }),
    makeStep({
      state: { ...base, inputCost: c.inputCost },
      operation: 'input cost',
      codeLine: 2,
      highlights: ['input'],
      metrics: { 'input cost': formatCost(c.inputCost) },
      explanation: `Input: ${inputTokens.toLocaleString('en-US')} × $${inputPricePerMillion} per million = ${formatCost(c.inputCost)}.`,
    }),
    makeStep({
      state: { ...base, inputCost: c.inputCost, outputCost: c.outputCost },
      operation: 'output cost',
      codeLine: 3,
      highlights: ['output'],
      metrics: { 'output cost': formatCost(c.outputCost) },
      explanation: `Output: ${outputTokens.toLocaleString('en-US')} × $${outputPricePerMillion} per million = ${formatCost(c.outputCost)}.${outputPricePerMillion > inputPricePerMillion ? ' Output tokens cost more per token, because each one needs a separate generation step.' : ''}`,
    }),
    makeStep({
      state: { ...base, inputCost: c.inputCost, outputCost: c.outputCost, perRequest: c.total },
      operation: 'cost per request',
      codeLine: 4,
      highlights: ['request'],
      metrics: { 'per request': formatCost(c.total), 'output share': c.total ? `${Math.round((c.outputCost / c.total) * 100)}%` : '–' },
      explanation: `One request costs ${formatCost(c.total)}${c.total ? `; ${Math.round((c.outputCost / c.total) * 100)}% of it is output` : ''}.`,
    }),
    makeStep({
      state: { ...base, inputCost: c.inputCost, outputCost: c.outputCost, perRequest: c.total, perDay, perMonth },
      operation: 'scale to traffic',
      codeLine: 5,
      highlights: ['month'],
      metrics: { 'per day': formatCost(perDay), [`per ${days} days`]: formatCost(perMonth) },
      explanation: `At ${requestsPerDay.toLocaleString('en-US')} requests a day that is ${formatCost(perDay)} per day and ${formatCost(perMonth)} over ${days} days. Tiny per-request costs add up.`,
    }),
  ];
  return { steps, result: { ...c, perDay, perMonth } };
}

/**
 * Simulate a stream of requests that share a cacheable prefix (e.g. a long
 * system prompt or manual). A request is a cache HIT if the same prefix was
 * processed within `ttlSeconds` before it; hits refresh the timer.
 * @param {{ requests: { at: number, prefixId: string, prefixTokens: number, otherTokens: number, outputTokens: number }[],
 *           ttlSeconds: number, prices: { input: number, cachedInput: number, cacheWrite?: number, output: number },
 *           prefillMsPerToken?: number }} o
 *   prices are per million tokens. cacheWrite defaults to the normal input price.
 */
export function simulatePromptCache({ requests, ttlSeconds, prices, prefillMsPerToken = 0.05 }) {
  const lastSeen = new Map();
  const rows = [];
  for (const r of requests) {
    const seen = lastSeen.get(r.prefixId);
    const hit = seen !== undefined && r.at - seen <= ttlSeconds;
    lastSeen.set(r.prefixId, r.at);
    const writePrice = prices.cacheWrite ?? prices.input;
    const prefixCost = (r.prefixTokens * (hit ? prices.cachedInput : writePrice)) / 1e6;
    const otherCost = (r.otherTokens * prices.input) / 1e6;
    const outputCost = (r.outputTokens * prices.output) / 1e6;
    const uncachedCost = ((r.prefixTokens + r.otherTokens) * prices.input + r.outputTokens * prices.output) / 1e6;
    const prefillMs = Math.round((hit ? r.otherTokens : r.prefixTokens + r.otherTokens) * prefillMsPerToken);
    rows.push({ ...r, hit, cost: prefixCost + otherCost + outputCost, uncachedCost, prefillMs, prefillMsUncached: Math.round((r.prefixTokens + r.otherTokens) * prefillMsPerToken) });
  }
  const total = rows.reduce((s, r) => s + r.cost, 0);
  const totalUncached = rows.reduce((s, r) => s + r.uncachedCost, 0);
  return { rows, total, totalUncached, saving: totalUncached - total, hits: rows.filter((r) => r.hit).length };
}

/** Trace of the cache simulation, one step per request. */
export function tracePromptCache(opts) {
  const sim = simulatePromptCache(opts);
  const steps = [];
  let running = 0;
  let runningUncached = 0;
  sim.rows.forEach((r, i) => {
    running += r.cost;
    runningUncached += r.uncachedCost;
    const gap = i === 0 ? null : r.at - sim.rows.slice(0, i).filter((x) => x.prefixId === r.prefixId).at(-1)?.at;
    steps.push(
      makeStep({
        state: { rows: sim.rows.slice(0, i + 1), current: i, ttlSeconds: opts.ttlSeconds },
        operation: `request ${i + 1} at ${r.at}s: ${r.hit ? 'cache hit' : 'cache miss'}`,
        codeLine: r.hit ? 2 : 3,
        highlights: [i],
        metrics: { 'cost so far': formatCost(running), 'without caching': formatCost(runningUncached), 'cache hits': `${sim.rows.slice(0, i + 1).filter((x) => x.hit).length} of ${i + 1}` },
        explanation: r.hit
          ? `Same ${r.prefixTokens.toLocaleString('en-US')}-token prefix seen ${gap}s ago (within the ${opts.ttlSeconds}s lifetime): it is read from the cache at the discounted price, and the server skips reprocessing it, so the first token comes sooner (${r.prefillMs} ms of prefill instead of ${r.prefillMsUncached} ms, simulated).`
          : gap !== null && gap !== undefined && !Number.isNaN(gap)
            ? `The prefix was last seen ${gap}s ago — longer than the ${opts.ttlSeconds}s lifetime, so the cache expired. Full price, and the prefix is cached again.`
            : `First time this prefix is seen: it is processed at full price${opts.prices.cacheWrite && opts.prices.cacheWrite > opts.prices.input ? ' (plus the cache-write surcharge)' : ''} and stored in the cache.`,
      }),
    );
  });
  steps.push(
    makeStep({
      state: { rows: sim.rows, current: null, ttlSeconds: opts.ttlSeconds },
      operation: 'total',
      codeLine: 4,
      highlights: sim.rows.map((r, i) => (r.hit ? i : null)).filter((x) => x !== null),
      metrics: { 'with caching': formatCost(sim.total), 'without caching': formatCost(sim.totalUncached), saving: sim.totalUncached ? `${Math.round((sim.saving / sim.totalUncached) * 100)}%` : '–' },
      explanation: `${sim.hits} of ${sim.rows.length} requests hit the cache. Total ${formatCost(sim.total)} instead of ${formatCost(sim.totalUncached)}.`,
    }),
  );
  return { steps, result: sim };
}
