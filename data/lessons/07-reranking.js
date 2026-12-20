// Lesson #35 — Reranking.
//
// The reranker used throughout is the engine's SIMULATED stand-in
// (engine/search/rerank.js), not a real cross-encoder. Its scores, and any
// improvement it shows on the Acme judgments, say nothing about real rerankers.

import { loadAcmeSearch } from '../../engine/search/acme-search.js';
import { RERANK_WEIGHTS } from '../../engine/search/rerank.js';
import { JUDGMENTS } from '../acme/judgments.js';
import { recallAtK, reciprocalRank, meanReciprocalRank } from '../../engine/evals/retrieval-metrics.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const ENGINEERS = 'What do engineers earn?';
const MONEY = 'How do I get my money back?';
const MONEY_RELEVANT = ['faq-refunds', 'faq-returns'];

/** Retrieve n candidates with hybrid search (the fast first stage), then rerank them with the simulated stand-in. */
async function twoStage(query, n) {
  const s = await loadAcmeSearch();
  const candidates = s.hybrid(query, n, { pool: 10 }).map((r) => r.id);
  const scored = s.rerank(query, candidates);
  return { candidates, scored, reranked: scored.map((r) => r.id) };
}

/** Before/after over the ten judged Acme queries, with 6 candidates. */
async function judgedRun(n = 6) {
  const before = [];
  const after = [];
  for (const j of JUDGMENTS) {
    const { candidates, reranked } = await twoStage(j.query, n);
    before.push({ results: candidates, relevant: j.relevant });
    after.push({ results: reranked, relevant: j.relevant });
  }
  return { before, after };
}
const meanRecall = (runs, k) => runs.reduce((s, q) => s + recallAtK(q.results, q.relevant, k), 0) / runs.length;

/** Starter code shared by the two code exercises: the hybrid first stage (correct, given). */
const HYBRID_HELPER = `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const byId = new Map(ai.passages.map((p) => [p.id, p]));
function hybrid(query, n) {
  const lists = [
    { name: 'keyword', ids: bm25.search(query, 10).map((r) => r.id) },
    { name: 'vector', ids: ai.nearest(query, { k: 10 }).map((p) => p.id) },
  ];
  return ai.reciprocalRankFusion(lists).slice(0, n).map((r) => r.id);
}`;

/** Cost arithmetic (all inputs are illustrative, learner-style numbers). */
const rerankCalls = (queries, candidates) => queries * candidates;
const latencyMs = ({ firstStageMs, perCallMs, candidates, parallel = 1 }) => firstStageMs + Math.ceil(candidates / parallel) * perCallMs;
const maxCandidates = ({ budgetMs, firstStageMs, perCallMs }) => Math.floor((budgetMs - firstStageMs) / perCallMs);
const standInScore = (p) => RERANK_WEIGHTS.meaning * p.meaning + RERANK_WEIGHTS.coverage * p.coverage + RERANK_WEIGHTS.heading * p.heading;
const r3 = (x) => Math.round(x * 1000) / 1000;

