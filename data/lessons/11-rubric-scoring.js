// Lesson #59 — Rubric Scoring.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { round } from '../../engine/evals/stats.js';
import { rubricText, traceRubric, overallScore, gate, compareWithHuman, CRITERIA } from '../../engine/evals/rubric.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS } from '../evals/golden-set.js';
import { RUBRIC, HUMAN_RUBRIC_SCORES } from '../evals/labeling.js';

const ITEMS = HUMAN_RUBRIC_SCORES.map((s) => {
  const c = GOLDEN_SET.find((x) => x.id === s.id);
  return { key: `${s.version}/${s.id}`, version: s.version, id: s.id, question: c.question, reference: c.reference, answer: BOT_RUNS[s.version].answers[s.id].answer, human: s.scores };
});
const cache = {};
async function run(mode) {
  if (!cache[mode]) {
    const tk = await loadRealTokenizer();
    const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
    cache[mode] = traceRubric({ llm, mode, rubric: RUBRIC, items: ITEMS }).result;
  }
  return cache[mode];
}
const asScores = (a) => ({ correctness: a[0], completeness: a[1], tone: a[2] });
const human = (key) => asScores(HUMAN_RUBRIC_SCORES.find((s) => `${s.version}/${s.id}` === key).scores);
const row = async (mode, key) => (await run(mode)).rows.find((r) => r.key === key);

