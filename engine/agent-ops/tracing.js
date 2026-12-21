// Tracing (Module 16): turn one support request into a trace, a tree of
// spans with IDs, parents, start and end times, attributes, events and a
// status, like a flight recorder. Also: where the time went, finding errors,
// and head versus tail sampling over a day of traffic.

import { makeStep } from '../trace.js';
import { createRng, hashString } from '../random.js';
import { replay, simulateDay, baseRun, TRAFFIC_MODEL } from './traffic.js';
import { SEARCH_PARTS_MS, AGENT_NAME, systemPrompt } from './support-agent.js';
import { MOCK_MODEL } from '../mock-llm/index.js';
import { percentile } from './latency.js';

/** Midnight UTC on the course\u2019s day, in milliseconds; traces start at a time on this day. */
export const DAY_START_MS = Date.parse('2026-12-21T00:00:00Z');
const hex = (seed, len) => {
  const rng = createRng(hashString(seed));
  let s = '';
  while (s.length < len) s += Math.floor(rng() * 16).toString(16);
  return s;
};
export const traceIdFor = (seed) => hex(`trace:${seed}`, 32);
export const spanIdFor = (seed, n) => hex(`span:${seed}:${n}`, 16);

/** Fixed timing: the scripted run\u2019s own times, no randomness or retries. */
export const NO_NOISE = Object.freeze({ ...TRAFFIC_MODEL, callSigma: 0, toolSigma: 0, retryChance: 0, slowCarrierChance: 0, busyFactor: 1 });

/**
 * Build the trace of one request.
 * @param {object} run  a runSupport result
 * @param {{ parts?: object[], seed?: string, startMs?: number, userId?: string, sessionId?: string }} o
 *   parts: a replay timeline (defaults to the run\u2019s own times).
 * @returns {{ traceId, spans: Span[], run }}
 *   Span = { spanId, parentId, name, type: 'agent'|'guard'|'generation'|'tool'|'embedding'|'retrieval'|'wait', start, end, status: { code: 'OK'|'ERROR', message? }, attributes, events }
 */
export function buildTrace(run, { parts = null, seed = 'trace', startMs = DAY_START_MS + 10 * 3600e3, userId = null, sessionId = null } = {}) {
  const timeline = parts ?? replay(run, createRng(1), { model: NO_NOISE }).parts;
  const traceId = traceIdFor(seed);
  let n = 0;
  const id = () => spanIdFor(seed, n++);
  const rootId = id();
  const end = timeline[timeline.length - 1].end;
  const spans = [];
  const root = {
    spanId: rootId,
    parentId: null,
    name: `invoke_agent ${AGENT_NAME}`,
    type: 'agent',
    start: startMs,
    end: startMs + end,
    status: { code: run.stopReason === 'done' ? 'OK' : 'ERROR', ...(run.stopReason === 'done' ? {} : { message: `stopped: ${run.stopReason}` }) },
    attributes: { 'agent.name': AGENT_NAME, 'agent.version': run.version, 'request.type': run.taskId, 'model.calls': run.usage.calls, 'tool.calls': run.toolCalls.length, 'usage.input_tokens': run.usage.input_tokens, 'usage.output_tokens': run.usage.output_tokens, ...(userId ? { 'user.id': userId } : {}), ...(sessionId ? { 'session.id': sessionId } : {}), input: run.message, output: run.final },
    events: [],
  };
  spans.push(root);
  for (const p of timeline) {
    const s = { spanId: id(), parentId: rootId, start: startMs + p.start, end: startMs + p.end, status: { code: 'OK' }, attributes: {}, events: [] };
    if (p.kind === 'guard') Object.assign(s, { name: 'guard input', type: 'guard', attributes: { 'guard.result': 'allowed' } });
    else if (p.kind === 'wait') Object.assign(s, { name: 'retry back-off', type: 'wait', attributes: { 'retry.wait_ms': p.ms } });
    else if (p.kind === 'model') {
      const c = p.call;
      Object.assign(s, {
        name: `chat ${MOCK_MODEL}`,
        type: 'generation',
        attributes: { model: MOCK_MODEL, 'call.index': c.index, 'usage.input_tokens': p.input_tokens, 'usage.output_tokens': p.output_tokens, 'finish.reason': p.failed ? 'error' : c.finish, 'response.id': p.failed ? null : c.id, temperature: run.temperature ?? 0, ...(p.failed ? {} : { 'time_to_first_token_ms': p.ttft }) },
      });
      if (p.failed) {
        s.status = { code: 'ERROR', message: '429 Too Many Requests' };
        s.attributes['error.type'] = '429';
        s.events.push({ name: 'exception', at: s.end, attributes: { 'exception.message': '429 Too Many Requests: rate limited by the provider' } });
      } else if (c.toolCalls.length) s.events.push({ name: 'tool calls requested', at: s.end, attributes: { tools: c.toolCalls.join(', ') } });
    } else if (p.kind === 'tool') {
      const t = p.tool;
      Object.assign(s, { name: `execute_tool ${t.name}`, type: 'tool', attributes: { 'tool.name': t.name, 'tool.call.id': t.id, 'tool.arguments': JSON.stringify(t.args), 'tool.result': JSON.stringify(t.result) } });
      if (t.error) {
        s.status = { code: 'ERROR', message: t.error };
        s.attributes['error.type'] = 'tool_error';
      }
      if (t.name === 'search_help') {
        const scale = p.ms / (SEARCH_PARTS_MS.embed + SEARCH_PARTS_MS.vector + 70);
        const e1 = Math.round(SEARCH_PARTS_MS.embed * scale);
        const e2 = Math.round(SEARCH_PARTS_MS.vector * scale);
        spans.push(s);
        spans.push({ spanId: id(), parentId: s.spanId, name: 'embeddings acme-embed-1', type: 'embedding', start: s.start + 10, end: s.start + 10 + e1, status: { code: 'OK' }, attributes: { model: 'acme-embed-1', 'query.text': t.args.query }, events: [] });
        spans.push({ spanId: id(), parentId: s.spanId, name: 'retrieval', type: 'retrieval', start: s.start + 10 + e1, end: s.start + 10 + e1 + e2, status: { code: 'OK' }, attributes: { 'retrieval.top_k': 1, 'retrieval.documents': (t.result.results ?? []).map((r) => r.id).join(', ') }, events: [] });
        continue;
      }
    }
    spans.push(s);
  }
  return { traceId, spans, run, system: systemPrompt(run.version, run.customer) };
}

