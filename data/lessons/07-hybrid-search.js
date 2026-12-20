// Lesson #34 — Hybrid Search.

import { loadAcmeSearch } from '../../engine/search/acme-search.js';
import { reciprocalRankFusion, RRF_K, minMaxNormalize, weightedFusion } from '../../engine/search/fusion.js';
import { traceHybrid } from '../../engine/search/rank-trace.js';
import { tokenizeNoStopwords } from '../../engine/search/bm25.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { recallAtK, reciprocalRank, meanReciprocalRank } from '../../engine/evals/retrieval-metrics.js';

const ENG = 'What do engineers earn?';
const INTERNS = 'How many leave days do interns get?';
const MONEY = 'How do I get my money back?';
const ids = (list) => list.map((r) => r.id);

/** Recall@3, MRR and per-query reciprocal rank of a retriever `run(query) → ids` over the ten judged Acme questions. */
function evaluate(run) {
  const rows = JUDGMENTS.map((j) => ({ results: run(j.query), relevant: j.relevant }));
  return {
    r3: rows.reduce((a, q) => a + recallAtK(q.results, q.relevant, 3), 0) / rows.length,
    mrr: meanReciprocalRank(rows),
    rr: rows.map((q) => reciprocalRank(q.results, q.relevant)),
    r3each: rows.map((q) => recallAtK(q.results, q.relevant, 3)),
  };
}

/** The three retrievers compared in this lesson (pool of 10 from each for hybrid, as in acme-search.js). */
async function threeWays() {
  const s = await loadAcmeSearch();
  return {
    keyword: evaluate((q) => ids(s.keyword(q, 10))),
    vector: evaluate((q) => ids(s.vector(q, 10))),
    hybrid: evaluate((q) => ids(s.hybrid(q, 10))),
  };
}

/** RRF over the Acme keyword and vector lists with per-retriever weights [keyword, vector]. */
async function weightedRrf(weights) {
  const s = await loadAcmeSearch();
  return evaluate((q) => ids(reciprocalRankFusion([{ name: 'keyword', ids: ids(s.keyword(q, 10)) }, { name: 'vector', ids: ids(s.vector(q, 10)) }], { weights })));
}

/** Weighted score fusion with vector weight wv and keyword weight 1 − wv, pool 10. */
async function scoreFusion(wv, pool = 10) {
  const s = await loadAcmeSearch();
  return (q) => weightedFusion([{ name: 'keyword', scored: s.keyword(q, pool), weight: 1 - wv }, { name: 'vector', scored: s.vector(q, pool), weight: wv }]);
}

