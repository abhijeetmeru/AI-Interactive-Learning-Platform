// Lesson #90 — Langfuse.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { presetTrace, dayTraces } from '../../engine/agent-ops/tracing.js';
import { toObservations, traceSummary, observationsForUser, buildSession, supportPromptRegistry, samplingEffect, shortLivedJob, makeScore } from '../../engine/agent-ops/langfuse.js';

const llm = async () => (await opsSetup()).llm;
const helpObs = async (o = {}) => toObservations(presetTrace(await llm(), 'help'), { userId: 'cus-asha', sessionId: 'sess-cus-asha-1', ...o });

export default {
  id: 'langfuse',
  topic: 90,
  title: 'Langfuse',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 30,
  summary: 'Langfuse is an open-source platform for LLM observability: it stores traces made of typed observations (generations, tools, retrievers, agents), groups them into sessions, attaches scores from users, judges and people, and serves versioned prompts by label. Its current SDKs are built on OpenTelemetry. This lesson maps Acme\u2019s support traces onto Langfuse\u2019s concepts offline: one request becomes 11 observations, a user ID set only on the root span reaches 1 of them, and a short job that exits without flushing loses 34 of its 84 observations.',
  objectives: [
    'Map an agent request onto Langfuse\u2019s data model: trace, typed observations, session, user, tags, release and environment.',
    'Attach scores (user feedback, automated checks) and know their data types.',
    'Use prompt versions and labels for deployment and rollback, and avoid the usual instrumentation mistakes (attribute propagation, flushing, sampling).',
  ],
  prerequisites: ['tracing', 'golden-datasets'],
  related: ['user-feedback-loops', 'cost-per-request', 'regression-evals-ci', 'ab-testing-prompts', 'llm-as-judge'],
  keyTerms: [
    { term: 'observation', definition: 'Langfuse\u2019s name for one step in a trace (a span in OpenTelemetry terms), with a type such as generation, tool, retriever, agent, embedding, guardrail, span or event.' },
    { term: 'generation', definition: 'An observation type for a model call, holding the model, token usage and cost.' },
    { term: 'session', definition: 'A group of traces from one interaction, such as all turns of a chat, linked by a session ID.' },
    { term: 'score', definition: 'An evaluation result with a name, a value and a data type (numeric, categorical, boolean or text), attached to a trace, observation, session or dataset run.' },
    { term: 'prompt label', definition: 'A name such as production or staging that points to one version of a prompt; moving the label changes what the app is served.' },
  ],
  checked: [
    { subject: 'Data model: observations, traces (shared trace_id), sessions; trace-level attributes (user, session, tags, metadata) stored on every observation; environments, releases', version: 'Langfuse docs, main branch', date: '2026-12-21', source: 'https://langfuse.com/docs/observability/data-model (read from content/docs/observability/data-model.mdx, github.com/langfuse/langfuse-docs)' },
    { subject: 'Observation types: event, span, generation, agent, tool, chain, retriever, evaluator, embedding, guardrail; set with as_type / asType', version: 'Python SDK ≥ 3.3.1, JS/TS SDK ≥ 4.0.0 per the page', date: '2026-12-21', source: 'https://langfuse.com/docs/observability/features/observation-types' },
    { subject: 'SDKs built on OpenTelemetry; Python SDK v5 (langfuse 5.3.0 on PyPI, 2026-12-02, Python ≥ 3.11), JS/TS SDK v6 (@langfuse/tracing 6.2.0 on npm, 2026-12-02, Node ≥ 22); get-started code; background batching, flush() / shutdown() for short-lived processes', version: 'langfuse 5.3.0; @langfuse/tracing 6.2.0', date: '2026-12-21', source: 'https://langfuse.com/docs/observability/sdk/overview and /get-started; PyPI and npm registries' },
    { subject: 'Scores: name, value, data type NUMERIC / CATEGORICAL / BOOLEAN / TEXT; attached to trace, observation, session or dataset run; create_score(...)', version: 'docs main branch', date: '2026-12-21', source: 'https://langfuse.com/docs/evaluation/core-concepts and /evaluation-methods/scores-via-sdk' },
    { subject: 'Prompt versions and labels: no label → "production"; "latest" kept automatically; a missing label returns 404 with no fallback; rollback by moving "production"', version: 'docs main branch', date: '2026-12-21', source: 'https://langfuse.com/docs/prompt-management/features/prompt-version-control' },
    { subject: 'OTLP endpoint /api/public/otel (HTTP JSON and protobuf, no gRPC); propagate user and session IDs to every span; trace-level sampling (LANGFUSE_SAMPLE_RATE, default 1); POST /api/public/ingestion stops accepting all but scores on Langfuse Cloud on 2026-11-16', version: 'docs main branch', date: '2026-12-21', source: 'https://langfuse.com/integrations/native/opentelemetry, /docs/observability/features/sampling, SDK overview' },
    { subject: 'Licence: MIT for the core; ee/ directories under a separate licence; copyright ClickHouse, Inc.', version: 'langfuse/langfuse main branch', date: '2026-12-21', source: 'https://github.com/langfuse/langfuse (LICENSE and README)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'An open-source tool for viewing traces, running evals and managing prompts.' },
      { type: 'p', text: 'A restaurant keeps three things in the back office: the order slips of every table (what was asked, what came out, how long it took), the guests\u2019 comment cards clipped to their slips, and the recipe book with the current recipe marked. Langfuse is that back office for an LLM app.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Langfuse collects traces from your application and shows them, along with evaluation results and prompts. You can use its hosted cloud or run it yourself; the core is open source under the MIT licence. Its Python and JavaScript/TypeScript SDKs are built on OpenTelemetry, and it also accepts plain OpenTelemetry traces ([OpenTelemetry for LLMs](#/lesson/opentelemetry-llms)).' },
      {
        type: 'table',
        caption: 'Langfuse concepts and where they came from in earlier lessons.',
        head: ['Langfuse concept', 'What it is', 'Course equivalent'],
        rows: [
          ['Trace', 'One request: observations sharing a trace ID', 'A trace ([Tracing](#/lesson/tracing))'],
          ['Observation (typed)', 'One step: generation, tool, retriever, agent, embedding, guardrail, span, event, chain, evaluator', 'A span'],
          ['Session', 'Traces of one conversation', 'Asha\u2019s three-turn chat'],
          ['Score', 'name + value + data type, on a trace, observation, session or dataset run', 'Thumbs up, tool accuracy, judge verdicts'],
          ['Prompt + labels', 'Versioned prompts served by label (production, staging)', 'The agent\u2019s v1 … v4 prompts'],
          ['Datasets and experiments', 'Test cases and runs of your app against them', 'The 20-case suite'],
        ],
      },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Everything here runs offline in a small model of these concepts, written from Langfuse\u2019s documentation (see "checked against"). It is not Langfuse\u2019s code and does not reproduce its API or interface; use it to predict what the real tool will show. The Python and TypeScript examples are from Langfuse\u2019s docs and need an account or a self-hosted server.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Traces need a place to be read.** Filter by user, session, release, error or cost, and open one request\u2019s tree.',
          '**Evaluation results belong next to traces.** A thumbs down on a trace leads straight to what the agent did ([User Feedback Loops](#/lesson/user-feedback-loops)).',
          '**Prompts change more often than code.** Labels let you promote, test and roll back prompts without redeploying.',
          '**Costs and latency per user, session and release** come from the same data.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Your app calls get_prompt("support-agent") with no label and no version. Version 3 has the label production; version 4 (newest) has staging and latest. Which version is served?',
        checkId: 'prompt-default',
        options: [
          { text: 'Version 3, the one labelled production', correct: true, explain: 'With no label, Langfuse serves the production version.' },
          { text: 'Version 4, the newest', explain: 'Only if you ask for the latest label.' },
          { text: 'An error: you must give a label', explain: 'Leaving it out means production.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. One request as observations.** The "order plus warranty" request (t14, v3) becomes 11 [[observation|observations]]: 1 agent, 1 guardrail, 4 [[generation|generations]], 3 tools, 1 embedding and 1 retriever. The generations carry the model and token usage, so the trace shows 2,611 input and 104 output tokens and, at the course\u2019s illustrative prices ($1 and $4 per million), $0.003027.' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (Langfuse docs, Python SDK v5)',
        code: `from langfuse import get_client

langfuse = get_client()

# Raises an error that names invalid credentials if the keys or the host are wrong
langfuse.auth_check()

# Create a span using a context manager
with langfuse.start_as_current_observation(as_type="span", name="process-request") as span:
    # Your processing logic here
    span.update(output="Processing complete")

    # Create a nested generation for an LLM call
    with langfuse.start_as_current_observation(as_type="generation", name="llm-response", model="gpt-3.5-turbo") as generation:
        # Your LLM call logic here
        generation.update(output="Generated response")

# All spans are automatically closed when exiting their context blocks

# Flush events in short-lived applications
langfuse.flush()`,
        notes: [
          { line: 1, text: 'Credentials come from LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY and LANGFUSE_BASE_URL environment variables.' },
          { line: 9, text: 'as_type sets the observation type: span, generation, agent, tool, retriever and so on.' },
          { line: 21, text: 'Without flush(), a script that exits at once can lose what is still queued.' },
        ],
      },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only (Langfuse docs, JS/TS SDK v6)',
        code: `import { NodeSDK } from "@opentelemetry/sdk-node";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { startActiveObservation, startObservation } from "@langfuse/tracing";

const sdk = new NodeSDK({ spanProcessors: [new LangfuseSpanProcessor()] });
sdk.start();

await startActiveObservation("user-request", async (span) => {
  span.update({ input: { query: "What is the capital of France?" } });
  const generation = startObservation(
    "llm-call",
    { model: "gpt-4", input: [{ role: "user", content: "What is the capital of France?" }] },
    { asType: "generation" },
  );
  generation.update({ output: { content: "The capital of France is Paris." } }).end();
  span.update({ output: "Successfully answered." });
});

await sdk.shutdown(); // flushes; required for short-lived processes`,
      },
      { type: 'p', text: '**2. Trace attributes on every observation.** User ID, session ID, tags, release and environment belong to the trace, and Langfuse stores them on every observation so filters work at any level. If you send raw OpenTelemetry spans and set the user ID on the root span only, a filter on that user finds 1 of the 11 observations. The docs recommend propagating these attributes to all spans (with the SDK\u2019s propagate helpers or OpenTelemetry baggage, keeping secrets out of baggage).' },
      { type: 'p', text: '**3. Sessions and scores.** Asha\u2019s chat (order status, then order plus warranty, then "thanks") is three traces with one [[session]] ID: 21 observations, $0.005701 and 7.9 s of agent time in total. A [[score]] has a name, a value and a data type: user_feedback = 1 (numeric), resolved = true (boolean), a reviewer\u2019s "partially correct" (categorical). Scores arrive from users, from judges and checks you run (through the SDK or API), and from people reviewing in annotation queues.' },
      { type: 'p', text: '**4. Prompts by [[prompt label|label]].** Every new version gets the next number and the latest label. Deploy by moving production; roll back by moving it to an older version, with no code change. Asking for a label that no version carries fails with 404: there is no silent fallback, so a typo in a label is an error you see, not a wrong prompt you do not.' },
      {
        type: 'table',
        caption: 'The support-agent prompt in the offline registry.',
        head: ['Action', 'get_prompt("support-agent") serves'],
        rows: [
          ['Start: production on v3, staging on v4', 'version 3'],
          ['Promote v4 (move production to 4)', 'version 4'],
          ['Roll back to v2 (move production to 2)', 'version 2'],
          ['get_prompt(..., label="canary")', '404 Not Found'],
        ],
      },
      { type: 'p', text: '**5. Sending data: batching, flushing, sampling.** The SDK queues observations and sends batches in the background, so tracing adds almost no latency. A short-lived job that exits before the next batch loses what is queued: in the course\u2019s model, a job creating 12 traces of 7 observations over 4.8 seconds, with a 5-second flush interval and batches of 50, sends 50 and loses 34. Calling flush() (Python) or shutdown() (JS) before exit loses none. Sampling (LANGFUSE_SAMPLE_RATE, default 1) is decided per trace, so a kept trace keeps all its observations; sampling spans one by one would leave 1,831 orphaned spans in a day of 2,000 traces at 20%.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Langfuse changes quickly: check the docs for your SDK version (the course read Python SDK v5 and JS/TS SDK v6). Note one detail: the JS get-started page pins @opentelemetry/sdk-node below 0.300, while npm\u2019s latest was 0.303.0 on 2026-12-21, so install the version range the docs give. On Langfuse Cloud the older ingestion endpoint stopped accepting everything except scores on 2026-11-16; new integrations send OpenTelemetry. Self-hosting runs on open-source components (the docs describe Docker Compose for local use and Kubernetes for production); some add-on features need a licence key. Traces hold customer data: mask it before it leaves your app, and set retention.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the request\u2019s observations, its scores, Asha\u2019s session and the prompt labels. Try setting user IDs on the root only, and promoting or rolling back.' },
      { type: 'viz', id: 'langfuse' },
    ],
    code: [
      { type: 'p', text: 'The offline model in the playground: `ai.toObservations(trace, { userId, sessionId, tags, release, propagate })`, `ai.traceSummary(observations)`, `ai.observationsForUser(observations, userId)`, `ai.buildSession()`, `ai.makeScore({ name, value, traceId })`, `ai.createPromptRegistry()`, `ai.supportPromptRegistry()`, `ai.samplingEffect(traces, rate)` and `ai.shortLivedJob({ flushOnExit })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'lf-obs',
            title: 'A trace as observations',
            description: 'Types, tokens and cost of the "order plus warranty" request.',
            code: `const obs = ai.toObservations(ai.presetTrace('help'), { userId: 'cus-asha', sessionId: 'sess-cus-asha-1', tags: ['support'] });
for (const o of obs) console.log(o.type.padEnd(10), o.name, o.usage ? o.usage.input + '+' + o.usage.output : '');
console.log(ai.traceSummary(obs));
`,
          },
          {
            id: 'lf-prompts',
            title: 'Prompt labels',
            description: 'Production by default, latest, a missing label, a rollback.',
            code: `const r = ai.supportPromptRegistry();
console.log(r.versions('support-agent'));
console.log('default →', r.get('support-agent').version, '| latest →', r.get('support-agent', { label: 'latest' }).version);
try { r.get('support-agent', { label: 'canary' }); } catch (e) { console.log(e.message); }
r.setLabels('support-agent', 2, ['production']);
console.log('after rollback →', r.get('support-agent').version);
`,
          },
          {
            id: 'lf-flush',
            title: 'Flush before exit',
            description: 'A short job with and without flushing.',
            code: `console.log('no flush ', ai.shortLivedJob({}));
console.log('flush    ', ai.shortLivedJob({ flushOnExit: true }));
console.log('long job ', ai.shortLivedJob({ traces: 40 }));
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
          ['Langfuse Cloud', 'Nothing to run', 'Data leaves your systems; check region and terms'],
          ['Self-hosted', 'Data stays with you', 'You run the database, cache and storage it needs'],
          ['Langfuse SDK', 'Typed observations, prompts, scores in one place', 'Another dependency; follow its versions'],
          ['Plain OpenTelemetry', 'Vendor-neutral; send to several backends', 'You set the attributes yourself'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**User or session ID on the root span only.** Filters at observation level miss the rest.',
          '**No flush in scripts, jobs and serverless functions.** Traces vanish without an error.',
          '**Deploying a prompt by editing it in place.** Use versions and move the production label, so rollback is one step.',
          '**Assuming a missing label falls back.** It returns 404.',
          '**Summing tokens over every observation.** Agent-level totals can repeat the generations\u2019 usage; count generations.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Langfuse stores traces of typed observations, sessions, scores and versioned prompts; its SDKs are built on OpenTelemetry.',
          'One support request became 11 observations; generations carry tokens and cost.',
          'Put user and session IDs on every observation: on the root only, a filter finds 1 of 11.',
          'Prompts are served by label: no label means production; a missing label is a 404; roll back by moving production.',
          'Flush before a short process exits: the course\u2019s job lost 34 of 84 observations without it.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'lf-easy-cost',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Cost of a trace',
      task: 'The trace\u2019s generations used 2,611 input and 104 output tokens. At $1 per million input tokens and $4 per million output tokens, what does it cost (6 decimals)?',
      expected: 'Dollars.',
      answer: 0.003027,
      tolerance: 0.0000005,
      verify: async () => Math.round(traceSummary(await helpObs()).cost * 1e6) / 1e6,
      hints: ['2,611 × 1 ÷ 1,000,000 + 104 × 4 ÷ 1,000,000.'],
      solution: { explanation: '0.002611 + 0.000416 = **$0.003027** (model calls only; tool fees are separate).' },
    },
    {
      id: 'lf-easy-type',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which observation type?',
      task: 'The help search embeds the query, then looks it up in a vector store. Which observation type fits the lookup step?',
      expected: 'One type.',
      verify: async () => (await helpObs()).find((o) => o.name === 'retrieval').type,
      options: [
        { text: 'retriever', correct: true, why: 'A data-retrieval step that only looks something up.' },
        { text: 'generation', why: 'For model calls that generate text.' },
        { text: 'tool', why: 'The whole help search is a tool call; its lookup inside is a retriever.' },
      ],
      hints: ['Does it change anything, or only look something up?'],
      solution: { explanation: 'Types make filtering easy ("show retriever steps over 500 ms") and give the right fields (generations get model, usage and cost).' },
    },
    {
      id: 'lf-medium-propagate',
      type: 'predict',
      difficulty: 'medium',
      title: 'A user filter that finds too little',
      task: 'You send raw OpenTelemetry spans and set the user ID only on the root span of the 11-observation trace. How many observations does a filter on that user find?',
      expected: 'A count.',
      verify: async () => `${observationsForUser(await helpObs({ propagate: false }), 'cus-asha').length} of 11`,
      options: [
        { text: '1 of 11', correct: true, why: 'Only the root carries it; the docs say to propagate trace attributes to every span.' },
        { text: '11 of 11', why: 'Only if every span has the attribute.' },
        { text: '0 of 11', why: 'The root has it.' },
      ],
      hints: ['Filters work on observations.'],
      solution: { explanation: 'Use the SDK\u2019s propagate helpers or OpenTelemetry baggage so every span carries user and session IDs (and never put secrets in baggage: it travels to other services).' },
    },
    {
      id: 'lf-medium-flush',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What a short job loses',
      task: 'A job creates 12 traces of 7 observations in 4.8 seconds. The SDK sends a batch when 50 are queued or every 5 seconds. The job exits without flushing. How many observations are lost?',
      expected: 'A count.',
      answer: 34,
      tolerance: 0,
      verify: async () => shortLivedJob({}).lost,
      hints: ['84 created; one batch of 50 went out when the queue reached 50.'],
      solution: { explanation: '84 − 50 = **34**: the 5-second timer never fired before exit. flush() / shutdown() sends them.' },
    },
    {
      id: 'lf-medium-rollback',
      type: 'design',
      difficulty: 'medium',
      title: 'Rolling back a bad prompt',
      task: 'Version 4 of "support-agent" went to production an hour ago and complaints are rising. Version 3 was fine. What is the quickest safe rollback?',
      expected: 'One action.',
      verify: async () => {
        const r = supportPromptRegistry();
        r.setLabels('support-agent', 4, ['production']);
        r.setLabels('support-agent', 3, ['production']);
        return r.get('support-agent').version === 3 ? 'Move the production label back to version 3' : 'Delete version 4';
      },
      options: [
        { text: 'Move the production label back to version 3', correct: true, why: 'The app fetches by label, so the next fetch gets version 3; version 4 stays for investigation.' },
        { text: 'Delete version 4', why: 'You lose the evidence, and an app pinned to it would fail.' },
        { text: 'Edit version 4\u2019s text back to version 3\u2019s', why: 'That creates confusion about what "version 4" was; labels exist for this.' },
      ],
      hints: ['What does the app ask for?'],
      solution: { explanation: 'SDKs cache prompts client-side and refresh in the background, so the switch takes effect within the cache time, without a deploy.' },
    },
    {
      id: 'lf-fix-fallback',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A prompt fetch that falls back silently',
      task: '`fetchPrompt(versions, label)` picks a version from `[{ version, labels }]`: the one carrying `label`, or "production" when `label` is null. When no version carries the label it should throw an Error whose message starts with "404". Instead it silently returns the newest version. Fix it.',
      expected: 'No label → 3; "latest" → 4; "canary" → throws "404 …".',
      starter: `function fetchPrompt(versions, label = null) {
  const want = label ?? 'production';
  const hit = versions.find((v) => v.labels.includes(want));
  return hit ? hit.version : versions[versions.length - 1].version;
}

const versions = ai.supportPromptRegistry().versions('support-agent');
console.log(fetchPrompt(versions), fetchPrompt(versions, 'latest'));
`,
      checkCode: `ai.checkEqual('no label → production', fetchPrompt(versions), 3);
ai.checkEqual('latest', fetchPrompt(versions, 'latest'), 4);
let message = '';
try { fetchPrompt(versions, 'canary'); } catch (e) { message = e.message; }
ai.check('a missing label throws a 404', message.startsWith('404'), message || 'no error thrown');`,
      hints: ['Replace the fallback with `throw new Error(...)`.'],
      solution: {
        code: `function fetchPrompt(versions, label = null) {
  const want = label ?? 'production';
  const hit = versions.find((v) => v.labels.includes(want));
  if (!hit) throw new Error('404 Not Found: no version has the label "' + want + '"');
  return hit.version;
}

const versions = ai.supportPromptRegistry().versions('support-agent');
console.log(fetchPrompt(versions), fetchPrompt(versions, 'latest'));
`,
        explanation: 'A silent fallback turns a typo ("prodution") into the wrong prompt in production. Langfuse returns 404 for a missing label for this reason; your own wrappers should too.',
      },
    },
    {
      id: 'lf-build-summary',
      type: 'build',
      difficulty: 'hard',
      title: 'Trace totals from observations',
      task: 'Write `totals(observations)` returning `{ generations, inputTokens, outputTokens, cost, errors }`: count generation observations and sum their `usage.input`, `usage.output` and `cost`; count observations whose `level` is "ERROR". Round cost to 6 decimals.',
      expected: 'The "help" trace: 4 generations, 2,611 + 104 tokens, $0.003027, 0 errors; the "loop" trace has 9 errors.',
      starter: `function totals(observations) {
  return { generations: 0, inputTokens: 0, outputTokens: 0, cost: 0, errors: 0 };
}

const help = ai.toObservations(ai.presetTrace('help'));
const loop = ai.toObservations(ai.presetTrace('loop'));
console.log(totals(help), totals(loop));
`,
      checkCode: `const h = totals(help);
ai.checkEqual('generations', h.generations, 4);
ai.checkEqual('input tokens', h.inputTokens, 2611);
ai.checkEqual('output tokens', h.outputTokens, 104);
ai.checkClose('cost', h.cost, 0.003027, 1e-9);
ai.checkEqual('errors in the loop trace', totals(loop).errors, 9);
ai.checkEqual('agrees with the course', totals(loop).inputTokens, ai.traceSummary(loop).inputTokens);`,
      hints: ['Filter `o.type === \'generation\'`.', 'Math.round(cost * 1e6) / 1e6.'],
      solution: {
        code: `function totals(observations) {
  const gens = observations.filter((o) => o.type === 'generation');
  const sum = (f) => gens.reduce((s, g) => s + f(g), 0);
  return {
    generations: gens.length,
    inputTokens: sum((g) => g.usage.input),
    outputTokens: sum((g) => g.usage.output),
    cost: Math.round(sum((g) => g.cost) * 1e6) / 1e6,
    errors: observations.filter((o) => o.level === 'ERROR').length,
  };
}

const help = ai.toObservations(ai.presetTrace('help'));
const loop = ai.toObservations(ai.presetTrace('loop'));
console.log(totals(help), totals(loop));
`,
        explanation: 'Count tokens on generations only: an agent-level observation that also reports a total would count them twice. This is what a trace view\u2019s header shows.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is a Langfuse "generation"?',
      options: [
        { text: 'An observation for a model call, with model, token usage and cost', correct: true, explain: 'The other types cover tools, retrieval, agents and more.' },
        { text: 'A new version of a prompt', explain: 'Prompt versions are separate from traces.' },
        { text: 'A whole request', explain: 'That is a trace.' },
      ],
    },
    {
      question: 'Why does Langfuse return 404 for a prompt label that no version has?',
      options: [
        { text: 'So a wrong label is a visible error instead of the wrong prompt being served', correct: true, explain: 'There is no fallback to production or latest.' },
        { text: 'Labels are optional decoration', explain: 'They decide what is served.' },
        { text: 'Only production is allowed', explain: 'Any labels can be created.' },
      ],
    },
    {
      question: 'Where do user and session IDs belong when you send OpenTelemetry spans to Langfuse?',
      options: [
        { text: 'On every span of the trace', correct: true, explain: 'Filters and aggregations work on observations.' },
        { text: 'Only on the root span', explain: 'Filters then miss the other observations.' },
        { text: 'In the prompt text', explain: 'That sends them to the model.' },
      ],
    },
    {
      question: 'With LANGFUSE_SAMPLE_RATE=0.2, what is kept?',
      options: [
        { text: 'About 20% of traces, each with all its observations', correct: true, explain: 'Sampling is per trace, so trees stay whole.' },
        { text: '20% of the observations of every trace', explain: 'That would break traces apart.' },
        { text: 'Only traces with errors', explain: 'That is tail sampling; this setting is random per trace.' },
      ],
    },
  ],

  checks: [
    { id: 'prompt-default', compute: async () => { const r = supportPromptRegistry(); return [r.get('support-agent').version, r.get('support-agent', { label: 'latest' }).version, r.get('support-agent', { label: 'staging' }).version, r.versions('support-agent').length]; }, expected: [3, 4, 4, 4] },
    { id: 'help', compute: async () => { const s = traceSummary(await helpObs()); return [s.observations, s.byType, s.inputTokens, s.outputTokens, Math.round(s.cost * 1e6) / 1e6]; }, expected: [11, { agent: 1, guardrail: 1, generation: 4, tool: 3, embedding: 1, retriever: 1 }, 2611, 104, 0.003027] },
    { id: 'propagate', compute: async () => [observationsForUser(await helpObs(), 'cus-asha').length, observationsForUser(await helpObs({ propagate: false }), 'cus-asha').length], expected: [11, 1] },
    { id: 'session', compute: async () => { const s = buildSession({ llm: await llm() }); return [s.traces.length, s.traces.reduce((a, t) => a + t.summary.observations, 0), Math.round(s.cost * 1e6) / 1e6, Math.round(s.latencyMs / 100) / 10]; }, expected: [3, 21, 0.005701, 7.9] },
    { id: 'labels', compute: async () => { const r = supportPromptRegistry(); const a = r.get('support-agent').version; r.setLabels('support-agent', 4, ['production']); const b = r.get('support-agent').version; r.setLabels('support-agent', 2, ['production']); const c = r.get('support-agent').version; let e = ''; try { r.get('support-agent', { label: 'canary' }); } catch (x) { e = x.message.slice(0, 13); } return [a, b, c, e]; }, expected: [3, 4, 2, '404 Not Found'] },
    { id: 'flush', compute: async () => [shortLivedJob({}).created, shortLivedJob({}).sent, shortLivedJob({}).lost, shortLivedJob({ flushOnExit: true }).lost], expected: [84, 50, 34, 0] },
    { id: 'sampling', compute: async () => { const s = samplingEffect(dayTraces({ llm: await llm() }).map((x) => x.trace), 0.2); return [s.traces, s.traceLevel.orphans, s.perSpan.orphans]; }, expected: [2000, 0, 1831] },
    { id: 'scores', compute: async () => [makeScore({ name: 'user_feedback', value: 1, traceId: 't' }).dataType, makeScore({ name: 'resolved', value: true, traceId: 't' }).dataType, makeScore({ name: 'review', value: 'partially correct', traceId: 't' }).dataType], expected: ['NUMERIC', 'BOOLEAN', 'CATEGORICAL'] },
  ],
};
