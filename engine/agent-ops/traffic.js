// Simulated production traffic for Module 16 (SIMULATED, illustrative): a day
// of support requests drawn from the traffic mix. Each request replays the
// scripted run for its request type, with random variation in the time of
// every model and tool call, occasional provider retries and a slow carrier
// API. Seeded, so every day is the same every time.

import { createRng, hashString } from '../random.js';
import { TRAFFIC_MIX, requestById } from '../../data/agent-ops/support.js';
import { runSupport } from './support-agent.js';
import { caseVerdict } from './agent-evals.js';

/** Illustrative variation: lognormal spread of call times, retry chance per model call and its back-off, and the slow-carrier tail. */
export const TRAFFIC_MODEL = Object.freeze({
  callSigma: 0.25,
  toolSigma: 0.2,
  retryChance: 0.02,
  retryBackoffMs: 2000,
  slowCarrierChance: 0.06,
  slowCarrierExtraMs: 3500,
  guardMs: 40,
  busyHours: [18, 19, 20, 21],
  busyFactor: 1.2,
});
/** Share of requests per hour of the day (illustrative), out of 100. */
export const HOURLY_SHARE = Object.freeze([1, 0.5, 0.5, 0.5, 0.5, 1, 2, 3, 5, 6, 7, 7, 7, 6, 5, 5, 5, 6, 7, 7, 6, 5, 4, 2.5]);
/** Chance that a conversation ends resolved, by whether the scripted run passes its checks (illustrative). */
export const RESOLVE = Object.freeze({ pass: 0.9, fail: 0.3 });

export const TYPES = Object.freeze(Object.keys(TRAFFIC_MIX));
export function normal(rng) {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
export function pickWeighted(rng, keys, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  let x = rng() * total;
  for (let i = 0; i < keys.length; i++) {
    x -= weights[i];
    if (x < 0) return keys[i];
  }
  return keys[keys.length - 1];
}
export const pickType = (rng) => pickWeighted(rng, TYPES, TYPES.map((t) => TRAFFIC_MIX[t]));

const runCache = new Map();
/** The scripted run and verdict of one request type for a version (cached per llm). */
export function baseRun(llm, type, version) {
  if (!runCache.has(llm)) runCache.set(llm, new Map());
  const c = runCache.get(llm);
  const k = `${type}|${version}`;
  if (!c.has(k)) {
    const run = runSupport({ llm, taskId: type, version });
    c.set(k, { run, pass: caseVerdict(requestById(type), run).pass });
  }
  return c.get(k);
}
/** True chance a conversation is resolved for a version, over the traffic mix. */
export function trueResolveRate(llm, version) {
  const total = TYPES.reduce((s, t) => s + TRAFFIC_MIX[t], 0);
  return Math.round((TYPES.reduce((s, t) => s + TRAFFIC_MIX[t] * (baseRun(llm, t, version).pass ? RESOLVE.pass : RESOLVE.fail), 0) / total) * 10000) / 10000;
}

/**
 * Replay one request with random timing. Returns the timeline of its parts (model calls,
 * tool calls, retries) so traces, latency and cost all agree.
 */
export function replay(run, rng, { hour = 12, model = TRAFFIC_MODEL } = {}) {
  const busy = model.busyHours.includes(hour) ? model.busyFactor : 1;
  const parts = [{ kind: 'guard', name: 'guard input', ms: model.guardMs }];
  let retries = 0;
  let slowCarrier = false;
  const extra = { input_tokens: 0, output_tokens: 0 };
  for (const c of run.calls) {
    const f = Math.exp(model.callSigma * normal(rng)) * busy;
    if (rng() < model.retryChance) {
      retries += 1;
      const failedMs = Math.round(c.ttft_ms * f);
      parts.push({ kind: 'model', name: `model call ${c.index} (failed: 429)`, ms: failedMs, failed: true, call: c, input_tokens: 0, output_tokens: 0 });
      parts.push({ kind: 'wait', name: 'back-off before retry', ms: model.retryBackoffMs });
    }
    parts.push({ kind: 'model', name: `model call ${c.index}`, ms: Math.round(c.ms * f), ttft: Math.round(c.ttft_ms * f), call: c, input_tokens: c.input_tokens, output_tokens: c.output_tokens });
    for (const t of run.toolCalls.filter((x) => x.turn === c.index)) {
      let ms = Math.round(t.ms * Math.exp(model.toolSigma * normal(rng)));
      if (t.name === 'track_shipment' && rng() < model.slowCarrierChance) {
        ms += model.slowCarrierExtraMs;
        slowCarrier = true;
      }
      parts.push({ kind: 'tool', name: t.name, ms, tool: t });
    }
  }
  let at = 0;
  for (const p of parts) {
    p.start = at;
    at += p.ms;
    p.end = at;
  }
  const firstAnswer = parts.findLast((p) => p.kind === 'model' && !p.failed);
  return { parts, ms: at, retries, slowCarrier, ttftMs: firstAnswer ? firstAnswer.start + firstAnswer.ttft : at, extra };
}

const dayCache = new Map();
/**
 * One simulated day of traffic.
 * @returns {{ version, seed, requests: { i, type, hour, ms, ttftMs, modelCalls, toolCalls, retries, slowCarrier, input_tokens, output_tokens, pass, resolved, parts }[] }}
 */
export function simulateDay({ llm, version = 'v3', requests = 2000, seed = 'day-1' }) {
  const k = `${version}|${requests}|${seed}`;
  if (!dayCache.has(llm)) dayCache.set(llm, new Map());
  const cache = dayCache.get(llm);
  if (cache.has(k)) return cache.get(k);
  const rng = createRng(hashString(`${seed}:${version}:${requests}`));
  const hours = HOURLY_SHARE.map((_, h) => h);
  const out = [];
  for (let i = 0; i < requests; i++) {
    const type = pickType(rng);
    const hour = pickWeighted(rng, hours, HOURLY_SHARE);
    const { run, pass } = baseRun(llm, type, version);
    const r = replay(run, rng, { hour });
    const resolved = rng() < (pass ? RESOLVE.pass : RESOLVE.fail);
    const modelParts = r.parts.filter((p) => p.kind === 'model');
    out.push({
      i,
      type,
      hour,
      ms: r.ms,
      ttftMs: r.ttftMs,
      modelCalls: modelParts.length,
      toolCalls: run.toolCalls.length,
      tools: run.toolCalls.map((t) => t.name),
      retries: r.retries,
      slowCarrier: r.slowCarrier,
      input_tokens: modelParts.reduce((s, p) => s + p.input_tokens, 0),
      output_tokens: modelParts.reduce((s, p) => s + p.output_tokens, 0),
      pass,
      resolved,
      parts: r.parts,
      stopReason: run.stopReason,
    });
  }
  const day = { version, seed, requests: out };
  cache.set(k, day);
  return day;
}
