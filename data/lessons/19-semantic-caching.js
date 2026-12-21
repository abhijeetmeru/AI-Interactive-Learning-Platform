// Lesson #110 — Semantic Caching.

import { simulateCache, thresholdTable, pairStats, exactKey, isPersonal, contentWords, CALL, LOOKUP_MS } from '../../engine/production/semantic-cache.js';
import { productionSetup } from '../../engine/production/setup.js';
import { INTENTS } from '../../data/production/cache-queries.js';
import { callCost, callLatency } from '../../engine/production/models.js';
import { cosineSimilarity } from '../../engine/math/vector.js';
import { questionVector } from '../../engine/production/semantic-cache.js';

const pct = (x) => Math.round(x * 1000) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;
const store = async () => (await productionSetup()).store;
const sim = async (o) => simulateCache(await store(), o);
const simOf = async (a, b) => { const s = await store(); return r3(cosineSimilarity(questionVector(s, a), questionVector(s, b))); };

export default {
  id: 'semantic-caching',
  topic: 110,
  title: 'Semantic Caching',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'Customers ask the same things in different words. A semantic cache stores earlier answers with the question\u2019s embedding, and returns a stored answer when a new question is similar enough, skipping the model entirely. The similarity threshold decides how often that happens and how often the cached answer belongs to a different question. On a simulated day of 2,000 Acme questions, an exact-match cache answered 38.1%, a semantic cache at 0.9 answered 84.7% but 112 of them wrongly (Pune\u2019s delivery time for Mumbai), and only 0.99 removed every wrong answer. Personal questions and changing policies need rules of their own.',
  objectives: [
    'Explain how a semantic cache decides a hit, and why near-miss questions are the danger.',
    'Choose a similarity threshold from measured hit and wrong-answer rates, not from a default.',
    'Scope and expire cache entries: personal questions, tenants, document versions, TTLs.',
  ],
  prerequisites: ['embeddings', 'cosine-similarity', 'prompt-caching'],
  related: ['prefix-caching', 'cost-optimization', 'multi-tenant-design', 'golden-datasets', 'hallucinations'],
  keyTerms: [
    { term: 'semantic cache', definition: 'A cache keyed by meaning: it stores each question\u2019s embedding with its answer and returns the answer for a new question whose embedding is similar enough.' },
    { term: 'similarity threshold', definition: 'The minimum similarity between a new question and a cached one for the cached answer to be returned.' },
    { term: 'false hit', definition: 'A cache hit that returns the answer to a different question. It looks fast and confident, and it is wrong.' },
    { term: 'cache scope', definition: 'What must match besides similarity for an entry to be used: tenant, language, user (for personal data), document version.' },
    { term: 'TTL', definition: 'Time to live: how long an entry may be used before it expires.' },
  ],
  checked: [
    { subject: 'GPTCache README: semantic caching with embeddings and a vector store; false positives and false negatives; hit ratio, latency and recall; a configurable similarity threshold', version: 'main branch', date: '2026-12-21', source: 'github.com/zilliztech/GPTCache README.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: '"What\u2019s your refund policy?" and "How do refunds work?" reuse the same cached answer — with a similarity threshold, because a wrong match is worse than no match.' },
      { type: 'p', text: 'A shop assistant who hears "do you deliver to Pune?" for the tenth time answers from memory. The danger is the eleventh customer who says "do you deliver to Mumbai?" and gets the Pune answer because it sounded the same.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'An ordinary cache returns a stored value only for an identical key. Customers rarely type identical text: greetings, sign-offs and small details change every time. A [[semantic cache]] embeds each question ([Embeddings](#/lesson/embeddings)), finds the most similar cached question ([Cosine Similarity](#/lesson/cosine-similarity)), and returns its answer if the similarity reaches the [[similarity threshold]]. Otherwise the model answers and the new pair is cached.' },
      { type: 'p', text: 'This is different from [Prompt Caching](#/lesson/prompt-caching) and [Prefix Caching](#/lesson/prefix-caching), which reuse the processing of an identical beginning and still run the model for the rest: their output is the same as without the cache. A semantic cache skips the model and returns a different question\u2019s answer, so it can be wrong.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulated day: 2,000 questions to Acme\u2019s assistant, about 14 things customers ask (refunds, returns of bikes, helmets and batteries, delivery to Pune or Mumbai, warranties, store hours, passwords, orders). Customers add greetings, sign-offs and details like "as a new customer". A miss costs one large-model call of 900 input and 80 output tokens ($0.00122 at the illustrative prices, about 1.86 s); a hit costs a lookup of about 25 ms.' },
      { type: 'callout', kind: 'note', title: 'About the similarity numbers', text: 'The course cannot run a sentence encoder in the browser. Each question\u2019s vector here is the average of the real all-MiniLM-L6-v2 vectors of its content words (stop words and words outside the course\u2019s 588-word vocabulary are dropped). That is approximate: a real encoder reads the whole sentence and scores pairs differently. The shape of the trade-off is the same, and the lesson\u2019s point is to measure your own.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Repeated questions are common.** Support traffic is dominated by a handful of topics.',
        '**A hit skips the model**: no tokens to pay for, and about 25 ms instead of about 1.86 s here.',
        '**Exact matching misses most repeats.** Only 38.1% of the day\u2019s questions matched an earlier one character for character (after lower-casing and removing punctuation).',
        '**A semantic cache at threshold 0.9 answered 84.7%**: the model bill fell by the same share.',
      ] },
    ],
    predict: [
      { type: 'predict', question: '"How long does delivery take to Pune?" vs "How long does delivery take to Mumbai?" (different answers: 2 days vs 3 days). Compared with the paraphrase pair "What is your refund policy?" / "Can I get my money back?" (same answer), which pair is more similar?', checkId: 'near-miss', options: [
        { text: 'Pune vs Mumbai: 0.915, against 0.432 for the paraphrases', correct: true, explain: 'They share every word but one. Similarity measures shared meaning overall; it cannot know that the one different word is the whole question.' },
        { text: 'The paraphrases', explain: 'They share no content word; their similarity is only 0.432 here.' },
        { text: 'About the same', explain: 'Not close: 0.915 against 0.432.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: '2,000 simulated questions; questions with an order number skip the cache.', head: ['Cache', 'Hit rate', 'Wrong answers served', 'Precision of hits', 'Model cost saved'], rows: [
        ['None', '0%', '0', '—', '0%'],
        ['Exact match', '38.1%', '0', '100%', '38.1%'],
        ['Semantic, threshold 0.80', '87.7%', '320', '81.7%', '87.7%'],
        ['Semantic, threshold 0.90', '84.7%', '112', '93.4%', '84.7%'],
        ['Semantic, threshold 0.95', '81.2%', '19', '98.8%', '81.2%'],
        ['Semantic, threshold 0.99', '79.2%', '0', '100%', '79.2%'],
      ] },
      { type: 'p', text: '**Near-misses cause the [[false hit]]s.** At 0.9, 48 of the 112 wrong answers swapped Pune and Mumbai, and most of the rest mixed up returns of a bike, a helmet and a battery, or answered "how long does a refund take?" with the returns policy. At 0.95 all 19 remaining wrong answers were Pune/Mumbai, and all had an extra detail such as "as a new customer": the more words two questions share, the less the one different word moves the vector.' },
      { type: 'p', text: 'Across the hand-written phrasings, 20 of 64 same-meaning pairs score at least 0.9, and 3 of 1,017 different-meaning pairs do too, all Pune/Mumbai. Any threshold that catches most paraphrases also catches some near-misses; a real encoder narrows the overlap, it does not remove it.' },
      { type: 'p', text: '**Personal questions must not be shared.** "Where is my order AC-20111?" and "Where is my order AC-20234?" have the same vector here (order numbers carry no meaning to the encoder), and a real encoder scores them very close too. Without a rule, the cache answered 210 order questions with another customer\u2019s order. The fix is a [[cache scope]]: skip the cache for anything with an order number or account data, or include the user in the key.' },
      { type: 'worked', title: 'The refund window changes at noon (7 days → 10 days)', checkId: 'policy-change', steps: [
        { text: 'Threshold 0.9, no expiry: stale refund answers served after noon', value: '112' },
        { text: 'Entries expire after 6 hours (TTL): stale answers / hit rate', value: '19 / 75.1%' },
        { text: 'Drop refund entries when the refund page changes: stale answers / hit rate', value: '0 / 83.9%' },
      ], result: 'A [[TTL]] limits staleness by throwing away good entries too. Invalidating on change, by tagging entries with the source document and its version, keeps the hits and drops only what changed.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Open-source caches such as GPTCache name the same trade-off: "you may encounter false positives during cache hits and false negatives during cache misses", and they report hit ratio, latency and recall. Measure on your own traffic with a labelled set of question pairs; the right threshold depends on the encoder, the language and how many near-miss questions your product has. Many teams cache only answers that are the same for everyone (policies, how-tos), show "answered from our FAQ" on hits, and never cache anything personal.' },
    ],
    visual: [
      { type: 'p', text: 'The first questions of the day through the cache, with the similarity of each hit. Raise the threshold and watch the near-misses turn into misses; turn off the personal rule and watch order questions get someone else\u2019s answer.' },
      { type: 'viz', id: 'semantic-caching' },
    ],
    code: [
      { type: 'p', text: '`ai.cacheSimilarity(a, b)`, `ai.questionVector(text)`, `ai.exactKey(text)`, `ai.isPersonal(text)` and `ai.simulateSemanticCache({ mode, threshold, skipPersonal, ttlHours, policyChangeAt, invalidateOnChange })` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'sc-pairs', title: 'Pairs', description: 'Similarity of paraphrases and near-misses.', code: `const pairs = [
  ['What is your refund policy?', 'How do refunds work?'],
  ['What is your refund policy?', 'Can I get my money back?'],
  ['Do you ship to Pune?', 'Do you ship to Mumbai?'],
  ['Can I return a bike?', 'Can I return a battery?'],
];
for (const [a, b] of pairs) console.log(ai.cacheSimilarity(a, b).toFixed(3), a, '|', b);
` },
        { id: 'sc-thresholds', title: 'Thresholds', description: 'Hit rate and wrong answers.', code: `for (const threshold of [0.8, 0.9, 0.95, 0.99]) {
  const r = ai.simulateSemanticCache({ threshold, skipPersonal: true });
  console.log(threshold, 'hit', (r.hitRate * 100).toFixed(1) + '%', 'wrong', r.wrong);
}
console.log('exact match', ai.simulateSemanticCache({ mode: 'exact' }).hitRate);
` },
        { id: 'sc-stale', title: 'A policy change', description: 'TTL against invalidation.', code: `const noon = 12 * 3600;
for (const o of [{}, { ttlHours: 6 }, { invalidateOnChange: true }]) {
  const r = ai.simulateSemanticCache({ threshold: 0.9, skipPersonal: true, policyChangeAt: noon, ...o });
  console.log(JSON.stringify(o), 'stale', r.stale, 'hit rate', r.hitRate.toFixed(3));
}
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'Shape of a scoped semantic cache (illustrative)', code: `async function cachedAnswer(question, { tenantId, language }) {
  if (isPersonal(question)) return null;                 // orders, accounts: never shared
  const v = await embed(question);
  const best = await cacheIndex.nearest(v, {
    filter: { tenantId, language, docVersion: currentVersions() },
  });
  if (best && best.similarity >= THRESHOLD) return best.answer;
  return null;                                            // caller asks the model, then stores
}`, notes: [{ line: 2, text: 'Scope first: some questions must never be served from a shared cache.' }, { line: 5, text: 'Filter by tenant, language and the versions of the documents the answer came from.' }, { line: 7, text: 'THRESHOLD comes from your own labelled pairs, not a default.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Exact-match cache', 'Never wrong', 'Few hits (38.1% here)'],
        ['Low threshold (0.8)', 'Most hits', 'Many wrong answers (320 here)'],
        ['High threshold (0.99)', 'No wrong answers here', 'Fewer hits (79.2%); a real encoder may still confuse some'],
        ['Short TTL', 'Little staleness', 'Throws away good entries'],
        ['Invalidate on document change', 'Fresh and still many hits', 'Entries must record their sources and versions'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Using a threshold from a blog post.** It depends on the encoder and your questions.',
        '**Caching personal or account answers.** One customer gets another\u2019s order.',
        '**One cache for every tenant or language.** Shop A\u2019s return policy answers shop B\u2019s customers.',
        '**No invalidation.** A price changes and the cache keeps quoting the old one.',
        '**Counting hits as success.** Measure wrong answers among the hits, from labelled pairs or sampled reviews.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'A semantic cache skips the model when a question is similar enough to a cached one.',
        'Near-misses (Pune vs Mumbai) can be more similar than true paraphrases: 0.915 against 0.432 here.',
        'The threshold trades hits for wrong answers: 84.7% and 112 wrong at 0.9; 79.2% and 0 at 0.99.',
        'Never share personal answers; scope entries by tenant, language and document version.',
        'Invalidate on change rather than relying on a short TTL.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'sc-easy-key',
      type: 'predict',
      difficulty: 'easy',
      title: 'Exact match',
      task: 'An exact-match cache lower-cases the question and removes punctuation. Is "Hi, do you ship to Pune?" a hit if "Do you ship to Pune?" is cached?',
      expected: 'One option.',
      options: [
        { text: 'No: "hi" makes the key different', correct: true, why: '"hi do you ship to pune" ≠ "do you ship to pune".' },
        { text: 'Yes', why: 'The greeting is part of the key.' },
      ],
      verify: () => (exactKey('Hi, do you ship to Pune?') === exactKey('Do you ship to Pune?') ? 'Yes' : 'No: "hi" makes the key different'),
      hints: ['Write out both keys.'],
      solution: { explanation: '**No.** That is why exact matching hit only 38.1% of the day\u2019s questions.' },
    },
    {
      id: 'sc-easy-saving',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Saved per hit',
      task: 'A miss costs one call of 900 input and 80 output tokens at $1 / $4 per million. How much does one hit save, in dollars?',
      expected: 'Dollars.',
      answer: 0.00122,
      tolerance: 1e-9,
      verify: () => callCost('large', CALL.inputTokens, CALL.outputTokens),
      hints: ['900 × 1 + 80 × 4, then divide by a million.'],
      solution: { explanation: '(900 + 320) ÷ 1,000,000 = **$0.00122**, plus about 1.8 s of waiting.' },
    },
    {
      id: 'sc-medium-threshold',
      type: 'design',
      difficulty: 'medium',
      title: 'Choose the threshold',
      task: 'Acme\u2019s rule: at most 1% of all questions may get a wrong cached answer, and the cache should answer as many as possible. Which threshold from the table?',
      expected: 'One option.',
      options: [
        { text: '0.95: 81.2% hits, 19 wrong (0.95%)', correct: true, why: 'Under 1%, and more hits than 0.99.' },
        { text: '0.90: 84.7% hits, 112 wrong (5.6%)', why: 'Over the 1% limit.' },
        { text: '0.99: 79.2% hits, 0 wrong', why: 'Meets the rule but answers fewer questions than 0.95.' },
      ],
      verify: async () => { const rows = thresholdTable(await store(), [0.9, 0.95, 0.99]).filter((r) => r.wrongRate <= 0.01); const best = rows.sort((a, b) => b.hitRate - a.hitRate)[0]; return `${best.threshold.toFixed(2)}: ${pct(best.hitRate)}% hits, ${best.wrong} wrong (${Math.round(best.wrongRate * 10000) / 100}%)`; },
      hints: ['Divide wrong answers by 2,000.'],
      solution: { explanation: '**0.95**. Note that every one of its 19 wrong answers is the same near-miss pair; a rule that never caches across different city names would remove them.' },
    },
    {
      id: 'sc-medium-leaks',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Someone else\u2019s order',
      task: 'With threshold 0.9 and no rule for personal questions, how many order questions got another customer\u2019s answer?',
      expected: 'Questions.',
      answer: 210,
      tolerance: 0,
      verify: async () => (await sim({ threshold: 0.9 })).leaks,
      hints: ['Run the cache without skipPersonal.'],
      solution: { explanation: '**210**. Order numbers do not change the vector much (here, not at all), so every order question looks like every other.' },
    },
    {
      id: 'sc-medium-stale',
      type: 'predict',
      difficulty: 'medium',
      title: 'After the policy changes',
      task: 'The refund window changes at noon. Which setting serves no stale refund answers while keeping the most hits?',
      expected: 'One option.',
      options: [
        { text: 'Drop the refund entries when the refund page changes', correct: true, why: '0 stale answers and 83.9% hits.' },
        { text: 'A 6-hour TTL', why: 'Still 19 stale answers, and the hit rate falls to 75.1%.' },
        { text: 'No expiry', why: '112 stale answers.' },
      ],
      verify: async () => { const inv = await sim({ threshold: 0.9, skipPersonal: true, policyChangeAt: 43200, invalidateOnChange: true }); const ttl = await sim({ threshold: 0.9, skipPersonal: true, policyChangeAt: 43200, ttlHours: 6 }); return inv.stale === 0 && inv.hitRate > ttl.hitRate ? 'Drop the refund entries when the refund page changes' : 'A 6-hour TTL'; },
      hints: ['Which option removes exactly what changed?'],
      solution: { explanation: '**Invalidate on change.** It needs each entry to remember which documents its answer came from.' },
    },
    {
      id: 'sc-build-lookup',
      type: 'build',
      difficulty: 'hard',
      title: 'A scoped lookup',
      task: 'Write `lookup(entries, query, threshold)`. Each entry has `{ tenant, vector, answer }`; the query has `{ tenant, vector, personal }`. Return the answer of the most similar entry with the same tenant if its cosine similarity is at least `threshold`, otherwise null. Personal queries always return null. Use `ai.cosineSimilarity(a, b)`.',
      expected: 'The closest same-tenant entry above the threshold wins; other tenants are never used.',
      starter: `function lookup(entries, query, threshold) {
  let best = null;
  for (const e of entries) {
    const s = ai.cosineSimilarity(e.vector, query.vector);
    if (!best || s > best.s) best = { s, answer: e.answer };
  }
  return best && best.s >= threshold ? best.answer : null;
}
`,
      checkCode: `const entries = [
  { tenant: 'acme', vector: [1, 0], answer: 'acme refunds' },
  { tenant: 'velo', vector: [1, 0.01], answer: 'velo refunds' },
  { tenant: 'acme', vector: [0, 1], answer: 'acme hours' },
];
ai.checkEqual('same tenant only', lookup(entries, { tenant: 'velo', vector: [1, 0], personal: false }, 0.9), 'velo refunds');
ai.checkEqual('best match', lookup(entries, { tenant: 'acme', vector: [0.1, 1], personal: false }, 0.9), 'acme hours');
ai.checkEqual('below threshold', lookup(entries, { tenant: 'acme', vector: [1, 1], personal: false }, 0.9), null);
ai.checkEqual('personal never cached', lookup(entries, { tenant: 'acme', vector: [1, 0], personal: true }, 0.5), null);`,
      hints: ['Return null at once for personal queries.', 'Skip entries whose tenant differs.'],
      solution: {
        code: `function lookup(entries, query, threshold) {
  if (query.personal) return null;
  let best = null;
  for (const e of entries) {
    if (e.tenant !== query.tenant) continue;
    const s = ai.cosineSimilarity(e.vector, query.vector);
    if (!best || s > best.s) best = { s, answer: e.answer };
  }
  return best && best.s >= threshold ? best.answer : null;
}
`,
        explanation: 'Scope before similarity: a perfect match from the wrong tenant or the wrong user is still the wrong answer.',
      },
    },
    {
      id: 'sc-fix-threshold',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Measure the threshold',
      task: '`rates(pairs, threshold)` gets labelled pairs `{ score, same }` (same = the two questions have the same answer) and should return `{ hitRate, wrongRate }`: the share of pairs at or above the threshold, and the share of ALL pairs that are at or above it but not the same. It divides the wrong count by the hits instead of by all pairs. Fix it.',
      expected: '4 pairs, 2 above the threshold of which 1 is wrong → { hitRate: 0.5, wrongRate: 0.25 }.',
      starter: `function rates(pairs, threshold) {
  const hits = pairs.filter((p) => p.score >= threshold);
  const wrong = hits.filter((p) => !p.same);
  return { hitRate: hits.length / pairs.length, wrongRate: wrong.length / hits.length };
}
`,
      checkCode: `const pairs = [{ score: 0.95, same: true }, { score: 0.92, same: false }, { score: 0.6, same: true }, { score: 0.3, same: false }];
ai.checkEqual('two above 0.9', rates(pairs, 0.9), { hitRate: 0.5, wrongRate: 0.25 });
ai.checkEqual('none above 0.99', rates(pairs, 0.99), { hitRate: 0, wrongRate: 0 });`,
      hints: ['What does the product rule limit: wrong answers per question, or per hit?'],
      solution: {
        code: `function rates(pairs, threshold) {
  const hits = pairs.filter((p) => p.score >= threshold);
  const wrong = hits.filter((p) => !p.same);
  return { hitRate: hits.length / pairs.length, wrongRate: wrong.length / pairs.length };
}
`,
        explanation: 'Both are useful: wrong per hit is the precision of the cache; wrong per question is what customers experience. Mixing them up also divides by zero when nothing hits.',
      },
    },
  ],

  quiz: [
    {
      question: 'How is a semantic cache different from prompt or prefix caching?',
      options: [
        { text: 'It skips the model and returns an earlier answer, so it can be wrong; prompt and prefix caching only reuse identical input processing', correct: true, explain: 'Their output equals the uncached output.' },
        { text: 'It is the same thing, done by the provider', explain: 'Prompt caching is done by the provider; a semantic cache is usually yours and changes answers.' },
        { text: 'It only works for exact repeats', explain: 'That is an exact-match cache.' },
      ],
    },
    {
      question: 'Why were Pune/Mumbai the last wrong answers left at threshold 0.95?',
      options: [
        { text: 'The questions share every word but one, so their vectors are almost the same', correct: true, explain: 'Extra shared words ("as a new customer") make them even closer.' },
        { text: 'The cache was too small', explain: 'Size did not matter here.' },
        { text: 'The model answered them wrongly', explain: 'The cache served another question\u2019s answer.' },
      ],
    },
    {
      question: 'Which question should never be served from a shared semantic cache?',
      options: [
        { text: '"Has my order AC-20417 shipped?"', correct: true, explain: 'The answer belongs to one customer; another customer\u2019s similar question needs a different answer.' },
        { text: '"What are your store hours?"', explain: 'Same answer for everyone.' },
        { text: '"How do I reset my password?"', explain: 'A how-to, the same for everyone.' },
      ],
    },
    {
      question: 'What does a TTL trade, compared with invalidating entries when their source changes?',
      options: [
        { text: 'It expires good entries along with stale ones, so it loses hits and still serves some stale answers', correct: true, explain: '6-hour TTL: 19 stale, 75.1% hits; invalidation: 0 stale, 83.9%.' },
        { text: 'Nothing; they are equivalent', explain: 'They measured differently.' },
        { text: 'A TTL never serves stale answers', explain: 'Until it expires, a stale entry is served.' },
      ],
    },
  ],

  checks: [
    { id: 'near-miss', compute: async () => [await simOf('How long does delivery take to Pune?', 'How long does delivery take to Mumbai?'), await simOf('What is your refund policy?', 'Can I get my money back?')], expected: [0.915, 0.432] },
    { id: 'call', compute: () => [callCost('large', CALL.inputTokens, CALL.outputTokens), Math.round(callLatency('large', CALL.outputTokens) / 10) / 100, LOOKUP_MS, INTENTS.length], expected: [0.00122, 1.86, 25, 14] },
    { id: 'exact', compute: async () => { const r = await sim({ mode: 'exact' }); return [pct(r.hitRate), r.wrong]; }, expected: [38.1, 0] },
    { id: 'table', compute: async () => thresholdTable(await store(), [0.8, 0.9, 0.95, 0.99]).map((r) => [pct(r.hitRate), r.wrong, pct(r.precision), pct(r.saving)]), expected: [[87.7, 320, 81.7, 87.7], [84.7, 112, 93.4, 84.7], [81.2, 19, 98.8, 81.2], [79.2, 0, 100, 79.2]] },
    { id: 'wrong-pairs', compute: async () => { const r = await sim({ threshold: 0.9, skipPersonal: true }); const w = r.rows.filter((x) => !x.correct); const r95 = await sim({ threshold: 0.95, skipPersonal: true }); return [w.filter((x) => /delivery/.test(x.intent) && /delivery/.test(x.matchedIntent)).length, r95.rows.filter((x) => !x.correct).every((x) => /delivery/.test(x.intent) && / as a new customer/.test(x.text + x.matched))]; }, expected: [48, true] },
    { id: 'pairs', compute: async () => { const p = pairStats(await store()); return [p.same.length, p.diff.length, p.same.filter((x) => x.score >= 0.9).length, p.diff.filter((x) => x.score >= 0.9).length, p.diff.filter((x) => x.score >= 0.9).every((x) => /Pune/.test(x.a + x.b) && /Mumbai/.test(x.a + x.b))]; }, expected: [64, 1017, 20, 3, true] },
    { id: 'leaks', compute: async () => [(await sim({ threshold: 0.9 })).leaks, isPersonal('Where is my order AC-20111?')], expected: [210, true] },
    { id: 'same-vector', compute: async () => { const s = await store(); return cosineSimilarity(questionVector(s, 'Where is my order AC-20111?'), questionVector(s, 'Where is my order AC-20234?')); }, expected: 1, tolerance: 1e-9 },
    { id: 'policy-change', compute: async () => { const o = { threshold: 0.9, skipPersonal: true, policyChangeAt: 43200 }; const a = await sim(o); const b = await sim({ ...o, ttlHours: 6 }); const c = await sim({ ...o, invalidateOnChange: true }); return [a.stale, b.stale, pct(b.hitRate), c.stale, pct(c.hitRate)]; }, expected: [112, 19, 75.1, 0, 83.9] },
    { id: 'vocab', compute: async () => contentWords(await store(), 'What is your refund policy?').dropped, expected: ['policy'] },
    { id: 'n', compute: async () => (await sim({ mode: 'none' })).n, expected: 2000 },
  ],
};
