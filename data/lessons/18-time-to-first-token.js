// Lesson #101 — Time to First Token.

import { ttftParts, prefillCurve, loadSweep, ttftByKind, run, STANDARD } from '../../engine/serving/experiments.js';
import { prefillTime, stepTime } from '../../engine/serving/hardware.js';
import { servingSetup } from '../../engine/serving/setup.js';
import { STORE_SYSTEM } from '../../engine/serving/streaming.js';

const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const sweep = () => Object.fromEntries(loadSweep().map((r) => [r.ratePerSec, r]));
const longPromptLatency = async () => {
  const { llm } = await servingSetup();
  const short = llm.chatSync({ messages: [{ role: 'system', content: STORE_SYSTEM }, { role: 'user', content: 'How much is the City 300 and how long does delivery take?' }], temperature: 0 });
  const long = llm.chatSync({ messages: [{ role: 'system', content: STORE_SYSTEM }, { role: 'user', content: `${'word '.repeat(8000)} City 300 price?` }], temperature: 0 });
  return [short.usage.input_tokens, short.latency.ttft_ms, long.usage.input_tokens, long.latency.ttft_ms];
};

export default {
  id: 'time-to-first-token',
  topic: 101,
  title: 'Time to First Token',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 30,
  summary: 'Time to first token (TTFT) is how long a user waits before anything appears; time per output token is how fast the rest follows. This lesson takes TTFT apart (network, queue, prefill, hidden reasoning), shows how each part grows with prompt length and traffic on a simulated GPU, how prefix caching and reasoning move it, and how to measure it so the number means what users feel.',
  objectives: [
    'Define TTFT, time per output token (TPOT), inter-token latency (ITL) and end-to-end latency, and compute one from the others.',
    'Explain what TTFT is made of and which part dominates for short prompts, long prompts and busy servers.',
    'Measure TTFT correctly on the client and report it as percentiles.',
  ],
  prerequisites: ['streaming-responses', 'kv-cache'],
  related: ['throughput-vs-latency', 'prefix-caching', 'p95-latency', 'reasoning-models', 'prompt-caching', 'continuous-batching'],
  keyTerms: [
    { term: 'time to first token', definition: 'From sending a request to receiving the first token of the answer. Often shortened to TTFT.' },
    { term: 'time per output token', definition: 'The average gap between output tokens after the first: (end-to-end time − TTFT) ÷ (tokens − 1). Often shortened to TPOT.' },
    { term: 'inter-token latency', definition: 'Each individual gap between two consecutive tokens; its p95 shows stutters that an average hides. Often shortened to ITL.' },
    { term: 'end-to-end latency', definition: 'From sending the request to receiving the last token: TTFT + TPOT × (tokens − 1).' },
    { term: 'prefill', definition: 'Processing the whole prompt in one pass to fill the KV cache; its last step produces the first token.' },
    { term: 'queue time', definition: 'Time a request waits on the server before its prompt is scheduled.' },
  ],
  checked: [
    { subject: 'vLLM latency metrics and chunked-prefill tuning', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'github.com/vllm-project/vllm, v0.35.0: vllm/v1/metrics/loggers.py; docs/configuration/optimization.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'How long until the first word appears — what users feel as "speed".' },
      { type: 'p', text: 'In a restaurant, how quickly someone greets you and brings water shapes your whole impression, even if the meal takes the same time. The first token is the greeting.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Four numbers describe the latency of one streamed answer. [[time to first token]] (TTFT) is the wait before anything appears. [[time per output token]] (TPOT) is how fast the rest arrives on average, and [[inter-token latency]] (ITL) is each single gap, whose worst cases show as stutters. [[end-to-end latency]] is the total.' },
      { type: 'math', formula: 'end-to-end = TTFT + TPOT × (output tokens − 1)' },
      { type: 'worked', title: 'One answer', checkId: 'e2e', steps: [
        { text: 'TTFT', value: '300 ms' },
        { text: 'TPOT', value: '20 ms' },
        { text: 'Output tokens', value: '151' },
        { text: 'End-to-end = 300 + 20 × 150', value: '3,300 ms' },
      ], result: 'With streaming the user reads from 300 ms on; without it they wait 3,300 ms. A simulated request in this lesson\u2019s traffic: TTFT 13.6 ms, TPOT 12.35 ms, 175 tokens, 2,161.8 ms end to end, exactly 13.6 + 12.35 × 174.' },
      { type: 'p', text: 'TTFT is made of: the network (there and back), [[queue time]] on the server, [[prefill]] of the prompt (whose last step samples the first token), and, for a [reasoning model](#/lesson/reasoning-models), every hidden reasoning token generated before the visible answer starts.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**It is what users feel.** With streaming, the first token is the moment the app stops looking frozen.',
        '**It hides in averages.** One user\u2019s 20 ms and another\u2019s 3 s look fine as a mean; report percentiles ([P95 Latency](#/lesson/p95-latency)).',
        '**It moves with your design.** Prompt length, prompt order (prefix caching), model choice (reasoning) and server load all change it, often more than the model\u2019s raw speed.',
        '**Products are judged by it.** Many latency targets are written as "p95 TTFT under N ms" next to a TPOT or ITL target, because the two feel different: one is waiting, the other is reading.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'On an idle GPU, a prompt goes from 1,000 to 8,000 tokens. Prefill time grows by…', checkId: 'prompt-8x', options: [
        { text: 'A little more than 8 times (about 9.2×)', correct: true, explain: '14.4 ms → 132.8 ms: work per token grows, and attention compares each new token with every earlier one.' },
        { text: 'Exactly 8 times', explain: 'Close, but attention work grows faster than linearly with length.' },
        { text: 'Not at all: prompts are processed in parallel', explain: 'In parallel, but the arithmetic still has to be done; prefill is limited by compute.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: 'The numbers below come from the module\u2019s performance model: Llama 3.2 1B\u2019s real shape in 16-bit on an illustrative GPU (24 GB, 1,000 GB/s memory bandwidth, 150 TFLOP/s), and simulated Acme traffic. Real hardware changes the constants, not the shapes.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: '**1. An idle server.** An order question with an 885-token prompt (the support agent\u2019s 505-token system prompt and tools, plus order details): network 50 ms (illustrative), queue 0, prefill 12.8 ms, so TTFT is 62.8 ms. On an idle server the network can be the biggest part.' },
      { type: 'table', caption: 'Prefill time by prompt length, idle GPU.', head: ['Prompt tokens', 'Prefill', 'Limited by', 'Per 1,000 tokens'], rows: [
        ['100', '3.47 ms', 'memory', '34.7 ms'],
        ['1,000', '14.42 ms', 'compute', '14.4 ms'],
        ['4,000', '59.89 ms', 'compute', '15.0 ms'],
        ['8,000', '132.76 ms', 'compute', '16.6 ms'],
      ] },
      { type: 'p', text: 'A short prompt costs about as much as one decode step: the GPU still reads all the weights once. Longer prompts are limited by arithmetic and grow a little faster than their length, because attention compares each new token with every earlier one. The hosted Mock LLM shows the same direction: 251 ms for a 47-token question, 642 ms for an 8,039-token one.' },
      { type: 'p', text: '**2. A busy server.** At higher traffic, queue time takes over. 600 simulated Acme requests at each rate:' },
      { type: 'table', caption: 'Time to first token under load (24 GB GPU, illustrative).', head: ['Requests/s', 'p50 TTFT', 'p95 TTFT', 'Mean TPOT', 'p95 ITL'], rows: [
        ['10', '17 ms', '71 ms', '4.8 ms', '8.4 ms'],
        ['20', '28 ms', '97 ms', '7.0 ms', '28.8 ms'],
        ['30', '46 ms', '137 ms', '11.4 ms', '30.2 ms'],
        ['40', '97 ms', '256 ms', '19.8 ms', '31.6 ms'],
        ['60', '1,723 ms', '2,939 ms', '27.3 ms', '32.2 ms'],
      ] },
      { type: 'p', text: 'Up to about 40 requests per second, TTFT grows gently. At 60, the server cannot keep up, requests queue, and p95 TTFT jumps to almost 3 s while TPOT barely moves: a busy server first shows itself in TTFT. At 30 requests per second the slowest 5% of requests wait 78.1 ms in the queue, so the same 885-token question has a TTFT of 140.9 ms instead of 62.8 ms. [Throughput vs Latency](#/lesson/throughput-vs-latency) looks at this curve in detail.' },
      { type: 'p', text: 'Request kinds differ too. At 30 requests per second, short questions have p50 TTFT 25 ms and answers from retrieved pages 65 ms (thousands of prompt tokens to prefill); ticket summaries (2,000–4,000 prompt tokens) 86 ms.' },
      { type: 'p', text: '**3. What moves TTFT.** [Prefix caching](#/lesson/prefix-caching): if the 496 shared tokens are already in the cache, only 389 tokens are prefilled and prefill drops from 12.8 ms to 6.3 ms. Reasoning: 400 hidden tokens at 3.5 ms each add 1,400 ms before the first visible token, so TTFT becomes 1,463 ms. Chunked prefill and the per-step token budget trade TTFT against ITL ([Continuous Batching](#/lesson/continuous-batching)).' },
      { type: 'p', text: '**4. Measuring it.** Measure on the client, from the moment the request is sent to the first event that carries answer text: that includes the network, queueing and connection setup that users feel. Do not stop the clock at the first event of any kind: vLLM\u2019s first chunk carries only the role, and Anthropic streams open with `message_start` before any text. Servers measure their own view: vLLM exports `vllm:time_to_first_token_seconds`, `vllm:inter_token_latency_seconds` and `vllm:request_queue_time_seconds` as histograms at `/metrics`.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Hosted APIs add their own queues, routing and safety checks, and TTFT varies with region and time of day. The first request on a new connection also pays for DNS and TLS setup; reuse connections. Measure from your users\u2019 side and keep server-side numbers for diagnosis.' },
    ],
    visual: [
      { type: 'p', text: 'Change the prompt length, what is cached, the load and the model, and watch which bar dominates.' },
      { type: 'viz', id: 'time-to-first-token' },
    ],
    code: [
      { type: 'p', text: '`ai.ttftParts({ promptTokens, cachedTokens, networkMs, queueMs, reasoningTokens })` breaks TTFT into parts; `ai.prefillCurve()` and `ai.loadSweep()` give the tables above; `ai.simulateServing(requests, options)` runs any traffic you like.' },
      { type: 'playground', examples: [
        { id: 'ttft-parts', title: 'TTFT by part', description: 'Idle, cached and reasoning.', code: `for (const o of [{}, { cachedTokens: 496 }, { reasoningTokens: 400 }]) {
  const t = ai.ttftParts(o);
  console.log(JSON.stringify(o), t.parts.map((p) => p.part + ' ' + p.ms.toFixed(1)).join(' | '), '→', t.total.toFixed(1), 'ms');
}
` },
        { id: 'ttft-load', title: 'Under load', description: 'Percentiles at several arrival rates.', code: `for (const r of ai.loadSweep()) {
  console.log(String(r.ratePerSec).padStart(3), 'req/s  p50', r.ttftP50.toFixed(0).padStart(5), 'ms  p95', r.ttftP95.toFixed(0).padStart(5), 'ms');
}
` },
        { id: 'ttft-measure', title: 'Measure a stream', description: 'TTFT, TPOT and the worst gap from token times.', code: `const tl = ai.tokenTimeline(ai.storeRequest());
const times = tl.tokens.map((t) => t.at);
const ttft = times[0];
const tpot = (times.at(-1) - times[0]) / (times.length - 1);
console.log('ttft', ttft, 'ms, tpot', tpot.toFixed(2), 'ms,', times.length, 'tokens');
` },
      ] },
      { type: 'p', text: 'Measuring TTFT on the client with `fetch` (JavaScript):' },
      { type: 'code', lang: 'js', code: `const sent = performance.now();
let firstTokenAt = null;
// … inside the stream reader, for every parsed delta:
if (firstTokenAt === null && delta.length > 0) {
  firstTokenAt = performance.now();
  report('ttft_ms', firstTokenAt - sent);
}`, notes: [{ line: 4, text: 'Only a delta with text counts, not the role chunk or message_start.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Lever', 'Effect on TTFT', 'Cost'], rows: [
        ['Shorter prompt', 'Less prefill', 'Less context for the model'],
        ['Stable prompt start + prefix caching', 'Cached part skips prefill (12.8 → 6.3 ms)', 'Prompt order is constrained'],
        ['More capacity (GPUs, smaller model)', 'Less queueing under load', 'Money, or quality'],
        ['Larger per-step token budget', 'Prompts prefill in fewer steps', 'Running streams stutter more (higher ITL)'],
        ['Reasoning model', 'Hidden tokens before the first visible one (+1,400 ms here)', 'Often worth it for hard tasks'],
        ['A region near users', 'Less network time', 'Operations in several regions'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Averaging.** Mean TTFT hides the 5% who wait seconds.',
        '**Stopping the clock at the first event.** Role chunks and message_start arrive before any text.',
        '**Measuring only on the server.** Network, TLS and your own gateway are missing.',
        '**Ignoring prompt length.** Retrieval that adds 3,000 tokens adds prefill to every request.',
        '**Putting changing text first.** A timestamp at the start of the prompt makes prefix caching miss on every request.',
        '**Testing one request at a time.** An idle server says nothing about TTFT at peak traffic.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'End-to-end = TTFT + TPOT × (tokens − 1); TTFT is waiting, TPOT is reading speed.',
        'TTFT = network + queue + prefill (+ reasoning tokens).',
        'Prefill grows a little faster than prompt length (14.4 → 132.8 ms for 1,000 → 8,000 tokens here).',
        'Under heavy load, queueing dominates: p95 TTFT 137 ms at 30 requests/s, 2,939 ms at 60.',
        'Measure on the client to the first text delta, and report percentiles.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'ttft-easy-e2e',
      type: 'calculate',
      difficulty: 'easy',
      title: 'End to end',
      task: 'TTFT is 300 ms, TPOT is 20 ms and the answer has 151 tokens. What is the end-to-end latency in milliseconds?',
      expected: 'Milliseconds.',
      answer: 3300,
      tolerance: 0,
      verify: () => 300 + 20 * (151 - 1),
      hints: ['The first token is covered by TTFT; 150 gaps follow.'],
      solution: { explanation: '300 + 20 × 150 = **3,300 ms**.' },
    },
    {
      id: 'ttft-easy-grows',
      type: 'predict',
      difficulty: 'easy',
      title: 'What raises TTFT?',
      task: 'Which change raises the time to first token on an idle server?',
      expected: 'One option.',
      options: [
        { text: 'A much longer prompt', correct: true, why: 'More prefill: 14.4 ms at 1,000 tokens, 132.8 ms at 8,000.' },
        { text: 'A much longer answer', why: 'Later tokens come after the first; TTFT is unchanged.' },
        { text: 'Turning streaming on', why: 'Streaming shows the first token as soon as it exists; it does not delay it.' },
      ],
      verify: () => (prefillTime({ promptTokens: 8000 }).ms > prefillTime({ promptTokens: 1000 }).ms ? 'A much longer prompt' : 'A much longer answer'),
      hints: ['What has to happen before token 1 exists?'],
      solution: { explanation: 'Only the prompt is processed before the first token; the answer\u2019s length affects end-to-end time.' },
    },
    {
      id: 'ttft-medium-reasoning',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Thinking first',
      task: 'A reasoning model writes 400 hidden tokens before its answer, each taking one 3.5 ms decode step. How many milliseconds do they add to TTFT?',
      expected: 'Milliseconds.',
      answer: 1400,
      tolerance: 1,
      verify: () => r0(ttftParts({ reasoningTokens: 400 }).parts.find((p) => p.part.startsWith('reasoning')).ms),
      hints: ['400 × 3.5.'],
      solution: { explanation: '400 × 3.5 = **1,400 ms**, more than 20 times the rest of the TTFT (62.8 ms). Streaming cannot hide it: there is nothing to show yet ([Reasoning Models](#/lesson/reasoning-models)).' },
    },
    {
      id: 'ttft-medium-where',
      type: 'design',
      difficulty: 'medium',
      title: 'Where to stop the clock',
      task: 'You log TTFT in your chat app. Where should the measurement end?',
      expected: 'One option.',
      options: [
        { text: 'On the client, at the first event that carries answer text', correct: true, why: 'That is when the user sees something; it includes network and queueing.' },
        { text: 'On the client, at the first event of any kind', why: 'A role-only chunk or message_start arrives before any text.' },
        { text: 'On the server, when prefill starts', why: 'It misses network, queueing and prefill itself.' },
      ],
      hints: ['What does the user see?'],
      solution: { explanation: 'Measure what users feel; keep server-side histograms (such as vLLM\u2019s) to explain it.' },
    },
    {
      id: 'ttft-medium-8x',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Eight times the prompt',
      task: 'Prefill takes 14.42 ms for 1,000 tokens and 132.76 ms for 8,000. By what factor did it grow? (one decimal)',
      expected: 'A factor.',
      answer: 9.2,
      tolerance: 0.05,
      verify: () => r1(prefillTime({ promptTokens: 8000 }).ms / prefillTime({ promptTokens: 1000 }).ms),
      hints: ['132.76 ÷ 14.42.'],
      solution: { explanation: '≈ **9.2×** for 8× the tokens: attention work grows with the square of the length.' },
    },
    {
      id: 'ttft-fix-p95',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A p95 that is not',
      task: '`p95(xs)` should return the 95th percentile by the nearest-rank method: sort ascending, then take element ⌈0.95 × n⌉ − 1. It forgets to sort, and it copies nothing (so it would also reorder your data if it did sort in place). Fix it.',
      expected: 'p95([5, 1, 4, 2, 3]) → 5; p95 of the simulated TTFTs at 30 requests/s ≈ 137 ms.',
      starter: `function p95(xs) {
  return xs[Math.ceil(0.95 * xs.length) - 1];
}

const r = ai.simulateServing(ai.acmeTraffic({ n: 600, ratePerSec: 30 }));
console.log(p95(r.requests.map((q) => q.ttftMs)));
`,
      checkCode: `ai.checkEqual('small list', p95([5, 1, 4, 2, 3]), 5);
const data = [3, 1, 2];
p95(data);
ai.checkEqual('does not reorder the input', data, [3, 1, 2]);
const r = ai.simulateServing(ai.acmeTraffic({ n: 600, ratePerSec: 30 }));
ai.checkClose('matches the simulator', p95(r.requests.map((q) => q.ttftMs)), r.summary.ttft.p95, 1e-9);`,
      hints: ['[...xs].sort((a, b) => a - b) sorts a copy as numbers.', 'Plain .sort() compares as strings: 10 comes before 9.'],
      solution: {
        code: `function p95(xs) {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

const r = ai.simulateServing(ai.acmeTraffic({ n: 600, ratePerSec: 30 }));
console.log(p95(r.requests.map((q) => q.ttftMs)));
`,
        explanation: 'Sort a copy, numerically. On the simulated traffic the answer is about 137 ms, against a median of 46 ms.',
      },
    },
    {
      id: 'ttft-build-latency',
      type: 'build',
      difficulty: 'hard',
      title: 'Three numbers from token times',
      task: 'Write `latency(sentAt, tokenTimes)` returning `{ ttft, tpot, worstGap }`: TTFT = first token time − sentAt; TPOT = (last − first) ÷ (count − 1); worstGap = the largest gap between consecutive tokens.',
      expected: 'latency(0, [300, 320, 345, 360]) → { ttft: 300, tpot: 20, worstGap: 25 }.',
      starter: `function latency(sentAt, tokenTimes) {
  const ttft = tokenTimes[0];
  const tpot = (tokenTimes.at(-1) - sentAt) / tokenTimes.length;
  return { ttft, tpot, worstGap: 0 };
}

console.log(latency(0, [300, 320, 345, 360]));
`,
      checkCode: `ai.checkEqual('small case', latency(0, [300, 320, 345, 360]), { ttft: 300, tpot: 20, worstGap: 25 });
ai.checkEqual('sentAt counts', latency(100, [300, 320]).ttft, 200);
const tl = ai.tokenTimeline(ai.storeRequest());
const l = latency(0, tl.tokens.map((t) => t.at));
ai.checkClose('stream ttft', l.ttft, tl.ttft, 1e-9);
ai.checkClose('stream tpot', l.tpot, tl.perToken, 1e-9);`,
      hints: ['TTFT subtracts sentAt.', 'There are count − 1 gaps.', 'Loop over i ≥ 1: tokenTimes[i] − tokenTimes[i − 1].'],
      solution: {
        code: `function latency(sentAt, tokenTimes) {
  const ttft = tokenTimes[0] - sentAt;
  const tpot = tokenTimes.length > 1 ? (tokenTimes.at(-1) - tokenTimes[0]) / (tokenTimes.length - 1) : 0;
  let worstGap = 0;
  for (let i = 1; i < tokenTimes.length; i++) worstGap = Math.max(worstGap, tokenTimes[i] - tokenTimes[i - 1]);
  return { ttft, tpot, worstGap };
}

console.log(latency(0, [300, 320, 345, 360]));
`,
        explanation: 'TPOT averages the gaps; the worst gap (or a high percentile of the gaps, the ITL) shows stutters that the average hides.',
      },
    },
  ],

  quiz: [
    {
      question: 'Which part usually dominates TTFT on a heavily loaded server?',
      options: [
        { text: 'Waiting in the queue', correct: true, explain: 'At 60 requests/s p95 TTFT was 2,939 ms while prefill takes milliseconds.' },
        { text: 'The network', explain: 'Constant whatever the load.' },
        { text: 'Generating the last token', explain: 'Not part of TTFT.' },
      ],
    },
    {
      question: 'Why can a 100-token prompt take about as long to prefill as one decode step?',
      options: [
        { text: 'Both read all the weights once, and the arithmetic for 100 tokens is still small', correct: true, explain: '3.47 ms against 3.50 ms for a decode step here: memory-bound.' },
        { text: 'Short prompts are skipped', explain: 'Every prompt token is processed.' },
        { text: 'They use the prefix cache automatically', explain: 'Only if a matching prefix is cached.' },
      ],
    },
    {
      question: 'TTFT stays at 40 ms but users complain that answers "stutter". What should you look at?',
      options: [
        { text: 'A high percentile of the inter-token latency', correct: true, explain: 'Stutters are long gaps between tokens, not a slow start.' },
        { text: 'Mean TTFT', explain: 'TTFT is fine.' },
        { text: 'Prompt length', explain: 'That affects TTFT, which is fine.' },
      ],
    },
    {
      question: 'A system prompt starts with the current time. What happens to TTFT with prefix caching on?',
      options: [
        { text: 'No cache hits, so every request prefills its whole prompt', correct: true, explain: 'The first tokens differ every time, and a cache hit needs an identical start.' },
        { text: 'It gets lower, because the time is short', explain: 'The length is not the problem; the changing start is.' },
        { text: 'Nothing: caching ignores the system prompt', explain: 'The system prompt is the most cacheable part when it is stable.' },
      ],
    },
  ],

  checks: [
    { id: 'e2e', compute: () => { const r = run(STANDARD); const q = r.requests.find((x) => x.id === 'r2'); return [300 + 20 * 150, r1(q.ttftMs), r2(q.tpotMs), q.outputTokens, r1(q.e2eMs), r1(q.ttftMs + q.tpotMs * (q.outputTokens - 1))]; }, expected: [3300, 13.6, 12.35, 175, 2161.8, 2161.8] },
    { id: 'idle', compute: () => { const t = ttftParts(); return [r1(t.prefill), r1(t.total), r2(t.decode)]; }, expected: [12.8, 62.8, 3.5] },
    { id: 'prompt-8x', compute: () => [r2(prefillTime({ promptTokens: 1000 }).ms), r2(prefillTime({ promptTokens: 8000 }).ms), r1(prefillTime({ promptTokens: 8000 }).ms / prefillTime({ promptTokens: 1000 }).ms)], expected: [14.42, 132.76, 9.2] },
    { id: 'curve', compute: () => prefillCurve().map((p) => [p.promptTokens, r2(p.ms), p.bound, r1(p.perToken * 1000)]), expected: [[100, 3.47, 'memory', 34.7], [1000, 14.42, 'compute', 14.4], [4000, 59.89, 'compute', 15], [8000, 132.76, 'compute', 16.6]] },
    { id: 'short-vs-decode', compute: () => [r2(prefillTime({ promptTokens: 100 }).ms), r2(stepTime({ decode: [885] }).ms)], expected: [3.47, 3.5] },
    { id: 'mock-api', compute: longPromptLatency, expected: [47, 251, 8039, 642] },
    { id: 'load', compute: () => { const s = sweep(); return [10, 20, 30, 40, 60].map((k) => [r0(s[k].ttftP50), r0(s[k].ttftP95), r1(s[k].tpotMean), r1(s[k].itlP95)]); }, expected: [[17, 71, 4.8, 8.4], [28, 97, 7, 28.8], [46, 137, 11.4, 30.2], [97, 256, 19.8, 31.6], [1723, 2939, 27.3, 32.2]] },
    { id: 'queue-30', compute: () => { const q = run(STANDARD).summary.queue.p95; return [r1(q), r1(ttftParts({ queueMs: q }).total)]; }, expected: [78.1, 140.9] },
    { id: 'kinds', compute: () => { const k = ttftByKind(); return [r0(k.faq.p50), r0(k.rag.p50), r0(k.summary.p50)]; }, expected: [25, 65, 86] },
    { id: 'cached', compute: () => { const t = ttftParts({ cachedTokens: 496 }); return [885 - 496, r1(t.prefill)]; }, expected: [389, 6.3] },
    { id: 'reasoning', compute: () => { const t = ttftParts({ reasoningTokens: 400 }); return [r0(t.parts.find((p) => p.part.startsWith('reasoning')).ms), r0(t.total)]; }, expected: [1400, 1463] },
  ],
};
