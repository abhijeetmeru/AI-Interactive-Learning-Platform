// Lesson #84 — Context Precision.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { createRetrievers } from '../../engine/advanced-rag/retrievers.js';
import { contextPrecision, contextRecall, contextReport, judgedContextPrecision } from '../../engine/advanced-rag/rag-eval.js';
import { BOT_RUNS } from '../../data/evals/golden-set.js';

let ready = null;
async function setup() {
  ready ??= Promise.all([loadRealTokenizer(), loadAcmeEmbeddings()]).then(([tk, store]) => ({ llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), retrievers: createRetrievers(store) }));
  return ready;
}
const reports = {};
const report = async (source, mode = 'reference') => (reports[`${source}-${mode}`] ??= contextReport({ ...(await setup()), source, mode }));
const caseOf = async (source, id) => (await report(source)).rows.find((r) => r.id === id);
const r3 = (x) => Math.round(x * 1000) / 1000;
const U = (id) => id.startsWith('u');

export default {
  id: 'context-precision',
  topic: 84,
  title: 'Context Precision',
  track: 'evals',
  level: 'advanced',
  module: 15,
  minutes: 25,
  summary: 'Context precision asks how much of what was retrieved was useful, with credit for putting the useful passages first: it averages precision@k over the ranks where a useful passage sits. Its partner, context recall, asks how much of the reference answer the retrieved passages can support. On the golden set the second Ask Acme assistant scored 0.95 and 0.95 against 0.85 and 0.817 for the first. Who decides "useful" matters as much as the formula: a judge that sees only the question counts on-topic passages that do not answer it.',
  objectives: [
    'Compute context precision (Ragas\u2019s rank-aware definition) and context recall for a retrieved list.',
    'Explain why context precision can rise while plain precision falls, and why high precision says nothing about missing passages.',
    'Compare ways of deciding which passages are useful: reference claims, a judge with the reference answer, and a judge with only the question.',
  ],
  prerequisites: ['recall-at-k', 'mrr-ndcg', 'faithfulness'],
  related: ['answer-relevance', 'reranking', 'context-engineering', 'llm-as-judge', 'error-analysis', 'agentic-rag'],
  checked: [
    { subject: 'Ragas context precision metric (documentation in the source repository)', version: 'ragas 0.4.4', date: '2026-12-21', source: 'https://github.com/explodinggradients/ragas/blob/v0.4.4/docs/concepts/metrics/available_metrics/context_precision.md' },
    { subject: 'Ragas context recall metric (documentation in the source repository)', version: 'ragas 0.4.4', date: '2026-12-21', source: 'https://github.com/explodinggradients/ragas/blob/v0.4.4/docs/concepts/metrics/available_metrics/context_recall.md' },
  ],
  keyTerms: [
    { term: 'context precision', definition: 'The mean of precision@k over the ranks k where a useful passage sits: Σ (precision@k × v_k) ÷ number of useful passages in the top K (0 if none).' },
    { term: 'context recall', definition: 'The share of the reference answer\u2019s claims that the retrieved passages support.' },
    { term: 'usefulness verdict', definition: 'The yes-or-no decision (v_k) that the passage at rank k helps answer the question, made by a person or a judge model.' },
    { term: 'reference answer', definition: 'An answer checked by an expert, used to decide which passages are useful and which claims must be supported.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Of the passages retrieved, how many were actually useful, and were the useful ones ranked first?' },
      { type: 'p', text: 'A colleague hands you five printouts for a customer call. If the one you need is on top, you are ready in seconds. If it is fourth, under three that look relevant but are not, you waste time and might quote the wrong one. Same five pages, very different help.' },
    ],
    whatIsIt: [
      { type: 'math', formula: 'context precision@K = Σ over k of (precision@k × v_k) ÷ (useful passages in the top K)', explain: 'v_k is 1 if the passage at rank k is useful, else 0. Only ranks with a useful passage add anything, and each adds the precision of the list down to that rank.' },
      { type: 'math', formula: 'context recall = reference claims supported by the retrieved passages ÷ all reference claims', explain: 'Split the reference answer into claims and ask, for each, whether some retrieved passage supports it.' },
      { type: 'p', text: '[[context precision|Context precision]] is the retrieval metric Ragas uses for "was the context clean and well ordered?". It is the average precision of a ranked list: put one useful passage first and it scores 1 whatever follows; put an irrelevant one before it and the score halves. [[context recall|Context recall]] uses a [[reference answer]] instead of relevance judgments: are all its facts somewhere in the retrieved passages?' },
      { type: 'p', text: 'Both need a [[usefulness verdict]] for each passage or claim. Ragas asks a judge model whether each passage was useful for arriving at the reference answer (or, without a reference, compares with the system\u2019s own response). Here the reference answers of the golden set have been split into claims, each marked with the passages that support it; a passage is useful if it supports any claim. Simulated judges are compared with that.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Retrieved lists are those of Module 11\u2019s two assistant versions (v1: keyword search, top 2; v2: hybrid search, top 3) and the real retrievers of this module at k = 5. The reference claims and their sources are the course author\u2019s. The two judges are Mock LLM scenarios with stated rules (see 5).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Order changes answers.** The Ask Acme answerer quotes the first matching source; many real models lean on the first passages too ([Reranking](#/lesson/reranking)).',
          '**Noise costs.** Every irrelevant passage is tokens on every call and one more thing to misread ([Context Engineering](#/lesson/context-engineering)).',
          '**Recall@k needs judgments; context recall needs only a reference answer.** Teams often have reference answers before they have passage judgments.',
          '**Precision and recall fail differently.** Too much noise and too little coverage need different fixes.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'At k = 5, BM25\u2019s plain precision (useful passages ÷ 5) is 0.316 and the reranker\u2019s is 0.24: the reranker retrieves fewer useful passages on average. Which has the higher context precision?',
        checkId: 'top5',
        options: [
          { text: 'The reranker (0.871 against 0.697)', correct: true, explain: 'It puts the useful passages first. Context precision rewards order; plain precision does not.' },
          { text: 'BM25, because its plain precision is higher', explain: 'BM25 has more useful passages in its top 5, but often below irrelevant ones.' },
          { text: 'They are equal', explain: 'The two lists order their useful passages very differently.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. One list.** v2 answered "My order hasn\u2019t shipped yet. Can I still cancel it?" with the cancellation FAQ first and the shipping FAQ second. Only the cancellation FAQ supports the reference answer.' },
      {
        type: 'worked',
        title: 'Context precision of [useful, not useful]',
        checkId: 'g05',
        steps: [
          { text: 'Rank 1: useful', value: 'precision@1 = 1 ÷ 1 = 1' },
          { text: 'Rank 2: not useful', value: 'adds nothing' },
          { text: 'Useful passages', value: '1' },
          { text: 'Context precision', value: '1 ÷ 1 = 1 (plain precision 0.5)' },
          { text: 'The same two, swapped', value: 'precision@2 = 1 ÷ 2 → 0.5' },
        ],
        result: 'The Ragas documentation gives the same pair: a useful passage first scores 1; behind an irrelevant one, 0.5.',
      },
      { type: 'p', text: '**2. Two versions.**' },
      {
        type: 'table',
        caption: 'Means over the 20 answerable golden questions; useful = supports a reference claim.',
        head: ['', 'v1 (BM25, top 2)', 'v2 (hybrid, top 3)'],
        rows: [
          ['Context precision', '0.85', '0.95'],
          ['Plain precision', '0.825', '0.825'],
          ['Context recall', '0.817', '0.95'],
        ],
      },
      { type: 'p', text: 'Plain precision is identical: v2 retrieves more passages, some of them extra. Context precision prefers v2 because, when it has a useful passage, it is first. v1\u2019s three zeros are the questions where it retrieved nothing useful (the battery-warranty question, the misspelt one and the Hinglish one); v2 has one (it answered the lights question from the folding and range pages).' },
      { type: 'p', text: '**3. Precision does not see what is missing.** v1\u2019s list for "Can I return my bike three weeks after it was delivered?" was the refunds FAQ, then shipping. The refunds FAQ supports one reference claim (a fault may be covered by warranty), so context precision is 1. But context recall is 1 of 3: the 14-day return window was never retrieved, and v1 answered "30 days". Report precision and recall together, as with any retrieval system.' },
      { type: 'p', text: '**4. Five passages from the real retrievers.** At k = 5, BM25 scores context precision 0.697 and context recall 0.867; the reranker 0.871 and 0.983. The reranker\u2019s plain precision is lower (0.24 against 0.316), because its five include fewer extra useful passages, but its useful passages come first. That is the [MRR and nDCG](#/lesson/mrr-ndcg) lesson again, with usefulness instead of graded relevance.' },
      { type: 'p', text: '**5. Who decides "useful"?** One judge call per passage: 22 calls for v1\u2019s lists, 30 for v2\u2019s, 100 for the reranker\u2019s top 5. Two simulated judges against the reference claims:' },
      {
        type: 'list',
        items: [
          '**A judge with the reference answer** (useful if the passage holds every number of the reference and shares three of its words): strict. On v1 it scores 0.75: it rejects the refunds FAQ for the bike question and the returns FAQ for the date question, whose reference ("the last day was 18 March") contains a date no passage states.',
          '**A judge with only the question** (useful if the passage shares two words with the question): lenient. It calls the charging and battery-care pages useful for the battery-warranty question, so v1\u2019s zero there becomes a 1, and on the reranker\u2019s top 5 it counts 0.43 of passages useful where the reference claims count 0.24.',
        ],
      },
      { type: 'p', text: 'Without a reference, "relevant to the question" drifts towards "on the same topic". Use reference answers where you have them, and check any judge against a labelled sample ([LLM as a Judge](#/lesson/llm-as-judge)).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Ragas offers context precision with a reference answer, a variant that compares with the system\u2019s response instead (context utilization), and versions that use reference passages; read which one a report used. Model judges are more forgiving of paraphrase than these rules and make their own mistakes, and per-passage calls add up on long lists. Context recall from a reference answer depends on how the reference is split into claims: the same split for every run keeps comparisons fair.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the questions: each retrieved passage, whether it was useful, and precision@k where it was. Switch the source of the lists and who decides usefulness.' },
      { type: 'viz', id: 'context-precision' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.contextPrecision(ids, isUseful)`, `ai.contextRecall(caseId, ids)`, `ai.usefulFor(caseId)`, `ai.ragEval.referenceClaims`, `ai.golden.runs` (the two versions\u2019 retrieved lists), `ai.retrieve`, `ai.judgedContextPrecision({ caseId, retrieved, withReference })` (one call per passage) and `ai.contextReport({ source, mode })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'cp-order',
            title: 'Order matters',
            description: 'The same passages in two orders (no model calls).',
            code: `const useful = (id) => id === 'faq-cancel';
console.log(ai.contextPrecision(['faq-cancel', 'faq-shipping'], useful));
console.log(ai.contextPrecision(['faq-shipping', 'faq-cancel'], useful));
console.log(ai.contextRecall('g05', ['faq-shipping']), ai.contextRecall('g05', ['faq-cancel']));
`,
          },
          {
            id: 'cp-versions',
            title: 'v1 and v2',
            description: 'Context precision, plain precision and recall from the reference claims (no model calls).',
            code: `for (const source of ['v1', 'v2', 'bm25-5', 'rerank-5']) {
  const r = ai.contextReport({ source });
  console.log(source.padEnd(9), 'context precision', r.precision, '| plain', r.plain, '| context recall', r.recall);
}
`,
          },
          {
            id: 'cp-judges',
            title: 'Two judges on one list',
            description: 'v1\u2019s list for the battery-warranty question (4 model calls).',
            code: `const retrieved = ai.golden.runs.v1.answers.g07.retrieved;
console.log(retrieved, 'useful by the reference claims:', retrieved.map((id) => ai.usefulFor('g07').includes(id)));
for (const withReference of [true, false]) {
  const r = ai.judgedContextPrecision({ caseId: 'g07', retrieved, withReference });
  console.log(withReference ? 'judge with reference:' : 'judge with question only:', r.verdicts, r.value);
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Metric', 'Answers', 'Needs', 'Blind to'],
        rows: [
          ['Context precision', 'Is the context clean, useful passages first?', 'Usefulness verdicts', 'Missing passages'],
          ['Context recall', 'Does the context cover the reference answer?', 'A reference answer split into claims', 'Noise and order'],
          ['Recall@k / nDCG', 'Did the judged passages come back, high up?', 'Passage judgments', 'Facts spread over unjudged passages'],
        ],
      },
      { type: 'p', text: 'Low context recall: retrieve more or better (k, hybrid search, query rewriting). High recall but low context precision: rerank or cut k. Then check the answer metrics, since clean context does not guarantee a faithful answer.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Dividing by K instead of the number of useful passages.** That penalizes a short useful list for being short.',
          '**Reporting precision alone.** A list with one useful passage first scores 1 while missing two others.',
          '**Judging usefulness from the question alone.** On-topic passages pass.',
          '**Comparing context precision across different K.** State K and how verdicts were made.',
          '**Paying for judge calls you do not need.** With passage judgments, compute it in code.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Context precision averages precision@k over the ranks of useful passages: a useful passage first scores 1, second behind noise 0.5.',
          'Context recall is the share of reference claims the retrieved passages support.',
          'v2 beat v1 on both (0.95 / 0.95 against 0.85 / 0.817) with the same plain precision.',
          'At k = 5 the reranker had lower plain precision than BM25 but higher context precision: order.',
          'A judge that sees only the question counts on-topic passages as useful; use reference answers.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'cp-swap',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The useful passage second',
      task: 'Two passages are retrieved; only the second is useful. What is the context precision?',
      expected: 'A number between 0 and 1.',
      answer: 0.5,
      tolerance: 0.001,
      verify: async () => contextPrecision(['n', 'u'], U),
      hints: ['Precision@2 at the only useful rank.'],
      solution: { explanation: 'Precision@2 = 1 ÷ 2, and there is one useful passage: **0.5**.' },
    },
    {
      id: 'cp-unu',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Useful, not, useful',
      task: 'Three passages: useful, not useful, useful. What is the context precision (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.833,
      tolerance: 0.001,
      verify: async () => r3(contextPrecision(['u1', 'n', 'u2'], U)),
      hints: ['Precision@1 = 1, precision@3 = 2/3; average over the 2 useful ranks.'],
      solution: { explanation: '(1 + 2/3) ÷ 2 = **0.833**. Moving the irrelevant passage to the end would give 1.' },
    },
    {
      id: 'cp-g02',
      type: 'predict',
      difficulty: 'medium',
      title: 'Clean but incomplete',
      task: 'v1 retrieved the refunds FAQ and the shipping FAQ for "Can I return my bike three weeks after it was delivered?". What are its context precision and context recall?',
      expected: 'Both values.',
      verify: async () => {
        const r = await caseOf('v1', 'g02');
        return `Precision ${r.precision}, recall ${r.recall.covered} of ${r.recall.total}`;
      },
      options: [
        { text: 'Precision 1, recall 1 of 3', correct: true, why: 'The refunds FAQ is useful and first, but the returns window (two of the three reference claims) was never retrieved.' },
        { text: 'Precision 0, recall 0 of 3', why: 'The refunds FAQ supports the warranty claim of the reference.' },
        { text: 'Precision 0.5, recall 1 of 3', why: 'The useful passage is first, so precision@1 is 1.' },
      ],
      hints: ['Which reference claims does the refunds FAQ support?'],
      solution: { explanation: 'High precision, low recall, wrong answer. Precision alone would have called this list perfect.' },
    },
    {
      id: 'cp-judge',
      type: 'predict',
      difficulty: 'medium',
      title: 'The judge that sees only the question',
      task: 'v1 retrieved the charging page and the battery-care page for the battery-warranty question. Neither supports the reference answer. What context precision does the question-only judge give?',
      expected: 'The value.',
      verify: async () => {
        const r = judgedContextPrecision({ llm: (await setup()).llm, caseId: 'g07', retrieved: BOT_RUNS.v1.answers.g07.retrieved, withReference: false });
        return r.value === 1 ? '1: both pages share words with the question' : 'Not 1';
      },
      options: [
        { text: '1: both pages share words with the question', correct: true, why: 'They are about the Trail 500 battery, which is the topic, not the answer.' },
        { text: '0, like the reference claims', why: 'Without the reference it cannot tell topic from answer.' },
        { text: '0.5', why: 'It marks both pages useful.' },
      ],
      hints: ['What words do the question and the pages share?'],
      solution: { explanation: 'On-topic is not useful. A reference answer (or reference passages) keeps the judge honest.' },
    },
    {
      id: 'cp-design',
      type: 'design',
      difficulty: 'medium',
      title: 'What to fix',
      task: 'Your system has context precision 0.95 and context recall 0.6. Which change should you try first?',
      expected: 'One change.',
      options: [
        { text: 'Retrieve more or better: raise k, add hybrid search or query rewriting', correct: true, why: 'The passages it retrieves are good; it retrieves too few of the needed ones.' },
        { text: 'Add a reranker', why: 'A reranker reorders what was found; precision is already high.' },
        { text: 'Cut k to 1', why: 'That lowers recall further.' },
      ],
      hints: ['Which number is low?'],
      solution: { explanation: 'Low recall means missing facts; fix coverage, then watch precision as k grows.' },
    },
    {
      id: 'cp-fix-denominator',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Divided by the wrong count',
      task: '`cp(ids, useful)` should follow the Ragas definition. It divides by the number of retrieved passages instead of the number of useful ones, so [useful, not useful] scores 0.5. Fix it, keeping 0 for a list with nothing useful.',
      expected: '[useful, not] = 1; [not, useful] = 0.5; v2\u2019s mean over the golden set = 0.95.',
      starter: `function cp(ids, useful) {
  let hits = 0;
  let sum = 0;
  ids.forEach((id, i) => {
    if (useful.includes(id)) {
      hits += 1;
      sum += hits / (i + 1);
    }
  });
  return ids.length ? sum / ids.length : 0;
}

console.log(cp(['faq-cancel', 'faq-shipping'], ['faq-cancel']));
`,
      checkCode: `ai.checkEqual('useful first', cp(['faq-cancel', 'faq-shipping'], ['faq-cancel']), 1);
ai.checkEqual('useful second', cp(['faq-shipping', 'faq-cancel'], ['faq-cancel']), 0.5);
ai.checkEqual('nothing useful', cp(['city-lights'], ['faq-cancel']), 0);
const mean = ai.ragEval.answerable.reduce((s, c) => s + cp(ai.golden.runs.v2.answers[c.id].retrieved, ai.usefulFor(c.id)), 0) / ai.ragEval.answerable.length;
ai.checkClose('v2 mean', mean, 0.95, 1e-9);`,
      hints: ['Divide by `hits`, the number of useful passages seen.'],
      solution: {
        code: `function cp(ids, useful) {
  let hits = 0;
  let sum = 0;
  ids.forEach((id, i) => {
    if (useful.includes(id)) {
      hits += 1;
      sum += hits / (i + 1);
    }
  });
  return hits ? sum / hits : 0;
}

console.log(cp(['faq-cancel', 'faq-shipping'], ['faq-cancel']));
`,
        explanation: 'Dividing by the list length mixes plain precision into the score and punishes lists for extra slots; Ragas divides by the useful passages found (with a tiny constant to avoid dividing by zero).',
      },
    },
    {
      id: 'cp-build-recall',
      type: 'build',
      difficulty: 'hard',
      title: 'Context recall from reference claims',
      task: 'Write `recallOf(caseId, retrieved)` returning the share of `ai.ragEval.referenceClaims[caseId]` that have at least one of their `sources` in `retrieved`. Then compute v1\u2019s mean over the 20 answerable cases (3 decimals).',
      expected: 'v1 bike question 1/3, v2 bike question 1, v1 mean 0.817.',
      starter: `function recallOf(caseId, retrieved) {
  return 1;
}

const v1 = ai.ragEval.answerable.map((c) => recallOf(c.id, ai.golden.runs.v1.answers[c.id].retrieved));
console.log(Math.round((v1.reduce((s, x) => s + x, 0) / v1.length) * 1000) / 1000);
`,
      checkCode: `ai.checkClose('v1 bike question', recallOf('g02', ai.golden.runs.v1.answers.g02.retrieved), 1 / 3, 1e-9);
ai.checkEqual('v2 bike question', recallOf('g02', ai.golden.runs.v2.answers.g02.retrieved), 1);
const xs = ai.ragEval.answerable.map((c) => recallOf(c.id, ai.golden.runs.v1.answers[c.id].retrieved));
ai.checkEqual('v1 mean', Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 1000) / 1000, 0.817);
ai.checkEqual('agrees with the engine', recallOf('g07', ['trail-warranty']), ai.contextRecall('g07', ['trail-warranty']).value);`,
      hints: ['For each claim: `claim.sources.some((s) => retrieved.includes(s))`.', 'Covered claims ÷ all claims.'],
      solution: {
        code: `function recallOf(caseId, retrieved) {
  const claims = ai.ragEval.referenceClaims[caseId];
  return claims.filter((cl) => cl.sources.some((s) => retrieved.includes(s))).length / claims.length;
}

const v1 = ai.ragEval.answerable.map((c) => recallOf(c.id, ai.golden.runs.v1.answers[c.id].retrieved));
console.log(Math.round((v1.reduce((s, x) => s + x, 0) / v1.length) * 1000) / 1000);
`,
        explanation: 'With claims marked by source this is exact and free. Ragas asks a model to attribute each claim, which also works where nobody marked sources, at one call per question.',
      },
    },
  ],

  quiz: [
    {
      question: 'Two retrieved passages; only the first is useful. Context precision?',
      options: [
        { text: '1', correct: true, explain: 'Precision@1 at the only useful rank.' },
        { text: '0.5', explain: 'That is plain precision, or the score with the order swapped.' },
        { text: '0', explain: 'One passage is useful.' },
      ],
    },
    {
      question: 'What does context recall need that recall@k does not?',
      options: [
        { text: 'A reference answer split into claims (instead of passage judgments)', correct: true, explain: 'Each claim must be supported by some retrieved passage.' },
        { text: 'A ranked list', explain: 'Both work on retrieved passages; recall ignores order either way.' },
        { text: 'Embeddings', explain: 'Neither needs them.' },
      ],
    },
    {
      question: 'At k = 5 the reranker had lower plain precision than BM25 but higher context precision. Why?',
      options: [
        { text: 'It puts its useful passages first', correct: true, explain: 'Context precision rewards order.' },
        { text: 'It retrieves more useful passages', explain: 'Fewer, on average.' },
        { text: 'Context precision ignores irrelevant passages', explain: 'Irrelevant passages before a useful one lower it.' },
      ],
    },
    {
      question: 'Why is a judge that sees only the question risky for context precision?',
      options: [
        { text: 'It counts on-topic passages that do not answer the question as useful', correct: true, explain: 'The battery pages scored useful for the warranty question.' },
        { text: 'It is always too strict', explain: 'This one is too lenient.' },
        { text: 'It needs a reference answer', explain: 'That is the other judge.' },
      ],
    },
  ],

  checks: [
    {
      id: 'top5',
      compute: async () => {
        const b = await report('bm25-5');
        const r = await report('rerank-5');
        return [b.plain, r.plain, b.precision, r.precision, b.recall, r.recall];
      },
      expected: [0.316, 0.24, 0.697, 0.871, 0.867, 0.983],
    },
    {
      id: 'g05',
      compute: async () => {
        const r = await caseOf('v2', 'g05');
        return [r.retrieved, r.precision, r.plain, contextPrecision([...r.retrieved].reverse(), (id) => id === 'faq-cancel')];
      },
      expected: [['faq-cancel', 'faq-shipping'], 1, 0.5, 0.5],
    },
    {
      id: 'versions',
      compute: async () => {
        const a = await report('v1');
        const b = await report('v2');
        return [a.precision, b.precision, a.plain, b.plain, a.recall, b.recall, a.rows.filter((x) => x.precision === 0).map((x) => x.id), b.rows.filter((x) => x.precision === 0).map((x) => x.id)];
      },
      expected: [0.85, 0.95, 0.825, 0.825, 0.817, 0.95, ['g07', 'g23', 'g24'], ['g17']],
    },
    {
      id: 'g02',
      compute: async () => {
        const r = await caseOf('v1', 'g02');
        return [r.retrieved, r.precision, r.recall.covered, r.recall.total, contextRecall('g02', BOT_RUNS.v2.answers.g02.retrieved).value];
      },
      expected: [['faq-refunds', 'faq-shipping'], 1, 1, 3, 1],
    },
    {
      id: 'judges',
      compute: async () => {
        const v1r = await report('v1', 'judge-ref');
        const v1q = await report('v1', 'judge-question');
        const v2r = await report('v2', 'judge-ref');
        const rq = await report('rerank-5', 'judge-question');
        const rejected = v1r.rows.flatMap((x) => x.atK.filter((a) => a.truth && !a.useful).map((a) => `${x.id}:${a.id}`));
        const g07 = v1q.rows.find((x) => x.id === 'g07');
        return [v1r.usage.calls, v2r.usage.calls, rq.usage.calls, v1r.precision, rejected, g07.precision, rq.plain];
      },
      expected: [22, 30, 100, 0.75, ['g02:faq-refunds', 'g22:faq-returns'], 1, 0.43],
    },
    { id: 'ragas-example', compute: () => [contextPrecision(['a', 'b'], (id) => id === 'a'), contextPrecision(['b', 'a'], (id) => id === 'a'), r3(contextPrecision(['u1', 'n', 'u2'], U))], expected: [1, 0.5, 0.833] },
  ],
};
