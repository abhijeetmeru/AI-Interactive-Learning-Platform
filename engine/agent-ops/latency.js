// P95 latency (Module 16): percentiles of a day's request times, why the
// average hides the slow tail, why percentiles cannot be averaged, how
// histogram buckets estimate them, and how fan-out makes the tail common.

import { makeStep } from '../trace.js';
import { simulateDay } from './traffic.js';

/**
 * Percentile of a list of numbers.
 * 'nearest-rank': the smallest value with at least p% of values ≤ it (always an observed value).
 * 'linear': interpolate between the two closest ranks (position p/100 × (n − 1)), as spreadsheets' PERCENTILE.INC does.
 */
export function percentile(xs, p, method = 'nearest-rank') {
  if (!xs.length) return null;
  if (!(p >= 0 && p <= 100)) throw new RangeError('p must be between 0 and 100');
  const s = [...xs].sort((a, b) => a - b);
  if (method === 'nearest-rank') return s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)];
  const pos = (p / 100) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
/** Mean, median and the usual percentiles (nearest rank). */
export function summarize(xs, method = 'nearest-rank') {
  const r = (x) => Math.round(x);
  return { n: xs.length, mean: r(mean(xs)), p50: r(percentile(xs, 50, method)), p90: r(percentile(xs, 90, method)), p95: r(percentile(xs, 95, method)), p99: r(percentile(xs, 99, method)), max: r(Math.max(...xs)) };
}
/** Share of values above a threshold. */
export const shareAbove = (xs, t) => xs.filter((x) => x > t).length / xs.length;

/** Default histogram bucket upper bounds in ms (like a metrics system's latency buckets). */
export const BUCKETS = Object.freeze([500, 1000, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000]);
/** Count values into cumulative buckets (≤ bound), with a final +Inf bucket. */
export function histogram(xs, bounds = BUCKETS) {
  const counts = bounds.map((b) => xs.filter((x) => x <= b).length);
  return { bounds, cumulative: [...counts, xs.length], n: xs.length };
}
/** Estimate a percentile from cumulative buckets by straight-line interpolation inside the bucket that holds it. */
export function histogramPercentile(hist, p) {
  const target = (p / 100) * hist.n;
  const i = hist.cumulative.findIndex((c) => c >= target);
  if (i >= hist.bounds.length) return hist.bounds[hist.bounds.length - 1];
  const lower = i === 0 ? 0 : hist.bounds[i - 1];
  const below = i === 0 ? 0 : hist.cumulative[i - 1];
  const inBucket = hist.cumulative[i] - below;
  return lower + (hist.bounds[i] - lower) * (inBucket ? (target - below) / inBucket : 0);
}
/** Chance that a request waiting for n independent parts hits at least one part slower than that part's p-th percentile. */
export const fanOutSlowChance = (n, p = 95) => 1 - (p / 100) ** n;

/** Latency report for a simulated day. */
export function latencyReport({ llm, version = 'v3', requests = 2000, seed = 'day-1', method = 'nearest-rank' }) {
  const day = simulateDay({ llm, version, requests, seed });
  const xs = day.requests.map((r) => r.ms);
  const total = summarize(xs, method);
  const byHour = Array.from({ length: 24 }, (_, h) => day.requests.filter((r) => r.hour === h).map((r) => r.ms));
  const hourlyP95 = byHour.map((h) => (h.length ? percentile(h, 95, method) : null));
  const valid = hourlyP95.filter((x) => x !== null);
  const slow = day.requests.filter((r) => r.ms > total.p95);
  const cause = (r) => (r.stopReason !== 'done' ? 'agent never stopped' : r.retries ? 'provider retry' : r.slowCarrier ? 'slow carrier API' : r.modelCalls >= 4 ? '4+ model calls' : 'other');
  const causes = {};
  for (const r of slow) causes[cause(r)] = (causes[cause(r)] ?? 0) + 1;
  return {
    total,
    ttft: summarize(day.requests.map((r) => r.ttftMs), method),
    averageOfHourlyP95: Math.round(mean(valid)),
    hourlyP95: hourlyP95.map((x) => (x === null ? null : Math.round(x))),
    hourlyCounts: byHour.map((h) => h.length),
    histogramP95: Math.round(histogramPercentile(histogram(xs), 95)),
    slowCauses: causes,
    slowCount: slow.length,
    byModelCalls: [1, 2, 3, 4].map((n) => {
      const g = day.requests.filter((r) => (n === 4 ? r.modelCalls >= 4 : r.modelCalls === n)).map((r) => r.ms);
      return { calls: n === 4 ? '4+' : String(n), n: g.length, p50: g.length ? Math.round(percentile(g, 50)) : null, p95: g.length ? Math.round(percentile(g, 95)) : null };
    }),
  };
}

