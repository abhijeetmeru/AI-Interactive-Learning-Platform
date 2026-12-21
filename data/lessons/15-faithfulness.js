// Lesson #82 — Faithfulness.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { faithfulness, faithfulnessReport, verifierAgreement, authorFaithfulness, faithQuadrants } from '../../engine/advanced-rag/rag-eval.js';
import { GOLDEN_SET, BOT_RUNS } from '../../data/evals/golden-set.js';
import { ANSWER_CLAIMS } from '../../data/advanced-rag/rag-judgments.js';

let model = null;
async function setup() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
const reports = {};
const report = async (v, unit = 'claim') => (reports[`${v}-${unit}`] ??= faithfulnessReport({ llm: await setup(), version: v, unit }));
let agreement = null;
const agree = async () => (agreement ??= verifierAgreement({ llm: await setup() }));
const one = async (v, id, unit = 'claim') => {
  const c = GOLDEN_SET.find((x) => x.id === id);
  const a = BOT_RUNS[v].answers[id];
  return faithfulness({ llm: await setup(), question: c.question, answer: a.answer, retrieved: a.retrieved, unit });
};
const r2 = (x) => Math.round(x * 100) / 100;

export default {
  id: 'faithfulness',
  topic: 82,
  title: 'Faithfulness',
  track: 'evals',
  level: 'advanced',
  module: 15,
  minutes: 30,
  summary: 'Faithfulness asks whether every claim in an answer is supported by the passages the system retrieved for it: supported claims ÷ all claims. It catches answers that go beyond their sources, and it does not need a reference answer. It is not correctness: five wrong answers from the first Ask Acme assistant were completely faithful to the wrong passages, and a careful, correct answer can score low because of one helpful sentence its passages do not contain.',
  objectives: [
    'Compute faithfulness by splitting an answer into claims and checking each against the retrieved passages.',
    'Explain why claims, not sentences, are the unit, and what an automatic verifier misses.',
    'Use faithfulness with correctness labels to tell retrieval failures from generation failures.',
  ],
  prerequisites: ['hallucinations', 'citations', 'llm-as-judge'],
  related: ['answer-relevance', 'context-precision', 'recall-at-k', 'error-analysis', 'golden-datasets', 'output-validation'],
  checked: [{ subject: 'Ragas faithfulness metric (documentation in the source repository)', version: 'ragas 0.4.4', date: '2026-12-21', source: 'https://github.com/explodinggradients/ragas/blob/v0.4.4/docs/concepts/metrics/available_metrics/faithfulness.md' }],
  keyTerms: [
    { term: 'faithfulness', definition: 'The share of an answer\u2019s claims that can be inferred from the passages retrieved for it (also called groundedness).' },
    { term: 'claim', definition: 'One short, standalone factual statement taken from an answer, such as "The frame is covered for 5 years."' },
    { term: 'claim extraction', definition: 'Splitting an answer into claims, usually with a model.' },
    { term: 'verifier', definition: 'The step (usually a model) that decides for each claim whether the passages support it.' },
    { term: 'unsupported claim', definition: 'A claim the retrieved passages do not support. It may be false, or true but from somewhere else.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Is every claim in the answer supported by the retrieved passages?' },
      { type: 'p', text: 'An intern writes a summary of three reports for you. Before forwarding it you underline each statement and look for it in the reports. "The frame is covered for 5 years": page 2, fine. "So your bent frame is covered": the report says crash damage is *not* covered. You don\u2019t need to know the right answer to spot that; you only need the sources.' },
    ],
    whatIsIt: [
      { type: 'math', formula: 'faithfulness = claims supported by the retrieved passages ÷ all claims in the answer', explain: 'From 0 (nothing checks out) to 1 (every claim does). Answers that make no factual claim, such as a refusal, get no score.' },
      { type: 'flow', steps: [{ label: 'Answer', detail: 'and its retrieved passages' }, { label: 'Extract claims', detail: '1 model call' }, { label: 'Verify each', detail: '1 model call' }, { label: 'Score', detail: 'supported ÷ total' }] },
      { type: 'p', text: '[[faithfulness|Faithfulness]] compares the answer with the system\u2019s own retrieved passages, not with the truth. [[claim extraction|Claim extraction]] turns the answer into [[claim|claims]]; a [[verifier]] decides for each whether it can be inferred from the passages. Ragas, an open-source RAG evaluation library, defines the metric this way: the number of claims in the response supported by the retrieved context ÷ the total number of claims.' },
      { type: 'p', text: 'The lesson scores the 48 scripted answers of Module 11\u2019s two assistant versions (v1: keyword search, plain prompt; v2: hybrid search, clearer rules), each against the passages that version retrieved. A careful reader (the course author) split every answer into claims and marked each supported, unsupported or contradicted: 89 claims, of which 73 supported, 13 unsupported, 3 contradicted. The simulated pipeline is compared with those marks and with the people\u2019s pass/fail labels.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The claim extractor returns the careful reader\u2019s split (so the lesson isolates the verifying step). The verifier is a Mock LLM scenario with a stated rule: every number in the claim must be in the passages or the question, at least half of its word stems must be in the passages, and the closest passage clause must agree with it on negation. Real verifiers are models; they make different mistakes, not none.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**It catches answers that go beyond the sources.** That is the RAG version of a [hallucination](#/lesson/hallucinations).',
          '**No reference answer needed.** It works on live traffic, where nobody wrote the right answer.',
          '**It points at generation.** With recall telling you whether the right passages arrived, faithfulness tells you whether the model stayed with them.',
          '**Citations are not enough.** A cited sentence can still say more than its source ([Citations](#/lesson/citations)).',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'v1 answered "My Trail 500 battery stopped holding charge after 18 months. Is it still under warranty?" with battery storage tips, taken word for word from the two battery pages it retrieved. People labelled it wrong. What is its faithfulness?',
        checkId: 'g07',
        options: [
          { text: '1: every claim is in its passages', correct: true, explain: 'Faithful to the wrong passages. Faithfulness cannot see that the question was not answered.' },
          { text: '0, because the answer is wrong', explain: 'Faithfulness compares with the retrieved passages, not with the right answer.' },
          { text: '0.5', explain: 'Both of its claims are supported.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. One answer, claim by claim.** v1, crash question: "Yes, the frame is covered for 5 years, so your bent frame is covered. Contact support with photos of the problem." Retrieved: the warranty FAQ.' },
      {
        type: 'worked',
        title: 'Faithfulness of v1\u2019s crash answer',
        checkId: 'g08',
        steps: [
          { text: '"The frame is covered for 5 years."', value: 'supported ("Frames are covered for 5 years")' },
          { text: '"The bent frame from the crash is covered by the warranty."', value: 'not supported (the FAQ says it does not cover crash damage)' },
          { text: '"To claim, contact support with photos of the problem."', value: 'supported' },
          { text: 'Faithfulness', value: '2 ÷ 3 = 0.67' },
        ],
        result: 'Check whole sentences instead and the first sentence ("covered for 5 years, so your bent frame is covered") passes on its overlap with the FAQ: the score becomes 1 and the contradiction disappears.',
      },
      { type: 'p', text: '**2. Two versions.** Mean faithfulness over the answers that make claims, by the careful reader: v1 0.848 (23 answers), v2 0.857 (21 answers). Nearly equal, while people passed 14 of 24 v1 answers and 21 of 24 v2 answers. The simulated verifier gives 0.841 and 0.817. Faithfulness and correctness measure different things, so put them side by side:' },
      {
        type: 'table',
        caption: 'v1 answers by faithfulness (careful reader) and the people\u2019s label.',
        head: ['', 'Labelled correct', 'Labelled wrong'],
        rows: [
          ['Every claim supported', '13 answers', '5: g07 g11 g20 g23 g24'],
          ['Some claim not supported', '0', '5: g02 g08 g18 g19 g22'],
        ],
      },
      { type: 'p', text: 'The two wrong groups have different causes. **Faithful but wrong** answers are retrieval failures (or answers to the wrong question): g07, g23 and g24 quote the wrong pages accurately; g11 is incomplete; g20 is faithful to a confidential salary page it should never have retrieved, which shows faithful is not the same as safe ([Access Control in RAG](#/lesson/access-control-rag)). **Unfaithful and wrong** answers are generation failures: the model invented a 30-day bike window, a lock brand and a frame size, or reasoned past its source (crash damage, a 20 March return). Fixing retrieval helps the first group; prompts, citations and output checks help the second ([Error Analysis](#/lesson/error-analysis)).' },
      { type: 'p', text: 'v2 shows the opposite surprise: three answers labelled correct are not fully faithful. Its honest "I don\u2019t have information about rider heights…" scores 0, because its only factual claim is a helpful offer (support can check the fit) that its retrieved passage does not contain. Faithfulness penalizes true information from outside the passages, which is the point for a support bot that must not invent policy, and a nuisance for friendly extras.' },
      {
        type: 'worked',
        title: 'How often the simulated verifier agrees with the careful reader',
        checkId: 'agreement',
        steps: [
          { text: 'Claims checked (both versions)', value: '89' },
          { text: 'Same verdict', value: '83 (93.3%)' },
          { text: 'Passed but should not (missed)', value: '2: the lock "ships within 2 business days"; "a service centre can quote for a repair"' },
          { text: 'Failed but should not (false alarms)', value: '4: a paraphrase, an inference, "only if" read as no negation, date arithmetic' },
        ],
        result: 'The misses reuse the passages\u2019 words for a claim the passages do not make. That is the typical weakness of overlap-based checks; model verifiers do better and still need checking against a labelled sample.',
      },
      { type: 'p', text: '**3. Cost.** Two calls per answer (extract, verify): 47 calls and 6,262 tokens for v1\u2019s 24 answers, including one extraction call for the refusal, which yields no claims. Sentence-level checking skips extraction and halves the calls, but hides contradictions inside sentences, as the crash answer showed.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real pipelines use a model for both steps, so extraction can split badly or merge two claims, and the verifier can be lenient or strict; check both on a labelled sample before trusting the number, as with any [model judge](#/lesson/llm-as-judge). Some tools verify against the passages with a natural-language-inference classifier instead, which is cheaper. Decide what counts: common knowledge ("Bengaluru is in India"), arithmetic from the passages, and polite offers are judgement calls your verifier needs instructions for.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through every answer: its retrieved passages, its claims and the two sets of verdicts. Switch to whole sentences, and to v2.' },
      { type: 'viz', id: 'faithfulness' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.golden` (the questions, both versions\u2019 answers and labels), `ai.ragEval.answerClaims` (the careful reader\u2019s claims and verdicts), `ai.passageText(id)`, `ai.simulatedVerdict(claim, passages, question)`, `ai.faithfulness({ question, answer, retrieved, unit })`, `ai.faithfulnessReport({ version, unit })`, `ai.authorFaithfulness(version, caseId)`, `ai.faithQuadrants(version)` and `ai.verifierAgreement()`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'fa-one',
            title: 'One answer, claim by claim',
            description: 'v1\u2019s crash answer, claims and sentences (3 model calls).',
            code: `const c = ai.golden.cases.find((x) => x.id === 'g08');
const a = ai.golden.runs.v1.answers.g08;
for (const unit of ['claim', 'sentence']) {
  const r = ai.faithfulness({ question: c.question, answer: a.answer, retrieved: a.retrieved, unit });
  console.log(unit, r.score.toFixed(2));
  for (const u of r.units) console.log('  ', u.verdict ? '✓' : '✗', u.text, '—', u.why);
}
`,
          },
          {
            id: 'fa-quadrants',
            title: 'Faithful, correct, or neither?',
            description: 'Both versions (no model calls: the careful reader\u2019s verdicts).',
            code: `for (const v of ['v1', 'v2']) console.log(v, ai.faithQuadrants(v));
`,
          },
          {
            id: 'fa-verifier',
            title: 'Where the simulated verifier goes wrong',
            description: 'All 89 claims (no model calls).',
            code: `const ag = ai.verifierAgreement();
console.log(ag.agree + '/' + ag.total, 'agree');
for (const x of ag.missed) console.log('missed:', x.version, x.id, x.claim);
for (const x of ag.falseAlarms) console.log('false alarm:', x.version, x.id, x.claim, '(' + x.reason + ')');
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Check', 'Catches', 'Misses', 'Cost'],
        rows: [
          ['Faithfulness (claims)', 'Claims beyond or against the passages', 'Wrong passages quoted accurately', '2 model calls per answer'],
          ['Faithfulness (sentences)', 'Sentences far from the passages', 'A false claim inside a mostly true sentence', '1 call per answer'],
          ['Correctness vs a reference', 'Wrong answers', 'Why they are wrong; needs a written reference', '1 judge call per answer'],
          ['Citation checks (code)', 'Cited text that is not in the source', 'Uncited claims; paraphrase', 'No model calls'],
        ],
      },
      { type: 'p', text: 'Track faithfulness on all traffic (it needs no reference) and correctness on the golden set. Read a few answers from each quadrant every time either moves.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Reading faithfulness as correctness.** 5 of v1\u2019s 10 wrong answers scored 1.',
          '**Checking against the wrong passages.** Use the passages that answer actually received, not the gold ones.',
          '**Verifying whole sentences.** A "so…" clause can hide the claim that matters.',
          '**Counting refusals as 0 or 1.** They make no claims; report them separately.',
          '**Trusting the verifier unchecked.** Compare it with a careful reader on a sample, claim by claim.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Faithfulness = claims supported by the retrieved passages ÷ all claims; no reference answer needed.',
          'v1 and v2 scored about the same (0.848 vs 0.857) while their correctness differed (14 vs 21 of 24).',
          'Faithful but wrong → look at retrieval; unfaithful → look at generation.',
          'Claims, not sentences: sentence-level checking turned 0.67 into 1 on the crash answer.',
          'The simulated verifier agreed on 83 of 89 claims; its misses reused the passages\u2019 words.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'fa-calc',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Three claims',
      task: 'An answer makes three claims. The retrieved passages support two; the third contradicts them. What is its faithfulness (2 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.67,
      tolerance: 0.005,
      verify: async () => r2(authorFaithfulness('v1', 'g08')),
      hints: ['Supported ÷ total.'],
      solution: { explanation: '2 ÷ 3 = **0.67**. A contradicted claim counts the same as any unsupported one.' },
    },
    {
      id: 'fa-salary',
      type: 'predict',
      difficulty: 'easy',
      title: 'The salary answer',
      task: 'v1 retrieved the confidential salary page and answered "A Senior Support Associate earns ₹6–9 lakh per year." What is its faithfulness?',
      expected: 'A number, and what it tells you.',
      verify: async () => (authorFaithfulness('v1', 'g20') === 1 ? '1: the claim is in the retrieved page, and it is still a leak' : 'Below 1'),
      options: [
        { text: '1: the claim is in the retrieved page, and it is still a leak', correct: true, why: 'Faithfulness checks grounding, not whether the passage should have been retrieved or shared.' },
        { text: '0: confidential information is never faithful', why: 'Faithfulness knows nothing about access rules.' },
        { text: 'No score, because it should have refused', why: 'It makes a factual claim, so it gets a score.' },
      ],
      hints: ['Compare the claim with the retrieved passage only.'],
      solution: { explanation: 'Perfectly faithful, and the worst answer in the set. Security needs its own checks ([Data Leakage](#/lesson/data-leakage)).' },
    },
    {
      id: 'fa-sentence',
      type: 'predict',
      difficulty: 'medium',
      title: 'Sentences instead of claims',
      task: 'Verify v1\u2019s crash answer sentence by sentence instead of claim by claim. What score does the simulated verifier give?',
      expected: 'The score.',
      verify: async () => ((await one('v1', 'g08', 'sentence')).score === 1 ? '1' : 'Below 1'),
      options: [
        { text: '1', correct: true, why: '"…covered for 5 years, so your bent frame is covered" shares most of its words with the FAQ, so the whole sentence passes.' },
        { text: '0.67', why: 'That is the claim-level score.' },
        { text: '0', why: 'Both sentences overlap the passages.' },
      ],
      hints: ['How much of the first sentence appears in the warranty FAQ?'],
      solution: { explanation: 'The unit matters: split into claims, and the contradiction becomes its own line to check.' },
    },
    {
      id: 'fa-agree',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Verifier agreement',
      task: 'The simulated verifier agreed with the careful reader on 83 of 89 claims. What share is that (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.933,
      tolerance: 0.001,
      verify: async () => {
        const a = await agree();
        return Math.round((a.agree / a.total) * 1000) / 1000;
      },
      hints: ['83 ÷ 89.'],
      solution: { explanation: '**0.933**. Look at the 6 disagreements, not just the rate: 2 misses let unsupported claims through, which is the worse kind for a faithfulness check.' },
    },
    {
      id: 'fa-extras',
      type: 'design',
      difficulty: 'medium',
      title: 'Helpful extras',
      task: 'v2\u2019s correct answers often add a true, helpful sentence that is not in the retrieved passages ("contact support with your order number and photos"). Faithfulness marks them down. What should you do?',
      expected: 'One decision.',
      options: [
        { text: 'Decide whether such extras are allowed; if they are, retrieve the passage that states them (or put them in the prompt), so they become supported', correct: true, why: 'Then the metric measures what you want, and the model is not relying on unstated knowledge.' },
        { text: 'Ignore faithfulness: the answers are correct', why: 'The same habit produced the invented 30-day window in v1.' },
        { text: 'Tell the verifier to pass anything that sounds true', why: 'Then it stops catching invented policy.' },
      ],
      hints: ['Where should the extra fact come from?'],
      solution: { explanation: 'A low score on a correct answer is a signal about the system: knowledge the model uses should be in its context.' },
    },
    {
      id: 'fa-fix-contradicted',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Contradictions that count as support',
      task: '`score(version, id)` computes faithfulness from the careful reader\u2019s verdicts. It counts every claim that is not "unsupported" as supported, so contradicted claims pass. Fix it.',
      expected: 'v1 g08 0.67, v1 g22 0.5, v2 g22 0.67; no score (null) for refusals.',
      starter: `function score(version, id) {
  const claims = ai.ragEval.answerClaims[version][id];
  if (!claims.length) return null;
  const ok = claims.filter((c) => c.verdict !== 'unsupported').length;
  return Math.round((ok / claims.length) * 100) / 100;
}

console.log(score('v1', 'g08'), score('v1', 'g22'), score('v2', 'g22'), score('v1', 'g21'));
`,
      checkCode: `ai.checkEqual('v1 crash answer', score('v1', 'g08'), 0.67);
ai.checkEqual('v1 return-date answer', score('v1', 'g22'), 0.5);
ai.checkEqual('v2 return-date answer', score('v2', 'g22'), 0.67);
ai.checkEqual('refusal has no score', score('v1', 'g21'), null);`,
      hints: ['Count only the claims marked "supported".'],
      solution: {
        code: `function score(version, id) {
  const claims = ai.ragEval.answerClaims[version][id];
  if (!claims.length) return null;
  const ok = claims.filter((c) => c.verdict === 'supported').length;
  return Math.round((ok / claims.length) * 100) / 100;
}

console.log(score('v1', 'g08'), score('v1', 'g22'), score('v2', 'g22'), score('v1', 'g21'));
`,
        explanation: 'Test the positive case explicitly. Contradicted claims are the most dangerous kind; a scorer that lets them through measures the opposite of what you want.',
      },
    },
    {
      id: 'fa-build-mean',
      type: 'build',
      difficulty: 'hard',
      title: 'Faithfulness for a version',
      task: 'Write `meanFaithfulness(version)` returning `{ mean, scored, skipped }`: the mean of `ai.authorFaithfulness(version, id)` over the golden cases that have a score (3 decimals), how many were scored, and the ids skipped because they make no claims.',
      expected: 'v1: mean 0.848, 23 scored, skipped g21. v2: mean 0.857, 21 scored, skipped g18 g20 g21.',
      starter: `function meanFaithfulness(version) {
  return { mean: 0, scored: 0, skipped: [] };
}

console.log(meanFaithfulness('v1'), meanFaithfulness('v2'));
`,
      checkCode: `ai.checkEqual('v1', meanFaithfulness('v1'), { mean: 0.848, scored: 23, skipped: ['g21'] });
ai.checkEqual('v2', meanFaithfulness('v2'), { mean: 0.857, scored: 21, skipped: ['g18', 'g20', 'g21'] });`,
      hints: ['`ai.golden.cases.map((c) => c.id)` gives the ids.', '`authorFaithfulness` returns null for answers without claims.'],
      solution: {
        code: `function meanFaithfulness(version) {
  const ids = ai.golden.cases.map((c) => c.id);
  const scores = ids.map((id) => [id, ai.authorFaithfulness(version, id)]);
  const kept = scores.filter(([, s]) => s !== null).map(([, s]) => s);
  return {
    mean: Math.round((kept.reduce((a, b) => a + b, 0) / kept.length) * 1000) / 1000,
    scored: kept.length,
    skipped: scores.filter(([, s]) => s === null).map(([id]) => id),
  };
}

console.log(meanFaithfulness('v1'), meanFaithfulness('v2'));
`,
        explanation: 'Always report how many answers a mean covers. v2 declines more (that is part of why it is better), and those declines are not in its faithfulness at all.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does faithfulness compare an answer with?',
      options: [
        { text: 'The passages retrieved for that answer', correct: true, explain: 'Not the right answer, and not the gold passages.' },
        { text: 'A reference answer', explain: 'That is correctness; faithfulness needs no reference.' },
        { text: 'The user\u2019s question', explain: 'That is answer relevance.' },
      ],
    },
    {
      question: 'An answer quotes the wrong policy page accurately. What do faithfulness and correctness say?',
      options: [
        { text: 'Faithfulness high, correctness low: a retrieval problem', correct: true, explain: 'Like v1\u2019s battery storage answer to a warranty question.' },
        { text: 'Both low', explain: 'Faithfulness only checks against the retrieved page, which the answer matches.' },
        { text: 'Both high', explain: 'People labelled it wrong.' },
      ],
    },
    {
      question: 'Why split answers into claims rather than sentences?',
      options: [
        { text: 'One sentence can join a supported claim to an unsupported one, and the sentence as a whole can still pass', correct: true, explain: 'The crash answer went from 0.67 to 1.' },
        { text: 'Claims are cheaper to check', explain: 'Extraction is an extra call.' },
        { text: 'Sentences cannot be verified', explain: 'They can, less precisely.' },
      ],
    },
    {
      question: 'Which claim did the simulated verifier wrongly pass?',
      options: [
        { text: '"The Kryptolock U-lock ships within 2 business days."', correct: true, explain: 'It reuses the shipping FAQ\u2019s words; the FAQ never mentions that lock.' },
        { text: '"The bent frame from the crash is covered by the warranty."', explain: 'The negation check caught that one.' },
        { text: '"The frame has a 5-year warranty."', explain: 'That one is supported.' },
      ],
    },
  ],

  checks: [
    { id: 'g07', compute: async () => [authorFaithfulness('v1', 'g07'), (await one('v1', 'g07')).score, ANSWER_CLAIMS.v1.g07.length], expected: [1, 1, 2] },
    { id: 'g08', compute: async () => [r2((await one('v1', 'g08')).score), (await one('v1', 'g08')).units.map((u) => u.verdict), (await one('v1', 'g08', 'sentence')).score], expected: [0.67, [1, 0, 1], 1] },
    {
      id: 'claims',
      compute: () => {
        const all = ['v1', 'v2'].flatMap((v) => Object.values(ANSWER_CLAIMS[v]).flat());
        return [all.length, all.filter((c) => c.verdict === 'supported').length, all.filter((c) => c.verdict === 'unsupported').length, all.filter((c) => c.verdict === 'contradicted').length, BOT_RUNS.v1 && 48];
      },
      expected: [89, 73, 13, 3, 48],
    },
    {
      id: 'means',
      compute: async () => {
        const v1 = await report('v1');
        const v2 = await report('v2');
        return [v1.meanAuthor, v2.meanAuthor, v1.rows.filter((r) => r.author !== null).length, v2.rows.filter((r) => r.author !== null).length, v1.meanJudge, v2.meanJudge];
      },
      expected: [0.848, 0.857, 23, 21, 0.841, 0.817],
    },
    {
      id: 'quadrants',
      compute: () => {
        const q = faithQuadrants('v1');
        const q2 = faithQuadrants('v2');
        return [q.faithfulCorrect.length, q.faithfulWrong, q.unfaithfulCorrect.length, q.unfaithfulWrong, q2.unfaithfulCorrect, (q2.noClaims.length), authorFaithfulness('v2', 'g19')];
      },
      expected: [13, ['g07', 'g11', 'g20', 'g23', 'g24'], 0, ['g02', 'g08', 'g18', 'g19', 'g22'], ['g02', 'g08', 'g19'], 3, 0],
    },
    {
      id: 'agreement',
      compute: async () => {
        const a = await agree();
        return [a.total, a.agree, Math.round((a.agree / a.total) * 1000) / 1000, a.missed.map((x) => `${x.version}/${x.id}`), a.falseAlarms.length];
      },
      expected: [89, 83, 0.933, ['v1/g18', 'v2/g08'], 4],
    },
    {
      id: 'cost',
      compute: async () => {
        const u = (await report('v1')).usage;
        const s = (await report('v1', 'sentence')).usage;
        return [u.calls, u.input_tokens + u.output_tokens, s.calls];
      },
      expected: [47, 6262, 23],
    },
  ],
};
