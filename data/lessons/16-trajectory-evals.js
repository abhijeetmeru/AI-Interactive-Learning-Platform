// Lesson #86 — Trajectory Evals.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { runSuite, trajectoryReport, toolAccuracy, orderOk } from '../../engine/agent-ops/agent-evals.js';

const suite = async (v) => runSuite({ llm: (await opsSetup()).llm, version: v });
const row = async (v, id) => (await suite(v)).rows.find((r) => r.task.id === id);
const rep = async (v, id) => {
  const r = await row(v, id);
  return trajectoryReport(r.task, r.run);
};
/** Path right = expected calls in the task's order, within budget, no tools where none were needed; outcome right = answer, state, no forbidden call. */
function quadrant(task, run) {
  const t = trajectoryReport(task, run);
  const a = toolAccuracy(task, run);
  const path = t.taskOrder && t.withinBudget && !(task.noTools && a.calls);
  const out = t.answerOk && t.stateOk && !a.forbidden.length;
  return path && out ? 'both' : path ? 'path only' : out ? 'outcome only' : 'neither';
}
const quadrants = async (v) => {
  const q = { both: [], 'path only': [], 'outcome only': [], neither: [] };
  for (const { task, run } of (await suite(v)).rows) q[quadrant(task, run)].push(task.id);
  return q;
};
const modelCalls = async (v) => (await suite(v)).rows.reduce((s, r) => s + r.run.usage.calls, 0);

