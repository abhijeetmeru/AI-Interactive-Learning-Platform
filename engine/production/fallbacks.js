// Model fallbacks (Module 19): what the app does when its provider fails.
// Thirty simulated minutes of traffic against a primary provider that has an
// outage (most calls fail fast with an "overloaded" error), a slowdown (calls
// hang for half a minute) and occasional server errors, and a healthy
// secondary provider. Five client strategies are replayed on the same
// requests and the same failures. Everything is simulated and seeded; the
// incidents, latencies and prices are invented.

import { makeStep } from '../trace.js';
import { productionTraffic } from '../../data/production/workload.js';
import { callCost, MODELS, pct, sum, round, uniform as draw } from './models.js';

/** The incidents on the primary provider (seconds from the start). */
export const INCIDENTS = Object.freeze([
  Object.freeze({ kind: 'outage', from: 600, to: 960, failRate: 0.7, label: 'Overloaded: 70% of calls fail with 529 after about 0.3 s' }),
  Object.freeze({ kind: 'slow', from: 1320, to: 1500, label: 'Slowdown: calls hang 25 to 40 s, then succeed' }),
]);
export const BACKGROUND_ERROR_RATE = 0.005;
/** The secondary provider: healthy, 20% slower and 30% dearer (illustrative). */
export const SECONDARY = Object.freeze({ latencyFactor: 1.2, priceFactor: 1.3 });

/**
 * One attempt on a provider at time t (seconds): { ok, status, ttftMs, ms }.
 * ttftMs = time to the first token (the answer is streamed); ms = whole call.
 */
export function attempt(provider, req, n, t) {
  const j = 0.8 + 0.4 * draw('lat', provider, req.id, n);
  const decode = MODELS.large.msPerOutputToken * req.outputTokens * j;
  const ttft = MODELS.large.ttftMs * j;
  if (provider === 'secondary') return { ok: true, status: 200, ttftMs: ttft * SECONDARY.latencyFactor, ms: (ttft + decode) * SECONDARY.latencyFactor };
  const u = draw('fail', req.id, n);
  const inc = INCIDENTS.find((i) => t >= i.from && t < i.to);
  if (inc?.kind === 'outage' && u < inc.failRate) {
    const ms = 250 + 100 * draw('err', req.id, n);
    return { ok: false, status: 529, ttftMs: ms, ms };
  }
  if (inc?.kind === 'slow') {
    const hang = 25000 + 15000 * draw('slow', req.id, n);
    return { ok: true, status: 200, ttftMs: hang, ms: hang + decode };
  }
  if (u > 1 - BACKGROUND_ERROR_RATE) {
    const ms = 400 + 400 * draw('err', req.id, n);
    return { ok: false, status: 500, ttftMs: ms, ms };
  }
  return { ok: true, status: 200, ttftMs: ttft, ms: ttft + decode };
}

export const STRATEGIES = Object.freeze({
  none: 'One call, no retry',
  retry: 'Retry the same provider (2 retries, backoff)',
  fallback: 'On an error, call the secondary',
  timeout: 'Fallback + 3 s first-token timeout',
  breaker: 'Fallback + timeout + circuit breaker',
});

/**
 * Replay a strategy.
 * @param {{ strategy: keyof STRATEGIES, timeoutMs?: number, breaker?: { window: number, failures: number, openFor: number } }} o
 */
export function runFallbacks({ strategy = 'none', timeoutMs = 3000, breaker = { window: 10, failures: 5, openFor: 30 }, requests } = {}) {
  const reqs = requests ?? fallbackTraffic();
  const primaryLog = []; // { at: completion time (s), ok }
  let openUntil = -1;
  const rows = [];
  for (const req of reqs) {
    const t0 = req.arrival;
    let t = t0;
    const attempts = [];
    let done = null;
    const tryPrimary = (n) => {
      const a = attempt('primary', req, n, t);
      const limit = strategy === 'timeout' || strategy === 'breaker' ? timeoutMs : Infinity;
      let res;
      if (a.ttftMs > limit) res = { provider: 'primary', ok: false, status: 'timeout', ms: limit, billed: false };
      else res = { provider: 'primary', ok: a.ok, status: a.status, ms: a.ms, billed: a.ok, firstTokenAt: t + a.ttftMs / 1000 };
      attempts.push(res);
      primaryLog.push({ at: t + res.ms / 1000, ok: res.ok });
      t += res.ms / 1000;
      return res;
    };
    const trySecondary = () => {
      const a = attempt('secondary', req, 0, t);
      const res = { provider: 'secondary', ok: true, status: 200, ms: a.ms, billed: true, firstTokenAt: t + a.ttftMs / 1000 };
      attempts.push(res);
      t += a.ms / 1000;
      return res;
    };
    if (strategy === 'none') {
      done = tryPrimary(0);
    } else if (strategy === 'retry') {
      for (let n = 0; n < 3; n++) {
        done = tryPrimary(n);
        if (done.ok) break;
        if (n < 2) t += (0.5 * 2 ** n) * (0.5 + 0.5 * draw('backoff', req.id, n)); // exponential backoff with jitter
      }
    } else {
      let skipPrimary = false;
      if (strategy === 'breaker') {
        const recent = primaryLog.filter((x) => x.at <= t0 && x.at > t0 - breaker.window && !x.ok).length;
        if (t0 < openUntil) skipPrimary = true;
        else if (recent >= breaker.failures) {
          openUntil = t0 + breaker.openFor;
          skipPrimary = true;
        }
      }
      if (!skipPrimary) done = tryPrimary(0);
      if (skipPrimary || !done.ok) done = trySecondary();
    }
    const billedCost = sum(attempts.filter((a) => a.billed).map((a) => callCost('large', req.inputTokens, req.outputTokens) * (a.provider === 'secondary' ? SECONDARY.priceFactor : 1)));
    rows.push({ id: req.id, arrival: t0, ok: done.ok, servedBy: done.ok ? done.provider : null, status: done.status, latencyMs: (t - t0) * 1000, ttftMs: done.ok ? (done.firstTokenAt - t0) * 1000 : null, attempts: attempts.length, primaryAttempts: attempts.filter((a) => a.provider === 'primary').length, cost: billedCost, skipped: attempts[0]?.provider === 'secondary' });
  }
  const ok = rows.filter((r) => r.ok);
  const lat = rows.map((r) => r.latencyMs);
  const ttft = ok.map((r) => r.ttftMs);
  return {
    ttftP50Ms: pct(ttft, 50),
    ttftP95Ms: pct(ttft, 95),
    ttftP99Ms: pct(ttft, 99),
    strategy,
    rows,
    n: rows.length,
    success: ok.length / rows.length,
    failed: rows.length - ok.length,
    p50Ms: pct(lat, 50),
    p95Ms: pct(lat, 95),
    p99Ms: pct(lat, 99),
    maxMs: Math.max(...lat),
    secondaryShare: rows.filter((r) => r.servedBy === 'secondary').length / rows.length,
    primaryAttempts: sum(rows.map((r) => r.primaryAttempts)),
    cost: sum(rows.map((r) => r.cost)),
    skipped: rows.filter((r) => r.skipped).length,
  };
}

