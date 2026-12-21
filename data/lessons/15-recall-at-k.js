// Lesson #80 — Recall@k.

import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { createRetrievers } from '../../engine/advanced-rag/retrievers.js';
import { retrievalTable, contextTokens, ANSWERABLE } from '../../engine/advanced-rag/rag-eval.js';
import { recallAtK } from '../../engine/evals/retrieval-metrics.js';
import { GOLDEN_SET } from '../../data/evals/golden-set.js';

let ready = null;
async function setup() {
  ready ??= Promise.all([loadAcmeEmbeddings(), loadRealTokenizer()]).then(([store, tk]) => ({ retrievers: createRetrievers(store), count: tk.count }));
  return ready;
}
const tables = {};
const table = async (k, pooled = true) => (tables[`${k}-${pooled}`] ??= retrievalTable((await setup()).retrievers, { k, pooled }));
const NAMES = ['bm25', 'vector', 'hybrid', 'rerank'];
const avgs = async (k, metric, pooled = true) => {
  const t = await table(k, pooled);
  return NAMES.map((n) => t.avg[n][metric]);
};
const meanTokens = async (k) => {
  const { count } = await setup();
  const t = await table(k);
  const xs = t.rows.map((r) => contextTokens(r.hybrid.top, count));
  return Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
};