export default {
  id: 'reranking',
  topic: 35,
  title: 'Reranking',
  track: 'rag',
  level: 'intermediate',
  module: 7,
  minutes: 35,
  summary: 'Reranking splits retrieval into two stages: a fast first stage fetches a generous list of candidates, then a slower, more careful model reads the query together with each candidate and reorders them, so only the best few reach the language model.',
  objectives: [
    'Explain two-stage retrieval, and why the first stage is tuned for recall and the second for ordering.',
    'Tell a bi-encoder from a cross-encoder, and explain why only the bi-encoder\'s work can be done ahead of time.',
    'Work out the cost and latency of a reranking stage, and choose how many candidates to retrieve and how many to keep.',
    'Measure whether reranking helped, using relevance judgments, and recognise what a reranker cannot fix.',
  ],
  prerequisites: ['hybrid-search', 'vector-databases'],
  related: ['bm25', 'embeddings', 'query-rewriting', 'llm-as-judge', 'pairwise-comparison', 'mrr-ndcg', 'recall-at-k', 'context-precision', 'cost-per-request'],
  keyTerms: [
    { term: 'two-stage retrieval', definition: 'Retrieving in two steps: a fast search that fetches many candidates, then a slower, more careful step that reorders them and keeps a few.' },
    { term: 'first stage', definition: 'The fast retrieval step (vector, keyword or hybrid search) whose job is to get the relevant passages somewhere into a candidate list.' },
    { term: 'candidates', definition: 'The passages the first stage hands to the reranker. The reranker can only reorder these; it never sees anything else.' },
    { term: 'reranker', definition: 'A model that scores how well each candidate answers the query, used to reorder a short list from the first stage.' },
    { term: 'bi-encoder', definition: 'A model that turns the query and each passage into separate vectors, which are then compared. Passage vectors can be computed ahead of time.' },
    { term: 'cross-encoder', definition: 'A model that reads the query and one passage together as a single input and outputs a relevance score. Nothing can be computed ahead of time, because the score depends on the pair.' },
    { term: 'LLM as reranker', definition: 'Using a general language model, with a prompt, to score or order the candidates instead of a dedicated reranking model.' },
    { term: 'reciprocal rank', definition: '1 divided by the position of the first relevant result: 1 at position 1, 0.5 at position 2, 0 if none is found. Its average over many queries is MRR.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Quickly fetch 50 candidates, then a slower, more precise model reorders them and keeps the best 5.' },
      { type: 'p', text: 'Think of hiring. A recruiter skims hundreds of CVs in an afternoon and passes 50 plausible ones on — fast, a bit rough, but it rarely throws out a strong applicant. Then an interviewer spends real time with each of those 50 and picks the best 5. Nobody could interview all the applicants, and nobody would trust the skim alone to pick the final 5.' },
      { type: 'p', text: 'Retrieval works the same way. That pattern is [[two-stage retrieval]], and the careful second step is called **reranking**.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[reranker]] is a second, slower scoring step that runs on a **short list** of passages produced by a fast search. It does not search the collection; it only reorders what it is given.' },
      {
        type: 'flow',
        steps: [
          { label: 'Query', detail: '"What do engineers earn?"' },
          { label: 'First stage (fast)', detail: 'vector, keyword or hybrid search over the whole collection → N candidates' },
          { label: 'Reranker (slow, careful)', detail: 'scores the query together with each candidate → a new order' },
          { label: 'Keep the top k', detail: 'only these go into the prompt' },
          { label: 'Language model', detail: 'answers from the kept passages' },
        ],
      },
      { type: 'p', text: 'The two stages have different jobs. The [[first stage]] is judged on **recall**: did the right passages make it into the list *at all*? The reranker is judged on **ordering**: are the right passages at the *top* of the list? (Recall is defined properly in [Recall@k](#/lesson/recall-at-k); here it just means "how many of the right passages were found".)' },
      { type: 'p', text: 'There are two ways a model can score a query against a passage, and they explain the whole design.' },
      {
        type: 'table',
        caption: 'Bi-encoders and cross-encoders, in principle.',
        head: ['', 'Bi-encoder (used for vector search)', 'Cross-encoder (used for reranking)'],
        rows: [
          ['Input', 'The query alone; each passage alone', 'The query and one passage, side by side, as one input'],
          ['Output', 'One vector per text; compare vectors with cosine similarity', 'One relevance score for that pair'],
          ['Precompute?', 'Yes: embed every passage once, store the vectors', 'No: the score depends on the query, which you only see at search time'],
          ['Work per query', 'Embed the query once, then cheap vector comparisons', 'One model call per candidate'],
          ['Sees word-to-word links between query and passage?', 'No: each text is squeezed into its vector alone', 'Yes: the model reads both texts at once'],
        ],
      },
      { type: 'p', text: 'A [[bi-encoder]] is what you met in [Embeddings](#/lesson/embeddings): the query and the passage never meet inside the model. A [[cross-encoder]] puts them into the model *together*, so it can notice, for example, that "earn" in the query is about pay, while "earn" in a passage about interns is about earning leave days.' },
      { type: 'callout', kind: 'warning', title: 'This course\'s reranker is simulated', text: 'A real cross-encoder is a neural model that cannot run offline here. The course uses a SIMULATED stand-in (engine/search/rerank.js) that blends three simple signals: meaning (cosine similarity), how many of the query\'s rarer words the passage contains, and overlap with the passage heading. It mimics the *shape* of reranking — one score per query–passage pair, applied to a short list — so you can explore the pipeline. Its scores, and any improvement it shows, are **not** a statement about how well real rerankers work.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Why not use the careful model on everything? Arithmetic. A cross-encoder makes one call per passage it scores, and none of that work can be done in advance.' },
      { type: 'label', kind: 'illustrative' },
      {
        type: 'worked',
        title: 'Scoring everything vs scoring a short list (illustrative collection size)',
        checkId: 'scale',
        steps: [
          { text: 'Acme\'s collection in this course', value: '29 passages' },
          { text: 'Cross-encoder on every passage: one call per passage, per query', value: '29 calls' },
          { text: 'An illustrative real collection of 1,000,000 passages, scored with a cross-encoder for every query', value: '1,000,000 calls' },
          { text: 'Two stages: fast search, then rerank 50 candidates', value: '50 calls' },
          { text: 'How many times fewer calls', value: '20,000×' },
        ],
        result: 'The bi-encoder stage makes the collection searchable fast because passage vectors were computed once, ahead of time. The cross-encoder stage is only affordable on a short list.',
      },
      { type: 'p', text: 'And why not just trust the fast stage\'s order? Because fast search squeezes each passage into one vector (or one word-count score) **before it has seen the question**. It is good at finding the right neighbourhood and worse at fine ordering. Here is a real case from the Acme data:' },
      {
        type: 'worked',
        title: '"What do engineers earn?" — what the fast first stage does',
        checkId: 'engineers-first-stage',
        steps: [
          { text: 'Keyword search (BM25, common words dropped) finds one passage containing "earn": Leave for interns ("internships earn leave…")', value: '1 result' },
          { text: 'Vector search ranks Engineering salary bands first and Leave for interns fourth', value: 'ranks 1 and 4' },
          { text: 'Hybrid (RRF) score of Leave for interns: 1/(60+1) + 1/(60+4)', value: '0.0320' },
          { text: 'Hybrid score of Engineering salary bands: 1/(60+1), keyword search did not return it', value: '0.0164' },
          { text: 'Position of the passage that actually answers the question', value: '#2' },
        ],
        result: 'The fast stage found the right passage, just not at the top. That is exactly the gap a reranker is meant to close.',
      },
      { type: 'p', text: 'Passing fewer, better passages also helps the language model: less irrelevant text to be distracted by, and fewer input tokens to pay for. Keeping the reranked top 3 of those 6 candidates instead of all 6 sends about half the text:' },
      {
        type: 'worked',
        title: 'Tokens sent to the model (real o200k token counts of the Acme passages)',
        checkId: 'tokens',
        steps: [
          { text: 'All 6 first-stage candidates for "What do engineers earn?"', value: '344 tokens' },
          { text: 'The top 3 after reranking', value: '180 tokens' },
        ],
        result: 'On a real system with longer chunks and more candidates, the difference grows with every passage you drop.',
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'For "How do I get my money back?" the judgments say two passages are needed: Refunds and Returns. Suppose the first stage hands the reranker only **2 candidates**, and Returns is not among them. What happens after reranking?',
        checkId: 'money',
        options: [
          { text: 'The reranker finds Returns and moves it into the top 2', explain: 'The reranker only reorders the candidates it is given. It never searches the collection, so it cannot bring in a passage the first stage left out.' },
          { text: 'Returns is still missing: at best half the needed passages (recall 0.5) reach the model', correct: true, explain: 'Whatever the reranker does, Returns is not in its input. The first stage\'s recall over its N candidates is a ceiling the reranker cannot raise.' },
          { text: 'The reranker reports an error because a relevant passage is missing', explain: 'It has no idea what is missing. It happily ranks the 2 candidates it received.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**A real cross-encoder, in plain words.** The query and the passage are joined into one input — roughly "query [separator] passage" — and run through a transformer. Because every token can attend to every other token (see [Self-Attention](#/lesson/self-attention)), the words of the question and the words of the passage influence each other inside the model. A small output layer turns the result into one number: how relevant this passage is to this query. The model was trained on many query–passage pairs labelled relevant or not.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Rerankers also have an input limit, so very long passages may be cut before scoring; their raw scores are useful for *ordering* one query\'s candidates but are not automatically comparable across queries; and their speed depends on hardware, model size and passage length. Measure on your own data rather than trusting a general claim.' },
      { type: 'p', text: '**The simulated stand-in.** This course cannot run a neural reranker offline, so `standInRerank` scores each candidate with a weighted blend:' },
      { type: 'math', formula: 'score = 0.5 × meaning + 0.35 × word coverage + 0.15 × heading overlap', explain: 'meaning = cosine similarity of query and passage vectors (negatives set to 0); word coverage = share of the query\'s non-common words found in the passage, rarer words counting more; heading overlap = share of query words in the heading. Weights from RERANK_WEIGHTS, which add up to 1.' },
      {
        type: 'worked',
        title: 'The stand-in rescoring "What do engineers earn?" (SIMULATED)',
        checkId: 'engineers-rerank',
        steps: [
          { text: 'Engineering salary bands: meaning 0.594, coverage 0.5 ("engineer" found), heading 0', value: '0.5 × 0.594 + 0.35 × 0.5 = 0.472' },
          { text: 'Leave for interns: meaning 0.100, coverage 0.5 ("earn" found), heading 0', value: '0.5 × 0.100 + 0.35 × 0.5 = 0.225' },
          { text: 'New position of Engineering salary bands', value: '#2 → #1' },
          { text: 'Model calls a real cross-encoder would have made for 6 candidates', value: '6' },
        ],
        result: 'Both passages contain one of the two query words, so word coverage ties; the meaning signal breaks the tie. That is the shape of reranking, not evidence about real models.',
      },
      { type: 'callout', kind: 'reality', title: 'Why the stand-in is not a real reranker', text: 'Its "meaning" signal is the *same* cosine similarity the vector search already used, and its word matching is crude: it does not see that "engineering" in the heading is related to "engineers" (heading overlap is 0 above). A real cross-encoder reads the two texts together and can pick up such links. The stand-in exists so the pipeline, the cost arithmetic and the measurement can be explored deterministically.' },
      { type: 'p', text: '**How many to retrieve (N) and how many to keep (k).** These are the two dials of a reranking stage, and they pull in different directions:' },
      {
        type: 'list',
        items: [
          '**Retrieve more (bigger N)** → a better chance the right passages are among the [[candidates]] (higher recall ceiling), but one more reranker call per extra candidate.',
          '**Keep more (bigger k)** → room for answers that need several passages, but more tokens and more noise in the prompt.',
          '**Keep fewer (smaller k)** → a cleaner, cheaper prompt, but a multi-passage answer can lose a piece.',
        ],
      },
      {
        type: 'worked',
        title: 'Keep k for "How do I get my money back?" (6 candidates, simulated reranker)',
        checkId: 'money-keep',
        steps: [
          { text: 'Position of Refunds after reranking', value: '#1' },
          { text: 'Position of Returns, before and after reranking', value: '#3 and #3' },
          { text: 'Keep 2: share of the two needed passages kept', value: '0.5' },
          { text: 'Keep 3: share kept', value: '1' },
        ],
        result: 'Here the stand-in did not move Returns up at all — a reranker is not guaranteed to help. Keeping 3 instead of 2 is what saved this answer.',
      },
      { type: 'p', text: '**The [[LLM as reranker]].** You can also ask a general language model to do the second stage: give it the query and the candidates and ask for a relevance score per passage (*pointwise*: one passage at a time) or for the best order of the whole list (*listwise*: all candidates in one prompt). It needs no special model, and it can follow instructions such as "prefer the most recent policy". The costs: each call is usually slower and more expensive than a small dedicated reranker, the output must be parsed and validated (see [Structured Outputs](#/lesson/structured-outputs)), and the order you list candidates in can influence the answer — the same concern as in [Pairwise Comparison](#/lesson/pairwise-comparison). Treat it like any model judgment: check it against human labels before trusting it, as in [LLM as a Judge](#/lesson/llm-as-judge).' },
    ],
    visual: [
      { type: 'p', text: 'The visualization runs the whole pipeline on the Acme data: hybrid search produces the candidates (choose 4, 6 or 8), the simulated stand-in rescores them with its three signals, and the top 1–3 are kept. Passages marked relevant in the judgments are flagged. Start with "What do engineers earn?" and watch Engineering salary bands move from #2 to #1, then try "How do I get my money back?" with Keep set to 2.' },
      { type: 'label', kind: 'simulated' },
      { type: 'viz', id: 'rerank', caption: 'The scorer is a SIMULATED stand-in: watch the pipeline and the number of scoring calls, not the accuracy.' },
    ],
    code: [
      { type: 'p', text: 'The first example builds both stages from the `ai` library. `ai.simulatedRerank` is the same stand-in as the visualization — a simulated cross-encoder, with one score per candidate.' },
      { type: 'label', kind: 'simulated' },
      {
        type: 'playground',
        examples: [
          {
            id: 'rr-two-stage',
            title: 'Retrieve 6, rerank, keep 3',
            description: 'Hybrid search as the fast first stage, then the simulated stand-in reranker.',
            code: `const query = 'What do engineers earn?';

// ---- Stage 1 (fast, for recall): hybrid search = BM25 + vector search, merged with RRF ----
const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const keywordIds = bm25.search(query, 10).map((r) => r.id);
const vectorIds = ai.nearest(query, { k: 10 }).map((p) => p.id);
const firstStage = ai.reciprocalRankFusion([
  { name: 'keyword', ids: keywordIds },
  { name: 'vector', ids: vectorIds },
]).slice(0, 6).map((r) => r.id);
console.log('first stage (6 candidates):', firstStage);

// ---- Stage 2 (slow, for ordering): the SIMULATED stand-in reranker ----
// A real cross-encoder would make one model call per candidate here.
const byId = new Map(ai.passages.map((p) => [p.id, p]));
const candidates = firstStage.map((id) => {
  const p = byId.get(id);
  return { id, heading: p.heading, text: p.text, vector: ai.embed(p.heading + '. ' + p.text) };
});
const reranked = ai.simulatedRerank(query, candidates, ai.embed(query), { idf: (t) => bm25.idf(t) });

console.table(reranked.map((r) => ({
  id: r.id,
  was: '#' + (firstStage.indexOf(r.id) + 1),
  score: +r.score.toFixed(3),
  meaning: +r.parts.meaning.toFixed(3),
  coverage: +r.parts.coverage.toFixed(3),
  heading: +r.parts.heading.toFixed(3),
})));
console.log('scored', candidates.length, 'candidates; kept for the prompt:', reranked.slice(0, 3).map((r) => r.id));
`,
          },
          {
            id: 'rr-measure',
            title: 'Did the right passage move up?',
            description: 'Compare reciprocal rank before and after reranking on the ten judged Acme queries.',
            code: `// Does the right passage move up? Measure with the hand-written judgments.
// The reranker is a SIMULATED stand-in, so this measures the pipeline, not real rerankers.
const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm25 = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const byId = new Map(ai.passages.map((p) => [p.id, p]));

function firstStage(query, n) {
  const lists = [
    { name: 'keyword', ids: bm25.search(query, 10).map((r) => r.id) },
    { name: 'vector', ids: ai.nearest(query, { k: 10 }).map((p) => p.id) },
  ];
  return ai.reciprocalRankFusion(lists).slice(0, n).map((r) => r.id);
}
function rerank(query, ids) {
  const candidates = ids.map((id) => ({ id, heading: byId.get(id).heading, text: byId.get(id).text, vector: ai.embed(byId.get(id).heading + '. ' + byId.get(id).text) }));
  return ai.simulatedRerank(query, candidates, ai.embed(query), { idf: (t) => bm25.idf(t) }).map((r) => r.id);
}

const before = [];
const after = [];
for (const j of ai.judgments) {
  const cands = firstStage(j.query, 6);
  const reranked = rerank(j.query, cands);
  before.push({ results: cands, relevant: j.relevant });
  after.push({ results: reranked, relevant: j.relevant });
  const rrB = ai.metrics.reciprocalRank(cands, j.relevant);
  const rrA = ai.metrics.reciprocalRank(reranked, j.relevant);
  if (rrB !== rrA) console.log('moved:', j.query, ' reciprocal rank', rrB, '->', rrA);
}
console.log('MRR first stage :', ai.metrics.meanReciprocalRank(before).toFixed(3));
console.log('MRR after rerank:', ai.metrics.meanReciprocalRank(after).toFixed(3));
`,
          },
          {
            id: 'rr-cost',
            title: 'Cost and latency calculator',
            description: 'Reranker calls per day and the latency budget, with illustrative numbers you should replace.',
            code: `// Cost arithmetic for a reranking stage. Every number here is ILLUSTRATIVE:
// replace them with what you measure on your own system.
const queriesPerDay = 20000;
const candidates = 50;        // how many the first stage hands to the reranker
const firstStageMs = 30;      // fast retrieval
const perCallMs = 10;         // one reranker call (one query–passage pair)
const parallel = 10;          // how many pairs you can score at the same time
const budgetMs = 200;         // the latency you can afford for retrieval

const callsPerDay = queriesPerDay * candidates;
const oneAtATime = firstStageMs + candidates * perCallMs;
const inParallel = firstStageMs + Math.ceil(candidates / parallel) * perCallMs;
const maxCandidatesOneAtATime = Math.floor((budgetMs - firstStageMs) / perCallMs);

console.log('reranker calls per day   :', callsPerDay.toLocaleString('en-US'));
console.log('latency, one at a time   :', oneAtATime, 'ms');
console.log('latency, ' + parallel + ' in parallel :', inParallel, 'ms');
console.log('most candidates within ' + budgetMs + ' ms (one at a time):', maxCandidatesOneAtATime);
`,
          },
        ],
      },
      { type: 'p', text: '**Measuring.** The second example is the habit to keep: never add a reranker on faith. Use relevance judgments (which passages a careful human says answer each question) and check whether the right passage moves up. A convenient number is the [[reciprocal rank]] of the first relevant passage, averaged over queries as MRR (covered fully in [MRR and nDCG](#/lesson/mrr-ndcg)).' },
      {
        type: 'worked',
        title: 'The ten judged Acme queries, 6 candidates each (SIMULATED reranker, illustrative judgments)',
        checkId: 'judged',
        steps: [
          { text: 'Queries whose first relevant passage was already #1 after the first stage', value: '9 of 10' },
          { text: 'MRR of the first stage', value: '0.95' },
          { text: 'MRR after the stand-in reranker (only "What do engineers earn?" moved, #2 → #1)', value: '1.00' },
          { text: 'Average Recall@3, before and after', value: '1.00 and 1.00' },
        ],
        result: 'This shows how to measure, not that reranking works: the reranker is simulated, the collection has 29 passages, the judgments were written by the course author, and one query moved. On your own system, run the same comparison with real judgments and many more queries.',
      },
      { type: 'p', text: 'Notice that Recall@3 did not change: the right passages were already in the top 3. Reranking changes *order*; whether it changes *which passages you keep* depends on k.' },
      { type: 'label', kind: 'illustrative' },
      {
        type: 'worked',
        title: 'Cost and latency of a reranking stage (illustrative numbers, not measurements)',
        checkId: 'cost',
        steps: [
          { text: 'Reranker calls per day: 20,000 queries × 50 candidates', value: '1,000,000' },
          { text: 'Latency scoring one pair at a time: 30 ms first stage + 50 × 10 ms', value: '530 ms' },
          { text: 'Latency scoring 10 pairs at once: 30 + ⌈50 ÷ 10⌉ × 10 ms', value: '80 ms' },
          { text: 'Most candidates within a 200 ms budget, one at a time: ⌊(200 − 30) ÷ 10⌋', value: '17' },
        ],
        result: 'The formula is what matters: calls = queries × candidates, and latency = first stage + (candidates ÷ parallelism) × time per call. Plug in your own measured numbers and your provider\'s or hardware\'s real prices.',
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Good for', 'Watch out for'],
        rows: [
          ['No reranker (first stage only)', 'Lowest latency and cost; fine when the first stage already puts the right passage on top', 'You only know that by measuring with judgments'],
          ['Dedicated reranking model (cross-encoder)', 'Careful ordering of a short list; one score per pair', 'One call per candidate; latency grows with N; must be hosted or bought'],
          ['LLM as reranker', 'No extra model; can follow instructions about what "relevant" means', 'Usually slower and costlier per call; output must be validated; candidate order can bias it'],
          ['Bigger N (retrieve more)', 'Higher chance the right passage is among the candidates', 'Linear growth in reranker calls and latency'],
          ['Smaller k (keep fewer)', 'Shorter, cheaper, less noisy prompts', 'Answers that need several passages can lose one'],
        ],
      },
      { type: 'p', text: 'A sensible order of work: first make the first stage good ([Hybrid Search](#/lesson/hybrid-search), better chunks, [Query Rewriting](#/lesson/query-rewriting)), because a reranker cannot recover what it never sees. Then measure whether a reranker improves the order on your judged queries enough to justify its latency.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Expecting the reranker to find missing passages.** It only reorders its candidates. If recall over the N candidates is low, fix the first stage or raise N.',
          '**Retrieving too few candidates.** Asking the first stage for exactly k passages and then "reranking" them can only reshuffle those k: nothing new can enter the kept set.',
          '**Sorting the wrong way.** Reranker scores are usually "higher = more relevant"; vector-database distances are "lower = more similar". Mixing them up keeps the worst passages.',
          '**Ignoring the latency budget.** Calls grow linearly with N. Fifty candidates scored one at a time can dominate the request\'s time.',
          '**Trusting a reranker without measuring.** Compare before and after on judged queries (reciprocal rank, Recall@k). A reranker can leave the order unchanged, or make it worse.',
          '**Reranking instead of filtering.** A reranker scores relevance, not permission. "What do engineers earn?" is correctly answered by a *confidential* passage; filter by access before retrieval (see [Metadata Filtering](#/lesson/metadata-filtering)).',
          '**Comparing raw scores across queries.** Use the order within one query; only use a score threshold after testing it on your own data.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Two-stage retrieval: a fast first stage for recall, a slow careful reranker for ordering, then keep only the top k.',
          'Bi-encoders embed query and passage separately, so passage vectors are precomputed. Cross-encoders read the pair together: more careful, nothing precomputable, one call per candidate.',
          'Cost and latency grow with the number of candidates: calls = queries × candidates.',
          'A reranker cannot recover a passage the first stage missed; first-stage recall over N is the ceiling.',
          'Measure with judgments: does the right passage move up? This course\'s reranker is a simulated stand-in, so its numbers show the method, not real-world gains.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'rr-precompute',
      type: 'predict',
      difficulty: 'easy',
      title: 'What can be done ahead of time?',
      task: 'You have 100,000 passages. Which work can you do **before** any user asks a question?',
      expected: 'The precomputable step and why.',
      options: [
        { text: 'Embed every passage with the bi-encoder and store the vectors', correct: true, why: 'A bi-encoder embeds each passage on its own, without the query, so the vectors can be computed once and stored.' },
        { text: 'Score every passage with the cross-encoder', why: 'A cross-encoder scores a query–passage *pair*. Without the query there is nothing to score.' },
        { text: 'Both: store the cross-encoder scores next to the vectors', why: 'Cross-encoder scores would have to be stored for every possible query, which is impossible. Only the bi-encoder\'s work is precomputable.' },
      ],
      hints: ['Which model needs the query as part of its input?'],
      solution: { explanation: 'Only bi-encoder passage vectors can be precomputed. The cross-encoder needs the query, so it runs at search time, once per candidate.' },
    },
    {
      id: 'rr-calls',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Reranker calls per day',
      task: 'A support assistant handles 8,000 questions a day (illustrative). For each, the first stage passes 40 candidates to a cross-encoder reranker. How many reranker calls is that per day?',
      expected: 'Calls per day.',
      answer: 320000,
      tolerance: 0,
      verify: () => rerankCalls(8000, 40),
      hints: ['One call per candidate, per question.'],
      solution: { explanation: '8,000 × 40 = **320,000** reranker calls per day. Halving the candidates halves the calls.' },
    },
    {
      id: 'rr-budget',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Fit the latency budget',
      task: 'Retrieval may take at most 250 ms. The first stage takes 40 ms and each reranker call takes 7 ms, scored one at a time (illustrative numbers). What is the largest number of candidates you can rerank?',
      expected: 'A whole number of candidates.',
      answer: 30,
      tolerance: 0,
      verify: () => maxCandidates({ budgetMs: 250, firstStageMs: 40, perCallMs: 7 }),
      hints: ['Subtract the first stage from the budget first.', 'Then divide by the time per call and round down.'],
      solution: { explanation: '250 − 40 = 210 ms left; 210 ÷ 7 = **30** candidates. Scoring several pairs at once would allow more.' },
    },
    {
      id: 'rr-score',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The stand-in\'s score',
      task: 'The simulated stand-in scores 0.5 × meaning + 0.35 × word coverage + 0.15 × heading overlap. A candidate has meaning 0.6, word coverage 0.5 and heading overlap 1. What is its score?',
      expected: 'A score between 0 and 1.',
      answer: 0.625,
      tolerance: 0.0005,
      verify: () => standInScore({ meaning: 0.6, coverage: 0.5, heading: 1 }),
      hints: ['Multiply each part by its weight and add.'],
      solution: { explanation: '0.5 × 0.6 + 0.35 × 0.5 + 0.15 × 1 = 0.3 + 0.175 + 0.15 = **0.625**. Remember this is the simulated stand-in\'s formula, not how a real cross-encoder computes relevance.' },
    },
    {
      id: 'rr-miss',
      type: 'predict',
      difficulty: 'medium',
      title: 'A better reranker?',
      task: 'Your evaluation shows the relevant passage is missing from the 20 first-stage candidates for many questions. A colleague suggests a more careful reranker. What do you expect?',
      expected: 'What changes for those questions.',
      options: [
        { text: 'No improvement for those questions: fix the first stage or retrieve more candidates', correct: true, why: 'The reranker only reorders the 20 candidates. If the right passage is not among them, no reranker can put it on top.' },
        { text: 'A big improvement, because a careful model can tell what is missing', why: 'A reranker scores what it is given; it never searches the collection.' },
        { text: 'A small improvement, because the reranker searches a little more widely', why: 'It does not search at all. Recall over the candidates is a ceiling.' },
      ],
      hints: ['What is the reranker\'s input?'],
      solution: { explanation: 'Reranking raises the *order* of found passages, not recall. Improve the first stage (hybrid search, chunking, query rewriting) or raise N, then measure again.' },
    },
    {
      id: 'rr-fix-pool',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'Fix the bug: the reranker changes nothing',
      task: 'The pipeline should fetch `CANDIDATES` passages from the first stage, rerank them, and keep the best `keep`. For "What do engineers earn?" with keep = 1 it returns Leave for interns instead of Engineering salary bands, and the `calls` counter shows the reranker scored only 1 passage. Find and fix the bug in `answerContext`.',
      expected: 'answerContext(\'What do engineers earn?\', 1) returns [\'salary-engineering\'] after 6 reranker calls.',
      starter: `const CANDIDATES = 6;
let calls = 0;

// --- given helpers (correct) ---
${HYBRID_HELPER}
function rerank(query, ids) {
  calls += ids.length; // one (simulated) model call per candidate
  const cands = ids.map((id) => ({ id, heading: byId.get(id).heading, text: byId.get(id).text, vector: ai.embed(byId.get(id).heading + '. ' + byId.get(id).text) }));
  return ai.simulatedRerank(query, cands, ai.embed(query), { idf: (t) => bm25.idf(t) }).map((r) => r.id);
}

// --- the pipeline ---
function answerContext(query, keep) {
  const candidates = hybrid(query, keep);
  return rerank(query, candidates).slice(0, keep);
}

console.log(answerContext('What do engineers earn?', 1), 'calls:', calls);
`,
      checkCode: `if (typeof answerContext !== 'function') ai.check('defines answerContext()', false, 'Keep the function name.');
else {
  calls = 0;
  const one = answerContext('What do engineers earn?', 1);
  ai.checkEqual('keep 1 returns the salary passage', one, ['salary-engineering']);
  ai.checkEqual('the reranker scored all the candidates', calls, CANDIDATES);
  calls = 0;
  const three = answerContext('What do engineers earn?', 3);
  ai.checkEqual('keep 3 returns three passages, best first', three, ['salary-engineering', 'handbook-interns', 'salary-support']);
}`,
      hints: ['How many passages does the first stage return?', 'The reranker can only choose among the candidates it receives.'],
      solution: {
        explanation: 'The pipeline asked the first stage for only `keep` passages, so the reranker could reshuffle them but never bring a better one into the kept set. Fetch `CANDIDATES` first, then rerank and cut to `keep`.',
        code: `const CANDIDATES = 6;
let calls = 0;

// --- given helpers (correct) ---
${HYBRID_HELPER}
function rerank(query, ids) {
  calls += ids.length; // one (simulated) model call per candidate
  const cands = ids.map((id) => ({ id, heading: byId.get(id).heading, text: byId.get(id).text, vector: ai.embed(byId.get(id).heading + '. ' + byId.get(id).text) }));
  return ai.simulatedRerank(query, cands, ai.embed(query), { idf: (t) => bm25.idf(t) }).map((r) => r.id);
}

// --- the pipeline ---
function answerContext(query, keep) {
  const candidates = hybrid(query, CANDIDATES);
  return rerank(query, candidates).slice(0, keep);
}

console.log(answerContext('What do engineers earn?', 1), 'calls:', calls);
`,
      },
    },
    {
      id: 'rr-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Build and measure a two-stage pipeline',
      task: 'Write `twoStage(query, n, keep)` that (1) gets `n` candidates with the given `hybrid` helper, (2) reranks them with `ai.simulatedRerank` (build each candidate as `{ id, heading, text, vector }`, use `ai.embed(query)` as the query vector and `{ idf: (t) => bm25.idf(t) }`), and (3) returns `{ candidates, kept, calls }` where `kept` is the ids of the best `keep` and `calls` is the number of candidates scored. Throw a `RangeError` if `keep` is larger than `n`. Then write `rankOf(ids, relevant)` returning the 1-based position of the first relevant id, or 0 if none.',
      expected: 'twoStage moves salary-engineering from #2 to #1 for "What do engineers earn?" and cannot recover a passage missing from the candidates.',
      starter: `${HYBRID_HELPER}

function twoStage(query, n, keep) {
  // your code here
}

function rankOf(ids, relevant) {
  // your code here
}

const run = twoStage('What do engineers earn?', 6, 3);
console.log(run);
`,
      checkCode: `if (typeof twoStage !== 'function' || typeof rankOf !== 'function') ai.check('defines both functions', false, 'Define twoStage() and rankOf().');
else {
  let run = null;
  try { run = twoStage('What do engineers earn?', 6, 3); } catch (e) { ai.check('twoStage runs', false, e.message); }
  if (!run || !Array.isArray(run.kept) || !Array.isArray(run.candidates)) ai.check('returns { candidates, kept, calls }', false, 'Return an object with candidates and kept arrays and a calls number.');
  else {
    ai.checkEqual('kept: best 3 after reranking', run.kept, ['salary-engineering', 'handbook-interns', 'salary-support']);
    ai.checkEqual('one call per candidate', run.calls, 6);
    ai.check('kept passages come from the candidates', run.kept.every((id) => run.candidates.includes(id)), 'A reranker can only keep passages it was given.');
    ai.checkEqual('rank before reranking', rankOf(run.candidates, ['salary-engineering']), 2);
    ai.checkEqual('rank after reranking', rankOf(run.kept, ['salary-engineering']), 1);
  }
  ai.checkEqual('rankOf returns 0 when nothing is relevant', rankOf(['a', 'b'], ['z']), 0);
  let missed = null;
  try { missed = twoStage('How do I get my money back?', 2, 2); } catch (e) { ai.check('twoStage runs with n = 2', false, e.message); }
  if (missed && Array.isArray(missed.kept)) ai.check('cannot recover a passage the first stage missed', !missed.kept.includes('faq-returns') && missed.kept.length === 2, 'With 2 candidates, faq-returns is never seen, so it cannot be kept.');
  let threw = false;
  try { twoStage('What do engineers earn?', 3, 5); } catch (e) { threw = e instanceof RangeError; }
  ai.check('throws a RangeError when keep > n', threw, 'Keeping more than you retrieved is a configuration mistake.');
}`,
      hints: [
        'Map the candidate ids to objects with byId.get(id).heading and .text, and ai.embed(heading + \'. \' + text) as the vector.',
        'ai.simulatedRerank returns [{ id, score, parts }] best first; slice(0, keep) and map to ids.',
        'rankOf: findIndex of the first id in relevant, then add 1 (findIndex returns −1 when nothing matches).',
      ],
      solution: {
        explanation: 'The first stage decides *which* passages are possible; the reranker decides their *order*, at one scoring call per candidate. rankOf is the position half of reciprocal rank: measuring it before and after is how you see whether the right passage moved up.',
        code: `${HYBRID_HELPER}

function twoStage(query, n, keep) {
  if (keep > n) throw new RangeError('keep cannot be larger than n');
  const candidates = hybrid(query, n);
  const objects = candidates.map((id) => {
    const p = byId.get(id);
    return { id, heading: p.heading, text: p.text, vector: ai.embed(p.heading + '. ' + p.text) };
  });
  const reranked = ai.simulatedRerank(query, objects, ai.embed(query), { idf: (t) => bm25.idf(t) });
  return { candidates, kept: reranked.slice(0, keep).map((r) => r.id), calls: objects.length };
}

function rankOf(ids, relevant) {
  const i = ids.findIndex((id) => relevant.includes(id));
  return i === -1 ? 0 : i + 1;
}

const run = twoStage('What do engineers earn?', 6, 3);
console.log(run);
`,
      },
    },
    {
      id: 'rr-conclude',
      type: 'design',
      difficulty: 'hard',
      title: 'What does the measurement show?',
      task: 'On the ten judged Acme queries, MRR rose from 0.95 to 1.00 after adding this course\'s reranker. Your manager asks whether to add a reranker to production. What is the honest answer?',
      expected: 'What the result does and does not support.',
      options: [
        { text: 'It shows the measurement method works; whether a real reranker helps must be measured on our own data with real judgments and many more queries', correct: true, why: 'The course reranker is a simulated stand-in, the collection has 29 passages, the judgments are illustrative, and only one query moved. None of that predicts a real system.' },
        { text: 'Yes: reranking raised MRR by 0.05, so production quality will rise by the same amount', why: 'A simulated scorer on a toy collection says nothing about a real reranker on real data.' },
        { text: 'No: Recall@3 did not change, so reranking never helps', why: 'Recall@3 was already 1.00 here; on real data with larger N and smaller k, ordering can change which passages are kept. Measure instead of generalising.' },
      ],
      hints: ['What is the reranker in this course?', 'How many queries, passages and moved results is the 0.95 → 1.00 based on?'],
      solution: { explanation: 'Use the result as a recipe, not as evidence: build judged queries for your own data, compare first-stage-only against first stage + reranker on reciprocal rank and Recall@k, and weigh any gain against the added latency and cost.' },
    },
  ],

  quiz: [
    {
      question: 'Why can a bi-encoder\'s passage vectors be computed ahead of time, but a cross-encoder\'s scores cannot?',
      options: [
        { text: 'The bi-encoder reads each passage alone; the cross-encoder needs the query and passage together', correct: true, explain: 'Without the query there is no pair for the cross-encoder to score.' },
        { text: 'Cross-encoders are newer and have not been optimised yet', explain: 'It is a property of the input, not of age or optimisation.' },
        { text: 'Bi-encoder vectors are smaller, so they fit in storage', explain: 'Size is not the reason; the cross-encoder\'s output depends on the query.' },
      ],
    },
    {
      question: 'The first stage returns 50 candidates and none of them is relevant. What does reranking achieve for this query?',
      options: [
        { text: 'Nothing useful: it can only reorder the 50 candidates', correct: true, explain: 'First-stage recall over the candidates is a ceiling for the reranker.' },
        { text: 'It searches the rest of the collection to find a relevant passage', explain: 'A reranker never searches; it scores what it is given.' },
        { text: 'It raises recall, because it reads passages more carefully', explain: 'Careful reading improves order, not which passages are present.' },
      ],
    },
    {
      question: 'A cross-encoder reranks 40 candidates for one query. How many model calls is that?',
      options: [
        { text: '40, one per query–passage pair', correct: true, explain: 'Each candidate is scored together with the query.' },
        { text: '1, because the query is embedded once', explain: 'That describes a bi-encoder search, not a cross-encoder.' },
        { text: '2, one for the query and one for all the passages', explain: 'A cross-encoder reads each pair as one input.' },
      ],
    },
    {
      question: 'What is the reranker used in this course\'s visualization and playground?',
      options: [
        { text: 'A simulated stand-in that blends meaning, word coverage and heading overlap', correct: true, explain: 'It mimics the shape of reranking; its accuracy says nothing about real rerankers.' },
        { text: 'A real cross-encoder model running offline in the browser', explain: 'A real neural reranker cannot run offline here, which is why the stand-in exists.' },
        { text: 'The same vector search, run twice', explain: 'It uses cosine similarity as one signal, but adds word coverage and heading overlap.' },
      ],
    },
    {
      question: 'How should you decide whether adding a reranker helped?',
      options: [
        { text: 'Compare first-stage-only and reranked results on judged queries: does the relevant passage move up (reciprocal rank, Recall@k)?', correct: true, explain: 'Measure on your own data, then weigh the gain against latency and cost.' },
        { text: 'Check that the reranker\'s scores are higher than the vector similarities', explain: 'The two are on different scales; comparing them means nothing.' },
        { text: 'Assume it helps, because a more careful model is always better', explain: 'It can leave the order unchanged or make it worse. Only measurement tells.' },
      ],
    },
  ],

  checks: [
    {
      id: 'scale',
      compute: async () => {
        const s = await loadAcmeSearch();
        return [s.passages.length, rerankCalls(1, s.passages.length), rerankCalls(1, 1_000_000), rerankCalls(1, 50), 1_000_000 / 50];
      },
      expected: [29, 29, 1_000_000, 50, 20_000],
    },
    {
      id: 'engineers-first-stage',
      compute: async () => {
        const s = await loadAcmeSearch();
        const kw = s.keyword(ENGINEERS, 10).map((r) => r.id);
        const vec = s.vector(ENGINEERS, 10).map((r) => r.id);
        const hy = s.hybrid(ENGINEERS, 6, { pool: 10 });
        return [
          kw.length,
          kw[0],
          vec.indexOf('salary-engineering') + 1,
          vec.indexOf('handbook-interns') + 1,
          +hy[0].score.toFixed(4),
          hy[0].id,
          +hy.find((r) => r.id === 'salary-engineering').score.toFixed(4),
          hy.findIndex((r) => r.id === 'salary-engineering') + 1,
        ];
      },
      expected: [1, 'handbook-interns', 1, 4, 0.032, 'handbook-interns', 0.0164, 2],
      tolerance: 1e-9,
    },
    {
      id: 'tokens',
      compute: async () => {
        const s = await loadAcmeSearch();
        const tk = await loadRealTokenizer();
        const { candidates, reranked } = await twoStage(ENGINEERS, 6);
        const count = (ids) => ids.reduce((sum, id) => sum + tk.count(`${s.byId.get(id).heading}. ${s.byId.get(id).text}`), 0);
        return [candidates.length, count(candidates), count(reranked.slice(0, 3))];
      },
      expected: [6, 344, 180],
    },
    {
      id: 'money',
      compute: async () => {
        const { candidates, reranked } = await twoStage(MONEY, 2);
        return [candidates.includes('faq-returns'), recallAtK(candidates, MONEY_RELEVANT, 2), recallAtK(reranked, MONEY_RELEVANT, 2)];
      },
      expected: [false, 0.5, 0.5],
      tolerance: 1e-12,
    },
    {
      id: 'engineers-rerank',
      compute: async () => {
        const { candidates, scored } = await twoStage(ENGINEERS, 6);
        const se = scored.find((r) => r.id === 'salary-engineering');
        const hi = scored.find((r) => r.id === 'handbook-interns');
        return [
          r3(se.parts.meaning), se.parts.coverage, se.parts.heading, r3(se.score),
          r3(hi.parts.meaning), hi.parts.coverage, hi.parts.heading, r3(hi.score),
          candidates.indexOf('salary-engineering') + 1, scored.findIndex((r) => r.id === 'salary-engineering') + 1, candidates.length,
          RERANK_WEIGHTS.meaning, RERANK_WEIGHTS.coverage, RERANK_WEIGHTS.heading,
        ];
      },
      expected: [0.594, 0.5, 0, 0.472, 0.1, 0.5, 0, 0.225, 2, 1, 6, 0.5, 0.35, 0.15],
      tolerance: 1e-9,
    },
    {
      id: 'money-keep',
      compute: async () => {
        const { candidates, reranked } = await twoStage(MONEY, 6);
        return [reranked.indexOf('faq-refunds') + 1, candidates.indexOf('faq-returns') + 1, reranked.indexOf('faq-returns') + 1, recallAtK(reranked, MONEY_RELEVANT, 2), recallAtK(reranked, MONEY_RELEVANT, 3)];
      },
      expected: [1, 3, 3, 0.5, 1],
      tolerance: 1e-12,
    },
    {
      id: 'judged',
      compute: async () => {
        const { before, after } = await judgedRun(6);
        const atTop = before.filter((q) => reciprocalRank(q.results, q.relevant) === 1).length;
        const moved = JUDGMENTS.filter((j, i) => reciprocalRank(before[i].results, j.relevant) !== reciprocalRank(after[i].results, j.relevant)).map((j) => j.query);
        return [JUDGMENTS.length, atTop, meanReciprocalRank(before), meanReciprocalRank(after), meanRecall(before, 3), meanRecall(after, 3), moved];
      },
      expected: [10, 9, 0.95, 1, 1, 1, [ENGINEERS]],
      tolerance: 1e-9,
    },
    {
      id: 'cost',
      compute: () => [
        rerankCalls(20000, 50),
        latencyMs({ firstStageMs: 30, perCallMs: 10, candidates: 50 }),
        latencyMs({ firstStageMs: 30, perCallMs: 10, candidates: 50, parallel: 10 }),
        maxCandidates({ budgetMs: 200, firstStageMs: 30, perCallMs: 10 }),
      ],
      expected: [1_000_000, 530, 80, 17],
    },
    {
      id: 'exercise-numbers',
      compute: () => [rerankCalls(8000, 40), maxCandidates({ budgetMs: 250, firstStageMs: 40, perCallMs: 7 }), standInScore({ meaning: 0.6, coverage: 0.5, heading: 1 }), rerankCalls(1, 40)],
      expected: [320000, 30, 0.625, 40],
      tolerance: 1e-9,
    },
  ],
};