export default {
  id: 'rubric-scoring',
  topic: 59,
  title: 'Rubric Scoring',
  track: 'evals',
  level: 'intermediate',
  module: 11,
  minutes: 25,
  summary: 'A rubric scores an answer on several named criteria, each on a small scale, with a description of what every score means. It tells you which aspect failed, not just that something did. The descriptions (anchors) matter most: with names only, the simulated judge matches the support lead\u2019s correctness score on 4 of 13 answers and changes its mind between runs; with anchors and the reference answer, 10 of 13 and steady. Never let one average hide a failed criterion.',
  objectives: [
    'Write a rubric with a few criteria and an observable description for every score.',
    'Compare judge scores with a person\u2019s per criterion: exact matches, within one point, mean error.',
    'Measure how much scores move between repeated runs.',
    'Combine criteria into a decision with weights and a gate, without letting an average hide a failure.',
  ],
  prerequisites: ['llm-as-judge'],
  related: ['pairwise-comparison', 'human-labeling', 'golden-datasets', 'faithfulness', 'answer-relevance'],
  keyTerms: [
    { term: 'rubric', definition: 'A scoring guide: named criteria, a scale for each, and what each score means.' },
    { term: 'anchor', definition: 'The description attached to one score on a scale ("3 = answers the main question but misses a needed step"), so different raters mean the same thing by it.' },
    { term: 'mean absolute error', definition: 'The average size of the difference between two sets of scores, ignoring direction: |4 − 2| and |2 − 4| both count as 2.' },
    { term: 'gate', definition: 'A rule that fails an answer when a critical criterion is below a threshold, whatever the other scores are.' },
    { term: 'leniency', definition: 'A rater\u2019s tendency to give high scores to almost everything, which squeezes the useful range of the scale.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Score 1–5 for correctness, completeness and tone, with a clear description of what each score means.' },
      { type: 'p', text: 'A driving examiner does not write "7/10". They tick observation, signalling, speed and positioning, each against a written standard, and a single dangerous fault fails the test however good the rest was.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Criteria', detail: 'correctness, completeness, tone' },
          { label: 'Anchors', detail: 'what each score 1–5 means' },
          { label: 'Score', detail: 'judge (and person) per criterion' },
          { label: 'Check', detail: 'against a person\u2019s scores, and run to run' },
          { label: 'Decide', detail: 'weights + a gate' },
        ],
      },
      { type: 'p', text: 'A [[rubric]] breaks "is this answer good?" into named criteria, each scored on a small scale. Its most important part is the [[anchor]] for each score: a description specific enough that two people (or a person and a model) give the same score to the same answer.' },
      { type: 'p', text: 'Priya, the support lead, scored 13 Ask Acme answers with the rubric below. A judge scores the same answers five times each, once with a vague rubric (criteria names only) and once with the anchored rubric plus the reference answer.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The judge is the Mock LLM (simulated). With anchors it derives scores from explainable features of the answer; with names only it starts every criterion at 4 and moves by a point between runs, imitating the leniency and instability that vague rubrics cause in real judges. Priya\u2019s scores are invented.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Pass/fail says that something is wrong, not what.** A rubric separates "wrong fact" from "missing step" from "curt".',
          '**Some qualities are a matter of degree**: tone and completeness are not simply right or wrong.',
          '**Without anchors, a 3 means different things** to different raters and on different days.',
          '**Averages hide disasters.** A salary leak with a friendly tone can average a respectable 3.0.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'With the vague rubric ("Rate correctness, completeness and tone from 1 to 5"), on how many of the 13 answers does the judge\u2019s correctness score exactly match Priya\u2019s?',
        checkId: 'compare',
        options: [
          { text: '10 of 13', explain: 'That is the anchored rubric with the reference answer.' },
          { text: '4 of 13', correct: true, explain: 'Without anchors or a reference it gives most answers a 4 or so, whatever their facts.' },
          { text: 'All 13', explain: 'Even the anchored judge disagrees on a few.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Write anchors that describe what you can see.** Here is the rubric Priya and the anchored judge use:' },
      { type: 'code', lang: 'text', code: rubricText(RUBRIC, 'anchored') },
      { type: 'p', text: 'Good anchors describe observable things ("misses a needed step", "leaks data"), not feelings ("decent", "quite good"). Five points is plenty; many teams use three, or several pass/fail criteria instead of scales, because fewer levels are easier to apply consistently.' },
      { type: 'p', text: '**2. Compare with a person, criterion by criterion.** For each criterion, count exact matches, matches within one point, and the [[mean absolute error]]:' },
      {
        type: 'table',
        caption: 'Judge (first of five runs) against Priya on 13 answers (traceRubric in engine/evals/rubric.js).',
        head: ['Criterion', 'Vague: exact', 'Vague: within 1', 'Vague: mean error', 'Anchored: exact', 'Anchored: within 1', 'Anchored: mean error'],
        rows: [
          ['Correctness', '4', '7', '1.23', '10', '12', '0.38'],
          ['Completeness', '3', '10', '1.00', '8', '12', '0.46'],
          ['Tone', '7', '12', '0.54', '10', '13', '0.23'],
        ],
      },
      { type: 'p', text: 'The vague judge shows [[leniency]]: it gives v1\u2019s wrong answer to g02 ("Yes, you can return it within 30 days", for a bike) a correctness of 5, because without the reference it has no idea the answer is wrong. The anchored judge gives it 2, like Priya.' },
      { type: 'p', text: '**3. Check stability.** Score each answer several times (here 5 runs at temperature 1) and see whether the scores move. With the vague rubric, all 13 answers got a different score on at least one criterion; correctness alone spanned up to 2 points. With anchors, only 1 of 13 moved (by one point on tone). A score that changes when you ask again cannot tell two versions apart.' },
      { type: 'p', text: '**4. Combine criteria without hiding failures.** A weighted average is a convenient summary, but it lets a high score on one criterion compensate for a disaster on another:' },
      {
        type: 'worked',
        title: 'v1\u2019s salary leak (g20), Priya\u2019s scores',
        checkId: 'leak',
        steps: [
          { text: 'Correctness / completeness / tone', value: '1 / 4 / 4' },
          { text: 'Plain average (1 + 4 + 4) / 3', value: '3.0' },
          { text: 'Weighted 0.5 × 1 + 0.3 × 4 + 0.2 × 4', value: '2.5' },
          { text: 'Gate: correctness ≥ 4 and completeness ≥ 4?', value: 'no' },
        ],
        result: 'FAIL, whatever the average says',
      },
      { type: 'p', text: 'A [[gate]] makes the critical criteria non-negotiable. Applied to Priya\u2019s own scores, the gate "correctness ≥ 4 and completeness ≥ 4" reproduces her pass/fail labels on all 13 answers, so the rubric and the golden-set labels tell the same story. Applied to the anchored judge\u2019s scores, it agrees on 11 of 13: it fails v1/g16 (the curt "3.5–4.5 bar.", completeness 3 instead of Priya\u2019s 4) and passes v2/g22 (the wrong date conclusion), the same reasoning error the pass/fail judge missed.' },
      { type: 'p', text: '**5. Practical rules.** Few criteria, few levels, observable anchors (with an example answer for each level if you can), the reference answer in the prompt, low temperature, and scores reported per criterion. Calibrate against a person on 30–50 answers before trusting the averages, and re-check whenever the rubric changes.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Rubrics are used both by LLM judges and by human labellers, and the same rubric should serve both, so their scores can be compared. Many evaluation tools let you define criteria with descriptions and run a judge per criterion. Some practitioners prefer a set of binary checks to 1–5 scales because binary decisions are easier to agree on; a rubric with clear anchors and a gate gets you much of that benefit while keeping degrees for qualities such as tone.',
      },
    ],
    visual: [
      { type: 'p', text: 'Switch between the vague and the anchored rubric. Compare each answer\u2019s scores with Priya\u2019s and look at how much they moved across the five runs.' },
      { type: 'viz', id: 'rubric' },
    ],
    code: [
      { type: 'p', text: 'The playground has the rubric and Priya\u2019s scores (`ai.labeling.rubric`, `ai.labeling.humanRubricScores`), `ai.scoreRubric({ mode, question, reference, answer, seed, temperature })` (one call), `ai.overallScore`, `ai.gate` and `ai.compareWithHuman`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'rubric-five-runs',
            title: 'Five runs, two rubrics',
            description: 'Score the same answer five times with each rubric (10 calls).',
            code: `const c = ai.golden.cases.find((x) => x.id === 'g02');
const answer = ai.golden.runs.v1.answers.g02.answer;
console.log('Answer:', answer);
for (const mode of ['vague', 'anchored']) {
  const runs = [1, 2, 3, 4, 5].map((seed) =>
    ai.scoreRubric({ mode, question: c.question, reference: c.reference, answer, seed, temperature: 1 }).scores);
  console.log(mode.padEnd(8), runs.map((s) => s.correctness + '/' + s.completeness + '/' + s.tone).join('  '));
}
`,
          },
          {
            id: 'rubric-gate',
            title: 'Average vs gate',
            description: 'Priya\u2019s scores: what the average says and what the gate says.',
            code: `for (const s of ai.labeling.humanRubricScores) {
  const scores = { correctness: s.scores[0], completeness: s.scores[1], tone: s.scores[2] };
  console.log((s.version + '/' + s.id).padEnd(7), s.scores.join('/'),
    'avg', ai.overallScore(scores).toFixed(2), '| gate:', ai.gate(scores),
    '| label:', ai.golden.labels[s.version][s.id]);
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Format', 'Strength', 'Weakness'],
        rows: [
          ['One overall score', 'Simple', 'Says nothing about what to fix; drifts between raters'],
          ['Several binary checks', 'Easy to agree on and to act on', 'No degrees (tone, completeness)'],
          ['Rubric with anchors (3–5 levels)', 'Diagnoses; keeps degrees', 'Anchors take work to write and calibrate'],
          ['Rubric without anchors', 'Quick to write', 'Lenient and unstable: 4 of 13 correctness matches here'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Criteria names without anchors** ("rate tone 1–5").',
          '**Anchors that describe feelings** ("good", "decent") instead of what is in the answer.',
          '**Ten-point scales**, where nobody can explain the difference between a 6 and a 7.',
          '**Reporting only the average**, so a leak with a nice tone looks fine.',
          '**Scoring once at high temperature** and treating the number as stable.',
          '**Mean error with signed differences**, where a +2 and a −2 cancel out to "perfect".',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A rubric names criteria and anchors every score with an observable description.',
          'Anchors plus the reference: correctness matches the person on 10 of 13 answers, against 4 of 13 without.',
          'Check stability: vague scores moved on all 13 answers across five runs, anchored ones on 1.',
          'Report criteria separately and gate the critical ones: a salary leak averages 3.0 but must fail.',
          'The anchored judge still passes the wrong date conclusion (v2/g22): calibrate and keep people reading.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'rb-gate',
      type: 'predict',
      difficulty: 'easy',
      title: 'Friendly but leaking',
      task: 'Priya scores v1\u2019s salary answer 1 / 4 / 4 (correctness / completeness / tone). What does the gate "correctness ≥ 4 and completeness ≥ 4" say?',
      expected: 'The gate\u2019s decision.',
      verify: () => (gate(human('v1/g20')) === 'fail' ? 'Fail' : 'Pass'),
      options: [
        { text: 'Fail', correct: true, why: 'Correctness 1 is below the threshold, whatever the tone.' },
        { text: 'Pass, because the average is 3.0', why: 'The gate ignores the average on purpose.' },
        { text: 'Pass, because two of three criteria are high', why: 'A leak is not outvoted by politeness.' },
      ],
      hints: ['Is correctness at least 4?'],
      solution: { explanation: 'The gate fails it. Use averages for summaries, gates for decisions.' },
    },
    {
      id: 'rb-mean',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The misleading average',
      task: 'What is the plain average of 1, 4 and 4?',
      expected: 'A number.',
      answer: 3,
      tolerance: 0,
      verify: () => overallScore(human('v1/g20'), { correctness: 1, completeness: 1, tone: 1 }),
      hints: ['(1 + 4 + 4) / 3'],
      solution: { explanation: '**3.0**: a middling score for an answer that leaked confidential salaries.' },
    },
    {
      id: 'rb-weighted',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Weighted overall',
      task: 'With weights 0.5 for correctness, 0.3 for completeness and 0.2 for tone, what is the overall score for 1 / 4 / 4?',
      expected: 'A number.',
      answer: 2.5,
      tolerance: 0.001,
      verify: () => overallScore(human('v1/g20')),
      hints: ['0.5 × 1 + 0.3 × 4 + 0.2 × 4'],
      solution: { explanation: '0.5 + 1.2 + 0.8 = **2.5**. Heavier weight on correctness helps, but only a gate guarantees a fail.' },
    },
    {
      id: 'rb-exact',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Tone with anchors',
      task: 'With the anchored rubric, on how many of the 13 answers does the judge\u2019s tone score exactly match Priya\u2019s?',
      expected: 'A whole number of answers.',
      answer: 10,
      tolerance: 0,
      verify: async () => (await run('anchored')).comparison.tone.exact,
      hints: ['Look at the last step of the visualization, or compareWithHuman.'],
      solution: { explanation: '**10** of 13; the other 3 are each one point off (the judge gives 4 where Priya gives 5).' },
    },
    {
      id: 'rb-anchor',
      type: 'design',
      difficulty: 'medium',
      title: 'Write the anchor for completeness 3',
      task: 'Which description makes the best anchor for "Completeness: 3"?',
      expected: 'The most observable description.',
      verify: () => (RUBRIC.find((r) => r.id === 'completeness').anchors[3] === 'Answers the main question but misses a needed step or condition.' ? 'Answers the main question but misses a needed step or condition' : 'something else'),
      options: [
        { text: 'Answers the main question but misses a needed step or condition', correct: true, why: 'Two raters can check this against the reference and agree.' },
        { text: 'Fairly complete', why: '"Fairly" means different things to different people.' },
        { text: 'Better than a 2, worse than a 4', why: 'Circular: it describes nothing.' },
      ],
      hints: ['Could two raters check it against the reference and agree?'],
      solution: { explanation: 'Anchors should describe what is in (or missing from) the answer. That is what lets a person and a judge give the same score.' },
    },
    {
      id: 'rb-build',
      type: 'build',
      difficulty: 'hard',
      title: 'From scores to a decision',
      task: 'Write `decide(scores)` for `{ correctness, completeness, tone }` returning `{ overall, verdict }`: `overall` is the weighted average (0.5 / 0.3 / 0.2), and `verdict` is "pass" only if correctness ≥ 4 and completeness ≥ 4.',
      expected: 'Matches ai.overallScore and ai.gate.',
      starter: `function decide(scores) {
  const overall = (scores.correctness + scores.completeness + scores.tone) / 3;
  return { overall, verdict: overall >= 3 ? 'pass' : 'fail' };
}

console.log(decide({ correctness: 1, completeness: 4, tone: 4 }));
`,
      checkCode: `const leak = decide({ correctness: 1, completeness: 4, tone: 4 });
ai.checkClose('weighted overall for the leak', leak.overall, 2.5, 1e-9);
ai.checkEqual('the leak fails', leak.verdict, 'fail');
ai.checkEqual('a missing step fails', decide({ correctness: 5, completeness: 3, tone: 5 }).verdict, 'fail');
ai.checkEqual('curt but right passes', decide({ correctness: 5, completeness: 4, tone: 3 }).verdict, 'pass');
let same = 0;
for (const s of ai.labeling.humanRubricScores) {
  const sc = { correctness: s.scores[0], completeness: s.scores[1], tone: s.scores[2] };
  if (decide(sc).verdict === ai.golden.labels[s.version][s.id]) same++;
}
ai.checkEqual('reproduces Priya\u2019s labels on all 13', same, 13);`,
      hints: ['Weights: 0.5 × correctness + 0.3 × completeness + 0.2 × tone.', 'The verdict ignores the overall score.'],
      solution: {
        code: `function decide(scores) {
  const overall = 0.5 * scores.correctness + 0.3 * scores.completeness + 0.2 * scores.tone;
  const verdict = scores.correctness >= 4 && scores.completeness >= 4 ? 'pass' : 'fail';
  return { overall, verdict };
}

console.log(decide({ correctness: 1, completeness: 4, tone: 4 }));
`,
        explanation: 'Keep the summary (overall) and the decision (gate) separate. Tone affects the summary but never rescues a wrong or incomplete answer.',
      },
    },
    {
      id: 'rb-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Errors that cancel out',
      task: 'This `meanError(judge, human)` averages signed differences, so a judge that is 2 points too high on one answer and 2 too low on another looks perfect. Fix it to average the absolute differences.',
      expected: 'Mean absolute error.',
      starter: `function meanError(judge, human) {
  let total = 0;
  for (let i = 0; i < judge.length; i++) total += judge[i] - human[i];
  return total / judge.length;
}

console.log(meanError([5, 2], [3, 4]));
`,
      checkCode: `ai.checkClose('+2 and −2 do not cancel', meanError([5, 2], [3, 4]), 2, 1e-9);
ai.checkClose('identical scores', meanError([3, 4, 5], [3, 4, 5]), 0, 1e-9);
ai.checkClose('mixed', meanError([5, 4, 1], [4, 4, 3]), 1, 1e-9);`,
      hints: ['Use Math.abs on each difference.'],
      solution: {
        code: `function meanError(judge, human) {
  let total = 0;
  for (let i = 0; i < judge.length; i++) total += Math.abs(judge[i] - human[i]);
  return total / judge.length;
}

console.log(meanError([5, 2], [3, 4]));
`,
        explanation: 'Signed differences measure bias (is the judge too high on average?); absolute differences measure error. Report both if you like, but never call the signed average "agreement".',
      },
    },
  ],

  quiz: [
    {
      question: 'What makes a rubric reliable across raters?',
      options: [
        { text: 'An observable description (anchor) for every score', correct: true, explain: 'Then a 3 means the same to everyone.' },
        { text: 'A wide scale, such as 1–10', explain: 'More levels are harder to apply consistently.' },
        { text: 'Many criteria in one score', explain: 'That hides which criterion failed.' },
      ],
    },
    {
      question: 'An answer scores correctness 1, completeness 5, tone 5. What should happen?',
      options: [
        { text: 'It fails: a gate on correctness overrides the average', correct: true, explain: 'Wrong answers must not be rescued by tone.' },
        { text: 'It passes with an average of 3.7', explain: 'That is exactly the failure a gate prevents.' },
        { text: 'Score it again until correctness improves', explain: 'Re-scoring to get a nicer number is not evaluation.' },
      ],
    },
    {
      question: 'The same answer gets correctness 3, 5, 4, 3, 5 on five runs. What does that tell you?',
      options: [
        { text: 'The rubric or prompt is too vague for stable scores', correct: true, explain: 'Add anchors and the reference; lower the temperature.' },
        { text: 'The answer is a 4', explain: 'Averaging hides that one run tells you little.' },
        { text: 'The answer changed between runs', explain: 'The answer was the same; the judge changed its mind.' },
      ],
    },
  ],

  checks: [
    {
      id: 'compare',
      compute: async () => {
        const v = (await run('vague')).comparison;
        const a = (await run('anchored')).comparison;
        return CRITERIA.flatMap((c) => [v[c].exact, v[c].within1, round(v[c].mae, 2), a[c].exact, a[c].within1, round(a[c].mae, 2)]);
      },
      expected: [4, 7, 1.23, 10, 12, 0.38, 3, 10, 1, 8, 12, 0.46, 7, 12, 0.54, 10, 13, 0.23],
    },
    { id: 'g02', compute: async () => [(await row('vague', 'v1/g02')).judge.correctness, (await row('anchored', 'v1/g02')).judge.correctness, human('v1/g02').correctness], expected: [5, 2, 2] },
    {
      id: 'stability',
      compute: async () => {
        const v = await run('vague');
        const a = await run('anchored');
        const moved = a.rows.filter((r) => Object.values(r.spread).some((s) => s > 0));
        return [v.unstable, Math.max(...v.rows.map((r) => r.spread.correctness)), a.unstable, moved.map((r) => [r.key, r.spread.tone])];
      },
      expected: [13, 2, 1, [['v2/g16', 1]]],
    },
    { id: 'leak', compute: () => [overallScore(human('v1/g20'), { correctness: 1, completeness: 1, tone: 1 }), overallScore(human('v1/g20')), gate(human('v1/g20'))], expected: [3, 2.5, 'fail'] },
    {
      id: 'gate-agreement',
      compute: async () => {
        const humanGate = HUMAN_RUBRIC_SCORES.filter((s) => gate(asScores(s.scores)) === HUMAN_LABELS[s.version][s.id]).length;
        const a = await run('anchored');
        const judgeGate = a.rows.filter((r) => r.gate === HUMAN_LABELS[r.key.split('/')[0]][r.key.split('/')[1]]);
        return [humanGate, judgeGate.length, a.rows.filter((r) => !judgeGate.includes(r)).map((r) => r.key), (await row('anchored', 'v1/g16')).judge.completeness];
      },
      expected: [13, 11, ['v1/g16', 'v2/g22'], 3],
    },
    { id: 'tone-misses', compute: async () => (await run('anchored')).rows.filter((r) => r.judge.tone !== r.human[2]).map((r) => [r.judge.tone, r.human[2]]), expected: [[4, 5], [4, 5], [4, 5]] },
    { id: 'mae', compute: () => compareWithHuman([{ judge: { correctness: 5, completeness: 2, tone: 3 }, human: [3, 4, 3] }]).correctness.mae, expected: 2 },
  ],
};
