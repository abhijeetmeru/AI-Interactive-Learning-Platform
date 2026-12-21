// Lesson #102 — Throughput vs Latency.

import { batchCurve, loadSweep, littlesLaw, offlineSweep, maxRateWithin, run, STANDARD } from '../../engine/serving/experiments.js';
import { decodeSpeed, ridgeBatch, stepTime, MODEL } from '../../engine/serving/hardware.js';

const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

export default {
  id: 'throughput-vs-latency',
  topic: 102,
  title: 'Throughput vs Latency',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 35,
  summary: 'A GPU generating one answer spends most of its time reading weights from memory; generating many answers together shares those reads, so the server makes far more tokens per second while each user\u2019s tokens arrive a little slower. This lesson measures that trade-off on a simulated GPU, shows where the limit moves from memory to arithmetic and why long contexts change it, separates offline jobs (throughput) from chat traffic (latency targets), and finds the highest traffic a server can take while still meeting a latency target.',
  objectives: [
    'Explain why batching raises throughput and lowers per-user speed, using the memory-versus-compute picture of one decode step.',
    'Read a load test: find the knee where queueing starts and the highest rate that meets a latency target.',
    'Use Little\u2019s law to relate arrival rate, latency and the number of requests in the system.',
  ],
  prerequisites: ['time-to-first-token', 'kv-cache'],
  related: ['continuous-batching', 'vllm', 'paged-attention', 'quantization', 'p95-latency', 'gpu-vs-api-cost', 'batch-inference'],
  keyTerms: [
    { term: 'throughput', definition: 'Work done per unit of time for everyone together: output tokens per second, or requests per second.' },
    { term: 'latency', definition: 'How long one user waits: time to first token, time per output token, end-to-end time.' },
    { term: 'batch', definition: 'The set of sequences processed together in one engine step.' },
    { term: 'memory-bound', definition: 'A step whose time is set by reading data from GPU memory, not by arithmetic. Decoding a few sequences is memory-bound.' },
    { term: 'compute-bound', definition: 'A step whose time is set by arithmetic. Long prefills and very large batches are compute-bound.' },
    { term: 'goodput', definition: 'The traffic a server can handle while every request still meets the latency target, as opposed to raw throughput.' },
    { term: "Little's law", definition: 'Average number of requests in a system = arrival rate × average time each spends in it.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A bus vs a taxi: batching serves more people per hour (throughput), but each person may wait a bit longer (latency).' },
      { type: 'p', text: 'A taxi takes you straight to your door. A bus carries forty people for the price of one driver, but stops for everyone. A GPU serving a model can be either, and the setting is yours.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[throughput]] counts work for everyone together; [[latency]] is what one user waits. In a decode step the GPU must read every weight from memory to produce one token per sequence. With one sequence the arithmetic is tiny and the step is [[memory-bound]]: the GPU waits on memory. With a [[batch]] of 64 sequences, the same weight reads serve 64 tokens.' },
      { type: 'math', formula: 'step time ≈ max(operations ÷ compute speed, bytes read ÷ memory bandwidth) + overhead', explain: 'Operations ≈ 2 × parameters × tokens in the step. Bytes ≈ all weights once + each sequence\u2019s KV cache.' },
      { type: 'worked', title: 'One sequence vs 64 (Llama 3.2 1B, 24 GB GPU, 1,000 tokens of context each)', checkId: 'b64', steps: [
        { text: 'Batch 1: read 2.47 GB of weights at 1,000 GB/s', value: '≈ 2.5 ms + 1 ms overhead = 3.50 ms' },
        { text: 'Tokens per second', value: '285' },
        { text: 'Batch 64: same weights + 64 KV caches (2.1 GB)', value: '5.57 ms' },
        { text: 'Tokens per second, all users = 64 ÷ 5.57 ms', value: '11,488' },
        { text: 'Tokens per second, each user = 1 ÷ 5.57 ms', value: '180' },
      ], result: '40 times the throughput; each user\u2019s tokens come 37% slower (285 → 180 per second). That is the trade-off.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Cost.** A GPU costs the same per hour at batch 1 or 64; the cost per token falls almost 40-fold ([GPU vs API Cost](#/lesson/gpu-vs-api-cost)).',
        '**Different jobs want different settings.** Overnight classification of 10,000 tickets wants throughput ([Batch Inference](#/lesson/batch-inference)); a chat wants low latency for each user.',
        '**Capacity planning.** You need to know how much traffic one server takes before users notice, not just its peak tokens per second.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'Going from a batch of 1 to a batch of 64, by how much does total throughput grow on the simulated GPU?', checkId: 'b64', options: [
        { text: 'About 40×', correct: true, explain: '285 → 11,488 tokens/s: the step only grows from 3.50 to 5.57 ms.' },
        { text: 'About 64×', explain: 'The step gets a little longer (more KV cache to read), so not quite 64×.' },
        { text: 'About 2×', explain: 'The weights are read once for all 64, so the gain is far larger.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: 'Llama 3.2 1B\u2019s real shape in 16-bit (2.47 GB of weights, 32,768 bytes of KV cache per token) on an illustrative GPU: 24 GB, 1,000 GB/s, 150 TFLOP/s, 1 ms of overhead per step.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: '**1. Decode speed by batch size** (every sequence has 1,000 tokens of context):' },
      { type: 'table', caption: 'One decode step at each batch size.', head: ['Batch', 'Step', 'Tokens/s, all users', 'Tokens/s, each user'], rows: [
        ['1', '3.50 ms', '285', '285'],
        ['8', '3.73 ms', '2,142', '268'],
        ['32', '4.52 ms', '7,078', '221'],
        ['64', '5.57 ms', '11,488', '180'],
        ['128', '7.67 ms', '16,688', '130'],
        ['256', '11.87 ms', '21,569', '84'],
      ] },
      { type: 'p', text: 'Ignoring the KV cache, arithmetic would catch up with weight reading at a batch of about 150 (the GPU\u2019s 150 TFLOP/s ÷ 1,000 GB/s, with 2 operations per weight and 2 bytes per weight). The KV cache moves that point: at batch 256 each step reads 8.4 GB of KV cache on top of 2.47 GB of weights, so the step is still [[memory-bound]] (10.9 ms of memory against 4.4 ms of arithmetic). With 100-token contexts instead, the same batch of 256 is [[compute-bound]]. Long contexts make decoding more memory-hungry, which is why [PagedAttention](#/lesson/paged-attention) and KV-cache quantization matter.' },
      { type: 'p', text: '**2. Offline jobs: throughput only.** 300 Acme requests submitted at once, with a cap on how many may run together (vLLM\u2019s `--max-num-seqs`):' },
      { type: 'table', caption: 'All 300 requests at time 0.', head: ['Max running', 'Output tokens/s', 'Mean time per token', 'Job takes'], rows: [
        ['1', '276', '3.5 ms', '162.9 s'],
        ['8', '1,700', '4.5 ms', '26.4 s'],
        ['32', '3,696', '7.8 ms', '12.1 s'],
        ['128', '5,158', '18.7 ms', '8.7 s'],
        ['256', '5,178', '23.3 ms', '8.7 s'],
      ] },
      { type: 'p', text: 'Past about 128, extra slots buy nothing: the job is limited by the prompts (about 1,400 tokens each, compute-bound prefill) and by how few requests are left near the end.' },
      { type: 'p', text: '**3. Chat traffic: latency targets.** Requests arrive at random (seeded) times; the server runs with continuous batching ([Continuous Batching](#/lesson/continuous-batching)). 600 requests at each rate:' },
      { type: 'table', caption: 'Load test (24 GB GPU, illustrative).', head: ['Requests/s', 'Output tokens/s', 'p95 TTFT', 'p95 inter-token gap'], rows: [
        ['10', '1,482', '71 ms', '8.4 ms'],
        ['20', '2,873', '97 ms', '28.8 ms'],
        ['30', '4,129', '137 ms', '30.2 ms'],
        ['40', '5,159', '256 ms', '31.6 ms'],
        ['45', '5,522', '454 ms', '32.1 ms'],
        ['50', '5,618', '1,043 ms', '32.3 ms'],
      ] },
      { type: 'p', text: 'Throughput rises with traffic until the server saturates near 5,600 tokens/s; after that, more traffic only makes the queue longer. Before the knee latency creeps up; after it, it explodes. With the target "p95 TTFT ≤ 500 ms and p95 gap ≤ 50 ms", the highest tested rate that passes is 45 requests/s: that is this server\u2019s [[goodput]] for this traffic. Plan capacity from goodput, never from peak throughput.' },
      { type: 'p', text: "**4. Little's law.** At 20 requests/s, 18.69 requests/s actually completed (arrivals are random) and each spent 1.096 s in the system on average, so 18.69 × 1.096 = 20.5 requests are in the system at any moment, exactly what the simulation shows. It works backwards too: to keep 128 streams busy with 2-second answers you need 64 requests per second. [[Little's law]] is how you size batches, queues and connection pools." },
      { type: 'p', text: '**5. Levers.** Cap the batch (lower `--max-num-seqs`) for faster per-user streams; raise it for throughput. Fewer bytes per step speed up every memory-bound step: [quantized](#/lesson/quantization) weights and KV cache, or a smaller model. A faster GPU moves both limits: the 80 GB example GPU makes 545 tokens/s at batch 1 and 25,360 at batch 64. More replicas multiply goodput. [Speculative decoding](#/lesson/speculative-decoding) cuts per-user latency at low load but helps little at large batches.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Real GPUs reach only part of their spec-sheet bandwidth and compute, kernels differ by model and batch shape, and CUDA graphs, tensor parallelism and attention backends all change the constants. Benchmark your own model, GPU and traffic mix (vLLM ships a benchmarking CLI) and report throughput together with latency percentiles at that load.' },
    ],
    visual: [
      { type: 'p', text: 'First, batch sizes 1 to 256 on one GPU; then arrival rates from 10 to 60 requests/s. Switch the GPU for the batch experiment.' },
      { type: 'viz', id: 'throughput-vs-latency' },
    ],
    code: [
      { type: 'p', text: '`ai.decodeSpeed({ batch, context, gpu })`, `ai.stepTime(batch, { gpu })`, `ai.batchCurve()`, `ai.offlineSweep()`, `ai.loadSweep({ rates })`, `ai.maxRateWithin({ ttftP95Ms, itlP95Ms })` and `ai.littlesLaw({ ratePerSec })` reproduce every table.' },
      { type: 'playground', examples: [
        { id: 'tl-batch', title: 'Batch sizes', description: 'Throughput and per-user speed.', code: `for (const b of [1, 8, 64, 256]) {
  const d = ai.decodeSpeed({ batch: b, context: 1000 });
  console.log('batch', String(b).padStart(3), d.stepMs.toFixed(2), 'ms', Math.round(d.tokensPerSecond), 'tok/s all,', Math.round(d.perUserTokensPerSecond), 'each,', d.bound);
}
` },
        { id: 'tl-context', title: 'Context length', description: 'Batch 256 with short and long contexts.', code: `for (const context of [100, 1000, 4000]) {
  const s = ai.stepTime({ decode: Array(256).fill(context) });
  console.log(context, 'tokens: memory', s.memoryMs.toFixed(1), 'ms, compute', s.computeMs.toFixed(1), 'ms →', s.bound);
}
` },
        { id: 'tl-goodput', title: 'Goodput', description: 'Highest rate within a latency target.', code: `const m = ai.maxRateWithin({ ttftP95Ms: 500, itlP95Ms: 50 });
for (const r of m.rows) console.log(r.ratePerSec, 'req/s', Math.round(r.throughput), 'tok/s, p95 TTFT', Math.round(r.ttftP95), 'ms');
console.log('goodput:', m.best, 'requests/s');
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Setting', 'Throughput', 'Per-user latency'], rows: [
        ['Small batches (low --max-num-seqs)', 'Lower; GPU underused', 'Fastest streams'],
        ['Large batches', 'Higher, until memory or compute is saturated', 'Slower streams; longer queues when full'],
        ['Run near saturation', 'Maximum tokens per GPU-hour', 'p95 TTFT explodes with small traffic spikes'],
        ['Run at goodput with headroom', 'Lower utilization', 'Stays within the target during spikes'],
        ['Offline job', 'Maximize it', 'Not a concern'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Quoting peak tokens/s as capacity.** At 50 requests/s the server makes 5,618 tokens/s and p95 TTFT is over a second.',
        '**Testing with one request at a time.** You measure latency at batch 1 and nothing about load.',
        '**Ignoring context length.** Long contexts turn large batches memory-bound through the KV cache.',
        '**Average latency in load tests.** The knee shows first in p95 and p99.',
        '**Same settings for chat and batch jobs.** They want opposite ends of the trade-off; use separate servers or priorities.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Decoding reads all the weights every step; batching shares those reads: 40× the throughput at batch 64, 37% slower per user.',
        'Small batches are memory-bound; large batches with long contexts stay memory-bound through the KV cache.',
        'Throughput saturates; after the knee only queues grow. Plan from goodput (45 requests/s at p95 TTFT ≤ 500 ms here).',
        "Little's law: requests in the system = arrival rate × time in the system.",
        'Offline jobs maximize throughput; chat traffic is limited by latency targets.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'tl-easy-tps',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Tokens per second',
      task: 'A decode step for a batch of 64 sequences takes 5.57 ms and gives each sequence one token. How many tokens per second does the server make? (whole number)',
      expected: 'Tokens per second.',
      answer: 11490,
      tolerance: 5,
      verify: () => r0(64 / 0.00557),
      hints: ['64 tokens every 5.57 ms; there are 1,000 ms in a second.'],
      solution: { explanation: '64 ÷ 0.00557 s ≈ **11,490** tokens/s (the engine\u2019s unrounded step time gives 11,488).' },
    },
    {
      id: 'tl-easy-alone',
      type: 'predict',
      difficulty: 'easy',
      title: 'Why one sequence is wasteful',
      task: 'Decoding a single sequence, what limits the speed of each step?',
      expected: 'One option.',
      options: [
        { text: 'Reading all the weights from GPU memory', correct: true, why: '2.5 ms of memory time against 0.02 ms of arithmetic.' },
        { text: 'The arithmetic', why: 'The GPU could do far more arithmetic in that time.' },
        { text: 'The network', why: 'The step happens inside the GPU.' },
      ],
      verify: () => (decodeSpeed({ batch: 1 }).bound === 'memory' ? 'Reading all the weights from GPU memory' : 'The arithmetic'),
      hints: ['Compare memoryMs and computeMs for batch 1.'],
      solution: { explanation: 'Memory. That idle arithmetic is what batching puts to use.' },
    },
    {
      id: 'tl-medium-little',
      type: 'calculate',
      difficulty: 'medium',
      title: "Little's law",
      task: 'You want 128 streams running at all times, and an answer takes 2 seconds end to end. How many requests per second must arrive?',
      expected: 'Requests per second.',
      answer: 64,
      tolerance: 0,
      verify: () => 128 / 2,
      hints: ['In system = rate × time, so rate = in system ÷ time.'],
      solution: { explanation: '128 ÷ 2 = **64** requests/s. With fewer, the batch is smaller on average and some throughput is unused.' },
    },
    {
      id: 'tl-medium-ridge',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Where arithmetic catches up',
      task: 'Ignoring the KV cache, a step does 2 operations per weight per token and reads 2 bytes per weight once. The GPU does 150 × 10¹² operations/s and reads 1,000 × 10⁹ bytes/s. At what batch size do compute time and memory time become equal?',
      expected: 'A batch size.',
      answer: 150,
      tolerance: 0.5,
      verify: () => ridgeBatch('gpu-24'),
      hints: ['Compute: 2 × P × B ÷ (150 × 10¹²). Memory: 2 × P ÷ 10¹². Set them equal.', 'P cancels.'],
      solution: { explanation: '2PB / 150·10¹² = 2P / 10¹² → B = **150**. Below that, decoding is memory-bound; the KV cache pushes the real crossover higher.' },
    },
    {
      id: 'tl-medium-setting',
      type: 'design',
      difficulty: 'medium',
      title: 'Overnight job',
      task: 'Acme summarizes 300 support threads once a night; nobody watches. Which --max-num-seqs would you choose on this server?',
      expected: 'One option.',
      options: [
        { text: '128 or more: the job takes 8.7 s instead of 26.4 s at 8', correct: true, why: 'Only throughput matters for an offline job.' },
        { text: '1: each request finishes fastest', why: 'Each request finishes fast, but the job takes 162.9 s.' },
        { text: '8: a balance between users', why: 'There are no users waiting.' },
      ],
      verify: () => { const rows = offlineSweep(); const best = rows.reduce((a, b) => (b.throughput > a.throughput ? b : a)); return best.maxNumSeqs >= 128 ? '128 or more: the job takes 8.7 s instead of 26.4 s at 8' : 'x'; },
      hints: ['Look at "Job takes".'],
      solution: { explanation: 'An offline job maximizes throughput; per-request latency does not matter.' },
    },
    {
      id: 'tl-fix-throughput',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Throughput, measured wrong',
      task: '`throughput(requests)` should return output tokens per second for the whole run: all output tokens ÷ (last finish − first arrival), in seconds. It averages each request\u2019s own speed instead, which measures per-user speed, not server throughput. Fix it.',
      expected: 'Matches the simulator\u2019s summary.throughput (about 4,129 tokens/s at 30 requests/s).',
      starter: `function throughput(requests) {
  const speeds = requests.map((q) => q.outputTokens / (q.e2eMs / 1000));
  return speeds.reduce((s, x) => s + x, 0) / speeds.length;
}

const r = ai.simulateServing(ai.acmeTraffic({ n: 600, ratePerSec: 30 }));
console.log(throughput(r.requests), r.summary.throughput);
`,
      checkCode: `const r = ai.simulateServing(ai.acmeTraffic({ n: 600, ratePerSec: 30 }));
ai.checkClose('matches the simulator', throughput(r.requests), r.summary.throughput, 1e-6);
const r2 = ai.simulateServing(ai.acmeTraffic({ n: 200, ratePerSec: 10 }));
ai.checkClose('another load', throughput(r2.requests), r2.summary.throughput, 1e-6);`,
      hints: ['Sum outputTokens over all requests.', 'Duration = max(finishedAt) − min(arrival), in ms; divide by 1,000.'],
      solution: {
        code: `function throughput(requests) {
  const tokens = requests.reduce((s, q) => s + q.outputTokens, 0);
  const start = Math.min(...requests.map((q) => q.arrival));
  const end = Math.max(...requests.map((q) => q.finishedAt));
  return tokens / ((end - start) / 1000);
}

const r = ai.simulateServing(ai.acmeTraffic({ n: 600, ratePerSec: 30 }));
console.log(throughput(r.requests), r.summary.throughput);
`,
        explanation: 'The average of per-request speeds is a latency figure (how fast each user\u2019s answer arrives); throughput divides all the work by the wall-clock time of the run.',
      },
    },
    {
      id: 'tl-build-goodput',
      type: 'build',
      difficulty: 'hard',
      title: 'Find the goodput',
      task: 'Write `goodput(rows, target)`: rows are `ai.loadSweep({ rates })` results (sorted by rate); target is `{ ttftP95Ms, itlP95Ms }`. Return the highest `ratePerSec` whose p95 TTFT and p95 inter-token gap are both within the target, or 0 if none is.',
      expected: 'With rates 10–50 in steps of 5 and target { 500, 50 }: 45.',
      starter: `function goodput(rows, target) {
  return Math.max(...rows.map((r) => r.ratePerSec));
}

const rows = ai.loadSweep({ rates: [10, 15, 20, 25, 30, 35, 40, 45, 50] });
console.log(goodput(rows, { ttftP95Ms: 500, itlP95Ms: 50 }));
`,
      checkCode: `const rows = ai.loadSweep({ rates: [10, 15, 20, 25, 30, 35, 40, 45, 50] });
ai.checkEqual('500 ms / 50 ms', goodput(rows, { ttftP95Ms: 500, itlP95Ms: 50 }), 45);
ai.checkEqual('stricter TTFT', goodput(rows, { ttftP95Ms: 150, itlP95Ms: 50 }), 30);
ai.checkEqual('strict gap', goodput(rows, { ttftP95Ms: 500, itlP95Ms: 20 }), 15);
ai.checkEqual('impossible', goodput(rows, { ttftP95Ms: 10, itlP95Ms: 50 }), 0);`,
      hints: ['Filter rows meeting both conditions.', 'Return the last one\u2019s rate, or 0.'],
      solution: {
        code: `function goodput(rows, target) {
  const ok = rows.filter((r) => r.ttftP95 <= target.ttftP95Ms && r.itlP95 <= target.itlP95Ms);
  return ok.length ? ok.at(-1).ratePerSec : 0;
}

const rows = ai.loadSweep({ rates: [10, 15, 20, 25, 30, 35, 40, 45, 50] });
console.log(goodput(rows, { ttftP95Ms: 500, itlP95Ms: 50 }));
`,
        explanation: 'A strict gap target of 20 ms allows only 15 requests/s: the per-step token budget and large batches make gaps longer, so a stricter streaming target costs capacity.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why does batching raise throughput so much for decoding?',
      options: [
        { text: 'All sequences in the batch share one read of the weights', correct: true, explain: 'The memory traffic per step barely grows; the tokens per step multiply.' },
        { text: 'The GPU runs at a higher clock', explain: 'Nothing about the clock changes.' },
        { text: 'Each sequence uses fewer weights', explain: 'Every token uses every weight.' },
      ],
    },
    {
      question: 'Past the knee of a load test, what happens as traffic grows?',
      options: [
        { text: 'Throughput stays flat and latency (especially p95 TTFT) climbs fast', correct: true, explain: '5,522 tokens/s at 45 requests/s, 5,618 at 50, while p95 TTFT goes from 454 ms to 1,043 ms.' },
        { text: 'Both keep rising together', explain: 'The server is saturated.' },
        { text: 'Latency falls because batches are bigger', explain: 'Requests wait in the queue.' },
      ],
    },
    {
      question: 'Batch 256 with 1,000-token contexts is still memory-bound. Why?',
      options: [
        { text: 'Each sequence\u2019s KV cache must be read every step: 8.4 GB here', correct: true, explain: 'With 100-token contexts the same batch becomes compute-bound.' },
        { text: 'The weights are read 256 times', explain: 'Once per step.' },
        { text: 'The GPU has no compute left', explain: 'Compute takes 4.4 ms of the 11.9 ms step.' },
      ],
    },
    {
      question: 'What should capacity planning for a chat product be based on?',
      options: [
        { text: 'The highest load that still meets the latency target (goodput), with headroom', correct: true, explain: 'Peak throughput is reached only with unacceptable latency.' },
        { text: 'Peak tokens per second from an offline benchmark', explain: 'That load gives p95 TTFT over a second.' },
        { text: 'Latency of a single request', explain: 'That says nothing about load.' },
      ],
    },
  ],

  checks: [
    { id: 'b64', compute: () => { const a = decodeSpeed({ batch: 1 }); const b = decodeSpeed({ batch: 64 }); return [r2(a.stepMs), r0(a.tokensPerSecond), r2(b.stepMs), r0(b.tokensPerSecond), r0(b.perUserTokensPerSecond), r0(b.tokensPerSecond / a.tokensPerSecond), r0((1 - b.perUserTokensPerSecond / a.perUserTokensPerSecond) * 100), r1((64 * 1001 * MODEL.kvBytesPerToken) / 1e9), r2(MODEL.weightBytes / 1e9)]; }, expected: [3.5, 285, 5.57, 11488, 180, 40, 37, 2.1, 2.47] },
    { id: 'table', compute: () => batchCurve().filter((c) => [1, 8, 32, 64, 128, 256].includes(c.batch)).map((c) => [c.batch, r2(c.stepMs), r0(c.tokensPerSecond), r0(c.perUserTokensPerSecond)]), expected: [[1, 3.5, 285, 285], [8, 3.73, 2142, 268], [32, 4.52, 7078, 221], [64, 5.57, 11488, 180], [128, 7.67, 16688, 130], [256, 11.87, 21569, 84]] },
    { id: 'ridge', compute: () => [r0(ridgeBatch('gpu-24')), r1((256 * 1001 * MODEL.kvBytesPerToken) / 1e9), r1(decodeSpeed({ batch: 256 }).memoryMs), r1(decodeSpeed({ batch: 256 }).computeMs), stepTime({ decode: Array(256).fill(100) }).bound, MODEL.kvBytesPerToken], expected: [150, 8.4, 10.9, 4.4, 'compute', 32768] },
    { id: 'offline', compute: () => offlineSweep().map((r) => [r.maxNumSeqs, r0(r.throughput), r1(r.tpotMean), r1(r.durationS)]), expected: [[1, 276, 3.5, 162.9], [8, 1700, 4.5, 26.4], [32, 3696, 7.8, 12.1], [128, 5158, 18.7, 8.7], [256, 5178, 23.3, 8.7]] },
    { id: 'load', compute: () => maxRateWithin().rows.filter((r) => [10, 20, 30, 40, 45, 50].includes(r.ratePerSec)).map((r) => [r.ratePerSec, r0(r.throughput), r0(r.ttftP95), r1(r.itlP95)]), expected: [[10, 1482, 71, 8.4], [20, 2873, 97, 28.8], [30, 4129, 137, 30.2], [40, 5159, 256, 31.6], [45, 5522, 454, 32.1], [50, 5618, 1043, 32.3]] },
    { id: 'saturation', compute: () => r0(loadSweep({ rates: [60] })[0].throughput), expected: 5619 },
    { id: 'goodput', compute: () => maxRateWithin().best, expected: 45 },
    { id: 'little', compute: () => { const l = littlesLaw(); return [r2(l.measuredRate), Math.round(l.meanSeconds * 1000) / 1000, r1(l.average), r1(l.predicted)]; }, expected: [18.69, 1.096, 20.5, 20.5] },
    { id: 'gpu80', compute: () => { const c = batchCurve({ gpu: 'gpu-80' }); return [r0(c[0].tokensPerSecond), r0(c.find((x) => x.batch === 64).tokensPerSecond)]; }, expected: [545, 25360] },
    { id: 'prompt-size', compute: () => { const reqs = run(STANDARD).requests; return r0(reqs.reduce((s, q) => s + q.promptTokens, 0) / reqs.length / 100) * 100; }, expected: 1400 },
  ],
};
