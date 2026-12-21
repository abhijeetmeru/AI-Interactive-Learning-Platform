// Lesson #91 — OpenTelemetry for LLMs.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { presetTrace } from '../../engine/agent-ops/tracing.js';
import { toOtlp, checkOtlp, carelessExport, readOtlp, sumInputTokens, traceparent, anyValue } from '../../engine/agent-ops/otel.js';

const trace = async (k = 'help') => presetTrace((await opsSetup()).llm, k);
const spansOf = (body) => body.resourceSpans[0].scopeSpans[0].spans;
const keys = (sp) => sp.attributes.map((a) => a.key);

export default {
  id: 'opentelemetry-llms',
  topic: 91,
  title: 'OpenTelemetry for LLMs',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 30,
  summary: 'OpenTelemetry is the open standard for recording traces, metrics and logs, and its GenAI semantic conventions say how to name the spans and attributes of model calls, tool calls and agents, so any compatible tool can read an AI app\u2019s traces. This lesson exports Acme\u2019s support traces as OTLP/JSON following the conventions and checks them: a careless hand-written export broke the rules 60 times in one 11-span trace, recording message content needs an explicit opt-in, and summing token counts over every span doubled the true total.',
  objectives: [
    'Explain OpenTelemetry\u2019s pieces: the API, the SDK, exporters, OTLP and the collector, and what semantic conventions add.',
    'Name and describe model, tool and agent spans with the GenAI conventions (operation name, provider, model, token usage, errors).',
    'Avoid the common mistakes: wrong encodings, content captured by default, double-counted tokens.',
  ],
  prerequisites: ['tracing', 'langfuse'],
  related: ['p95-latency', 'cost-per-request', 'pii-redaction', 'audit-logging', 'user-feedback-loops'],
  keyTerms: [
    { term: 'OpenTelemetry', definition: 'An open-source, vendor-neutral standard and set of libraries for producing traces, metrics and logs and sending them to any compatible backend.' },
    { term: 'OTLP', definition: 'The OpenTelemetry Protocol: how telemetry is sent to a backend, over gRPC or HTTP, as protobuf or JSON.' },
    { term: 'semantic conventions', definition: 'Agreed names and meanings for spans and attributes (for example gen_ai.usage.input_tokens), so different tools understand the same data.' },
    { term: 'span kind', definition: 'Whether a span is a call to another service (CLIENT), handles a request (SERVER) or is internal work (INTERNAL), among others.' },
    { term: 'collector', definition: 'A separate OpenTelemetry service that receives telemetry, processes it (batching, filtering, sampling, redaction) and forwards it to one or more backends.' },
  ],
  checked: [
    { subject: 'GenAI semantic conventions moved from open-telemetry/semantic-conventions (deprecated there in v1.42.0) to open-telemetry/semantic-conventions-genai; first standalone release v0.1.0, depends on semantic-conventions v1.45.0; status Development', version: 'semantic-conventions-genai v0.1.0 (tag); semantic-conventions v1.46.0', date: '2026-12-21', source: 'https://github.com/open-telemetry/semantic-conventions-genai (README, CHANGELOG, docs/README.md) and the semantic-conventions CHANGELOG' },
    { subject: 'Inference span gen_ai.client.inference: name "{gen_ai.operation.name} {gen_ai.request.model}", kind CLIENT; required gen_ai.operation.name and gen_ai.provider.name; error.type on failure; gen_ai.usage.input_tokens / output_tokens; message content attributes Opt-In', version: 'semantic-conventions-genai main (v0.1.0)', date: '2026-12-21', source: 'docs/gen-ai/registry/spans/gen_ai.client.inference.md' },
    { subject: 'execute_tool spans ("execute_tool {gen_ai.tool.name}", INTERNAL, gen_ai.tool.name required, arguments and result Opt-In); invoke_agent internal spans ("invoke_agent {gen_ai.agent.name}", INTERNAL); retrieval spans', version: 'semantic-conventions-genai main (v0.1.0)', date: '2026-12-21', source: 'docs/gen-ai/registry/spans/gen_ai.execute_tool.md, gen_ai.invoke_agent.internal.md, gen_ai.retrieval.md' },
    { subject: 'Content capture: do not record instructions, inputs or outputs by default; opt in, or store externally and record references. Token aggregation: do not sum gen_ai.usage.* over all spans; filter by operation name; prefer metrics (unaffected by sampling)', version: 'semantic-conventions-genai main (v0.1.0)', date: '2026-12-21', source: 'docs/README.md' },
    { subject: 'OTLP JSON encoding: hex traceId (16 bytes) and spanId (8 bytes), integer enums, lowerCamelCase keys, 64-bit integers and timestamps as decimal strings; HTTP port 4318 path /v1/traces, gRPC 4317; span kind and status code values', version: 'opentelemetry-proto 1.12.0 (2026-12-04)', date: '2026-12-21', source: 'https://github.com/open-telemetry/opentelemetry-proto (docs/specification.md, examples/trace.json, trace.proto)' },
    { subject: 'API usage: JS trace.getTracer, tracer.startActiveSpan(name, options, fn), span.setAttribute, setStatus, recordException, span.end; Python trace.get_tracer, start_as_current_span(name, kind=...), set_attribute, set_status, record_exception; the JS API enum SpanKind has CLIENT = 2 while OTLP encodes CLIENT as 3', version: '@opentelemetry/api 1.10.0 (2026-10-20); opentelemetry-api 1.46.2 (2026-12-17)', date: '2026-12-21', source: 'opentelemetry.io language instrumentation pages (github.com/open-telemetry/opentelemetry.io) and the published packages' },
    { subject: 'W3C Trace Context traceparent header: version-traceid-parentid-flags', version: 'w3c/trace-context main', date: '2026-12-21', source: 'https://github.com/w3c/trace-context (spec/20-http_request_header_format.md); w3.org was not reachable from the course\u2019s environment' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A shared standard for recording traces, so any monitoring tool can read your AI app\u2019s traces.' },
      { type: 'p', text: 'Shipping containers have standard sizes, so any ship, crane or truck can carry any container. Before them, every port packed cargo its own way. OpenTelemetry is the container standard for telemetry; the GenAI conventions are the labels that say "this container holds a model call".' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[OpenTelemetry]] defines an API you call in your code (start a span, set an attribute), SDKs that implement it (sampling, batching), exporters that send data using [[OTLP]], and an optional [[collector]] that receives, processes and forwards it. Because the format is standard, you can send the same traces to Langfuse, to a general monitoring tool, or to both, and change backends without changing your code.' },
      {
        type: 'flow',
        steps: [
          { label: 'Your code', detail: 'OpenTelemetry API: spans, attributes' },
          { label: 'SDK', detail: 'sampling, batching' },
          { label: 'Exporter', detail: 'OTLP over HTTP or gRPC' },
          { label: 'Collector (optional)', detail: 'filter, redact, fan out' },
          { label: 'Backends', detail: 'Langfuse, a metrics tool, …' },
        ],
      },
      { type: 'p', text: 'A standard format is not enough: two apps could call the token count "tokens_in" and "promptTokens". [[semantic conventions|Semantic conventions]] fix the names. The GenAI conventions cover model calls (inference), embeddings, tool execution, agents, retrieval and more. They now live in their own repository (first release v0.1.0) and are marked **Development**: names can still change, so check them for the version you use.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The traces come from the course\u2019s scripted agent; the export and the checks are real code following the conventions and OTLP rules listed under "checked against". "acme.mock" is the course\u2019s made-up provider name, not a registered value.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**No lock-in.** Instrument once; send to any backend that speaks OTLP.',
          '**Tools understand your data.** A backend that knows gen_ai.usage.input_tokens can chart cost per model without configuration.',
          '**One trace across services and libraries.** Model client libraries, frameworks and your own code add spans to the same trace.',
          '**Shared rules for sensitive content.** The conventions keep message content out of telemetry unless you opt in.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Following the GenAI conventions, what should the span for a chat request to model "mock-llm-1" be called?',
        checkId: 'names',
        options: [
          { text: '"chat mock-llm-1"', correct: true, explain: 'The rule is "{gen_ai.operation.name} {gen_ai.request.model}".' },
          { text: '"llm call"', explain: 'A free-form name; tools cannot tell what it is.' },
          { text: '"POST /v1/chat"', explain: 'That describes the HTTP request, not the AI operation.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. GenAI spans and their attributes.** The "order plus warranty" trace exports as 11 spans:' },
      {
        type: 'table',
        caption: 'Span names, kinds and main attributes (GenAI conventions v0.1.0).',
        head: ['Span name', 'Kind', 'Main attributes'],
        rows: [
          ['invoke_agent acme-support', 'INTERNAL', 'gen_ai.operation.name = invoke_agent, gen_ai.agent.name'],
          ['chat mock-llm-1 (× 4)', 'CLIENT', 'gen_ai.operation.name = chat, gen_ai.provider.name, gen_ai.request.model, gen_ai.usage.input_tokens / output_tokens, gen_ai.response.finish_reasons'],
          ['execute_tool get_order (and others)', 'INTERNAL', 'gen_ai.operation.name = execute_tool, gen_ai.tool.name, gen_ai.tool.call.id'],
          ['embeddings acme-embed-1', 'CLIENT', 'gen_ai.operation.name = embeddings'],
          ['retrieval', 'INTERNAL', 'gen_ai.operation.name = retrieval'],
          ['guard input', 'INTERNAL', 'your own attributes (the conventions do not cover it)'],
        ],
      },
      { type: 'p', text: 'Required on a chat span: gen_ai.operation.name and gen_ai.provider.name (the older name gen_ai.system is gone). A failed call gets status ERROR and error.type (here "429"); a failed tool call the same ("tool_error").' },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only sketch with the OpenTelemetry API (@opentelemetry/api 1.10.0); attribute names from the GenAI conventions v0.1.0',
        code: `import { trace, SpanKind, SpanStatusCode } from "@opentelemetry/api";

const tracer = trace.getTracer("acme-support", "1.0.0");

export async function chat(messages) {
  return tracer.startActiveSpan("chat mock-llm-1", { kind: SpanKind.CLIENT }, async (span) => {
    span.setAttribute("gen_ai.operation.name", "chat");
    span.setAttribute("gen_ai.provider.name", "acme.mock");
    span.setAttribute("gen_ai.request.model", "mock-llm-1");
    try {
      const res = await callModel(messages);
      span.setAttribute("gen_ai.usage.input_tokens", res.usage.input_tokens);
      span.setAttribute("gen_ai.usage.output_tokens", res.usage.output_tokens);
      return res;
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.setAttribute("error.type", String(err.status ?? "error"));
      throw err;
    } finally {
      span.end();
    }
  });
}`,
        notes: [
          { line: 6, text: 'Span name "{operation} {model}"; inference spans are CLIENT spans.' },
          { line: 12, text: 'Token counts as attributes: the backend can compute cost per span.' },
          { line: 16, text: 'Errors: an exception event, status ERROR and a low-cardinality error.type.' },
          { line: 21, text: 'Always end the span, or it is never exported.' },
        ],
      },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (opentelemetry-api 1.46.2); attribute names from the GenAI conventions v0.1.0',
        code: `from opentelemetry import trace
from opentelemetry.trace import SpanKind

tracer = trace.get_tracer("acme-support")

with tracer.start_as_current_span("execute_tool get_order", kind=SpanKind.INTERNAL) as span:
    span.set_attribute("gen_ai.operation.name", "execute_tool")
    span.set_attribute("gen_ai.tool.name", "get_order")
    result = get_order(order_id)`,
      },
      { type: 'p', text: '**2. On the wire: OTLP/JSON.** The exporter sends a body of resourceSpans → scopeSpans → spans. The rules that hand-written exports usually break: trace IDs are 32 hex characters and span IDs 16; enums (kind, status code) are integers, never names; times are nanoseconds written as decimal strings; integer attribute values are strings too ({"intValue": "2611"}). The careless export in the visualization broke these 44 times in 11 spans, plus 16 convention problems (old attribute name, missing provider, free-form span names, wrong kind): 60 in all. One trap: the JavaScript API\u2019s SpanKind enum numbers CLIENT as 2, while OTLP encodes CLIENT as 3. Let the SDK\u2019s exporter do the conversion.' },
      { type: 'p', text: '**3. Content is opt-in.** Prompts, messages, tool arguments and results may hold personal data and can be large, so the conventions say instrumentations should not record them by default. Switched on, the same trace gains 9 content attributes (system instructions, input messages, tool arguments and results, the retrieval query) and grows from 7,551 to 10,423 characters of JSON. The conventions describe a third option for production: store content elsewhere with its own access rules and record only a reference on the span.' },
      {
        type: 'worked',
        title: 'Counting tokens once',
        checkId: 'tokens',
        steps: [
          { text: 'Sum gen_ai.usage.input_tokens over every span', value: '5,222' },
          { text: 'The invoke_agent span also reports the agent\u2019s total', value: '2,611 of those' },
          { text: 'Sum over chat spans only (filter by gen_ai.operation.name)', value: '2,611' },
        ],
        result: 'Summing everything doubled the count. The conventions warn about this: filter inference spans by operation name, or use the token metrics, which sampling does not affect.',
      },
      { type: 'p', text: '**4. Across services.** When the agent calls another service over HTTP, the trace continues through a header: traceparent = 00-{32-hex trace ID}-{16-hex parent span ID}-{flags}, with flags 01 meaning "sampled". Each service adds its spans to the same trace.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Most teams do not write these spans by hand: instrumentation libraries for model clients and agent frameworks emit them, and you add spans for your own tools. Because the GenAI conventions are still in development, libraries may emit older or newer attribute names; check which version a library follows, and expect renames (v0.1.0 renamed several attributes and metrics). Point OTEL_EXPORTER_OTLP_ENDPOINT at a collector or a backend: Langfuse, for example, documents an endpoint at /api/public/otel that accepts OTLP over HTTP (JSON or protobuf), not gRPC.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the export span by span. Switch content capture on and the careless exporter, and watch the checker.' },
      { type: 'viz', id: 'opentelemetry-llms' },
    ],
    code: [
      { type: 'p', text: '`ai.toOtlp(trace, { captureContent, conversationId })` exports, `ai.checkOtlp(body, { contentAllowed })` checks, `ai.readOtlp(body)` reads it back into plain spans, `ai.carelessExport(trace)` makes the bad example, `ai.sumInputTokens(spans, { inferenceOnly })` counts and `ai.traceparent(traceId, spanId)` builds the header.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'otel-export',
            title: 'Export and check',
            description: 'One chat span as OTLP/JSON, and the checker on three exports.',
            code: `const t = ai.presetTrace('help');
const body = ai.toOtlp(t);
console.log(JSON.stringify(body.resourceSpans[0].scopeSpans[0].spans[2], null, 1));
console.log('good:', ai.checkOtlp(body).length, '| content on:', ai.checkOtlp(ai.toOtlp(t, { captureContent: true })).length, '| careless:', ai.checkOtlp(ai.carelessExport(t)).length);
`,
          },
          {
            id: 'otel-tokens',
            title: 'Count tokens once',
            description: 'Every span versus chat spans only.',
            code: `const spans = ai.readOtlp(ai.toOtlp(ai.presetTrace('help')));
console.log('all spans', ai.sumInputTokens(spans, { inferenceOnly: false }), '| chat spans', ai.sumInputTokens(spans));
for (const s of spans) console.log(s.name, s.attributes['gen_ai.usage.input_tokens'] ?? '');
`,
          },
          {
            id: 'otel-careless',
            title: 'What the careless export gets wrong',
            description: 'Problems grouped by kind.',
            code: `const issues = ai.checkOtlp(ai.carelessExport(ai.presetTrace('help')));
const byKind = {};
for (const i of issues) { const k = i.split(': ').slice(1).join(': '); byKind[k] = (byKind[k] ?? 0) + 1; }
console.log(byKind);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Benefit', 'Cost'],
        rows: [
          ['OpenTelemetry + GenAI conventions', 'Portable, understood by many tools', 'Conventions still changing; versions to track'],
          ['A vendor\u2019s own SDK', 'Richer features in that tool', 'Tied to it (many are now built on OpenTelemetry anyway)'],
          ['Exporting straight to a backend', 'Simple', 'Retries, filtering and redaction happen in your app'],
          ['Through a collector', 'Redact, sample, fan out in one place', 'One more service to run'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Hand-writing OTLP.** Enum names, short IDs and millisecond times are rejected or misread.',
          '**Free-form span names.** "llm call" tells a tool nothing; use "{operation} {model}".',
          '**Recording messages by default.** The conventions make content opt-in.',
          '**Summing gen_ai.usage.* over all spans.** Agent and inference spans report the same tokens.',
          '**Assuming the conventions are frozen.** They are in Development; pin and check versions.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'OpenTelemetry standardizes how telemetry is produced and sent (OTLP); semantic conventions standardize names.',
          'GenAI spans: "chat {model}" (CLIENT), "execute_tool {tool}" and "invoke_agent {agent}" (INTERNAL), with gen_ai.* attributes.',
          'OTLP/JSON: hex IDs, integer enums, nanosecond strings; let the exporter build it.',
          'Message content is opt-in; summing tokens over every span doubled the count (5,222 vs 2,611).',
          'The GenAI conventions (v0.1.0) are in Development: check versions.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'otel-easy-name',
      type: 'predict',
      difficulty: 'easy',
      title: 'Name the tool span',
      task: 'What should the span for running the tool track_shipment be called?',
      expected: 'A span name.',
      verify: async () => spansOf(toOtlp(await trace())).find((s) => s.name.includes('track_shipment')).name,
      options: [
        { text: 'execute_tool track_shipment', correct: true, why: '"{gen_ai.operation.name} {gen_ai.tool.name}".' },
        { text: 'track_shipment', why: 'Missing the operation; tools could not group tool spans.' },
        { text: 'chat track_shipment', why: 'chat is for model calls.' },
      ],
      hints: ['Operation name, then the tool\u2019s name.'],
      solution: { explanation: 'Tool spans are INTERNAL and must carry gen_ai.tool.name.' },
    },
    {
      id: 'otel-easy-tokens',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Double counting',
      task: 'Summing gen_ai.usage.input_tokens over every span gives 5,222; over the chat spans only, 2,611. How many times too large is the first number?',
      expected: 'A ratio.',
      answer: 2,
      tolerance: 0,
      verify: async () => {
        const s = readOtlp(toOtlp(await trace()));
        return sumInputTokens(s, { inferenceOnly: false }) / sumInputTokens(s);
      },
      hints: ['5,222 ÷ 2,611.'],
      solution: { explanation: 'Exactly **2**: the agent span repeats the sum of its chat spans.' },
    },
    {
      id: 'otel-medium-kind',
      type: 'predict',
      difficulty: 'medium',
      title: 'A kind that is off by one',
      task: 'A hand-written exporter copies the JavaScript API\u2019s SpanKind.CLIENT (2) into the OTLP JSON "kind" field. How will the backend read a chat span?',
      expected: 'The kind the backend sees.',
      verify: async () => (spansOf(toOtlp(await trace())).find((s) => s.name.startsWith('chat')).kind === 3 ? 'As a SERVER span (OTLP 2 = SERVER; CLIENT is 3)' : 'As a CLIENT span'),
      options: [
        { text: 'As a SERVER span (OTLP 2 = SERVER; CLIENT is 3)', correct: true, why: 'The API enum and the protocol enum are numbered differently.' },
        { text: 'As a CLIENT span', why: 'Only if the number is converted.' },
        { text: 'It rejects the span', why: '2 is a valid OTLP kind, just the wrong one.' },
      ],
      hints: ['OTLP: INTERNAL 1, SERVER 2, CLIENT 3.'],
      solution: { explanation: 'A quiet, wrong-but-valid value. Use the SDK\u2019s exporter rather than building OTLP yourself.' },
    },
    {
      id: 'otel-medium-content',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What opting in adds',
      task: 'With content capture switched on, how many content attributes does the "order plus warranty" trace gain (system instructions, input messages, tool arguments and results, the retrieval query)?',
      expected: 'A count.',
      answer: 9,
      tolerance: 0,
      verify: async () => checkOtlp(toOtlp(await trace(), { captureContent: true })).length,
      hints: ['3 tools × 2 + 2 on the first chat span + 1 on retrieval.'],
      solution: { explanation: '**9**: 6 tool arguments and results, the system instructions and input messages on the first chat span, and the retrieval query. Each can carry customer data.' },
    },
    {
      id: 'otel-medium-collector',
      type: 'design',
      difficulty: 'medium',
      title: 'Where to remove phone numbers',
      task: 'Several services send traces with content capture on, and phone numbers must never reach the backend. Where should the redaction happen?',
      expected: 'One place.',
      options: [
        { text: 'In a collector that every service exports to, before forwarding', correct: true, why: 'One rule in one place, applied to all services, before data leaves your network.' },
        { text: 'In the backend\u2019s user interface', why: 'The data is already stored there.' },
        { text: 'Trust each team to remember', why: 'One forgotten service leaks.' },
      ],
      hints: ['Which component sees everything before the backend?'],
      solution: { explanation: 'Better still: do not capture content you do not need ([PII Redaction](#/lesson/pii-redaction)).' },
    },
    {
      id: 'otel-fix-anyvalue',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'OTLP attribute values',
      task: '`toAttr(key, value)` should return an OTLP attribute `{ key, value }`: strings → { stringValue }, booleans → { boolValue }, integers → { intValue: decimal string }, other numbers → { doubleValue }. It sends integers as numbers and booleans as strings. Fix it.',
      expected: 'toAttr("gen_ai.usage.input_tokens", 2611).value → { intValue: "2611" }.',
      starter: `function toAttr(key, value) {
  if (typeof value === 'number') return { key, value: { intValue: value } };
  return { key, value: { stringValue: String(value) } };
}

console.log(toAttr('gen_ai.usage.input_tokens', 2611), toAttr('gen_ai.request.stream', true));
`,
      checkCode: `ai.checkEqual('integer', toAttr('n', 2611).value, { intValue: '2611' });
ai.checkEqual('boolean', toAttr('b', true).value, { boolValue: true });
ai.checkEqual('double', toAttr('t', 0.7).value, { doubleValue: 0.7 });
ai.checkEqual('string', toAttr('s', 'chat').value, { stringValue: 'chat' });
ai.checkEqual('agrees with the course', toAttr('n', 7).value, ai.anyValue(7));`,
      hints: ['`Number.isInteger(value)` separates integers from doubles.', '64-bit integers are written as decimal strings in OTLP JSON.'],
      solution: {
        code: `function toAttr(key, value) {
  if (typeof value === 'boolean') return { key, value: { boolValue: value } };
  if (typeof value === 'number') return { key, value: Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value } };
  return { key, value: { stringValue: String(value) } };
}

console.log(toAttr('gen_ai.usage.input_tokens', 2611), toAttr('gen_ai.request.stream', true));
`,
        explanation: 'OTLP JSON follows the protobuf JSON mapping: int64 values travel as strings so no precision is lost. Note one more trap: in JavaScript 0.0 is an integer, so a double attribute such as temperature = 0 needs to be sent as a double on purpose (the course\u2019s exporter does).',
      },
    },
    {
      id: 'otel-build-check',
      type: 'build',
      difficulty: 'hard',
      title: 'Check chat spans',
      task: 'Write `chatProblems(body)` returning a list of problems for the chat spans of an OTLP body (spans whose gen_ai.operation.name is "chat"): "missing provider" if gen_ai.provider.name is absent, "bad name" if the name is not "chat " + gen_ai.request.model, "bad kind" if kind is not 3. Read attributes with `ai.fromAnyValue`.',
      expected: 'The good export: []. The careless one: 12 problems (4 chat spans × 3).',
      starter: `function chatProblems(body) {
  return [];
}

const t = ai.presetTrace('help');
console.log(chatProblems(ai.toOtlp(t)).length, chatProblems(ai.carelessExport(t)).length);
`,
      checkCode: `ai.checkEqual('good export', chatProblems(ai.toOtlp(t)), []);
ai.checkEqual('careless export', chatProblems(ai.carelessExport(t)).length, 12);
ai.check('finds the missing provider', chatProblems(ai.carelessExport(t)).some((p) => p.includes('missing provider')));`,
      hints: ['Spans are in body.resourceSpans[0].scopeSpans[0].spans.', 'Turn the attribute list into an object: Object.fromEntries(sp.attributes.map((a) => [a.key, ai.fromAnyValue(a.value)])).'],
      solution: {
        code: `function chatProblems(body) {
  const out = [];
  for (const sp of body.resourceSpans[0].scopeSpans[0].spans) {
    const a = Object.fromEntries((sp.attributes ?? []).map((x) => [x.key, ai.fromAnyValue(x.value)]));
    if (a['gen_ai.operation.name'] !== 'chat') continue;
    if (!a['gen_ai.provider.name']) out.push(sp.spanId + ': missing provider');
    if (sp.name !== 'chat ' + a['gen_ai.request.model']) out.push(sp.spanId + ': bad name');
    if (sp.kind !== 3) out.push(sp.spanId + ': bad kind');
  }
  return out;
}

const t = ai.presetTrace('help');
console.log(chatProblems(ai.toOtlp(t)).length, chatProblems(ai.carelessExport(t)).length);
`,
        explanation: 'A small check like this in CI catches instrumentation drift (a library update that renames attributes) before your dashboards go blank.',
      },
    },
  ],

  quiz: [
    {
      question: 'What do the GenAI semantic conventions add on top of OpenTelemetry?',
      options: [
        { text: 'Agreed span names and attribute names for model calls, tools and agents', correct: true, explain: 'So any tool understands gen_ai.usage.input_tokens.' },
        { text: 'A new protocol for sending traces', explain: 'OTLP already exists.' },
        { text: 'A hosted backend', explain: 'OpenTelemetry has no backend of its own.' },
      ],
    },
    {
      question: 'Which attributes should not be recorded unless you opt in?',
      options: [
        { text: 'Messages, system instructions, tool arguments and results', correct: true, explain: 'They may hold personal data and be large.' },
        { text: 'Token counts', explain: 'Recommended attributes.' },
        { text: 'The model name', explain: 'Recommended; needed for the span name.' },
      ],
    },
    {
      question: 'How do you total a trace\u2019s input tokens correctly?',
      options: [
        { text: 'Sum gen_ai.usage.input_tokens over inference spans only (or use the token metrics)', correct: true, explain: 'Agent spans can repeat their children\u2019s totals.' },
        { text: 'Sum over every span', explain: 'Gave 5,222 for 2,611 tokens.' },
        { text: 'Take the largest value', explain: 'Only works by accident.' },
      ],
    },
    {
      question: 'The GenAI conventions are marked Development. What does that mean for you?',
      options: [
        { text: 'Names can still change: check which version your libraries follow and expect renames', correct: true, explain: 'v0.1.0 renamed several attributes and metrics.' },
        { text: 'Do not use them', explain: 'They are widely used; just track versions.' },
        { text: 'They only work with one vendor', explain: 'They are vendor-neutral.' },
      ],
    },
  ],

  checks: [
    { id: 'names', compute: async () => spansOf(toOtlp(await trace())).map((s) => s.name), expected: ['invoke_agent acme-support', 'guard input', 'chat mock-llm-1', 'execute_tool search_help', 'embeddings acme-embed-1', 'retrieval', 'chat mock-llm-1', 'execute_tool get_order', 'chat mock-llm-1', 'execute_tool track_shipment', 'chat mock-llm-1'] },
    { id: 'kinds', compute: async () => { const sp = spansOf(toOtlp(await trace())); return [sp.find((s) => s.name.startsWith('chat')).kind, sp.find((s) => s.name.startsWith('execute_tool')).kind, sp[0].kind, keys(sp.find((s) => s.name.startsWith('chat'))).includes('gen_ai.provider.name')]; }, expected: [3, 1, 1, true] },
    { id: 'errors', compute: async () => spansOf(toOtlp(await trace('retry'))).filter((s) => s.status.code === 2).map((s) => [s.name, s.attributes.find((a) => a.key === 'error.type').value.stringValue]), expected: [['execute_tool get_order', 'tool_error']] },
    { id: 'careless', compute: async () => { const iss = checkOtlp(carelessExport(await trace())); const enc = iss.filter((i) => /traceId|kind must|status.code|startTimeUnixNano/.test(i)).length; return [iss.length, enc, iss.length - enc, spansOf(toOtlp(await trace())).length]; }, expected: [60, 44, 16, 11] },
    { id: 'content', compute: async () => { const t = await trace(); return [checkOtlp(toOtlp(t)).length, checkOtlp(toOtlp(t, { captureContent: true })).length, JSON.stringify(toOtlp(t)).length, JSON.stringify(toOtlp(t, { captureContent: true })).length]; }, expected: [0, 9, 7551, 10423] },
    { id: 'tokens', compute: async () => { const s = readOtlp(toOtlp(await trace())); return [sumInputTokens(s, { inferenceOnly: false }), s[0].attributes['gen_ai.usage.input_tokens'], sumInputTokens(s)]; }, expected: [5222, 2611, 2611] },
    { id: 'header', compute: async () => { const t = await trace(); return /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/.test(traceparent(t.traceId, t.spans[0].spanId)); }, expected: true },
    { id: 'int', compute: async () => anyValue(2611), expected: { intValue: '2611' } },
  ],
};
