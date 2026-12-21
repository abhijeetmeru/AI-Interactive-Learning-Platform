// Langfuse (Module 16): a small, offline model of how Langfuse organizes
// data, checked against the Langfuse docs on 2026-12-21 (Python SDK v5,
// JS/TS SDK v6). Observations (typed: agent, generation, tool, retriever,
// embedding, guardrail, span, event) belong to a trace; traces can belong to
// a session; scores attach to traces or observations; prompts have versions
// and labels. This is NOT Langfuse's code or API: it shows the concepts so
// you can predict what the real tool will show.

import { makeStep } from '../trace.js';
import { buildTrace, duration, headKeep } from './tracing.js';
import { baseRun } from './traffic.js';
import { ILLUSTRATIVE_PRICES } from '../cost.js';
import { systemPrompt } from './support-agent.js';

/** Course span type → Langfuse observation type. */
export const OBSERVATION_TYPE = Object.freeze({ agent: 'agent', generation: 'generation', tool: 'tool', retrieval: 'retriever', embedding: 'embedding', guard: 'guardrail', wait: 'span' });
export const OBSERVATION_TYPES = Object.freeze(['event', 'span', 'generation', 'agent', 'tool', 'chain', 'retriever', 'evaluator', 'embedding', 'guardrail']);
export const SCORE_TYPES = Object.freeze(['NUMERIC', 'CATEGORICAL', 'BOOLEAN', 'TEXT']);

/**
 * Turn a course trace into Langfuse-style observations. Trace-level attributes (user, session,
 * tags, release, environment) are copied onto every observation, as Langfuse stores them; with
 * `propagate: false` only the root observation has them (what happens if you set them on the
 * root span only when sending raw OpenTelemetry spans).
 */
export function toObservations(trace, { userId = null, sessionId = null, tags = [], release = null, environment = 'production', propagate = true, prices = ILLUSTRATIVE_PRICES } = {}) {
  const traceAttrs = { userId, sessionId, tags, release, environment };
  const root = trace.spans[0];
  return trace.spans.map((s) => {
    const base = {
      id: s.spanId,
      traceId: trace.traceId,
      parentObservationId: s.parentId,
      type: OBSERVATION_TYPE[s.type] ?? 'span',
      name: s.name,
      startTime: new Date(s.start).toISOString(),
      endTime: new Date(s.end).toISOString(),
      latencyMs: duration(s),
      level: s.status.code === 'ERROR' ? 'ERROR' : 'DEFAULT',
      statusMessage: s.status.message ?? null,
      ...(propagate || s === root ? traceAttrs : { userId: null, sessionId: null, tags: [], release: null, environment }),
    };
    if (s.type === 'generation') {
      const inT = s.attributes['usage.input_tokens'];
      const outT = s.attributes['usage.output_tokens'];
      return { ...base, model: s.attributes.model, usage: { input: inT, output: outT, total: inT + outT }, cost: (inT * prices.inputPricePerMillion + outT * prices.outputPricePerMillion) / 1e6 };
    }
    if (s.type === 'tool') return { ...base, input: JSON.parse(s.attributes['tool.arguments']), output: JSON.parse(s.attributes['tool.result']) };
    if (s.type === 'agent') return { ...base, input: s.attributes.input, output: s.attributes.output };
    return base;
  });
}

/** What a filter on user ID finds in the observations table. */
export const observationsForUser = (obs, userId) => obs.filter((o) => o.userId === userId);

/** A trace\u2019s totals as a trace view would show them. */
export function traceSummary(obs) {
  const gens = obs.filter((o) => o.type === 'generation');
  return { observations: obs.length, generations: gens.length, inputTokens: gens.reduce((s, g) => s + g.usage.input, 0), outputTokens: gens.reduce((s, g) => s + g.usage.output, 0), cost: gens.reduce((s, g) => s + g.cost, 0), latencyMs: obs[0].latencyMs, errors: obs.filter((o) => o.level === 'ERROR').length, byType: obs.reduce((m, o) => ({ ...m, [o.type]: (m[o.type] ?? 0) + 1 }), {}) };
}

/** A score: { name, value, dataType, traceId, observationId?, comment? }. dataType is inferred if not given (Langfuse also infers it). */
export function makeScore({ name, value, dataType = null, traceId, observationId = null, comment = null }) {
  const t = dataType ?? (typeof value === 'number' ? 'NUMERIC' : typeof value === 'boolean' ? 'BOOLEAN' : 'CATEGORICAL');
  if (!SCORE_TYPES.includes(t)) throw new RangeError(`dataType must be one of ${SCORE_TYPES.join(', ')}`);
  if (!traceId) throw new TypeError('A trace or observation score needs a traceId');
  return { name, value, dataType: t, traceId, observationId, comment };
}

/**
 * A session: the traces of one conversation (three turns of Asha\u2019s chat here), with totals.
 */
