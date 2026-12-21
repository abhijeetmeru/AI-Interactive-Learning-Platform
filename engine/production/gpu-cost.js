// GPU vs API cost (Module 19): renting GPUs by the hour to run an open model
// yourself, against paying a provider per token. The capacity of one GPU
// comes from Module 18's simulated server (Llama 3.2 1B on the illustrative
// 24 GB GPU served at most 45 requests per second of Acme's mix while keeping
// the p95 time to first token under 500 ms). Every price is a learner input;
// the defaults are illustrative round numbers, not quotes.

import { makeStep } from '../trace.js';
import { acmeTraffic } from '../../data/serving/workload.js';
import { maxRateWithin } from '../serving/experiments.js';
import { HOURLY_SHAPE } from '../../data/production/workload.js';
import { round } from './models.js';

/** Average tokens per request in Module 18's traffic mix (the mix the capacity was measured on). */
export function servingMix() {
  const t = acmeTraffic({ n: 600, ratePerSec: 45 });
  return { inputTokens: t.reduce((s, r) => s + r.promptTokens, 0) / t.length, outputTokens: t.reduce((s, r) => s + r.outputTokens, 0) / t.length };
}

/** Requests per second one simulated GPU sustains within the latency target (Module 18, "goodput"). */
export const GPU_CAPACITY = 45;
/** Re-measure it with Module 18's simulator (slow: several seconds). */
export const measuredCapacity = () => maxRateWithin({ ttftP95Ms: 500, itlP95Ms: 50 }).best;

/** Illustrative defaults (replace with real quotes). */
export const ILLUSTRATIVE_GPU = Object.freeze({
  gpuHourly: 1.5, // dollars per GPU-hour
  opsMonthly: 3000, // people time for running it: on-call, upgrades, monitoring (dollars per month)
  minGpus: 2, // two for redundancy
  apiInput: 0.1, // dollars per million input tokens, for a comparable small model
  apiOutput: 0.4,
});

const HOURS = 24 * 30;
const PEAK_SHARE = Math.max(...HOURLY_SHAPE);

/**
 * Monthly cost of both options at a traffic level.
 * @param {{ requestsPerDay: number, gpuHourly?, opsMonthly?, minGpus?, apiInput?, apiOutput?, capacity?, utilizationTarget?, autoscale?, mix? }} o
 *   utilizationTarget: plan GPUs so the peak hour uses at most this share of capacity.
 *   autoscale: pay only for the GPUs each hour needs (never below minGpus).
 */
export function monthlyCost({ requestsPerDay, gpuHourly = ILLUSTRATIVE_GPU.gpuHourly, opsMonthly = ILLUSTRATIVE_GPU.opsMonthly, minGpus = ILLUSTRATIVE_GPU.minGpus, apiInput = ILLUSTRATIVE_GPU.apiInput, apiOutput = ILLUSTRATIVE_GPU.apiOutput, capacity = GPU_CAPACITY, utilizationTarget = 0.8, autoscale = false, mix = servingMix() }) {
  const perRequestApi = (mix.inputTokens * apiInput + mix.outputTokens * apiOutput) / 1e6;
  const api = perRequestApi * requestsPerDay * 30;
  const peakRate = (requestsPerDay * PEAK_SHARE) / 3600;
  const peakGpus = Math.max(minGpus, Math.ceil(peakRate / (capacity * utilizationTarget)));
  let gpuHours;
  if (autoscale) {
    gpuHours = 30 * HOURLY_SHAPE.reduce((s, share) => s + Math.max(minGpus, Math.ceil((requestsPerDay * share) / 3600 / (capacity * utilizationTarget))), 0);
  } else gpuHours = peakGpus * HOURS;
  const gpu = gpuHours * gpuHourly + opsMonthly;
  const averageUtilization = requestsPerDay / 86400 / ((gpuHours / HOURS) * capacity);
  return { requestsPerDay, api, gpu, gpuOnly: gpuHours * gpuHourly, gpus: peakGpus, gpuHours, averageUtilization, perRequestApi, perRequestGpu: gpu / (requestsPerDay * 30), cheaper: api < gpu ? 'api' : 'gpu' };
}

/** Requests per day where the two options cost the same (bisection on a monotone difference). */
export function breakEven(opts = {}) {
  let lo = 1;
  let hi = 1e9;
  const diff = (d) => monthlyCost({ ...opts, requestsPerDay: d }).api - monthlyCost({ ...opts, requestsPerDay: d }).gpu;
  if (diff(hi) < 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = Math.sqrt(lo * hi);
    if (diff(mid) < 0) lo = mid;
    else hi = mid;
  }
  // the GPU line is a staircase: return the first traffic level (to 1 request) where the API costs more
  return Math.ceil(hi);
}

export const TRAFFIC_LEVELS = Object.freeze([10000, 100000, 300000, 1000000, 3000000, 10000000, 30000000]);

export function costCurve(opts = {}, levels = TRAFFIC_LEVELS) {
  return levels.map((requestsPerDay) => monthlyCost({ ...opts, requestsPerDay }));
}

export const GPU_CODE = ['api = requests × (input tokens × input price + output tokens × output price)', 'peak rate = requests per day × busiest hour\u2019s share ÷ 3,600', 'gpus = max(2, ceil(peak rate ÷ (capacity × 80%)))', 'self-host = gpus × hourly price × 720 hours + people time', 'cheaper = the smaller; break-even where they cross'];

/** Trace: one traffic level per step. */
export function traceGpuCost(opts = {}) {
  const rows = [];
  const steps = [];
  for (const level of TRAFFIC_LEVELS) {
    const c = monthlyCost({ ...opts, requestsPerDay: level });
    rows.push({ requestsPerDay: level, api: c.api, gpu: c.gpu, gpus: c.gpus, utilization: c.averageUtilization });
    steps.push(
      makeStep({
        state: { rows: [...rows], breakEven: null },
        operation: `${level.toLocaleString('en-US')} requests a day`,
        codeLine: 5,
        highlights: [level],
        metrics: { API: `$${Math.round(c.api).toLocaleString('en-US')}/month`, 'own GPUs': `$${Math.round(c.gpu).toLocaleString('en-US')}/month`, GPUs: c.gpus, 'average GPU use': `${round(c.averageUtilization * 100, 1)}%` },
        explanation: `At ${level.toLocaleString('en-US')} requests a day the API costs $${Math.round(c.api).toLocaleString('en-US')} a month; running it yourself needs ${c.gpus} GPUs for the busiest hour (${round(c.averageUtilization * 100, 1)}% busy on average) and costs $${Math.round(c.gpu).toLocaleString('en-US')} with people time. ${c.cheaper === 'api' ? 'The API is cheaper.' : 'Your own GPUs are cheaper.'}`,
      }),
    );
  }
  const be = breakEven(opts);
  steps.push(
    makeStep({
      state: { rows, breakEven: be },
      operation: 'break-even',
      codeLine: 5,
      metrics: { 'break-even': be ? `${be.toLocaleString('en-US')} requests/day` : 'never' },
      explanation: be ? `With these prices the two cost the same at about ${be.toLocaleString('en-US')} requests a day; below that the API is cheaper.` : 'With these prices the API is cheaper at every traffic level.',
    }),
  );
  return { steps, result: { rows, breakEven: be } };
}
