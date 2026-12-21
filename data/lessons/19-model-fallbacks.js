// Lesson #109 — Model Fallbacks.

import { fallbackComparison, runFallbacks, windowStats, attempt, INCIDENTS, SECONDARY } from '../../engine/production/fallbacks.js';

const pct = (x) => Math.round(x * 1000) / 10;
const pct2 = (x) => Math.round(x * 10000) / 100;
const by = () => Object.fromEntries(fallbackComparison().map((r) => [r.strategy, r]));

export default {
  id: 'model-fallbacks',
  topic: 109,
  title: 'Model Fallbacks',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'Every provider has bad minutes: errors, overload, calls that hang. A fallback plan decides what your app does then: retry, switch to another provider or model, or stop trying a provider that is clearly down. This lesson replays thirty simulated minutes with an outage and a slowdown against five client strategies. Retrying alone left 273 requests failed; a secondary provider fixed the failures but not the hangs; a timeout on the first token fixed the hangs; and a circuit breaker stopped sending traffic to the broken provider at all.',
  objectives: [
    'Tell retryable errors (429, 5xx, timeouts) from errors a retry will not fix, and read the signals a provider sends.',
    'Design a fallback chain with timeouts on the first token, and explain why a hang needs a timeout and an error does not.',
    'Explain how a circuit breaker opens, waits and probes, and what a fallback model changes about quality and cost.',
  ],
  prerequisites: ['time-to-first-token', 'model-routing'],
  related: ['provider-rate-limits', 'p95-latency', 'streaming-responses', 'async-job-pipelines', 'stop-conditions'],
  keyTerms: [
    { term: 'fallback', definition: 'What the app does when its first choice fails: another provider, another model, a cached or canned answer, or an honest error.' },
    { term: 'retryable error', definition: 'A failure that may succeed if tried again: rate limits (429), server errors (5xx), overload, timeouts. Invalid requests (400) and auth errors (401/403) will fail every time.' },
    { term: 'first-token timeout', definition: 'Giving up on a streamed call if no token has arrived within a set time. It catches hangs early without cutting off long answers.' },
    { term: 'circuit breaker', definition: 'A switch in the client: after too many failures in a short window it "opens" and skips the failing provider for a while, then lets a request through to test whether it has recovered.' },
    { term: 'idempotent', definition: 'Safe to repeat: doing it twice has the same effect as doing it once. A model call that only answers is; one that sends an email is not.' },
  ],
  checked: [
    { subject: 'Claude API errors: 429, 500 api_error, 504 timeout_error, 529 overloaded_error; x-should-retry; SDK retries 2 times by default for connection errors, timeouts, 408, 409, 429 and 5xx, waiting retry-after or backing off 0.5 to 8 s', version: 'platform.claude.com/docs/en/api/errors', date: '2026-12-21', source: 'platform.claude.com/docs/en/api/errors.md' },
    { subject: 'Server-side fallback (beta, server-side-fallback-2026-07-01): retries refused requests on another model; rate limits, overloads and server errors come back as usual', version: 'platform.claude.com docs', date: '2026-12-21', source: 'platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/server-side-fallback.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'If provider A times out or errors, automatically retry with provider B.' },
      { type: 'p', text: 'A delivery company that books a second courier when the first one does not show up. The skill is in noticing quickly that the first one is not coming, and not booking a second courier for every parcel when the first company has a strike.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A model call can fail in two very different ways. It can **fail fast**: an error response after a few hundred milliseconds (overloaded, server error, rate limited). Or it can **hang**: the connection is open, nothing comes back, and the user stares at a spinner. A [[fallback]] plan must handle both.' },
      { type: 'p', text: 'The first question is whether trying again can help. The Claude API documents its errors: 429 for rate limits, 500 for internal errors, 504 for timeouts, 529 when "the API is temporarily overloaded". Its SDK retries a failed request "up to two times" by default, for "connection errors, timeouts, and the statuses 408, 409, 429, and 500 and above", waiting as long as a retry-after header says or backing off "from 0.5 to 8 seconds", and it follows an x-should-retry header when the response has one. Those are [[retryable error]]s; a 400 or 401 is not.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation: 3,600 requests over thirty minutes (2 per second). The primary provider has an outage from minute 11 to 16 (70% of calls fail with 529 after about 0.3 s) and a slowdown from minute 23 to 25 (calls hang 25 to 40 s before the first token, then answer). 0.5% of calls fail at random anyway. The secondary provider is healthy, 20% slower and 30% more expensive (invented numbers). Answers are streamed.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**With no plan, 538 of 3,600 requests (15%) simply fail**, almost all during the six-minute outage, where only 27% succeed.',
        '**Hangs are worse than errors.** During the slowdown every request succeeds eventually, but the p95 time to first token for the half hour is 33.5 s.',
        '**Users do not retry politely.** They refresh, resend and leave; a failure costs more than one request.',
        '**Providers have incidents.** Any provider, any month; the question is only whether your app notices in seconds or in an hour.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'During the outage 70% of calls fail. The client retries the same provider up to twice, with back-off. What share of outage requests succeeds?', checkId: 'retry-outage', options: [
        { text: 'About 62%', correct: true, explain: 'Three tries at 30% each: 1 − 0.7³ ≈ 66% in theory; in the simulation 62.1%, because a few back-offs land after other failures. Better than 27%, but 273 requests still fail over the half hour.' },
        { text: '100%, retries always win in the end', explain: 'Two retries against a provider that fails 70% of the time still leave about a third failing.' },
        { text: 'About 27%, the same as no retry', explain: 'Each retry is another 30% chance.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: 'Thirty minutes, 3,600 requests, five client strategies (simulated).', head: ['Strategy', 'Succeeded', 'p95 first token', 'p99 first token', 'Served by secondary', 'Calls to the primary'], rows: [
        ['One call, no retry', '85.06%', '33.5 s', '38.5 s', '0%', '3,600'],
        ['Retry the same provider (2 retries, back-off)', '92.42%', '33.0 s', '38.3 s', '0%', '4,509'],
        ['On an error, call the secondary', '100%', '32.7 s', '38.2 s', '14.9%', '3,600'],
        ['Fallback + 3 s first-token timeout', '100%', '3.5 s', '3.6 s', '24.7%', '3,600'],
        ['Fallback + timeout + circuit breaker', '100%', '0.6 s', '3.5 s', '30.1%', '2,649'],
      ] },
      { type: 'p', text: '**Retrying** helps with random errors and short blips; against a provider that is mostly down it adds load (909 extra calls) and leaves failures. **Falling back** on an error to another provider removes the failures, because the error arrives fast. It does nothing for the slowdown: a hanging call never errors, so the client never falls back.' },
      { type: 'p', text: '**A [[first-token timeout]]** fixes that. Because answers are streamed, a healthy call\u2019s first token arrives in under a second; if none has arrived in 3 s, the client abandons the call and asks the secondary. A timeout on the whole answer would have to be long enough for a 700-token answer (over 12 s here), so it catches hangs late; a timeout on the first token can be short. With it, no request waits much over 3.5 s for its first token.' },
      { type: 'p', text: '**A [[circuit breaker]]** stops paying that 3 s at all. After 5 failures (errors or timeouts) within 10 s, it opens: for the next 30 s every request goes straight to the secondary. Then requests may try the primary again, and the breaker reopens if they fail. During the outage only 86 requests went to the primary instead of 721; the p95 time to first token for the half hour fell to 595 ms. The breaker also protects the struggling provider from a flood of traffic, which helps it recover.' },
      { type: 'worked', title: 'What the outage costs each strategy (minutes 11 to 16, 721 requests)', checkId: 'outage', steps: [
        { text: 'No retry: succeeded', value: '27.0%' },
        { text: 'Retry: succeeded / calls to the primary', value: '62.1% / 1,618' },
        { text: 'Fallback: succeeded / p95 first token', value: '100% / 901 ms' },
        { text: 'Circuit breaker: calls to the primary / p95 first token', value: '86 / 765 ms' },
      ], result: 'The breaker turns a broken provider into a short detour.' },
      { type: 'p', text: '**The bill.** In the simulation failed calls are not billed, so the cheapest run ($5.84) is the one where 538 requests failed; the breaker\u2019s run cost $7.64 because the secondary is 30% dearer and served 30% of requests. A fallback buys availability, and it is worth pricing what a failed request costs you (an unhappy customer, a support ticket) against what a detour costs.' },
      { type: 'callout', kind: 'warning', title: 'Retries and side effects', text: 'A model call that only produces text is [[idempotent]]: asking twice wastes money but harms nobody. An agent step that creates a refund or sends an email is not. Retry such steps only with an idempotency key the receiving system checks, or the "retry" refunds twice. Async Job Pipelines measures this.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'A secondary model is not the same model: prompts tuned for one may give longer, shorter or differently formatted answers on another, and structured output that one model always gets right another may not. Test the fallback path with your evaluation set before you need it, and log which model answered each request. Providers also offer their own forms of fallback: Claude\u2019s server-side fallback (in beta when read) retries a request on another model only when the first one refuses it; "a rate limit, an overload, or a server error on the first model comes back as usual, with no fallback", so outages remain your client\u2019s job.' },
    ],
    visual: [
      { type: 'p', text: 'Minute by minute through the half hour. Switch strategies and watch the failed requests and the slowest 5% during the two incidents.' },
      { type: 'viz', id: 'model-fallbacks' },
    ],
    code: [
      { type: 'p', text: '`ai.runFallbacks({ strategy, timeoutMs, breaker })` replays the half hour; `ai.providerAttempt(provider, request, attemptNumber, time)` shows one call\u2019s outcome; `ai.production.incidents` lists the incidents.' },
      { type: 'playground', examples: [
        { id: 'fb-compare', title: 'Five strategies', description: 'Success and first-token latency.', code: `for (const strategy of ['none', 'retry', 'fallback', 'timeout', 'breaker']) {
  const r = ai.runFallbacks({ strategy });
  console.log(strategy.padEnd(8), (r.success * 100).toFixed(2) + '%', 'p95 first token', (r.ttftP95Ms / 1000).toFixed(1), 's', 'secondary', (r.secondaryShare * 100).toFixed(1) + '%');
}
` },
        { id: 'fb-timeout', title: 'Timeout length', description: 'How long to wait for the first token.', code: `for (const timeoutMs of [1000, 3000, 10000]) {
  const r = ai.runFallbacks({ strategy: 'timeout', timeoutMs });
  console.log(timeoutMs, 'ms → p95 first token', (r.ttftP95Ms / 1000).toFixed(2), 's');
}
` },
        { id: 'fb-breaker', title: 'Breaker settings', description: 'How sensitive should the breaker be?', code: `for (const failures of [3, 5, 20]) {
  const r = ai.runFallbacks({ strategy: 'breaker', breaker: { window: 10, failures, openFor: 30 } });
  console.log('open after', failures, 'failures: primary calls', r.primaryAttempts, 'p95', (r.ttftP95Ms / 1000).toFixed(2), 's');
}
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'Shape of a fallback client (illustrative)', code: `async function callWithFallback(request, providers, breaker) {
  for (const p of providers) {
    if (breaker.isOpen(p.name)) continue;
    try {
      const stream = await p.stream(request, { firstTokenTimeoutMs: 3000 });
      breaker.success(p.name);
      return stream;
    } catch (err) {
      if (!isRetryable(err)) throw err;   // 400, 401, 403: another provider will not help
      breaker.failure(p.name);
    }
  }
  return cannedAnswer(request);          // last resort: an honest message, not a silent hang
}`, notes: [{ line: 3, text: 'Skip a provider whose breaker is open instead of waiting for it to fail again.' }, { line: 5, text: 'Time out on the first token, not on the whole answer.' }, { line: 10, text: 'Only retryable errors move on to the next provider.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Retry the same provider', 'Fixes random errors cheaply', 'Adds load during an outage; does not fix hangs'],
        ['Fallback provider or model', 'Survives outages', 'A second integration to test; answers differ; may cost more'],
        ['Short first-token timeout', 'Catches hangs in seconds', 'Too short: abandons healthy but slow calls'],
        ['Circuit breaker', 'Skips a broken provider at once; helps it recover', 'Opens on a blip too; needs a probe to close again'],
        ['Canned or cached answer as last resort', 'Never hangs', 'Says less than a real answer'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Retrying everything.** A 400 (bad request) or 401 (bad key) fails again on every provider.',
        '**A timeout on the whole answer only.** Long answers force it to be long, so hangs are caught late.',
        '**No jitter in retries.** Every client retrying at the same moment makes the outage worse (Provider Rate Limits).',
        '**Never exercising the fallback path.** It breaks silently until the day it is needed.',
        '**Retrying a step with side effects** without an idempotency key.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Separate retryable errors from the rest; follow the provider\u2019s retry signals.',
        'Retrying the same provider left 273 of 3,600 requests failed during a 70% outage.',
        'Falling back on errors removed the failures but not the hangs; a 3 s first-token timeout fixed the hangs.',
        'A circuit breaker sent 86 instead of 721 outage requests to the broken provider and cut the p95 first token to 595 ms.',
        'A fallback model is a different model: test it, log it, and price it.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'fb-easy-retryable',
      type: 'predict',
      difficulty: 'easy',
      title: 'Retry or not?',
      task: 'Which of these responses is worth retrying on another provider?',
      expected: 'One option.',
      options: [
        { text: '529 overloaded_error', correct: true, why: 'The provider is temporarily overloaded; another provider may answer.' },
        { text: '400 invalid_request_error', why: 'The request itself is wrong; every provider will reject it.' },
        { text: '401 authentication_error', why: 'A key problem; fix the key, do not resend.' },
      ],
      hints: ['Which one is about the provider, not about your request?'],
      solution: { explanation: '**529**. Overload, rate limits, server errors and timeouts are retryable; malformed requests and authentication errors are not.' },
    },
    {
      id: 'fb-easy-success',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Failures with no plan',
      task: 'With one call and no retry, 538 of 3,600 requests failed. What percentage succeeded? (Two decimals.)',
      expected: 'Percent.',
      answer: 85.06,
      tolerance: 0.005,
      verify: () => pct2(by().none.success),
      hints: ['(3,600 − 538) ÷ 3,600.'],
      solution: { explanation: '3,062 ÷ 3,600 = **85.06%**. Almost all failures are in the six outage minutes.' },
    },
    {
      id: 'fb-medium-hang',
      type: 'design',
      difficulty: 'medium',
      title: 'The slowdown',
      task: 'In minutes 23 to 25 calls hang 25 to 40 s before the first token and then succeed. The client already falls back to a secondary on any error. What fixes the long waits?',
      expected: 'One option.',
      options: [
        { text: 'A short timeout on the first token, then the secondary', correct: true, why: 'A hang never produces an error; only a timeout turns it into one.' },
        { text: 'More retries on errors', why: 'There are no errors during a hang.' },
        { text: 'A 60 s timeout on the whole answer', why: 'It fires after the call would have answered anyway.' },
      ],
      verify: () => (by().timeout.ttftP95Ms < 4000 && by().fallback.ttftP95Ms > 30000 ? 'A short timeout on the first token, then the secondary' : 'More retries on errors'),
      hints: ['What does the client observe during a hang?'],
      solution: { explanation: 'With a **3 s first-token timeout** the half-hour p95 time to first token fell from 32.7 s to 3.5 s.' },
    },
    {
      id: 'fb-medium-calls',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Extra load from retries',
      task: 'Retrying the same provider made 4,509 calls to it for 3,600 requests. How many extra calls is that?',
      expected: 'Calls.',
      answer: 909,
      tolerance: 0,
      verify: () => by().retry.primaryAttempts - by().none.primaryAttempts,
      hints: ['4,509 − 3,600.'],
      solution: { explanation: '**909** extra calls, mostly during the outage, landing on a provider that is already overloaded.' },
    },
    {
      id: 'fb-medium-breaker',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What the breaker spared',
      task: 'During the outage 721 requests arrived. With the circuit breaker, 86 of them were sent to the primary. What percentage of outage requests went straight to the secondary? (One decimal.)',
      expected: 'Percent.',
      answer: 88.1,
      tolerance: 0.05,
      verify: () => { const w = windowStats(by().breaker, INCIDENTS[0].from, INCIDENTS[0].to); return pct(1 - w.primaryAttempts / w.n); },
      hints: ['(721 − 86) ÷ 721.'],
      solution: { explanation: '635 ÷ 721 = **88.1%**: those requests did not wait for a primary that was failing.' },
    },
    {
      id: 'fb-build-breaker',
      type: 'build',
      difficulty: 'hard',
      title: 'A circuit breaker',
      task: 'Write `createBreaker({ failures, window, openFor })` returning `{ record(time, ok), isOpen(time) }`. `record` notes an outcome at a time (seconds). The breaker opens when at least `failures` failures were recorded within the last `window` seconds (including now); once open it stays open until `openFor` seconds after it opened. `isOpen(time)` says whether it is open at that time.',
      expected: '3 failures at t = 1, 2, 3 with failures 3, window 10, openFor 30 → open at t = 3 and t = 32, closed at t = 34.',
      starter: `function createBreaker({ failures, window, openFor }) {
  const times = [];
  return {
    record(time, ok) {
      if (!ok) times.push(time);
    },
    isOpen(time) {
      return times.length >= failures;
    },
  };
}
`,
      checkCode: `const b = createBreaker({ failures: 3, window: 10, openFor: 30 });
b.record(1, false); b.record(2, false);
ai.check('closed after two failures', !b.isOpen(2));
b.record(3, false);
ai.check('open after the third', b.isOpen(3));
ai.check('still open at 32', b.isOpen(32));
ai.check('closed again at 34', !b.isOpen(34));
const c = createBreaker({ failures: 3, window: 10, openFor: 30 });
c.record(0, false); c.record(15, false); c.record(30, false);
ai.check('old failures outside the window do not count', !c.isOpen(30));
c.record(31, true);
ai.check('successes do not open it', !c.isOpen(31));`,
      hints: ['Keep failure times; at each failure count those within the window.', 'Store the time it opened; isOpen checks time < openedAt + openFor.'],
      solution: {
        code: `function createBreaker({ failures, window, openFor }) {
  const times = [];
  let openedAt = -Infinity;
  return {
    record(time, ok) {
      if (ok) return;
      times.push(time);
      const recent = times.filter((t) => t > time - window && t <= time).length;
      if (recent >= failures) openedAt = time;
    },
    isOpen(time) {
      return time < openedAt + openFor;
    },
  };
}
`,
        explanation: 'This is the breaker in the simulation (5 failures in 10 s, open 30 s). After it closes, the next requests act as probes: if they fail, it opens again.',
      },
    },
    {
      id: 'fb-fix-ttft',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Time out on the first token',
      task: '`outcome(call, limitMs)` gets `{ ttftMs, totalMs }` for a streamed call and should return "timeout" if no first token arrives within `limitMs`, otherwise "ok". It compares the wrong time, so long healthy answers are abandoned. Fix it.',
      expected: 'A healthy 700-token answer (first token 400 ms, total 13 s) with a 3 s limit → "ok"; a hang (first token 30 s) → "timeout".',
      starter: `function outcome(call, limitMs) {
  return call.totalMs > limitMs ? 'timeout' : 'ok';
}
`,
      checkCode: `ai.checkEqual('long healthy answer', outcome({ ttftMs: 400, totalMs: 13000 }, 3000), 'ok');
ai.checkEqual('hang', outcome({ ttftMs: 30000, totalMs: 42000 }, 3000), 'timeout');
ai.checkEqual('just in time', outcome({ ttftMs: 3000, totalMs: 5000 }, 3000), 'ok');`,
      hints: ['What does a hang delay: the first token or only the end?'],
      solution: {
        code: `function outcome(call, limitMs) {
  return call.ttftMs > limitMs ? 'timeout' : 'ok';
}
`,
        explanation: 'With streaming, the first token tells you the call is alive. A whole-answer timeout must allow for the longest answer, which makes it useless for catching hangs quickly.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why did falling back on errors not help during the slowdown?',
      options: [
        { text: 'Hanging calls never return an error, so the fallback never triggers', correct: true, explain: 'Only a timeout turns a hang into a failure the client can act on.' },
        { text: 'The secondary was also slow', explain: 'The secondary was healthy.' },
        { text: 'Errors were not retryable', explain: 'There were no errors in the slowdown.' },
      ],
    },
    {
      question: 'What does a circuit breaker add on top of fallback with a timeout?',
      options: [
        { text: 'It skips a failing provider for a while instead of paying the error or timeout on every request', correct: true, explain: 'Primary calls fell from 721 to 86 in the outage; p95 first token from 3.5 s to 0.6 s.' },
        { text: 'It retries more often', explain: 'It retries less.' },
        { text: 'It makes the secondary cheaper', explain: 'It sends more to the secondary.' },
      ],
    },
    {
      question: 'Claude\u2019s server-side fallback (beta when read) retries on another model when...',
      options: [
        { text: 'the first model refuses the request; overloads and server errors still come back as errors', correct: true, explain: 'The docs say a rate limit, an overload or a server error "comes back as usual, with no fallback".' },
        { text: 'the provider is overloaded', explain: 'Not covered: handle outages in your client.' },
        { text: 'your request is malformed', explain: 'A malformed request fails everywhere.' },
      ],
    },
    {
      question: 'Your agent\u2019s step "issue refund" timed out and you want to retry it. What must be true first?',
      options: [
        { text: 'The refund call carries an idempotency key the payment system checks, so a repeat cannot refund twice', correct: true, explain: 'The first call may have succeeded before the timeout.' },
        { text: 'Nothing; retries are always safe', explain: 'Only for steps without side effects.' },
        { text: 'The timeout was longer than 3 s', explain: 'The length of the timeout does not make a repeat safe.' },
      ],
    },
  ],

  checks: [
    { id: 'none', compute: () => [by().none.failed, pct2(by().none.success), pct(windowStats(by().none, 600, 960).success)], expected: [538, 85.06, 27] },
    { id: 'retry-outage', compute: () => [pct(windowStats(by().retry, 600, 960).success), by().retry.failed], expected: [62.1, 273] },
    { id: 'table', compute: () => ['none', 'retry', 'fallback', 'timeout', 'breaker'].map((k) => { const r = by()[k]; return [pct2(r.success), Math.round(r.ttftP95Ms / 100) / 10, Math.round(r.ttftP99Ms / 100) / 10, pct(r.secondaryShare), r.primaryAttempts]; }), expected: [[85.06, 33.5, 38.5, 0, 3600], [92.42, 33, 38.3, 0, 4509], [100, 32.7, 38.2, 14.9, 3600], [100, 3.5, 3.6, 24.7, 3600], [100, 0.6, 3.5, 30.1, 2649]] },
    { id: 'extra-calls', compute: () => by().retry.primaryAttempts - 3600, expected: 909 },
    { id: 'outage', compute: () => { const w = (k) => windowStats(by()[k], 600, 960); return [w('none').n, pct(w('none').success), pct(w('retry').success), w('retry').primaryAttempts, pct(w('fallback').success), Math.round(w('fallback').ttftP95Ms), w('breaker').primaryAttempts, Math.round(w('breaker').ttftP95Ms)]; }, expected: [721, 27, 62.1, 1618, 100, 901, 86, 765] },
    { id: 'breaker-p95', compute: () => Math.round(by().breaker.ttftP95Ms), expected: 595 },
    { id: 'costs', compute: () => [Math.round(by().none.cost * 100) / 100, Math.round(by().breaker.cost * 100) / 100, SECONDARY.priceFactor, SECONDARY.latencyFactor], expected: [5.84, 7.64, 1.3, 1.2] },
    { id: 'incidents', compute: () => [INCIDENTS[0].from / 60 + 1, INCIDENTS[0].to / 60, INCIDENTS[0].failRate, INCIDENTS[1].from / 60 + 1, INCIDENTS[1].to / 60], expected: [11, 16, 0.7, 23, 25] },
    { id: 'hang', compute: () => { const a = attempt('primary', { id: 'q9', outputTokens: 100 }, 0, 1400); return a.ttftMs >= 25000 && a.ttftMs <= 40000; }, expected: true },
    { id: 'long-answer', compute: () => 700 * 18 / 1000, expected: 12.6 },
    { id: 'theory', compute: () => Math.round((1 - 0.7 ** 3) * 100), expected: 66 },
    { id: 'timeout-sweep', compute: () => [1000, 3000, 10000].map((t) => Math.round(runFallbacks({ strategy: 'timeout', timeoutMs: t }).ttftP95Ms)), expected: [1502, 3502, 10502] },
  ],
};
