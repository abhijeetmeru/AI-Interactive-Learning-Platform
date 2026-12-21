// Lesson #89 — Tracing.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { presetTrace, selfTime, timeByType, errorSpans, dayTraces, compareSampling, duration } from '../../engine/agent-ops/tracing.js';

const llm = async () => (await opsSetup()).llm;
const preset = async (k) => presetTrace(await llm(), k);
const span = (t, name) => t.spans.find((s) => s.name === name);

export default {
  id: 'tracing',
  topic: 89,
  title: 'Tracing',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'A trace records every step of one request as a tree of timed spans: the agent run, each model call with its tokens, each tool call with its arguments and result, and any error. With traces you can see where a slow request spent its time and why a failing one failed. In a simulated day of 2,000 requests to Acme\u2019s support agent, the slowest took 11.6 seconds, 4 of them waiting to retry rate-limited model calls; sampling 10% of traces at random kept only 18 of the day\u2019s 133 traces with errors, while tail sampling kept all of them.',
  objectives: [
    'Describe a trace: trace ID, spans with parent IDs, start and end times, attributes, events and status.',
    'Use a trace to find where the time went (self time) and which step failed.',
    'Choose a sampling strategy: head sampling versus tail sampling that keeps errors and slow requests.',
  ],
  prerequisites: ['agent-loop', 'audit-logging', 'tool-call-accuracy'],
  related: ['opentelemetry-llms', 'langfuse', 'p95-latency', 'cost-per-request', 'trajectory-evals', 'pii-redaction'],
  keyTerms: [
    { term: 'trace', definition: 'The record of one request: all its spans, sharing one trace ID.' },
    { term: 'span', definition: 'One timed operation inside a trace (a model call, a tool call, a search), with a start, an end, attributes, events, a status and the ID of its parent span.' },
    { term: 'self time', definition: 'The time a span spent itself, not inside its child spans: its duration minus its children\u2019s durations.' },
    { term: 'head sampling', definition: 'Deciding whether to keep a trace when it starts, before you know how it went (for example: keep a random 10%).' },
    { term: 'tail sampling', definition: 'Deciding after the trace has finished, so you can keep every trace with an error or that was slow.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Record every step of one request — prompt, retrieval, tool calls, tokens and timings — like a flight recorder.' },
      { type: 'p', text: 'A parcel tracking page lists every hop: picked up 09:02, sorted at the hub 13:40, out for delivery 08:15. When a parcel is late, the list shows exactly which hop took two days. Without it you only know "late".' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[trace]] is a tree of [[span|spans]]. The root span covers the whole request; each child covers one step and points to its parent. Every span has a start and end time, attributes (model, tokens, tool name, arguments), events (an exception, a tool request) and a status (OK or ERROR). All spans of one request share a trace ID, so they can be put back together even if different services recorded them.' },
      {
        type: 'flow',
        steps: [
          { label: 'invoke_agent', detail: 'the whole request (root)' },
          { label: 'guard input', detail: 'child span' },
          { label: 'chat (model call 1)', detail: 'tokens, finish reason' },
          { label: 'execute_tool get_order', detail: 'arguments, result, status' },
          { label: '…', detail: 'more calls until the answer' },
        ],
      },
      { type: 'p', text: 'Logs say *that* something happened; metrics count how often; a trace shows *one request\u2019s story* with its timing. An audit log ([Audit Logging](#/lesson/audit-logging)) is the tamper-evident record of who did what; traces are for engineers debugging and measuring, and can be sampled.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Traces come from the scripted support agent. Times are the Mock LLM\u2019s latency model and illustrative tool times; the day of traffic adds random variation, provider retries and a slow carrier API. The span tree, self times and sampling are computed for real.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Agents do many things per request.** A slow answer could be the model, a tool, a retry or a loop; the trace shows which.',
          '**Failures hide inside.** v1\u2019s "Where is my order 10234?" answered correctly, but its trace shows a failed tool call first.',
          '**Costs and latency per step.** Token counts on each model span add up to the cost of the request ([Cost per Request](#/lesson/cost-per-request)).',
          '**Evals need evidence.** Trajectory evals and user feedback are judged by reading traces ([User Feedback Loops](#/lesson/user-feedback-loops)).',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A normal order-tracking request (v3) takes 3,022 ms: three model calls, get_order and track_shipment. Roughly what share of that time is spent in model calls?',
        checkId: 'normal',
        options: [
          { text: 'About 80%', correct: true, explain: '2,412 ms of model calls; the two tools take 570 ms and the guard 40 ms.' },
          { text: 'About 20%', explain: 'The tools are quick here; the model calls dominate.' },
          { text: 'About 50%', explain: 'Add up the spans: models 2,412 of 3,022 ms.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Building the trace.** Start a root span when the request arrives. For each step, start a child span with the root as parent, set attributes as you learn them (tokens arrive with the response), add events, set the status, end it. A search that calls an embedding model and a vector store gets its own children, so the tree can be several levels deep.' },
      {
        type: 'code',
        lang: 'js',
        code: `const root = tracer.start('invoke_agent acme-support', { 'request.type': 't14' });
const model = tracer.start('chat mock-llm-1', {}, root);
const res = llm.chatSync(req);
model.set({ 'usage.input_tokens': res.usage.input_tokens, 'usage.output_tokens': res.usage.output_tokens });
model.end();
const tool = tracer.start('execute_tool get_order', { 'tool.arguments': JSON.stringify(args) }, root);
const out = getOrder(args);
if (out.error) tool.fail(out.error);   // status ERROR + an exception event
tool.end();
root.end();`,
        notes: [
          { line: 1, text: 'The root span: every other span is a child of it.' },
          { line: 4, text: 'Token counts become attributes, so each model span carries its own cost.' },
          { line: 8, text: 'A failed tool call is marked on its own span, not hidden in a log line.' },
        ],
      },
      { type: 'p', text: '**2. Where did the time go?** Sum the [[self time]] of every span by type; self time avoids counting a parent and its children twice. The help-search span in the "order plus warranty" request lasts 300 ms, but 90 ms is its embedding child and 140 ms its vector-search child, so its self time is 70 ms.' },
      {
        type: 'table',
        caption: 'Self time by span type (ms), five requests.',
        head: ['Request', 'Total', 'Model calls', 'Tools', 'Waiting to retry', 'Spans'],
        rows: [
          ['Order tracking (v3)', '3,022', '2,412', '570', '0', '7'],
          ['Order 10234 without prefix (v1)', '3,850', '3,120', '690', '0', '9'],
          ['Order plus warranty (v3)', '4,320', '3,410', '640 + 230 search parts', '0', '11'],
          ['Unknown order, loop (v1)', '12,302', '10,182', '2,080', '0', '32'],
          ['Slowest of the day (v3)', '11,629', '3,455', '4,134', '4,000', '11'],
        ],
      },
      { type: 'p', text: 'The slowest request of the simulated day was not slow because of the model: two model calls were rate-limited (status ERROR, 429), each followed by a 2-second back-off, and the carrier API took over 4 seconds. The loop request is slow for a different reason: 15 model calls. Three slow requests, three different fixes.' },
      { type: 'p', text: '**3. Errors.** A span with status ERROR and an exception event pinpoints the failure. In the v1 "10234" trace, get_order fails ("No order with ID 10234"), the model retries with "AC-10234" and the customer never knows. In the loop trace, 8 get_order spans fail and the root span ends with ERROR because the agent was stopped. Searching traces by status finds these requests even when the reply looked fine.' },
      { type: 'p', text: '**4. Sampling.** Storing every trace of a busy service is expensive. [[head sampling|Head sampling]] keeps a fixed share decided at the start, often from the trace ID, so every service makes the same decision. [[tail sampling|Tail sampling]] waits until the trace ends and keeps the interesting ones:' },
      {
        type: 'table',
        caption: 'A simulated day of 2,000 requests (v3).',
        head: ['Strategy', 'Traces kept', 'With an error (of 133)', 'Slower than p95 (of 100)'],
        rows: [
          ['Head: keep 10% at random', '215', '18', '12'],
          ['Tail: every error + every slow + 10% of the rest', '376', '133', '100'],
        ],
      },
      { type: 'p', text: 'Tail sampling costs more storage (376 traces instead of 215) and needs a component that holds spans until the trace is complete, but it keeps exactly the traces you will want to read. "Error" here includes handled ones: a rate-limited call that was retried, a tool that said "no such order".' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Use a standard instead of inventing a span format: [OpenTelemetry for LLMs](#/lesson/opentelemetry-llms) defines span names and attributes for model and tool calls, and tools such as [Langfuse](#/lesson/langfuse) display them. Traces can hold personal data (messages, order details): record message content only where you need it, redact it ([PII Redaction](#/lesson/pii-redaction)), restrict who can read traces and keep them for a limited time. Real requests cross services; the trace ID travels in a header (traceparent) so each service adds its spans to the same trace.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a request and step through its spans in the order they started. The bars show when each span ran.' },
      { type: 'viz', id: 'tracing' },
    ],
    code: [
      { type: 'p', text: '`ai.presetTrace(key)` (keys: normal, retry, help, loop, slowest), `ai.traceOf(taskId, version)`, `ai.selfTime(trace, span)`, `ai.timeByType(trace)`, `ai.errorSpans(trace)`, `ai.dayTraces()` (2,000 traces) and `ai.compareSampling(items, { rate })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tr-tree',
            title: 'Print a trace as a tree',
            description: 'Indented by depth, with durations and status.',
            code: `const t = ai.presetTrace('help');
for (const s of t.spans) console.log('  '.repeat(ai.depthOf(t, s)) + s.name, s.end - s.start + ' ms', s.status.code);
console.log(ai.timeByType(t));
`,
          },
          {
            id: 'tr-errors',
            title: 'Find failing steps',
            description: 'Error spans in the loop trace.',
            code: `const t = ai.presetTrace('loop');
for (const s of ai.errorSpans(t)) console.log(s.name, '→', s.status.message);
`,
          },
          {
            id: 'tr-sampling',
            title: 'Head versus tail sampling',
            description: 'A simulated day of 2,000 traces.',
            code: `const items = ai.dayTraces();
for (const rate of [0.05, 0.1, 0.25]) console.log(rate, ai.compareSampling(items, { rate }));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Gain', 'Cost'],
        rows: [
          ['Trace everything', 'Every request can be investigated', 'Storage; personal data everywhere'],
          ['Head sampling', 'Simple, cheap, consistent across services', 'Misses most rare errors'],
          ['Tail sampling', 'Keeps errors and slow requests', 'Must buffer spans until the trace completes'],
          ['Record message content', 'Debug exactly what the model saw', 'Privacy, size; opt in, redact, restrict'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Adding up durations of nested spans.** The parent includes its children; use self time.',
          '**Only tracing the model call.** Tools and retries made the slowest request slow.',
          '**Random sampling for debugging.** 10% head sampling kept 18 of 133 error traces.',
          '**Not marking errors on spans.** A handled failure disappears unless its span says ERROR.',
          '**Full prompts and personal data in every trace by default.** Opt in, redact and limit access.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A trace is a tree of timed spans with one trace ID; each span has attributes, events and a status.',
          'Sum self time by type to see where time went: the slowest request lost 4 s to retries and 4.1 s to tools.',
          'Error spans reveal handled failures that the reply hides.',
          'Head sampling at 10% kept 18 of 133 error traces; tail sampling kept all 133.',
          'Use a standard span format and protect personal data in traces.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'trc-easy-share',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Time in model calls',
      task: 'The order-tracking trace lasts 3,022 ms; its model-call spans add up to 2,412 ms. What share of the time is model calls (3 decimals)?',
      expected: 'A share.',
      answer: 0.798,
      tolerance: 0.001,
      verify: async () => {
        const t = await preset('normal');
        return Math.round((timeByType(t).generation / duration(t.spans[0])) * 1000) / 1000;
      },
      hints: ['2,412 ÷ 3,022.'],
      solution: { explanation: '**0.798**. To make this request faster, look at the model calls (fewer calls, shorter prompts, a faster model) before the tools.' },
    },
    {
      id: 'trc-easy-error',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where did it fail?',
      task: 'v1 answers "Where is my order 10234?" correctly. Which span in its trace shows a problem?',
      expected: 'One span.',
      verify: async () => errorSpans(await preset('retry')).map((s) => s.name)[0],
      options: [
        { text: 'execute_tool get_order', correct: true, why: 'Its status is ERROR: "No order with ID 10234". The next call used "AC-10234".' },
        { text: 'invoke_agent acme-support', why: 'The request finished; the root is OK.' },
        { text: 'chat mock-llm-1', why: 'The model calls succeeded; the first one passed a bad argument.' },
      ],
      hints: ['Look for status ERROR.'],
      solution: { explanation: 'Traces show failures the customer never sees. A count of such error spans per day is an early warning before answers go wrong.' },
    },
    {
      id: 'trc-medium-self',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Self time of the help search',
      task: 'In the "order plus warranty" trace, the execute_tool search_help span lasts 300 ms. Its children: embeddings (90 ms) and retrieval (140 ms). What is its self time in ms?',
      expected: 'A whole number of milliseconds.',
      answer: 70,
      tolerance: 0,
      verify: async () => {
        const t = await preset('help');
        return selfTime(t, span(t, 'execute_tool search_help'));
      },
      hints: ['Duration minus the children\u2019s durations.'],
      solution: { explanation: '300 − 90 − 140 = **70 ms** spent in the tool itself (request handling, formatting results).' },
    },
    {
      id: 'trc-medium-head',
      type: 'predict',
      difficulty: 'medium',
      title: 'What head sampling keeps',
      task: 'The simulated day has 133 traces with an error. With head sampling at 10%, about how many error traces do you keep?',
      expected: 'A count.',
      verify: async () => `About 1 in 10: ${compareSampling(dayTraces({ llm: await llm() }), { rate: 0.1 }).head.errors}`,
      options: [
        { text: 'About 1 in 10: 18', correct: true, why: 'Head sampling decides before knowing how the request went, so errors are kept at the same rate as everything else.' },
        { text: 'All 133', why: 'That is tail sampling.' },
        { text: 'None', why: 'Some error traces happen to fall in the 10%.' },
      ],
      hints: ['When is the decision made?'],
      solution: { explanation: 'To keep every error, decide after the trace ends (tail sampling), or always keep traces whose root span ends in ERROR.' },
    },
    {
      id: 'trc-medium-pii',
      type: 'design',
      difficulty: 'medium',
      title: 'What to record by default',
      task: 'Traces go to a shared engineering tool. Which default is right for the support agent?',
      expected: 'One policy.',
      options: [
        { text: 'Record names, timings, tokens, tool names, status and IDs; record message content only where switched on, redacted, with restricted access', correct: true, why: 'Enough to debug most problems without spreading customers\u2019 messages and order details.' },
        { text: 'Record everything, including full prompts and tool results, for every request', why: 'Every engineer can then read customers\u2019 personal data.' },
        { text: 'Record nothing about tools, to be safe', why: 'You could no longer see which step failed or was slow.' },
      ],
      hints: ['Who can read the traces, and what do they need?'],
      solution: { explanation: 'The OpenTelemetry GenAI conventions make content capture opt-in for the same reason ([OpenTelemetry for LLMs](#/lesson/opentelemetry-llms)).' },
    },
    {
      id: 'trc-fix-time',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Time by type that adds up to too much',
      task: '`timeByTypeBuggy(trace)` should give the time spent in each span type so that the values add up to the root span\u2019s duration. For the "help" trace they add up to 8,870 ms instead of 4,320. Fix it.',
      expected: 'The values add up to 4,320 ms; the agent type gets 0.',
      starter: `function timeByTypeBuggy(trace) {
  const out = {};
  for (const s of trace.spans) out[s.type] = (out[s.type] ?? 0) + (s.end - s.start);
  return out;
}

const t = ai.presetTrace('help');
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
console.log(timeByTypeBuggy(t), sum(timeByTypeBuggy(t)));
`,
      checkCode: `ai.checkEqual('adds up to the root', sum(timeByTypeBuggy(t)), t.spans[0].end - t.spans[0].start);
ai.checkEqual('agent self time', timeByTypeBuggy(t).agent, 0);
ai.checkEqual('agrees with the course', timeByTypeBuggy(t).tool, ai.timeByType(t).tool);`,
      hints: ['The root span\u2019s duration includes all its children.', 'Subtract the durations of each span\u2019s direct children.'],
      solution: {
        code: `function timeByTypeBuggy(trace) {
  const out = {};
  for (const s of trace.spans) {
    const children = trace.spans.filter((c) => c.parentId === s.spanId);
    const self = (s.end - s.start) - children.reduce((t, c) => t + (c.end - c.start), 0);
    out[s.type] = (out[s.type] ?? 0) + self;
  }
  return out;
}

const t = ai.presetTrace('help');
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
console.log(timeByTypeBuggy(t), sum(timeByTypeBuggy(t)));
`,
        explanation: 'Summing durations counts every nested span at each level above it. Self time counts each millisecond once (for steps that run one after another; parallel children need more care).',
      },
    },
    {
      id: 'trc-build-tail',
      type: 'build',
      difficulty: 'hard',
      title: 'A tail sampler',
      task: 'Write `tailKeep(item, slowMs)` for an item `{ request, trace }` from `ai.dayTraces()`: keep it if any span has status ERROR, or `request.ms > slowMs`, or `ai.headKeep(trace.traceId, 0.1)`.',
      expected: 'With slowMs = 5,135 (the day\u2019s p95): 376 kept, including all 133 error traces.',
      starter: `function tailKeep(item, slowMs) {
  return ai.headKeep(item.trace.traceId, 0.1);
}

const items = ai.dayTraces();
const kept = items.filter((x) => tailKeep(x, 5135));
console.log(kept.length);
`,
      checkCode: `ai.checkEqual('kept', kept.length, 376);
ai.checkEqual('errors kept', kept.filter((x) => x.trace.spans.some((s) => s.status.code === 'ERROR')).length, 133);
ai.checkEqual('slow kept', kept.filter((x) => x.request.ms > 5135).length, 100);`,
      hints: ['`item.trace.spans.some((s) => s.status.code === \'ERROR\')`.', 'Combine the three conditions with ||.'],
      solution: {
        code: `function tailKeep(item, slowMs) {
  const error = item.trace.spans.some((s) => s.status.code === 'ERROR');
  return error || item.request.ms > slowMs || ai.headKeep(item.trace.traceId, 0.1);
}

const items = ai.dayTraces();
const kept = items.filter((x) => tailKeep(x, 5135));
console.log(kept.length);
`,
        explanation: 'The random 10% still matters: it shows what normal requests look like, so you can compare the slow and failing ones with them.',
      },
    },
  ],

  quiz: [
    {
      question: 'What links the spans of one request together?',
      options: [
        { text: 'A shared trace ID, and each span\u2019s parent span ID', correct: true, explain: 'Even across services.' },
        { text: 'Their start times', explain: 'Many requests run at the same time.' },
        { text: 'The model name', explain: 'Every request uses the same model.' },
      ],
    },
    {
      question: 'The slowest request spent 4,000 ms in "retry back-off" spans. What does that point to?',
      options: [
        { text: 'Rate limits at the provider: fix with request pacing, a higher limit or a fallback', correct: true, explain: 'The model itself was not slow.' },
        { text: 'A prompt that is too long', explain: 'The model-call spans were normal.' },
        { text: 'A loop in the agent', explain: 'It made the expected number of calls.' },
      ],
    },
    {
      question: 'Why use self time when adding up where time went?',
      options: [
        { text: 'A parent span\u2019s duration includes its children; summing durations counts time twice', correct: true, explain: 'Summing durations gave 8,870 ms for a 4,320 ms request.' },
        { text: 'Self time is more accurate for each span', explain: 'Duration is exact too; the problem is double counting.' },
        { text: 'Children have no duration', explain: 'They do; it is subtracted from the parent.' },
      ],
    },
    {
      question: 'Which sampling keeps every trace with an error?',
      options: [
        { text: 'Tail sampling, decided after the trace ends', correct: true, explain: 'It can look at the status.' },
        { text: 'Head sampling at 10%', explain: 'Kept 18 of 133.' },
        { text: 'Head sampling at 50%', explain: 'Still random: about half.' },
      ],
    },
  ],

  checks: [
    { id: 'normal', compute: async () => { const t = await preset('normal'); const b = timeByType(t); return [t.spans.length, duration(t.spans[0]), b.generation, b.tool, b.guard, Math.round((b.generation / duration(t.spans[0])) * 100)]; }, expected: [7, 3022, 2412, 570, 40, 80] },
    {
      id: 'table',
      compute: async () => {
        const out = [];
        for (const k of ['normal', 'retry', 'help', 'loop', 'slowest']) {
          const t = await preset(k);
          const b = timeByType(t);
          out.push([duration(t.spans[0]), b.generation, b.tool, b.wait ?? 0, t.spans.length]);
        }
        return out;
      },
      expected: [
        [3022, 2412, 570, 0, 7],
        [3850, 3120, 690, 0, 9],
        [4320, 3410, 640, 0, 11],
        [12302, 10182, 2080, 0, 32],
        [11629, 3455, 4134, 4000, 11],
      ],
    },
    { id: 'help-parts', compute: async () => { const t = await preset('help'); const b = timeByType(t); const s = span(t, 'execute_tool search_help'); return [b.embedding + b.retrieval, duration(s), selfTime(t, s)]; }, expected: [230, 300, 70] },
    { id: 'slowest', compute: async () => { const t = await preset('slowest'); return [errorSpans(t).map((s) => s.status.message), t.spans.filter((s) => s.type === 'wait').map((s) => duration(s)), Math.max(...t.spans.filter((s) => s.type === 'tool').map((s) => duration(s))) > 4000]; }, expected: [['429 Too Many Requests', '429 Too Many Requests'], [2000, 2000], true] },
    { id: 'errors', compute: async () => [errorSpans(await preset('retry')).map((s) => s.status.message), errorSpans(await preset('loop')).filter((s) => s.type === 'tool').length, errorSpans(await preset('loop')).some((s) => s.type === 'agent')], expected: [['No order with ID 10234'], 8, true] },
    { id: 'sampling', compute: async () => { const s = compareSampling(dayTraces({ llm: await llm() }), { rate: 0.1 }); return [s.total, s.errors, s.slow, s.slowMs, s.head.kept, s.head.errors, s.head.slow, s.tail.kept, s.tail.errors, s.tail.slow]; }, expected: [2000, 133, 100, 5135, 215, 18, 12, 376, 133, 100] },
    { id: 'buggy-sum', compute: async () => { const t = await preset('help'); return t.spans.reduce((s, x) => s + duration(x), 0); }, expected: 8870 },
  ],
};
