// OpenTelemetry for LLMs (Module 16): export a trace as OTLP/JSON with the
// GenAI semantic conventions (checked against open-telemetry/
// semantic-conventions-genai v0.1.0 and opentelemetry-proto 1.12.0 on
// 2026-12-21), check an export against the rules, and show two pitfalls:
// capturing message content by default and double-counting tokens.

import { makeStep } from '../trace.js';
import { AGENT_NAME } from './support-agent.js';
import { MOCK_MODEL } from '../mock-llm/index.js';
import { duration, presetTrace } from './tracing.js';

export const SPAN_KIND = Object.freeze({ UNSPECIFIED: 0, INTERNAL: 1, SERVER: 2, CLIENT: 3, PRODUCER: 4, CONSUMER: 5 });
export const STATUS_CODE = Object.freeze({ UNSET: 0, OK: 1, ERROR: 2 });
/** Not a well-known gen_ai.provider.name value: the course\u2019s simulated model. */
export const PROVIDER = 'acme.mock';
export const SCOPE = Object.freeze({ name: 'acme-support-instrumentation', version: '1.0.0' });
/** Attributes that hold message or tool content: Opt-In in the conventions. */
export const CONTENT_ATTRIBUTES = Object.freeze(['gen_ai.input.messages', 'gen_ai.output.messages', 'gen_ai.system_instructions', 'gen_ai.tool.definitions', 'gen_ai.tool.call.arguments', 'gen_ai.tool.call.result', 'gen_ai.retrieval.query.text', 'gen_ai.retrieval.documents']);
/** Inference operation names: the spans whose token usage you sum. */
export const INFERENCE_OPERATIONS = Object.freeze(['chat', 'generate_content', 'text_completion', 'realtime_inference']);

/** OTLP AnyValue: strings, booleans, integers (as decimal strings), doubles, arrays and maps. */
export function anyValue(v) {
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { boolValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(anyValue) } };
  if (v && typeof v === 'object') return { kvlistValue: { values: Object.entries(v).map(([key, x]) => ({ key, value: anyValue(x) })) } };
  return { stringValue: String(v) };
}
/** Read an AnyValue back into a plain value. */
export function fromAnyValue(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('boolValue' in v) return v.boolValue;
  if ('intValue' in v) return Number(v.intValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(fromAnyValue);
  if ('kvlistValue' in v) return Object.fromEntries((v.kvlistValue.values ?? []).map((x) => [x.key, fromAnyValue(x.value)]));
  return null;
}
/** Attributes whose type is double in the conventions (so 0 is sent as 0.0, not as an integer). */
export const DOUBLE_ATTRIBUTES = Object.freeze(['gen_ai.request.temperature', 'gen_ai.request.top_p']);
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([key, value]) => ({ key, value: DOUBLE_ATTRIBUTES.includes(key) ? { doubleValue: Number(value) } : anyValue(value) }));
const nanos = (ms) => `${BigInt(Math.round(ms)) * 1000000n}`;

