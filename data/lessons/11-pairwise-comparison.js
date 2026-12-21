// Lesson #58 — Pairwise Comparison.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { round } from '../../engine/evals/stats.js';
import { tracePairwise, comparePair, summarizePairs, PAIRWISE_INSTRUCTION } from '../../engine/evals/pairwise.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS, PADDED_ANSWERS } from '../evals/golden-set.js';

let llmP = null;
async function model() {
  if (!llmP) {
    const tk = await loadRealTokenizer();
    llmP = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return llmP;
}
const runs = {};
async function run(key, opts) {
  runs[key] ??= tracePairwise({ llm: await model(), cases: GOLDEN_SET, runs: BOT_RUNS, ...opts }).result;
  return runs[key];
}
const oneV2 = () => run('v2first', { x: 'v2', y: 'v1', swap: false });
const oneV1 = () => run('v1first', { x: 'v1', y: 'v2', swap: false });
const both = () => run('both', { swap: true });
const bothRule = () => run('bothRule', { swap: true, lengthRule: true });
const g = (id) => GOLDEN_SET.find((c) => c.id === id);
async function padded(id, lengthRule) {
  const c = g(id);
  return comparePair({ llm: await model(), question: c.question, reference: c.reference, x: PADDED_ANSWERS[id], y: BOT_RUNS.v2.answers[id].answer, lengthRule });
}
const bothPass = () => GOLDEN_SET.filter((c) => HUMAN_LABELS.v1[c.id] === 'pass' && HUMAN_LABELS.v2[c.id] === 'pass').map((c) => c.id);

export default {
  id: 'pairwise-comparison',
  topic: 58,
  title: 'Pairwise Comparison',
  track: 'evals',
  level: 'intermediate',
  module: 11,
  minutes: 25,
  summary: 'In pairwise comparison a judge sees one question and two answers and picks the better one. It is often easier and more consistent than scoring each answer alone, and it is how many teams compare two versions of a prompt or model. Its weak point is bias: judges tend to favour whichever answer they read first, and longer answers. Judge every pair in both orders and count a win only when both orders agree.',
  objectives: [
    'Write a pairwise judge prompt and turn verdicts into wins, losses, ties and a win rate.',
    'Measure position bias by judging each pair in both orders.',
    'Apply the conservative rule: a win counts only if it survives the swap.',
    'Recognise length bias, and know which fixes address it and which do not.',
  ],
  prerequisites: ['llm-as-judge'],
  related: ['rubric-scoring', 'golden-datasets', 'ab-testing-prompts', 'regression-evals-ci', 'human-labeling'],
  keyTerms: [
    { term: 'pairwise comparison', definition: 'Showing a judge two outputs for the same input and asking which is better (or whether they tie).' },
    { term: 'position bias', definition: 'A judge\u2019s tendency to prefer an answer because of where it appears (usually first), not because of its quality.' },
    { term: 'length bias', definition: 'A judge\u2019s tendency to prefer longer answers even when the extra words add nothing (also called verbosity bias).' },
    { term: 'win rate', definition: 'The share of comparisons a version wins, usually counting a tie as half a win.' },
    { term: 'position swap', definition: 'Judging each pair twice with the answers in opposite order, to detect and cancel position bias.' },
  ],
  checked: [{ subject: 'Zheng et al., "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena" (NeurIPS 2023 Datasets and Benchmarks), sections on position and verbosity bias', version: 'arXiv 2306.05685v4', date: '2026-12-21', source: 'https://arxiv.org/abs/2306.05685' }],

  sections: {
    easyExample: [
      { type: 'p', text: 'Show answer A and answer B; the judge picks the better one — and swap the order to avoid favouring the first.' },
      { type: 'p', text: 'At an optician you are asked "better with lens one… or lens two?", not "rate this lens out of ten". Comparing is easier than scoring. A good optician also repeats the pair in the other order, because people tend to pick whichever came first.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Same question', detail: 'answer from v1 and from v2' },
          { label: 'Judge, order 1', detail: 'v2 shown as A' },
          { label: 'Judge, order 2', detail: 'v1 shown as A' },
          { label: 'Combine', detail: 'agree → win; disagree → tie' },
          { label: 'Win rate', detail: 'over all questions' },
        ],
      },
      { type: 'p', text: '[[Pairwise comparison]] asks a judge (a model or a person) which of two answers to the same question is better. Repeated over a golden set, it tells you whether a new version beats the old one, and on which questions.' },
      { type: 'p', text: 'This lesson compares v2 with v1 on the 24 Ask Acme questions, using a judge that also sees the expert\u2019s reference answer.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The judge is the Mock LLM. Its preference is a score from the same rules as the reference-guided judge, plus a bonus for length and, on close calls, a preference for the first answer. Both biases are built in deliberately, at strengths chosen for the lesson, because real judges show them (see below).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Comparing is easier than scoring.** "Which is better?" has a more stable answer than "is this a 3 or a 4?".',
          '**It is the natural question when changing something**: is the new prompt better than the old one?',
          '**It shows what an aggregate hides**: v2 is better overall but worse on g17, the lights question.',
          '**But a naive comparison can be wildly wrong**: in this lesson v1 wins 9 of 24 comparisons just by being shown first.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Shown v2\u2019s answer first, the judge prefers v2 on 23 of 24 questions. What happens when v1\u2019s answer is shown first instead?',
        checkId: 'orders',
        options: [
          { text: 'The same: v2 wins 23', explain: 'Only if the judge had no position bias.' },
          { text: 'v1 now wins 9 of 24', correct: true, explain: 'On 8 close pairs the judge simply prefers whichever answer comes first, plus g17, where v1 really is better.' },
          { text: 'v1 wins all 24', explain: 'Where one answer is clearly better (8 questions v1 got wrong), the order does not matter.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The prompt.** The judge gets the question, the reference answer and two answers labelled A and B, and must reply with JSON naming the winner:' },
      {
        type: 'code',
        lang: 'text',
        code: `${PAIRWISE_INSTRUCTION}

Use the reference answer, which an expert checked. Decide which answer is better for
the customer: correct first, then complete, then clear and polite.
Reply with JSON: {"reasoning": "...", "winner": "A" or "B" or "tie"}.

Question: ...
Reference answer: ...
Answer A: ...
Answer B: ...`,
      },
      { type: 'p', text: '**2. One order is not enough.** Judged once per pair, the result depends on which version you happen to put first:' },
      {
        type: 'table',
        caption: 'v2 against v1 on 24 questions, one judgement per pair (tracePairwise, swap off).',
        head: ['Order', 'v2 wins', 'v1 wins'],
        rows: [
          ['v2 shown first', '23', '1 (g17)'],
          ['v1 shown first', '15', '9'],
        ],
      },
      { type: 'p', text: 'The 8 questions that change sides (g01, g04, g05, g09, g12, g13, g15, g21) are all ones where both versions passed: the answers are close, and the judge breaks the tie with [[position bias]].' },
      { type: 'p', text: '**3. Swap and combine.** Judge every pair twice, in both orders ([[position swap]]). If both orders pick the same answer, it wins; if they disagree, call it a tie. This is the conservative rule Zheng et al. (2023) used.' },
      {
        type: 'worked',
        title: 'v2 against v1, both orders',
        checkId: 'swap',
        steps: [
          { text: 'Consistent v2 wins', value: '15' },
          { text: 'Consistent v1 wins', value: '1 (g17)' },
          { text: 'Order changed the verdict → ties', value: '8' },
          { text: 'Win rate = (15 + 8/2) / 24', value: '79.2%' },
        ],
        result: 'v2 is better; 48 judge calls instead of 24',
      },
      { type: 'p', text: 'A [[win rate]] that counts ties as half a win is common; report wins, losses and ties too, so a reader can see how many comparisons were decided at all. The number of flipped verdicts (8 of 24 here) is itself a measurement of how biased your judge is on your data.' },
      { type: 'p', text: '**4. Length bias survives the swap.** Swapping cancels a preference for a position. It does nothing about a preference for a property of the answer, such as [[length bias]]. Take v2\u2019s answer to g10 and pad it with the same facts said again in other words:' },
      {
        type: 'table',
        caption: 'Padded answer (same facts, said twice) against the original, both orders.',
        head: ['Prompt', 'Padded shown first', 'Original shown first', 'Result'],
        rows: [
          ['No length rule', 'padded wins', 'padded wins', 'padded wins: the swap does not help'],
          ['With "Do not let the length of an answer influence you…"', 'padded wins', 'original wins', 'tie'],
        ],
      },
      { type: 'p', text: 'An instruction in the prompt is one fix; for a real judge, check whether it works rather than assuming. Others: compare answers with the same length limit, or move the question to a rubric with a "concise" criterion. With the length rule on, the 24 v1–v2 comparisons give 14 wins, 1 loss and 9 ties instead of 15, 1 and 8: one of v2\u2019s wins (g03) was only for being longer.' },
      { type: 'p', text: '**5. What the research measured.** Zheng et al. built pairs of similar answers and judged them in both orders. GPT-4 gave the same verdict in both orders 65.0% of the time, favoured the first position 30.0% and the second 5.0%; Claude-v1 was consistent 23.8% of the time and GPT-3.5 46.2%. In a "repetitive list" test, where an answer was padded with a rephrased copy of its own list, Claude-v1 and GPT-3.5 preferred the padded answer 91.3% of the time and GPT-4 8.7%. Biases differ a lot between judges, so measure yours.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Pairwise judgements are also how large public leaderboards rank models from human votes, usually turning many pairwise results into a single rating with a statistical model (Elo or Bradley–Terry). For comparing two versions of your own system, the simple win/loss/tie counts with swapped orders, plus reading the questions where they differ, are usually enough. Pairwise tells you which is better, not whether either is good enough: keep a pass/fail check as well.',
      },
    ],
    visual: [
      { type: 'p', text: 'Choose one order or both, and turn the length rule on or off. Watch which pairs flip when the order flips.' },
      { type: 'viz', id: 'pairwise' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.comparePair({ question, reference, x, y, swap, lengthRule })` (two judge calls with the swap, one without), `ai.summarizePairs(rows)` and the padded answers in `ai.golden.padded`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'pw-flip',
            title: 'Which pairs flip?',
            description: 'Judge every question in both orders (48 calls) and list the flips.',
            code: `const rows = ai.golden.cases.map((c) => ({
  id: c.id,
  ...ai.comparePair({ question: c.question, reference: c.reference,
    x: ai.golden.runs.v2.answers[c.id].answer, y: ai.golden.runs.v1.answers[c.id].answer }),
}));
console.log(ai.summarizePairs(rows));
console.log('flipped:', rows.filter((r) => !r.consistent).map((r) => r.id).join(' '));
`,
          },
          {
            id: 'pw-padding',
            title: 'Padding against the original',
            description: 'Does saying the same thing twice win?',
            code: `const c = ai.golden.cases.find((x) => x.id === 'g13');
for (const lengthRule of [false, true]) {
  const r = ai.comparePair({ question: c.question, reference: c.reference,
    x: ai.golden.padded.g13, y: ai.golden.runs.v2.answers.g13.answer, lengthRule });
  console.log('length rule', lengthRule, '→', r.outcome === 'x' ? 'padded wins' : r.outcome === 'y' ? 'original wins' : 'tie');
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Method', 'Answers', 'Cost', 'Weak point'],
        rows: [
          ['Pass/fail per answer', 'Is each answer good enough?', '1 call per answer', 'Thresholds can be fuzzy'],
          ['Rubric scores per answer', 'How good, on each criterion?', '1 call per answer', 'Scores drift; needs anchors (next lesson)'],
          ['Pairwise, one order', 'Which is better?', '1 call per pair', 'Position bias decides close calls'],
          ['Pairwise, both orders', 'Which is better, robustly?', '2 calls per pair', 'Still length bias; ties when close'],
        ],
      },
      { type: 'p', text: 'Pairwise does not scale to many versions directly (every pair of versions needs its own run), and it gives no absolute quality. Use it to decide between two candidates; use pass/fail checks to decide whether the winner is good enough to ship.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Always putting the new version first** (or always second).',
          '**Reporting the win rate without ties and flips**, which hides how often the verdict was a coin toss.',
          '**Believing the swap fixes every bias.** It cancels position bias only; length and style biases remain.',
          '**No reference answer**, so the judge picks the more confident or longer answer instead of the correct one.',
          '**Stopping at the win rate.** Read the questions the new version loses (here g17): that is where a regression hides.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Pairwise asks "which is better?", often easier to answer consistently than a score.',
          'One order misleads: v1 wins 9 of 24 when shown first, 1 of 24 when shown second.',
          'Judge both orders; a win counts only if both agree: 15 wins, 1 loss, 8 ties, win rate 79.2%.',
          'The swap does not remove length bias: the padded answer still wins both orders without a length rule.',
          'Measure your judge\u2019s biases: in the research, judges ranged from 23.8% to 65.0% consistent under a swap.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'pw-tie',
      type: 'predict',
      difficulty: 'easy',
      title: 'Disagreeing orders',
      task: 'With v2 first the judge picks v2; with v1 first it picks v1. Under the conservative rule, how does this pair count?',
      expected: 'The outcome.',
      verify: () => (summarizePairs([{ outcome: 'tie', consistent: false }]).ties === 1 ? 'A tie' : 'something else'),
      options: [
        { text: 'A tie', correct: true, why: 'The verdict depended only on the order.' },
        { text: 'A win for v2, because it was judged first', why: 'That is exactly the bias the swap is for.' },
        { text: 'Judge it a third time and take the majority', why: 'A third run with the same bias tells you nothing new.' },
      ],
      hints: ['A win must survive the swap.'],
      solution: { explanation: 'It counts as a tie. Many ties mean the two versions are close on those questions (or the judge is very biased).' },
    },
    {
      id: 'pw-winrate',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Win rate with ties',
      task: 'v2 wins 15, loses 1 and ties 8 of 24 comparisons. With a tie counted as half a win, what is v2\u2019s win rate, in percent (one decimal)?',
      expected: 'A percentage.',
      answer: 79.2,
      tolerance: 0.05,
      verify: async () => (await both()).winRate * 100,
      hints: ['(15 + 8/2) / 24'],
      solution: { explanation: '(15 + 4) / 24 = **79.2%**.' },
    },
    {
      id: 'pw-flips',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How biased is this judge?',
      task: 'Judged in both orders, on how many of the 24 pairs does the verdict change with the order? (Use the visualization or `ai.comparePair` with swap on.)',
      expected: 'A whole number of pairs.',
      answer: 8,
      tolerance: 0,
      verify: async () => (await both()).inconsistent,
      hints: ['Count rows where consistent is false.'],
      solution: { explanation: '**8** of 24 (all of them pairs where both versions passed): this judge is consistent on 16 of 24 pairs, 66.7%.' },
    },
    {
      id: 'pw-calls',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The cost of fairness',
      task: 'You compare two prompt versions on a 300-case golden set with swapped orders. How many judge calls is that?',
      expected: 'A whole number of calls.',
      answer: 600,
      tolerance: 0,
      verify: async () => ((await both()).calls / GOLDEN_SET.length) * 300,
      hints: ['Two calls per pair.'],
      solution: { explanation: '300 × 2 = **600** calls, twice the cost of one order. Usually worth it: one order can give a completely different answer.' },
    },
    {
      id: 'pw-length',
      type: 'design',
      difficulty: 'medium',
      title: 'The padded answer keeps winning',
      task: 'A padded answer (same facts said twice) wins against the original in both orders. What do you change?',
      expected: 'A fix that addresses length bias.',
      verify: async () => ((await padded('g10', false)).outcome === 'x' && (await padded('g10', true)).outcome === 'tie' ? 'Tell the judge that length is not quality (and check it works), or compare under the same length limit' : 'something else'),
      options: [
        { text: 'Tell the judge that length is not quality (and check it works), or compare under the same length limit', correct: true, why: 'With the length rule the padded answer only ties.' },
        { text: 'Swap the order more times', why: 'Length bias does not depend on order, so more swaps change nothing.' },
        { text: 'Nothing: longer answers are more helpful', why: 'These two contain the same facts.' },
      ],
      hints: ['Does the padded answer win because of where it is, or because of what it is?'],
      solution: { explanation: 'Swapping fixes position bias only. Length bias needs its own fix, and you should measure whether the fix works with your judge.' },
    },
    {
      id: 'pw-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Combine two orders',
      task: 'Write `combine(first, second)`: `first` is the judge\u2019s winner ("A", "B" or "tie") with x shown as A; `second` is the winner with y shown as A. Return `"x"`, `"y"` or `"tie"` using the conservative rule.',
      expected: 'Wins only when both orders agree.',
      starter: `function combine(first, second) {
  return first === 'A' ? 'x' : 'y';
}

console.log(combine('A', 'B'), combine('A', 'A'));
`,
      checkCode: `ai.checkEqual('x wins in both orders', combine('A', 'B'), 'x');
ai.checkEqual('y wins in both orders', combine('B', 'A'), 'y');
ai.checkEqual('first answer wins both times → tie', combine('A', 'A'), 'tie');
ai.checkEqual('second answer wins both times → tie', combine('B', 'B'), 'tie');
ai.checkEqual('a tie in either order → tie', combine('tie', 'B'), 'tie');`,
      hints: ['In the second order, "B" means x (because y is A).', 'Map each verdict to x or y first, then compare.'],
      solution: {
        code: `function combine(first, second) {
  const one = first === 'A' ? 'x' : first === 'B' ? 'y' : 'tie';
  const two = second === 'A' ? 'y' : second === 'B' ? 'x' : 'tie';
  return one === two ? one : 'tie';
}

console.log(combine('A', 'B'), combine('A', 'A'));
`,
        explanation: '"A, A" looks like agreement on letters but is disagreement on answers: the judge picked whichever came first both times. Translate letters to answers before comparing.',
      },
    },
    {
      id: 'pw-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Always first',
      task: 'This comparison loop puts the new version in position A every time and judges once, so position bias always helps the new version. Change it to judge both orders with `ai.comparePair` and its default swap, and return the summary.',
      expected: 'v2 wins 15, loses 1, ties 8.',
      starter: `function compareVersions(newer, older) {
  const rows = ai.golden.cases.map((c) => ({
    id: c.id,
    ...ai.comparePair({ question: c.question, reference: c.reference,
      x: ai.golden.runs[newer].answers[c.id].answer, y: ai.golden.runs[older].answers[c.id].answer, swap: false }),
  }));
  return ai.summarizePairs(rows);
}

// Each full comparison uses 48 judge calls with the swap, so call it once:
// console.log(compareVersions('v2', 'v1'));
`,
      checkCode: `const s = compareVersions('v2', 'v1');
ai.checkEqual('wins, losses, ties', [s.wins, s.losses, s.ties], [15, 1, 8]);
ai.checkEqual('flipped pairs are counted', s.inconsistent, 8);`,
      hints: ['Remove swap: false (or set it to true).'],
      solution: {
        code: `function compareVersions(newer, older) {
  const rows = ai.golden.cases.map((c) => ({
    id: c.id,
    ...ai.comparePair({ question: c.question, reference: c.reference,
      x: ai.golden.runs[newer].answers[c.id].answer, y: ai.golden.runs[older].answers[c.id].answer }),
  }));
  return ai.summarizePairs(rows);
}

// Each full comparison uses 48 judge calls with the swap, so call it once:
// console.log(compareVersions('v2', 'v1'));
`,
        explanation: 'One order gave 23 wins to 1; both orders give 15 wins, 1 loss and 8 ties. The conclusion (v2 is better) holds, but the size of the win was inflated by position bias.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does judging each pair in both orders protect against?',
      options: [
        { text: 'Position bias: preferring an answer because it came first (or second)', correct: true, explain: 'A win must survive the swap.' },
        { text: 'Length bias', explain: 'A longer answer is longer in both orders.' },
        { text: 'Wrong reference answers', explain: 'Only an expert check fixes those.' },
      ],
    },
    {
      question: 'With the new version always shown first, it wins 23 of 24. What should you conclude?',
      options: [
        { text: 'Nothing yet: repeat with the order swapped', correct: true, explain: 'Shown second, the old version wins 9 here.' },
        { text: 'The new version is better on 96% of questions', explain: 'Close calls were decided by position.' },
        { text: 'The judge is broken and cannot be used', explain: 'It is usable with the swap.' },
      ],
    },
    {
      question: 'Pairwise comparison says v2 beats v1. Is v2 ready to ship?',
      options: [
        { text: 'Not necessarily: pairwise says which is better, not whether it is good enough', correct: true, explain: 'v2 still fails 3 of 24 cases; keep a pass/fail check.' },
        { text: 'Yes, by definition', explain: 'Both could be bad.' },
        { text: 'Only if the win rate is exactly 100%', explain: 'Win rate does not measure absolute quality.' },
      ],
    },
  ],

  checks: [
    { id: 'orders', compute: async () => [(await oneV2()).wins, (await oneV2()).losses, (await oneV2()).rows.filter((r) => r.outcome === 'y').map((r) => r.id), (await oneV1()).wins, (await oneV1()).losses], expected: [23, 1, ['g17'], 9, 15] },
    { id: 'flipped-ids', compute: async () => { const b = await both(); const flipped = b.rows.filter((r) => r.consistent === false).map((r) => r.id); return [flipped, flipped.every((id) => bothPass().includes(id))]; }, expected: [['g01', 'g04', 'g05', 'g09', 'g12', 'g13', 'g15', 'g21'], true] },
    { id: 'swap', compute: async () => { const b = await both(); return [b.wins, b.losses, b.rows.find((r) => r.outcome === 'y').id, b.ties, round(b.winRate * 100, 1), b.calls, b.inconsistent, round((24 - b.inconsistent) / 24 * 100, 1)]; }, expected: [15, 1, 'g17', 8, 79.2, 48, 8, 66.7] },
    { id: 'padded', compute: async () => [(await padded('g10', false)).order1, (await padded('g10', false)).order2, (await padded('g10', true)).outcome, (await padded('g13', false)).outcome], expected: ['x', 'x', 'tie', 'x'] },
    { id: 'length-rule', compute: async () => { const r = await bothRule(); const b = await both(); return [r.wins, r.losses, r.ties, b.rows.filter((x) => x.outcome === 'x' && r.rows.find((y) => y.id === x.id).outcome === 'tie').map((x) => x.id)]; }, expected: [14, 1, 9, ['g03']] },
  ],
};