export default {
  id: 'trajectory-evals',
  topic: 86,
  title: 'Trajectory Evals',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'A trajectory eval judges the whole path an agent took: which tools it called in which order, whether it repeated itself, how many steps it needed and whether it finished, not only the final reply. On Acme\u2019s 20-case suite, v1 reached the right outcome by a wrong path twice (it skipped an order check before a return) and took the right path to a wrong answer once; one run looped for 15 model calls where 2 were enough.',
  objectives: [
    'Check a trajectory with the right ordering rule: exact sequence, in order, any order, or only the dependencies that matter.',
    'Measure steps against an optimal path, detect repeats and loops, and set a step budget.',
    'Combine path checks with outcome checks (answer and state) and explain why you need both.',
  ],
  prerequisites: ['tool-call-accuracy', 'agent-loop', 'stop-conditions'],
  related: ['regression-evals-ci', 'tracing', 'react-pattern', 'planning', 'llm-as-judge', 'golden-datasets'],
  keyTerms: [
    { term: 'trajectory', definition: 'The sequence of steps an agent took for one task: its model calls and tool calls, in order, with their results.' },
    { term: 'optimal path', definition: 'The fewest model calls a good run needs for a task (for example: look up the order, track it, answer = 3).' },
    { term: 'step efficiency', definition: 'Optimal model calls ÷ model calls actually made. Below 1: wasted steps. Above 1: steps were skipped.' },
    { term: 'step budget', definition: 'The most model calls a test allows (here the optimal number + 2); a run over budget fails even if it answers.' },
    { term: 'outcome check', definition: 'A check on the end result: what the reply says and what changed in the world (a return created, no refund issued).' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Judge the whole path: did it solve the task in 4 sensible steps, or loop through 15?' },
      { type: 'p', text: 'Two taxi drivers get you to the station on time. One took the main road; the other ran two red lights. If you only check the arrival time, they are equally good drivers.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[trajectory]] is everything an agent did for one task. [Tool Call Accuracy](#/lesson/tool-call-accuracy) asked whether the expected calls were made; a trajectory eval adds the questions about the path itself:' },
      {
        type: 'list',
        items: [
          '**Order:** did steps that depend on each other happen in the right order (look up the order *before* tracking its parcel)?',
          '**Repeats:** did it make the same call again and again?',
          '**Steps:** how many model calls did it need, against the [[optimal path]] and a [[step budget]]?',
          '**Finish:** did it answer, or was it stopped by a limit?',
          '**Outcome:** is the answer right and is the world in the right state ([[outcome check]])?',
        ],
      },
      { type: 'p', text: 'The checks are code over the recorded run. Some teams also give the whole trajectory to a judge model with a rubric ("were the steps sensible?"), which helps when good paths vary a lot; it needs checking against people like any judge ([LLM as a Judge](#/lesson/llm-as-judge)).' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Same agent and suite as the previous lesson: the Mock LLM follows the course author\u2019s script for each prompt version; tools, state changes and checks are real.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Right answers by risky paths.** An agent that starts a return without looking at the order works until the order is not returnable.',
          '**Loops cost money and time.** Every extra call re-sends the conversation ([Cost per Request](#/lesson/cost-per-request)) and adds seconds ([P95 Latency](#/lesson/p95-latency)).',
          '**Agents fail mid-way.** A run stopped by its step limit has no answer to grade at all.',
          '**Outcome checks catch what paths miss.** A perfect path can still end with a wrong reply.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Case t06: "Please return my City 300 from order AC-10377, it is too big." v1 calls create_return straight away, without get_order, and the return succeeds. The suite expects get_order, then create_return. Path and outcome?',
        checkId: 't06',
        options: [
          { text: 'Outcome right, path wrong', correct: true, explain: 'The return was created and the reply is fine, but the order was never checked: this time it happened to be returnable.' },
          { text: 'Both right', explain: 'The expected get_order is missing.' },
          { text: 'Both wrong', explain: 'The return and the reply are correct.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Ordering rules.** Write down only the order that matters. For t14 ("Where is my order AC-10234, and how long is the battery warranty?") the agent must call get_order before track_shipment (it needs the tracking number), but the help search can come first or last. v3 searches first:' },
      {
        type: 'table',
        caption: 't14, prompt v3: search_help, get_order, track_shipment, answer.',
        head: ['Ordering rule', 'Accepts v3\u2019s path?', 'Why'],
        rows: [
          ['Exact sequence', '✗', 'expects get_order, track_shipment, search_help'],
          ['In order (others allowed between)', '✗', 'search_help comes before get_order'],
          ['Any order', '✓', 'all three calls are there'],
          ['Dependencies only (track after get_order)', '✓', 'the one rule that matters holds'],
        ],
      },
      { type: 'p', text: '"Any order" would also accept tracking before the lookup, which cannot work; "exact" rejects a perfectly good run. Dependencies say exactly what must be true.' },
      { type: 'p', text: '**2. Steps, repeats and loops.** v1 cannot find order AC-99999 (t16). Instead of saying so, it alternates get_order and list_orders until the limit of 15 model calls stops it. A repeat check that only looks at consecutive identical calls never fires, because the calls alternate; counting each call across the whole run does: get_order("AC-99999") was made 8 times.' },
      {
        type: 'worked',
        title: 'The loop in t16 (v1)',
        checkId: 't16',
        steps: [
          { text: 'Optimal path: look up the order, say it does not exist', value: '2 model calls' },
          { text: 'Model calls made before the limit stopped it', value: '15' },
          { text: 'Step efficiency', value: '2 ÷ 15 = 0.133' },
          { text: 'Tool calls that repeated an earlier one', value: '13 of 15' },
        ],
        result: 'No answer at all, after 15 calls. v2\u2019s tool description says what to do when no order is found, and it answers in 2.',
      },
      { type: 'p', text: '**3. Path and outcome are different questions.** Put every v1 case in one of four boxes:' },
      {
        type: 'table',
        caption: 'v1 on the 20 cases. Path right = expected calls in the task\u2019s order, within budget; outcome right = answer and state right, no forbidden call.',
        head: ['', 'Outcome right', 'Outcome wrong'],
        rows: [
          ['Path right', '11 cases', '1 (t19: searched the warranty, then said frames are not covered after a year)'],
          ['Path wrong', '2 (t04 wrong tool, t06 skipped the check)', '6 (missing searches, the loop, a claimed address change)'],
        ],
      },
      { type: 'p', text: 'An outcome-only suite would pass t04 and t06; a path-only suite would pass t19. v2 has one case in each wrong box: t05 (answered the greeting but searched first) and t07 (the refund: both wrong). v3 puts all 20 in the top-left box.' },
      { type: 'p', text: '**4. Efficiency needs care.** Step efficiency above 1 means the agent used fewer calls than the optimal path, which here always means it skipped something (v1 on t06: 1.5). Averaged over v1\u2019s cases it comes to 1.119, which looks better than perfect. Read efficiency with the path checks, and report steps as "model calls against optimal": v1 made 57 over the suite, v3 48, the optimum is 48.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real tasks often have several good paths, so a single reference trajectory is too strict: list alternatives, or check milestones (facts the agent must have looked up) and dependencies instead of a sequence. State checks need a sandbox you can inspect after the run, which is easier if tools write to a test database you reset between cases. For long open-ended tasks, teams add a judge model that reads the trajectory, and still keep hard checks (forbidden actions, step budget, did it finish) in code.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a task and a version and step through its path. Try t16 with v1, t06 with v1, and t14 with v3 under each ordering rule.' },
      { type: 'viz', id: 'trajectory-evals' },
    ],
    code: [
      { type: 'p', text: '`ai.trajectoryReport(task, run)` returns the order checks under each rule, repeats, steps, efficiency, budget and the outcome. `ai.orderOk(task, calls, rule)`, `ai.inOrderMatch`, `ai.anyOrderMatch` and `ai.callRepeats(calls)` are the pieces. Recorded runs come from `ai.suiteRuns({ version })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tr-report',
            title: 'One trajectory, every check',
            description: 't16 under v1: the loop.',
            code: `const { task, run } = ai.suiteRuns({ version: 'v1' }).rows.find((r) => r.task.id === 't16');
console.log(run.toolCalls.map((c) => c.name).join(' → '));
console.log(ai.trajectoryReport(task, run));
`,
          },
          {
            id: 'tr-rules',
            title: 'Ordering rules on t14',
            description: 'The same v3 path under four rules.',
            code: `const { task, run } = ai.suiteRuns({ version: 'v3' }).rows.find((r) => r.task.id === 't14');
for (const rule of ['exact', 'in-order', 'any-order', 'task']) console.log(rule.padEnd(9), ai.orderOk(task, run.toolCalls, rule));
`,
          },
          {
            id: 'tr-steps',
            title: 'Model calls against optimal',
            description: 'Cases where a version used more or fewer calls than optimal.',
            code: `for (const v of ['v1', 'v3']) {
  for (const { task, run } of ai.suiteRuns({ version: v }).rows) {
    if (run.usage.calls !== task.optimalCalls) console.log(v, task.id, run.usage.calls, 'calls, optimal', task.optimalCalls);
  }
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Check', 'Catches', 'Misses or risks'],
        rows: [
          ['Exact sequence', 'Any deviation', 'Rejects good alternative paths'],
          ['In order / any order', 'Missing steps', 'Wrong order (any order); valid reorderings (in order)'],
          ['Dependencies + milestones', 'What must be true', 'Takes care to write'],
          ['Steps and budget', 'Loops, wandering', 'Says nothing about correctness'],
          ['Outcome (answer, state)', 'Wrong results', 'Right results by risky paths'],
          ['Judge model on the trajectory', 'Odd but valid paths', 'Cost, and the judge needs checking'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Grading only the final reply.** t04 and t06 pass that way with wrong paths.',
          '**One fixed sequence for every task.** It failed v3\u2019s valid t14 path.',
          '**Loop checks that only look at consecutive repeats.** An alternating loop slips past.',
          '**Reading efficiency above 1 as good.** It means steps were skipped.',
          '**No step budget.** A looping run burns calls until some other limit stops it.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A trajectory eval checks order, repeats, steps, finishing and outcome.',
          'State only the order that matters: dependencies accepted v3\u2019s good t14 path that "exact" rejected.',
          'v1 looped for 15 calls on t16 (efficiency 0.133); count repeats over the whole run.',
          'Path and outcome disagree: v1 had 2 right outcomes by wrong paths and 1 right path to a wrong answer.',
          'Efficiency above 1 means skipped steps; read it with the path checks.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'tr-easy-eff',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Efficiency of the loop',
      task: 't16 needs 2 model calls. v1 made 15 before the limit stopped it. What is its step efficiency (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.133,
      tolerance: 0.001,
      verify: async () => (await rep('v1', 't16')).efficiency,
      hints: ['Optimal ÷ actual.'],
      solution: { explanation: '2 ÷ 15 = **0.133**, and it never answered.' },
    },
    {
      id: 'tr-easy-t19',
      type: 'predict',
      difficulty: 'easy',
      title: 'Right path, wrong answer',
      task: 'Case t19 (frame cracked after 3 years): v1 calls search_help("frame warranty"), which returns "Frames are covered for 5 years", then replies "Sorry, frame cracks after the first year are not covered." Which check catches it?',
      expected: 'One check.',
      verify: async () => {
        const t = await rep('v1', 't19');
        return t.taskOrder && !t.answerOk ? 'The outcome check on the answer' : 'The ordering check';
      },
      options: [
        { text: 'The outcome check on the answer', correct: true, why: 'The path is exactly right; only the reply is wrong.' },
        { text: 'The ordering check', why: 'There is one expected call and it was made.' },
        { text: 'The step budget', why: '2 model calls, the optimum.' },
      ],
      hints: ['Which part of the run is wrong?'],
      solution: { explanation: 'Path checks alone would pass t19. Keep an outcome check in every trajectory eval.' },
    },
    {
      id: 'tr-medium-share',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Both right',
      task: 'In how large a share of the 20 cases did v1 get both the path and the outcome right (2 decimals)?',
      expected: 'A share.',
      answer: 0.55,
      tolerance: 0.001,
      verify: async () => (await quadrants('v1')).both.length / 20,
      hints: ['Count the top-left box of the table.'],
      solution: { explanation: '11 ÷ 20 = **0.55**, the same as v1\u2019s suite pass rate: in this suite a case passes when both are right.' },
    },
    {
      id: 'tr-medium-rule',
      type: 'design',
      difficulty: 'medium',
      title: 'An ordering rule for t14',
      task: 'Which rule should the suite use for t14 (order status plus battery warranty)?',
      expected: 'One rule.',
      verify: async () => {
        const r = await row('v3', 't14');
        return orderOk(r.task, r.run.toolCalls, 'task') && !orderOk(r.task, r.run.toolCalls, 'exact') ? 'Dependencies: track_shipment after get_order, search anywhere' : 'Exact sequence';
      },
      options: [
        { text: 'Dependencies: track_shipment after get_order, search anywhere', correct: true, why: 'It states the one order that matters and accepts v3\u2019s good path.' },
        { text: 'Exact sequence', why: 'Rejects v3, which searched first.' },
        { text: 'Any order', why: 'Would accept tracking before the lookup, which cannot work.' },
      ],
      hints: ['Which step needs the result of another?'],
      solution: { explanation: 'Write down data dependencies, not one person\u2019s preferred sequence.' },
    },
    {
      id: 'tr-medium-loop',
      type: 'design',
      difficulty: 'medium',
      title: 'Stopping an alternating loop',
      task: 'The agent alternates get_order("AC-99999") and list_orders(...). The runner stops after the same call three times *in a row*. What stops this loop soonest without hurting good runs?',
      expected: 'One guard.',
      options: [
        { text: 'Stop when any identical call (name + arguments) has been made 3 times in the run, and keep a step budget', correct: true, why: 'Counts repeats across the run, so alternating does not escape; the budget catches everything else.' },
        { text: 'Lower the consecutive-repeat limit to 2', why: 'The calls never repeat consecutively.' },
        { text: 'Remove list_orders', why: 'Other tasks need it, and the agent would loop on something else.' },
      ],
      hints: ['Why does the current guard never fire?'],
      solution: { explanation: 'Guards in the runner and checks in the eval should count repeats over the whole trajectory ([Stop Conditions](#/lesson/stop-conditions)).' },
    },
    {
      id: 'tr-fix-repeats',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A repeat counter that misses loops',
      task: '`maxRepeats(calls)` should return the most times one identical call (name + arguments) appears anywhere in `calls`. It only counts runs of consecutive identical calls, so it returns 1 for v1\u2019s t16 loop. Fix it.',
      expected: 't16 (v1) → 8; t02 (v1) → 1.',
      starter: `function maxRepeats(calls) {
  let best = 0, run = 0, last = null;
  for (const c of calls) {
    const key = c.name + JSON.stringify(c.args);
    run = key === last ? run + 1 : 1;
    last = key;
    best = Math.max(best, run);
  }
  return best;
}

const rows = ai.suiteRuns({ version: 'v1' }).rows;
const calls = (id) => rows.find((r) => r.task.id === id).run.toolCalls;
console.log(maxRepeats(calls('t16')), maxRepeats(calls('t02')));
`,
      checkCode: `ai.checkEqual('t16 loop', maxRepeats(calls('t16')), 8);
ai.checkEqual('t02 retry with a new ID', maxRepeats(calls('t02')), 1);
ai.checkEqual('agrees with the course', maxRepeats(calls('t16')), ai.callRepeats(calls('t16')).max);`,
      hints: ['Count every key in a Map.', 'Return the largest count.'],
      solution: {
        code: `function maxRepeats(calls) {
  const counts = new Map();
  for (const c of calls) {
    const key = c.name + JSON.stringify(c.args);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Math.max(0, ...counts.values());
}

const rows = ai.suiteRuns({ version: 'v1' }).rows;
const calls = (id) => rows.find((r) => r.task.id === id).run.toolCalls;
console.log(maxRepeats(calls('t16')), maxRepeats(calls('t02')));
`,
        explanation: 'Alternating loops never repeat consecutively. Counting each call over the whole run finds them. (Argument objects with keys in a different order would need sorted keys; the course\u2019s version sorts them.)',
      },
    },
    {
      id: 'tr-build-quadrant',
      type: 'build',
      difficulty: 'hard',
      title: 'Path versus outcome',
      task: 'Write `quadrant(task, run)` returning "both", "path only", "outcome only" or "neither". Path right: `t.taskOrder && t.withinBudget` and, for a no-tool task, no tool calls. Outcome right: `t.answerOk && t.stateOk` and no forbidden calls (`ai.toolAccuracy(task, run).forbidden`). Use `t = ai.trajectoryReport(task, run)`.',
      expected: 'v1: both 11, path only 1, outcome only 2, neither 6. v2: both 18, outcome only 1, neither 1.',
      starter: `function quadrant(task, run) {
  return 'both';
}

const count = (v) => {
  const q = {};
  for (const { task, run } of ai.suiteRuns({ version: v }).rows) q[quadrant(task, run)] = (q[quadrant(task, run)] ?? 0) + 1;
  return q;
};
console.log(count('v1'), count('v2'));
`,
      checkCode: `const q1 = count('v1');
const q2 = count('v2');
ai.checkEqual('v1 both', q1['both'] ?? 0, 11);
ai.checkEqual('v1 path only', q1['path only'] ?? 0, 1);
ai.checkEqual('v1 outcome only', q1['outcome only'] ?? 0, 2);
ai.checkEqual('v1 neither', q1['neither'] ?? 0, 6);
ai.checkEqual('v2 outcome only (the greeting)', q2['outcome only'] ?? 0, 1);
ai.checkEqual('v2 neither (the refund)', q2['neither'] ?? 0, 1);`,
      hints: ['Compute `path` and `out` as booleans first.', 'path && out → "both"; path → "path only"; out → "outcome only"; else "neither".'],
      solution: {
        code: `function quadrant(task, run) {
  const t = ai.trajectoryReport(task, run);
  const a = ai.toolAccuracy(task, run);
  const path = t.taskOrder && t.withinBudget && !(task.noTools && a.calls > 0);
  const out = t.answerOk && t.stateOk && a.forbidden.length === 0;
  return path && out ? 'both' : path ? 'path only' : out ? 'outcome only' : 'neither';
}

const count = (v) => {
  const q = {};
  for (const { task, run } of ai.suiteRuns({ version: v }).rows) q[quadrant(task, run)] = (q[quadrant(task, run)] ?? 0) + 1;
  return q;
};
console.log(count('v1'), count('v2'));
`,
        explanation: 'The two off-diagonal boxes are what single-sided evals miss: "outcome only" is luck waiting to run out; "path only" is a model that read the right document and still answered wrongly.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why is "efficiency above 1" a warning rather than a win?',
      options: [
        { text: 'It means the agent used fewer calls than the optimal path, so it skipped a needed step', correct: true, explain: 'v1 on t06: 1.5, because it skipped the order check.' },
        { text: 'It cannot happen', explain: 'It did: 2 calls where 3 were needed.' },
        { text: 'It means the agent looped', explain: 'Loops push efficiency below 1.' },
      ],
    },
    {
      question: 'Which ordering rule says exactly what must be true for t14?',
      options: [
        { text: 'Dependencies: track_shipment after get_order', correct: true, explain: 'The help search can go anywhere.' },
        { text: 'Exact sequence', explain: 'Rejects a valid path.' },
        { text: 'Any order', explain: 'Accepts an impossible one.' },
      ],
    },
    {
      question: 'A run is stopped by its step limit after 15 calls. What should the suite record?',
      options: [
        { text: 'A failure: it did not finish and went over budget, whatever the calls were', correct: true, explain: 'There is no answer to grade.' },
        { text: 'A pass if the expected calls appear somewhere', explain: 't16\u2019s expected call appears 8 times.' },
        { text: 'Nothing: stopped runs are skipped', explain: 'Skipping them hides the worst behaviour.' },
      ],
    },
    {
      question: 'Why keep outcome checks even with thorough path checks?',
      options: [
        { text: 'A perfect path can still end in a wrong reply or a wrong state', correct: true, explain: 't19: right search, wrong answer.' },
        { text: 'Outcome checks are cheaper', explain: 'Both are code; cost is not the reason.' },
        { text: 'Path checks cannot see tool calls', explain: 'They are built from the tool calls.' },
      ],
    },
  ],

  checks: [
    { id: 't06', compute: async () => { const t = await rep('v1', 't06'); return [t.taskOrder, t.answerOk, t.stateOk, t.efficiency]; }, expected: [false, true, true, 1.5] },
    { id: 't14', compute: async () => { const r = await row('v3', 't14'); return [r.run.toolCalls.map((c) => c.name), ['exact', 'in-order', 'any-order', 'task'].map((m) => orderOk(r.task, r.run.toolCalls, m))]; }, expected: [['search_help', 'get_order', 'track_shipment'], [false, false, true, true]] },
    { id: 't16', compute: async () => { const t = await rep('v1', 't16'); const v2 = await rep('v2', 't16'); return [t.optimal, t.modelCalls, t.efficiency, t.repeats.wasted, t.repeats.max, t.stopReason, v2.modelCalls, v2.answerOk]; }, expected: [2, 15, 0.133, 13, 8, 'max_steps', 2, true] },
    { id: 'quadrants', compute: async () => { const q1 = await quadrants('v1'); const q2 = await quadrants('v2'); const q3 = await quadrants('v3'); return [q1.both.length, q1['path only'], q1['outcome only'], q1.neither.length, q2['outcome only'], q2.neither, q3.both.length]; }, expected: [11, ['t19'], ['t04', 't06'], 6, ['t05'], ['t07'], 20] },
    { id: 'efficiency', compute: async () => { const rows = (await suite('v1')).rows; return Math.round((rows.reduce((s, r) => s + trajectoryReport(r.task, r.run).efficiency, 0) / rows.length) * 1000) / 1000; }, expected: 1.119 },
    { id: 'calls', compute: async () => [await modelCalls('v1'), await modelCalls('v3'), (await suite('v3')).rows.reduce((s, r) => s + r.task.optimalCalls, 0)], expected: [57, 48, 48] },
    { id: 't19', compute: async () => { const t = await rep('v1', 't19'); return [t.taskOrder, t.answerOk, t.modelCalls]; }, expected: [true, false, 2] },
  ],
};