export const duration = (s) => s.end - s.start;
export const childrenOf = (trace, spanId) => trace.spans.filter((s) => s.parentId === spanId);
/** Time spent in a span itself, not in its children. */
export const selfTime = (trace, s) => duration(s) - childrenOf(trace, s.spanId).reduce((t, c) => t + duration(c), 0);
/** Depth of each span (root 0). */
export function depthOf(trace, s) {
  let d = 0;
  let p = s.parentId;
  while (p) {
    d += 1;
    p = trace.spans.find((x) => x.spanId === p)?.parentId ?? null;
  }
  return d;
}
/** Where the time went, by span type (self time, so nothing is counted twice). */
export function timeByType(trace) {
  const out = {};
  for (const s of trace.spans) out[s.type] = (out[s.type] ?? 0) + selfTime(trace, s);
  return out;
}
export const errorSpans = (trace) => trace.spans.filter((s) => s.status.code === 'ERROR');
export const slowestChild = (trace) => [...childrenOf(trace, trace.spans[0].spanId)].sort((a, b) => duration(b) - duration(a))[0];

/** Traces of a simulated day (one per request, timestamps at their hour). */
export function dayTraces({ llm, version = 'v3', requests = 2000, seed = 'day-1' }) {
  const day = simulateDay({ llm, version, requests, seed });
  return day.requests.map((r) => {
    const { run } = baseRun(llm, r.type, version);
    return { request: r, trace: buildTrace(run, { parts: r.parts, seed: `${seed}:${version}:${r.i}`, startMs: DAY_START_MS + r.hour * 3600e3 + (r.i % 3600) * 1000 }) };
  });
}

/** A request that "has an error": a failed span (model 429, tool error) or an agent that never answered. */
export const hasError = (t) => t.spans.some((s) => s.status.code === 'ERROR');
/** Head sampling: decide at the start from the trace ID alone (same as a trace-ID ratio sampler). */
export const headKeep = (traceId, rate) => parseInt(traceId.slice(-8), 16) / 0x100000000 < rate;
/**
 * Compare head sampling with tail sampling (decided after the trace ends: keep every error,
 * every request slower than `slowMs`, and `rate` of the rest).
 */
export function compareSampling(items, { rate = 0.1, slowMs = null } = {}) {
  const slow = slowMs ?? percentile(items.map((x) => x.request.ms), 95);
  const err = items.filter((x) => hasError(x.trace));
  const slowOnes = items.filter((x) => x.request.ms > slow);
  const head = items.filter((x) => headKeep(x.trace.traceId, rate));
  const tail = items.filter((x) => hasError(x.trace) || x.request.ms > slow || headKeep(x.trace.traceId, rate));
  return {
    total: items.length,
    errors: err.length,
    slow: slowOnes.length,
    slowMs: slow,
    head: { kept: head.length, errors: head.filter((x) => hasError(x.trace)).length, slow: head.filter((x) => x.request.ms > slow).length },
    tail: { kept: tail.length, errors: tail.filter((x) => hasError(x.trace)).length, slow: tail.filter((x) => x.request.ms > slow).length },
  };
}

