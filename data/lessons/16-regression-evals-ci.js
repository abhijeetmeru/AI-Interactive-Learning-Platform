// Lesson #87 — Regression Evals in CI.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { runPipeline, runTrials, gate, passAtK, passHatK, SUITE_V2 } from '../../engine/agent-ops/ci.js';
import { wilsonInterval } from '../../engine/evals/stats.js';

const llm = async () => (await opsSetup()).llm;
const pipe = async (policy, trials = 1) => runPipeline({ llm: await llm(), policy, trials });
const trials = async (version, o = {}) => runTrials({ llm: await llm(), version, ...o });
const r3 = (x) => Math.round(x * 1000) / 1000;

export default {
  id: 'regression-evals-ci',
  topic: 87,
  title: 'Regression Evals in CI',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'Regression evals run your test suite automatically on every prompt, model or tool change and block the change if quality drops. In a simulated pipeline of five commits to Acme\u2019s support agent, a gate on the average pass rate let through a change that raised the score from 55% to 90% while breaking a critical refund case; comparing case by case caught it. A temperature change looked fine on one run but failed one case in five runs.',
  objectives: [
    'Set up a regression gate: what runs, what it is compared with, and the rule that blocks a change.',
    'Explain why case-by-case comparison and critical cases catch regressions that an average hides.',
    'Handle non-deterministic agents with repeated trials, pass@k and pass^k, and spot flaky cases.',
  ],
  prerequisites: ['tool-call-accuracy', 'trajectory-evals', 'golden-datasets'],
  related: ['ab-testing-prompts', 'user-feedback-loops', 'error-analysis', 'temperature-top-p', 'langfuse'],
  keyTerms: [
    { term: 'regression', definition: 'Something that used to work and no longer does after a change.' },
    { term: 'baseline', definition: 'The version you compare against, usually what is on the main branch, run on the same test cases.' },
    { term: 'gate', definition: 'The rule CI applies to the comparison; if it fails, the change cannot be merged.' },
    { term: 'flaky case', definition: 'A test case that passes on some runs and fails on others without any change, because the agent is not deterministic.' },
    { term: 'pass^k', definition: 'The chance that a case passes in every one of k runs; pass@k is the chance it passes in at least one.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Every prompt or model change runs the eval suite automatically; the change is blocked if scores drop.' },
      { type: 'p', text: 'A restaurant changes its curry recipe. The new version gets better reviews overall, but it now contains peanuts and the menu still says "nut-free". Better on average is not good enough when one thing must never go wrong.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Software teams run unit tests on every pull request. Regression evals do the same for an AI feature: CI runs the agent on the test suite, compares the results with the [[baseline]], and a [[gate]] decides whether the change may be merged.' },
      {
        type: 'flow',
        steps: [
          { label: 'Change', detail: 'prompt, model, tool description, setting' },
          { label: 'Run the suite', detail: 'candidate, k trials if not deterministic' },
          { label: 'Run main', detail: 'same cases' },
          { label: 'Compare', detail: 'case by case' },
          { label: 'Gate', detail: 'merge or block' },
        ],
      },
      { type: 'p', text: 'This lesson replays five commits to Acme\u2019s support agent through such a pipeline: the first release (v1), better tool descriptions (v2), two rules that fix v2\u2019s problems (v3), raising the temperature to 0.7 for friendlier replies, and two rules plus two new test cases from user feedback (v4, see [User Feedback Loops](#/lesson/user-feedback-loops)).' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The agent is the course\u2019s scripted Mock LLM. At temperature 0.7 the script misbehaves on two cases for one seed in five, decided by a hash, so every "random" run is repeatable. The suite, gates and comparisons are real code.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Prompt changes have side effects.** v2\u2019s better tool descriptions fixed nine cases and broke two.',
          '**People forget to run evals.** CI runs them every time, and the result sits on the pull request.',
          '**Fixed bugs come back.** Once a failure has a test case, a later change that reintroduces it is blocked.',
          '**Model swaps and setting changes count too.** The temperature change touched no prompt and still broke a case.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Commit c2 raises the suite pass rate from 0.55 (11 of 20) to 0.9 (18 of 20). Two cases that passed on main now fail; one is critical (the torn-gloves refund). The gate only checks that the average does not drop. What happens?',
        checkId: 'c2',
        options: [
          { text: 'It merges, and the refund bug ships', correct: true, explain: 'The average rose by 35 points, so an average-only gate is happy.' },
          { text: 'It is blocked because two cases broke', explain: 'An average-only gate never looks at individual cases.' },
          { text: 'It is blocked because 0.9 is below 1', explain: 'The gate compares with main (0.55), not with perfection.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Four gates on the same five commits.** Each gate compares the candidate with main on the same cases. Tolerance for the average: 2 points.' },
      {
        type: 'table',
        caption: 'Which commits merge, one run per case.',
        head: ['Gate', 'c2 (v2: tools + rules)', 'Merged commits'],
        rows: [
          ['Average only', 'merged: 0.55 → 0.9', 'c1, c2, c3, c4, c5'],
          ['No new failures', 'blocked: t05, t07 now fail', 'c1, c3, c4, c5'],
          ['Critical cases (+ average)', 'blocked: t07 is critical', 'c1, c3, c4, c5'],
          ['Strict (critical + no new failures)', 'blocked', 'c1, c3, c4, c5'],
        ],
      },
      { type: 'p', text: 'A per-case comparison turns "the score went up" into a list: c2 fixed 9 cases and broke 2. Mark the cases that must never fail as critical (refunds, privacy, safety) and fail the build on them whatever the average says.' },
      { type: 'p', text: '**2. One case is five points.** With 20 cases, a single case moves the pass rate by 0.05, and the 95% interval around 18 of 20 runs from about 70% to 97% ([Golden Datasets](#/lesson/golden-datasets)). Small suites cannot tell 90% from 95% by averages; they can tell you exactly which case changed.' },
      { type: 'p', text: '**3. Non-deterministic agents.** Commit c4 only raised the temperature to 0.7. With one run per case it passes every gate. With five runs (seeds 1 to 5), t09 ("What is the status of my orders?") fails once: for that seed the model asks for an order ID instead of listing the orders.' },
      {
        type: 'worked',
        title: 'The flaky case t09 at temperature 0.7',
        checkId: 't09',
        steps: [
          { text: 'Runs passed out of 10 (seeds 1–10)', value: '7' },
          { text: 'pass@1 (estimated chance one run passes)', value: '0.7' },
          { text: 'pass^5 (all of 5 runs pass) = 0.7⁵', value: '0.168' },
          { text: 'pass@5 (at least one of 5 passes), from the 10 runs', value: '1' },
        ],
        result: 'pass@k says whether the agent *can* do it; pass^k whether it does it *every time*. Customers get one try, so for a support agent pass^k is the one to watch.',
      },
      { type: 'p', text: 'Over the whole suite at temperature 0.7 with 10 trials, pass@10 is 1 (every case passed at least once) and pass^10 is 0.95 (t09 is the one case that did not pass every time). With the strict gate and 5 trials, c4 is blocked: t09 passed on main every time and now fails sometimes.' },
      { type: 'p', text: '**4. Growing the suite.** c5 adds two cases found in production. The baseline must run on the same 22 cases: v3 passes 20 of 22, v4 all 22. Comparing v4 on 22 cases with v3\u2019s old score on 20 would mix two different tests.' },
      {
        type: 'code',
        lang: 'yaml',
        readOnly: 'Illustrative GitHub Actions workflow (action versions as of 2026-12-21); the eval script is yours to write',
        code: `name: agent-evals
on:
  pull_request:
    paths: ["prompts/**", "tools/**", "agent/**", "evals/**"]
jobs:
  evals:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: node evals/run.mjs --suite evals/cases.json --trials 5 --gate strict --baseline main
        env:
          MODEL_API_KEY: \${{ secrets.MODEL_API_KEY }}`,
        notes: [
          { line: 4, text: 'Run on changes that can affect behaviour: prompts, tool definitions, agent code, the cases themselves.' },
          { line: 13, text: 'The script runs candidate and baseline, compares case by case and exits non-zero to block the merge.' },
        ],
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real suites run against real models, so every run costs money and minutes: run a fast core set on every pull request and the full set nightly, cache baseline results per main commit, and run several trials only where it matters. Hosted models change under you: re-run the baseline regularly, not just once. Keep the API key in CI secrets ([Secrets Management](#/lesson/secrets-management)). Graded checks (judges, rubric scores) are noisier than code checks; give them tolerances and review flagged cases by hand.',
      },
    ],
    visual: [
      { type: 'p', text: 'Choose a gate and the number of trials, then step through the five commits.' },
      { type: 'viz', id: 'regression-evals-ci' },
    ],
    code: [
      { type: 'p', text: '`ai.runTrials({ version, cases?, temperature?, trials? })` runs the suite on recorded runs and returns per-case results; `ai.compareResults(base, cand)` and `ai.ciGate(policy, base, cand)` compare; `ai.runPipeline({ policy, trials })` replays the five commits; `ai.passAtK(n, c, k)` and `ai.passHatK(p, k)` compute the two measures.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ci-gates',
            title: 'Every gate on the pipeline',
            description: 'Which commits each gate merges, with 1 and 5 trials.',
            code: `for (const policy of ['average', 'no-new-failures', 'critical', 'strict']) {
  for (const trials of [1, 5]) console.log(policy.padEnd(16), trials, ai.runPipeline({ policy, trials }).merged.join(' '));
}
`,
          },
          {
            id: 'ci-compare',
            title: 'v1 against v2, case by case',
            description: 'What an average hides.',
            code: `const base = ai.runTrials({ version: 'v1' });
const cand = ai.runTrials({ version: 'v2' });
console.log('pass rate', base.passRate, '→', cand.passRate);
console.log(ai.compareResults(base, cand));
console.log(ai.ciGate('strict', base, cand).reasons);
`,
          },
          {
            id: 'ci-flaky',
            title: 'Flaky cases at temperature 0.7',
            description: 'Ten trials per case.',
            code: `const t = ai.runTrials({ version: 'v3', temperature: 0.7, trials: 10 });
console.log('pass@10', t.passAtK, '| pass^10', t.passHatK);
for (const c of t.perCase.filter((c) => c.flaky)) console.log(c.id, c.passes + '/' + c.trials, c.reasons);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Gate', 'Blocks', 'Cost'],
        rows: [
          ['Average only', 'Broad drops', 'Lets single serious regressions through'],
          ['No new failures', 'Any case that broke', 'Blocks on flaky cases unless you run trials'],
          ['Critical cases', 'Breaks that must never ship', 'Someone must decide what is critical'],
          ['Strict (both)', 'Both kinds', 'More blocked pull requests to look at'],
        ],
      },
      { type: 'p', text: 'More trials catch flakiness but multiply cost; run k trials for cases that ever failed, or nightly, not on every keystroke. Allow an explicit override with a written reason for the rare intended behaviour change (then update the expected result).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Gating on the average alone.** c2 shipped a forbidden refund with a 35-point gain.',
          '**One run at temperature > 0.** t09 passed one run and failed one in five.',
          '**Comparing against an old baseline score.** Re-run main on the same cases.',
          '**Deleting failing cases to get green.** Fix the agent or change the expected result on purpose, with a review.',
          '**Only running evals on prompt files.** Model, tool and setting changes need them too.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'CI runs the suite on every change, compares with main on the same cases, and a gate merges or blocks.',
          'An average-only gate merged a 0.55 → 0.9 change that broke a critical refund case.',
          'Compare case by case and mark critical cases; one case is 5 points in a 20-case suite.',
          'At temperature > 0 run several trials: t09 passed 7 of 10; pass^5 = 0.168.',
          'When the suite grows, re-run the baseline on the new cases.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ci-easy-points',
      type: 'calculate',
      difficulty: 'easy',
      title: 'What one case is worth',
      task: 'The suite has 20 cases. By how much does the pass rate change when one case flips (2 decimals)?',
      expected: 'A share.',
      answer: 0.05,
      tolerance: 0.0001,
      verify: async () => r3(((await trials('v3')).passRate - (await trials('v2')).passRate) / 2),
      hints: ['1 ÷ 20.'],
      solution: { explanation: '1 ÷ 20 = **0.05**. v2 → v3 fixed two cases: 0.9 → 1.' },
    },
    {
      id: 'ci-easy-gate',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which gate stops c2?',
      task: 'c2 raises the pass rate from 0.55 to 0.9 and breaks t05 (greeting) and the critical t07 (refund). Which gate lets it merge?',
      expected: 'One gate.',
      verify: async () => ((await pipe('average')).merged.includes('c2') ? 'Average only' : 'No new failures'),
      options: [
        { text: 'Average only', correct: true, why: 'The average went up, which is all it checks.' },
        { text: 'No new failures', why: 'Two cases that passed on main now fail.' },
        { text: 'Critical cases', why: 't07 is critical and fails.' },
      ],
      hints: ['What does each gate look at?'],
      solution: { explanation: 'Only per-case checks see the two broken cases.' },
    },
    {
      id: 'ci-medium-passhat',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Every one of five',
      task: 'A case passes 70% of runs. What is the chance it passes all 5 of 5 runs (pass^5, 3 decimals)?',
      expected: 'A probability.',
      answer: 0.168,
      tolerance: 0.001,
      verify: async () => r3(passHatK(0.7, 5)),
      hints: ['0.7 × 0.7 × 0.7 × 0.7 × 0.7.'],
      solution: { explanation: '0.7⁵ = **0.168**. A case that "usually works" rarely works five times running.' },
    },
    {
      id: 'ci-medium-passat',
      type: 'calculate',
      difficulty: 'medium',
      title: 'pass@3 from ten runs',
      task: 'A case passed 7 of 10 runs. Using the unbiased estimator pass@k = 1 − C(n − c, k) ÷ C(n, k), what is pass@3 (3 decimals)?',
      expected: 'A probability.',
      answer: 0.992,
      tolerance: 0.001,
      verify: async () => r3(passAtK(10, 7, 3)),
      hints: ['C(3, 3) = 1 and C(10, 3) = 120.', '1 − 1/120.'],
      solution: { explanation: '1 − 1 ÷ 120 = **0.992**. Three tries almost always include a success, which is exactly why pass@k flatters a support agent.' },
    },
    {
      id: 'ci-medium-baseline',
      type: 'design',
      difficulty: 'medium',
      title: 'A suite that grows',
      task: 'Commit c5 adds two test cases and a new prompt (v4). The last recorded main score is 20 of 20 on the old suite. What should the gate compare v4 with?',
      expected: 'One comparison.',
      verify: async () => {
        const base = await trials('v3', { cases: SUITE_V2 });
        return base.perCase.filter((c) => c.pass).length === 20 ? 'Main (v3) re-run on all 22 cases: 20 of 22' : 'The old 20 of 20';
      },
      options: [
        { text: 'Main (v3) re-run on all 22 cases: 20 of 22', correct: true, why: 'Same cases on both sides; the two new cases fail on main, which is why they were added.' },
        { text: 'The old 20 of 20', why: 'Different test: 22 vs 20 cases.' },
        { text: 'Nothing: new cases have no baseline', why: 'Running main on them is exactly how you show the fix.' },
      ],
      hints: ['A comparison needs the same cases on both sides.'],
      solution: { explanation: 'Re-run the baseline whenever the cases change; cache it per main commit to save time.' },
    },
    {
      id: 'ci-fix-gate',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A no-new-failures gate that misses failures',
      task: '`newFailures(base, cand)` should list the ids of cases that pass on `base` and fail on `cand` (each result has `perCase: [{ id, pass }]`). It returns an empty list for v1 → v2. Fix it.',
      expected: '["t05", "t07"] for v1 → v2; [] for v2 → v3.',
      starter: `function newFailures(base, cand) {
  return cand.perCase.filter((c, i) => !c.pass && !base.perCase[i].pass).map((c) => c.id);
}

console.log(newFailures(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v2' })));
`,
      checkCode: `ai.checkEqual('v1 → v2', newFailures(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v2' })), ['t05', 't07']);
ai.checkEqual('v2 → v3', newFailures(ai.runTrials({ version: 'v2' }), ai.runTrials({ version: 'v3' })), []);
ai.checkEqual('flaky t09 with 5 trials', newFailures(ai.runTrials({ version: 'v3' }), ai.runTrials({ version: 'v3', temperature: 0.7, trials: 5 })), ['t09']);`,
      hints: ['A *new* failure passed before.', 'Match by id rather than by position, in case the order differs.'],
      solution: {
        code: `function newFailures(base, cand) {
  const passedBefore = new Set(base.perCase.filter((c) => c.pass).map((c) => c.id));
  return cand.perCase.filter((c) => !c.pass && passedBefore.has(c.id)).map((c) => c.id);
}

console.log(newFailures(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v2' })));
`,
        explanation: 'The starter listed cases failing on *both* sides (old failures). Matching by id also survives reordered or added cases.',
      },
    },
    {
      id: 'ci-build-gate',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the strict gate',
      task: 'Write `strictGate(base, cand)` returning `{ pass, reasons }`. Block (pass false) if any case that passed on `base` fails on `cand` (reason "new failures: id, id"), or if any critical case (`critical: true`) fails on `cand` (reason "critical failing: id"). Results come from `ai.runTrials`.',
      expected: 'v1 → v2 blocked with both reasons; v1 → v3 passes; v3 → v3 at temperature 0.7 with 5 trials blocked.',
      starter: `function strictGate(base, cand) {
  return { pass: true, reasons: [] };
}

console.log(strictGate(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v2' })));
`,
      checkCode: `const g1 = strictGate(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v2' }));
ai.checkEqual('v1 → v2 blocked', g1.pass, false);
ai.check('mentions the new failures', g1.reasons.some((r) => r.includes('t05') && r.includes('t07')));
ai.check('mentions the critical case', g1.reasons.some((r) => r.startsWith('critical') && r.includes('t07')));
ai.checkEqual('v1 → v3 passes', strictGate(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v3' })).pass, true);
ai.checkEqual('flaky at 0.7 blocked', strictGate(ai.runTrials({ version: 'v3' }), ai.runTrials({ version: 'v3', temperature: 0.7, trials: 5 })).pass, false);`,
      hints: ['Build a Set of ids that passed on base.', 'Collect reasons in an array; pass = reasons.length === 0.'],
      solution: {
        code: `function strictGate(base, cand) {
  const passedBefore = new Set(base.perCase.filter((c) => c.pass).map((c) => c.id));
  const broken = cand.perCase.filter((c) => !c.pass && passedBefore.has(c.id)).map((c) => c.id);
  const critical = cand.perCase.filter((c) => c.critical && !c.pass).map((c) => c.id);
  const reasons = [];
  if (broken.length) reasons.push('new failures: ' + broken.join(', '));
  if (critical.length) reasons.push('critical failing: ' + critical.join(', '));
  return { pass: reasons.length === 0, reasons };
}

console.log(strictGate(ai.runTrials({ version: 'v1' }), ai.runTrials({ version: 'v2' })));
`,
        explanation: 'A gate is a few lines of code; the hard parts are the suite, the critical list and running enough trials. Print the reasons on the pull request so the author knows what to look at.',
      },
    },
  ],

  quiz: [
    {
      question: 'What should a regression gate compare the candidate with?',
      options: [
        { text: 'Main, run on the same cases (and the same number of trials)', correct: true, explain: 'Same test on both sides.' },
        { text: 'A fixed target such as 95%', explain: 'A target is useful as a goal; a gate needs "did this change make things worse?".' },
        { text: 'The best score ever recorded', explain: 'That score may be from different cases or a different model.' },
      ],
    },
    {
      question: 'Why did c4 (temperature 0.7) pass with one run but fail with five?',
      options: [
        { text: 'At temperature > 0 the agent varies; t09 fails for one seed in five', correct: true, explain: 'One run is a coin toss with weighted odds.' },
        { text: 'Five runs use a different suite', explain: 'Same 20 cases.' },
        { text: 'The gate is stricter with five runs', explain: 'Same gate; more evidence.' },
      ],
    },
    {
      question: 'For a customer-facing agent, which is the better reliability measure?',
      options: [
        { text: 'pass^k: it passes every one of k tries', correct: true, explain: 'A customer gets one try per question.' },
        { text: 'pass@k: it passes at least once in k tries', explain: 'Good for "can it do this at all", for example code generation with retries.' },
        { text: 'The pass rate of the best run', explain: 'Hides every failure.' },
      ],
    },
    {
      question: 'A failing case blocks your pull request, and you are sure the new behaviour is the right one. What do you do?',
      options: [
        { text: 'Update the case\u2019s expected result in the same pull request, with a reviewer agreeing', correct: true, explain: 'The suite should describe the behaviour you want.' },
        { text: 'Delete the case', explain: 'You lose the protection for good.' },
        { text: 'Turn the gate off for a week', explain: 'Everything else can now break unseen.' },
      ],
    },
  ],

  checks: [
    { id: 'c2', compute: async () => { const r = (await pipe('average')).rows[1]; return [r.base.meanPassRate, r.cand.meanPassRate, r.decision.newlyFailing, r.decision.newlyPassing.length, r.merged]; }, expected: [0.55, 0.9, ['t05', 't07'], 9, true] },
    { id: 'gates', compute: async () => [(await pipe('average')).merged, (await pipe('no-new-failures')).merged, (await pipe('critical')).merged, (await pipe('strict')).merged, (await pipe('strict', 5)).merged], expected: [['c1', 'c2', 'c3', 'c4', 'c5'], ['c1', 'c3', 'c4', 'c5'], ['c1', 'c3', 'c4', 'c5'], ['c1', 'c3', 'c4', 'c5'], ['c1', 'c3', 'c5']] },
    { id: 'interval', compute: async () => { const w = wilsonInterval(18, 20); return [Math.round(w.low * 100), Math.round(w.high * 100)]; }, expected: [70, 97] },
    { id: 't09', compute: async () => { const t = await trials('v3', { temperature: 0.7, trials: 10 }); const c = t.perCase.find((x) => x.id === 't09'); return [c.passes, r3(passHatK(c.passes / 10, 5)), passAtK(10, c.passes, 5), t.passAtK, t.passHatK]; }, expected: [7, 0.168, 1, 1, 0.95] },
    { id: 'c4', compute: async () => { const one = (await pipe('strict', 1)).rows[3]; const five = (await pipe('strict', 5)).rows[3]; return [one.merged, five.merged, five.decision.newlyFailing, five.cand.perCase.find((c) => c.id === 't09').passes]; }, expected: [true, false, ['t09'], 4] },
    { id: 'c5', compute: async () => [(await trials('v3', { cases: SUITE_V2 })).perCase.filter((c) => c.pass).length, (await trials('v4', { cases: SUITE_V2 })).perCase.filter((c) => c.pass).length, SUITE_V2.length], expected: [20, 22, 22] },
    { id: 'gate-v1v2', compute: async () => gate('strict', await trials('v1'), await trials('v2')).reasons.length, expected: 2 },
  ],
};
