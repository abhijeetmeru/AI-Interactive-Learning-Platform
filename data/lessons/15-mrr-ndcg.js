// Lesson #81 — MRR and nDCG.

import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { createRetrievers } from '../../engine/advanced-rag/retrievers.js';
import { retrievalTable, dcgBreakdown } from '../../engine/advanced-rag/rag-eval.js';
import { reciprocalRank, meanReciprocalRank, ndcgAtK } from '../../engine/evals/retrieval-metrics.js';
import { GRADES } from '../../data/advanced-rag/rag-judgments.js';

let ready = null;
const setup = async () => (ready ??= loadAcmeEmbeddings().then((store) => createRetrievers(store)));
const tables = {};
const table = async (k) => (tables[k] ??= retrievalTable(await setup(), { k }));
const NAMES = ['bm25', 'vector', 'hybrid', 'rerank'];
const avgs = async (k, metric) => {
  const t = await table(k);
  return NAMES.map((n) => t.avg[n][metric]);
};
const caseRow = async (k, id) => (await table(k)).rows.find((r) => r.id === id);
const r3 = (x) => Math.round(x * 1000) / 1000;

export default {
  id: 'mrr-ndcg',
  topic: 81,
  title: 'MRR and nDCG',
  track: 'evals',
  level: 'advanced',
  module: 15,
  minutes: 30,
  summary: 'Recall ignores order; these two metrics do not. Reciprocal rank scores a query by 1 ÷ the position of the first relevant result, and MRR averages it. nDCG gives every result credit by how relevant it is (graded, not just yes or no), discounts credit lower down the list, and divides by the best possible ordering. On the Ask Acme golden set the reranker had the best MRR (0.879) and nDCG@5 (0.891); building the "best possible ordering" from the retrieved results only, a common mistake, inflates every retriever\u2019s nDCG.',
  objectives: [
    'Compute reciprocal rank, MRR, DCG and nDCG by hand for small lists.',
    'Use graded relevance and explain what nDCG rewards that MRR does not.',
    'Avoid the most common nDCG mistake: building the ideal ordering from the retrieved results.',
    'Choose between MRR and nDCG for a given product.',
  ],
  prerequisites: ['recall-at-k', 'reranking'],
  related: ['context-precision', 'hybrid-search', 'golden-datasets', 'faithfulness', 'answer-relevance'],
  keyTerms: [
    { term: 'reciprocal rank', definition: '1 ÷ the position of the first relevant result (1 at the top, 0.5 second, 0 if none is retrieved).' },
    { term: 'MRR', definition: 'Mean Reciprocal Rank: the average reciprocal rank over a set of queries.' },
    { term: 'graded relevance', definition: 'Relevance on a scale instead of yes or no. Here: 3 = answers the question, 2 = answers part of it, 1 = right topic but no answer, 0 = not relevant.' },
    { term: 'DCG', definition: 'Discounted Cumulative Gain: the sum over the top k of (2^grade − 1) ÷ log2(position + 1).' },
    { term: 'nDCG', definition: 'Normalized DCG: DCG divided by the DCG of the ideal ordering of all judged results, so 1 means the best possible order.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'First relevant result at position 2 → reciprocal rank = 1/2; MRR averages this over many queries. nDCG also rewards putting the most relevant results at the top.' },
      { type: 'p', text: 'In a search box, people click the first useful result and stop. If it is at the top, great; second, a little worse; tenth, they probably gave up. MRR scores exactly that. But for a research question you read several results, and a page that fully answers it is worth more near the top than one that merely mentions the topic. That is what nDCG scores.' },
    ],
    whatIsIt: [
      { type: 'math', formula: 'RR = 1 ÷ rank of first relevant    MRR = mean of RR over queries', explain: 'Only the first relevant result counts; a query with none retrieved scores 0.' },
      { type: 'math', formula: 'DCG@k = Σ (2^grade − 1) ÷ log2(rank + 1)    nDCG@k = DCG@k ÷ ideal DCG@k', explain: 'Each result earns a gain from its grade (grade 3 → 7, 2 → 3, 1 → 1, 0 → 0), divided by a discount that grows slowly with rank (1 at rank 1, 1.585 at rank 2, 2 at rank 3). The ideal DCG is the same sum over the best possible order of all judged passages.' },
      { type: 'p', text: '[[reciprocal rank|Reciprocal rank]] and [[MRR]] care about one thing: how soon the first relevant result appears. [[nDCG]] uses [[graded relevance]] and every position in the top k. Dividing by the ideal [[DCG]] puts every query on the same 0-to-1 scale, whether it has one relevant passage or five.' },
      { type: 'p', text: 'The lesson uses the same four retrievers and 20 answerable golden questions as [Recall@k](#/lesson/recall-at-k), with graded judgments: for each question, passages that answer it get 3, passages that answer part of it 2, passages on the right topic 1.' },
      { type: 'label', kind: 'precomputed' },
      { type: 'p', text: 'Retrieval is real (BM25 and precomputed vectors; approximate vectors for the questions); the reranker is the simulated stand-in. The grades are the course author\u2019s, on fictional data.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Order matters to the model too.** Many models use the first passages most, and the "Ask Acme" answerer quotes the first source that matches ([Reranking](#/lesson/reranking)).',
          '**Recall cannot see order.** Recall@3 is the same whether the answer is at rank 1 or rank 3.',
          '**Not all relevant passages are equal.** A passage that answers the question is worth more than one on the same topic; yes-or-no judgments cannot say so.',
          '**Rerankers are judged on order.** A reranker reorders the same candidates, so recall over its pool cannot show what it adds.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Hybrid search and the reranker both put the charging page first for "How long does the Trail 500 take to charge?", so both have reciprocal rank 1. Hybrid\u2019s top 5 also includes the battery-care page (grade 1, on topic) at rank 5; the reranker\u2019s top 5 does not. Which has the higher nDCG@5?',
        checkId: 'g10',
        options: [
          { text: 'Hybrid (0.968 against 0.917)', correct: true, explain: 'nDCG gives the on-topic page a little credit; MRR stops at the first relevant result.' },
          { text: 'The reranker', explain: 'Its fifth result is not judged relevant at all.' },
          { text: 'They are equal, like their reciprocal ranks', explain: 'nDCG looks at every position in the top k.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Reciprocal rank and MRR.** For each golden question, find the first passage judged relevant (grade 3) in the ranked list: rank 1 scores 1, rank 2 0.5, rank 3 0.33, rank 5 0.2. The average over the 20 questions:' },
      {
        type: 'table',
        caption: 'MRR over the whole ranked list; nDCG at k = 5 with graded and with yes-or-no judgments.',
        head: ['Retriever', 'MRR', 'nDCG@5 (graded)', 'nDCG@5 (yes/no)'],
        rows: [
          ['BM25', '0.695', '0.719', '0.713'],
          ['Vector', '0.708', '0.75', '0.77'],
          ['Hybrid (RRF)', '0.8', '0.816', '0.822'],
          ['Hybrid + reranker', '0.879', '0.891', '0.904'],
        ],
      },
      { type: 'p', text: 'The ranking of the retrievers matches recall@1 from the last lesson (where BM25 and vector tied), as it should: both are driven by the first position. The reranker improves MRR most on questions where hybrid had the right passage lower down, such as "Do you refund the shipping charge?" (rank 3 → rank 1).' },
      {
        type: 'worked',
        title: 'nDCG@5 for "How should I store my Trail 500 battery over the winter?" (hybrid)',
        checkId: 'g13',
        steps: [
          { text: 'Rank 1: charging page, grade 1', value: '(2¹ − 1) ÷ log2(2) = 1 ÷ 1 = 1' },
          { text: 'Rank 2: battery-care page, grade 3', value: '(2³ − 1) ÷ log2(3) = 7 ÷ 1.585 = 4.417' },
          { text: 'Ranks 3–5: grade 0', value: '0' },
          { text: 'DCG', value: '5.417' },
          { text: 'Ideal: battery care first, charging second', value: '7 ÷ 1 + 1 ÷ 1.585 = 7.631' },
          { text: 'nDCG@5', value: '5.417 ÷ 7.631 = 0.71' },
        ],
        result: 'Reciprocal rank is 0.5 (the answer is second). nDCG is 0.71: the on-topic charging page at rank 1 earns a little back.',
      },
      { type: 'p', text: '**2. Graded or yes/no?** With yes-or-no judgments every relevant passage has gain 1 and every other passage 0. The ranking of the four retrievers is the same here, but per question the numbers move: grade-1 and grade-2 passages earn credit with grades, and a question\u2019s ideal DCG depends on how many good passages exist. Grades cost more to collect; use them when "partly relevant" really is different from "not relevant" for your users.' },
      { type: 'p', text: '**3. The common mistake: an ideal list from the retrieved results.** nDCG must divide by the best ordering of *all judged passages*. Some code builds the ideal by re-sorting only what was retrieved. Then a list that missed the best passages can still score 1. For the battery-warranty question, BM25\u2019s top 3 holds no passage that answers it, only the charging and battery-care pages (grade 1 each): correctly its nDCG@3 is 0.137; with the retrieved-only ideal it is 1. Averaged over the golden set at k = 5 the mistake lifts every retriever: BM25 0.719 → 0.774, vector 0.75 → 0.785, hybrid 0.816 → 0.858, reranker 0.891 → 0.919.' },
      { type: 'p', text: '**4. Which to use.** If users (or the model) effectively use one result, MRR is the honest summary. If several results are used and some are better than others, nDCG@k with the k you actually pass on. Report recall beside either: a retriever can have a perfect first result and still miss the second passage a question needs.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Other definitions exist: some libraries use the gain "grade" instead of "2^grade − 1", which weighs top grades less, and some truncate MRR at a cutoff (MRR@10). Results are comparable only with the same formula, k and judgments. Search engines and RAG papers report nDCG@10 most often; with large collections the discount below rank 10 barely matters. As with recall, a handful of questions decides a small test set: look at the questions behind a difference.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the questions and watch the gains, the discounts and the ideal ordering. Then build the ideal from the retrieved passages and see the averages rise.' },
      { type: 'viz', id: 'mrr-ndcg' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.metrics.reciprocalRank`, `ai.metrics.meanReciprocalRank`, `ai.metrics.ndcgAtK(ranked, grades, k)`, `ai.ndcgRetrievedOnly` (the mistake, for comparison), `ai.dcgBreakdown(ranked, grades, k)`, `ai.ragEval.grades`, `ai.retrieve` and `ai.retrievalTable({ k })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'mn-table',
            title: 'MRR and nDCG@5 for every retriever',
            description: 'No model calls.',
            code: `const t = ai.retrievalTable({ k: 5 });
for (const [name, m] of Object.entries(t.avg)) console.log(name.padEnd(7), 'MRR', m.rr, '| nDCG@5', m.ndcg, '| yes/no', m.ndcgBinary, '| wrong ideal', m.ndcgWrong);
`,
          },
          {
            id: 'mn-breakdown',
            title: 'DCG position by position',
            description: 'One question, hybrid search.',
            code: `const c = ai.ragEval.answerable.find((x) => x.id === 'g13');
const ranked = ai.retrieve('hybrid', c.question, 14).map((r) => r.id);
for (const r of ai.dcgBreakdown(ranked, ai.ragEval.grades[c.id], 5)) console.log(r.rank, r.id, 'grade', r.grade, 'gain', r.gain, '÷', r.discount, '=', r.contribution);
console.log('nDCG@5', ai.metrics.ndcgAtK(ranked, ai.ragEval.grades[c.id], 5).toFixed(3), '| RR', ai.metrics.reciprocalRank(ranked, ai.relevantFor(c.id)));
`,
          },
          {
            id: 'mn-mistake',
            title: 'The retrieved-only ideal',
            description: 'Questions where the mistake changes nDCG@3 the most (BM25).',
            code: `const rows = ai.ragEval.answerable.map((c) => {
  const ranked = ai.retrieve('bm25', c.question, 14).map((r) => r.id);
  const g = ai.ragEval.grades[c.id];
  return { id: c.id, right: ai.metrics.ndcgAtK(ranked, g, 3), wrong: ai.ndcgRetrievedOnly(ranked, g, 3) };
});
rows.sort((a, b) => (b.wrong - b.right) - (a.wrong - a.right));
for (const r of rows.slice(0, 4)) console.log(r.id, r.right.toFixed(3), '→', r.wrong.toFixed(3));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Metric', 'Rewards', 'Ignores', 'Use when'],
        rows: [
          ['Recall@k', 'Finding every relevant passage', 'Order', 'Choosing k; checking nothing is missed'],
          ['MRR', 'The first relevant result being high', 'Everything after it', 'One result is used'],
          ['nDCG@k', 'Good passages high, by grade', 'Results below k', 'Several results are used and differ in value'],
        ],
      },
      { type: 'p', text: 'Report two: recall@k for coverage and MRR or nDCG@k for order, at the k your system really passes to the model.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Building the ideal from the retrieved results.** A list with no good passage can score 1.',
          '**Mixing gain formulas.** "2^grade − 1" and "grade" give different numbers; say which you use.',
          '**Using MRR when several passages are needed.** It cannot see whether the second one arrived.',
          '**Grading inconsistently.** Write down what each grade means, with examples, as for any labels ([Human Labeling](#/lesson/human-labeling)).',
          '**Comparing nDCG at different k.** State k every time.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'RR = 1 ÷ rank of the first relevant result; MRR is its average. It sees only the first hit.',
          'nDCG@k sums (2^grade − 1) ÷ log2(rank + 1) over the top k and divides by the ideal order of all judged passages.',
          'On the golden set: MRR 0.695 / 0.708 / 0.8 / 0.879 and nDCG@5 0.719 / 0.75 / 0.816 / 0.891 for BM25, vector, hybrid and reranker.',
          'An ideal built from the retrieved results inflates nDCG; one BM25 list with no answering passage scored 1 instead of 0.137.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'mn-rr',
      type: 'calculate',
      difficulty: 'easy',
      title: 'MRR of three queries',
      task: 'The first relevant result is at rank 1 for query A, rank 2 for query B, and not retrieved for query C. What is the MRR?',
      expected: 'A number between 0 and 1.',
      answer: 0.5,
      tolerance: 0.001,
      verify: async () => meanReciprocalRank([{ results: ['a'], relevant: ['a'] }, { results: ['x', 'b'], relevant: ['b'] }, { results: ['x', 'y'], relevant: ['c'] }]),
      hints: ['(1 + 1/2 + 0) ÷ 3.'],
      solution: { explanation: '(1 + 0.5 + 0) ÷ 3 = **0.5**. A query with nothing relevant retrieved pulls MRR down hard.' },
    },
    {
      id: 'mn-dcg',
      type: 'calculate',
      difficulty: 'easy',
      title: 'DCG of three results',
      task: 'The top 3 results have grades 3, 0 and 1. Using gain 2^grade − 1 and discount log2(rank + 1), what is DCG@3?',
      expected: 'A number.',
      answer: 7.5,
      tolerance: 0.001,
      verify: async () => dcgBreakdown(['a', 'b', 'c'], { a: 3, c: 1 }, 3).reduce((s, r) => s + r.gain / Math.log2(r.rank + 1), 0),
      hints: ['7 ÷ 1 + 0 + 1 ÷ 2.'],
      solution: { explanation: '7 ÷ log2(2) + 0 + 1 ÷ log2(4) = 7 + 0.5 = **7.5**.' },
    },
    {
      id: 'mn-g13',
      type: 'calculate',
      difficulty: 'medium',
      title: 'nDCG for the battery storage question',
      task: 'Hybrid search ranks the charging page (grade 1) first and the battery-care page (grade 3) second; nothing else in the top 5 is relevant. The ideal order is battery care, then charging. What is nDCG@5 (2 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.71,
      tolerance: 0.005,
      verify: async () => Math.round((await caseRow(5, 'g13')).hybrid.ndcg * 100) / 100,
      hints: ['DCG = 1 + 7 ÷ 1.585.', 'Ideal = 7 + 1 ÷ 1.585.'],
      solution: { explanation: 'DCG 5.417 ÷ ideal 7.631 = **0.71**. Swapping the two would make it 1.' },
    },
    {
      id: 'mn-mrr-vs-ndcg',
      type: 'predict',
      difficulty: 'medium',
      title: 'Same first result, different nDCG',
      task: 'For "What tyre pressure should I use on the City 3?" hybrid and the reranker both put the tyre page first. Hybrid has the range page (grade 1) at rank 3, the reranker at rank 2. Which has the higher nDCG@5?',
      expected: 'Which one.',
      verify: async () => {
        const r = await caseRow(5, 'g16');
        return r.rerank.ndcg > r.hybrid.ndcg ? 'The reranker (1 against 0.983)' : 'Hybrid';
      },
      options: [
        { text: 'The reranker (1 against 0.983)', correct: true, why: 'Its grade-1 page sits higher, where the discount is smaller.' },
        { text: 'Hybrid', why: 'Its on-topic page is lower, so it earns less.' },
        { text: 'Equal: both have reciprocal rank 1', why: 'MRR is equal; nDCG also looks at positions 2–5.' },
      ],
      hints: ['log2(3) vs log2(4).'],
      solution: { explanation: 'nDCG separates lists that MRR scores the same. Here the difference is small because a grade-1 page earns only 1 point of gain.' },
    },
    {
      id: 'mn-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Which metric for which product?',
      task: 'Acme\u2019s app shows one "best answer" card from the help centre for each search. Which retrieval metric matches what users experience?',
      expected: 'One metric.',
      options: [
        { text: 'MRR (or recall@1)', correct: true, why: 'Only the first result is shown; how soon the first relevant one appears is what matters.' },
        { text: 'nDCG@10', why: 'Users never see positions 2–10.' },
        { text: 'Recall@10', why: 'Finding a relevant passage at rank 9 does not help a one-card screen.' },
      ],
      hints: ['How many results does a user see?'],
      solution: { explanation: 'Match the metric to how results are used. A RAG prompt that includes the top 5 is closer to nDCG@5 plus recall@5.' },
    },
    {
      id: 'mn-fix-ideal',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'nDCG that is too kind',
      task: '`ndcg(ranked, grades, k)` builds the ideal ordering by re-sorting the retrieved top k. For the battery-warranty question (g07), BM25\u2019s top 3 contains no passage that answers it, yet the function returns 1. Fix it to build the ideal from every judged passage.',
      expected: 'g07 BM25 nDCG@3 = 0.137; matches ai.metrics.ndcgAtK everywhere.',
      starter: `function ndcg(ranked, grades, k) {
  const gain = (g) => 2 ** g - 1;
  const dcg = (ids) => ids.slice(0, k).reduce((s, id, i) => s + gain(grades[id] ?? 0) / Math.log2(i + 2), 0);
  const ideal = [...ranked.slice(0, k)].sort((a, b) => (grades[b] ?? 0) - (grades[a] ?? 0));
  const best = dcg(ideal);
  return best === 0 ? 0 : dcg(ranked) / best;
}

const c = ai.ragEval.answerable.find((x) => x.id === 'g07');
const ranked = ai.retrieve('bm25', c.question, 14).map((r) => r.id);
console.log(ndcg(ranked, ai.ragEval.grades.g07, 3));
`,
      checkCode: `const c = ai.ragEval.answerable.find((x) => x.id === 'g07');
const ranked = ai.retrieve('bm25', c.question, 14).map((r) => r.id);
ai.checkClose('g07, BM25, nDCG@3', ndcg(ranked, ai.ragEval.grades.g07, 3), 0.137, 0.001);
for (const q of ai.ragEval.answerable.slice(0, 6)) {
  const r = ai.retrieve('hybrid', q.question, 14).map((x) => x.id);
  ai.checkClose('matches the engine for ' + q.id, ndcg(r, ai.ragEval.grades[q.id], 5), ai.metrics.ndcgAtK(r, ai.ragEval.grades[q.id], 5), 1e-9);
}`,
      hints: ['The ideal should sort the grades of all judged passages, not the retrieved ids.', 'Object.values(grades).sort((a, b) => b - a).slice(0, k)'],
      solution: {
        code: `function ndcg(ranked, grades, k) {
  const gain = (g) => 2 ** g - 1;
  const dcg = ranked.slice(0, k).reduce((s, id, i) => s + gain(grades[id] ?? 0) / Math.log2(i + 2), 0);
  const best = Object.values(grades).sort((a, b) => b - a).slice(0, k).reduce((s, g, i) => s + gain(g) / Math.log2(i + 2), 0);
  return best === 0 ? 0 : dcg / best;
}

const c = ai.ragEval.answerable.find((x) => x.id === 'g07');
const ranked = ai.retrieve('bm25', c.question, 14).map((r) => r.id);
console.log(ndcg(ranked, ai.ragEval.grades.g07, 3));
`,
        explanation: 'The ideal is what a perfect retriever could have returned, so it must come from the judgments, not from what this retriever happened to find. Otherwise missing the best passages is never penalized.',
      },
    },
    {
      id: 'mn-build-mrr',
      type: 'build',
      difficulty: 'hard',
      title: 'MRR for a retriever',
      task: 'Write `mrr(name)` returning the mean reciprocal rank of retriever `name` over `ai.ragEval.answerable`, using the full ranked list (14 passages) and `ai.relevantFor(caseId)`, rounded to 3 decimals.',
      expected: 'bm25 0.695, vector 0.708, hybrid 0.8, rerank 0.879.',
      starter: `function mrr(name) {
  return 0;
}

for (const n of ['bm25', 'vector', 'hybrid', 'rerank']) console.log(n, mrr(n));
`,
      checkCode: `ai.checkEqual('four retrievers', ['bm25', 'vector', 'hybrid', 'rerank'].map(mrr), [0.695, 0.708, 0.8, 0.879]);
ai.checkEqual('agrees with the course table', mrr('hybrid'), ai.retrievalTable({ k: 3 }).avg.hybrid.rr);`,
      hints: ['For each case: the ranked ids, then `ai.metrics.reciprocalRank(ids, relevant)`.', 'Average, then `Math.round(x * 1000) / 1000`.'],
      solution: {
        code: `function mrr(name) {
  const rrs = ai.ragEval.answerable.map((c) => ai.metrics.reciprocalRank(ai.retrieve(name, c.question, 14).map((r) => r.id), ai.relevantFor(c.id)));
  return Math.round((rrs.reduce((s, x) => s + x, 0) / rrs.length) * 1000) / 1000;
}

for (const n of ['bm25', 'vector', 'hybrid', 'rerank']) console.log(n, mrr(n));
`,
        explanation: 'BM25\u2019s MRR includes a 0 for the Hinglish question, where it retrieves nothing. One query at 0 costs 0.05 of MRR on 20 questions, which is why per-query results are worth reading.',
      },
    },
  ],

  quiz: [
    {
      question: 'The first relevant result is at rank 4. What is the reciprocal rank?',
      options: [
        { text: '0.25', correct: true, explain: '1 ÷ 4.' },
        { text: '4', explain: 'It is the reciprocal of the rank.' },
        { text: '0.75', explain: 'That would be 1 − 1/4.' },
      ],
    },
    {
      question: 'What does nDCG divide by?',
      options: [
        { text: 'The DCG of the best possible ordering of all judged passages', correct: true, explain: 'So 1 means the best order possible for that query.' },
        { text: 'The DCG of the retrieved passages, re-sorted', explain: 'That is the common mistake that inflates scores.' },
        { text: 'k', explain: 'k sets how many positions count.' },
      ],
    },
    {
      question: 'Why can nDCG differ between two lists that have the same reciprocal rank?',
      options: [
        { text: 'nDCG also credits lower positions and partly relevant passages', correct: true, explain: 'MRR stops at the first relevant result.' },
        { text: 'nDCG ignores the first position', explain: 'The first position has the smallest discount.' },
        { text: 'It cannot', explain: 'The charging and tyre questions show it can.' },
      ],
    },
    {
      question: 'Which retriever had the best MRR and nDCG@5 on the golden set?',
      options: [
        { text: 'Hybrid + the stand-in reranker (0.879 and 0.891)', correct: true, explain: 'Reordering the top candidates is exactly what these metrics reward.' },
        { text: 'BM25', explain: 'Lowest MRR (0.695).' },
        { text: 'Vector search', explain: '0.708 and 0.75.' },
      ],
    },
  ],

  checks: [
    {
      id: 'g10',
      compute: async () => {
        const r = await caseRow(5, 'g10');
        return [r.hybrid.rr, r.rerank.rr, r3(r.hybrid.ndcg), r3(r.rerank.ndcg), r.hybrid.top[4], r.rerank.top.includes('trail-battery-care')];
      },
      expected: [1, 1, 0.968, 0.917, 'trail-battery-care', false],
    },
    { id: 'mrr', compute: async () => avgs(5, 'rr'), expected: [0.695, 0.708, 0.8, 0.879] },
    { id: 'ndcg', compute: async () => [await avgs(5, 'ndcg'), await avgs(5, 'ndcgBinary'), await avgs(5, 'ndcgWrong')], expected: [[0.719, 0.75, 0.816, 0.891], [0.713, 0.77, 0.822, 0.904], [0.774, 0.785, 0.858, 0.919]] },
    {
      id: 'g13',
      compute: async () => {
        const r = await caseRow(5, 'g13');
        const rows = dcgBreakdown(r.hybrid.top, GRADES.g13, 5);
        const dcg = rows.reduce((s, x) => s + x.gain / Math.log2(x.rank + 1), 0);
        return [r.hybrid.top.slice(0, 2), r3(dcg), r3(7 + 1 / Math.log2(3)), Math.round(r.hybrid.ndcg * 100) / 100, r.hybrid.rr];
      },
      expected: [['trail-charging', 'trail-battery-care'], 5.417, 7.631, 0.71, 0.5],
    },
    {
      id: 'g04',
      compute: async () => {
        const r = await caseRow(5, 'g04');
        return [r3(r.hybrid.rr), r.rerank.rr];
      },
      expected: [0.333, 1],
    },
    {
      id: 'mistake',
      compute: async () => {
        const r = await caseRow(3, 'g07');
        return [r.bm25.top, r3(r.bm25.ndcg), r.bm25.ndcgWrong];
      },
      expected: [['trail-charging', 'trail-battery-care', 'faq-cancel'], 0.137, 1],
    },
    { id: 'rr-basics', compute: () => [reciprocalRank(['x', 'a'], ['a']), reciprocalRank(['x', 'y', 'z', 'a'], ['a']), ndcgAtK(['a'], { a: 3 }, 1)], expected: [0.5, 0.25, 1] },
  ],
};