/** Preset requests for the lesson and the visualization. */
export const TRACE_PRESETS = Object.freeze({
  normal: { label: 'Order tracking (v3), a normal request', taskId: 't01', version: 'v3' },
  retry: { label: 'Order 10234 without the prefix (v1): a failed tool call', taskId: 't02', version: 'v1' },
  help: { label: 'Order plus warranty (v3): four model calls and a help search', taskId: 't14', version: 'v3' },
  loop: { label: 'Order AC-99999 (v1): the agent loops until the step limit', taskId: 't16', version: 'v1' },
  slowest: { label: 'The slowest request of a simulated day (v3)', slowest: true, version: 'v3' },
});

export function presetTrace(llm, key) {
  const p = TRACE_PRESETS[key];
  if (!p) throw new RangeError(`Unknown preset ${key}`);
  if (p.slowest) {
    const items = dayTraces({ llm, version: p.version });
    const best = items.reduce((a, b) => (b.request.ms > a.request.ms ? b : a));
    return best.trace;
  }
  const { run } = baseRun(llm, p.taskId, p.version);
  return buildTrace(run, { seed: `preset:${key}`, userId: run.customer, sessionId: `sess-${run.customer}-1` });
}

export const TRACING_CODE = ['root = start_span("invoke_agent acme-support")', '  child spans: guard, each model call, each tool call', '  record attributes: tokens, model, arguments, result', '  on failure: status ERROR + exception event', 'end spans; export the trace'];

export function traceTracing({ llm, preset = 'normal' }) {
  const t = presetTrace(llm, preset);
  const order = [...t.spans].sort((a, b) => a.start - b.start || depthOf(t, a) - depthOf(t, b));
  const base = { traceId: t.traceId, spans: t.spans.map((s) => ({ ...s, depth: depthOf(t, s) })), startMs: t.spans[0].start, totalMs: duration(t.spans[0]) };
  const steps = order.map((s, i) =>
    makeStep({
      state: { ...base, visible: order.slice(0, i + 1).map((x) => x.spanId), current: s.spanId },
      operation: `${s.name} (${duration(s)} ms)${s.status.code === 'ERROR' ? ' ✗ error' : ''}`,
      codeLine: s.type === 'agent' ? 1 : s.status.code === 'ERROR' ? 4 : 3,
      highlights: [s.spanId],
      metrics: { spans: i + 1, 'elapsed (ms)': s.end - t.spans[0].start, 'self time (ms)': selfTime(t, s) },
      explanation: describeSpan(t, s),
    }),
  );
  const byType = timeByType(t);
  steps.push(
    makeStep({
      state: { ...base, visible: order.map((x) => x.spanId), current: null, final: true, byType, errors: errorSpans(t).map((s) => s.name) },
      operation: `${t.spans.length} spans, ${duration(t.spans[0])} ms`,
      codeLine: 5,
      metrics: Object.fromEntries(Object.entries(byType).map(([k, v]) => [`${k} (ms)`, v])),
      explanation: `Where the time went (self time): ${Object.entries(byType).map(([k, v]) => `${k} ${v} ms`).join(', ')}.${errorSpans(t).length ? ` ${errorSpans(t).length} span(s) have status ERROR: ${errorSpans(t).map((s) => s.name).join(', ')}.` : ' No errors.'}`,
    }),
  );
  return { steps, result: t };
}

function describeSpan(t, s) {
  const a = s.attributes;
  if (s.type === 'agent') return `The root span covers the whole request (${duration(s)} ms): ${a['model.calls']} model calls and ${a['tool.calls']} tool calls. Every other span is its child and shares its trace ID ${t.traceId.slice(0, 8)}….`;
  if (s.type === 'guard') return 'The input guard checks the message before the model sees it.';
  if (s.type === 'wait') return `The client waits ${a['retry.wait_ms']} ms before trying again.`;
  if (s.type === 'generation') return s.status.code === 'ERROR' ? `Model call ${a['call.index']} failed: ${s.status.message}. Without this span you would only see a slow request.` : `Model call ${a['call.index']}: ${a['usage.input_tokens']} input and ${a['usage.output_tokens']} output tokens, first token after ${a.time_to_first_token_ms} ms, finished with "${a['finish.reason']}".`;
  if (s.type === 'tool') return s.status.code === 'ERROR' ? `${a['tool.name']}(${a['tool.arguments']}) failed: ${s.status.message}.` : `${a['tool.name']}(${a['tool.arguments']}) returned in ${duration(s)} ms.`;
  if (s.type === 'embedding') return `Inside the help search: the query "${a['query.text']}" is embedded.`;
  return `Then the vector search returns ${a['retrieval.documents'] || 'nothing'}.`;
}
