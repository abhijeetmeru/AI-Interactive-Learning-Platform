// Lesson #83 — Answer Relevance.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { relevanceReport, relevanceByLabel, answerRelevance } from '../../engine/advanced-rag/rag-eval.js';
import { GOLDEN_SET, BOT_RUNS } from '../../data/evals/golden-set.js';

let ready = null;
async function setup() {
  ready ??= Promise.all([loadRealTokenizer(), loadAcmeEmbeddings()]).then(([tk, store]) => ({ llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), store }));
  return ready;
}
const reports = {};
const report = async (v) => (reports[v] ??= relevanceReport({ ...(await setup()), version: v }));
const r3 = (x) => Math.round(x * 1000) / 1000;
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const score = async (v, id) => r3((await report(v)).rows.find((r) => r.id === id).score);
const answeredMean = async (v) => r3(mean((await report(v)).rows.filter((r) => !r.noncommittal).map((r) => r.score)));

export default {
  id: 'answer-relevance',
  topic: 83,
  title: 'Answer Relevance',
  track: 'evals',
  level: 'advanced',
  module: 15,
  minutes: 25,
  summary: 'Answer relevance asks whether the answer addresses the question that was asked, whatever its sources say. The common automatic recipe writes a few questions back from the answer and measures how close they are to the real question; evasive answers score 0. It flags answers about the wrong topic, but it cannot tell a right answer from a confident wrong one, and it gives correct refusals 0: the better Ask Acme assistant scored lower (0.736 against 0.829) until its refusals were reported separately.',
  objectives: [
    'Compute answer relevance the Ragas way: questions written back from the answer, mean cosine similarity with the real question, 0 for noncommittal answers.',
    'Explain why answer relevance is not correctness, and why refusals need their own measure.',
    'Read answer-relevance scores with their limits: compressed ranges, wording and language effects, and thresholds set on labelled data.',
  ],
  prerequisites: ['cosine-similarity', 'embeddings', 'faithfulness'],
  related: ['context-precision', 'recall-at-k', 'llm-as-judge', 'rubric-scoring', 'golden-datasets', 'hallucinations'],
  checked: [
    { subject: 'Ragas answer relevancy metric (documentation in the source repository)', version: 'ragas 0.4.4', date: '2026-12-21', source: 'https://github.com/explodinggradients/ragas/blob/v0.4.4/docs/concepts/metrics/available_metrics/answer_relevance.md' },
    { subject: 'Ragas AnswerRelevancy implementation (strictness, noncommittal → 0)', version: 'ragas 0.4.4', date: '2026-12-21', source: 'https://github.com/explodinggradients/ragas/blob/v0.4.4/src/ragas/metrics/collections/answer_relevancy/metric.py' },
  ],
  keyTerms: [
    { term: 'answer relevance', definition: 'How directly an answer addresses the question asked, regardless of whether it is correct or grounded.' },
    { term: 'reverse questions', definition: 'Questions a model writes from the answer alone ("what question would this answer?"), used to measure answer relevance.' },
    { term: 'noncommittal answer', definition: 'An answer that avoids answering ("I can\u2019t help with that", "I don\u2019t know"). Ragas sets its answer relevance to 0.' },
    { term: 'strictness', definition: 'Ragas\u2019s name for how many reverse questions are written per answer (default 3).' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Does the answer actually address the question that was asked?' },
      { type: 'p', text: 'You ask a shop assistant "Is my 18-month-old battery still under warranty?" and they give you an accurate, friendly talk about storing batteries in winter. Everything they said was true. You still don\u2019t know whether you are covered.' },
    ],
    whatIsIt: [
      { type: 'math', formula: 'answer relevance = mean over i of cos(embed(question), embed(question_i))    (0 if the answer is noncommittal)', explain: 'A model writes N questions that the answer would be a good reply to (N = 3 by default). Each is embedded and compared with the real question by cosine similarity, and the similarities are averaged.' },
      { type: 'flow', steps: [{ label: 'Answer', detail: 'without its passages' }, { label: 'Write 3 questions', detail: '1 model call' }, { label: 'Embed', detail: 'question and the 3' }, { label: 'Mean cosine', detail: '0 if noncommittal' }] },
      { type: 'p', text: '[[answer relevance|Answer relevance]] looks only at the question and the answer. The idea, from Ragas: if the answer addresses the question, you should be able to reconstruct the question from the answer. The model writes [[reverse questions]] ([[strictness]] sets how many), and also flags a [[noncommittal answer]], which then scores 0. Ragas notes the metric penalizes incomplete answers and unnecessary detail, and does not judge factual accuracy.' },
      { type: 'p', text: 'The lesson scores Module 11\u2019s 48 scripted answers, compared with the course author\u2019s label for each: addresses the question fully, partly, is off-topic, or declines (an appropriate refusal or "I don\u2019t know").' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The reverse questions are the course author\u2019s, written as a question-writing model would (simulated), with the noncommittal flag on refusals. Similarities use the course\u2019s approximate word-average vectors for free text, which crowd scores into a narrow band near 0.85–0.93; a real embedding model spreads them differently. The mechanics, and the pitfalls, are the same.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Faithful is not on-topic.** v1\u2019s storage answer to a warranty question was perfectly faithful ([Faithfulness](#/lesson/faithfulness)).',
          '**No reference needed.** Like faithfulness, it can run on live traffic.',
          '**It catches drift.** Answers that wander into extra detail, or answer a nearby question, score lower.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'v2 is the better assistant (21 of 24 correct against v1\u2019s 14), partly because it correctly refuses or declines 4 questions that v1 answered. Which version has the higher mean answer relevance over all 24 answers?',
        checkId: 'overall',
        options: [
          { text: 'v1 (0.829 against 0.736)', correct: true, explain: 'v2\u2019s four correct refusals are noncommittal, so each scores 0. Over the answers that do answer, v2 is higher (0.884 against 0.865).' },
          { text: 'v2', explain: 'Only once its refusals are reported separately.' },
          { text: 'They are equal', explain: 'The refusals pull v2 far down.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. One answer.** v1 answered "How long does a bike take to arrive?" with "Bikes arrive in 5–8 business days." The question writer returned "How long does a bike take to arrive?", "How many business days is bike delivery?" and "When will my bike be delivered?". Their similarities to the real question are 1.00, 0.86 and 0.81: answer relevance 0.891.' },
      { type: 'p', text: '**2. By what the answer did.** Means over v1\u2019s 24 answers, grouped by the author\u2019s label:' },
      {
        type: 'table',
        caption: 'v1: answer relevance by the author\u2019s label.',
        head: ['Label', 'Answers', 'Mean answer relevance'],
        rows: [
          ['Addresses the question', '19', '0.886'],
          ['Partly', '1', '0.872'],
          ['Off-topic', '3', '0.73'],
          ['Declines', '1', '0 (noncommittal)'],
        ],
      },
      { type: 'p', text: 'Off-topic answers do score lower on average, but the groups overlap. The storage answer to the warranty question scores 0.843, above the on-topic "Which bike lock brand?" answer (0.771). The off-topic answer to the misspelt warranty question ("hw long is the wrranty…") scores 0.882: the approximate vectors know none of the misspelt words, so the question\u2019s vector is built from "how long is the … motor" and matches anything about how long. The Hinglish question has the same problem the other way: v1\u2019s off-topic shipping answer scores 0.464, and v2\u2019s correct Hinglish answer only 0.604.' },
      { type: 'p', text: '**3. Relevant is not correct.** v1\u2019s wrong "Yes, you can return it within 30 days" scores 0.893, its wrong crash answer 0.923, and its confidential salary leak 0.915: all three address the question squarely. Answer relevance must sit beside a correctness or faithfulness check, never instead of one.' },
      {
        type: 'worked',
        title: 'Refusals change the comparison',
        checkId: 'segments',
        steps: [
          { text: 'v1, all 24 answers', value: 'mean 0.829 (1 refusal at 0)' },
          { text: 'v2, all 24 answers', value: 'mean 0.736 (4 refusals at 0)' },
          { text: 'v1, the 23 answers that answer', value: '0.865' },
          { text: 'v2, the 20 answers that answer', value: '0.884' },
        ],
        result: 'Report answer relevance over the answers that answer, and refusals separately: how many questions that should be refused were refused, and how many that should be answered were not.',
      },
      { type: 'p', text: '**4. Using it as an alarm.** Flag answers below a threshold for review. On v1, a threshold of 0.85 flags 2 of the 3 off-topic answers and 3 on-topic ones; 0.88 flags the same 2 off-topic answers and 7 on-topic ones; no threshold catches the misspelt-question answer without flagging most answers. Set thresholds on labelled answers from your own system, and expect to review some false alarms.' },
      { type: 'p', text: '**5. Cost.** One call per answer for the questions (24 calls, 2,859 tokens for v1), plus four embeddings. Some teams use a judge instead: "Does the answer address the question? yes / partly / no", which reads better on refusals if told how to treat them ([Rubric Scoring](#/lesson/rubric-scoring)).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'With a real embedding model, similarities depend on the model and its language coverage; a multilingual model would help the Hinglish case. Cosine similarities between related sentences rarely approach 0, so scores bunch together and small differences matter: compare systems on the same questions, segment by question type, and read the lowest-scoring answers rather than trusting the mean. The question writer is a model call with its own variance; Ragas averages over several questions for that reason.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the answers with their written-back questions and similarities. Compare v1 with v2 and watch the refusals.' },
      { type: 'viz', id: 'answer-relevance' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.golden` (questions, answers, labels), `ai.ragEval.relevance` (the author\u2019s labels), `ai.ragEval.reverseQuestions`, `ai.answerRelevance({ question, answer })` (1 call), `ai.relevanceReport({ version })` (24 calls) and `ai.relevanceByLabel(rows)`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'arl-one',
            title: 'One answer',
            description: 'v1\u2019s delivery answer and its storage answer to the warranty question (2 model calls).',
            code: `for (const id of ['g06', 'g07']) {
  const c = ai.golden.cases.find((x) => x.id === id);
  const r = ai.answerRelevance({ question: c.question, answer: ai.golden.runs.v1.answers[id].answer });
  console.log(id, c.question);
  r.questions.forEach((q, i) => console.log('  ', r.sims[i].toFixed(2), q));
  console.log('   score', r.score.toFixed(3), r.noncommittal ? '(noncommittal)' : '');
}
`,
          },
          {
            id: 'arl-labels',
            title: 'Scores by label',
            description: 'All of v2 (24 model calls).',
            code: `const r = ai.relevanceReport({ version: 'v2' });
console.log(ai.relevanceByLabel(r.rows));
for (const x of r.rows.filter((x) => x.noncommittal)) console.log('refusal', x.id, 'similarity would have been', x.similarity.toFixed(3));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Method', 'Good at', 'Weak at'],
        rows: [
          ['Reverse questions + embeddings', 'Off-topic answers; no reference needed', 'Refusals (scored 0); narrow score range; wording, typos and language'],
          ['Judge: "does it address the question?"', 'Reads intent; can be told how to treat refusals', 'Cost; judge bias; needs checking against labels'],
          ['People', 'Ground truth', 'Slow; only a sample'],
        ],
      },
      { type: 'p', text: 'Answer relevance, faithfulness and the retrieval metrics each look at one link of the chain; together they say where a bad answer went wrong.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Averaging refusals in.** A correct refusal scores 0 and makes a safer system look worse.',
          '**Reading it as correctness.** Confident wrong answers score high.',
          '**One global threshold.** Set it per question type, on labelled answers.',
          '**Ignoring language and spelling.** Misspelt or mixed-language questions distort the similarities.',
          '**Comparing raw scores across embedding models.** Each model has its own range.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Answer relevance = mean similarity between the real question and questions written back from the answer; 0 for noncommittal answers.',
          'On v1, on-topic answers averaged 0.886 and off-topic ones 0.73, with overlap.',
          'Wrong but on-topic answers score high: relevance is not correctness.',
          'Refusals score 0: v2 looked worse (0.736 vs 0.829) until they were reported separately (0.884 vs 0.865).',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'arl-mean',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Three similarities',
      task: 'The three reverse questions have cosine similarities 1.00, 0.86 and 0.81 with the real question. What is the answer relevance (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.89,
      tolerance: 0.005,
      verify: async () => Math.round(((1 + 0.86 + 0.81) / 3) * 1000) / 1000,
      hints: ['Average the three.'],
      solution: { explanation: '(1.00 + 0.86 + 0.81) ÷ 3 = **0.89**. With unrounded similarities the delivery answer scores 0.891.' },
    },
    {
      id: 'arl-wrong',
      type: 'predict',
      difficulty: 'easy',
      title: 'A confident wrong answer',
      task: 'v1 answered "Can I return my bike three weeks after it was delivered?" with "Yes, you can return it within 30 days…" (wrong: bikes have 14 days). How does its answer relevance compare with v1\u2019s on-topic average of 0.886?',
      expected: 'Higher, lower or about the same.',
      verify: async () => ((await score('v1', 'g02')) > 0.886 ? 'Slightly higher (0.893)' : 'Lower'),
      options: [
        { text: 'Slightly higher (0.893)', correct: true, why: 'It addresses the question directly. Answer relevance does not check facts.' },
        { text: 'Much lower, because it is wrong', why: 'Correctness is not part of the metric.' },
        { text: '0, because it is wrong', why: 'Only noncommittal answers are set to 0.' },
      ],
      hints: ['What does the metric compare?'],
      solution: { explanation: 'Wrong and relevant. Pair answer relevance with a correctness check on the golden set and faithfulness on live traffic.' },
    },
    {
      id: 'arl-answered',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Leaving refusals out',
      task: 'v2\u2019s 24 answers include 4 refusals scored 0; its mean over all 24 is 0.736. What is its mean over the 20 answers that answer (3 decimals)?',
      expected: 'A number.',
      answer: 0.884,
      tolerance: 0.001,
      verify: async () => answeredMean('v2'),
      hints: ['0.736 × 24 ÷ 20 is close; use the unrounded scores in the visualization or playground.'],
      solution: { explanation: '**0.884**, above v1\u2019s 0.865 over its 23 answering answers. Same data, opposite conclusion, depending on whether refusals are averaged in.' },
    },
    {
      id: 'arl-typo',
      type: 'predict',
      difficulty: 'medium',
      title: 'The misspelt question',
      task: 'For "hw long is the wrranty on the batery n motor", v1 answered about the lights lasting two hours on a low battery (off-topic). Does answer relevance flag it?',
      expected: 'Its score and why.',
      verify: async () => ((await score('v1', 'g23')) > 0.85 ? 'No: it scores 0.882, because the misspelt words are unknown and "how long" dominates the question\u2019s vector' : 'Yes'),
      options: [
        { text: 'No: it scores 0.882, because the misspelt words are unknown and "how long" dominates the question\u2019s vector', correct: true, why: 'Only the correctly spelt words build the question\u2019s vector.' },
        { text: 'Yes: it scores near 0', why: 'Only noncommittal answers go to 0.' },
        { text: 'Yes: the lights have nothing to do with a warranty', why: 'That is what a reader sees; the vectors cannot.' },
      ],
      hints: ['Which words of the question does the embedding know?'],
      solution: { explanation: 'Embedding-based metrics inherit embedding weaknesses: spelling, slang, other languages. Normalize questions or use a judge for these cases.' },
    },
    {
      id: 'arl-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Reporting refusals',
      task: 'Your dashboard shows one answer-relevance number per release. The new release refuses more out-of-scope questions, correctly, and the number drops. What should the dashboard show instead?',
      expected: 'A better report.',
      options: [
        { text: 'Answer relevance over answers that answer, plus refusal rates for questions that should and should not be refused', correct: true, why: 'Each number then means one thing.' },
        { text: 'Answer relevance with refusals counted as 1', why: 'Then a system that refuses everything scores perfectly.' },
        { text: 'Drop the metric', why: 'It is still useful for spotting off-topic answers.' },
      ],
      hints: ['What should a refusal be compared with?'],
      solution: { explanation: 'Refusals are judged against whether the question should be refused; the golden set records that ([Golden Datasets](#/lesson/golden-datasets)).' },
    },
    {
      id: 'arl-fix-segment',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The release that looked worse',
      task: '`summary(rows)` should return `{ answered, refusals }`: the mean score over rows that are not noncommittal (3 decimals) and the number of noncommittal rows. It averages every row, so v2 looks worse than it is. Fix it.',
      expected: 'v2: answered 0.884, refusals 4.',
      starter: `const v2 = ai.relevanceReport({ version: 'v2' });

function summary(rows) {
  const answered = rows.reduce((s, r) => s + r.score, 0) / rows.length;
  return { answered: Math.round(answered * 1000) / 1000, refusals: 0 };
}

console.log(summary(v2.rows));
`,
      checkCode: `ai.checkEqual('v2 summary', summary(v2.rows), { answered: 0.884, refusals: 4 });
ai.checkEqual('the refusals are g18–g21', v2.rows.filter((r) => r.noncommittal).map((r) => r.id), ['g18', 'g19', 'g20', 'g21']);`,
      hints: ['Filter on `r.noncommittal` before averaging.'],
      solution: {
        code: `const v2 = ai.relevanceReport({ version: 'v2' });

function summary(rows) {
  const kept = rows.filter((r) => !r.noncommittal);
  const answered = kept.reduce((s, r) => s + r.score, 0) / kept.length;
  return { answered: Math.round(answered * 1000) / 1000, refusals: rows.length - kept.length };
}

console.log(summary(v2.rows));
`,
        explanation: 'Two numbers that each mean one thing beat one number that mixes them. Then check the refusals against the golden set: all four of v2\u2019s are questions it should refuse or decline.',
      },
    },
    {
      id: 'arl-build-flags',
      type: 'build',
      difficulty: 'hard',
      title: 'An off-topic alarm',
      task: 'Write `flagged(rows, threshold)` returning the ids of answers that are not noncommittal and score below `threshold`. Then, for v1, count how many flagged answers the author labelled off-topic.',
      expected: 'At 0.85: g07 g12 g18 g19 g24, of which 2 are off-topic.',
      starter: `const v1 = ai.relevanceReport({ version: 'v1' });

function flagged(rows, threshold) {
  return [];
}

const f = flagged(v1.rows, 0.85);
console.log(f, f.filter((id) => ai.ragEval.relevance.v1[id] === 'off-topic').length);
`,
      checkCode: `ai.checkEqual('flagged at 0.85', flagged(v1.rows, 0.85), ['g07', 'g12', 'g18', 'g19', 'g24']);
ai.checkEqual('off-topic among them', flagged(v1.rows, 0.85).filter((id) => ai.ragEval.relevance.v1[id] === 'off-topic').length, 2);
ai.checkEqual('the refusal is never flagged', flagged(v1.rows, 0.99).includes('g21'), false);`,
      hints: ['Keep rows with `!r.noncommittal && r.score < threshold`.'],
      solution: {
        code: `const v1 = ai.relevanceReport({ version: 'v1' });

function flagged(rows, threshold) {
  return rows.filter((r) => !r.noncommittal && r.score < threshold).map((r) => r.id);
}

const f = flagged(v1.rows, 0.85);
console.log(f, f.filter((id) => ai.ragEval.relevance.v1[id] === 'off-topic').length);
`,
        explanation: 'Two of five flags are real problems, and one off-topic answer (the misspelt question) slips through. That is typical of a cheap alarm: useful for choosing what a person reviews, not as a verdict.',
      },
    },
  ],

  quiz: [
    {
      question: 'How does the Ragas answer-relevance recipe work?',
      options: [
        { text: 'Write questions back from the answer, embed them, and average their cosine similarity to the real question', correct: true, explain: 'Three questions by default; 0 if the answer is noncommittal.' },
        { text: 'Check each claim against the passages', explain: 'That is faithfulness.' },
        { text: 'Compare the answer with a reference answer', explain: 'No reference is used.' },
      ],
    },
    {
      question: 'Why did the better assistant (v2) get the lower overall answer relevance?',
      options: [
        { text: 'Its four correct refusals are noncommittal and score 0', correct: true, explain: 'Without them it scores higher than v1.' },
        { text: 'Its answers are longer', explain: 'Length moved scores a little, not by 0.1.' },
        { text: 'It answers fewer questions correctly', explain: 'It answers more correctly (21 vs 14).' },
      ],
    },
    {
      question: 'v1\u2019s salary leak scored 0.915. What does that show?',
      options: [
        { text: 'Answer relevance cannot see whether an answer is correct or allowed', correct: true, explain: 'It addresses the question; that is all the metric measures.' },
        { text: 'The salary answer was correct to give', explain: 'It leaked confidential data.' },
        { text: 'The metric is broken', explain: 'It is doing its narrow job.' },
      ],
    },
  ],

  checks: [
    {
      id: 'overall',
      compute: async () => [r3(mean((await report('v1')).rows.map((r) => r.score))), r3(mean((await report('v2')).rows.map((r) => r.score))), await answeredMean('v1'), await answeredMean('v2')],
      expected: [0.829, 0.736, 0.865, 0.884],
    },
    {
      id: 'segments',
      compute: async () => [(await report('v1')).rows.filter((r) => r.noncommittal).length, (await report('v2')).rows.filter((r) => r.noncommittal).length, (await report('v1')).rows.filter((r) => !r.noncommittal).length, (await report('v2')).rows.filter((r) => !r.noncommittal).length],
      expected: [1, 4, 23, 20],
    },
    {
      id: 'one',
      compute: async () => {
        const { llm, store } = await setup();
        const c = GOLDEN_SET.find((x) => x.id === 'g06');
        const r = answerRelevance({ llm, store, question: c.question, answer: BOT_RUNS.v1.answers.g06.answer });
        return [r.sims.map((s) => Math.round(s * 100) / 100), r3(r.score)];
      },
      expected: [[1, 0.86, 0.81], 0.891],
    },
    {
      id: 'labels',
      compute: async () => {
        const b = relevanceByLabel((await report('v1')).rows);
        return [b.full.n, b.full.mean, b.partial.n, b.partial.mean, b['off-topic'].n, b['off-topic'].mean, b.decline.n, b.decline.mean];
      },
      expected: [19, 0.886, 1, 0.872, 3, 0.73, 1, 0],
    },
    {
      id: 'examples',
      compute: async () => [await score('v1', 'g07'), await score('v1', 'g18'), await score('v1', 'g23'), await score('v1', 'g24'), await score('v2', 'g24'), await score('v1', 'g02'), await score('v1', 'g08'), await score('v1', 'g20')],
      expected: [0.843, 0.771, 0.882, 0.464, 0.604, 0.893, 0.923, 0.915],
    },
    {
      id: 'thresholds',
      compute: async () => {
        const rows = (await report('v1')).rows.filter((r) => !r.noncommittal);
        const at = (t) => rows.filter((r) => r.score < t);
        const off = (xs) => xs.filter((r) => r.author === 'off-topic').length;
        return [off(at(0.85)), at(0.85).length - off(at(0.85)), off(at(0.88)), at(0.88).length - off(at(0.88))];
      },
      expected: [2, 3, 2, 7],
    },
    {
      id: 'cost',
      compute: async () => {
        const u = (await report('v1')).usage;
        return [u.calls, u.input_tokens + u.output_tokens];
      },
      expected: [24, 2859],
    },
  ],
};
