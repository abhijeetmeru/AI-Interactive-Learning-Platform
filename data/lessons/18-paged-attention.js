// Lesson #105 — PagedAttention.

import { pagingComparison, blockWaste, blockSizeSweep, parallelSampling, tracePaging, vllmStartup } from '../../engine/serving/experiments.js';
import { MODEL } from '../../engine/serving/hardware.js';

const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;
const pct1 = (x) => Math.round(x * 1000) / 10;

export default {
  id: 'paged-attention',
  topic: 105,
  title: 'PagedAttention',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 30,
  summary: 'Every running request needs KV-cache memory that grows one token at a time, to a length nobody knows in advance. Reserving the maximum up front wastes most of it; PagedAttention stores the cache in small fixed-size blocks, handed out as tokens arrive and found through a block table, the way an operating system pages memory. This lesson measures the waste of both approaches on Acme traffic, shows what it does to concurrency and latency, and covers block size, sharing blocks between requests, and what happens when blocks run out.',
  objectives: [
    'Name the three kinds of KV-cache waste in contiguous allocation and measure them.',
    'Explain block tables, on-demand allocation and why waste is limited to the last block of each request.',
    'Choose a block size and explain block sharing (copy-on-write) and preemption.',
  ],
  prerequisites: ['kv-cache', 'continuous-batching'],
  related: ['vllm', 'prefix-caching', 'throughput-vs-latency', 'context-windows'],
  keyTerms: [
    { term: 'contiguous allocation', definition: 'Giving each request one unbroken range of KV-cache memory, reserved when it starts.' },
    { term: 'internal fragmentation', definition: 'Memory reserved for a request but never filled, such as space for a 1,024-token answer that is 150 tokens long.' },
    { term: 'external fragmentation', definition: 'Free memory split into holes too small for the next request, though their total would be enough.' },
    { term: 'KV block', definition: 'A fixed-size piece of KV-cache memory holding the keys and values of a fixed number of tokens (16 in the paper).' },
    { term: 'block table', definition: 'A request\u2019s list mapping its logical blocks (tokens 0–15, 16–31, …) to physical blocks anywhere in GPU memory.' },
    { term: 'copy-on-write', definition: 'Several requests share a block until one must change it; only then is the block copied for that request.' },
  ],
  checked: [
    { subject: 'PagedAttention / vLLM paper (Kwon et al., arXiv 2309.06180 v1, SOSP 2023)', version: 'v1, 12 Sep 2023', date: '2026-12-21', source: 'arxiv.org/abs/2309.06180 and ar5iv.labs.arxiv.org/html/2309.06180 (stored copies)' },
    { subject: 'Orca\u2019s up-front KV reservation (Yu et al., OSDI \u201922, §4.2)', version: 'OSDI 2022', date: '2026-12-21', source: 'usenix.org/system/files/osdi22-yu.pdf (stored copy)' },
    { subject: 'vLLM block size default and preemption mode', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'github.com/vllm-project/vllm, v0.35.0: vllm/config/cache.py, docs/configuration/optimization.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Store the KV cache in small fixed-size pages, like an operating system\u2019s memory pages, so little memory is wasted.' },
      { type: 'p', text: 'A hotel that books every guest the largest suite, just in case they bring their whole family, is full with a handful of guests. A hotel that hands out rooms as people actually arrive fits many more.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'The [KV cache](#/lesson/kv-cache) of a request grows by one token per step, and nobody knows how long the answer will be. With [[contiguous allocation]], a server reserves one range for the most the request could need; Orca, for example, reserves `max_tokens` slots for each request in advance. The vLLM paper names three kinds of waste: slots reserved for future tokens, [[internal fragmentation]] from reserving for the maximum length, and [[external fragmentation]] between ranges. It measured that existing systems used only 20.4%–38.2% of KV-cache memory for actual token states.' },
      { type: 'p', text: 'PagedAttention splits the cache into [[KV block]]s of a fixed number of tokens. A request gets a new block only when its last one is full, and its [[block table]] records where each of its blocks lives. The attention kernel reads keys and values through the block table, so the blocks need not be next to each other, exactly like virtual memory pages. Waste is limited to the unfilled part of each request\u2019s last block.' },
      { type: 'worked', title: 'One request: prompt 885 + answer 150 = 1,035 tokens', checkId: 'one-request', steps: [
        { text: 'Paged, blocks of 16: ⌈1,035 ÷ 16⌉ blocks', value: '65 blocks = 1,040 slots, 5 empty' },
        { text: 'Contiguous, max_tokens 1,024 reserved: 885 + 1,024', value: '1,909 slots, 874 empty' },
        { text: 'Contiguous, no max_tokens: reserve to max_model_len', value: '8,192 slots, 7,157 empty' },
        { text: 'Bytes per token (Llama 3.2 1B)', value: '32,768' },
      ], result: 'Paged: 34 MB for this request. Reserved to 8,192 tokens: 268 MB, almost all of it empty while the request runs.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Concurrency.** Memory decides how many requests run together, and the batch size decides throughput ([Throughput vs Latency](#/lesson/throughput-vs-latency)).',
        '**Unknown lengths.** Reserving for the worst case is the only safe contiguous strategy, and the worst case is rare.',
        '**Sharing.** With blocks, several sequences can point at the same physical block: parallel samples of one prompt, beam search, and shared prefixes ([Prefix Caching](#/lesson/prefix-caching)).',
        '**Results.** The paper reports 2–4× the throughput of FasterTransformer and Orca at the same latency.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'A 24 GB GPU at 40% memory holds 187,023 tokens of KV cache. Clients send no max_tokens, so contiguous allocation reserves up to max_model_len (8,192) per request. At most how many requests can run at once?', checkId: 'paging', options: [
        { text: '22', correct: true, explain: '187,023 ÷ 8,192 = 22.8 reservations. With paging, 79 ran at once on the same traffic and memory.' },
        { text: 'About 120: the average request needs about 1,550 tokens', explain: 'That is what paging can fit; contiguous allocation reserves for the worst case.' },
        { text: '256: the batch limit', explain: 'Memory runs out long before the slot limit.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Acme traffic, three allocators.** 600 requests at 30 per second on the illustrative 24 GB GPU with `--gpu-memory-utilization 0.4` (187,023 KV tokens), everything else equal (continuous batching, chunked prefill).' },
      { type: 'label', kind: 'simulated' },
      { type: 'table', caption: 'Waste = memory held by running requests but not filled, averaged over time.', head: ['Allocator', 'Waste', 'Most running at once', 'p50 TTFT', 'p95 TTFT', 'Output tokens/s'], rows: [
        ['Contiguous, max_tokens 1,024 reserved', '33.5%', '67', '64 ms', '395 ms', '4,107'],
        ['Contiguous, max_tokens unset (8,192 reserved)', '77.1%', '22', '4,894 ms', '8,142 ms', '3,019'],
        ['Paged, blocks of 16', '0.4%', '79', '46 ms', '137 ms', '4,129'],
      ] },
      { type: 'p', text: 'Contiguous allocation with no max_tokens wastes three quarters of the cache and caps concurrency at 22; requests queue for seconds. Even with a sensible max_tokens it wastes a third. Paging wastes 0.4% and lets in everyone the traffic brings. The simulator\u2019s first-fit allocator creates [[external fragmentation]] too, visible in the step-by-step view below; on this traffic the reserved-but-unused space is the bigger loss.' },
      { type: 'p', text: '**2. Block size.** Larger blocks mean fewer, larger memory reads for the attention kernel but more empty space in each last block (on average half a block per request). Over the same 600 requests (prompt + answer):' },
      { type: 'table', caption: 'Unfilled slots in each request\u2019s last block.', head: ['Block size', 'Empty slots per request', 'Share of memory'], rows: [
        ['1 token', '0', '0%'],
        ['16', '7.4', '0.47%'],
        ['64', '31.5', '1.99%'],
        ['128', '63.8', '3.95%'],
      ] },
      { type: 'p', text: 'The paper chose 16 as its default: large enough for efficient kernels, small enough that internal fragmentation stays small (16 to 128 worked best on its ShareGPT workload; on short Alpaca sequences, blocks larger than the sequences hurt). vLLM 0.35.0\u2019s configuration default is 64 tokens per block, and the attention backend may choose its own.' },
      { type: 'p', text: '**3. Sharing blocks.** Four samples of one 885-token prompt with 150-token answers: separately, 4 × 65 = 260 blocks (4,160 slots, 136 MB). Sharing the prompt\u2019s 55 full blocks, with [[copy-on-write]] for the partly filled last one, takes 1,520 slots (50 MB): 63.5% less. The paper measured 6.1%–9.8% savings for parallel sampling and 37.6%–55.2% for beam search on its Alpaca traces (short prompts share less). Shared prefixes across requests are the same idea, kept after the request ends: [Prefix Caching](#/lesson/prefix-caching).' },
      { type: 'p', text: '**4. When blocks run out.** Paging admits requests optimistically, so the cache can fill up as answers grow. Then the scheduler preempts requests; the paper evicts all of a sequence\u2019s blocks or none, and either swaps them to CPU memory or recomputes them later. vLLM V1 recomputes by default. [vLLM](#/lesson/vllm) shows what too little memory does: 172 preemptions and 30% more prompt computation at 30 requests per second.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The KV cache dominates memory for long contexts: the paper\u2019s example is OPT-13B at about 800 KB per token, up to 1.6 GB for one 2,048-token request. Llama 3.2 1B, with grouped-query attention, needs 32 KB per token. Paging is now standard in serving engines; the details (block size, kernels, how blocks are stored per layer) differ, and the simulator here models only the memory bookkeeping, not the kernels.' },
    ],
    visual: [
      { type: 'p', text: 'The seven requests from the batching lesson in a tiny KV cache of 320 slots (20 blocks of 16). Compare contiguous reservations, with and without max_tokens, against paged blocks.' },
      { type: 'viz', id: 'paged-attention' },
    ],
    code: [
      { type: 'p', text: '`ai.blockWaste({ tokens, blockSize })`, `ai.blockSizeSweep()`, `ai.parallelSampling({ promptTokens, outputTokens, n, blockSize })` and `ai.pagingComparison({ gpuMemoryUtilization })` reproduce the tables; `ai.simulateServing(requests, { memory: \'contiguous\' | \'paged\' })` runs your own traffic.' },
      { type: 'playground', examples: [
        { id: 'pa-one', title: 'One request', description: 'Slots held by each allocator.', code: `const tokens = 885 + 150;
console.log('paged', ai.blockWaste({ tokens, blockSize: 16 }));
console.log('contiguous, max_tokens 1024:', 885 + 1024, 'slots');
console.log('contiguous, unset:', 8192, 'slots =', (8192 * ai.serving.model.kvBytesPerToken / 1e6).toFixed(0), 'MB');
` },
        { id: 'pa-acme', title: 'Acme traffic', description: 'Contiguous vs paged at 40% memory.', code: `const p = ai.pagingComparison({ gpuMemoryUtilization: 0.4 });
console.log('KV tokens:', p.capacityTokens);
for (const r of p.rows) console.log(r.label.padEnd(48), (r.wasteShare * 100).toFixed(1) + '% waste,', r.peakRunning, 'running, p95 TTFT', Math.round(r.ttftP95), 'ms');
` },
        { id: 'pa-share', title: 'Sharing', description: 'Parallel samples with shared prompt blocks.', code: `for (const n of [2, 4, 8]) {
  const s = ai.parallelSampling({ n });
  console.log(n, 'samples:', s.separate, 'slots separately,', s.shared, 'shared,', (s.saved * 100).toFixed(1) + '% saved');
}
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Contiguous, reserve the maximum', 'Never runs out mid-request', 'Most memory empty; low concurrency'],
        ['Paged, allocate on demand', 'Waste only in last blocks; high concurrency; sharing', 'Indirection in kernels; can run out, so preemption is needed'],
        ['Small blocks', 'Less internal fragmentation, more sharing', 'Less efficient memory access, bigger block tables'],
        ['Large blocks', 'Efficient kernels', 'More waste per request (64 slots per request at 128)'],
        ['Recompute on preemption', 'No CPU memory or transfers', 'Repeats prompt work'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Sizing concurrency by max_model_len.** Real requests are far shorter; with paging, size by actual lengths and watch preemptions.',
        '**Omitting max_tokens on systems that reserve.** Every request then reserves the full context.',
        '**Ignoring preemptions.** They mean the cache is too small for the traffic, and they cost recomputation.',
        '**Assuming paging makes requests faster on its own.** It increases how many run together; per-request speed comes from elsewhere.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Contiguous allocation reserves for the worst case: reserved, internal and external waste (20.4%–38.2% used in the paper\u2019s measurements).',
        'PagedAttention: fixed-size blocks on demand, found through a block table; waste only in the last block.',
        'On Acme traffic at 40% memory: 77.1% waste and 22 requests at once without max_tokens, 0.4% and 79 with paging.',
        'Blocks can be shared (copy-on-write), which also enables prefix caching.',
        'When blocks run out, requests are preempted and recomputed.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'pa-easy-blocks',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Blocks for one request',
      task: 'A request has 1,035 tokens (prompt + answer). How many 16-token blocks does it hold?',
      expected: 'Blocks.',
      answer: 65,
      tolerance: 0,
      verify: () => blockWaste({ tokens: 1035, blockSize: 16 }).blocks,
      hints: ['Round 1,035 ÷ 16 up.'],
      solution: { explanation: '⌈1,035 / 16⌉ = **65** blocks (1,040 slots, 5 of them empty).' },
    },
    {
      id: 'pa-easy-where',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where is the waste?',
      task: 'With PagedAttention, where can a running request waste KV-cache memory?',
      expected: 'One option.',
      options: [
        { text: 'Only in the unfilled part of its last block', correct: true, why: 'Every other block is full; new blocks are taken only when needed.' },
        { text: 'In space reserved for its maximum length', why: 'Nothing is reserved in advance.' },
        { text: 'In holes between its blocks', why: 'Blocks are fixed-size, so any free block fits any request.' },
      ],
      verify: () => (blockWaste({ tokens: 1035, blockSize: 16 }).wasted < 16 ? 'Only in the unfilled part of its last block' : 'x'),
      hints: ['When does a request take a new block?'],
      solution: { explanation: 'Less than one block per request: 7.4 slots on average with blocks of 16 on Acme traffic.' },
    },
    {
      id: 'pa-medium-reserve',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Reserved and empty',
      task: 'A system reserves prompt + max_tokens. A request has an 885-token prompt, max_tokens 1,024, and its answer turns out to be 150 tokens. How many reserved slots stay empty?',
      expected: 'Slots.',
      answer: 874,
      tolerance: 0,
      verify: () => 885 + 1024 - (885 + 150),
      hints: ['Reserved: 885 + 1,024. Used: 885 + 150.'],
      solution: { explanation: '1,909 − 1,035 = **874** empty slots, 46% of the reservation, while the request runs.' },
    },
    {
      id: 'pa-medium-concurrency',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How many reservations fit?',
      task: 'The KV cache holds 187,023 tokens. Each request reserves 8,192. How many requests can run at once? (whole requests)',
      expected: 'Requests.',
      answer: 22,
      tolerance: 0,
      verify: () => Math.floor(pagingComparison().capacityTokens / 8192),
      hints: ['187,023 ÷ 8,192, rounded down.'],
      solution: { explanation: '**22**, the peak the simulation reached; paging ran 79 at once on the same memory.' },
    },
    {
      id: 'pa-medium-blocksize',
      type: 'design',
      difficulty: 'medium',
      title: 'Short requests',
      task: 'Your traffic is mostly very short: prompts and answers of 20–60 tokens. Which block size wastes the least while keeping kernels efficient?',
      expected: 'One option.',
      options: [
        { text: '16', correct: true, why: 'Small enough that the last block is not mostly empty for short sequences; the paper found larger blocks hurt when sequences are shorter than a block.' },
        { text: '128', why: 'A 40-token request would leave 88 slots empty.' },
        { text: '1', why: 'No waste, but the kernels read memory one token at a time and the block tables grow huge.' },
      ],
      verify: () => { const rows = blockSizeSweep({ sizes: [16, 128] }); return rows[0].meanWasted < rows[1].meanWasted ? '16' : '128'; },
      hints: ['Waste per request is about half a block.'],
      solution: { explanation: 'Small blocks for short sequences; vLLM lets you set --block-size, though its backend may prefer its own default.' },
    },
    {
      id: 'pa-build-allocator',
      type: 'build',
      difficulty: 'hard',
      title: 'A block allocator',
      task: 'Write `makeAllocator(numBlocks, blockSize)` returning `{ grow(id, tokens), free(id), freeBlocks() }`. `grow` makes request `id` hold enough blocks for `tokens` tokens (taking free blocks only when needed) and returns false without changing anything if there are not enough free blocks; `free` returns all of a request\u2019s blocks.',
      expected: 'With 20 blocks of 16: grow("A", 40) takes 3 blocks; grow("A", 49) takes a 4th; free("A") gives all back.',
      starter: `function makeAllocator(numBlocks, blockSize) {
  let free = numBlocks;
  return {
    grow(id, tokens) { free -= Math.ceil(tokens / blockSize); return true; },
    free(id) {},
    freeBlocks: () => free,
  };
}

const a = makeAllocator(20, 16);
console.log(a.grow('A', 40), a.freeBlocks());
`,
      checkCode: `const a = makeAllocator(20, 16);
ai.checkEqual('first 40 tokens', [a.grow('A', 40), a.freeBlocks()], [true, 17]);
ai.checkEqual('same length again takes nothing', [a.grow('A', 40), a.freeBlocks()], [true, 17]);
ai.checkEqual('49 tokens needs a 4th block', [a.grow('A', 49), a.freeBlocks()], [true, 16]);
ai.checkEqual('too big: refused, nothing taken', [a.grow('B', 16 * 17), a.freeBlocks()], [false, 16]);
a.free('A');
ai.checkEqual('free returns them', a.freeBlocks(), 20);
const b = makeAllocator(4, 16);
ai.checkEqual('two requests share the pool', [b.grow('X', 30), b.grow('Y', 33), b.freeBlocks()], [true, false, 2]);`,
      hints: ['Keep a Map from id to the number of blocks it holds.', 'need = ceil(tokens / blockSize) − held; if need > free, return false.'],
      solution: {
        code: `function makeAllocator(numBlocks, blockSize) {
  let free = numBlocks;
  const held = new Map();
  return {
    grow(id, tokens) {
      const have = held.get(id) ?? 0;
      const need = Math.ceil(tokens / blockSize) - have;
      if (need <= 0) return true;
      if (need > free) return false;
      free -= need;
      held.set(id, have + need);
      return true;
    },
    free(id) {
      free += held.get(id) ?? 0;
      held.delete(id);
    },
    freeBlocks: () => free,
  };
}

const a = makeAllocator(20, 16);
console.log(a.grow('A', 40), a.freeBlocks());
`,
        explanation: 'This is the bookkeeping half of PagedAttention: requests grow one block at a time, and any free block serves any request, so there is no external fragmentation. A real allocator also records which physical blocks each request holds (its block table).',
      },
    },
    {
      id: 'pa-fix-share',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Counting shared blocks',
      task: '`sharedSlots(prompt, output, n, B)` should return the KV slots for n samples of one prompt when the prompt\u2019s FULL blocks are shared: full prompt blocks once, plus for each sample the blocks for the rest of its tokens (the partly filled prompt block, copied, and its own answer). It shares every prompt token, including the partial last block, which cannot be shared once samples start writing different tokens into it. Fix it.',
      expected: 'sharedSlots(885, 150, 4, 16) → 1520.',
      starter: `function sharedSlots(prompt, output, n, B) {
  const promptSlots = Math.ceil(prompt / B) * B;
  const perSample = Math.ceil(output / B) * B;
  return promptSlots + n * perSample;
}

console.log(sharedSlots(885, 150, 4, 16));
`,
      checkCode: `ai.checkEqual('lesson example', sharedSlots(885, 150, 4, 16), 1520);
ai.checkEqual('matches the course', sharedSlots(885, 150, 8, 16), ai.parallelSampling({ n: 8 }).shared);
ai.checkEqual('prompt fills its blocks exactly', sharedSlots(32, 10, 2, 16), 32 + 2 * 16);`,
      hints: ['Full prompt blocks: floor(prompt / B).', 'Each sample holds ceil((prompt + output − fullBlocks × B) / B) blocks of its own.'],
      solution: {
        code: `function sharedSlots(prompt, output, n, B) {
  const full = Math.floor(prompt / B);
  const ownTokens = prompt + output - full * B;
  return full * B + n * Math.ceil(ownTokens / B) * B;
}

console.log(sharedSlots(885, 150, 4, 16));
`,
        explanation: '885 tokens = 55 full blocks + 5 tokens. Those 5, plus 150 answer tokens, are each sample\u2019s own: 10 blocks. 880 + 4 × 160 = **1,520** slots against 4,160 unshared.',
      },
    },
  ],

  quiz: [
    {
      question: 'Which waste does PagedAttention remove almost completely?',
      options: [
        { text: 'Space reserved for tokens a request may never produce', correct: true, explain: 'Blocks are taken only as tokens arrive.' },
        { text: 'The weights\u2019 memory', explain: 'Paging is about the KV cache.' },
        { text: 'The unfilled part of each last block', explain: 'That remains, but it is less than one block per request.' },
      ],
    },
    {
      question: 'What does a block table do?',
      options: [
        { text: 'Maps a request\u2019s logical blocks to physical blocks anywhere in memory', correct: true, explain: 'Like a page table in an operating system.' },
        { text: 'Lists the requests waiting for memory', explain: 'That is the scheduler\u2019s queue.' },
        { text: 'Stores the model\u2019s weights in blocks', explain: 'Only the KV cache is paged.' },
      ],
    },
    {
      question: 'Why does paging need preemption, while contiguous reservation does not?',
      options: [
        { text: 'Paging admits requests before knowing how long they will grow, so the cache can fill up mid-request', correct: true, explain: 'Reservation guarantees space in advance at the cost of waste.' },
        { text: 'Paged blocks wear out', explain: 'Nothing wears out.' },
        { text: 'Contiguous memory is faster to recompute', explain: 'Unrelated.' },
      ],
    },
    {
      question: 'Four samples of one long prompt. What makes sharing possible?',
      options: [
        { text: 'All four block tables point to the same physical prompt blocks; a block is copied only when one sample must change it', correct: true, explain: 'Copy-on-write: 63.5% fewer slots in the lesson\u2019s example.' },
        { text: 'The samples are generated one after another', explain: 'They run together.' },
        { text: 'The prompt is stored in CPU memory', explain: 'Sharing happens in GPU memory.' },
      ],
    },
  ],

  checks: [
    { id: 'one-request', compute: () => { const w = blockWaste({ tokens: 1035, blockSize: 16 }); return [w.blocks, w.allocated, w.wasted, 885 + 1024, 885 + 1024 - 1035, 8192 - 1035, MODEL.kvBytesPerToken, r0((w.allocated * MODEL.kvBytesPerToken) / 1e6), r0((8192 * MODEL.kvBytesPerToken) / 1e6)]; }, expected: [65, 1040, 5, 1909, 874, 7157, 32768, 34, 268] },
    { id: 'paging', compute: () => { const p = pagingComparison(); return [p.capacityTokens, Math.floor(p.capacityTokens / 8192), ...p.rows.map((r) => [pct1(r.wasteShare), r.peakRunning, r0(r.ttftP50), r0(r.ttftP95), r0(r.throughput)])]; }, expected: [187023, 22, [33.5, 67, 64, 395, 4107], [77.1, 22, 4894, 8142, 3019], [0.4, 79, 46, 137, 4129]] },
    { id: 'block-sizes', compute: () => blockSizeSweep().map((r) => [r.blockSize, r1(r.meanWasted), Math.round(r.share * 10000) / 100]), expected: [[1, 0, 0], [16, 7.4, 0.47], [64, 31.5, 1.99], [128, 63.8, 3.95]] },
    { id: 'sharing', compute: () => { const s = parallelSampling(); return [s.separate, s.shared, pct1(s.saved), r0(s.separateMB), r0(s.sharedMB), Math.floor(885 / 16)]; }, expected: [4160, 1520, 63.5, 136, 50, 55] },
    { id: 'opt13b', compute: () => [(2 * 5120 * 40 * 2) / 1024, Math.round(((2 * 5120 * 40 * 2 * 2048) / 2 ** 30) * 10) / 10], expected: [800, 1.6] },
    { id: 'avg-request', compute: async () => { const { traffic, STANDARD } = await import('../../engine/serving/experiments.js'); const t = traffic(STANDARD); return Math.round(t.reduce((s, q) => s + q.promptTokens + q.outputTokens, 0) / t.length / 50) * 50; }, expected: 1550 },
    { id: 'toy', compute: () => { const p = tracePaging(); const c = tracePaging({ memory: 'contiguous', maxTokensSet: false }); return [p.result.peakRunning, c.result.peakRunning, p.steps[0].state.capacity / 16]; }, expected: [5, 2, 20] },
    { id: 'vllm-default-ref', compute: () => vllmStartup().blocks, expected: 8644 },
  ],
};
