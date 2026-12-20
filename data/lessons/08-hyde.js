// Lesson #37 — HyDE (Hypothetical Document Embeddings).

import { loadBetterRetrieval, evaluateRuns } from '../../engine/search/better-retrieval.js';
import { hydeVector, HYDE_INSTRUCTION } from '../../engine/search/hyde.js';
import { tokenizeNoStopwords } from '../../engine/search/bm25.js';
import { cosineSimilarity } from '../../engine/math/vector.js';
import { HYDE_DRAFTS } from '../../data/acme/query-examples.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { recallAtK } from '../../engine/evals/retrieval-metrics.js';
import { createAI } from '../../playground/ai-lib.js';

const ENG = 'What do engineers earn?';
const MONEY = 'How do I get my money back?';
const BATTERY = 'The battery will not charge';
const INTERNS = 'How many leave days do interns get?';
const ids = (list) => list.map((r) => r.id);
const CASES = JUDGMENTS.map((j) => ({ query: j.query, relevant: j.relevant }));
const idx = (q) => JUDGMENTS.findIndex((j) => j.query === q);

/** Every retriever compared in this lesson over the ten judged questions. */
async function hydeRuns() {
  const { s, approx } = await loadBetterRetrieval();
  const near = (v) => ids(s.store.nearest(v, { k: 10 }));
  const kw = (q) => ids(s.keyword(q, 10));
  return {
    vecReal: evaluateRuns(CASES, (q) => ids(s.vector(q, 10))),
    vecQ: evaluateRuns(CASES, (q) => near(approx(q))),
    vecDraft: evaluateRuns(CASES, (q) => near(approx(HYDE_DRAFTS[q]))),
    vecMean: evaluateRuns(CASES, (q) => near(hydeVector(approx(q), [approx(HYDE_DRAFTS[q])]))),
    kwQ: evaluateRuns(CASES, kw),
    kwDraft: evaluateRuns(CASES, (q) => kw(HYDE_DRAFTS[q])),
    kwBoth: evaluateRuns(CASES, (q) => kw(`${q} ${HYDE_DRAFTS[q]}`)),
    kw,
  };
}

