// Lesson #5 — KV Cache.

import { kvCacheWork, kvCacheMemory, traceKvCache } from '../../engine/context.js';

const GIB = 2 ** 30;

export default {
  id: 'kv-cache',
  topic: 5,
  title: 'KV Cache',
  track: 'llm',
  level: 'beginner',
  module: 1,
  minutes: 30,
  summary: 'While generating, a model needs the keys and values of every earlier token. The KV cache stores them once instead of recomputing them for every new token — trading memory for a huge saving in compute.',
  objectives: [
    'Explain what is stored in the KV cache and why it is valid to reuse it.',
    'Count the work with and without a cache for a given prompt and output length.',
    'Calculate the cache’s memory per token and per request from a model’s shape.',
    'Explain prefill vs decode, and how the cache relates to prompt caching and serving many users.',
  ],
  prerequisites: ['self-attention', 'context-windows'],
  related: ['prompt-caching', 'prefix-caching', 'paged-attention', 'time-to-first-token', 'continuous-batching', 'context-windows'],
  keyTerms: [
    { term: 'KV cache', definition: 'Memory holding the key and value vectors of every token processed so far in a request, at every layer, so they are not recomputed for each new token.' },
    { term: 'prefill', definition: 'The first phase of a request: processing the whole prompt at once and filling the KV cache.' },
    { term: 'decode', definition: 'The second phase: generating one token at a time, each step reading the cache and adding one new entry.' },
    { term: 'grouped-query attention', definition: 'A design where several query heads share one key/value head, shrinking the KV cache.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'You are writing an essay. To choose word 51, you think about what you have written so far. You **don’t re-read and re-analyse words 1 to 50 from scratch**; you rely on the notes already in your head about them, and you only add a note about word 50.' },
      { type: 'p', text: 'The [[KV cache]] is the model’s set of notes: for every earlier token it keeps the key and value vectors that attention needs, so generating the next token only requires computing them for the newest one.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The "notes" are numbers: a key and a value vector per token, per layer, per key/value head. For big models and long contexts this takes gigabytes of GPU memory per request.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Recall [Self-Attention](#/lesson/self-attention): to process token t, its query is compared with the **keys** of tokens 1…t and blends their **values**. During generation:' },
      {
        type: 'list',
        items: [
          'Earlier tokens never change, and with a causal mask they never look at later tokens — so their keys and values never change either.',
          'So they can be computed once and stored. That store is the KV cache.',
          'Each new token adds one key and one value per layer (per key/value head) to the cache.',
        ],
      },
      { type: 'p', text: 'This splits every request into two phases: [[prefill]] — process the whole prompt in parallel and fill the cache — and [[decode]] — generate one token at a time, reading the cache. Prefill determines how long you wait for the first token; decode determines how fast the rest streams.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Without a cache, writing token t means recomputing keys and values for all t−1 earlier tokens — again and again for every new token. The work grows with the square of the output length.' },
      {
        type: 'worked',
        title: 'Counting the work',
        checkId: 'work',
        steps: [
          { text: 'Prompt: 50 tokens. Generate 100 new tokens.' },
          { text: 'Without cache, step t recomputes 50 + t − 1 positions. Total = Σ (49 + t) for t = 1…100', value: '9,950' },
          { text: 'With cache: the prompt once, then one new position per step: 50 + 99', value: '149' },
          { text: 'Ratio', value: '≈ 67× less' },
        ],
        result: 'Every serving system uses a KV cache: without it, long answers would be impractically slow.',
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'With a KV cache, the model writes a 200-token answer to a 1,000-token prompt. Roughly how many token positions need their keys and values computed in total?',
        checkId: 'predict-1200',
        options: [
          { text: 'About 1,200 — the prompt once, then one per new token', correct: true, explain: 'Right: 1,000 + 199 = 1,199. Each token’s K and V are computed exactly once.' },
          { text: 'About 200 — only the generated tokens', explain: 'The prompt’s keys and values must be computed too (during prefill).' },
          { text: 'About 220,000 — every step recomputes everything', explain: 'That is the no-cache case: Σ (999 + t) for t = 1…200 = 219,900.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'The cache holds, for every token: a key and a value vector, for every layer, for every key/value head. So:' },
      { type: 'math', formula: 'bytes per token = 2 × layers × kv_heads × head_dim × bytes_per_number', explain: 'The 2 is for keys and values. Multiply by the number of tokens for the whole request.' },
      {
        type: 'worked',
        title: 'KV cache memory for a 7B-class model',
        checkId: 'memory',
        steps: [
          { text: 'Shape like Llama 2 7B: 32 layers, 32 key/value heads of 128 dimensions, 16-bit numbers (2 bytes)' },
          { text: 'Per token: 2 × 32 × 32 × 128 × 2 bytes', value: '524,288 bytes = 512 KiB' },
          { text: 'A 4,096-token request: 512 KiB × 4,096', value: '2 GiB' },
          { text: 'With grouped-query attention using 8 key/value heads instead of 32', value: '512 MiB' },
        ],
        result: 'The cache can rival the model’s own weights in size, and it is per request — this is what limits how many users a GPU can serve at once.',
      },
      {
        type: 'list',
        items: [
          '**[[grouped-query attention|Grouped-query attention]]** (and multi-query attention) let several query heads share one key/value head, shrinking the cache several-fold with little quality loss. Many recent open models use it.',
          '**Quantized caches** store keys and values in 8 or fewer bits.',
          '**PagedAttention** stores the cache in fixed-size pages to avoid wasted memory ([PagedAttention](#/lesson/paged-attention)).',
          '**Reuse across requests**: if many requests start with the same prefix (a long system prompt), its cache can be computed once and shared ([Prefix Caching](#/lesson/prefix-caching); providers sell this as [Prompt Caching](#/lesson/prompt-caching)).',
        ],
      },
      { type: 'callout', kind: 'note', title: 'Same answer, less work', text: 'A KV cache is an exact optimisation: the output is identical to recomputing everything. It changes speed and memory, never quality.' },
    ],
    visual: [
      { type: 'p', text: 'Part 2 of this visualization steps through generation: red tokens are recomputed, green ones are reused from the cache. Part 3 is the memory calculator from the worked example — try fewer key/value heads or 8-bit numbers.' },
      { type: 'viz', id: 'context' },
    ],
    code: [
      { type: 'p', text: 'The arithmetic in JavaScript: work with and without a cache, and memory from a model’s shape.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'kv-work',
            title: 'Work with and without a cache',
            description: 'Count key/value computations for growing outputs.',
            code: `function work(prompt, generated) {
  let without = 0;
  for (let t = 1; t <= generated; t++) without += prompt + t - 1;   // recompute all earlier positions
  const withCache = prompt + generated - 1;                          // each position computed once
  return { without, withCache };
}
for (const n of [10, 100, 1000]) {
  const w = work(500, n);
  console.log(\`500-token prompt, \${n} new tokens: without \${w.without.toLocaleString()} · with \${w.withCache.toLocaleString()} · \${(w.without / w.withCache).toFixed(0)}× less\`);
}
`,
          },
          {
            id: 'kv-memory',
            title: 'Cache memory calculator',
            description: 'How many users fit in a GPU’s spare memory?',
            code: `const bytesPerToken = (layers, kvHeads, headDim, bytes) => 2 * layers * kvHeads * headDim * bytes;

const full = bytesPerToken(32, 32, 128, 2);   // no grouped-query attention
const gqa = bytesPerToken(32, 8, 128, 2);     // 8 shared key/value heads
const spare = 40 * 2 ** 30;                    // say 40 GiB left after the weights
const context = 4096;

for (const [name, b] of [['32 KV heads', full], ['8 KV heads', gqa]]) {
  const perRequest = b * context;
  console.log(name, ':', (b / 1024).toFixed(0), 'KiB/token,', (perRequest / 2 ** 30).toFixed(2), 'GiB per 4k request →', Math.floor(spare / perRequest), 'requests at once');
}
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — a decode loop with a cache (pseudo-JavaScript):' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const cache = prefill(promptTokens);        // K and V for every prompt token, every layer
let token = sample(cache.lastLogits);
while (token !== END && out.length < maxTokens) {
  out.push(token);
  const { logits, k, v } = step(token, cache); // attend over cache + this one token
  cache.append(k, v);
  token = sample(logits);
}`,
        notes: [
          { line: 1, text: 'Prefill processes the whole prompt in parallel — this is most of the time to first token.' },
          { line: 5, text: 'Decode: only the new token goes through the model; attention reads all earlier keys/values from the cache.' },
          { line: 6, text: 'The cache grows by one entry per layer per token — memory grows linearly with length.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Aspect', 'Trade-off'],
        rows: [
          ['Compute vs memory', 'The cache saves enormous compute but needs memory per token per request'],
          ['Longer contexts', 'Cache memory grows linearly; fewer requests fit on one GPU at once'],
          ['More users at once', 'Limited by total cache memory, not just compute — serving systems manage it carefully ([Continuous Batching](#/lesson/continuous-batching))'],
          ['Shrinking the cache', 'Grouped-query attention, quantized caches and paging reduce memory, with small or no quality cost'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Confusing the KV cache with prompt caching.** The KV cache lives inside one request. Prompt/prefix caching reuses the cache of a shared prefix across many requests.',
          '**"The cache stores text or answers."** It stores key and value vectors — numbers — for each token and layer.',
          '**"Caching changes the output."** It is exact: same result, less work.',
          '**Ignoring cache memory when planning capacity.** Weights fit, but concurrent long requests run out of cache memory.',
          '**Thinking memory is independent of length.** It grows with every token in the request — prompt and output.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Earlier tokens’ keys and values never change during generation, so they are computed once and cached.',
          'Work drops from roughly n²/2 to n positions; outputs are identical.',
          'Memory per token = 2 × layers × kv_heads × head_dim × bytes — gigabytes per long request for big models.',
          'Prefill fills the cache (time to first token); decode reads it (streaming speed). Sharing a prefix’s cache across requests is prefix/prompt caching.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'kv-with-cache',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Positions computed with a cache',
      task: 'With a KV cache, a model reads a **20-token** prompt and generates **10** tokens. How many token positions have their keys and values computed in total? (The last generated token never needs its own K/V, because nothing comes after it.)',
      expected: 'A whole number.',
      answer: 29,
      tolerance: 0,
      verify: () => kvCacheWork({ promptTokens: 20, newTokens: 10 }).withCache,
      hints: ['The prompt: 20 positions, once.', 'Then one new position per generated token except the last: 9.'],
      solution: { explanation: '20 + 9 = **29**. (Counting the last token too would give 30 — the difference is a detail; what matters is it’s about prompt + output, not their product.)' },
    },
    {
      id: 'kv-what-stored',
      type: 'predict',
      difficulty: 'easy',
      title: 'What is in the cache?',
      task: 'What does the KV cache store?',
      expected: 'The cache’s contents.',
      options: [
        { text: 'The text of previous answers, to reuse for similar questions', why: 'That would be a response cache ([Semantic Caching](#/lesson/semantic-caching)), a different thing.' },
        { text: 'Key and value vectors for each earlier token, at each layer', correct: true, why: 'Exactly what attention needs for the next token.' },
        { text: 'The model’s weights, to load them faster', why: 'Weights are always in memory; the cache is per request.' },
      ],
      hints: ['K and V stand for…?'],
      solution: { explanation: 'Keys and values per token per layer (per key/value head).' },
    },
    {
      id: 'kv-mem-token',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Bytes per token',
      task: 'A model has **24 layers**, **8 key/value heads** of **128 dimensions**, and stores numbers in 16-bit (2 bytes). How many **bytes** of KV cache does one token need?',
      expected: 'Bytes per token.',
      answer: 98304,
      tolerance: 0,
      verify: () => kvCacheMemory({ layers: 24, kvHeads: 8, headDim: 128, bytesPerValue: 2 }).perToken,
      hints: ['2 × layers × kv_heads × head_dim × bytes.', '2 × 24 × 8 × 128 × 2.'],
      solution: { explanation: '2 × 24 × 8 × 128 × 2 = **98,304** bytes = 96 KiB per token.' },
    },
    {
      id: 'kv-gqa-saving',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Grouped-query saving',
      task: 'A model’s cache needs 2 GiB for a 4,096-token request with 32 key/value heads. If it used grouped-query attention with **8** key/value heads (everything else equal), how many **GiB** would the same request need?',
      expected: 'GiB.',
      answer: 0.5,
      tolerance: 0.001,
      verify: () => kvCacheMemory({ layers: 32, kvHeads: 8, headDim: 128, tokens: 4096 }).total / GIB,
      hints: ['Memory is proportional to the number of key/value heads.', '8 / 32 = 1/4.'],
      solution: { explanation: '2 GiB × 8/32 = **0.5 GiB**.' },
    },
    {
      id: 'kv-build-work',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the work counter',
      task: 'Write `kvWork(prompt, generated)` returning `{ without, withCache }`: without a cache, step t (1…generated) computes `prompt + t − 1` positions; with a cache, the total is `prompt + generated − 1`.',
      inputs: 'Two positive integers.',
      expected: 'kvWork(50, 100) → { without: 9950, withCache: 149 }.',
      starter: `function kvWork(prompt, generated) {
  // your code here
}

console.log(kvWork(50, 100));
`,
      checkCode: `if (typeof kvWork !== 'function') ai.check('defines kvWork()', false, 'Define function kvWork(prompt, generated).');
else {
  ai.checkEqual('50 prompt, 100 new', kvWork(50, 100), { without: 9950, withCache: 149 });
  ai.checkEqual('1 prompt, 1 new', kvWork(1, 1), { without: 1, withCache: 1 });
  ai.checkEqual('1000 prompt, 200 new', kvWork(1000, 200), { without: 219900, withCache: 1199 });
}`,
      hints: ['Use a for loop for `without`.', 'withCache is a single formula.'],
      solution: {
        explanation: 'Without a cache the work is a sum that grows quadratically; with a cache it is linear.',
        code: `function kvWork(prompt, generated) {
  let without = 0;
  for (let t = 1; t <= generated; t++) without += prompt + t - 1;
  return { without, withCache: prompt + generated - 1 };
}

console.log(kvWork(50, 100));
`,
      },
    },
    {
      id: 'kv-design-capacity',
      type: 'design',
      difficulty: 'hard',
      title: 'Serving more users',
      task: 'Acme self-hosts a 7B model on one GPU. The weights fit with room to spare, but during busy hours requests queue up and the server reports it is out of memory for new requests. Most requests have long 6,000-token prompts. Which change helps most directly?',
      expected: 'The change that reduces per-request cache memory.',
      options: [
        { text: 'Switch to a model with grouped-query attention, or shorten prompts', correct: true, why: 'Both shrink KV cache memory per request, so more requests fit at once.' },
        { text: 'Lower the temperature', why: 'Temperature changes which tokens are picked, not memory use.' },
        { text: 'Turn off the KV cache to save memory', why: 'Without the cache every token recomputes the whole context — far too slow to serve anyone.' },
      ],
      hints: ['What grows with each concurrent long request?'],
      solution: { explanation: 'Cache memory per request is the bottleneck: fewer key/value heads, shorter contexts, quantized or paged caches all help.' },
    },
  ],

  quiz: [
    {
      question: 'Why is it valid to reuse the keys and values of earlier tokens?',
      options: [
        { text: 'With a causal mask, earlier tokens never look at later ones, so their keys and values don’t change', correct: true, explain: 'Their inputs are fixed, so their K and V are fixed.' },
        { text: 'Because the model is approximating', explain: 'Reuse is exact, not an approximation.' },
        { text: 'Because users rarely notice', explain: 'There is nothing to notice — results are identical.' },
      ],
    },
    {
      question: 'What does the prefill phase do?',
      options: [
        { text: 'Processes the whole prompt in parallel and fills the KV cache', correct: true, explain: 'It is the main part of the time to first token.' },
        { text: 'Generates the answer one token at a time', explain: 'That is the decode phase.' },
        { text: 'Loads the model weights from disk', explain: 'Weights are loaded once when the server starts.' },
      ],
    },
    {
      question: 'How does KV cache memory change with the length of a request?',
      options: [
        { text: 'It stays the same', explain: 'Every token adds entries.' },
        { text: 'It grows linearly with the number of tokens', correct: true, explain: 'One key and one value per token per layer per head.' },
        { text: 'It grows with the square of the length', explain: 'That is attention compute, not cache memory.' },
      ],
    },
    {
      question: 'How is prompt (prefix) caching related to the KV cache?',
      options: [
        { text: 'They are unrelated', explain: 'Prefix caching reuses KV cache entries.' },
        { text: 'Prefix caching keeps the KV cache of a shared prompt beginning and reuses it across requests', correct: true, explain: 'Same idea, applied across requests instead of within one.' },
        { text: 'Prompt caching stores finished answers', explain: 'That is response/semantic caching.' },
      ],
    },
  ],

  checks: [
    {
      id: 'work',
      compute: () => {
        const w = kvCacheWork({ promptTokens: 50, newTokens: 100 });
        return [w.withoutCache, w.withCache, Math.round(w.ratio)];
      },
      expected: [9950, 149, 67],
    },
    {
      id: 'predict-1200',
      compute: () => {
        const w = kvCacheWork({ promptTokens: 1000, newTokens: 200 });
        return [w.withCache, w.withoutCache];
      },
      expected: [1199, 219900],
    },
    {
      id: 'memory',
      compute: () => [
        kvCacheMemory({ layers: 32, kvHeads: 32, headDim: 128 }).perToken,
        kvCacheMemory({ layers: 32, kvHeads: 32, headDim: 128, tokens: 4096 }).total / GIB,
        kvCacheMemory({ layers: 32, kvHeads: 8, headDim: 128, tokens: 4096 }).total / 2 ** 20,
      ],
      expected: [524288, 2, 512],
    },
    { id: 'trace-totals', compute: () => traceKvCache({ prompt: ['a', 'b'], generated: ['c', 'd', 'e'] }).totals, expected: { withoutCache: 9, withCache: 4 } },
  ],
};
