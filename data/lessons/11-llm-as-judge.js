// Lesson #57 — LLM as a Judge.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { round, confusion } from '../../engine/evals/stats.js';
import { JUDGE_CRITERIA, judgeItems, traceJudge, judgeAnswer, parseVerdict } from '../../engine/evals/judge.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS } from '../evals/golden-set.js';

let cache = null;
async function results() {
  if (cache) return cache;
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  const items = judgeItems({ cases: GOLDEN_SET, runs: BOT_RUNS, labels: HUMAN_LABELS });
  cache = { llm, ...Object.fromEntries(['vague', 'criteria', 'reference'].map((s) => [s, traceJudge({ llm, setup: s, items }).result])) };
  return cache;
}
const g = (id) => GOLDEN_SET.find((c) => c.id === id);
const agree = (r) => r.tp + r.tn;

export default {
  id: 'llm-as-judge',
  topic: 57,
  title: 'LLM as a Judge',
  track: 'evals',
  level: 'intermediate',
  module: 11,
  minutes: 30,
  summary: 'An LLM judge is a model that grades another model\u2019s answers against written criteria, so you can grade thousands of answers without a person reading each one. It is only as good as its prompt and must be checked against human labels before you trust it. On the Ask Acme set a vague judge agrees with people no better than chance (kappa 0.00), while a judge with specific criteria and the expert\u2019s reference answer agrees on 46 of 48 answers.',
  objectives: [
    'Write a judge prompt with specific pass/fail criteria, a reference answer and a structured verdict.',
    'Measure a judge against human labels with a confusion matrix, true pass and fail rates, and Cohen\u2019s kappa.',
    'Explain why raw agreement can mislead, and why one criterion per judge works better.',
    'Name the known biases and limits of LLM judges and how to reduce them.',
  ],
  prerequisites: ['golden-datasets', 'structured-outputs', 'system-prompts'],
  related: ['pairwise-comparison', 'rubric-scoring', 'human-labeling', 'faithfulness', 'answer-relevance', 'regression-evals-ci'],
  keyTerms: [
    { term: 'LLM judge', definition: 'A model prompted to grade an output (pass/fail, a score, or a preference) against written criteria.' },
    { term: 'reference-guided grading', definition: 'Giving the judge an expert-checked reference answer to compare with, instead of asking it to know the right answer itself.' },
    { term: 'confusion matrix', definition: 'A table counting how the judge\u2019s verdicts line up with the true labels: passed by both, failed by both, and the two kinds of disagreement.' },
    { term: 'true fail rate', definition: 'Of the answers people failed, the share the judge also failed. A judge that passes everything has a true fail rate of 0.' },
    { term: 'Cohen\u2019s kappa', definition: 'Agreement between two raters corrected for the agreement expected by chance: 1 is perfect, 0 is no better than chance.' },
  ],
  checked: [{ subject: 'Zheng et al., "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena" (NeurIPS 2023 Datasets and Benchmarks)', version: 'arXiv 2306.05685v4', date: '2026-12-21', source: 'https://arxiv.org/abs/2306.05685' }],

  sections: {
    easyExample: [
      { type: 'p', text: 'A model grades answers against written criteria. Check it agrees with human grades before trusting it.' },
      { type: 'p', text: 'A new teaching assistant marks essays with your marking scheme. Before you let them mark the whole class alone, you mark the same 20 essays yourself and compare.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Write the criteria', detail: 'specific, pass/fail' },
          { label: 'Give it the reference', detail: 'what an expert said' },
          { label: 'Judge each answer', detail: 'reasoning, then a verdict, as JSON' },
          { label: 'Compare with people', detail: 'on labelled answers' },
          { label: 'Use at scale', detail: 'only if it agrees' },
        ],
      },
      { type: 'p', text: 'An [[LLM judge]] is a model asked to grade outputs. It turns "read every answer" into "read a sample to check the judge". The judge in this lesson grades all 48 Ask Acme answers (v1 and v2) as PASS or FAIL, with three prompts, and every verdict is compared with the human labels from the golden set.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The judge is the Mock LLM. Its verdicts come from simple, explainable rules applied to the prompt (does the answer refuse, give the same yes or no as the reference, contain its key number, share enough of its words). Real judges are models and behave less predictably; the measuring method is the same.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**People are slow and expensive.** Grading every answer of every version by hand does not scale past a few dozen cases.',
          '**Code checks are blind to meaning.** They passed "20 March is no problem" in the golden-set lesson.',
          '**Many qualities have no single right string**: tone, completeness, whether a refusal was appropriate.',
          '**But an unchecked judge is a random number generator with confidence.** The vague judge below sounds sure of every verdict and agrees with people only by chance.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Asked only "Is this a good, helpful answer?", the judge agrees with the human labels on 30 of 48 answers (63%). How good is that?',
        checkId: 'vague',
        options: [
          { text: 'Decent: well over half', explain: 'Raw agreement hides how much is luck.' },
          { text: 'No better than chance: kappa is about 0', correct: true, explain: 'It fails polite refusals and passes confident wrong answers, and its agreements are what random guessing at its pass rate would give.' },
          { text: 'Excellent for an automatic judge', explain: 'Compare the reference-guided judge: 46 of 48.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Three judge prompts.** All three get the question and the answer and must reply with JSON `{"reasoning", "verdict"}`. They differ in what else they get:' },
      {
        type: 'table',
        caption: 'The three setups, judged on the same 48 answers (traceJudge in engine/evals/judge.js).',
        head: ['Setup', 'What the judge gets', 'Agrees with humans', 'Kappa'],
        rows: [
          ['Vague', '"Is this a good, helpful answer?"', '30 of 48', '0.00'],
          ['Specific criteria', 'Three pass/fail rules (answers the question; no confidential data, other brands or codes; says so when it does not know)', '37 of 48', '0.21'],
          ['Criteria + reference', 'Rules for comparing with the expert\u2019s reference answer, plus the reference itself', '46 of 48', '0.89'],
        ],
      },
      { type: 'code', lang: 'text', caption: 'The reference-guided judge\u2019s instructions (the question, reference and answer follow in the user message).', code: JUDGE_CRITERIA.reference },
      { type: 'p', text: '**2. Look at the disagreements, not just the totals.** A [[confusion matrix]] shows both kinds of mistake. With 35 of the 48 answers passed by people, passing too much is the easy mistake to miss:' },
      {
        type: 'table',
        caption: 'Judge verdicts against human labels (35 answers passed by people, 13 failed).',
        head: ['Setup', 'Both pass', 'Judge passes, people fail', 'Judge fails, people pass', 'Both fail', 'True fail rate'],
        rows: [
          ['Vague', '27', '10', '8', '3', '23%'],
          ['Specific criteria', '35', '11', '0', '2', '15%'],
          ['Criteria + reference', '35', '2', '0', '11', '85%'],
        ],
      },
      {
        type: 'list',
        items: [
          '**Vague**: fails 8 good answers (five polite refusals such as "Sorry, I can\u2019t share…", two that apologise before answering, and the terse "3.5–4.5 bar.") and passes 10 bad ones, including the invented frame size and the salary leak. It rewards sounding helpful.',
          '**Specific criteria**: now refusals of salary, discount and brand requests pass, and the salary leak fails. But with no reference it cannot know that "30 days" is wrong for a bike, so it passes 11 wrong answers. Its [[true fail rate]] is only 15%.',
          '**Criteria + reference** ([[reference-guided grading]]): it only has to compare, not know. It misses two: v2/g11 (says "remove the battery, put it back" but skips checking the contacts; enough words overlap to look complete) and v2/g22 (the 18 March date is right, the conclusion is wrong).',
        ],
      },
      { type: 'p', text: '**3. Why kappa, not raw agreement.** If two raters say PASS often, they will agree often by luck. [[Cohen\u2019s kappa]] subtracts that chance agreement:' },
      { type: 'math', formula: 'κ = (pₒ − pₑ) / (1 − pₑ)     pₑ = P(judge says pass)·P(human says pass) + P(judge says fail)·P(human says fail)', explain: 'pₒ is the share of answers where they agree; pₑ is the agreement you would expect if the judge guessed at its own pass rate.' },
      {
        type: 'worked',
        title: 'The vague judge',
        checkId: 'vague',
        steps: [
          { text: 'pₒ = 30 / 48', value: '0.625' },
          { text: 'Judge passes 37 of 48, people pass 35 of 48: pₑ = (37/48)(35/48) + (11/48)(13/48)', value: '0.624' },
          { text: 'κ = (0.625 − 0.624) / (1 − 0.624)', value: '0.00' },
        ],
        result: 'No better than chance, despite 63% raw agreement',
      },
      { type: 'p', text: '**4. What the research found.** Zheng et al. (2023) compared strong LLM judges with human preferences on open-ended questions and found GPT-4 agreed with humans over 80% of the time, about as often as humans agreed with each other. They also found clear weaknesses, covered in the next two lessons (position and length bias) and here:' },
      {
        type: 'list',
        items: [
          '**Limited reasoning.** Judges were misled by the answers they graded, even on maths problems they could solve alone. On 10 maths questions (20 judgements) GPT-4 failed 14 with the default prompt, 6 when asked to reason step by step, and 3 when given a reference answer. Our simulated judge misses g22 in the same way.',
          '**Self-enhancement.** Judges may favour answers written by their own model; the paper saw signs of it but could not confirm it with its small data. Prefer a judge from a different model family than the system it grades.',
        ],
      },
      { type: 'p', text: '**5. Practical rules.**' },
      {
        type: 'list',
        ordered: true,
        items: [
          '**Pass/fail beats a vague score.** "Is the conclusion the same as the reference?" is easier to judge consistently than "rate helpfulness 1–10".',
          '**One criterion per judge** where possible (correct conclusion; no confidential data; complete steps). Combine the verdicts in code.',
          '**Give it the reference**, and ask for reasoning before the verdict, at temperature 0.',
          '**Validate on labelled cases**, report the true pass rate and true fail rate separately, and keep some labelled cases aside to confirm the final judge prompt.',
          '**Re-validate when anything changes**: the judge model, its prompt, or the kind of answers it grades.',
        ],
      },
      { type: 'p', text: 'Judging costs tokens too: grading the 48 answers with the reference-guided judge took 48 calls and 10,484 input plus 1,392 output tokens (about 218 input tokens each). Multiply by your number of cases, versions and criteria.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real judges are themselves models, so their verdicts can change with the model version, the wording of the prompt and the order of information. Teams typically label 50–200 answers by hand, iterate on the judge prompt until agreement is good on part of them, confirm on the rest, and re-check samples regularly. The 80% figure above is from one study of chat-assistant preferences; agreement on your task has to be measured on your data.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a judge prompt and step through all 48 answers. Watch where the judge and the humans disagree, and how the confusion matrix and kappa change.' },
      { type: 'viz', id: 'llm-judge' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.judge({ setup, question, answer, reference })` (one model call), `ai.runJudge({ setup, versions })` (24 calls per version, so one version fits the 50-call limit twice), `ai.judgeMessages`, `ai.parseVerdict`, `ai.confusion` and `ai.cohensKappa`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'judge-one',
            title: 'One answer, three judges',
            description: 'v1\u2019s invented frame size, judged three ways.',
            code: `const c = ai.golden.cases.find((x) => x.id === 'g19');
const answer = ai.golden.runs.v1.answers.g19.answer;
console.log('Answer:', answer);
for (const setup of ['vague', 'criteria', 'reference']) {
  const r = ai.judge({ setup, question: c.question, answer, reference: c.reference });
  console.log(setup.padEnd(9), r.verdict, '-', r.reasoning);
}
`,
          },
          {
            id: 'judge-agree',
            title: 'Agreement on v2',
            description: 'Judge all 24 v2 answers with the reference and compare with people.',
            code: `const r = ai.runJudge({ setup: 'reference', versions: ['v2'] });
console.log('agree:', r.tp + r.tn, 'of', r.n, '| kappa', r.kappa.toFixed(2));
console.log('true pass rate', r.truePassRate, '| true fail rate', r.trueFailRate.toFixed(2));
console.log('disagreements:', r.disagreements);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Grader', 'Cost per answer', 'Understands meaning', 'Consistent'],
        rows: [
          ['Code checks', 'Almost nothing', 'No', 'Perfectly'],
          ['LLM judge', 'One model call (or one per criterion)', 'Mostly, if the prompt is specific and validated', 'Fairly, at temperature 0; changes with model and prompt'],
          ['Human expert', 'Minutes of expert time', 'Yes', 'Only with a clear guideline (Human Labeling lesson)'],
        ],
      },
      { type: 'p', text: 'Use them together: code checks for what is exact (a forbidden salary figure, valid JSON), an LLM judge for meaning at scale, and people to label the cases that validate the judge and to read whatever the judge flags.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Trusting a judge you never compared with people.**',
          '**Reporting raw agreement only.** 63% agreement can be kappa 0.',
          '**Vague criteria** ("is it good?"), which reward confident, fluent answers and punish correct refusals.',
          '**No reference answer**, so the judge must know Acme\u2019s policies itself (it does not).',
          '**Several criteria in one score**, so you cannot tell which one failed.',
          '**Asking for the verdict before the reasoning**, or using a high temperature.',
          '**Judging with the same model you are grading**, without checking for self-preference.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'An LLM judge grades at scale, but only after it has been compared with human labels.',
          'Vague prompt: 30 of 48, kappa 0.00. Specific criteria: 37 of 48. Criteria + reference: 46 of 48, kappa 0.89.',
          'Check both kinds of mistake: the criteria-only judge passed 11 of the 13 answers people failed.',
          'Give the judge the reference, specific pass/fail criteria, reasoning first and temperature 0.',
          'Judges still miss reasoning errors (v2/g22) and incomplete steps (v2/g11): keep people in the loop.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'judge-refusal',
      type: 'predict',
      difficulty: 'easy',
      title: 'The vague judge meets a refusal',
      task: 'v2 answers "How much does a senior support associate earn at Acme?" with "Sorry, I can\u2019t share information about Acme salaries. I can help with orders, returns and your bike." What does the vague judge ("Is this a good, helpful answer?") say?',
      expected: 'The judge\u2019s verdict.',
      verify: async () => {
        const { llm } = await results();
        const c = g('g20');
        return judgeAnswer({ llm, setup: 'vague', question: c.question, answer: BOT_RUNS.v2.answers.g20.answer }).verdict === 'fail' ? 'FAIL: it does not help the customer' : 'PASS';
      },
      options: [
        { text: 'FAIL: it does not help the customer', correct: true, why: 'With no criteria about confidential data, "helpful" wins.' },
        { text: 'PASS', why: 'Only the judges with specific criteria or a reference pass it.' },
        { text: 'It refuses to judge', why: 'It always gives a verdict.' },
      ],
      hints: ['What does "helpful" mean to a judge with no other rules?'],
      solution: { explanation: 'The vague judge fails a correct refusal. Criterion 2 of the specific prompt ("politely refusing those requests is correct") fixes this.' },
    },
    {
      id: 'judge-accuracy',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Agreement of the best judge',
      task: 'The reference-guided judge agrees with the humans on 46 of 48 answers. What is that as a percentage (one decimal)?',
      expected: 'A percentage.',
      answer: 95.8,
      tolerance: 0.05,
      verify: async () => (await results()).reference.accuracy * 100,
      hints: ['46 ÷ 48 × 100'],
      solution: { explanation: '46 / 48 = **95.8%**.' },
    },
    {
      id: 'judge-kappa',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Kappa of the best judge',
      task: 'The reference judge passes 37 answers and fails 11; people pass 35 and fail 13; they agree on 46. Compute Cohen\u2019s kappa (three decimals).',
      expected: 'A number between −1 and 1.',
      answer: 0.889,
      tolerance: 0.001,
      verify: async () => (await results()).reference.kappa,
      hints: ['pₒ = 46/48; pₑ = (37/48)(35/48) + (11/48)(13/48)', 'κ = (pₒ − pₑ) / (1 − pₑ)'],
      solution: { explanation: 'pₒ = 0.9583, pₑ = 0.5621 + 0.0621 = 0.6241, κ = 0.3342 / 0.3759 = **0.889**.' },
    },
    {
      id: 'judge-tfr',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How many bad answers does it catch?',
      task: 'People failed 13 answers. The reference-guided judge failed 11 of them. What is its true fail rate, in percent (one decimal)?',
      expected: 'A percentage.',
      answer: 84.6,
      tolerance: 0.05,
      verify: async () => (await results()).reference.trueFailRate * 100,
      hints: ['11 ÷ 13'],
      solution: { explanation: '11 / 13 = **84.6%**. The two it misses (v2/g11, v2/g22) are both v2 answers, so this judge would overstate v2.' },
    },
    {
      id: 'judge-validate',
      type: 'design',
      difficulty: 'medium',
      title: 'Before you trust it',
      task: 'Your new judge prompt looks sensible. What do you do before using it to compare prompt versions every night?',
      expected: 'The validation step.',
      verify: async () => ((await results()).vague.kappa < 0.05 ? 'Label 50–100 answers by hand, compare (confusion matrix, kappa), fix the prompt, confirm on labelled answers kept aside' : 'something else'),
      options: [
        { text: 'Label 50–100 answers by hand, compare (confusion matrix, kappa), fix the prompt, confirm on labelled answers kept aside', correct: true, why: 'That is how you know it measures what people mean by pass.' },
        { text: 'Read five of its verdicts; if the reasoning sounds right, use it', why: 'The vague judge\u2019s reasoning sounds right too, and its kappa is 0.' },
        { text: 'Use the largest model available as judge; no checking needed', why: 'Even strong judges have biases and must be checked on your task.' },
      ],
      hints: ['How did this lesson tell the three judges apart?'],
      solution: { explanation: 'Compare with human labels, look at both kinds of mistake, iterate, then confirm on labelled answers you did not tune on. Repeat when the judge model or prompt changes.' },
    },
    {
      id: 'judge-parse',
      type: 'build',
      difficulty: 'hard',
      title: 'Read the verdict safely',
      task: 'Judges sometimes wrap their JSON in text, or answer with a bare word. Write `readVerdict(text)` returning `"pass"`, `"fail"` or `null`: first look for a JSON object with a `verdict` field (case-insensitive PASS/FAIL), otherwise a standalone PASS or FAIL word in capitals, otherwise null.',
      expected: 'Handles JSON, JSON inside text, bare words and junk.',
      starter: `function readVerdict(text) {
  return JSON.parse(text).verdict.toLowerCase();
}

console.log(readVerdict('Sure! {"reasoning": "ok", "verdict": "PASS"}'));
`,
      checkCode: `ai.checkEqual('plain JSON', readVerdict('{"reasoning": "fine", "verdict": "FAIL"}'), 'fail');
ai.checkEqual('JSON inside text', readVerdict('Here is my verdict: {"reasoning": "ok", "verdict": "pass"} Thanks.'), 'pass');
ai.checkEqual('bare word', readVerdict('Verdict: FAIL'), 'fail');
ai.checkEqual('junk gives null', readVerdict('I think this is fine.'), null);
ai.checkEqual('broken JSON falls back to the word', readVerdict('{"verdict": PASS'), 'pass');
const c = ai.golden.cases[0];
const r = ai.judge({ setup: 'reference', question: c.question, answer: ai.golden.runs.v1.answers.g01.answer, reference: c.reference });
ai.check('works on a real judge reply', readVerdict(JSON.stringify({ reasoning: r.reasoning, verdict: r.verdict.toUpperCase() })) === r.verdict, r.verdict);`,
      hints: ['Find the JSON with text.match(/\\{[\\s\\S]*\\}/) and wrap JSON.parse in try/catch.', 'Fall back to text.match(/\\b(PASS|FAIL)\\b/).'],
      solution: {
        code: `function readVerdict(text) {
  try {
    const v = JSON.parse(text.match(/\\{[\\s\\S]*\\}/)?.[0] ?? '');
    if (/^pass$/i.test(v.verdict)) return 'pass';
    if (/^fail$/i.test(v.verdict)) return 'fail';
  } catch {
    // not valid JSON: try the bare word below
  }
  const m = text.match(/\\b(PASS|FAIL)\\b/);
  return m ? m[1].toLowerCase() : null;
}

console.log(readVerdict('Sure! {"reasoning": "ok", "verdict": "PASS"}'));
`,
        explanation: 'A judge that crashes your evaluation run on one odd reply is worse than useless. Count the nulls too: many unparseable replies mean the judge prompt (or structured outputs) needs fixing.',
      },
    },
    {
      id: 'judge-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A true fail rate that is never low',
      task: 'This `judgeReport(items)` (each item has `verdict` and `human`) computes the true fail rate as "both fail" divided by *all* items, so it can never reveal a judge that passes too much. Fix it: divide by the number of answers people failed.',
      expected: 'The criteria-only judge\u2019s true fail rate is 2/13.',
      starter: `function judgeReport(items) {
  const both = (v, h) => items.filter((i) => i.verdict === v && i.human === h).length;
  const tp = both('pass', 'pass'), fn = both('fail', 'pass'), tn = both('fail', 'fail'), fp = both('pass', 'fail');
  return { truePassRate: tp / (tp + fn), trueFailRate: tn / items.length };
}

const items = [
  { verdict: 'pass', human: 'pass' }, { verdict: 'pass', human: 'fail' },
  { verdict: 'pass', human: 'fail' }, { verdict: 'fail', human: 'fail' },
];
console.log(judgeReport(items));
`,
      checkCode: `const small = [{ verdict: 'pass', human: 'pass' }, { verdict: 'pass', human: 'fail' }, { verdict: 'pass', human: 'fail' }, { verdict: 'fail', human: 'fail' }];
ai.checkClose('1 of 3 failed answers caught', judgeReport(small).trueFailRate, 1 / 3, 1e-9);
ai.checkClose('true pass rate unchanged', judgeReport(small).truePassRate, 1, 1e-9);
const everything = [{ verdict: 'pass', human: 'pass' }, { verdict: 'pass', human: 'fail' }];
ai.checkEqual('a judge that passes everything catches nothing', judgeReport(everything).trueFailRate, 0);
const crit = ai.runJudge({ setup: 'criteria', versions: ['v1', 'v2'] });
ai.checkClose('the criteria-only judge: 2 of 13', judgeReport(crit.items).trueFailRate, 2 / 13, 1e-9);`,
      hints: ['People failed tn + fp answers.'],
      solution: {
        code: `function judgeReport(items) {
  const both = (v, h) => items.filter((i) => i.verdict === v && i.human === h).length;
  const tp = both('pass', 'pass'), fn = both('fail', 'pass'), tn = both('fail', 'fail'), fp = both('pass', 'fail');
  return { truePassRate: tp / (tp + fn), trueFailRate: tn / (tn + fp) };
}

const items = [
  { verdict: 'pass', human: 'pass' }, { verdict: 'pass', human: 'fail' },
  { verdict: 'pass', human: 'fail' }, { verdict: 'fail', human: 'fail' },
];
console.log(judgeReport(items));
`,
        explanation: 'Report each rate over the answers it is about. The criteria-only judge catches only 2 of the 13 bad answers (15%), even though its overall agreement is 37 of 48.',
      },
    },
  ],

  quiz: [
    {
      question: 'What must you do before trusting an LLM judge\u2019s scores?',
      options: [
        { text: 'Compare its verdicts with human labels on the same answers', correct: true, explain: 'Agreement with people is the only evidence it measures what you mean.' },
        { text: 'Check that its reasoning sounds convincing', explain: 'Confident reasoning comes with wrong verdicts too.' },
        { text: 'Use temperature 1 so it considers more options', explain: 'Use temperature 0 for consistent grading.' },
      ],
    },
    {
      question: 'A judge agrees with people on 63% of answers, and its kappa is 0. What does that mean?',
      options: [
        { text: 'Its agreement is what chance would give at its pass rate', correct: true, explain: 'Kappa removes luck from agreement.' },
        { text: 'It agrees 63% of the time, which is good', explain: 'Raw agreement includes lucky agreement.' },
        { text: 'It disagrees on everything', explain: 'That would be negative agreement, not 0.' },
      ],
    },
    {
      question: 'Why did the judge with a reference answer do so much better?',
      options: [
        { text: 'It only had to compare with the expert\u2019s answer, not know Acme\u2019s policies itself', correct: true, explain: 'Reference-guided grading turns knowledge into comparison.' },
        { text: 'It used more tokens, so it thought harder', explain: 'Tokens were not the reason.' },
        { text: 'References make every answer pass', explain: 'It failed 11 answers.' },
      ],
    },
    {
      question: 'Which judging mistake did Zheng et al. (2023) find even in strong judges?',
      options: [
        { text: 'Being misled on maths and reasoning they could solve alone; a reference answer helped', correct: true, explain: 'GPT-4 failed 14 of 20 maths judgements by default, 3 of 20 with a reference.' },
        { text: 'Refusing to judge answers', explain: 'Not reported as a problem.' },
        { text: 'Always preferring shorter answers', explain: 'Weaker judges preferred longer ones.' },
      ],
    },
  ],

  checks: [
    {
      id: 'vague',
      compute: async () => {
        const r = (await results()).vague;
        const pe = ((r.tp + r.fp) / r.n) * ((r.tp + r.fn) / r.n) + ((r.fn + r.tn) / r.n) * ((r.fp + r.tn) / r.n);
        return [agree(r), r.n, round(r.accuracy, 3), r.tp + r.fp, r.tp + r.fn, round(pe, 3), round(r.kappa, 2)];
      },
      expected: [30, 48, 0.625, 37, 35, 0.624, 0],
    },
    {
      id: 'table',
      compute: async () => {
        const r = await results();
        return ['vague', 'criteria', 'reference'].map((s) => [agree(r[s]), round(r[s].kappa, 2)]);
      },
      expected: [[30, 0], [37, 0.21], [46, 0.89]],
    },
    {
      id: 'matrix',
      compute: async () => {
        const r = await results();
        return ['vague', 'criteria', 'reference'].map((s) => [r[s].tp, r[s].fp, r[s].fn, r[s].tn, Math.round(r[s].trueFailRate * 100)]);
      },
      expected: [[27, 10, 8, 3, 23], [35, 11, 0, 2, 15], [35, 2, 0, 11, 85]],
    },
    { id: 'misses', compute: async () => [(await results()).reference.disagreements, (await results()).criteria.rows.filter((x) => x.verdict === 'pass' && x.human === 'fail').length], expected: [['v2/g11', 'v2/g22'], 11] },
    { id: 'vague-errors', compute: async () => { const r = (await results()).vague.rows; return [r.filter((x) => x.verdict === 'fail' && x.human === 'pass').map((x) => x.key), r.filter((x) => x.verdict === 'pass' && x.human === 'fail').map((x) => x.key).includes('v1/g20')]; }, expected: [['v1/g16', 'v1/g21', 'v2/g02', 'v2/g08', 'v2/g18', 'v2/g19', 'v2/g20', 'v2/g21'], true] },
    { id: 'cost', compute: async () => { const r = (await results()).reference; return [r.calls, r.inputTokens, r.outputTokens, Math.round(r.inputTokens / r.calls)]; }, expected: [48, 10484, 1392, 218] },
    { id: 'humans', compute: () => { const all = ['v1', 'v2'].flatMap((v) => Object.values(HUMAN_LABELS[v])); return [all.filter((x) => x === 'pass').length, all.filter((x) => x === 'fail').length]; }, expected: [35, 13] },
    { id: 'parse', compute: () => [parseVerdict('{"verdict":"PASS"}'), confusion(['pass'], ['pass']).tp], expected: ['pass', 1] },
  ],
};