export function buildSession({ llm, sessionId = 'sess-cus-asha-1', userId = 'cus-asha', turns = ['t01', 't14', 't05'], version = 'v3', prices = ILLUSTRATIVE_PRICES }) {
  let start = Date.parse('2026-12-21T10:00:00Z');
  const traces = turns.map((taskId, i) => {
    const { run } = baseRun(llm, taskId, version);
    const t = buildTrace(run, { seed: `${sessionId}:${i}`, startMs: start, userId, sessionId });
    start = t.spans[0].end + 20000;
    const obs = toObservations(t, { userId, sessionId, tags: ['support'], release: version, prices });
    return { taskId, traceId: t.traceId, input: run.message, output: run.final, summary: traceSummary(obs), observations: obs };
  });
  return { sessionId, userId, traces, cost: traces.reduce((s, t) => s + t.summary.cost, 0), tokens: traces.reduce((s, t) => s + t.summary.inputTokens + t.summary.outputTokens, 0), latencyMs: traces.reduce((s, t) => s + t.summary.latencyMs, 0) };
}

/**
 * Prompt management: versions numbered from 1, labels you assign (production, staging…), and the
 * "latest" label that always points to the newest version. Fetch rules from the docs: no label and
 * no version → the "production" version; a label nobody carries → 404, with no fallback.
 */
export function createPromptRegistry() {
  const prompts = new Map();
  const notFound = (name, what) => Object.assign(new Error(`404 Not Found: no version of "${name}" ${what}`), { status: 404 });
  return {
    create(name, text, { labels = [] } = {}) {
      const list = prompts.get(name) ?? [];
      for (const v of list) v.labels = v.labels.filter((l) => !labels.includes(l) && l !== 'latest');
      const version = list.length + 1;
      list.push({ name, version, text, labels: [...new Set([...labels, 'latest'])] });
      prompts.set(name, list);
      return { name, version, labels: list[list.length - 1].labels };
    },
    /** Move labels onto a version (a label lives on one version at a time). Used for promotion and rollback. */
    setLabels(name, version, labels) {
      const list = prompts.get(name) ?? [];
      const target = list.find((v) => v.version === version);
      if (!target) throw notFound(name, `with version ${version}`);
      for (const v of list) v.labels = v.labels.filter((l) => !labels.includes(l));
      target.labels = [...new Set([...target.labels, ...labels])];
      return { name, version, labels: target.labels };
    },
    get(name, { label = null, version = null } = {}) {
      const list = prompts.get(name) ?? [];
      if (version !== null) {
        const v = list.find((x) => x.version === version);
        if (!v) throw notFound(name, `with version ${version}`);
        return { ...v };
      }
      const want = label ?? 'production';
      const v = list.find((x) => x.labels.includes(want));
      if (!v) throw notFound(name, `has the label "${want}"`);
      return { ...v };
    },
    versions: (name) => (prompts.get(name) ?? []).map((v) => ({ version: v.version, labels: [...v.labels] })),
  };
}

/** The registry with the support agent\u2019s four prompts, v3 in production, v4 in staging. */
export function supportPromptRegistry() {
  const r = createPromptRegistry();
  r.create('support-agent', systemPrompt('v1', '{{customer}}'));
  r.create('support-agent', systemPrompt('v2', '{{customer}}'));
  r.create('support-agent', systemPrompt('v3', '{{customer}}'), { labels: ['production'] });
  r.create('support-agent', systemPrompt('v4', '{{customer}}'), { labels: ['staging'] });
  return r;
}

/** Trace-level sampling (all observations of a kept trace are kept) versus sampling each span on its own (broken trees). */
export function samplingEffect(traces, rate = 0.2) {
  const kept = traces.filter((t) => headKeep(t.traceId, rate));
  let spansKept = 0;
  let orphans = 0;
  for (const t of traces) {
    const keep = new Set(t.spans.filter((s) => headKeep(s.spanId.padStart(32, '0'), rate)).map((s) => s.spanId));
    spansKept += keep.size;
    orphans += t.spans.filter((s) => keep.has(s.spanId) && s.parentId && !keep.has(s.parentId)).length;
  }
  return { traces: traces.length, traceLevel: { traces: kept.length, spans: kept.reduce((s, t) => s + t.spans.length, 0), orphans: 0 }, perSpan: { spans: spansKept, orphans } };
}

/**
 * Background export: the SDK queues observations and sends a batch every `flushEveryMs` or when
 * `batchSize` are waiting. A short-lived job that exits at `exitAtMs` loses what is still queued,
 * unless it calls flush() (Python) / shutdown() (JS) before exiting.
 */
