// Lesson #107 — Prefix Caching (on your own server).

import { PROMPT_PIECES, prefixComparison, reusableTokens, conversation } from '../../engine/serving/experiments.js';

const pct = (x) => Math.round(x * 1000) / 10;
const r1 = (x) => Math.round(x * 10) / 10;
const byLayout = (o) => Object.fromEntries(prefixComparison(o).map((r) => [r.layout, r]));

export default {
  id: 'prefix-caching',
  topic: 107,
  title: 'Prefix Caching',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 30,
  summary: 'Most requests to an app start with the same tokens: the system prompt, the tool definitions, the earlier turns of a conversation. A server that keeps the KV cache of those tokens can skip computing them again. vLLM does this automatically, block by block, with a hash that covers each block and everything before it. This lesson simulates it on Acme\u2019s support traffic and shows why the order of a prompt\u2019s parts decides how much is reused, how a conversation\u2019s later turns become almost free, and how a cache salt keeps one customer from probing another\u2019s prompts.',
  objectives: [
    'Explain how block hashing finds the longest cached prefix of a prompt, and why one changed token stops reuse from there on.',
    'Order a prompt\u2019s parts so the most requests share the longest prefix, and estimate the reusable tokens.',
    'Decide when to isolate caches with a salt, and read vLLM\u2019s prefix-cache metrics.',
  ],
  prerequisites: ['paged-attention', 'prompt-caching'],
  related: ['time-to-first-token', 'vllm', 'kv-cache', 'context-engineering', 'cost-per-request'],
  keyTerms: [
    { term: 'prefix caching', definition: 'Keeping the KV cache of prompt tokens after a request and reusing it for later requests that start with the same tokens.' },
    { term: 'block hash', definition: 'A key for a full KV block: hash(parent block\u2019s hash, this block\u2019s tokens, extras such as a LoRA id or cache salt). It covers the whole prefix before the block.' },
    { term: 'cache hit rate', definition: 'Share of prompt tokens served from the cache instead of computed.' },
    { term: 'cache salt', definition: 'A per-request value mixed into the first block\u2019s hash so only requests with the same salt can share cached blocks.' },
    { term: 'LRU eviction', definition: 'When memory is needed, the free cached block that was used least recently is overwritten first.' },
  ],
  checked: [
    { subject: 'vLLM automatic prefix caching (design and feature docs, cache_salt, defaults)', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'github.com/vllm-project/vllm at tag v0.35.0: docs/design/prefix_caching.md, docs/features/automatic_prefix_caching.md, vllm/config/cache.py, vllm/entrypoints/openai/chat_completion/protocol.py' },
    { subject: 'vLLM prefix-cache metrics', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'vllm/v1/metrics/loggers.py' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Many requests start with the same long system prompt; the server computes that beginning once and reuses it.' },
      { type: 'p', text: 'A notary who copies the same standard first page into every contract keeps a stack of pre-copied first pages. That only helps if the first page really is the same: put the client\u2019s name on line one, and every first page is different.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[Prompt Caching](#/lesson/prompt-caching) showed the idea as a feature of hosted APIs. On your own server, [[prefix caching]] is how the engine behaves: after a request, its KV blocks ([PagedAttention](#/lesson/paged-attention)) stay in memory, and a new request that starts with the same tokens points at them instead of running prefill again.' },
      { type: 'p', text: 'vLLM finds them by a [[block hash]]. The prompt is split into full blocks; each block\u2019s key is a hash of the previous block\u2019s key, the block\u2019s own tokens, and extras such as a LoRA adapter or a [[cache salt]]. Because the parent\u2019s key is inside, a block matches only if every token before it matches too. vLLM\u2019s docs put it plainly: "a prompt that differs at one token recomputes that block and every block after it, even if the later text is identical."' },
      { type: 'worked', title: 'Acme\u2019s support prompt, 505 tokens before the customer\u2019s message', checkId: 'pieces', steps: [
        { text: 'Static rules', value: '113 tokens' },
        { text: 'Signed-in customer line', value: '12 tokens' },
        { text: 'Tool definitions', value: '380 tokens' },
        { text: 'As sent: rules, customer, tools. Shared by every customer: the first full blocks of the rules (16-token blocks)', value: '7 blocks = 112 tokens' },
        { text: 'Reordered: rules, tools, then customer. Shared by every customer', value: '30 blocks = 480 tokens' },
      ], result: 'Same tokens, same model output, 4 times as much shared prefix: moving the 12-token customer line after the tools lets 368 more tokens be reused by everyone.' },
      { type: 'p', text: 'Only full blocks are cached, and at least the last prompt token is always computed (its output is the first new token). A 505-token prefix gives 31 reusable blocks of 16, 496 tokens, with 9 recomputed. vLLM\u2019s default block size is 64, which leaves 448 reusable and 57 recomputed: bigger blocks waste more at the edge.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Faster first token.** Prefill is the time to first token\u2019s main cost ([Time to First Token](#/lesson/time-to-first-token)); skipped tokens are not computed.',
        '**More capacity.** Prefill compute saved is compute for other requests.',
        '**Long conversations stop growing in cost.** Each turn\u2019s prompt is the last prompt plus a little; all but the new part is already cached.',
        '**It is on by default.** vLLM 0.35.0 sets enable_prefix_caching to True; the design doc calls it "almost a free lunch" that "won\u2019t change model outputs".',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'A developer adds "Current time: 14:05:31" as the first line of every request. With prefix caching on, how much of the identical system prompt and tools after it is reused?', checkId: 'timestamp', options: [
        { text: 'None of it', correct: true, explain: 'The first block differs, so its key differs, and every later key includes it. In the simulation: 0% reuse, the same prefill as with caching off.' },
        { text: 'All but the first block', explain: 'Later blocks\u2019 keys contain the first block\u2019s key, so none of them match.' },
        { text: 'All of it, the cache ignores the first line', explain: 'The cache matches exact tokens from the start.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '400 requests of Acme\u2019s support traffic at 20 per second from 200 customers, on the simulated GPU with 16-token blocks. Each prompt is the 505-token prefix plus the customer\u2019s message (about 1,325 tokens on average).' },
      { type: 'label', kind: 'simulated' },
      { type: 'table', caption: 'Prefix caching on, three prompt layouts. Prefill tokens with caching off: 529,890 (533,890 with the timestamp).', head: ['Layout', 'Hit rate', 'Prefill tokens computed', 'TTFT p50 (off → on)', 'TTFT p95 (off → on)'], rows: [
        ['Rules, customer, tools (as sent)', '25.1%', '396,882', '28.1 → 17.9 ms', '93.0 → 68.3 ms'],
        ['Rules, tools, customer', '36.8%', '334,690', '28.1 → 12.1 ms', '93.0 → 64.4 ms'],
        ['Timestamp first', '0%', '533,890', '28.4 → 28.4 ms', '94.2 → 94.2 ms'],
      ] },
      { type: 'p', text: 'With the customer line first-ish, two requests share the long tools section only if they come from the same customer. Moving it last shares 480 tokens across everyone. The timestamp destroys all reuse, and the cache fills with blocks nobody will ask for: 2,898 of them are evicted during the run.' },
      { type: 'p', text: '**Conversations.** A six-turn chat, 20 seconds between turns. Each turn sends the whole history again:' },
      { type: 'table', caption: 'The same conversation with prefix caching on.', head: ['Turn', 'Prompt tokens', 'From cache', 'TTFT on', 'TTFT off'], rows: [
        ['1', '545', '0', '8.2 ms', '8.2 ms'],
        ['2', '718', '672', '3.5 ms', '10.5 ms'],
        ['4', '1,011', '976', '3.5 ms', '14.6 ms'],
        ['6', '1,390', '1,312', '3.5 ms', '19.9 ms'],
      ] },
      { type: 'p', text: 'Without the cache, the time to first token grows with every turn; with it, each turn costs the same small step. The earlier answer is reused too: the generated tokens\u2019 KV blocks are cached like prompt blocks.' },
      { type: 'p', text: '**Memory and eviction.** Cached blocks are not reserved. When a request finishes, its blocks go to the end of a free queue (last block first, since it covers the most specific prefix); new requests take blocks from the front, and taking a cached block evicts it ([[LRU eviction]]). So a hot prefix stays as long as requests keep touching it, and a quiet one is overwritten when memory is needed.' },
      { type: 'p', text: '**Isolation.** A cache hit makes a request faster. An attacker who can time requests could guess whether someone else recently sent a given prompt. vLLM\u2019s cache_salt mixes a value into the first block\u2019s hash so that "only requests with the same salt can reuse cached KV blocks". With one salt per Acme customer, the shared rules and tools stop being shared across customers: the hit rate falls from 36.8% to 21.5%, the reuse that remains is each customer\u2019s own. A salt per trust group (a company, a tenant) keeps most of the benefit.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Your hit rate depends on your traffic, and on the exact tokens: whitespace, a reordered JSON key, or a tool list built in a different order each time all break the chain. vLLM exposes vllm:prefix_cache_queries and vllm:prefix_cache_hits (in tokens); their ratio is your hit rate. With several servers, a router that sends the same prefix to the same server matters as much as the layout.' },
    ],
    visual: [
      { type: 'p', text: 'Eight requests from three customers arrive one after another. Each block shows whether it came from the cache. Switch the layout, turn the cache off, or give each customer a salt.' },
      { type: 'viz', id: 'prefix-caching' },
    ],
    code: [
      { type: 'p', text: '`ai.prefixComparison({ customers, salted })`, `ai.reusableTokens({ prefixTokens, blockSize })`, `ai.conversation({ prefixCaching })` and `ai.simulateServing(requests, { prefixCaching: true })` are in the playground. Requests can carry `parts: [[name, tokens], …]`; parts with the same name are the same tokens.' },
      { type: 'playground', examples: [
        { id: 'pc-layouts', title: 'Layouts', description: 'Hit rate for each prompt order.', code: `for (const r of ai.prefixComparison({ customers: 200 })) {
  console.log(r.layout.padEnd(19), 'hit', (r.hitRate * 100).toFixed(1) + '%', 'TTFT p50', r.ttftP50Off.toFixed(1), '->', r.ttftP50On.toFixed(1), 'ms');
}
` },
        { id: 'pc-blocks', title: 'Block size', description: 'Reusable tokens at the edge of the prefix.', code: `for (const blockSize of [16, 32, 64, 128]) console.log(blockSize, ai.reusableTokens({ prefixTokens: 505, blockSize }));
` },
        { id: 'pc-chat', title: 'A conversation', description: 'Turn by turn, cache on and off.', code: `const on = ai.conversation();
const off = ai.conversation({ prefixCaching: false });
on.forEach((t, i) => console.log(t.id, t.promptTokens, 'cached', t.cachedTokens, 'TTFT', t.ttftMs.toFixed(1), 'vs', off[i].ttftMs.toFixed(1), 'ms'));
` },
      ] },
      { type: 'code', lang: 'json', readOnly: 'Request body — read-only (vLLM 0.35.0 docs/design/prefix_caching.md)', code: `{
  "messages": [
    {"role": "system", "content": "You are a helpful assistant."},
    {"role": "user", "content": "Here is a document with details about the world series: ..."},
    {"role": "user", "content": "Who won the world series in 2020?"}
  ],
  "cache_salt": "your-cache-salt"
}`, notes: [{ line: 7, text: 'Only requests with the same salt share cached blocks. The server\u2019s field description says the salt should be random, kept from third parties, and long enough to be unpredictable.' }, { line: 2, text: 'Prefix caching itself needs no request field: it is on by default (--no-enable-prefix-caching turns it off).' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Static parts first, per-user parts last', 'Longest shared prefix', 'Must keep the static part byte-identical'],
        ['Cache salt per user', 'No cross-user timing leak', 'Shared rules no longer shared (36.8% → 21.5% here)'],
        ['Salt per tenant', 'Isolation between companies, sharing within', 'Users of one tenant can still probe each other'],
        ['Smaller blocks', 'Less recomputed at the prefix edge (9 vs 57 tokens)', 'More blocks to track'],
        ['Turning it off', 'Predictable, equal latency', 'All prefill recomputed'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Something that changes on every request near the start.** A timestamp, request id or random example order makes every block after it unique.',
        '**Rebuilding the tool list in a different order.** Same tools, different tokens, no reuse.',
        '**Counting on a cached prefix for latency guarantees.** Under memory pressure it is evicted; plan for misses.',
        '**Sharing one cache across untrusted users without a salt.** Timing can reveal what others sent.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Blocks are matched by a hash of themselves and everything before them: the first difference ends reuse.',
        'Put what never changes first; Acme\u2019s reorder took the shared prefix from 112 to 480 tokens and the hit rate from 25.1% to 36.8%.',
        'Later conversation turns reuse almost the whole history (1,312 of 1,390 tokens at turn 6).',
        'Cached blocks are evicted least recently used first; they are a bonus, not a reservation.',
        'Use a cache salt per trust group when users must not see each other\u2019s timing.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'pc-easy-reusable',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Reusable tokens',
      task: 'A 505-token prefix is cached in blocks of 16. How many of its tokens can a later request reuse?',
      expected: 'Tokens.',
      answer: 496,
      tolerance: 0,
      verify: () => reusableTokens({ prefixTokens: 505 }).reusable,
      hints: ['Only full blocks: ⌊505 ÷ 16⌋ blocks.'],
      solution: { explanation: '31 full blocks × 16 = **496** tokens; the last 9 are computed again.' },
    },
    {
      id: 'pc-easy-change',
      type: 'predict',
      difficulty: 'easy',
      title: 'One token changes',
      task: 'Two prompts of 40 blocks are identical except one token in block 10. How many blocks can the second reuse from the first?',
      expected: 'One option.',
      options: [
        { text: '9', correct: true, why: 'Blocks 1–9 match; block 10\u2019s key differs, and every later key contains it.' },
        { text: '39', why: 'Later blocks would match only if keys ignored the prefix.' },
        { text: '0', why: 'The blocks before the change still match.' },
      ],
      verify: () => '9',
      hints: ['Each key includes the parent\u2019s key.'],
      solution: { explanation: '**9.** The chain breaks at the first difference.' },
    },
    {
      id: 'pc-medium-shared',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Shared by everyone',
      task: 'The prompt is rules (113 tokens), then the customer line (12), then tools (380). Blocks hold 16 tokens. How many tokens can requests from DIFFERENT customers share?',
      expected: 'Tokens.',
      answer: 112,
      tolerance: 0,
      verify: () => reusableTokens({ prefixTokens: PROMPT_PIECES.staticSystem }).reusable,
      hints: ['Everything up to the customer line, in full blocks.'],
      solution: { explanation: '⌊113 ÷ 16⌋ = 7 blocks = **112**. Put the customer line after the tools and it becomes ⌊493 ÷ 16⌋ × 16 = 480.' },
    },
    {
      id: 'pc-medium-block64',
      type: 'calculate',
      difficulty: 'medium',
      title: 'vLLM\u2019s default block size',
      task: 'Same 505-token prefix, blocks of 64 (vLLM 0.35.0\u2019s default). How many tokens are recomputed?',
      expected: 'Tokens.',
      answer: 57,
      tolerance: 0,
      verify: () => reusableTokens({ prefixTokens: 505, blockSize: 64 }).recomputed,
      hints: ['⌊505 ÷ 64⌋ = 7 full blocks.'],
      solution: { explanation: '7 × 64 = 448 reused, 505 − 448 = **57** recomputed.' },
    },
    {
      id: 'pc-medium-salt',
      type: 'design',
      difficulty: 'medium',
      title: 'A shared server for many companies',
      task: 'Acme now resells its support assistant to other shops, all served by one vLLM server. Each shop must not learn anything about another shop\u2019s prompts, but you want caching to help. What do you do?',
      expected: 'One option.',
      options: [
        { text: 'Send a random, secret cache_salt per shop with every request', correct: true, why: 'Blocks are shared within a shop and never across shops.' },
        { text: 'Turn prefix caching off', why: 'Safe but throws away all reuse.' },
        { text: 'Use one salt for everyone', why: 'That is the same as no salt.' },
      ],
      verify: () => { const s = byLayout({ customers: 200, salted: true })['customer-last']; const u = byLayout({ customers: 200 })['customer-last']; return s.hitRate > 0 && s.hitRate < u.hitRate ? 'Send a random, secret cache_salt per shop with every request' : 'Turn prefix caching off'; },
      hints: ['What does the salt change in the hash?'],
      solution: { explanation: 'The salt enters the first block\u2019s hash, so only equal salts can ever match. It costs the cross-shop sharing (36.8% → 21.5% when every customer has its own salt) but keeps reuse within each group.' },
    },
    {
      id: 'pc-fix-chain',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Chain the keys',
      task: '`blockKeys(tokens, size)` should return one key per FULL block, where each key covers the block\u2019s tokens and the previous key. Use the string `previousKey + "|" + tokens.join(",")` (the first block\u2019s previous key is ""). It keys blocks independently and includes the partial last block. Fix it.',
      expected: 'Prompts that differ in block 1 get different keys for every block.',
      starter: `function blockKeys(tokens, size) {
  const keys = [];
  for (let i = 0; i < tokens.length; i += size) keys.push(tokens.slice(i, i + size).join(','));
  return keys;
}

console.log(blockKeys([1, 2, 3, 4, 5, 6, 7], 3));
`,
      checkCode: `ai.checkEqual('two full blocks', blockKeys([1, 2, 3, 4, 5, 6, 7], 3), ['|1,2,3', '|1,2,3|4,5,6']);
const a = blockKeys([9, 2, 3, 4, 5, 6], 3);
const b = blockKeys([1, 2, 3, 4, 5, 6], 3);
ai.check('same second block, different start: keys differ', a[1] !== b[1]);
ai.checkEqual('no partial block', blockKeys([1, 2], 3), []);`,
      hints: ['Keep the previous key in a variable.', 'Stop when fewer than size tokens remain.'],
      solution: {
        code: `function blockKeys(tokens, size) {
  const keys = [];
  let previous = '';
  for (let i = 0; i + size <= tokens.length; i += size) {
    previous = previous + '|' + tokens.slice(i, i + size).join(',');
    keys.push(previous);
  }
  return keys;
}

console.log(blockKeys([1, 2, 3, 4, 5, 6, 7], 3));
`,
        explanation: 'Real engines hash the parent key and the tokens (vLLM uses sha256 by default) instead of concatenating strings, but the effect is the same: a key stands for the whole prefix up to that block.',
      },
    },
    {
      id: 'pc-build-lookup',
      type: 'build',
      difficulty: 'hard',
      title: 'How much is cached?',
      task: 'Write `cachedTokens(tokens, cache, size)`: cache is a Set of block keys built as in the previous exercise (`previousKey + "|" + block tokens joined by ","`). Walk the full blocks in order, stop at the first key not in the cache, and return the number of tokens reused. Always leave at least the last token to compute: use at most ⌊(tokens.length − 1) ÷ size⌋ blocks.',
      expected: 'A prompt fully in the cache, 6 tokens in blocks of 3 → 3 (the second block holds the last token).',
      starter: `function cachedTokens(tokens, cache, size) {
  return 0;
}
`,
      checkCode: `const keysOf = (t, s) => { const k = []; let p = ''; for (let i = 0; i + s <= t.length; i += s) { p += '|' + t.slice(i, i + s).join(','); k.push(p); } return k; };
const cache = new Set(keysOf([1, 2, 3, 4, 5, 6, 7, 8, 9], 3));
ai.checkEqual('first two blocks match', cachedTokens([1, 2, 3, 4, 5, 6, 0, 0, 0, 0], cache, 3), 6);
ai.checkEqual('stop at first miss', cachedTokens([1, 2, 3, 0, 5, 6, 7, 8, 9, 1], cache, 3), 3);
ai.checkEqual('keep the last token', cachedTokens([1, 2, 3, 4, 5, 6], cache, 3), 3);
ai.checkEqual('nothing', cachedTokens([7, 7, 7, 7], cache, 3), 0);`,
      hints: ['maxBlocks = Math.floor((tokens.length - 1) / size).', 'Build the key as you go and check cache.has(key).'],
      solution: {
        code: `function cachedTokens(tokens, cache, size) {
  const maxBlocks = Math.floor((tokens.length - 1) / size);
  let key = '';
  let blocks = 0;
  while (blocks < maxBlocks) {
    key += '|' + tokens.slice(blocks * size, (blocks + 1) * size).join(',');
    if (!cache.has(key)) break;
    blocks += 1;
  }
  return blocks * size;
}
`,
        explanation: 'This is the lookup the simulator runs before each prefill; the tokens it returns are skipped, and the time to first token falls with them.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why does a block\u2019s key include the previous block\u2019s key?',
      options: [
        { text: 'A block\u2019s KV values depend on every token before it, so only a matching prefix gives reusable values', correct: true, explain: 'Attention mixes in all earlier tokens; the same words after a different start have different KV values.' },
        { text: 'To make hashing faster', explain: 'It makes keys depend on the prefix, which is about correctness.' },
        { text: 'To save memory', explain: 'The key size does not change memory use.' },
      ],
    },
    {
      question: 'Acme moved the customer line after the tools. What happened to the hit rate (200 customers)?',
      options: [
        { text: '25.1% → 36.8%', correct: true, explain: 'The 480-token rules-and-tools prefix is shared by everyone.' },
        { text: 'No change, the same tokens are sent', explain: 'The order decides how much prefix is shared.' },
        { text: 'It dropped', explain: 'It rose.' },
      ],
    },
    {
      question: 'When does a cached block get overwritten?',
      options: [
        { text: 'When memory is needed and it is the least recently used free block', correct: true, explain: 'Blocks still in use by a request are never evicted.' },
        { text: 'After a fixed time', explain: 'vLLM evicts by need, not by a timer.' },
        { text: 'Never', explain: 'It is evicted under memory pressure.' },
      ],
    },
    {
      question: 'What does a cache salt protect against?',
      options: [
        { text: 'One user inferring another\u2019s prompts from how fast cache hits make requests', correct: true, explain: 'vLLM\u2019s docs name timing-based attacks.' },
        { text: 'Prompt injection', explain: 'That is about the model following text, a different problem.' },
        { text: 'Hash collisions', explain: 'The hash algorithm (sha256 by default) handles that.' },
      ],
    },
  ],

  checks: [
    { id: 'pieces', compute: () => { const { staticSystem: S, customerLine: L, tools: T } = PROMPT_PIECES; return [S, L, T, S + L + T, reusableTokens({ prefixTokens: S }).blocks, reusableTokens({ prefixTokens: S }).reusable, reusableTokens({ prefixTokens: S + T }).blocks, reusableTokens({ prefixTokens: S + T }).reusable]; }, expected: [113, 12, 380, 505, 7, 112, 30, 480] },
    { id: 'edge', compute: () => [reusableTokens({ prefixTokens: 505 }), reusableTokens({ prefixTokens: 505, blockSize: 64 })].map((r) => [r.blocks, r.reusable, r.recomputed]), expected: [[31, 496, 9], [7, 448, 57]] },
    { id: 'timestamp', compute: () => { const t = byLayout({ customers: 200 })['timestamp-first']; return [t.hitRate, t.prefillOn === t.prefillOff, t.evictions]; }, expected: [0, true, 2898] },
    { id: 'layouts', compute: () => { const r = byLayout({ customers: 200 }); return ['customer-in-system', 'customer-last', 'timestamp-first'].map((k) => [pct(r[k].hitRate), r[k].prefillOff, r[k].prefillOn, r1(r[k].ttftP50Off), r1(r[k].ttftP50On), r1(r[k].ttftP95Off), r1(r[k].ttftP95On)]); }, expected: [[25.1, 529890, 396882, 28.1, 17.9, 93, 68.3], [36.8, 529890, 334690, 28.1, 12.1, 93, 64.4], [0, 533890, 533890, 28.4, 28.4, 94.2, 94.2]] },
    { id: 'salted', compute: () => pct(byLayout({ customers: 200, salted: true })['customer-last'].hitRate), expected: 21.5 },
    { id: 'conversation', compute: () => { const on = conversation(); const off = conversation({ prefixCaching: false }); return [0, 1, 3, 5].map((i) => [on[i].promptTokens, on[i].cachedTokens, r1(on[i].ttftMs), r1(off[i].ttftMs)]); }, expected: [[545, 0, 8.2, 8.2], [718, 672, 3.5, 10.5], [1011, 976, 3.5, 14.6], [1390, 1312, 3.5, 19.9]] },
    { id: 'avg-prompt', compute: () => Math.round(byLayout({ customers: 200 })['customer-last'].promptTokens / 400), expected: 1325 },
  ],
};
