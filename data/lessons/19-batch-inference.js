// Lesson #113 — Batch Inference.

import { batchExperiment, reviewJob, batchLine, splitBatches, checkCustomIds, runBatch, matchResults, BATCH_LIMITS, CUSTOM_ID, ERROR_RATES } from '../../engine/production/batch.js';

const d2 = (x) => Math.round(x * 100) / 100;
const pct = (x) => Math.round(x * 1000) / 10;

export default {
  id: 'batch-inference',
  topic: 113,
  title: 'Batch Inference',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 30,
  summary: 'Work that nobody is waiting for (classifying yesterday\u2019s reviews, summarizing tickets, running an evaluation) does not need an answer in a second. Batch APIs take thousands of requests in one job and return the results within a day at a lower price: both Anthropic\u2019s Message Batches API and OpenAI\u2019s Batch API documented 50% off when this lesson was checked. This lesson runs 10,000 reviews through a simulated batch service shaped like those APIs: half the price of real-time calls, most results within the hour but the job done only after the slowest, results in any order, and a few failures to retry or fix.',
  objectives: [
    'Decide which work belongs in a batch job, from its latency needs and volume.',
    'Build a batch correctly: unique custom_ids, size and request limits, results matched by id, not by position.',
    'Handle the four result types and plan the retry of what failed.',
  ],
  prerequisites: ['token-pricing', 'throughput-vs-latency'],
  related: ['async-job-pipelines', 'provider-rate-limits', 'cost-optimization', 'golden-datasets', 'prompt-caching'],
  keyTerms: [
    { term: 'batch inference', definition: 'Sending many independent requests as one job, processed when the provider has capacity, with results collected later.' },
    { term: 'custom_id', definition: 'Your identifier for each request in a batch. Results come back with it, in any order, so it is how you match them to inputs.' },
    { term: 'completion window', definition: 'How long the provider may take: 24 hours in both batch APIs checked. Requests not done by then expire.' },
    { term: 'JSONL', definition: 'JSON Lines: one JSON object per line. Batch inputs and results use it.' },
    { term: 'result type', definition: 'What happened to one batch request: succeeded, errored, canceled or expired (Message Batches API names).' },
  ],
  checked: [
    { subject: 'Message Batches API: 50% of standard prices; up to 100,000 requests or 256 MB; most within 1 hour; results when all are done or after 24 hours; expiry at 24 hours; results kept 29 days; custom_id 1–64 characters [a-zA-Z0-9_-]; result types succeeded/errored/canceled/expired (only succeeded billed); results in any order, match by custom_id; prompt caching best-effort, discounts stack', version: 'platform.claude.com docs', date: '2026-12-21', source: 'platform.claude.com/docs/en/build-with-claude/batch-processing.md; about-claude/pricing.md' },
    { subject: 'OpenAI Batch API: 50% discount; completion window 24h; JSONL lines with custom_id, method, url, body; up to 50,000 requests and 200 MB; output order may differ; expired requests cancelled, completed ones billed', version: 'developers.openai.com/api/docs/guides/batch', date: '2026-12-21', source: 'developers.openai.com/api/docs/guides/batch (stored copy read 2026-12-21)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Send 10,000 classification jobs to a batch API overnight; results arrive later, usually at a lower price.' },
      { type: 'p', text: 'Posting parcels by economy mail instead of courier: you hand over the whole sack at once, it arrives within a few days instead of today, and it costs much less. You would not send a birthday present due tomorrow that way.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'With [[batch inference]] you upload a file of requests and get back a file of results. Each line of the input is one ordinary request plus a [[custom_id]]; the provider works through them when it has spare capacity, within a [[completion window]], and charges less for the patience. When this lesson was checked (2026-12-21) both Anthropic\u2019s Message Batches API ("all usage is charged at 50 percent of the standard API prices") and OpenAI\u2019s Batch API ("50% cost discount compared to synchronous APIs") offered half price, with a 24-hour window.' },
      { type: 'code', lang: 'json', readOnly: 'One request line, in the Message Batches shape (model name replaced)', code: `{"custom_id":"review-00001","params":{"model":"small-model","max_tokens":50,"system":"Classify this Acme Cycles product review. Reply with JSON: {\\"sentiment\\":\\"positive|neutral|negative\\",\\"topic\\":\\"delivery|quality|price|service|other\\"}.","messages":[{"role":"user","content":"Terrible support: the price was lower than in the store."}]}}`, notes: [{ line: 1, text: 'custom_id must be unique in the batch and match ^[a-zA-Z0-9_-]{1,64}$ (Message Batches API). OpenAI\u2019s lines carry custom_id, method, url and body instead of params.' }] },
      { type: 'p', text: 'Limits differ by provider: a Message Batch holds up to 100,000 requests or 256 MB; an OpenAI batch up to 50,000 requests and a 200 MB file. Larger jobs are split into several batches.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation: 10,000 invented product reviews (about 180 input tokens each, 18 output), classified at the module\u2019s illustrative large-model prices. The service finishes most requests within an hour and a few within six hours, rejects 0.1% as invalid and fails 0.2% with server errors (rates invented), and returns results in the order they finish.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Half the price.** The 10,000 reviews cost $2.52 through the real-time API and $1.26 as a batch.',
        '**No rate-limit juggling.** Sending 10,000 real-time requests means pacing them under your limits (Provider Rate Limits); a batch is one upload. Batches have limits of their own, separate from real-time traffic.',
        '**Real-time capacity stays free** for customers who are waiting.',
        '**Lots of AI work is not interactive**: evaluations, labelling, summaries, embeddings of a document store, nightly reports.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'In the simulation 97.75% of requests finish within the first hour. When can you download the results of the batch?', checkId: 'ended', options: [
        { text: 'When the last request finishes: after about 7 hours here', correct: true, explain: 'Results are available "when all messages have completed or after 24 hours, whichever comes first". The 225 slow requests decide when the job ends (418 minutes).' },
        { text: 'After one hour', explain: 'The batch is still in progress while any request is.' },
        { text: 'Request by request as they finish', explain: 'Batch results are fetched once processing has ended.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: '10,000 reviews (simulated service, illustrative prices).', head: ['', 'Real-time API (1,000 requests/min)', 'Batch'], rows: [
        ['Cost', '$2.52', '$1.26 (50%)'],
        ['Time until all results', 'About 10 minutes of sending', '418 minutes (most within 60)'],
        ['Failures to handle', 'Per request, as they happen', '7 invalid, 13 server errors, after the batch ends'],
      ] },
      { type: 'p', text: '**Results come back in any order.** Both providers say so (the Message Batches docs: results "might not match the ordering of requests"). Matching results to inputs by position put the wrong label on 8,269 of the 9,980 reviews in the simulation; matching by custom_id, on none.' },
      { type: 'p', text: '**Four [[result type]]s.** succeeded (billed), errored, canceled and expired (none of the three billed). An errored request is either invalid (an invalid_request_error: fix the request before sending it again) or a server error (send it again as is). In the simulation the first batch had 9,980 succeeded, 7 invalid, 13 server errors and 0 expired; the 13 went into a second batch that succeeded in 54 minutes for $0.0018.' },
      { type: 'worked', title: 'A job of 120,000 reviews', checkId: 'split', steps: [
        { text: 'Message Batches limit 100,000 requests: batches needed', value: '2' },
        { text: 'OpenAI limit 50,000 requests: batches needed', value: '3' },
        { text: 'Size of the 10,000-line file here (about 343 bytes a line)', value: 'about 3.4 MB' },
      ], result: 'Request limits bind long before size limits for short requests like these; long documents hit the size limit first.' },
      { type: 'callout', kind: 'tip', title: 'Discounts stack', text: 'The Message Batches docs say prompt caching works in batches and the two discounts stack, with cache hits "on a best-effort basis" because requests are processed concurrently and in any order. Put the long shared instruction first and identical in every request; the docs suggest the 1-hour cache duration for batches with shared context.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'How long a batch takes depends on the provider\u2019s load: the Message Batches docs say "most batches" finish within an hour, and that under heavy demand more requests may expire after 24 hours. Design for the worst case: nothing downstream should assume results before the window ends, and expired requests go into the next batch. Results are kept for a limited time (29 days for Message Batches), so download and store them.' },
    ],
    visual: [
      { type: 'p', text: 'The batch from creation to the end, then the retry of what failed.' },
      { type: 'viz', id: 'batch-inference' },
    ],
    code: [
      { type: 'p', text: '`ai.reviewJob({ n })`, `ai.batchLine(review)`, `ai.splitBatches(lines, limits)`, `ai.checkCustomIds(ids)`, `ai.runBatch(reviews)`, `ai.matchResults(reviews, results, by)` and `ai.batchExperiment()` are in the playground; `ai.production.batchLimits` has both providers\u2019 limits.' },
      { type: 'playground', examples: [
        { id: 'bi-run', title: 'Run a batch', description: '1,000 reviews through the simulated service.', code: `const reviews = ai.reviewJob({ n: 1000 });
const r = ai.runBatch(reviews);
console.log(r.counts, 'ended after', r.endedAtMin.toFixed(0), 'min');
console.log('batch $' + r.cost.toFixed(3), 'vs real-time $' + r.fullPriceCost.toFixed(3));
console.log('first results:', r.results.slice(0, 3).map((x) => x.custom_id));
` },
        { id: 'bi-order', title: 'Order matters', description: 'Match by position or by custom_id.', code: `const reviews = ai.reviewJob({ n: 1000 });
const { results } = ai.runBatch(reviews);
console.log('wrong labels by position:', ai.matchResults(reviews, results, 'position'));
console.log('wrong labels by custom_id:', ai.matchResults(reviews, results, 'custom_id'));
` },
        { id: 'bi-split', title: 'Limits', description: 'Split a big job.', code: `const lines = ai.reviewJob({ n: 120000 }).map((r) => ai.batchLine(r));
for (const [name, limits] of Object.entries(ai.production.batchLimits)) {
  console.log(name, ai.splitBatches(lines, limits).map((b) => b.length));
}
console.log(ai.checkCustomIds(['review-1', 'review 2', 'review-1']));
` },
      ] },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only (Message Batches docs, read 2026-12-21; abridged)', code: `for result in client.messages.batches.results(message_batch_id):
    match result.result.type:
        case "succeeded":
            print(f"Success! {result.custom_id}")
        case "errored":
            if result.result.error.error.type == "invalid_request_error":
                # Request body must be fixed before re-sending request
                print(f"Validation error {result.custom_id}")
            else:
                # Request can be retried directly
                print(f"Server error {result.custom_id}")
        case "expired":
            print(f"Request expired {result.custom_id}")`, notes: [{ line: 1, text: 'Results are streamed back once the batch has ended.' }, { line: 6, text: 'Invalid requests need fixing; server errors and expired requests can go into the next batch as they are.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Batch API', 'Half price (when checked); no pacing', 'Results within 24 h; the slowest request decides'],
        ['Real-time API, paced', 'Results in minutes', 'Full price; must stay under rate limits'],
        ['Several smaller batches', 'Earlier partial results; smaller retries', 'More jobs to track'],
        ['Your own GPUs overnight', 'Uses idle capacity (GPU vs API Cost)', 'You run it'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Matching results by position.** Results arrive in any order.',
        '**Duplicate or invalid custom_ids.** Use a stable id from your data (review-00001).',
        '**Retrying invalid requests unchanged.** They fail again; fix them first.',
        '**Promising results in an hour.** "Most" batches is not all; plan for the window.',
        '**Batching what a user is waiting for.** A batch is for work with no one waiting.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Batch APIs trade speed for price: half price at both providers when checked, results within 24 hours.',
        'The job ends when its slowest request does: 418 minutes here although 97.75% finished in the first hour.',
        'Match results by custom_id; by position, 8,269 of 9,980 labels landed on the wrong review.',
        'Fix invalid requests; resend server errors and expired requests in the next batch.',
        'Split jobs at the provider\u2019s limits (100,000 or 50,000 requests).',
      ] },
    ],
  },

  exercises: [
    {
      id: 'bi-easy-price',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Half price',
      task: 'A job costs $2.52 through the real-time API. What does it cost as a batch at 50% of the standard price?',
      expected: 'Dollars.',
      answer: 1.26,
      tolerance: 0.005,
      verify: () => d2(batchExperiment().first.cost),
      hints: ['Half.'],
      solution: { explanation: '**$1.26**. Only succeeded requests are billed.' },
    },
    {
      id: 'bi-easy-fit',
      type: 'design',
      difficulty: 'easy',
      title: 'Batch or not?',
      task: 'Which task belongs in a batch job?',
      expected: 'One option.',
      options: [
        { text: 'Re-scoring the 24-case golden set against a new prompt overnight', correct: true, why: 'Nobody waits; the results are needed tomorrow.' },
        { text: 'Answering a customer in the chat', why: 'Someone is waiting now.' },
        { text: 'Checking a payment before showing a confirmation', why: 'Blocks a user action.' },
      ],
      hints: ['Who is waiting for the answer?'],
      solution: { explanation: '**The evaluation run.** Evaluations, labelling and reports are the classic batch jobs.' },
    },
    {
      id: 'bi-medium-split',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How many batches?',
      task: 'You have 230,000 requests, each a few hundred bytes. How many batches does OpenAI\u2019s limit of 50,000 requests per batch require?',
      expected: 'Batches.',
      answer: 5,
      tolerance: 0,
      verify: () => Math.ceil(230000 / BATCH_LIMITS.openai.maxRequests),
      hints: ['Divide and round up.'],
      solution: { explanation: '230,000 ÷ 50,000 = 4.6 → **5** batches (3 with the 100,000 limit of Message Batches).' },
    },
    {
      id: 'bi-medium-retry',
      type: 'predict',
      difficulty: 'medium',
      title: 'Which failures to resend?',
      task: 'The batch ended with 7 invalid requests, 13 server errors and 0 expired. What goes into the next batch as it is?',
      expected: 'One option.',
      options: [
        { text: 'The 13 server errors', correct: true, why: 'Server errors can be resent unchanged; invalid requests fail again until fixed.' },
        { text: 'All 20', why: 'The 7 invalid ones would fail again.' },
        { text: 'Nothing: the batch is done', why: 'Every request needs a result.' },
      ],
      verify: () => (batchExperiment().retried === 13 ? 'The 13 server errors' : 'All 20'),
      hints: ['Which error is about the request itself?'],
      solution: { explanation: '**The 13 server errors** (and any expired requests). They all succeeded in the second batch.' },
    },
    {
      id: 'bi-medium-hour',
      type: 'calculate',
      difficulty: 'medium',
      title: 'After the first hour',
      task: '97.75% of the 10,000 requests finished within an hour. How many were still running after it?',
      expected: 'Requests.',
      answer: 225,
      tolerance: 0,
      verify: () => batchExperiment().first.results.filter((r) => r.finishedAtMin > 60).length,
      hints: ['10,000 × (1 − 0.9775).'],
      solution: { explanation: '**225**, and the batch cannot be downloaded until the last of them finishes.' },
    },
    {
      id: 'bi-build-match',
      type: 'build',
      difficulty: 'hard',
      title: 'Match results to inputs',
      task: 'Write `collect(inputs, results)`: inputs are `{ id, text }`, results are `{ custom_id, type, label }` in any order. Return `{ labels, retry, fix }`: labels maps each input id to its label (succeeded only), retry lists ids with type "errored-server" or "expired", fix lists ids with type "errored-invalid". Keep the input order in retry and fix.',
      expected: 'Labels by id regardless of result order; retry and fix in input order.',
      starter: `function collect(inputs, results) {
  const labels = {};
  results.forEach((r, i) => { labels[inputs[i].id] = r.label; });
  return { labels, retry: [], fix: [] };
}
`,
      checkCode: `const inputs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
const results = [
  { custom_id: 'c', type: 'succeeded', label: 'neg' },
  { custom_id: 'a', type: 'succeeded', label: 'pos' },
  { custom_id: 'd', type: 'errored-invalid' },
  { custom_id: 'b', type: 'expired' },
];
const out = collect(inputs, results);
ai.checkEqual('labels by id', out.labels, { a: 'pos', c: 'neg' });
ai.checkEqual('retry', out.retry, ['b']);
ai.checkEqual('fix', out.fix, ['d']);`,
      hints: ['Build a map from custom_id to result first.', 'Walk the inputs in order to fill retry and fix.'],
      solution: {
        code: `function collect(inputs, results) {
  const byId = new Map(results.map((r) => [r.custom_id, r]));
  const labels = {};
  const retry = [];
  const fix = [];
  for (const input of inputs) {
    const r = byId.get(input.id);
    if (!r) continue;
    if (r.type === 'succeeded') labels[input.id] = r.label;
    else if (r.type === 'errored-invalid') fix.push(input.id);
    else retry.push(input.id);
  }
  return { labels, retry, fix };
}
`,
        explanation: 'The starter assumed results come back in input order; in the simulation that put 8,269 labels on the wrong review.',
      },
    },
    {
      id: 'bi-fix-ids',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Valid custom_ids',
      task: '`toCustomId(review)` builds an id from the review\u2019s title for readability, but titles have spaces and punctuation and can be long or repeated. Rewrite it to return "review-" plus the review\u2019s numeric `n`, padded to 5 digits, which is always valid and unique.',
      expected: '{ n: 42, title: "Great bike!" } → "review-00042".',
      starter: `function toCustomId(review) {
  return review.title.toLowerCase();
}
`,
      checkCode: `const pattern = /^[a-zA-Z0-9_-]{1,64}$/;
ai.checkEqual('padded number', toCustomId({ n: 42, title: 'Great bike!' }), 'review-00042');
ai.check('valid format', pattern.test(toCustomId({ n: 7, title: 'Arrived late, again…' })));
ai.check('unique for repeated titles', toCustomId({ n: 1, title: 'Nice' }) !== toCustomId({ n: 2, title: 'Nice' }));`,
      hints: ['String(n).padStart(5, "0").'],
      solution: {
        code: `function toCustomId(review) {
  return 'review-' + String(review.n).padStart(5, '0');
}
`,
        explanation: 'An id from your own data (a row number, a database key) is stable across retries, so a resent request keeps its id and you can tell it apart.',
      },
    },
  ],

  quiz: [
    {
      question: 'What did both batch APIs offer when checked, in exchange for waiting?',
      options: [
        { text: '50% of the standard price, with results within a 24-hour window', correct: true, explain: 'Re-check current terms before relying on them.' },
        { text: 'Faster answers', explain: 'Batches are slower to finish than real-time calls.' },
        { text: 'Unlimited requests', explain: 'Each has per-batch limits and its own rate limits.' },
      ],
    },
    {
      question: 'Why must results be matched by custom_id?',
      options: [
        { text: 'Results can come back in any order', correct: true, explain: 'Both providers document it.' },
        { text: 'custom_ids make the batch cheaper', explain: 'They are for matching.' },
        { text: 'Positions are renumbered', explain: 'Order simply is not preserved.' },
      ],
    },
    {
      question: 'Which result types are billed in the Message Batches API?',
      options: [
        { text: 'Only succeeded', correct: true, explain: 'errored, canceled and expired requests are not billed.' },
        { text: 'All four', explain: 'Only succeeded.' },
        { text: 'succeeded and errored', explain: 'Errored requests are not billed.' },
      ],
    },
    {
      question: 'Why did the simulated batch take 418 minutes when almost all requests finished in the first hour?',
      options: [
        { text: 'The batch ends when its slowest request does', correct: true, explain: 'Results are available only when all have finished (or the window ends).' },
        { text: 'The upload was slow', explain: 'The file is about 3.4 MB.' },
        { text: 'Rate limits', explain: 'The batch is not paced by real-time limits.' },
      ],
    },
  ],

  checks: [
    { id: 'costs', compute: () => { const e = batchExperiment(); return [d2(e.sync.cost), d2(e.first.cost), e.sync.minutes]; }, expected: [2.52, 1.26, 10] },
    { id: 'ended', compute: () => { const e = batchExperiment(); return [pct(e.finishedWithinHour * 100) / 100, Math.round(e.first.endedAtMin), e.first.results.filter((r) => r.finishedAtMin > 60).length]; }, expected: [97.75, 418, 225] },
    { id: 'counts', compute: () => { const e = batchExperiment(); return [e.first.counts.succeeded, e.first.counts['errored-invalid'], e.first.counts['errored-server'], e.first.counts.expired, e.second.counts.succeeded, Math.round(e.second.endedAtMin), Math.round(e.second.cost * 10000) / 10000]; }, expected: [9980, 7, 13, 0, 13, 54, 0.0018] },
    { id: 'order', compute: () => [batchExperiment().wrongByPosition, batchExperiment().wrongById], expected: [8269, 0] },
    { id: 'split', compute: () => [Math.ceil(120000 / BATCH_LIMITS.anthropic.maxRequests), Math.ceil(120000 / BATCH_LIMITS.openai.maxRequests), Math.round(batchExperiment().bytes / 10000), Math.round(batchExperiment().bytes / 1e5) / 10], expected: [2, 3, 343, 3.4] },
    { id: 'reviews', compute: () => { const r = batchExperiment().reviews; return [r.length, Math.round(r.reduce((s, x) => s + x.inputTokens, 0) / r.length), r[0].outputTokens]; }, expected: [10000, 180, 18] },
    { id: 'rates', compute: () => [ERROR_RATES.invalid, ERROR_RATES.server], expected: [0.001, 0.002] },
    { id: 'limits', compute: () => [BATCH_LIMITS.anthropic.maxRequests, BATCH_LIMITS.anthropic.maxBytes / 1024 / 1024, BATCH_LIMITS.openai.maxRequests, BATCH_LIMITS.openai.maxBytes / 1024 / 1024, BATCH_LIMITS.anthropic.windowHours, BATCH_LIMITS.anthropic.discount], expected: [100000, 256, 50000, 200, 24, 0.5] },
    { id: 'ids', compute: () => [CUSTOM_ID.test('review-00001'), checkCustomIds(['a b']).ok, JSON.parse(batchLine(reviewJob({ n: 1 })[0])).custom_id], expected: [true, false, 'review-00001'] },
    { id: 'line-size', compute: () => Math.round(batchExperiment().bytes / 10000), expected: 343 },
    { id: 'small-run', compute: () => { const rv = reviewJob({ n: 300 }); const r = runBatch(rv); return [r.cost * 2 === r.fullPriceCost, matchResults(rv, r.results, 'custom_id'), splitBatches(['x', 'y', 'z'], { maxRequests: 2, maxBytes: 99 }).length]; }, expected: [true, 0, 2] },
  ],
};