/** Thirty minutes of traffic at 2 requests per second. */
export function fallbackTraffic() {
  return productionTraffic({ n: 3600, seed: 'fallbacks', ratePerSec: 2 });
}

let memo = null;
export function fallbackComparison() {
  memo ??= Object.keys(STRATEGIES).map((s) => runFallbacks({ strategy: s }));
  return memo;
}

/** Requests in one window of time, for one strategy (for the incident views). */
export function windowStats(run, from, to) {
  const rows = run.rows.filter((r) => r.arrival >= from && r.arrival < to);
  return { n: rows.length, success: rows.filter((r) => r.ok).length / rows.length, p95Ms: pct(rows.map((r) => r.latencyMs), 95), ttftP95Ms: pct(rows.filter((r) => r.ok).map((r) => r.ttftMs), 95), primaryAttempts: sum(rows.map((r) => r.primaryAttempts)) };
}

export const FALLBACK_CODE = ['try the primary (abandon it if no first token within 3 s)', 'on 429 / 5xx / timeout: retry with backoff, or call the secondary', 'circuit breaker: after 5 failures in 10 s, skip the primary for 30 s', 'after 30 s, let one request probe the primary again', 'measure: success, latency, who served, cost'];

/** Trace: minute by minute through the half hour. */
export function traceFallbacks({ strategy = 'breaker' } = {}) {
  const run = fallbackComparison().find((r) => r.strategy === strategy);
  const steps = [];
  const minutes = [];
  for (let m = 0; m < 30; m++) {
    const rows = run.rows.filter((r) => r.arrival >= m * 60 && r.arrival < (m + 1) * 60);
    const inc = INCIDENTS.find((i) => m * 60 < i.to && (m + 1) * 60 > i.from);
    minutes.push({ minute: m, n: rows.length, failed: rows.filter((r) => !r.ok).length, secondary: rows.filter((r) => r.servedBy === 'secondary').length, p95Ms: pct(rows.map((r) => r.latencyMs), 95), incident: inc?.kind ?? null });
    if (m % 3 !== 2 && m !== 29) continue;
    const last = minutes.at(-1);
    steps.push(
      makeStep({
        state: { strategy, minutes: [...minutes], summary: null },
        operation: `minute ${m + 1}`,
        codeLine: inc ? (strategy === 'breaker' ? 3 : 2) : 1,
        highlights: [m],
        metrics: { failed: last.failed, 'served by secondary': last.secondary, 'p95 this minute': `${(last.p95Ms / 1000).toFixed(1)} s` },
        explanation: `${inc ? `${inc.label}. ` : 'The primary is healthy. '}In minute ${m + 1}, ${last.failed} of ${last.n} requests failed, ${last.secondary} were answered by the secondary, and the slowest 5% took over ${(last.p95Ms / 1000).toFixed(1)} s.`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { strategy, minutes, summary: { success: run.success, p95Ms: run.p95Ms, p99Ms: run.p99Ms, secondaryShare: run.secondaryShare, cost: run.cost } },
      operation: 'the whole half hour',
      codeLine: 5,
      metrics: { success: `${round(run.success * 100, 2)}%`, p95: `${(run.p95Ms / 1000).toFixed(2)} s`, p99: `${(run.p99Ms / 1000).toFixed(2)} s`, 'by secondary': `${round(run.secondaryShare * 100, 1)}%` },
      explanation: `${STRATEGIES[strategy]}: ${run.failed} of ${run.n} requests failed; p95 ${(run.p95Ms / 1000).toFixed(2)} s, p99 ${(run.p99Ms / 1000).toFixed(2)} s.`,
    }),
  );
  return { steps, result: run };
}