export const LATENCY_CODE = ['times = every request\u2019s total time today', 'sorted = sort(times)', 'p95 = sorted[ceil(0.95 × n) − 1]   // nearest rank', 'compare: mean, p50, p95, p99', 'look at the requests above p95: why are they slow?'];

export function traceLatency({ llm, version = 'v3', requests = 2000, seed = 'day-1', method = 'nearest-rank' }) {
  const day = simulateDay({ llm, version, requests, seed });
  const xs = day.requests.map((r) => r.ms);
  const sorted = [...xs].sort((a, b) => a - b);
  const rep = latencyReport({ llm, version, requests, seed, method });
  const hist = histogram(xs);
  const base = { hist: { bounds: hist.bounds, counts: hist.cumulative.map((c, i) => c - (i ? hist.cumulative[i - 1] : 0)) }, n: xs.length, method };
  const mk = (extra, op, line, expl, metrics = {}) => makeStep({ state: { ...base, ...extra }, operation: op, codeLine: line, metrics, explanation: expl });
  const steps = [
    mk({ marks: [] }, `${xs.length} requests in one day`, 1, `Each bar counts requests that took that long. Most finish in a few seconds; a long tail stretches to ${Math.round(sorted[sorted.length - 1] / 1000)} s.`, { requests: xs.length }),
    mk({ marks: [{ label: 'mean', value: rep.total.mean }] }, `mean = ${rep.total.mean} ms`, 4, 'The average adds every time and divides by the count. The slow tail pulls it up, but it still says nothing about how slow the slow requests are.', { mean: rep.total.mean }),
    mk({ marks: [{ label: 'mean', value: rep.total.mean }, { label: 'p50', value: rep.total.p50 }] }, `p50 (median) = ${rep.total.p50} ms`, 3, 'Half the requests were faster than this, half slower. It is below the mean because the tail is long.', { p50: rep.total.p50 }),
    mk({ marks: [{ label: 'p50', value: rep.total.p50 }, { label: 'p95', value: rep.total.p95 }] }, `p95 = ${rep.total.p95} ms`, 3, `Sort the ${xs.length} times; the value at rank ⌈0.95 × ${xs.length}⌉ = ${Math.ceil(0.95 * xs.length)} is the p95. One request in twenty waited at least this long: ${rep.slowCount} requests today.`, { p95: rep.total.p95 }),
    mk({ marks: [{ label: 'p95', value: rep.total.p95 }, { label: 'p99', value: rep.total.p99 }] }, `p99 = ${rep.total.p99} ms`, 4, 'One request in a hundred waited at least this long. For a busy service, 1% is still many people every day.', { p99: rep.total.p99 }),
    mk({ marks: [{ label: 'p95', value: rep.total.p95 }], causes: rep.slowCauses }, `why the slowest 5% are slow`, 5, `Of the ${rep.slowCount} requests above p95: ${Object.entries(rep.slowCauses).map(([k, v]) => `${v} ${k}`).join(', ')}. The tail has its own causes, and each needs its own fix.`, rep.slowCauses),
  ];
  steps.push(
    makeStep({
      state: { ...base, marks: [{ label: 'mean', value: rep.total.mean }, { label: 'p50', value: rep.total.p50 }, { label: 'p95', value: rep.total.p95 }, { label: 'p99', value: rep.total.p99 }], final: true, report: rep },
      operation: 'summary',
      codeLine: 4,
      metrics: { mean: rep.total.mean, p50: rep.total.p50, p95: rep.total.p95, p99: rep.total.p99 },
      explanation: `Mean ${rep.total.mean} ms, p50 ${rep.total.p50}, p95 ${rep.total.p95}, p99 ${rep.total.p99}. Averaging the 24 hourly p95 values gives ${rep.averageOfHourlyP95} ms, not the day\u2019s ${rep.total.p95}: percentiles cannot be averaged. From histogram buckets alone the p95 estimate is ${rep.histogramP95} ms.`,
    }),
  );
  return { steps, result: rep };
}