export default {
  id: 'hyde',
  topic: 37,
  title: 'HyDE',
  track: 'rag',
  level: 'intermediate',
  module: 8,
  minutes: 35,
  summary: 'HyDE (Hypothetical Document Embeddings) asks a language model to write a pretend answer and searches with that instead of the short question, because an answer looks more like the passages you want. The pretend answer may be wrong; only its wording is used. It costs a model call per search and can drift, so measure it.',
  checked: [
    { subject: 'HyDE paper: Gao, Ma, Lin, Callan, "Precise Zero-Shot Dense Retrieval without Relevance Labels" (ACL 2023)', version: 'arXiv 2212.10496 v1 (20 Dec 2022)', date: '2026-12-20', source: 'https://arxiv.org/abs/2212.10496' },
  ],
  objectives: [
    'Explain why a pretend answer can find passages a short question misses, even when the pretend answer\u2019s facts are wrong.',
    'Build the HyDE query vector (the paper averages the question with the pretend answers) and the keyword variant (question + pretend answer as one query).',
    'Weigh HyDE\u2019s cost and its drift risk, and measure it honestly against the plain question.',
  ],
  prerequisites: ['embeddings', 'query-rewriting'],
  related: ['hallucinations', 'vector-databases', 'bm25'],
  keyTerms: [
    { term: 'HyDE', definition: 'Hypothetical Document Embeddings: a language model writes a pretend answer to the question; the pretend answer (often averaged with the question) is embedded and used to search for real passages.' },
    { term: 'pretend answer', definition: 'The model\u2019s guess at what an answering passage would say, written without seeing your documents. Also called a hypothetical document. Its facts may be false.' },
    { term: 'query-document gap', definition: 'Questions and the passages that answer them look different: short versus long, questions versus statements, everyday words versus the documents\u2019 own terms.' },
    { term: 'drift', definition: 'When the pretend answer wanders off the question (talking about chargers when the passage is about storage), pulling the search towards the wrong passages.' },
    { term: 'approximate vector', definition: 'In this course, a vector for text that was not precomputed: the average of the vectors of its known words. Much cruder than a real embedding model.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'The model first writes a pretend answer, then searches for real passages similar to that answer.' },
      { type: 'p', text: 'Asking a shop assistant "do you have the thing for squeaky brakes?" might get a shrug. Describe the product instead: "a cleaning spray for disc rotors, the alcohol kind" and they walk you to the right shelf. Your description might be slightly off, but it *sounds like* the label on the shelf. [[HyDE]] does that: describe the answer, then look for real text that sounds like it.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'HyDE was designed for embeddings, and this offline course cannot run an embedding model on new text. So the lesson shows two things honestly: HyDE with the course\u2019s crude approximate vectors (which barely changes anything here), and the same idea with keyword search, which the course can measure exactly.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'HyDE stands for Hypothetical Document Embeddings. It comes from a 2022 paper by Gao, Ma, Lin and Callan. Their recipe:' },
      {
        type: 'flow',
        steps: [
          { label: 'Question', detail: '"What do engineers earn?"' },
          { label: 'Model writes a pretend answer', detail: 'without seeing your documents' },
          { label: 'Embed the pretend answer', detail: '(the paper averages it with the question)' },
          { label: 'Search real passages', detail: 'nearest to that vector' },
          { label: 'Answer from the real passages', detail: 'the pretend answer is thrown away' },
        ],
      },
      { type: 'p', text: 'The paper\u2019s abstract says plainly that the generated document "may contain false details". That is fine for HyDE: the [[pretend answer]] is used only to *find* passages. The answer the user sees is written from the real passages that come back.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The pretend answers in this lesson are scripted: the course author wrote what a general-purpose model would likely say about each of the ten judged Acme questions without knowing Acme. Several facts in them are wrong for Acme on purpose.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'A question and its answer often share surprisingly few words. That is the [[query-document gap]]:' },
      {
        type: 'list',
        items: [
          '**Different words.** "What do engineers earn?" leaves the search words `engineers` and `earn`. The salary passage says "Engineer", "salary" and "bands". With no stemming, keyword search finds **0** passages containing "engineers".',
          '**Different shape.** A question is a few words; a passage is several statements. In meaning space they need not sit close together.',
          '**No examples to learn from.** The paper\u2019s goal was "zero-shot" retrieval: good search with no labelled question-passage pairs to train on. A language model already knows what answers usually look like.',
        ],
      },
      { type: 'p', text: 'The pretend answer for the engineers question reads: "Engineer salaries depend on level and location. A junior engineer earns less than a senior engineer, and pay is usually set in salary bands that are reviewed every year." It shares **6** search words with the salary passage: engineer, junior, senior, salary, bands and year.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The pretend answer for "How do I get my money back?" says refunds take "5 to 10 business days". Acme\u2019s FAQ says 7. If you use HyDE, will the user be told 5 to 10 days?',
        checkId: 'draft-wrong-fact',
        options: [
          { text: 'No: the pretend answer only steers the search; the reply is written from the passages found', correct: true, explain: 'The pretend answer is discarded after retrieval. Here it found the refunds FAQ first, which says 7 business days.' },
          { text: 'Yes: HyDE answers with the pretend answer', explain: 'That would be answering from the model\u2019s memory, which is what retrieval is meant to avoid.' },
          { text: 'Yes, unless the search finds nothing', explain: 'Even then the pretend answer is not shown; the app should say it found nothing.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Step 1, the pretend answer.** One model call with an instruction like this one (used by the course\u2019s Mock LLM):' },
      { type: 'code', lang: 'text', code: `system: ${HYDE_INSTRUCTION}\nuser:   What do engineers earn?`, notes: [{ line: 1, text: '"Do not say that you are unsure": a hedge ("I don\u2019t know your company\u2019s pay") is useless for search. You want answer-shaped text.' }] },
      { type: 'p', text: '**Step 2, the vector.** The paper samples several pretend answers and averages their embeddings *together with the question\u2019s own embedding*, giving the question equal weight. With N pretend answers:' },
      { type: 'math', formula: 'v = normalize( (embed(question) + embed(draft₁) + … + embed(draft_N)) / (N + 1) )', explain: 'Keeping the question in the average is a safety net against a pretend answer that drifts.' },
      {
        type: 'worked',
        title: 'The average in two dimensions (checked against the engine)',
        checkId: 'mean-2d',
        steps: [
          { text: 'Question vector', value: '(1, 0)' },
          { text: 'One pretend-answer vector', value: '(0, 1)' },
          { text: 'Average', value: '(0.5, 0.5)' },
          { text: 'Normalised to length 1', value: '(0.7071, 0.7071)' },
        ],
        result: 'Halfway between the question and the pretend answer. With two pretend answers pointing the same way, the result leans towards them: (1, 2) / 3, normalised to (0.4472, 0.8944).',
      },
      { type: 'p', text: '**Step 3, search** with that vector, exactly as with a normal query vector ([Vector Databases](#/lesson/vector-databases)).' },
      { type: 'p', text: '**Measured with this course\u2019s vectors.** New text here gets an [[approximate vector]]: the average of its words\u2019 vectors. To compare fairly, the question also uses its approximate vector:' },
      {
        type: 'table',
        caption: 'Ten illustrative judged questions over fictional data. Approximate vectors (word averages), not a real embedding model.',
        head: ['Search with', 'Recall@3', 'MRR'],
        rows: [
          ['Question (approximate vector)', '0.55', '0.603'],
          ['Pretend answer only (approximate)', '0.55', '0.504'],
          ['Average of both (the paper\u2019s recipe)', '0.6', '0.608'],
          ['Question, real precomputed vector (for reference)', '1', '1'],
        ],
      },
      { type: 'p', text: 'Almost no change, and the pretend answer alone is worse. That says more about word-average vectors than about HyDE: averaging every word of a 30-word paragraph blurs it badly. The paper reports that HyDE clearly beats the same real encoder (Contriever) searching with the question alone; this demo cannot show that, and the honest conclusion is to measure with your own embedding model. Note the last row: the real model\u2019s vector of the *question* is already perfect on these ten easy questions.' },
      { type: 'p', text: '**The same idea with keyword search.** Here the course can measure exactly. Search with the question and the pretend answer joined into one query (the pretend answer adds document-like words):' },
      {
        type: 'table',
        caption: 'The same ten questions with BM25 keyword search.',
        head: ['Search with', 'Recall@3', 'MRR'],
        rows: [
          ['Question', '0.85', '0.9'],
          ['Pretend answer only', '0.95', '1'],
          ['Question + pretend answer', '0.95', '1'],
        ],
      },
      {
        type: 'list',
        items: [
          '**Fixed:** "What do engineers earn?" goes from not found to rank 1, because the pretend answer says "engineer" and "salary". "How do I get my money back?" now has both relevant passages (refunds, returns) in the top 3: recall@3 from 0.5 to 1.',
          '**Broken by [[drift]]:** "The battery will not charge". The pretend answer talks about the charger, its light and the charging port, so the Error codes passage climbs to second and the Battery care passage falls out of the top 3: recall@3 from 1 to 0.5.',
        ],
      },
      { type: 'p', text: 'Drift can be worse with vectors: with approximate vectors, the pretend answer for the interns question pushes the interns passage out of the top 10 entirely, while the question alone has it third.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Joining a generated passage to the query for keyword search is a published technique of its own (query expansion with generated text). Teams also try several pretend answers, short ones, or a domain hint in the prompt ("answer as Acme\u2019s handbook would"). Whatever the variant, the pretend answer\u2019s facts must never reach the user.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a question and a retriever. Watch the search with the question, the pretend answer, then the combination. Try "What do engineers earn?" with keyword search, then "The battery will not charge" to see drift.' },
      { type: 'viz', id: 'hyde' },
    ],
    code: [
      { type: 'p', text: 'The Mock LLM returns the scripted pretend answers when the system message is `ai.HYDE_INSTRUCTION`. For other questions it returns a vague generic paragraph, which shows how little a pretend answer helps when the model knows nothing about the topic.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'hyde-one',
            title: 'Write a pretend answer, then search with it',
            description: 'The engineers question with keyword search: question vs question + pretend answer.',
            code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });
const question = 'What do engineers earn?';

const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: question }] });
console.log('pretend answer:', res.content);

console.log('question only :', bm25.search(question, 3).map((r) => r.id));
console.log('with the draft:', bm25.search(question + ' ' + res.content, 3).map((r) => r.id));
`,
          },
          {
            id: 'hyde-vectors',
            title: 'The paper\u2019s recipe with approximate vectors',
            description: 'Average the question vector with the pretend-answer vector, then search.',
            code: `const question = 'My brakes are making a noise';
const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: question }] });