/** Map one course span to an OTel span name, kind and GenAI attributes. */
export function semconvFor(trace, s, { captureContent = false, conversationId = null } = {}) {
  const a = s.attributes;
  const conv = conversationId ? { 'gen_ai.conversation.id': conversationId } : {};
  switch (s.type) {
    case 'agent':
      return { name: `invoke_agent ${AGENT_NAME}`, kind: SPAN_KIND.INTERNAL, attributes: { 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': AGENT_NAME, ...conv, 'gen_ai.usage.input_tokens': a['usage.input_tokens'], 'gen_ai.usage.output_tokens': a['usage.output_tokens'], ...(s.status.code === 'ERROR' ? { 'error.type': 'agent_stopped' } : {}) } };
    case 'generation':
      return {
        name: `chat ${MOCK_MODEL}`,
        kind: SPAN_KIND.CLIENT,
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.provider.name': PROVIDER,
          'gen_ai.request.model': MOCK_MODEL,
          'gen_ai.request.temperature': a.temperature,
          ...conv,
          ...(s.status.code === 'ERROR' ? { 'error.type': a['error.type'] } : { 'gen_ai.response.model': MOCK_MODEL, 'gen_ai.response.id': a['response.id'], 'gen_ai.response.finish_reasons': [a['finish.reason']], 'gen_ai.usage.input_tokens': a['usage.input_tokens'], 'gen_ai.usage.output_tokens': a['usage.output_tokens'] }),
          ...(captureContent && s.status.code !== 'ERROR' && a['call.index'] === 1 ? { 'gen_ai.system_instructions': [{ type: 'text', content: trace.system }], 'gen_ai.input.messages': [{ role: 'user', parts: [{ type: 'text', content: trace.run.message }] }] } : {}),
        },
      };
    case 'tool':
      return { name: `execute_tool ${a['tool.name']}`, kind: SPAN_KIND.INTERNAL, attributes: { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': a['tool.name'], 'gen_ai.tool.call.id': a['tool.call.id'], 'gen_ai.tool.type': 'function', ...(s.status.code === 'ERROR' ? { 'error.type': 'tool_error' } : {}), ...(captureContent ? { 'gen_ai.tool.call.arguments': JSON.parse(a['tool.arguments']), 'gen_ai.tool.call.result': JSON.parse(a['tool.result']) } : {}) } };
    case 'embedding':
      return { name: 'embeddings acme-embed-1', kind: SPAN_KIND.CLIENT, attributes: { 'gen_ai.operation.name': 'embeddings', 'gen_ai.provider.name': PROVIDER, 'gen_ai.request.model': 'acme-embed-1' } };
    case 'retrieval':
      return { name: 'retrieval', kind: SPAN_KIND.INTERNAL, attributes: { 'gen_ai.operation.name': 'retrieval', 'gen_ai.retrieval.top_k': a['retrieval.top_k'], ...(captureContent ? { 'gen_ai.retrieval.query.text': trace.spans.find((x) => x.parentId === s.parentId && x.type === 'embedding')?.attributes['query.text'] } : {}) } };
    default:
      return { name: s.name, kind: SPAN_KIND.INTERNAL, attributes: s.type === 'guard' ? { 'acme.guard.result': a['guard.result'] } : { 'acme.retry.wait_ms': a['retry.wait_ms'] } };
  }
}

/** Export a trace as an OTLP/JSON request body (POST to …/v1/traces). */
export function toOtlp(trace, { serviceName = 'acme-support', captureContent = false, conversationId = null } = {}) {
  return {
    resourceSpans: [
      {
        resource: { attributes: attrs({ 'service.name': serviceName, 'service.version': trace.run.version }) },
        scopeSpans: [
          {
            scope: { ...SCOPE },
            spans: trace.spans.map((s) => {
              const m = semconvFor(trace, s, { captureContent, conversationId });
              return {
                traceId: trace.traceId,
                spanId: s.spanId,
                ...(s.parentId ? { parentSpanId: s.parentId } : {}),
                name: m.name,
                kind: m.kind,
                startTimeUnixNano: nanos(s.start),
                endTimeUnixNano: nanos(s.end),
                attributes: attrs(m.attributes),
                ...(s.events.length ? { events: s.events.map((e) => ({ name: e.name, timeUnixNano: nanos(e.at), attributes: attrs(e.attributes) })) } : {}),
                status: s.status.code === 'ERROR' ? { code: STATUS_CODE.ERROR, message: s.status.message } : { code: STATUS_CODE.UNSET },
              };
            }),
          },
        ],
      },
    ],
  };
}

/** Flatten an OTLP body into plain spans { traceId, spanId, parentSpanId, name, kind, start, end, attributes }. */
export function readOtlp(body) {
  return body.resourceSpans.flatMap((rs) => {
    const resource = Object.fromEntries((rs.resource?.attributes ?? []).map((x) => [x.key, fromAnyValue(x.value)]));
    return rs.scopeSpans.flatMap((ss) => ss.spans.map((sp) => ({ ...sp, resource, start: Number(BigInt(sp.startTimeUnixNano) / 1000000n), end: Number(BigInt(sp.endTimeUnixNano) / 1000000n), attributes: Object.fromEntries((sp.attributes ?? []).map((x) => [x.key, fromAnyValue(x.value)])) })));
  });
}

/** Check an OTLP body against the encoding rules and the GenAI conventions used here. Returns a list of problems. */
export function checkOtlp(body, { contentAllowed = false } = {}) {
  const issues = [];
  for (const sp of body.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans))) {
    const where = sp.name ?? '(no name)';
    if (!/^[0-9a-fA-F]{32}$/.test(sp.traceId ?? '')) issues.push(`${where}: traceId must be 32 hex characters`);
    if (!/^[0-9a-fA-F]{16}$/.test(sp.spanId ?? '')) issues.push(`${where}: spanId must be 16 hex characters`);
    if (!Number.isInteger(sp.kind)) issues.push(`${where}: kind must be an integer (e.g. 3 for CLIENT), not "${sp.kind}"`);
    if (sp.status && !Number.isInteger(sp.status.code)) issues.push(`${where}: status.code must be an integer`);
    if (typeof sp.startTimeUnixNano !== 'string' || !/^\d+$/.test(sp.startTimeUnixNano)) issues.push(`${where}: startTimeUnixNano must be a decimal string of nanoseconds`);
    const a = Object.fromEntries((sp.attributes ?? []).map((x) => [x.key, x.value]));
    const v = (k) => (a[k] ? fromAnyValue(a[k]) : undefined);
    const op = v('gen_ai.operation.name');
    if ('gen_ai.system' in a) issues.push(`${where}: gen_ai.system is the old name; use gen_ai.provider.name`);
    if (op === 'chat') {
      if (!v('gen_ai.provider.name')) issues.push(`${where}: gen_ai.provider.name is required on inference spans`);
      if (sp.name !== `chat ${v('gen_ai.request.model')}`) issues.push(`${where}: name should be "{gen_ai.operation.name} {gen_ai.request.model}"`);
      if (sp.kind !== SPAN_KIND.CLIENT) issues.push(`${where}: inference spans should be CLIENT (3)`);
    }
    if (op === 'execute_tool') {
      if (!v('gen_ai.tool.name')) issues.push(`${where}: gen_ai.tool.name is required on execute_tool spans`);
      else if (sp.name !== `execute_tool ${v('gen_ai.tool.name')}`) issues.push(`${where}: name should be "execute_tool {gen_ai.tool.name}"`);
    }
    if (op === 'invoke_agent' && sp.name !== `invoke_agent ${v('gen_ai.agent.name')}`) issues.push(`${where}: name should be "invoke_agent {gen_ai.agent.name}"`);
    if (!contentAllowed) for (const k of CONTENT_ATTRIBUTES) if (k in a) issues.push(`${where}: ${k} holds content; record it only when content capture is switched on`);
  }
  return issues;
}

/** A careless hand-written export with typical mistakes (enum names, short IDs, old attribute names, content on by default, millisecond times). */
export function carelessExport(trace) {
  return {
    resourceSpans: [
      {
        resource: { attributes: attrs({ 'service.name': 'acme-support' }) },
        scopeSpans: [
          {
            scope: { ...SCOPE },
            spans: trace.spans.map((s, i) => ({
              traceId: trace.traceId.slice(0, 16),
              spanId: s.spanId,
              ...(s.parentId ? { parentSpanId: s.parentId } : {}),
              name: s.type === 'generation' ? 'llm call' : s.name,
              kind: s.type === 'generation' ? 'CLIENT' : 'INTERNAL',
              startTimeUnixNano: s.start,
              endTimeUnixNano: s.end,
              attributes: attrs(s.type === 'generation' ? { 'gen_ai.operation.name': 'chat', 'gen_ai.system': 'acme.mock', 'gen_ai.request.model': MOCK_MODEL, 'gen_ai.input.messages': i === 1 ? trace.run.message : undefined } : {}),
              status: { code: s.status.code },
            })),
          },
        ],
      },
    ],
  };
}

/** Sum gen_ai.usage.input_tokens over spans: all spans (wrong: the agent span repeats its children\u2019s usage) or inference spans only. */
export function sumInputTokens(spans, { inferenceOnly = true } = {}) {
  return spans.filter((s) => !inferenceOnly || INFERENCE_OPERATIONS.includes(s.attributes['gen_ai.operation.name'])).reduce((t, s) => t + (s.attributes['gen_ai.usage.input_tokens'] ?? 0), 0);
}

/** W3C traceparent header for a span: version 00, trace ID, parent (span) ID, flags (01 = sampled). */
export const traceparent = (traceId, spanId, sampled = true) => `00-${traceId.toLowerCase()}-${spanId.toLowerCase()}-${sampled ? '01' : '00'}`;

export const OTEL_CODE = ['tracer = trace.getTracer("acme-support")', 'span name: "{operation} {model}" e.g. chat mock-llm-1', 'attributes: gen_ai.operation.name, gen_ai.provider.name, usage', 'content (messages, arguments) only if you opt in', 'export OTLP → POST …/v1/traces (any backend)'];

export function traceOtel({ llm, preset = 'normal', captureContent = false, careless = false }) {
  const t = presetTrace(llm, preset);
  const body = careless ? carelessExport(t) : toOtlp(t, { captureContent, conversationId: `sess-${t.run.customer}-1` });
  const spans = body.resourceSpans[0].scopeSpans[0].spans;
  const issues = checkOtlp(body, { contentAllowed: captureContent });
  const steps = spans.map((sp, i) => {
    const mine = checkOtlp({ resourceSpans: [{ resource: {}, scopeSpans: [{ scope: SCOPE, spans: [sp] }] }] }, { contentAllowed: captureContent });
    const src = t.spans[i];
    return makeStep({
      state: { span: sp, index: i, total: spans.length, issues: mine, names: spans.map((x) => x.name), source: { name: src.name, type: src.type, ms: duration(src) }, captureContent, careless },
      operation: `${sp.name}${mine.length ? ` ✗ ${mine.length} problem(s)` : ' ✓'}`,
      codeLine: src.type === 'generation' ? 2 : src.type === 'agent' ? 1 : 3,
      highlights: [i],
      metrics: { attributes: (sp.attributes ?? []).length, kind: sp.kind, problems: mine.length },
      explanation: mine.length ? `Problems: ${mine.map((x) => x.replace(`${sp.name}: `, '')).join('; ')}.` : `${sp.name}: kind ${sp.kind}, ${(sp.attributes ?? []).length} attributes${captureContent && (sp.attributes ?? []).some((x) => CONTENT_ATTRIBUTES.includes(x.key)) ? ', including content you opted in to' : ''}.`,
    });
  });
  const plain = readOtlp(careless ? toOtlp(t) : body);
  steps.push(
    makeStep({
      state: { final: true, issues, json: JSON.stringify(body, null, 1).length, sample: spans.find((x) => /^chat /.test(x.name)) ?? spans[1], total: spans.length, tokensAll: sumInputTokens(plain, { inferenceOnly: false }), tokensInference: sumInputTokens(plain), header: traceparent(t.traceId, t.spans[0].spanId), captureContent, careless },
      operation: `${spans.length} spans exported${issues.length ? `, ${issues.length} problem(s)` : ', no problems'}`,
      codeLine: 5,
      metrics: { spans: spans.length, problems: issues.length, 'JSON characters': JSON.stringify(body).length },
      explanation: `${issues.length ? `The checker found ${issues.length} problem(s).` : 'The export follows the encoding rules and the GenAI conventions checked here.'} Summing gen_ai.usage.input_tokens over every span gives ${sumInputTokens(plain, { inferenceOnly: false })}; over the chat spans only, ${sumInputTokens(plain)}: the agent span repeats its children\u2019s total.`,
    }),
  );
  return { steps, result: { body, issues } };
}