export default {
  id: 'recall-at-k',
  topic: 80,
  title: 'Recall@k',
  track: 'evals',
  level: 'advanced',
  module: 15,
  minutes: 25,
  summary: 'Recall@k is the share of the relevant passages that a retriever puts in its top k results. It answers the first question about a RAG system: did the right passages even reach the model? Measured on the 20 answerable Ask Acme golden questions, recall@3 ranged from 0.75 (keyword search) to 0.95 (hybrid); raising k lifts recall but costs tokens on every question, and recall is only as good as the relevance judgments behind it.',
  objectives: [
    'Compute recall@k for one query and its average over a test set, and tell it apart from hit rate and precision@k.',
    'Read a recall curve and choose k with the token cost in mind.',
    'Explain why unanswerable questions are left out of recall, and why missing relevance judgments distort it.',
  ],
  prerequisites: ['golden-datasets', 'hybrid-search', 'reranking'],
  related: ['mrr-ndcg', 'context-precision', 'faithfulness', 'error-analysis', 'agentic-rag', 'graphrag'],
  keyTerms: [
    { term: 'recall@k', definition: 'For one query: relevant passages in the top k ÷ all relevant passages. Averaged over the queries of a test set.' },
    { term: 'hit rate@k', definition: '1 if at least one relevant passage is in the top k, else 0; averaged over queries. Also called success@k.' },
    { term: 'precision@k', definition: 'Relevant passages in the top k ÷ k: how much of what was retrieved is relevant.' },
    { term: 'relevance judgment', definition: 'A person\u2019s (or model\u2019s) decision that a passage is relevant to a query; the answer key retrieval metrics are computed against.' },
    { term: 'pooling', definition: 'Collecting the top results of several retrievers and judging the ones nobody judged yet, to find relevant passages the original judgments missed.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: '3 relevant documents exist and the top 5 results contain 2 of them → Recall@5 = 2/3.' },
      { type: 'p', text: 'You ask a colleague to pull "everything about the warranty" from the filing cabinet and they bring five folders. Two of the three warranty folders are among them. However tidy the five folders are, one third of what you needed never reached your desk.' },
    ],
    whatIsIt: [
      { type: 'math', formula: 'recall@k = |top k ∩ relevant| ÷ |relevant|', explain: 'Count the relevant passages among the first k results, and divide by how many relevant passages exist for this query.' },
      { type: 'p', text: '[[recall@k|Recall@k]] measures retrieval on its own, before any model writes an answer. It needs a test set of queries with [[relevance judgment|relevance judgments]], and a retriever that returns a ranked list. Compute it for each query, then average over the queries (a macro average: every query counts the same).' },
      { type: 'p', text: 'Two close relatives are worth computing beside it. [[hit rate@k|Hit rate@k]] asks only whether *any* relevant passage made the top k. [[precision@k|Precision@k]] asks how much of the top k is relevant. Recall cares about what was missed; precision about what was wasted.' },
      { type: 'p', text: 'This lesson measures four retrievers from [Module 7](#/lesson/hybrid-search) on the [golden set](#/lesson/golden-datasets) of Module 11: BM25, vector search, hybrid (RRF over both, pool 10) and hybrid followed by the stand-in reranker, all over Acme\u2019s 14 customer passages. Of the 24 golden questions, 20 have relevant passages; the other 4 should be declined or refused, so they have no recall.' },
      { type: 'label', kind: 'precomputed' },
      { type: 'p', text: 'Search is real: BM25, and the precomputed all-MiniLM-L6-v2 vectors for the passages. The golden questions were not precomputed, so they get the approximate word-average vector. The reranker is the course\u2019s simulated stand-in. Relevance judgments are the course author\u2019s, on fictional data.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**The model cannot use what it never sees.** A missing passage caps answer quality whatever the prompt says.',
          '**It splits the blame.** If the answer is wrong but recall was 1, look at generation; if recall was 0, look at retrieval first ([Error Analysis](#/lesson/error-analysis)).',
          '**It is cheap and repeatable.** No model calls: rerun it on every change to chunking, embeddings or search settings.',
          '**It sets k.** Every extra passage costs tokens on every question; recall shows what each one buys.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: '"My Trail 500 battery stopped holding charge after 18 months. Is it still under warranty?" has two relevant passages (the warranty section of the manual and the warranty FAQ). Hybrid search puts one of them at rank 3. What are recall@3 and hit rate@3?',
        checkId: 'g07',
        options: [
          { text: 'Recall 0.5, hit rate 1', correct: true, explain: 'One of two relevant passages is in the top 3, so recall is ½; hit rate only asks whether any is.' },
          { text: 'Recall 1, hit rate 1', explain: 'Recall needs both relevant passages in the top 3.' },
          { text: 'Recall 0.33, hit rate 0.33', explain: '0.33 is precision@3 (1 of 3 retrieved is relevant).' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Four retrievers, four values of k.** Average recall over the 20 answerable questions:' },
      {
        type: 'table',
        caption: 'Recall@k, relevance judgments after the pool review (see 3).',
        head: ['Retriever', 'k = 1', 'k = 3', 'k = 5', 'k = 10'],
        rows: [
          ['BM25', '0.525', '0.75', '0.85', '0.925'],
          ['Vector', '0.525', '0.85', '0.975', '1'],
          ['Hybrid (RRF)', '0.6', '0.95', '0.95', '1'],
          ['Hybrid + reranker', '0.775', '0.95', '0.975', '1'],
        ],
      },
      { type: 'p', text: 'At k = 1 the reranker matters most (0.775 against 0.6 for hybrid alone): it changes which passage comes first. By k = 3 hybrid catches up, and by k = 10 almost everything finds everything, because there are only 14 passages. BM25 never reaches 1: the Hinglish question ("Mera refund kab aayega?") shares no word with any passage, so keyword search returns nothing for it at any k.' },
      { type: 'p', text: '**2. Recall, hit rate and precision.** At k = 3, hybrid\u2019s hit rate is 1 but its recall 0.95: two questions (the battery warranty question and the misspelt one) have two relevant passages and hybrid found one of each. Precision@3 is only 0.35 for hybrid, since most questions have one relevant passage and three slots. That is normal; precision@k with a small number of relevant passages is mostly a statement about k.' },
      {
        type: 'table',
        caption: 'k = 3, mean over the 20 questions.',
        head: ['Retriever', 'Recall@3', 'Hit rate@3', 'Precision@3'],
        rows: [
          ['BM25', '0.75', '0.8', '0.267'],
          ['Vector', '0.85', '0.9', '0.317'],
          ['Hybrid (RRF)', '0.95', '1', '0.35'],
          ['Hybrid + reranker', '0.95', '0.95', '0.35'],
        ],
      },
      { type: 'p', text: '**3. Recall is only as good as the judgments.** The golden set marked one passage per question as "the one with the answer". Pooling the top 5 of all four retrievers and judging the passages nobody had judged found one more: the warranty FAQ also says frames have 5 years, so it answers "How long is the warranty on the Trail 500 frame?". Before the review, vector search\u2019s first result for that question counted as a miss. After it, vector recall@1 rose from 0.5 to 0.525, and BM25\u2019s recall@3 *fell* from 0.775 to 0.75, because the question now had two relevant passages and BM25 still found one. [[pooling|Pooling]] is how large test collections are judged: you can only count what someone looked at.' },
      {
        type: 'worked',
        title: 'What a bigger k costs (hybrid)',
        checkId: 'tokens',
        steps: [
          { text: 'k = 1: recall 0.6', value: '60 tokens of passages per question' },
          { text: 'k = 3: recall 0.95', value: '176 tokens' },
          { text: 'k = 5: recall 0.95', value: '299 tokens' },
          { text: 'k = 10: recall 1', value: '605 tokens' },
        ],
        result: 'Going from 3 to 10 passages multiplies the passage tokens by about 3.4 for 0.05 more recall. Find the knee of the curve on your data.',
      },
      { type: 'p', text: '**4. What recall leaves out.** It ignores order within the top k (rank 1 and rank 3 count the same; [MRR and nDCG](#/lesson/mrr-ndcg) do not). It says nothing about questions with no relevant passage, which need their own check (does the system decline?). And a passage being retrieved does not mean the model uses it; [Faithfulness](#/lesson/faithfulness) and [Context Precision](#/lesson/context-precision) look further down the pipeline.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real collections are thousands of times bigger, so recall@10 is far from 1 and the shape of the curve matters. Judgments are expensive: teams judge a pool from several systems, or let a model judge relevance and check a sample by hand ([LLM as a Judge](#/lesson/llm-as-judge)). Chunking changes what "a relevant passage" is, so re-judge after re-chunking, or judge against the facts each passage must contain. With 20 questions, a difference of one question is 0.05 of recall: report the number of questions, and look at which questions changed ([Golden Datasets](#/lesson/golden-datasets) covers intervals).',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the golden questions. Change the retriever and k, and switch the pool review off to see the original judgments.' },
      { type: 'viz', id: 'recall-at-k' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.retrieve(name, query, k)` (name: bm25, vector, hybrid or rerank), `ai.ragEval.answerable` (the 20 questions), `ai.relevantFor(caseId, { pooled })`, `ai.metrics.recallAtK`, `ai.hitAtK`, `ai.retrievalTable({ k, pooled })`, `ai.recallCurve({ maxK })` and `ai.passageTokens(ids)`. None of them call a model.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'rk-table',
            title: 'Recall, hit rate and precision at k = 3',
            description: 'Every retriever over the 20 questions (no model calls).',
            code: `const t = ai.retrievalTable({ k: 3 });
for (const [name, m] of Object.entries(t.avg)) console.log(name.padEnd(7), 'recall', m.recall, '| hit', m.hit, '| precision', m.precision);
`,
          },
          {
            id: 'rk-curve',
            title: 'The recall curve',
            description: 'Recall@1 to @10 for each retriever.',
            code: `const c = ai.recallCurve({ maxK: 10 });
for (const [name, xs] of Object.entries(c)) console.log(name.padEnd(7), xs.map((x) => x.toFixed(2)).join(' '));
`,
          },
          {
            id: 'rk-misses',
            title: 'Which questions miss?',
            description: 'Questions where BM25\u2019s top 3 lack a relevant passage.',
            code: `for (const c of ai.ragEval.answerable) {
  const top = ai.retrieve('bm25', c.question, 3).map((r) => r.id);
  const rel = ai.relevantFor(c.id);
  const r = ai.metrics.recallAtK(top, rel, 3);
  if (r < 1) console.log(c.id, r.toFixed(2), c.question, '→', top.join(', ') || '(nothing)', '| relevant:', rel.join(', '));
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Metric', 'Tells you', 'Misses'],
        rows: [
          ['Recall@k', 'How much of what is needed got through', 'Order inside the top k; wasted slots'],
          ['Hit rate@k', 'Whether anything useful got through', 'Questions that need two or more passages'],
          ['Precision@k', 'How much of the top k is relevant', 'Mostly reflects k when few passages are relevant'],
        ],
      },
      { type: 'p', text: 'Pick k from the recall curve and your token budget, then watch precision and the answer metrics so that the extra passages do not drown the useful one ([Context Precision](#/lesson/context-precision)).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Dividing by k.** That is precision@k. Recall divides by the number of relevant passages.',
          '**Including questions with no relevant passage.** Recall is undefined for them (0 ÷ 0); test them separately.',
          '**Trusting judgments you never checked.** Unjudged relevant passages count as misses; pool and review.',
          '**Comparing recall at different k.** Recall@10 always beats recall@3; compare at the k you will use.',
          '**Reading recall as answer quality.** It is only the first gate.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Recall@k = relevant passages in the top k ÷ all relevant passages, averaged over the questions that have any.',
          'On 20 golden questions, recall@3 was 0.75 for BM25, 0.85 for vector, 0.95 for hybrid and for hybrid + reranker.',
          'Hit rate asks whether anything relevant arrived; precision@k how much of the top k is relevant.',
          'More k means more recall and more tokens: 176 tokens at k = 3, 605 at k = 10 for hybrid.',
          'Missing judgments distort recall in either direction; pooling finds them.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'rk-easy',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The easy example',
      task: 'Three passages are relevant. The top 5 results contain two of them. What is recall@5 (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.667,
      tolerance: 0.001,
      verify: async () => Math.round(recallAtK(['a', 'x', 'b', 'y', 'z'], ['a', 'b', 'c'], 5) * 1000) / 1000,
      hints: ['Relevant found ÷ relevant that exist.'],
      solution: { explanation: '2 ÷ 3 = **0.667**. The top 5 holds five passages, but recall divides by the 3 relevant ones.' },
    },
    {
      id: 'rk-hit',
      type: 'predict',
      difficulty: 'easy',
      title: 'Hit rate or recall?',
      task: 'Hybrid search at k = 3: which is higher on the golden set, its recall or its hit rate?',
      expected: 'Which one, and why.',
      verify: async () => {
        const a = (await table(3)).avg.hybrid;
        return a.hit > a.recall ? 'Hit rate (1 vs 0.95)' : 'Recall';
      },
      options: [
        { text: 'Hit rate (1 vs 0.95)', correct: true, why: 'Two questions have two relevant passages and hybrid found one of each: a hit, but recall 0.5 on each.' },
        { text: 'Recall', why: 'Recall can never exceed hit rate for a query: if any relevant passage is found, hit is 1.' },
        { text: 'They are always equal', why: 'Only when every question has exactly one relevant passage.' },
      ],
      hints: ['Which questions have two relevant passages?'],
      solution: { explanation: 'For each query, recall ≤ hit rate. They differ on queries with several relevant passages, which is when you need recall.' },
    },
    {
      id: 'rk-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The price of k = 10',
      task: 'Hybrid search puts 176.1 passage tokens per question in the prompt at k = 3, and 605.3 at k = 10. How many times more is that (one decimal)?',
      expected: 'A ratio.',
      answer: 3.4,
      tolerance: 0.05,
      verify: async () => Math.round(((await meanTokens(10)) / (await meanTokens(3))) * 10) / 10,
      hints: ['605.3 ÷ 176.1.'],
      solution: { explanation: '≈ **3.4** times the passage tokens, on every question, for recall 1 instead of 0.95.' },
    },
    {
      id: 'rk-pool',
      type: 'predict',
      difficulty: 'medium',
      title: 'More judgments, lower recall?',
      task: 'The pool review adds one relevant passage (the warranty FAQ for the frame-warranty question). What happens to BM25\u2019s recall@3?',
      expected: 'The direction and reason.',
      verify: async () => ((await table(3, true)).avg.bm25.recall < (await table(3, false)).avg.bm25.recall ? 'It falls, from 0.775 to 0.75' : 'It rises'),
      options: [
        { text: 'It falls, from 0.775 to 0.75', correct: true, why: 'That question now has two relevant passages and BM25 still finds one: its recall drops from 1 to 0.5.' },
        { text: 'It rises', why: 'Vector search\u2019s rises (it retrieved the FAQ); BM25 never retrieved it.' },
        { text: 'It cannot change: BM25 did not change', why: 'The answer key changed, so the score did.' },
      ],
      hints: ['Did BM25 retrieve the warranty FAQ for that question?'],
      solution: { explanation: 'Judgments define the score. Extra relevant passages raise recall for retrievers that found them and lower it for those that did not.' },
    },
    {
      id: 'rk-choose-k',
      type: 'design',
      difficulty: 'medium',
      title: 'Choosing k for hybrid search',
      task: 'You may spend about 200 tokens of passages per question. Hybrid recall is 0.6 at k = 1 (60 tokens), 0.95 at k = 3 (176) and 0.95 at k = 5 (299). Which k?',
      expected: 'A value of k.',
      options: [
        { text: 'k = 3', correct: true, why: 'Within budget, and k = 5 adds tokens without adding recall here.' },
        { text: 'k = 1', why: 'Cheapest, but misses 40% of relevant passages.' },
        { text: 'k = 5', why: 'Over budget for no recall gain on this test set.' },
      ],
      hints: ['Where does the curve flatten?'],
      solution: { explanation: 'k = 3 sits at the knee. Recheck when the corpus or the questions change; flat curves on 20 questions can hide differences a bigger test set would show.' },
    },
    {
      id: 'rk-fix-precision',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Recall that looks like precision',
      task: '`meanRecall(name, k)` should average recall@k over the 20 answerable questions. For the reranker at k = 3 it prints 0.35 instead of 0.95. Fix it.',
      expected: 'Reranker 0.95 and BM25 0.75 at k = 3.',
      starter: `function meanRecall(name, k) {
  const xs = ai.ragEval.answerable.map((c) => {
    const top = ai.retrieve(name, c.question, k).map((r) => r.id);
    const rel = ai.relevantFor(c.id);
    return top.filter((id) => rel.includes(id)).length / k;
  });
  return Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 1000) / 1000;
}

console.log(meanRecall('rerank', 3), meanRecall('bm25', 3));
`,
      checkCode: `ai.checkEqual('reranker recall@3', meanRecall('rerank', 3), 0.95);
ai.checkEqual('BM25 recall@3', meanRecall('bm25', 3), 0.75);
ai.checkEqual('agrees with the course table', meanRecall('vector', 5), ai.retrievalTable({ k: 5 }).avg.vector.recall);`,
      hints: ['What should the count be divided by?', 'Divide by `rel.length`.'],
      solution: {
        code: `function meanRecall(name, k) {
  const xs = ai.ragEval.answerable.map((c) => {
    const top = ai.retrieve(name, c.question, k).map((r) => r.id);
    const rel = ai.relevantFor(c.id);
    return top.filter((id) => rel.includes(id)).length / rel.length;
  });
  return Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 1000) / 1000;
}

console.log(meanRecall('rerank', 3), meanRecall('bm25', 3));
`,
        explanation: 'Dividing by k gives precision@k (0.35 here). Recall divides by the number of relevant passages, which is why questions with none must be left out.',
      },
    },
    {
      id: 'rk-build-curve',
      type: 'build',
      difficulty: 'hard',
      title: 'Find the knee',
      task: 'Write `smallestK(name, target)` returning the smallest k from 1 to 10 at which the retriever\u2019s mean recall@k reaches `target` (use `ai.recallCurve()`), or null if it never does.',
      expected: 'Hybrid reaches 0.95 at k = 3; BM25 never reaches 0.95 within 10; vector reaches 1 at k = 6.',
      starter: `function smallestK(name, target) {
  return 10;
}

console.log(smallestK('hybrid', 0.95), smallestK('bm25', 0.95), smallestK('vector', 1));
`,
      checkCode: `ai.checkEqual('hybrid to 0.95', smallestK('hybrid', 0.95), 3);
ai.checkEqual('BM25 never reaches 0.95', smallestK('bm25', 0.95), null);
ai.checkEqual('vector to 1', smallestK('vector', 1), 6);
ai.checkEqual('reranker to 0.75', smallestK('rerank', 0.75), 1);`,
      hints: ['`ai.recallCurve()[name]` is an array: index 0 is k = 1.', '`findIndex` returns −1 when nothing matches.'],
      solution: {
        code: `function smallestK(name, target) {
  const curve = ai.recallCurve({ maxK: 10 })[name];
  const i = curve.findIndex((r) => r >= target);
  return i === -1 ? null : i + 1;
}

console.log(smallestK('hybrid', 0.95), smallestK('bm25', 0.95), smallestK('vector', 1));
`,
        explanation: 'Use this to set k per retriever from a recall target, then check the token cost of that k. A retriever that needs a much larger k for the same recall is usually worth replacing rather than feeding more passages.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does recall@k divide by?',
      options: [
        { text: 'The number of relevant passages for the query', correct: true, explain: 'It measures how much of what is needed got through.' },
        { text: 'k', explain: 'That is precision@k.' },
        { text: 'The number of passages in the collection', explain: 'The collection size does not appear.' },
      ],
    },
    {
      question: 'Why are the four golden questions without relevant passages left out of recall?',
      options: [
        { text: 'Recall would be 0 ÷ 0; those questions need their own check, such as whether the system declines', correct: true, explain: 'There is nothing to find.' },
        { text: 'They are too hard', explain: 'Difficulty is not the reason.' },
        { text: 'They would make recall too high', explain: 'They make it undefined.' },
      ],
    },
    {
      question: 'At k = 1 the reranker had recall 0.775 and hybrid alone 0.6; at k = 3 both had 0.95. What does that tell you?',
      options: [
        { text: 'The reranker mainly changes which relevant passage comes first', correct: true, explain: 'Matters most when k is small, and for metrics that look at rank.' },
        { text: 'The reranker finds passages hybrid cannot', explain: 'It only reorders hybrid\u2019s top 10.' },
        { text: 'k does not matter', explain: 'Recall rose from 0.6 to 0.95 for hybrid between k = 1 and 3.' },
      ],
    },
    {
      question: 'Pooling found a relevant passage the golden set had not marked. What is the lesson?',
      options: [
        { text: 'Retrieval metrics are only as good as the relevance judgments; unjudged relevant passages count as misses', correct: true, explain: 'Vector search was being marked down for a correct first result.' },
        { text: 'Golden sets should never be changed', explain: 'They should be corrected, with a note of what changed.' },
        { text: 'Pooling always raises recall', explain: 'BM25\u2019s recall@3 fell.' },
      ],
    },
  ],

  checks: [
    {
      id: 'g07',
      compute: async () => {
        const r = (await table(3)).rows.find((x) => x.id === 'g07').hybrid;
        return [r.recall, r.hit, Math.round(r.precision * 100) / 100, r.top.indexOf('trail-warranty') + 1];
      },
      expected: [0.5, 1, 0.33, 3],
    },
    {
      id: 'recall-table',
      compute: async () => [await avgs(1, 'recall'), await avgs(3, 'recall'), await avgs(5, 'recall'), await avgs(10, 'recall')],
      expected: [
        [0.525, 0.525, 0.6, 0.775],
        [0.75, 0.85, 0.95, 0.95],
        [0.85, 0.975, 0.95, 0.975],
        [0.925, 1, 1, 1],
      ],
    },
    {
      id: 'k3-table',
      compute: async () => [await avgs(3, 'hit'), await avgs(3, 'precision')],
      expected: [
        [0.8, 0.9, 1, 0.95],
        [0.267, 0.317, 0.35, 0.35],
      ],
    },
    {
      id: 'hinglish',
      compute: async () => (await setup()).retrievers.search('bm25', GOLDEN_SET.find((c) => c.id === 'g24').question, 10).length,
      expected: 0,
    },
    {
      id: 'pool',
      compute: async () => [(await table(1, false)).avg.vector.recall, (await table(1, true)).avg.vector.recall, (await table(3, false)).avg.bm25.recall, (await table(3, true)).avg.bm25.recall, (await table(3)).rows.find((x) => x.id === 'g09').vector.top[0], ANSWERABLE.length, GOLDEN_SET.length],
      expected: [0.5, 0.525, 0.775, 0.75, 'faq-warranty', 20, 24],
    },
    { id: 'tokens', compute: async () => [await meanTokens(1), await meanTokens(3), await meanTokens(5), await meanTokens(10), Math.round(((await meanTokens(10)) / (await meanTokens(3))) * 10) / 10], expected: [60, 176.1, 299.3, 605.3, 3.4] },
    {
      id: 'two-relevant',
      compute: async () => (await table(3)).rows.filter((r) => r.hybrid.hit === 1 && r.hybrid.recall < 1).map((r) => r.id),
      expected: ['g07', 'g23'],
    },
  ],
};
