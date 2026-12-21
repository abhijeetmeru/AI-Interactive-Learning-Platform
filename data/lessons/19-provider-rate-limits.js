// Lesson #115 — Provider Rate Limits.

import { runRateLimits, rateComparison, rateTraffic, createBucket, LIMITS, CLIENTS } from '../../engine/production/rate-limits.js';

const r1 = (x) => Math.round(x * 10) / 10;
const by = () => Object.fromEntries(rateComparison().map((r) => [r.client, r]));

export default {
  id: 'provider-rate-limits',
  topic: 115,
  title: 'Provider Rate Limits',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'Providers limit how many requests and tokens you may send per minute, and answer "429 Too Many Requests" past the limit. The Claude API documents limits on requests, input tokens and output tokens per minute, enforced with token buckets that refill continuously. This lesson replays ten simulated minutes in which a batch script sends 400 requests at once into steady chat traffic, against six client strategies. Failing on 429 lost 362 requests; retrying at once hammered the provider with 3,974 rejections; backoff with jitter lost 107 but delayed chat users; only a limiter in the client, with chat before batch work, got everything through with a single 429.',
  objectives: [
    'Explain how token-bucket rate limits work and why a burst can be refused under a per-minute limit.',
    'Handle 429 responses with retry-after, capped exponential backoff and jitter, and say what retries cannot fix.',
    'Keep under the limit on purpose with a client-side limiter and priorities, and use the headers providers send.',
  ],
  prerequisites: ['model-fallbacks', 'batch-inference'],
  related: ['async-job-pipelines', 'multi-tenant-design', 'token-budgets', 'prompt-caching', 'throughput-vs-latency'],
  keyTerms: [
    { term: 'rate limit', definition: 'A cap on how much you may send per unit of time: requests per minute (RPM), input tokens per minute (ITPM), output tokens per minute (OTPM).' },
    { term: 'token bucket', definition: 'A counter that refills at a steady rate up to a maximum. Each request takes from it; when it is empty, requests are refused until it refills.' },
    { term: '429', definition: 'The HTTP status "Too Many Requests". With a rate limit it usually comes with a retry-after header saying how many seconds to wait.' },
    { term: 'jitter', definition: 'Randomness added to retry delays so clients that failed together do not all retry at the same moment.' },
    { term: 'client-side limiter', definition: 'A token bucket in your own code that holds requests back so you never exceed the provider\u2019s limit in the first place.' },
  ],
  checked: [
    { subject: 'Claude API rate limits: RPM, ITPM and OTPM per model class; token bucket ("continuously replenished up to your maximum limit, rather than being reset at fixed intervals"); 60 RPM may be enforced as 1 request per second; 429 with retry-after; cache reads do not count toward ITPM; OTPM counts only generated tokens; ramp limits; anthropic-ratelimit-* headers (limit, remaining, reset in RFC 3339; tokens remaining rounded to the nearest thousand)', version: 'platform.claude.com/docs/en/api/rate-limits', date: '2026-12-21', source: 'platform.claude.com/docs/en/api/rate-limits.md' },
    { subject: 'Claude API SDK retries: 2 retries by default, retry-after or exponential backoff from 0.5 to 8 seconds; x-should-retry', version: 'platform.claude.com/docs/en/api/errors', date: '2026-12-21', source: 'platform.claude.com/docs/en/api/errors.md' },
    { subject: '"Exponential Backoff And Jitter": full, equal and decorrelated jitter compared; equal jitter the worst; jittered backoff recommended for remote clients', version: 'AWS Architecture Blog, Marc Brooker, 4 March 2015', date: '2026-12-21', source: 'aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/ (stored copy; the formulas are images and were not read)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'The provider allows N requests or tokens per minute; handle "429 Too Many Requests" with backoff and a queue.' },
      { type: 'p', text: 'A ticket barrier that lets one person through every second. A coach party of 40 arriving at once does not get through faster by pushing; they get through faster by forming a queue, and the commuters behind them get through faster if staff wave them past the party.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[rate limit]] caps your traffic. The Claude API measures three per model class: requests per minute (RPM), input tokens per minute (ITPM) and output tokens per minute (OTPM); past any of them, you get a [[429]] that says which, usually with a retry-after header. It enforces them with the [[token bucket]] algorithm, so "your capacity is continuously replenished up to your maximum limit, rather than being reset at fixed intervals", and limits may apply over short intervals: the docs give "60 requests per minute (RPM) might be enforced as 1 request per second". A burst can be refused even when the minute\u2019s total is fine.' },
      { type: 'worked', title: 'A bucket of 10 that refills 2 per second, starting empty', checkId: 'bucket', steps: [
        { text: 'At t = 0, take 1', value: 'refused (empty)' },
        { text: 'Wait for 3 to be available', value: '1.5 s' },
        { text: 'At t = 1.5, take 3', value: 'allowed, bucket back to 0' },
        { text: 'After a long quiet period', value: 'full at 10, never more' },
      ], result: 'The bucket\u2019s size is the burst you may send at once; its refill rate is the average you may sustain.' },
      { type: 'p', text: 'Two details from the Claude docs change the arithmetic: tokens read from the prompt cache do not count toward ITPM (the docs\u2019 example: a 2,000,000 ITPM limit with an 80% cache hit rate processes 10,000,000 input tokens a minute), and OTPM counts tokens as they are generated, so a large max_tokens costs nothing against it.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation uses illustrative limits: 600 requests and 300,000 input tokens per minute, as buckets holding 10 seconds\u2019 worth. Traffic: 2 chat requests per second for 10 minutes (1,200 requests, about 1,275 input tokens each, half the token limit), and at 60 s a script sends 400 batch requests (481,782 input tokens) at once.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Limits are part of the contract.** Every provider has them, and new accounts start low.',
        '**Your own traffic is the usual cause.** A batch job, a backfill, a retry loop or a new feature launch.',
        '**429s are not free.** Each rejected attempt is a round trip, and naive retries make the overload worse.',
        '**Shared limits mean shared pain.** One script\u2019s burst delays every customer on the same key (Multi-tenant Design).',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'The client retries a 429 at once, up to 10 times. Compared with not retrying at all (362 requests lost, 362 rejections), what happens?', checkId: 'immediate', options: [
        { text: '360 lost, 3,974 rejections', correct: true, explain: 'Retrying at once just asks again while the bucket is still empty: eleven times the 429s for 2 more requests through.' },
        { text: 'Nothing is lost', explain: 'Ten fast retries span half a second; the bucket needs far longer to refill.' },
        { text: 'Fewer rejections', explain: 'Every immediate retry is another rejection.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: 'Ten minutes, 1,600 requests, illustrative limits (simulated).', head: ['Client', 'Never got through', 'of them chat', '429 responses', 'Chat p95 wait', 'Batch finished at'], rows: [
        ['Send; a 429 is an error', '362', '2', '362', '0.0 s', '60 s'],
        ['Retry at once (up to 10 times)', '360', '2', '3,974', '0.0 s', '60 s'],
        ['Exponential backoff, no jitter', '179', '2', '2,735', '0.0 s', '187 s'],
        ['Exponential backoff with full jitter', '107', '14', '2,899', '0.8 s', '164 s'],
        ['Wait as long as retry-after says', '344', '2', '3,181', '0.0 s', '68 s'],
        ['Client-side limiter, chat before batch', '0', '0', '1', '0.7 s', '240 s'],
      ] },
      { type: 'p', text: '**Backoff** (wait 1 s, 2 s, 4 s … capped at 32 s, up to 8 retries) gives the bucket time to refill, but every request that failed at the same moment retries at the same moment, in waves. **[[jitter]]** spreads them: each waits a random time between 0 and the backoff (Brooker\u2019s "full jitter"). It got the most batch requests through, and it shows the cost of retries competing with live traffic: retried batch requests, spread over the minutes, took tokens chat requests needed, and 14 chat requests ran out of retries.' },
      { type: 'p', text: '**retry-after alone** did badly here: the header says when the bucket will have room for one request, and all 400 waiting requests read the same number and came back together. Honour it as the minimum wait, and add jitter on top.' },
      { type: 'p', text: '**Retries cannot create capacity.** The batch needed 481,782 tokens; with chat using half the limit, the spare capacity was about 2,450 tokens a second, so the batch could not finish much before minute 4 however it retried. A client with limited patience (8 retries, about 2 minutes) loses what is still waiting. The SDK\u2019s default (2 retries, 0.5 to 8 s) is meant for blips; in this burst it lost 358 requests.' },
      { type: 'p', text: '**A [[client-side limiter]]** keeps its own copy of the buckets and holds requests in a queue until they fit, with chat ahead of batch work. Nothing was lost, chat waited at most 2.3 s, and the batch finished at 240 s, close to the fastest the spare capacity allowed. The one 429 came from a rounding difference between the two copies of the bucket and was retried.' },
      { type: 'callout', kind: 'tip', title: 'Read the headers', text: 'The Claude API returns anthropic-ratelimit-requests-remaining, -input-tokens-remaining, -output-tokens-remaining and their -limit and -reset values on responses (token counts rounded to the nearest thousand). A limiter can use them to stay in step with the provider\u2019s view instead of guessing.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Providers have more than one limit: per model, per organization and per workspace, plus ramp limits that refuse sudden growth (the Claude docs\u2019 error code ramp_limit_exceeded) and monthly spend caps whose 429 has no retry-after and keeps failing until the month ends. Distinguish them by the error code, not the status alone. With several servers, a limiter needs shared state (or each server gets its share). For large offline jobs, the Batch API has its own limits and avoids competing with live traffic at all.' },
    ],
    visual: [
      { type: 'p', text: 'The six clients on the same burst, one per step.' },
      { type: 'viz', id: 'provider-rate-limits' },
    ],
    code: [
      { type: 'p', text: '`ai.createBucket(capacity, perSecond, level)`, `ai.runRateLimits({ client, maxRetries, base, cap })` and `ai.production.rateLimits` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'rl-clients', title: 'Six clients', description: 'The same burst, six strategies.', code: `for (const client of ['none', 'immediate', 'backoff', 'jitter', 'retry-after', 'limiter']) {
  const r = ai.runRateLimits({ client });
  console.log(client.padEnd(12), 'lost', r.failed, '429s', r.rejected429, 'chat p95 wait', r.chatP95Wait.toFixed(1), 's');
}
` },
        { id: 'rl-bucket', title: 'A bucket', description: 'Take, wait, refill.', code: `const b = ai.createBucket(10, 2, 0);   // capacity 10, 2 per second, start empty
console.log('t=0 take 1:', b.take(0, 1));
console.log('wait for 3:', b.waitFor(0, 3), 's');
console.log('t=1.5 take 3:', b.take(1.5, 3));
console.log('level at t=100:', b.level(100));
` },
        { id: 'rl-patience', title: 'Patience', description: 'More retries with jitter.', code: `for (const maxRetries of [2, 4, 8, 12]) {
  const r = ai.runRateLimits({ client: 'jitter', maxRetries });
  console.log(maxRetries, 'retries: lost', r.failed, '(chat', r.failedChat + ')');
}
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'Backoff with jitter that honours retry-after (illustrative)', code: `async function withRetries(call, { maxRetries = 8, base = 1, cap = 32 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      if (err.status !== 429 && err.status < 500) throw err;          // not retryable
      if (attempt >= maxRetries) throw err;
      const backoff = Math.min(cap, base * 2 ** attempt);
      const wait = Math.max(err.retryAfterSeconds ?? 0, Math.random() * backoff);
      await sleep(wait * 1000);
    }
  }
}`, notes: [{ line: 6, text: 'Some 429s (a spend cap) never recover by waiting; check the error code too.' }, { line: 9, text: 'retry-after is the minimum; the random part spreads clients out.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Client', 'Gain', 'Cost'], rows: [
        ['Fail on 429', 'Simple, honest', 'Loses every burst'],
        ['Immediate retries', 'Nothing', 'A flood of 429s'],
        ['Backoff without jitter', 'Fewer failures', 'Retries in synchronized waves'],
        ['Backoff with jitter', 'Fewest failures among retry strategies', 'Retries compete with live traffic'],
        ['Client-side limiter + priorities', 'No 429s, chat protected', 'Queueing delay; shared state with several servers'],
        ['Batch API for bulk work', 'Off the real-time limits entirely', 'Results within a day'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Retrying in a tight loop.** It multiplies 429s and helps nobody.',
        '**Backoff without jitter.** Synchronized retries recreate the burst.',
        '**Treating every 429 the same.** A spend cap or ramp limit needs a different response than a rate limit.',
        '**Live and bulk traffic on one queue with no priority.** The batch job decides how long customers wait.',
        '**Planning by requests only.** Token limits bind first for long prompts.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Limits are token buckets: a size (the burst) and a refill rate (the average).',
        'Retrying at once produced 3,974 429s for 2 more successes; backoff needs jitter.',
        'retry-after is a minimum, not a schedule: 400 clients obeying it exactly came back together.',
        'Retries cannot create capacity; a client-side limiter with priorities got all 1,600 requests through.',
        'Read the provider\u2019s headers and error codes; move bulk work to batch APIs.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'rl-easy-wait',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Time to refill',
      task: 'A token bucket refills at 5,000 tokens per second and is empty. How long until a 12,000-token request fits?',
      expected: 'Seconds.',
      answer: 2.4,
      tolerance: 1e-9,
      verify: () => createBucket(50000, 5000, 0).waitFor(0, 12000),
      hints: ['12,000 ÷ 5,000.'],
      solution: { explanation: '**2.4 s**. That is the retry-after a provider would send.' },
    },
    {
      id: 'rl-easy-burst',
      type: 'predict',
      difficulty: 'easy',
      title: 'Under the minute\u2019s limit',
      task: 'Your limit is 60 requests per minute. You send 30 requests in the same second, then nothing for a minute. Can some be refused?',
      expected: 'One option.',
      options: [
        { text: 'Yes: the limit may be enforced over short intervals (the docs\u2019 example: 1 per second)', correct: true, why: 'A token bucket with a small capacity refuses bursts.' },
        { text: 'No: 30 is under 60', why: 'Only if the whole minute\u2019s allowance were available at once.' },
      ],
      hints: ['How big is the bucket?'],
      solution: { explanation: '**Yes.** Spread requests out, or keep your own limiter.' },
    },
    {
      id: 'rl-medium-cache',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Cached tokens and ITPM',
      task: 'Your ITPM limit is 2,000,000. On the Claude API cache reads do not count toward it. With 80% of input tokens read from the cache, how many input tokens per minute can you process in total?',
      expected: 'Tokens per minute.',
      answer: 10000000,
      tolerance: 0.001,
      verify: () => 2000000 / (1 - 0.8),
      hints: ['Only the uncached 20% counts.'],
      solution: { explanation: '2,000,000 ÷ 0.2 = **10,000,000**, the docs\u2019 own example. Prompt caching raises throughput as well as lowering cost.' },
    },
    {
      id: 'rl-medium-retryafter',
      type: 'design',
      difficulty: 'medium',
      title: 'Why did retry-after do badly?',
      task: 'Honouring retry-after exactly lost 344 requests, more than plain backoff (179). Why?',
      expected: 'One option.',
      options: [
        { text: 'All waiting requests got the same short wait and retried together, emptying the bucket again', correct: true, why: 'retry-after says when there is room for one request, not for 400.' },
        { text: 'The header was wrong', why: 'It was the exact time until the bucket had room.' },
        { text: 'retry-after is ignored by providers', why: 'Providers send it to be used.' },
      ],
      verify: () => (by()['retry-after'].failed > by().backoff.failed ? 'All waiting requests got the same short wait and retried together, emptying the bucket again' : 'The header was wrong'),
      hints: ['What did 400 clients do when told "1 second"?'],
      solution: { explanation: 'Use retry-after as a **minimum** and add jitter (and a growing backoff) on top.' },
    },
    {
      id: 'rl-medium-capacity',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Spare capacity',
      task: 'The token limit refills at 5,000 input tokens per second; chat uses about 2,550 per second. Roughly how many seconds does a 481,782-token batch need, using only the spare capacity? (Whole seconds.)',
      expected: 'Seconds.',
      answer: 197,
      tolerance: 1,
      verify: () => Math.round(481782 / (LIMITS.itpm / 60 - 2550)),
      hints: ['Spare = 5,000 − 2,550 per second.'],
      solution: { explanation: '481,782 ÷ 2,450 ≈ **197 s**. Plus the 50,000 tokens already in the bucket, that is why the limiter finished the batch at 240 s after it arrived at 60 s; no retry strategy can do much better.' },
    },
    {
      id: 'rl-build-jitter',
      type: 'build',
      difficulty: 'hard',
      title: 'Backoff with jitter',
      task: 'Write `retryDelay(attempt, retryAfter, random)`: backoff = min(32, 1 × 2^attempt) seconds; return max(retryAfter ?? 0, random × backoff), where random is a number in [0, 1) passed in (so the result is testable).',
      expected: 'attempt 3, no retry-after, random 0.5 → 4; attempt 10 → capped at 32 × random; retry-after 5 with a smaller random part → 5.',
      starter: `function retryDelay(attempt, retryAfter, random) {
  return 2 ** attempt;
}
`,
      checkCode: `ai.checkEqual('attempt 3, half', retryDelay(3, null, 0.5), 4);
ai.checkEqual('capped', retryDelay(10, null, 0.5), 16);
ai.checkEqual('retry-after is the minimum', retryDelay(1, 5, 0.9), 5);
ai.checkEqual('jitter can be zero', retryDelay(4, null, 0), 0);`,
      hints: ['Cap before multiplying by random.', 'Math.max with retryAfter ?? 0.'],
      solution: {
        code: `function retryDelay(attempt, retryAfter, random) {
  const backoff = Math.min(32, 1 * 2 ** attempt);
  return Math.max(retryAfter ?? 0, random * backoff);
}
`,
        explanation: 'Full jitter from Brooker\u2019s post, with the provider\u2019s retry-after as a floor. Pass Math.random() in production; a parameter keeps it testable.',
      },
    },
    {
      id: 'rl-fix-limiter',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Chat before batch',
      task: '`nextToSend(queue)` gets queued requests `{ id, kind: "chat"|"batch", arrival }` and should return the one to send next: the oldest chat request if there is any, otherwise the oldest batch request (null if empty). It ignores the kind. Fix it.',
      expected: 'A queue with batch b1 (t=60) and chat c1 (t=61) → c1.',
      starter: `function nextToSend(queue) {
  if (!queue.length) return null;
  return [...queue].sort((a, b) => a.arrival - b.arrival)[0];
}
`,
      checkCode: `ai.checkEqual('chat first', nextToSend([{ id: 'b1', kind: 'batch', arrival: 60 }, { id: 'c1', kind: 'chat', arrival: 61 }]).id, 'c1');
ai.checkEqual('oldest chat', nextToSend([{ id: 'c2', kind: 'chat', arrival: 70 }, { id: 'c1', kind: 'chat', arrival: 65 }]).id, 'c1');
ai.checkEqual('batch when no chat', nextToSend([{ id: 'b2', kind: 'batch', arrival: 62 }, { id: 'b1', kind: 'batch', arrival: 60 }]).id, 'b1');
ai.checkEqual('empty', nextToSend([]), null);`,
      hints: ['Sort by kind first (chat before batch), then by arrival.'],
      solution: {
        code: `function nextToSend(queue) {
  if (!queue.length) return null;
  const rank = (r) => (r.kind === 'chat' ? 0 : 1);
  return [...queue].sort((a, b) => rank(a) - rank(b) || a.arrival - b.arrival)[0];
}
`,
        explanation: 'With this order a 400-request batch cannot make a customer wait more than a moment; the batch takes whatever capacity chat leaves.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does a token bucket\u2019s capacity control?',
      options: [
        { text: 'The largest burst you can send at once', correct: true, explain: 'The refill rate controls the average.' },
        { text: 'The monthly total', explain: 'That is a spend cap.' },
        { text: 'The answer length', explain: 'That is max_tokens.' },
      ],
    },
    {
      question: 'Why add jitter to backoff?',
      options: [
        { text: 'So clients that failed together do not retry together', correct: true, explain: 'Synchronized retries recreate the burst.' },
        { text: 'To make retries faster', explain: 'Jitter can make individual waits shorter or longer.' },
        { text: 'Providers require it', explain: 'It is for your traffic\u2019s sake.' },
      ],
    },
    {
      question: 'Which client got all 1,600 requests through?',
      options: [
        { text: 'The client-side limiter with chat before batch', correct: true, explain: 'It never exceeded the limit, so nothing was refused but one rounding case.' },
        { text: 'Immediate retries', explain: '360 lost, 3,974 429s.' },
        { text: 'Backoff with jitter', explain: '107 lost.' },
      ],
    },
    {
      question: 'A 429 arrives with error code enforced_spend_limit_reached and no retry-after. What should your client do?',
      options: [
        { text: 'Stop retrying and alert: the monthly spend cap keeps failing until access resumes', correct: true, explain: 'The Claude docs say retrying fails until access resumes.' },
        { text: 'Back off and retry', explain: 'It will not recover by waiting minutes.' },
        { text: 'Retry at once', explain: 'Never helpful.' },
      ],
    },
  ],

  checks: [
    { id: 'bucket', compute: () => { const b = createBucket(10, 2, 0); return [b.take(0, 1), b.waitFor(0, 3), b.take(1.5, 3), b.level(100)]; }, expected: [false, 1.5, true, 10] },
    { id: 'traffic', compute: () => { const t = rateTraffic(); const chat = t.filter((r) => r.kind === 'chat'); const b = t.filter((r) => r.kind === 'batch'); return [chat.length, b.length, Math.round(chat.reduce((s, r) => s + r.inputTokens, 0) / chat.length), b.reduce((s, r) => s + r.inputTokens, 0), t.length]; }, expected: [1200, 400, 1275, 481782, 1600] },
    { id: 'limits', compute: () => [LIMITS.rpm, LIMITS.itpm, LIMITS.burstSeconds, LIMITS.itpm / 60], expected: [600, 300000, 10, 5000] },
    { id: 'immediate', compute: () => [by().none.failed, by().none.rejected429, by().immediate.failed, by().immediate.rejected429], expected: [362, 362, 360, 3974] },
    { id: 'table', compute: () => Object.keys(CLIENTS).map((k) => { const r = by()[k]; return [r.failed, r.failedChat, r.rejected429, r1(r.chatP95Wait), Math.round(r.batchDoneAt)]; }), expected: [[362, 2, 362, 0, 60], [360, 2, 3974, 0, 60], [179, 2, 2735, 0, 187], [107, 14, 2899, 0.8, 164], [344, 2, 3181, 0, 68], [0, 0, 1, 0.7, 240]] },
    { id: 'limiter-max', compute: () => r1(by().limiter.chatMaxWait), expected: 2.3 },
    { id: 'spare', compute: () => [LIMITS.itpm / 60 - 2550, Math.round(481782 / (LIMITS.itpm / 60 - 2550))], expected: [2450, 197] },
    { id: 'sdk', compute: () => runRateLimits({ client: 'backoff', maxRetries: 2, base: 0.5, cap: 8 }).failed, expected: 358 },
    { id: 'patience', compute: () => Math.round((1 + 2 + 4 + 8 + 16 + 32 + 32 + 32) / 60 * 10) / 10, expected: 2.1 },
    { id: 'cache-itpm', compute: () => 2000000 / 0.2, expected: 10000000 },
  ],
};