export function shortLivedJob({ traces = 12, everyMs = 400, flushEveryMs = 5000, batchSize = 50, spansPerTrace = 7, exitAtMs = null, flushOnExit = false }) {
  const end = exitAtMs ?? traces * everyMs;
  const created = [];
  for (let i = 0; i < traces; i++) for (let k = 0; k < spansPerTrace; k++) created.push({ trace: i, at: i * everyMs + k });
  let queue = [];
  let sent = 0;
  let nextFlush = flushEveryMs;
  for (const ev of created.filter((e) => e.at <= end)) {
    while (ev.at >= nextFlush) {
      sent += queue.length;
      queue = [];
      nextFlush += flushEveryMs;
    }
    queue.push(ev);
    if (queue.length >= batchSize) {
      sent += queue.length;
      queue = [];
    }
  }
  if (flushOnExit) {
    sent += queue.length;
    queue = [];
  }
  return { created: created.length, sent, lost: created.length - sent };
}

export const LANGFUSE_CODE = ['with langfuse.start_as_current_observation(as_type="agent", name=...):', '  generation / tool / retriever observations nest inside', '  propagate user_id, session_id, tags to every observation', 'langfuse.create_score(name, value, trace_id, data_type)', 'langfuse.get_prompt("support-agent")  # label "production"'];

export function traceLangfuse({ llm, taskId = 't14', version = 'v3', propagate = true, promote = 'none', prices = ILLUSTRATIVE_PRICES }) {
  const { run } = baseRun(llm, taskId, version);
  const t = buildTrace(run, { seed: `lf:${taskId}:${version}`, userId: run.customer, sessionId: `sess-${run.customer}-1` });
  const obs = toObservations(t, { userId: run.customer, sessionId: `sess-${run.customer}-1`, tags: ['support'], release: version, propagate, prices });
  const sum = traceSummary(obs);
  const steps = [];
  obs.forEach((o, i) =>
    steps.push(
      makeStep({
        state: { view: 'trace', observations: obs.slice(0, i + 1), current: o.id, summary: traceSummary(obs.slice(0, i + 1)), propagate },
        operation: `${o.type}: ${o.name}`,
        codeLine: i === 0 ? 1 : 2,
        highlights: [o.id],
        metrics: { observations: i + 1, 'user on this row': o.userId ?? '—' },
        explanation: `${o.type === 'generation' ? `A generation: ${o.usage.input} + ${o.usage.output} tokens, cost $${o.cost.toFixed(6)} at the prices you set.` : o.type === 'agent' ? 'The agent observation is the root: its input is the customer\u2019s message and its output the reply.' : `A ${o.type} observation (${o.latencyMs} ms).`}${propagate ? '' : o.userId ? '' : ' Its user ID is empty: it was set on the root only, so a filter on the user misses this row.'}`,
      }),
    ),
  );
  const scores = [makeScore({ name: 'user_feedback', value: 1, traceId: t.traceId, comment: 'thumbs up' }), makeScore({ name: 'tool_accuracy', value: 1, traceId: t.traceId }), makeScore({ name: 'resolved', value: true, traceId: t.traceId })];
  steps.push(makeStep({ state: { view: 'scores', observations: obs, scores, summary: sum, propagate }, operation: `${scores.length} scores attached to the trace`, codeLine: 4, metrics: { scores: scores.length }, explanation: `Scores carry a name, a value and a data type (${scores.map((s) => `${s.name}: ${s.dataType}`).join(', ')}). User feedback, automated checks and reviewers\u2019 labels all become scores you can filter and chart.` }));
  const session = buildSession({ llm, prices });
  steps.push(makeStep({ state: { view: 'session', session: { id: session.sessionId, traces: session.traces.map((x) => ({ input: x.input, output: x.output, cost: x.summary.cost, latencyMs: x.summary.latencyMs, observations: x.summary.observations })), cost: session.cost, latencyMs: session.latencyMs } }, operation: `session ${session.sessionId}: ${session.traces.length} traces`, codeLine: 3, metrics: { traces: session.traces.length, 'session cost': `$${session.cost.toFixed(5)}` }, explanation: `The same session ID on three traces groups Asha\u2019s conversation: ${session.traces.length} turns, $${session.cost.toFixed(5)} and ${(session.latencyMs / 1000).toFixed(1)} s of agent time in total.` }));
  const reg = supportPromptRegistry();
  if (promote === 'promote') reg.setLabels('support-agent', 4, ['production']);
  if (promote === 'rollback') reg.setLabels('support-agent', 2, ['production']);
  const served = reg.get('support-agent');
  let missing = null;
  try {
    reg.get('support-agent', { label: 'canary' });
  } catch (e) {
    missing = e.message;
  }
  steps.push(
    makeStep({
      state: { view: 'prompts', versions: reg.versions('support-agent'), served: served.version, missing },
      operation: `get_prompt("support-agent") → version ${served.version}`,
      codeLine: 5,
      metrics: { versions: reg.versions('support-agent').length, served: served.version },
      explanation: `With no label, the version labelled "production" is served: version ${served.version}. "latest" always marks the newest version (4). Asking for a label nobody has fails: ${missing}`,
    }),
  );
  return { steps, result: { observations: obs, summary: sum, scores, session, served: served.version } };
}