const q = ai.embedApproximate(question);
const d = ai.embedApproximate(res.content);
const v = ai.hydeVector(q, [d]);   // normalize((q + d) / 2)

for (const [name, vec] of [['question', q], ['draft', d], ['HyDE', v]]) {
  console.log(name.padEnd(8), ai.nearest(vec, { k: 3 }).map((p) => p.id + ' ' + p.score.toFixed(3)));
}
console.log('relevant:', ai.judgments.find((j) => j.query === question).relevant);
`,
          },
          {
            id: 'hyde-measure',
            title: 'Measure all ten questions',
            description: 'Keyword search with and without the pretend answer.',
            code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });
const kw = (q) => bm25.search(q, 10).map((r) => r.id);
const rows = { question: [], hyde: [] };
for (const j of ai.judgments) {
  const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: j.query }] });
  rows.question.push({ results: kw(j.query), relevant: j.relevant });
  rows.hyde.push({ results: kw(j.query + ' ' + res.content), relevant: j.relevant });
}
for (const [name, r] of Object.entries(rows)) {
  const r3 = r.reduce((s, x) => s + ai.metrics.recallAtK(x.results, x.relevant, 3), 0) / r.length;
  console.log(name.padEnd(9), 'recall@3', r3.toFixed(2), ' MRR', ai.metrics.meanReciprocalRank(r).toFixed(3));
}
console.log('model calls:', ai.usage.calls, '| output tokens:', ai.usage.output_tokens);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      { type: 'p', text: '**HyDE generates a paragraph before every search, and generating is slow.** The engineers pretend answer is **32** output tokens with a simulated total of **1,051** ms, against **549** ms for the one-line rewrite in [Query Rewriting](#/lesson/query-rewriting). Over the ten questions the pretend answers average **38.9** output tokens. Output tokens usually cost more than input tokens too ([Token Pricing](#/lesson/token-pricing)).' },
      {
        type: 'table',
        head: ['Situation', 'HyDE?', 'Why'],
        rows: [
          ['Short questions, long technical documents, no training data', 'Worth testing', 'The case the paper targets: closing the query-document gap without labelled pairs'],
          ['Questions about private facts the model cannot know (your prices, your policies)', 'Careful', 'The pretend answer can only guess the vocabulary; generic guesses help less and can drift'],
          ['Exact codes, ids, names', 'Usually not', 'Keyword search on the original query already finds them; a pretend answer adds noise'],
          ['Latency-critical chat', 'Usually not', 'A generated paragraph before every search is the slowest step in the pipeline'],
          ['Your retriever already scores 1 on your judged questions', 'No', 'Nothing to gain; measure on harder questions first'],
        ],
      },
      {
        type: 'callout',
        kind: 'warning',
        title: 'The pretend answer must never leak',
        text: 'It reads fluently and is often wrong (5–10 days instead of 7; "one or two days per month" for interns). Never log it as if it were a fact, show it to users, or pass it to the answering prompt as context.',
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Showing or reusing the pretend answer.** It may contain false details by design; only real passages go into the answer.',
          '**Dropping the question from the search.** The paper averages the question in; joining both for keyword search protects against drift.',
          '**Letting the model hedge.** "I don\u2019t know your policy" is useless as search text; ask for an answer-shaped passage.',
          '**Assuming it always helps.** Here it fixed two questions and broke one; with crude vectors it changed almost nothing.',
          '**Paying for it where it cannot help.** Exact codes and names are found better by keyword search on the original question.',
          '**Testing only on questions the retriever already gets right.** On Acme\u2019s ten, the real query vector already scores MRR 1.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'HyDE: the model writes a pretend answer, you search with it (averaged with the question), then answer from the real passages found.',
          'It works because answers look more like answers than questions do; the pretend answer\u2019s facts do not matter and must not be shown.',
          'With keyword search on Acme, question + pretend answer lifted MRR from 0.9 to 1, but drift broke the battery question.',
          'With this course\u2019s word-average vectors it changed almost nothing; real gains need a real embedding model, measured on your own questions.',
          'It costs a generated paragraph (slow output tokens) before every search.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'hyde-why-works',
      type: 'predict',
      difficulty: 'easy',
      title: 'Why can a wrong answer help?',
      task: 'A pretend answer gets Acme\u2019s numbers wrong but still finds the right passage. Why?',
      expected: 'What HyDE uses from the pretend answer.',
      options: [
        { text: 'Search uses its wording and shape, which resemble real answers; its facts are never used', correct: true, why: 'The pretend answer is a better-shaped search query, not a source of facts.' },
        { text: 'The search engine corrects the facts first', why: 'No search engine checks facts; it only compares text.' },
        { text: 'Wrong numbers are ignored by embeddings', why: 'Numbers do affect embeddings and keyword matches; they just matter less than the overall wording here.' },
      ],
      hints: ['What happens to the pretend answer after the search?'],
      solution: { explanation: 'HyDE borrows the *form* of an answer: document-like vocabulary and statements. The facts in it are thrown away after retrieval.' },
    },
    {
      id: 'hyde-mean-2d',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Average one pretend answer',
      task: 'The question vector is (1, 0) and the pretend-answer vector is (0, 1). Average them and normalise to length 1. What is the first number? Give 4 decimals.',
      expected: 'A number between 0 and 1.',
      answer: 0.7071,
      tolerance: 0.0001,
      verify: () => hydeVector([1, 0], [[0, 1]])[0],
      hints: ['Average: (0.5, 0.5).', 'Its length is √(0.5² + 0.5²) ≈ 0.7071; divide by it.'],
      solution: { explanation: '(0.5, 0.5) / 0.7071 = (**0.7071**, 0.7071): halfway between question and pretend answer.' },
    },
    {
      id: 'hyde-mean-three',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Two pretend answers outvote the question',
      task: 'The question is (1, 0); two pretend answers are both (0, 1). Using the paper\u2019s average of all three, normalised, what is the first number? Give 4 decimals.',
      expected: 'A number smaller than in the one-draft case.',
      answer: 0.4472,
      tolerance: 0.0001,
      verify: () => hydeVector([1, 0], [[0, 1], [0, 1]])[0],
      hints: ['The average is (1/3, 2/3).', 'Length √(1/9 + 4/9) = √5 / 3.'],
      solution: { explanation: '(1/3, 2/3) normalised = (1, 2)/√5 = (**0.4472**, 0.8944). More pretend answers pull harder; the question keeps a share of 1 / (N + 1).' },
    },
    {
      id: 'hyde-shared-words',
      type: 'predict',
      difficulty: 'medium',
      title: 'Which words do the work?',
      task: 'Which search words do the engineers pretend answer and the salary passage (heading and text) have in common?',
      expected: 'The overlapping words, in the order the pretend answer uses them.',
      verify: async () => {
        const { s } = await loadBetterRetrieval();
        const passage = new Set(tokenizeNoStopwords(s.docs.find((d) => d.id === 'salary-engineering').text));
        return [...new Set(tokenizeNoStopwords(HYDE_DRAFTS[ENG]).filter((w) => passage.has(w)))].join(', ');
      },
      options: [
        { text: 'engineer, junior, senior, salary, bands, year', correct: true, why: 'Six shared words, including "engineer" and "salary", which the question ("engineers", "earn") lacked.' },
        { text: 'engineers, earn', why: 'Those are the question\u2019s words; the passage contains neither.' },
        { text: 'salaries, earns, pay', why: 'With no stemming, "salaries" and "earns" do not match "salary"; "pay" is not in the passage at all.' },
      ],
      hints: ['No stemming: "salaries" is not "salary".', 'The passage says "Junior Engineer", "Senior Engineer", "salary bands", "per year".'],
      solution: { explanation: 'engineer, junior, senior, salary, bands, year. Those words carry BM25 to the salary passage (score 18.636), which the question alone never reached.' },
    },
    {
      id: 'hyde-drift',
      type: 'predict',
      difficulty: 'medium',
      title: 'When the pretend answer drifts',
      task: 'For "The battery will not charge", the question alone puts both relevant passages (Charging, Battery care) in the top 3. What does question + pretend answer do?',
      expected: 'What happens to the relevant passages.',
      verify: async () => {
        const { s } = await loadBetterRetrieval();
        const top = ids(s.keyword(`${BATTERY} ${HYDE_DRAFTS[BATTERY]}`, 3));
        return top.includes('trail-battery-care') ? 'Both stay in the top 3' : 'Battery care falls out of the top 3; Charging stays first';
      },
      options: [
        { text: 'Battery care falls out of the top 3; Charging stays first', correct: true, why: 'The pretend answer is about chargers, lights and the charging port, which pulls in the Error codes and Warranty passages.' },
        { text: 'Both stay in the top 3', why: 'The pretend answer\u2019s extra words outweigh the storage passage.' },
        { text: 'Neither is found', why: 'The question\u2019s own words still find the Charging passage first.' },
      ],
      hints: ['Read the pretend answer: which topics does it talk about?'],
      solution: { explanation: 'Charging stays first, but Battery care drops out: recall@3 from 1 to 0.5. That is drift: a confident pretend answer about the wrong aspect.' },
    },
    {
      id: 'hyde-build',
      type: 'build',
      difficulty: 'hard',
      title: 'HyDE for keyword search',
      task: 'Write `async function hydeSearch(question)` that asks the model for a pretend answer (system message `ai.HYDE_INSTRUCTION`, user message the question), then searches `bm25` with the question and the pretend answer joined by a space, and returns the top 3 ids.',
      expected: 'The engineers question finds the salary passage first; the money question gets both relevant passages into the top 3.',
      starter: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });

async function hydeSearch(question) {
  // your code here
  return bm25.search(question, 3).map((r) => r.id);
}

console.log(await hydeSearch('What do engineers earn?'));
`,
      checkCode: `if (typeof hydeSearch !== 'function') ai.check('defines hydeSearch()', false, 'Define async function hydeSearch(question).');
else {
  const before = ai.usage.calls;
  const eng = await hydeSearch('What do engineers earn?');
  const money = await hydeSearch('How do I get my money back?');
  ai.checkEqual('engineers: salary passage first', Array.isArray(eng) ? eng[0] : eng, 'salary-engineering');
  ai.check('money: refunds and returns both in the top 3', Array.isArray(money) && money.includes('faq-refunds') && money.includes('faq-returns'), 'Join the question and the pretend answer into one query.');
  ai.checkEqual('one model call per question', ai.usage.calls - before, 2);
}`,
      hints: ['`const res = await ai.chat({ messages: [{ role: \'system\', content: ai.HYDE_INSTRUCTION }, { role: \'user\', content: question }] });`', 'Search with `question + \' \' + res.content`.'],
      solution: {
        code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });

