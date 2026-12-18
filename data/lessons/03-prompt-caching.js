// Lesson #12 — Prompt Caching.

import { simulatePromptCache, DEFAULT_ARRIVALS } from '../../engine/pricing.js';
import { requestCost } from '../../engine/cost.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const PRICES = { input: 1, cachedInput: 0.1, output: 4 };
const manualStream = () => Array.from({ length: 100 }, (_, i) => ({ at: i * 60, prefixId: 'manual', prefixTokens: 25000, otherTokens: 50, outputTokens: 300 }));
const sharedPrefix = (a, b) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

export default {
  id: 'prompt-caching',
  topic: 12,
  title: 'Prompt Caching',
  track: 'system-design',
  level: 'beginner',
  module: 3,
  minutes: 30,
  summary: 'When many requests start with the same long text — a manual, a system prompt, tool definitions — the provider can process that beginning once and reuse it. Cheaper and faster, but only for an exact, unchanged prefix.',
  objectives: [
    'Explain what a provider caches and why only an identical prefix can be reused.',
    'Lay out prompts so the stable part comes first and the changing part last.',
    'Estimate the saving from caching, including cache lifetime and write costs.',
    'Distinguish prompt caching from the KV cache and from semantic (answer) caching.',
  ],
  prerequisites: ['kv-cache', 'token-pricing', 'system-prompts'],
  related: ['kv-cache', 'prefix-caching', 'semantic-caching', 'token-pricing', 'time-to-first-token', 'cost-optimization'],
  keyTerms: [
    { term: 'prompt caching', definition: 'A provider feature that stores the processed form of a prompt’s beginning so later requests starting with the same text are cheaper and faster.' },
    { term: 'prefix', definition: 'The beginning of a prompt, up to some point. Caching only works on an identical prefix.' },
    { term: 'cache hit', definition: 'A request whose prefix is found in the cache, so it is read instead of recomputed.' },
    { term: 'cache miss', definition: 'A request whose prefix is not in the cache (first time, changed or expired), so it is processed at full price.' },
    { term: 'cache lifetime', definition: 'How long a cached prefix stays available after its last use before it is discarded (often called TTL, time to live).' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Acme’s support bot sends the full 50-page Trail 500 manual with every customer question, so the model can answer from it. Every request starts with the same pages; only the question at the end changes.' },
      { type: 'p', text: 'With [[prompt caching]], the provider processes that repeated beginning once, keeps the result for a few minutes, and reuses it for the next questions. Those requests cost less and start answering sooner.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'What is reused is the model’s internal work on those tokens (the keys and values from the [KV cache](#/lesson/kv-cache)), not an answer. Each question still gets its own freshly generated reply.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'When a request arrives, the provider checks whether its [[prefix]] — the first part of the token sequence — matches something processed recently. On a [[cache hit]] the stored work is reused; on a [[cache miss]] the prefix is processed normally and stored.' },
      {
        type: 'table',
        head: ['', 'Cache miss', 'Cache hit'],
        rows: [
          ['Prefix tokens billed at', 'Normal input price (some providers add a surcharge to write the cache)', 'A discounted "cached input" price'],
          ['Time to first token', 'Normal: the prefix is processed', 'Shorter: the prefix is not recomputed'],
          ['Answer', 'Generated normally', 'Generated normally — identical quality'],
        ],
      },
      { type: 'p', text: 'Details are provider-specific: whether caching is automatic or needs explicit markers, the minimum prefix length, the [[cache lifetime]], the discount and any write surcharge. Look them up and enter them in the calculator.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Many real prompts are mostly repetition: a long system prompt, tool definitions, few-shot examples, a document the user is asking about, or a conversation’s history that grows each turn. Without caching you pay full price to reprocess the same tokens on every request, and users wait while the model re-reads them.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Two ways to build the support bot’s prompt. Which one benefits from prompt caching? (A) "Today is 2026-12-18 14:03. Customer question: … Manual: <50 pages>" (B) "Manual: <50 pages> … Today is 2026-12-18 14:03. Customer question: …"',
        checkId: 'layout',
        options: [
          { text: 'A', explain: 'The prompt starts with the time and the question, which change on every request — the prefix differs from the first tokens on, so nothing can be reused.' },
          { text: 'B', correct: true, explain: 'Right: the manual comes first and is identical every time, so thousands of tokens can be reused. The changing parts are at the end.' },
          { text: 'Both — the same manual is included either way', explain: 'Caching needs an identical beginning. In A the manual comes after text that changes, so it is never part of a matching prefix.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Why only a prefix? Recall [Self-Attention](#/lesson/self-attention): each token’s keys and values depend on all tokens before it. Change token 5 and the internal state of every token from 5 onward changes too. So the stored work for tokens 1…n can be reused only if tokens 1…n are exactly the same — token for token.' },
      {
        type: 'list',
        items: [
          '**Stable first, variable last:** system prompt → tools → examples → long documents → conversation history → the new question.',
          '**Byte-identical means byte-identical:** a timestamp, a user’s name, a reordered tool list or even an extra space at the start breaks the match.',
          '**Lifetime:** a cached prefix is dropped after some minutes without use. Steady traffic keeps it warm; sparse traffic keeps missing.',
          '**Conversations cache naturally:** each turn starts with the previous turns, so history can be reused turn after turn.',
        ],
      },
      {
        type: 'worked',
        title: 'Saving on the manual bot',
        checkId: 'manual-saving',
        steps: [
          { text: '100 questions a day, one a minute; each sends a 25,000-token manual + a 50-token question, and gets a 300-token answer' },
          { text: 'Illustrative prices: input $1/M, cached input $0.10/M, output $4/M' },
          { text: 'Without caching: 100 × (25,050 × $1 + 300 × $4) / 1M', value: '$2.625' },
          { text: 'With caching: 1 miss, then 99 hits (each within the 5-minute lifetime)', value: '$0.3975' },
          { text: 'Saving', value: '84.9%' },
        ],
        result: 'The bigger the shared prefix compared with the rest, the bigger the saving. Output tokens are not affected by caching.',
      },
      { type: 'label', kind: 'illustrative' },
      { type: 'callout', kind: 'note', title: 'Three different caches', text: '**KV cache**: inside one request, reused across output tokens ([KV Cache](#/lesson/kv-cache)). **Prompt / prefix caching**: across requests, reusing a shared beginning ([Prefix Caching](#/lesson/prefix-caching) is the self-hosted version). **Semantic caching**: reusing a whole stored answer for a similar question ([Semantic Caching](#/lesson/semantic-caching)).' },
    ],
    visual: [
      { type: 'p', text: 'A stream of questions sharing a 3,000-token prefix. Step through: misses pay full price, hits pay the cached price; the gap at 600 s is longer than the cache lifetime, so the cache expires. Change the times, the lifetime and the prices.' },
      { type: 'viz', id: 'costs', options: { part: 'cache' } },
    ],
    code: [
      { type: 'p', text: 'Caching itself happens at the provider; your job is to keep the prefix identical. These examples measure how many tokens two prompts share from the start.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'pc-shared-prefix',
            title: 'How much of the prompt can be reused?',
            description: 'Count identical leading tokens between two consecutive requests.',
            code: `function sharedPrefixTokens(a, b) {
  const x = ai.tokenize(a).map((t) => t.id);
  const y = ai.tokenize(b).map((t) => t.id);
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

const manual = ai.documents.text('trail-500-manual');
const badLayout = (time, q) => \`Time: \${time}\\nQuestion: \${q}\\n\\n\${manual}\`;
const goodLayout = (time, q) => \`\${manual}\\n\\nTime: \${time}\\nQuestion: \${q}\`;

const a = ['14:03', 'How long does charging take?'];
const b = ['14:05', 'What does E1042 mean?'];
console.log('manual tokens:', ai.countTokens(manual));
console.log('bad layout shares', sharedPrefixTokens(badLayout(...a), badLayout(...b)), 'tokens');
console.log('good layout shares', sharedPrefixTokens(goodLayout(...a), goodLayout(...b)), 'tokens');
`,
          },
          {
            id: 'pc-savings',
            title: 'Estimate a saving',
            description: 'Your own traffic and prices.',
            code: `// Enter your provider's real prices (per million tokens) and your traffic.
const price = { input: 1, cachedInput: 0.1, output: 4 };
const prefix = 25000, question = 50, answer = 300;
const requestsPerDay = 100, hitRate = 0.99;

const perRequest = (hit) => ((hit ? prefix * price.cachedInput : prefix * price.input) + question * price.input + answer * price.output) / 1e6;
const withCache = requestsPerDay * (hitRate * perRequest(true) + (1 - hitRate) * perRequest(false));
const without = requestsPerDay * perRequest(false);
console.log('per day without caching: $' + without.toFixed(4));
console.log('per day with caching:    $' + withCache.toFixed(4), \`(\${(100 * (1 - withCache / without)).toFixed(1)}% less)\`);
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — a cache-friendly prompt builder:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const messages = [
  { role: 'system', content: SYSTEM_PROMPT },          // never changes
  { role: 'user', content: 'Manual:\\n' + MANUAL },      // changes rarely
  ...history,                                          // grows, but its start is stable
  { role: 'user', content: \`(\${now}) \${question}\` },   // changes every time — last
];`,
        notes: [
          { line: 2, text: 'Identical across all requests and users: the most reusable part.' },
          { line: 3, text: 'Large, stable documents next. Changing the manual invalidates everything after it.' },
          { line: 4, text: 'Earlier turns keep their position, so each new turn can reuse the previous ones.' },
          { line: 5, text: 'Timestamps, user names and the new question go last.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Situation', 'Caching helps?', 'Why'],
        rows: [
          ['Long fixed system prompt or document, frequent requests', 'A lot', 'Big shared prefix, stays warm'],
          ['Multi-turn chats', 'Yes', 'Each turn extends the previous prefix'],
          ['Short prompts', 'Little or not at all', 'Below the provider’s minimum length, or the prefix is a tiny part of the cost'],
          ['Rare requests (hours apart)', 'No', 'The cache expires between requests'],
          ['Output-heavy requests', 'Partly', 'Only input is discounted'],
        ],
      },
      { type: 'p', text: 'If a provider charges extra to write the cache, a prefix used only once costs *more* with caching. Caching pays off when a prefix is reused several times within its lifetime.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Putting changing content first** — timestamps, request IDs, user names, "Today is…" at the top of the system prompt.',
          '**Reordering tools or examples between requests** (for example, building them from an unordered set).',
          '**Expecting cached answers.** Prompt caching never returns a stored reply — see Semantic Caching for that.',
          '**Assuming it is always on or always free.** Some providers need explicit cache markers, have a minimum length or charge for writes.',
          '**Ignoring the lifetime** when traffic is sparse.',
          '**Measuring savings on input alone** while output dominates the bill.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Prompt caching reuses the provider’s work on an identical prompt prefix across requests: lower input cost and faster first token.',
          'Only an exact prefix can be reused, because each token’s internal state depends on everything before it.',
          'Put stable content first (system prompt, tools, documents, history) and changing content last.',
          'Savings depend on prefix size, reuse within the lifetime, discount and write surcharge; output is unaffected.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'pc-one-request',
      type: 'calculate',
      difficulty: 'easy',
      title: 'One cached request',
      task: 'A request has a 10,000-token cached prefix, 100 other input tokens and 200 output tokens. Prices: input $1/M, cached input $0.10/M, output $4/M. What does it cost, in dollars?',
      expected: 'Dollars.',
      answer: 0.0019,
      tolerance: 0.0000001,
      verify: () => requestCost({ inputTokens: 10100, cachedInputTokens: 10000, outputTokens: 200, inputPricePerMillion: 1, cachedInputPricePerMillion: 0.1, outputPricePerMillion: 4 }).total,
      hints: ['Cached: 10,000 × $0.10 / 1M.', 'Other input: 100 × $1 / 1M; output: 200 × $4 / 1M.'],
      solution: { explanation: '$0.0010 + $0.0001 + $0.0008 = **$0.0019** (without caching: $0.0109).' },
    },
    {
      id: 'pc-layout',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which prompt caches?',
      task: 'Which system prompt lets a long, fixed block of instructions be cached across users?',
      expected: 'The cache-friendly layout.',
      options: [
        { text: '"Hello Asha! You are talking to Acme support…" followed by 3,000 tokens of fixed instructions', why: 'The user’s name at the very start differs per user, so the prefix never matches across users.' },
        { text: '3,000 tokens of fixed instructions, then "The customer’s name is Asha."', correct: true, why: 'The fixed part is an identical prefix for every user.' },
        { text: 'Both cache the same 3,000 tokens', why: 'Only an identical beginning can be reused.' },
      ],
      hints: ['What are the first tokens of each prompt?'],
      solution: { explanation: 'Stable text first, personal details after it.' },
    },
    {
      id: 'pc-expiry',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Hits and misses',
      task: 'Requests with the same prefix arrive at 0 s, 120 s, 500 s, 560 s and 1,000 s. The cache lifetime is 300 s and each hit refreshes it. How many requests are **cache hits**?',
      expected: 'A whole number.',
      answer: 2,
      tolerance: 0,
      verify: () => simulatePromptCache({ requests: [0, 120, 500, 560, 1000].map((at) => ({ at, prefixId: 'p', prefixTokens: 1, otherTokens: 0, outputTokens: 0 })), ttlSeconds: 300, prices: PRICES }).hits,
      hints: ['Compare each gap with 300 s: 120, 380, 60, 440.'],
      solution: { explanation: 'Gaps: 120 (hit), 380 (miss), 60 (hit), 440 (miss) → **2** hits.' },
    },
    {
      id: 'pc-shared',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Count the shared prefix',
      task: 'In the playground example "How much of the prompt can be reused?", how many tokens do the two **good-layout** prompts share from the start? (The manual alone is 358 tokens.)',
      expected: 'A token count.',
      answer: 363,
      tolerance: 0,
      verify: async () => {
        const tk = await loadRealTokenizer();
        const { documentAsText } = await import('../acme/corpus.js');
        const manual = documentAsText('trail-500-manual');
        const g = (time, q) => `${manual}\n\nTime: ${time}\nQuestion: ${q}`;
        return sharedPrefix(tk.encode(g('14:03', 'How long does charging take?')), tk.encode(g('14:05', 'What does E1042 mean?')));
      },
      hints: ['Run the example and read the "good layout shares" line.'],
      solution: { explanation: '**363** tokens: the whole 358-token manual plus a few tokens of "Time: 14:0…" before the times differ. The bad layout shares only a few tokens.' },
    },
    {
      id: 'pc-build-hits',
      type: 'build',
      difficulty: 'hard',
      title: 'Simulate the cache',
      task: 'Write `cacheHits(times, ttl)` returning an array of booleans: request i (at `times[i]` seconds, increasing) is a hit if the previous request was at most `ttl` seconds earlier. The first request is always a miss. (Each request refreshes the timer.)',
      expected: 'cacheHits([0, 120, 500, 560, 1000], 300) → [false, true, false, true, false].',
      starter: `function cacheHits(times, ttl) {
  // your code here
}

console.log(cacheHits([0, 120, 500, 560, 1000], 300));
`,
      checkCode: `if (typeof cacheHits !== 'function') ai.check('defines cacheHits()', false, 'Define function cacheHits(times, ttl).');
else {
  ai.checkEqual('example', cacheHits([0, 120, 500, 560, 1000], 300), [false, true, false, true, false]);
  ai.checkEqual('exactly at the lifetime is a hit', cacheHits([0, 300], 300), [false, true]);
  ai.checkEqual('single request', cacheHits([42], 300), [false]);
}`,
      hints: ['Map over times with the index.', 'i === 0 → false; otherwise times[i] − times[i − 1] <= ttl.'],
      solution: {
        explanation: 'With one shared prefix and refresh-on-use, only the gap to the previous request matters.',
        code: `function cacheHits(times, ttl) {
  return times.map((t, i) => i > 0 && t - times[i - 1] <= ttl);
}

console.log(cacheHits([0, 120, 500, 560, 1000], 300));
`,
      },
    },
    {
      id: 'pc-fix-timestamp',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the cache never hits',
      task: 'The provider reports almost no cache hits for this bot, even though the manual is identical in every request. Fix `buildPrompt` so consecutive prompts share the whole manual as a prefix (keep all the same information).',
      expected: 'Two prompts built a minute apart share at least as many leading tokens as the manual has.',
      starter: `const MANUAL = ai.documents.text('trail-500-manual');

function buildPrompt(time, question) {
  return \`Current time: \${time}\\n\\n\${MANUAL}\\n\\nQuestion: \${question}\`;
}

console.log(buildPrompt('14:03', 'How long does charging take?').slice(0, 80));
`,
      checkCode: `if (typeof buildPrompt !== 'function') ai.check('defines buildPrompt()', false, 'Keep the function name.');
else {
  const a = ai.tokenize(buildPrompt('14:03', 'How long does charging take?')).map((t) => t.id);
  const b = ai.tokenize(buildPrompt('14:04', 'What does E1042 mean?')).map((t) => t.id);
  let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++;
  const manualTokens = ai.countTokens(MANUAL);
  ai.check('shares the whole manual as a prefix', n >= manualTokens, \`only \${n} of \${manualTokens} manual tokens are shared\`);
  const p = buildPrompt('14:03', 'How long does charging take?');
  ai.check('still includes the time and the question', p.includes('14:03') && p.includes('How long does charging take?'), 'Keep the time and question in the prompt.');
}`,
      hints: ['What are the first tokens of each prompt?', 'Move the changing parts to the end.'],
      solution: {
        explanation: 'The time at the start made every prompt different from the first token. With the manual first, every request shares it.',
        code: `const MANUAL = ai.documents.text('trail-500-manual');

function buildPrompt(time, question) {
  return \`\${MANUAL}\\n\\nCurrent time: \${time}\\nQuestion: \${question}\`;
}

console.log(buildPrompt('14:03', 'How long does charging take?').slice(0, 80));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does a provider reuse on a prompt-cache hit?',
      options: [
        { text: 'A previously generated answer', explain: 'That would be a response (semantic) cache.' },
        { text: 'Its internal work on the identical prompt prefix', correct: true, explain: 'The answer is still generated fresh.' },
        { text: 'The user’s previous conversation', explain: 'History is only reused if you send it again and it forms the same prefix.' },
      ],
    },
    {
      question: 'Why must the cached part be an exact prefix?',
      options: [
        { text: 'Each token’s internal state depends on all tokens before it, so any earlier change alters everything after it', correct: true, explain: 'That is the causal structure of attention.' },
        { text: 'Providers only store the first 100 tokens', explain: 'Cached prefixes can be many thousands of tokens.' },
        { text: 'For security reasons', explain: 'It follows from how the model computes, not from a policy.' },
      ],
    },
    {
      question: 'Which change breaks caching for every request?',
      options: [
        { text: 'Adding the current time at the start of the system prompt', correct: true, explain: 'The prefix now differs from the first tokens on.' },
        { text: 'Adding the current time at the end of the user message', explain: 'The shared beginning is untouched.' },
        { text: 'Generating longer answers', explain: 'Output length doesn’t affect input caching.' },
      ],
    },
    {
      question: 'Requests with the same 2,000-token prefix arrive once every 2 hours. Will caching help?',
      options: [
        { text: 'Yes, every request after the first is a hit', explain: 'The cache expires long before the next request (lifetimes are typically minutes).' },
        { text: 'Probably not — the cache expires between requests', correct: true, explain: 'Sparse traffic keeps missing.' },
        { text: 'Yes, but only for the output', explain: 'Caching never discounts output.' },
      ],
    },
  ],

  checks: [
    {
      id: 'manual-saving',
      compute: () => {
        const s = simulatePromptCache({ requests: manualStream(), ttlSeconds: 300, prices: PRICES });
        return [s.totalUncached, s.total, s.hits, (s.saving / s.totalUncached) * 100];
      },
      expected: [2.625, 0.3975, 99, 84.9],
      tolerance: 0.05,
    },
    {
      id: 'layout',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const manual = 'Manual: ' + 'Charge the battery for five hours. '.repeat(50);
        const a = (t, q) => `Today is 2026-12-18 ${t}. Customer question: ${q} ${manual}`;
        const b = (t, q) => `${manual} Today is 2026-12-18 ${t}. Customer question: ${q}`;
        const n = tk.count(manual);
        return [sharedPrefix(tk.encode(a('14:03', 'Hi')), tk.encode(a('14:05', 'Help'))) < n, sharedPrefix(tk.encode(b('14:03', 'Hi')), tk.encode(b('14:05', 'Help'))) >= n];
      },
      expected: [true, true],
    },
    {
      id: 'default-stream',
      compute: () => {
        const s = simulatePromptCache({ requests: DEFAULT_ARRIVALS.map((at) => ({ at, prefixId: 'm', prefixTokens: 3000, otherTokens: 50, outputTokens: 200 })), ttlSeconds: 300, prices: PRICES });
        return [s.hits, s.rows.map((r) => r.hit)[5]];
      },
      expected: [6, false],
    },
  ],
};