export default {
  id: 'hybrid-search',
  topic: 34,
  title: 'Hybrid Search',
  track: 'rag',
  level: 'intermediate',
  module: 7,
  minutes: 40,
  summary: 'Hybrid search runs keyword search and vector search side by side and merges their two ranked lists, usually with Reciprocal Rank Fusion, because the two fail on different questions. Whether it actually helps must be measured on judged questions, not assumed.',
  objectives: [
    'Explain how keyword search and vector search fail differently, and why their raw scores cannot simply be added.',
    'Compute Reciprocal Rank Fusion by hand with k = 60, and weighted score fusion with min-max normalisation.',
    'Choose a pool size and per-retriever weights, and measure honestly (recall@k, MRR) whether hybrid beats each retriever alone.',
  ],
  prerequisites: ['bm25', 'vector-databases'],
  related: ['reranking', 'metadata-filtering', 'recall-at-k'],
  keyTerms: [
    { term: 'hybrid search', definition: 'Running two or more retrievers (usually keyword search and vector search) on the same query and merging their result lists into one ranking.' },
    { term: 'retriever', definition: 'Any component that takes a query and returns a ranked list of documents, such as BM25 keyword search or vector search.' },
    { term: 'Reciprocal Rank Fusion', definition: 'A way to merge ranked lists using only positions: each list gives an item 1 / (k + rank), ranks start at 1, and an item\'s awards are added up. Often shortened to RRF.' },
    { term: 'RRF constant', definition: 'The k in 1 / (k + rank). It damps the gap between the first few positions. 60 is the usual value, taken from the paper that introduced RRF.' },
    { term: 'score fusion', definition: 'Merging lists by their scores rather than their positions: rescale each list\'s scores to a common range, multiply by a weight per retriever and add.' },
    { term: 'min-max normalisation', definition: 'Rescaling a list of scores so the best becomes 1 and the worst becomes 0: (score − lowest) / (highest − lowest).' },
    { term: 'candidate pool', definition: 'How many results each retriever contributes before fusion. Items outside a retriever\'s pool get nothing from that retriever.' },
    { term: 'vocabulary mismatch', definition: 'When the question and the answering document use different words for the same idea (earn versus salary), so keyword search cannot connect them.' },
    { term: 'MRR', definition: 'Mean reciprocal rank: for each question take 1 divided by the position of the first relevant result (0 if none), then average over questions. 1 means a relevant result always came first.' },
    { term: 'recall@k', definition: 'The fraction of a question\'s relevant documents that appear in the top k results, averaged over questions.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Run keyword search and vector search, then merge the two ranked lists (for example with Reciprocal Rank Fusion).' },
      { type: 'p', text: 'Think of asking two shop assistants. One knows every product code by heart but has never heard the word "earn" used for pay. The other understands what you *mean* but gets vague about exact codes. You ask both, and you trust most what **both** put near the top of their lists. That is [[hybrid search]].' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Hybrid search is not automatically better. On this course\'s ten judged questions it beats keyword search but is slightly *worse* than vector search alone, and this lesson shows exactly why. The only way to know whether it helps you is to measure on your own questions.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[retriever]] is anything that turns a query into a ranked list. You have met two:' },
      {
        type: 'list',
        items: [
          '**Keyword search** ([BM25](#/lesson/bm25)) scores documents by shared words, weighting rare words more. Its scores are unbounded positive numbers: the interns question gets a top BM25 score of **9.906**.',
          '**Vector search** ([Vector Databases](#/lesson/vector-databases)) scores documents by the cosine similarity of their embeddings: closeness in meaning. Its scores sit between −1 and 1: the same question gets a top cosine of **0.778**.',
        ],
      },
      { type: 'p', text: 'Hybrid search runs both on the same query and merges the two lists into one. The merge step is called *fusion*. There are two families:' },
      {
        type: 'table',
        caption: 'Two ways to merge ranked lists.',
        head: ['Method', 'Uses', 'Main strength', 'Main weakness'],
        rows: [
          ['[[Reciprocal Rank Fusion]] (RRF)', 'Only the position of each item in each list', 'No tuning; scales do not matter', 'Throws away how confident each retriever was'],
          ['Weighted [[score fusion]]', 'Rescaled scores × a weight per retriever', 'Can use confidence; tunable', 'Sensitive to score distributions, pool size and weights'],
        ],
      },
      { type: 'label', kind: 'precomputed' },
      { type: 'p', text: 'All Acme numbers in this lesson come from the course engine over the fictional Acme passages, with precomputed embeddings and hand-written (illustrative) relevance judgments.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'The two retrievers fail on **different** questions, which is the whole reason to combine them.' },
      {
        type: 'list',
        items: [
          '**Keyword search fails on [[vocabulary mismatch]].** For "What do engineers earn?", the words left after dropping common words are "engineers" and "earn". "engineers" appears in **0** Acme passages (the salary passage says "Engineer" and "Engineering", and this BM25 does no stemming). "earn" appears in exactly one: the interns leave passage ("internships earn leave"). So keyword search returns **1** result, and it is the wrong one.',
          '**Vector search fails on exact tokens and rare jargon.** It compresses a whole passage into one vector, so a specific code, part number or term can be outweighed by the general topic. In this course\'s data, "bedding-in period" (a brake term) puts the tyre-pressure passage first in vector search, while keyword search puts the brakes passage first. That query is not precomputed, so its vector is the course\'s *approximate* one (an average of word vectors), which exaggerates the weakness.',
          '**Vector search always returns k results**, even when nothing is relevant; keyword search returns nothing for words that appear nowhere. Neither tells you plainly "I don\'t know".',
        ],
      },
      { type: 'p', text: 'If the failures overlap little, a merged list can catch what either one misses. If one retriever is already right almost every time, merging can only add noise, as you will see.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Keyword search returns [x, y, z] and vector search returns [z, x, w]. With Reciprocal Rank Fusion (k = 60), which item comes first?',
        checkId: 'toy-rrf',
        options: [
          { text: 'x', correct: true, explain: 'x is rank 1 and rank 2: 1/61 + 1/62 ≈ 0.032522. z is rank 3 and rank 1: 1/63 + 1/61 ≈ 0.032266. Being near the top of both lists wins, and x is slightly nearer on average.' },
          { text: 'z', explain: 'z is first in vector search but only third in keyword search, so it earns 1/63 + 1/61 ≈ 0.032266, a little less than x.' },
          { text: 'y', explain: 'y is in only one list, so it gets only 1/62 ≈ 0.016129, about half of what an item in both lists gets.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Why not just add the scores?** Because they are on different scales. For "What do engineers earn?", keyword search gives the interns passage BM25 **2.935** and vector search gives it cosine **0.100**. Added raw, interns scores **3.036**, while the correct salary passage, found only by vector search, scores its cosine of **0.594**. Any BM25 hit at all beats the best vector hit, so the sum is really "keyword search with a tiebreaker".' },
      { type: 'p', text: '**Reciprocal Rank Fusion** avoids the problem by ignoring scores. It was introduced by Cormack, Clarke and Büttcher in a 2009 SIGIR paper, which is also where the usual constant 60 comes from.' },
      { type: 'math', formula: 'RRF(d) = Σ over lists L containing d of 1 / (k + rank_L(d)),   k = 60, ranks start at 1', explain: 'An item missing from a list gets nothing from that list. Bigger total = better.' },
      { type: 'p', text: 'The [[RRF constant]] decides how much the top positions dominate. With k = 60, rank 1 is worth 1/61 ≈ 0.0164 and rank 4 is worth 1/64 ≈ 0.0156: very close. So RRF mostly rewards *being in both lists*, and only mildly rewards being first. An item ranked first in both lists earns the maximum two-list score, 2/61 ≈ **0.0328**.' },
      {
        type: 'worked',
        title: 'RRF by hand for "What do engineers earn?" (checked against the engine)',
        checkId: 'rrf-worked',
        steps: [
          { text: 'Keyword list (pool 10): only the interns passage, at rank 1', value: '1 result' },
          { text: 'Vector list: salary-engineering at rank 1, …, handbook-interns at rank 4', value: 'interns is rank 4' },
          { text: 'handbook-interns: 1/(60+1) from keyword + 1/(60+4) from vector = 0.016393 + 0.015625', value: '0.032018' },
          { text: 'salary-engineering: 1/(60+1) from vector, nothing from keyword', value: '0.016393' },
        ],
        result: 'The wrong passage wins, and the engine agrees: `hybrid()` puts handbook-interns first (0.032018) and the correct salary passage second (0.016393). RRF cannot see that the keyword match was weak (it matched only "earn"): a lone weak hit at rank 1 gets the same 1/61 as a perfect one.',
      },
      { type: 'p', text: '**Ties are real.** For "My brakes are making a noise", one passage is keyword rank 1 and vector rank 2, the other keyword rank 2 and vector rank 1. Both score exactly 1/61 + 1/62 ≈ 0.032522; the engine breaks the tie by id, so `ticket-4519` comes first. Decide on a tie rule so results are deterministic.' },
      { type: 'p', text: '**Weighted score fusion** keeps the scores but first puts them on the same 0–1 scale with [[min-max normalisation]], then adds weight × score per retriever:' },
      { type: 'math', formula: 'norm(s) = (s − lowest) / (highest − lowest);   fused(d) = w_kw · norm_kw(d) + w_vec · norm_vec(d)', explain: 'Lowest and highest are taken within each retriever\'s own list. A list whose scores are all equal (including a list of one) becomes all 1.' },
      {
        type: 'worked',
        title: 'Weighted fusion for "What do engineers earn?", weights 0.5 and 0.5',
        checkId: 'wf-eng',
        steps: [
          { text: 'Keyword list has one item, so min-max turns its weak 2.935 into', value: '1' },
          { text: 'Vector cosine 0.100 for interns, min-max over the vector pool of 10', value: '0.0671' },
          { text: 'handbook-interns: 0.5 × 1 + 0.5 × 0.0671', value: '0.5335' },
          { text: 'salary-engineering: 0.5 × 0 (absent from keyword) + 0.5 × 1', value: '0.5' },
        ],
        result: 'Normalisation erased how weak the keyword match was, so the wrong passage wins again. Shift the weight to vector and the answer flips: salary-engineering wins once the vector weight passes about 0.517.',
      },
      { type: 'p', text: '**Min-max is sensitive to the pool.** The "lowest" score depends on how many results you fetched. With weights 0.5/0.5, the interns passage scores **0.5** with a pool of 3 (it is not in vector\'s top 3, and ties with the salary passage), **0.5041** with a pool of 5 and **0.5335** with a pool of 10. Fetching more results changed the fused scores without any document changing.' },
      { type: 'p', text: 'The [[candidate pool]] is how many results each retriever hands to fusion. Too small, and relevant items fall outside the pool and get nothing. On the ten judged questions, hybrid recall@3 is **0.85** with a pool of 1, **0.95** with 2 and **1** with 3, 5 or 10. A common pattern is to fuse a larger pool (tens of items) and pass the top few on, often to a [reranker](#/lesson/reranking).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real systems run BM25 over millions of documents and use stronger embedding models than a 29-passage demo. Other normalisations exist besides min-max (for example rescaling by the mean and standard deviation of a list), and RRF can be weighted per retriever, as this course\'s engine allows. The principles carry over: positions ignore scale but also ignore confidence; scores keep confidence but need careful normalisation.',
      },
    ],
    visual: [
      { type: 'p', text: 'Watch both lists, the 1 / (60 + rank) awards and the fused order. It opens on "What do engineers earn?", the case where hybrid is worse than vector alone. Note that the visualization uses each retriever\'s top k as its pool: with k = 3, the interns passage is not in vector\'s top 3, so it ties with the salary passage at 1/61 and is first only because of the id tiebreak. Switch k to 5 and it wins outright, as in the worked example.' },
      { type: 'viz', id: 'hybrid' },
    ],
    code: [
      { type: 'p', text: 'The playground builds the same three retrievers from the `ai` library: BM25 over heading + text with common words removed, vector search with `ai.nearest`, and RRF with a pool of 10. Run the examples, then change the query or the weights.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'hybrid-one-query',
            title: 'Keyword, vector and hybrid side by side',
            description: 'One query through all three retrievers, with the RRF ranks shown.',
            code: `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const query = 'What do engineers earn?';
const pool = 10;

const keyword = bm25.search(query, pool);
const vector = ai.nearest(query, { k: pool }).map((p) => ({ id: p.id, score: p.score }));
const fused = ai.reciprocalRankFusion([
  { name: 'keyword', ids: keyword.map((r) => r.id) },
  { name: 'vector', ids: vector.map((r) => r.id) },
]);

console.log('keyword:', keyword.map((r) => r.id + ' ' + r.score.toFixed(3)));
console.log('vector :', vector.slice(0, 5).map((r) => r.id + ' ' + r.score.toFixed(3)));
console.table(fused.slice(0, 5).map((f) => ({ id: f.id, rrf: +f.score.toFixed(6), keywordRank: f.ranks.keyword, vectorRank: f.ranks.vector })));
`,
          },
          {
            id: 'hybrid-measure',
            title: 'Does hybrid help? Measure it',
            description: 'Recall@3 and MRR for keyword-only, vector-only and hybrid on the ten judged questions.',
            code: `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const keyword = (q) => bm25.search(q, 10).map((r) => r.id);
const vector = (q) => ai.nearest(q, { k: 10 }).map((p) => p.id);
const hybrid = (q) => ai.reciprocalRankFusion([{ name: 'keyword', ids: keyword(q) }, { name: 'vector', ids: vector(q) }]).map((f) => f.id);

for (const [name, run] of [['keyword', keyword], ['vector', vector], ['hybrid', hybrid]]) {
  const rows = ai.judgments.map((j) => ({ results: run(j.query), relevant: j.relevant }));
  const r3 = rows.reduce((s, r) => s + ai.metrics.recallAtK(r.results, r.relevant, 3), 0) / rows.length;
  console.log(name.padEnd(8), 'recall@3', r3.toFixed(2), ' MRR', ai.metrics.meanReciprocalRank(rows).toFixed(3));
}

// Which questions does hybrid rank worse than vector?
for (const j of ai.judgments) {
  const v = ai.metrics.reciprocalRank(vector(j.query), j.relevant);
  const h = ai.metrics.reciprocalRank(hybrid(j.query), j.relevant);
  if (h < v) console.log('hybrid worse on:', j.query, '| vector RR', v, '| hybrid RR', h);
}
`,
          },
          {
            id: 'hybrid-weights',
            title: 'Weighted score fusion: how sensitive is it?',
            description: 'Sweep the vector weight and watch which passage wins for the engineers question.',
            code: `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const query = 'What do engineers earn?';
const keyword = bm25.search(query, 10);
const vector = ai.nearest(query, { k: 10 }).map((p) => ({ id: p.id, score: p.score }));

for (const wv of [0.3, 0.5, 0.51, 0.52, 0.6, 0.8]) {
  const fused = ai.weightedFusion([
    { name: 'keyword', scored: keyword, weight: 1 - wv },
    { name: 'vector', scored: vector, weight: wv },
  ]);
  console.log('vector weight', wv.toFixed(2), '→ first:', fused[0].id, fused[0].score.toFixed(4));
}
`,
          },
        ],
      },
      { type: 'p', text: 'The engine version is a few lines (from `engine/search/acme-search.js`): fetch `pool` results from each retriever, fuse the id lists, keep the top k.' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const hybrid = (query, k = 5, { pool = 10 } = {}) =>
  reciprocalRankFusion([
    { name: 'keyword', ids: keyword(query, pool).map((r) => r.id) },
    { name: 'vector', ids: vector(query, pool).map((r) => r.id) },
  ]).slice(0, k);`,
        notes: [
          { line: 1, text: '`pool` is how many results each retriever contributes; `k` is how many fused results you keep.' },
          { line: 3, text: 'Only the ids are passed on: RRF never looks at BM25 or cosine scores.' },
          { line: 5, text: 'The fused list is sorted best first, ties broken by id, then cut to k.' },
        ],
      },
    ],
    tradeoffs: [
      { type: 'p', text: '**Measure before you believe.** Here are the ten judged Acme questions, each retriever fetching 10 results (hybrid fuses both pools of 10 with RRF):' },
      {
        type: 'table',
        caption: 'Ten illustrative judged questions over fictional data (from the engine). Higher is better; 1 is perfect.',
        head: ['Retriever', 'Recall@3', 'MRR'],
        rows: [
          ['Keyword only (BM25)', '0.85', '0.9'],
          ['Vector only', '1', '1'],
          ['Hybrid (RRF, pool 10)', '1', '0.95'],
        ],
      },
      { type: 'p', text: 'Read it honestly: hybrid **fixes keyword search** on two questions ("How do I get my money back?" goes from recall@3 0.5 to 1; "What do engineers earn?" from 0 to 1) but is **worse than vector search** on one: for "What do engineers earn?" the salary passage drops from first to second, so its reciprocal rank falls from 1 to 0.5. On the other 8 questions all three rank a relevant passage first.' },
      { type: 'p', text: 'So should Acme skip hybrid? Not on this evidence alone. These ten questions are written in natural language, which is vector search\'s strength; they include almost no part numbers, ticket ids or error codes, where keyword search earns its place. Ten questions are also far too few to decide anything: one question moved MRR by 0.05. Add judged questions that look like your real traffic, then compare again.' },
      {
        type: 'table',
        head: ['Lever', 'What it does', 'Watch out for'],
        rows: [
          ['Pool size', 'More candidates from each retriever reach fusion', 'Too small loses relevant items (recall@3 0.85 at pool 1); with score fusion it also shifts min-max scores'],
          ['RRF weights per retriever', 'Multiply each list\'s 1 / (k + rank) by a weight', 'For the engineers question, keyword weight must drop below 0.046875 before the salary passage wins; that is close to turning keyword off'],
          ['Score weights per retriever', 'Trade keyword confidence against vector confidence', 'A vector weight of 0.5 fails the engineers question, 0.6 fixes it: a small change, a different answer'],
          ['Minimum keyword score', 'Drop weak BM25 hits before fusion', 'A floor of 3 gives MRR 1 here, but it was tuned on these same ten questions'],
          ['RRF constant k', 'Smaller k makes rank 1 matter more', '60 is the standard default; change it only if measurement says so'],
        ],
      },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Tuning on the test set',
        text: 'Every fix in the table above makes the ten questions look perfect, mostly by leaning on vector search, which already scores 1 on them. Tuning weights on the same questions you report is overfitting: keep separate questions for tuning and for the final comparison.',
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Adding raw BM25 and cosine scores.** BM25 is unbounded (2.935 for a one-word match here), cosine is at most 1, so the sum is just keyword search.',
          '**Starting ranks at 0.** RRF ranks start at 1: rank 1 is worth 1/61, not 1/60. Off-by-one changes every score (and, with small k, the order).',
          '**Assuming hybrid is always better.** It was worse than vector alone on one of the ten Acme questions. Measure recall@k and [[MRR]] for each retriever *and* the hybrid.',
          '**A pool too small to overlap.** If each retriever passes only its top 1 or 2, few items appear in both lists and fusion has little to work with.',
          '**Forgetting that min-max erases confidence.** A list with one weak hit normalises that hit to 1, the same as a perfect match.',
          '**Tuning weights on the evaluation questions,** then reporting the tuned numbers as if they would hold on new questions.',
          '**Hybrid does not replace filters.** Fusion merges what the retrievers return; permissions and metadata filters still have to be applied ([Metadata Filtering](#/lesson/metadata-filtering)). The salary passage is relevant but confidential.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Keyword search fails on vocabulary mismatch; vector search can blur exact tokens and rare terms. Hybrid runs both and merges the lists.',
          'Raw scores are on different scales (BM25 unbounded, cosine at most 1), so never add them directly.',
          'Reciprocal Rank Fusion: each list gives 1 / (60 + rank), ranks from 1, summed. No tuning, but it ignores how confident each retriever was.',
          'Weighted score fusion normalises (min-max) and weights each list; it is tunable but sensitive to pool size and weights.',
          'Measure with judged questions. On Acme\'s ten, hybrid MRR is 0.95: better than keyword (0.9), worse than vector (1).',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'hy-why-not-add',
      type: 'predict',
      difficulty: 'easy',
      title: 'Why not add the scores?',
      task: 'For one passage, BM25 gives 2.935 and cosine similarity gives 0.100. A teammate proposes `score = bm25 + cosine`. What goes wrong?',
      expected: 'The reason the sum misleads.',
      options: [
        { text: 'BM25 is unbounded and usually much larger than cosine, so the sum is almost entirely the keyword score', correct: true, why: 'Cosine is at most 1, BM25 here is about 3 for a single-word match, so any keyword hit outweighs the strongest vector hit.' },
        { text: 'Nothing: both are similarity scores, so they can be added', why: 'Both mean "more similar", but on different scales; adding them silently weights one retriever far above the other.' },
        { text: 'Cosine can be negative, so the sum might be below zero', why: 'Possible, but not the main problem: even with positive values the scales do not match.' },
      ],
      hints: ['What is the largest value cosine similarity can take?', 'What range does BM25 have?'],
      solution: { explanation: 'Different scales: the sum is dominated by BM25. Fuse by rank (RRF) or normalise each list first (score fusion).' },
    },
    {
      id: 'hy-rrf-calc',
      type: 'calculate',
      difficulty: 'easy',
      title: 'One RRF score',
      task: 'A passage is rank 3 in keyword search and rank 1 in vector search. What is its RRF score with k = 60? Give 6 decimals.',
      expected: 'A number around 0.03.',
      answer: 0.032266,
      tolerance: 0.000001,
      verify: () => reciprocalRankFusion([{ name: 'keyword', ids: ['a', 'b', 'p'] }, { name: 'vector', ids: ['p'] }]).find((f) => f.id === 'p').score,
      hints: ['1 / (60 + 3) + 1 / (60 + 1).'],
      solution: { explanation: '1/63 ≈ 0.015873 plus 1/61 ≈ 0.016393 = **0.032266**.' },
    },
    {
      id: 'hy-minmax',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Min-max normalisation',
      task: 'Vector search returns cosine scores 0.6, 0.3 and 0.1. After min-max normalisation, what does the middle score (0.3) become?',
      expected: 'A value between 0 and 1.',
      answer: 0.4,
      tolerance: 0.000001,
      verify: () => minMaxNormalize([{ id: 'a', score: 0.6 }, { id: 'b', score: 0.3 }, { id: 'c', score: 0.1 }])[1].score,
      hints: ['(score − lowest) / (highest − lowest).'],
      solution: { explanation: '(0.3 − 0.1) / (0.6 − 0.1) = 0.2 / 0.5 = **0.4**. Note that 0.1 becomes 0 and 0.6 becomes 1, whatever their absolute values.' },
    },
    {
      id: 'hy-weight-threshold',
      type: 'calculate',
      difficulty: 'hard',
      title: 'How low must the keyword weight go?',
      task: 'For "What do engineers earn?", the interns passage is keyword rank 1 and vector rank 4; the salary passage is vector rank 1 only. With weighted RRF (k = 60, vector weight 1, keyword weight w), the interns score is w/61 + 1/64 and the salary score is 1/61. Below what w does the salary passage win? Give 6 decimals.',
      expected: 'A small weight.',
      answer: 0.046875,
      tolerance: 0.000001,
      verify: () => 1 - (RRF_K + 1) / (RRF_K + 4),
      hints: ['Set w/61 + 1/64 = 1/61 and solve for w.', 'w = 61 × (1/61 − 1/64) = 1 − 61/64.'],
      solution: { explanation: 'w/61 + 1/64 = 1/61 gives w = 1 − 61/64 = **0.046875**. Weighted RRF can fix this question only by nearly switching keyword search off, which would also lose its benefit on codes and names.' },
    },
    {
      id: 'hy-build-rrf',
      type: 'build',
      difficulty: 'hard',
      title: 'Write Reciprocal Rank Fusion',
      task: 'Write `rrf(lists, k = 60)`. `lists` is an array of id arrays, each best first. Return `[{ id, score }]` sorted by score descending, ties broken by id (`a.id.localeCompare(b.id)`). Ranks start at 1; an id missing from a list gets nothing from it.',
      expected: 'Matches the engine on a toy example, a tie and the Acme engineers question.',
      starter: `function rrf(lists, k = 60) {
  // your code here
  return [];
}

console.log(rrf([['x', 'y', 'z'], ['z', 'x', 'w']]));
`,
      checkCode: `if (typeof rrf !== 'function') ai.check('defines rrf()', false, 'Define rrf(lists, k).');
else {
  const toy = rrf([['x', 'y', 'z'], ['z', 'x', 'w']]);
  ai.checkEqual('toy order', toy.map((r) => r.id), ['x', 'z', 'y', 'w']);
  ai.checkClose('x scores 1/61 + 1/62', toy[0]?.score, 1 / 61 + 1 / 62, 1e-12);
  ai.checkEqual('ties broken by id', rrf([['b', 'a'], ['a', 'b']]).map((r) => r.id), ['a', 'b']);
  ai.checkClose('k is respected', rrf([['a']], 10)[0]?.score, 1 / 11, 1e-12);
  const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
  const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
  const q = 'What do engineers earn?';
  const kw = bm25.search(q, 10).map((r) => r.id);
  const vec = ai.nearest(q, { k: 10 }).map((p) => p.id);
  const engine = ai.reciprocalRankFusion([{ name: 'keyword', ids: kw }, { name: 'vector', ids: vec }]);
  ai.checkEqual('matches the engine on Acme', rrf([kw, vec]).map((r) => r.id), engine.map((r) => r.id));
}`,
      hints: ['Use a Map from id to running total.', 'For list position i (0-based), add 1 / (k + i + 1).', 'Sort with (a, b) => b.score - a.score || a.id.localeCompare(b.id).'],
      solution: {
        explanation: 'Each list adds 1 / (k + rank) to every id it contains, with rank = index + 1. Sorting by total, then by id, makes the output deterministic.',
        code: `function rrf(lists, k = 60) {
  const total = new Map();
  for (const list of lists) {
    list.forEach((id, i) => total.set(id, (total.get(id) ?? 0) + 1 / (k + i + 1)));
  }
  return [...total]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

console.log(rrf([['x', 'y', 'z'], ['z', 'x', 'w']]));
`,
      },
    },
    {
      id: 'hy-fix-rank',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'Fix the bug: rank 1 is worth 1/60',
      task: 'This fusion function gives a first-place item 1/60 instead of 1/61. Fix it so ranks start at 1.',
      expected: 'Rank 1 is worth 1/61 and rank 2 is worth 1/62.',
      starter: `function rrfScores(ids, k = 60) {
  return ids.map((id, i) => ({ id, score: 1 / (k + i) }));
}

console.log(rrfScores(['a', 'b']));
`,
      checkCode: `if (typeof rrfScores !== 'function') ai.check('defines rrfScores()', false, 'Keep the function name.');
else {
  const s = rrfScores(['a', 'b', 'c']);
  ai.checkClose('rank 1 is 1/61', s[0]?.score, 1 / 61, 1e-12);
  ai.checkClose('rank 2 is 1/62', s[1]?.score, 1 / 62, 1e-12);
  ai.checkClose('k = 10, rank 1 is 1/11', rrfScores(['a'], 10)[0]?.score, 1 / 11, 1e-12);
}`,
      hints: ['Array indexes start at 0; ranks start at 1.'],
      solution: {
        explanation: 'The index i is 0 for the first item, so the rank is i + 1 and the award is 1 / (k + i + 1).',
        code: `function rrfScores(ids, k = 60) {
  return ids.map((id, i) => ({ id, score: 1 / (k + i + 1) }));
}

console.log(rrfScores(['a', 'b']));
`,
      },
    },
    {
      id: 'hy-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Ship hybrid or not?',
      task: 'On Acme\'s ten judged questions, vector-only has MRR 1 and hybrid (RRF) has MRR 0.95. Acme\'s support team says customers often paste error codes and ticket numbers. What is the sensible next step?',
      expected: 'A decision grounded in measurement.',
      options: [
        { text: 'Add judged questions that contain error codes and ticket numbers, then compare keyword, vector and hybrid again on the larger set', correct: true, why: 'The current ten questions barely test exact tokens, where keyword search matters. Decide on questions that resemble real traffic.' },
        { text: 'Drop keyword search: vector search scored a perfect 1', why: 'A perfect score on ten natural-language questions says little about the code-heavy queries the team describes.' },
        { text: 'Tune the weights until hybrid also scores 1 on the ten questions, then ship', why: 'That only overfits the ten questions (the weights end up favouring vector search) and tells you nothing about new queries.' },
      ],
      hints: ['What kind of questions are in the current judged set?', 'What does the support team say real queries look like?'],
      solution: { explanation: 'Measure on questions like your real traffic. A tiny set that favours one retriever cannot decide whether fusion helps.' },
    },
  ],

  quiz: [
    {
      question: 'In Reciprocal Rank Fusion with k = 60, what does an item ranked 1st in one list contribute from that list?',
      options: [
        { text: '1/61', correct: true, explain: 'Ranks start at 1, so 1 / (60 + 1).' },
        { text: '1/60', explain: 'That would mean ranks start at 0, a common off-by-one bug.' },
        { text: 'Its BM25 or cosine score', explain: 'RRF uses only positions, never the scores.' },
      ],
    },
    {
      question: 'Why does hybrid search put the interns passage first for "What do engineers earn?"?',
      options: [
        { text: 'Keyword search returns only that passage (matching "earn"), and it also appears at vector rank 4, so it is in both lists', correct: true, explain: '1/61 + 1/64 beats the salary passage\'s 1/61 from vector search alone.' },
        { text: 'Its cosine similarity is the highest', explain: 'Its cosine is 0.100; the salary passage\'s is 0.594.' },
        { text: 'RRF prefers shorter passages', explain: 'RRF knows nothing about passage length; it only sees positions.' },
      ],
    },
    {
      question: 'What is the main risk of min-max normalisation in score fusion?',
      options: [
        { text: 'It erases absolute confidence: a list\'s best item becomes 1 even if it is a weak match, and scores shift with the pool size', correct: true, explain: 'A single weak BM25 hit normalised to 1 is exactly what happened in the engineers example.' },
        { text: 'It makes scores negative', explain: 'Min-max maps every score into 0–1.' },
        { text: 'It only works for cosine similarity', explain: 'It works for any scores; that is why it is used to put BM25 and cosine on one scale.' },
      ],
    },
    {
      question: 'On the ten judged Acme questions, how does hybrid (RRF, pool 10) compare?',
      options: [
        { text: 'Better than keyword-only, slightly worse than vector-only on MRR', correct: true, explain: 'MRR 0.9 for keyword, 1 for vector, 0.95 for hybrid.' },
        { text: 'Better than both', explain: 'Vector-only already ranks a relevant passage first on all ten questions; hybrid drops one to second place.' },
        { text: 'Worse than both', explain: 'Hybrid fixes the two questions keyword search misses.' },
      ],
    },
    {
      question: 'What does the candidate pool size control in hybrid search?',
      options: [
        { text: 'How many results each retriever hands to fusion before the final top k is taken', correct: true, explain: 'Items outside a retriever\'s pool get nothing from it; on Acme, a pool of 1 lowered recall@3 to 0.85.' },
        { text: 'The RRF constant k', explain: 'k is the constant in 1 / (k + rank), a separate setting.' },
        { text: 'How many documents are indexed', explain: 'The index is unchanged; the pool is a per-query cut-off.' },
      ],
    },
  ],

  checks: [
    {
      id: 'scales',
      compute: async () => {
        const s = await loadAcmeSearch();
        return [s.keyword(INTERNS, 1)[0].score, s.vector(INTERNS, 1)[0].score];
      },
      expected: [9.906, 0.778],
      tolerance: 0.0005,
    },
    {
      id: 'engineers-keyword',
      compute: async () => {
        const s = await loadAcmeSearch();
        const has = (w) => s.docs.filter((d) => tokenizeNoStopwords(d.text).includes(w)).map((d) => d.id);
        const kw = s.keyword(ENG, 10);
        return [tokenizeNoStopwords(ENG), has('engineers').length, has('earn'), kw.length, kw[0].id];
      },
      expected: [['engineers', 'earn'], 0, ['handbook-interns'], 1, 'handbook-interns'],
    },
    {
      id: 'bedding',
      compute: async () => {
        const s = await loadAcmeSearch();
        const q = 'bedding-in period';
        return [s.store.embed(q).source, s.vector(q, 1)[0].id, s.vector(q, 2)[1].id, s.keyword(q, 1)[0].id, s.hybrid(q, 1)[0].id];
      },
      expected: ['approximate', 'city-tyres', 'trail-brakes', 'trail-brakes', 'trail-brakes'],
    },
    {
      id: 'toy-rrf',
      compute: () => reciprocalRankFusion([{ name: 'keyword', ids: ['x', 'y', 'z'] }, { name: 'vector', ids: ['z', 'x', 'w'] }]).map((f) => [f.id, f.score]),
      expected: [['x', 0.032522], ['z', 0.032266], ['y', 0.016129], ['w', 0.015873]],
      tolerance: 0.000001,
    },
    {
      id: 'raw-sum',
      compute: async () => {
        const s = await loadAcmeSearch();
        const kw = s.keyword(ENG, 10)[0].score;
        const vecI = s.vector(ENG, 10).find((r) => r.id === 'handbook-interns').score;
        return [kw, vecI, kw + vecI, s.vector(ENG, 1)[0].score];
      },
      expected: [2.935, 0.1, 3.036, 0.594],
      tolerance: 0.0006,
    },
    { id: 'passage-count', compute: async () => (await loadAcmeSearch()).passages.length, expected: 29 },
    {
      id: 'mrr-gap',
      compute: async () => {
        const t = await threeWays();
        return [t.vector.mrr - t.hybrid.mrr, JUDGMENTS.filter((_, i) => t.hybrid.rr[i] !== t.vector.rr[i]).length];
      },
      expected: [0.05, 1],
      tolerance: 1e-9,
    },
    { id: 'rrf-awards', compute: () => [RRF_K, 1 / (RRF_K + 1), 1 / (RRF_K + 4), 2 / (RRF_K + 1)], expected: [60, 0.0164, 0.0156, 0.0328], tolerance: 0.00005 },
    {
      id: 'rrf-worked',
      compute: async () => {
        const s = await loadAcmeSearch();
        const h = s.hybrid(ENG, 2);
        const internsRank = ids(s.vector(ENG, 10)).indexOf('handbook-interns') + 1;
        return [internsRank, 1 / 61, 1 / 64, h[0].id, h[0].score, h[1].id, h[1].score];
      },
      expected: [4, 0.016393, 0.015625, 'handbook-interns', 0.032018, 'salary-engineering', 0.016393],
      tolerance: 0.000001,
    },
    {
      id: 'brakes-tie',
      compute: async () => {
        const s = await loadAcmeSearch();
        const h = s.hybrid('My brakes are making a noise', 2);
        return [h[0].id, h[0].score, h[1].score, 1 / 61 + 1 / 62];
      },
      expected: ['ticket-4519', 0.032522, 0.032522, 0.032522],
      tolerance: 0.000001,
    },
    {
      id: 'wf-eng',
      compute: async () => {
        const s = await loadAcmeSearch();
        const kwNorm = minMaxNormalize(s.keyword(ENG, 10))[0].score;
        const vecNorm = minMaxNormalize(s.vector(ENG, 10)).find((r) => r.id === 'handbook-interns').score;
        const fused = (await scoreFusion(0.5))(ENG);
        const sal = fused.find((r) => r.id === 'salary-engineering').score;
        // vector weight at which salary-engineering overtakes interns: (1 − w) + w·vecNorm = w
        return [kwNorm, vecNorm, fused[0].id, fused[0].score, sal, 1 / (2 - vecNorm)];
      },
      expected: [1, 0.0671, 'handbook-interns', 0.5335, 0.5, 0.517],
      tolerance: 0.0005,
    },
    {
      id: 'wf-flip',
      compute: async () => [(await scoreFusion(0.51))(ENG)[0].id, (await scoreFusion(0.52))(ENG)[0].id],
      expected: ['handbook-interns', 'salary-engineering'],
    },
    {
      id: 'wf-pool',
      compute: async () => {
        const out = [];
        for (const pool of [3, 5, 10]) out.push((await scoreFusion(0.5, pool))(ENG).find((r) => r.id === 'handbook-interns').score);
        return out;
      },
      expected: [0.5, 0.5041, 0.5335],
      tolerance: 0.00005,
    },
    {
      id: 'pool-sweep',
      compute: async () => {
        const s = await loadAcmeSearch();
        return [1, 2, 3, 5, 10].map((pool) => evaluate((q) => ids(s.hybrid(q, 10, { pool }))).r3);
      },
      expected: [0.85, 0.95, 1, 1, 1],
      tolerance: 1e-9,
    },
    {
      id: 'three-ways',
      compute: async () => {
        const t = await threeWays();
        return [t.keyword.r3, t.keyword.mrr, t.vector.r3, t.vector.mrr, t.hybrid.r3, t.hybrid.mrr];
      },
      expected: [0.85, 0.9, 1, 1, 1, 0.95],
      tolerance: 1e-9,
    },
    {
      id: 'per-query',
      compute: async () => {
        const t = await threeWays();
        const iEng = JUDGMENTS.findIndex((j) => j.query === ENG);
        const iMoney = JUDGMENTS.findIndex((j) => j.query === MONEY);
        const allTop = JUDGMENTS.map((_, i) => i).filter((i) => i !== iEng && i !== iMoney).every((i) => t.keyword.rr[i] === 1 && t.vector.rr[i] === 1 && t.hybrid.rr[i] === 1);
        const hybridWorse = JUDGMENTS.filter((_, i) => t.hybrid.rr[i] < t.vector.rr[i]).map((j) => j.query);
        return [t.keyword.r3each[iMoney], t.hybrid.r3each[iMoney], t.keyword.r3each[iEng], t.hybrid.r3each[iEng], t.vector.rr[iEng], t.hybrid.rr[iEng], allTop, hybridWorse];
      },
      expected: [0.5, 1, 0, 1, 1, 0.5, true, [ENG]],
    },
    {
      id: 'rrf-weights',
      compute: async () => [1 - 61 / 64, (await weightedRrf([0.5, 1])).mrr, (await weightedRrf([0.04, 1])).mrr],
      expected: [0.046875, 0.95, 1],
      tolerance: 1e-9,
    },
    {
      id: 'score-weights',
      compute: async () => {
        const mrr = async (wv) => { const f = await scoreFusion(wv); return evaluate((q) => ids(f(q))).mrr; };
        return [await mrr(0.5), await mrr(0.6)];
      },
      expected: [0.95, 1],
      tolerance: 1e-9,
    },
    {
      id: 'keyword-floor',
      compute: async () => {
        const s = await loadAcmeSearch();
        return evaluate((q) => ids(reciprocalRankFusion([{ name: 'keyword', ids: ids(s.keyword(q, 10).filter((r) => r.score >= 3)) }, { name: 'vector', ids: ids(s.vector(q, 10)) }]))).mrr;
      },
      expected: 1,
      tolerance: 1e-9,
    },
    {
      id: 'viz-k3',
      compute: async () => {
        const s = await loadAcmeSearch();
        const t = traceHybrid({ query: ENG, keyword: s.keyword(ENG, 5), vector: s.vector(ENG, 5), label: s.label, k: 3 });
        const t5 = traceHybrid({ query: ENG, keyword: s.keyword(ENG, 5), vector: s.vector(ENG, 5), label: s.label, k: 5 });
        return [t.steps.length, ids(t.result), t.result[0].score, t.result[1].score, t5.result[0].id, t5.result[0].score > t5.result[1].score];
      },
      expected: [4, ['handbook-interns', 'salary-engineering', 'salary-support'], 0.016393, 0.016393, 'handbook-interns', true],
      tolerance: 0.000001,
    },
  ],
};