async function hydeSearch(question) {
  const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: question }] });
  return bm25.search(question + ' ' + res.content, 3).map((r) => r.id);
}

console.log(await hydeSearch('What do engineers earn?'));
`,
        explanation: 'One call for the pretend answer, one search with question + pretend answer. Keeping the question in the query is the keyword version of the paper\u2019s safety net.',
      },
    },
    {
      id: 'hyde-fix-vector',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The pretend answer that is never used',
      task: 'This HyDE function asks the model for a pretend answer but its results are identical to searching with the question. Fix it so the HyDE vector really averages the question and the pretend answer.',
      expected: 'The vector equals the average of the question and pretend-answer vectors.',
      starter: `async function hydeVectorFor(question) {
  const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: question }] });
  const q = ai.embedApproximate(question);
  const d = ai.embedApproximate(res.content);
  return ai.hydeVector(q, [q]);
}

console.log(ai.nearest(await hydeVectorFor('My brakes are making a noise'), { k: 3 }).map((p) => p.id));
`,
      checkCode: `const question = 'My brakes are making a noise';
const v = await hydeVectorFor(question);
const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: question }] });
const expected = ai.hydeVector(ai.embedApproximate(question), [ai.embedApproximate(res.content)]);
ai.check('returns a vector of 384 numbers', Array.isArray(v) && v.length === 384, 'Return the HyDE vector.');
ai.checkClose('averages question and pretend answer', Array.isArray(v) ? ai.cosineSimilarity(v, expected) : 0, 1, 1e-9);
ai.check('differs from the question alone', Array.isArray(v) && ai.cosineSimilarity(v, ai.embedApproximate(question)) < 0.9999, 'The pretend answer must change the vector.');`,
      hints: ['Which vector is passed as the "draft"?'],
      solution: {
        code: `async function hydeVectorFor(question) {
  const res = await ai.chat({ messages: [{ role: 'system', content: ai.HYDE_INSTRUCTION }, { role: 'user', content: question }] });
  const q = ai.embedApproximate(question);
  const d = ai.embedApproximate(res.content);
  return ai.hydeVector(q, [d]);
}

console.log(ai.nearest(await hydeVectorFor('My brakes are making a noise'), { k: 3 }).map((p) => p.id));
`,
        explanation: 'The question vector was passed twice, so the pretend answer (`d`) was computed and thrown away: a paid model call with no effect. Pass `[d]` as the drafts.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does HyDE search with?',
      options: [
        { text: 'An embedding of a pretend answer written by the model (in the paper, averaged with the question\u2019s embedding)', correct: true, explain: 'The pretend answer bridges the gap between short questions and answer-shaped passages.' },
        { text: 'The model\u2019s final answer to the user', explain: 'HyDE happens before retrieval; the final answer comes after.' },
        { text: 'A list of synonyms for the question\u2019s words', explain: 'That is query expansion.' },
      ],
    },
    {
      question: 'The pretend answer contains a wrong number. What should happen to it?',
      options: [
        { text: 'Nothing: it is used only for searching and then discarded; the reply comes from real passages', correct: true, explain: 'The paper itself says the generated document may contain false details.' },
        { text: 'Correct the number and show it to the user', explain: 'It is never shown; the real passages provide the facts.' },
        { text: 'Search again until the pretend answer is correct', explain: 'Its accuracy does not matter for HyDE; its wording does.' },
      ],
    },
    {
      question: 'Why does the paper keep the question in the average?',
      options: [
        { text: 'As a safety net: if the pretend answer drifts, the question still pulls the search back', correct: true, explain: 'With N pretend answers the question keeps a weight of 1 / (N + 1).' },
        { text: 'Because embeddings of pretend answers are always longer', explain: 'All the vectors here are normalised to length 1.' },
        { text: 'To make the search faster', explain: 'Averaging adds no speed; it adds robustness.' },
      ],
    },
    {
      question: 'On Acme, what happened when keyword search used question + pretend answer?',
      options: [
        { text: 'MRR rose from 0.9 to 1, but the battery question lost a relevant passage from the top 3', correct: true, explain: 'It fixed engineers and money; drift broke battery.' },
        { text: 'Everything got worse', explain: 'Two questions improved.' },
        { text: 'No change at all', explain: 'That was roughly the result with the crude approximate vectors, not with keyword search.' },
      ],
    },
    {
      question: 'When is HyDE least likely to be worth it?',
      options: [
        { text: 'Latency-critical chat where queries are exact codes or names', correct: true, explain: 'Generating a paragraph is slow, and keyword search on the original query already finds exact tokens.' },
        { text: 'Short natural-language questions over long technical documents', explain: 'That is close to the case the paper targets.' },
        { text: 'When you have no labelled question-passage pairs', explain: 'That is exactly the zero-shot situation HyDE was designed for.' },
      ],
    },
  ],

  checks: [
    {
      id: 'engineers-gap',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        return [tokenizeNoStopwords(ENG), s.docs.filter((d) => tokenizeNoStopwords(d.text).includes('engineers')).length];
      },
      expected: [['engineers', 'earn'], 0],
    },
    {
      id: 'shared-words',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const passage = new Set(tokenizeNoStopwords(s.docs.find((d) => d.id === 'salary-engineering').text));
        const shared = [...new Set(tokenizeNoStopwords(HYDE_DRAFTS[ENG]).filter((w) => passage.has(w)))];
        return [shared.length, shared, s.keyword(HYDE_DRAFTS[ENG], 1)[0].score];
      },
      expected: [6, ['engineer', 'junior', 'senior', 'salary', 'bands', 'year'], 18.636],
      tolerance: 0.0005,
    },
    {
      id: 'draft-wrong-fact',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const top = s.keyword(`${MONEY} ${HYDE_DRAFTS[MONEY]}`, 1)[0].id;
        return [HYDE_DRAFTS[MONEY].includes('5 to 10 business days'), top, s.byId.get(top).text.includes('within 7 business days')];
      },
      expected: [true, 'faq-refunds', true],
    },
    {
      id: 'mean-2d',
      compute: () => [...hydeVector([1, 0], [[0, 1]]), ...hydeVector([1, 0], [[0, 1], [0, 1]])],
      expected: [0.7071, 0.7071, 0.4472, 0.8944],
      tolerance: 0.0001,
    },
    {
      id: 'vector-table',
      compute: async () => {
        const r = await hydeRuns();
        return [r.vecQ.recall, r.vecQ.mrr, r.vecDraft.recall, r.vecDraft.mrr, r.vecMean.recall, r.vecMean.mrr, r.vecReal.recall, r.vecReal.mrr];
      },
      expected: [0.55, 0.603, 0.55, 0.504, 0.6, 0.608, 1, 1],
      tolerance: 0.0005,
    },
    {
      id: 'keyword-table',
      compute: async () => {
        const r = await hydeRuns();
        return [r.kwQ.recall, r.kwQ.mrr, r.kwDraft.recall, r.kwDraft.mrr, r.kwBoth.recall, r.kwBoth.mrr];
      },
      expected: [0.85, 0.9, 0.95, 1, 0.95, 1],
      tolerance: 1e-9,
    },
    {
      id: 'keyword-detail',
      compute: async () => {
        const { kw } = await hydeRuns();
        const r3 = (q, text) => recallAtK(kw(text), JUDGMENTS[idx(q)].relevant, 3);
        const both = (q) => `${q} ${HYDE_DRAFTS[q]}`;
        const batteryTop = kw(both(BATTERY)).slice(0, 3);
        return [kw(ENG).includes('salary-engineering'), kw(both(ENG))[0], r3(MONEY, MONEY), r3(MONEY, both(MONEY)), r3(BATTERY, BATTERY), r3(BATTERY, both(BATTERY)), batteryTop[0], batteryTop[1], batteryTop.includes('trail-battery-care')];
      },
      expected: [false, 'salary-engineering', 0.5, 1, 1, 0.5, 'trail-charging', 'trail-error-codes', false],
    },
    {
      id: 'interns-drift-vector',
      compute: async () => {
        const { s, approx } = await loadBetterRetrieval();
        const near = (v) => ids(s.store.nearest(v, { k: 10 }));
        return [near(approx(INTERNS)).indexOf('handbook-interns') + 1, near(approx(HYDE_DRAFTS[INTERNS])).includes('handbook-interns')];
      },
      expected: [3, false],
    },
    {
      id: 'cost',
      compute: async () => {
        const ai = createAI();
        const ask = (q) => ai.chat({ messages: [{ role: 'system', content: HYDE_INSTRUCTION }, { role: 'user', content: q }] });
        const eng = await ask(ENG);
        let total = 0;
        for (const j of JUDGMENTS) total += (await ask(j.query)).usage.output_tokens;
        return [eng.usage.output_tokens, eng.latency.total_ms, total / JUDGMENTS.length, eng.content === HYDE_DRAFTS[ENG]];
      },
      expected: [32, 1051, 38.9, true],
      tolerance: 1e-9,
    },
    {
      id: 'approx-is-blurry',
      compute: async () => {
        const { s, approx } = await loadBetterRetrieval();
        const sal = s.store.get('salary-engineering').vector;
        return [cosineSimilarity(s.store.embed(ENG).vector, sal), cosineSimilarity(approx(ENG), sal), cosineSimilarity(approx(HYDE_DRAFTS[ENG]), sal)];
      },
      expected: [0.594, 0.269, 0.191],
      tolerance: 0.0005,
    },
    {
      id: 'drafts-wrong',
      compute: () => [HYDE_DRAFTS[INTERNS].includes('one or two days of paid leave for each month'), HYDE_DRAFTS[MONEY].includes('5 to 10 business days'), Object.keys(HYDE_DRAFTS).length],
      expected: [true, true, 10],
    },
  ],
};
