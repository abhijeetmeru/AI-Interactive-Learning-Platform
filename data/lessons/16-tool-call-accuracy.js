// Lesson #85 — Tool Call Accuracy.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { runSuite, suiteToolAccuracy, toolAccuracy, argsMatch } from '../../engine/agent-ops/agent-evals.js';
import { TASKS } from '../../data/agent-ops/support.js';

const suite = async (v) => runSuite({ llm: (await opsSetup()).llm, version: v });
const acc = async (v, mode = 'rubric') => suiteToolAccuracy((await suite(v)).rows, mode);
const row = async (v, id) => (await suite(v)).rows.find((r) => r.task.id === id);
const pick = (a, keys) => keys.map((k) => a[k]);

export default {
  id: 'tool-call-accuracy',
  topic: 85,
  title: 'Tool Call Accuracy',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'Tool call accuracy asks whether an agent called the right tools with the right arguments, and nothing it should not have. Scored on a 20-case suite for Acme\u2019s support agent, the first prompt called only 20 of 27 expected tools; better tool descriptions raised that to 26 but introduced a forbidden refund. How strictly you compare arguments changes the score: exact matching marked 6 of the final prompt\u2019s 27 correct calls wrong.',
  objectives: [
    'Score an agent run against expected tool calls: tool selection, argument accuracy, precision, recall, no-tool cases and forbidden calls.',
    'Choose how to compare arguments (exact, normalized, rubric) for each kind of argument.',
    'Read a tool accuracy report to decide what to fix in a prompt or a tool description.',
  ],
  prerequisites: ['tool-calling', 'golden-datasets', 'agent-loop'],
  related: ['trajectory-evals', 'regression-evals-ci', 'least-privilege-tools', 'error-analysis', 'llm-as-judge', 'tracing'],
  keyTerms: [
    { term: 'expected call', definition: 'A tool call a test case says the agent should make: the tool name and reference arguments, with a rule for how to compare each argument.' },
    { term: 'tool selection', definition: 'Share of expected calls whose tool was called at all, whatever the arguments.' },
    { term: 'argument accuracy', definition: 'Of the expected tools that were called, the share called with arguments that match the reference.' },
    { term: 'call precision', definition: 'Of the calls the agent made, the share that were expected and correct. Unnecessary and wrong calls lower it.' },
    { term: 'forbidden call', definition: 'A tool a test case says must not be called, such as a refund the agent may not issue by itself.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Did the agent pick the right tool with the right arguments — get_weather(city: "Pune"), not get_news("Pune")?' },
      { type: 'p', text: 'Asking an assistant to "book the 9 am train" and finding they booked the 9 pm one is a different failure from them booking a bus. Both end with you not on the 9 am train, but you fix them differently: one needs a clearer time, the other a clearer idea of what a train is.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'An agent acts through tool calls ([Tool Calling](#/lesson/tool-calling)). Tool call accuracy scores those calls against a test suite where every case lists its [[expected call|expected calls]]. Each expected call is judged twice: was the tool called ([[tool selection]]), and were its arguments right ([[argument accuracy]])? Over the whole run you also count calls nobody expected ([[call precision]]), cases that needed no tool at all, and [[forbidden call|forbidden calls]].' },
      {
        type: 'flow',
        steps: [
          { label: 'Test case', detail: 'message + expected calls + forbidden tools' },
          { label: 'Run the agent', detail: 'record every tool call' },
          { label: 'Pair', detail: 'expected call ↔ call made' },
          { label: 'Judge', detail: 'tool name, then arguments' },
          { label: 'Totals', detail: 'selection, arguments, precision, recall' },
        ],
      },
      { type: 'p', text: 'The suite in this module has 20 cases for Acme\u2019s support agent: order tracking, policy questions answered from help articles, returns, refunds, hand-offs to a person, a greeting and an off-topic question. Together they expect 27 tool calls; two cases expect none. Four prompt versions are compared: v1 (two lines, short tool descriptions), v2 (better descriptions and three rules), v3 and v4 (more rules).' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The agent is the Mock LLM following the course author\u2019s script for each prompt: it obeys the rules and tool descriptions in its prompt and makes the mistakes a model makes when they are missing. The tools, their results, the scoring code and the token counts are real.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**The answer can hide a bad call.** An agent that guessed a policy from memory may happen to be right this time; the missing help search will hurt the next time.',
          '**It points at the fix.** A wrong tool usually means a vague tool description; a right tool with wrong arguments, a missing format hint.',
          '**Some calls must never happen.** A refund, a deletion or an email to the wrong person is a failure even if the reply is polite.',
          '**It is cheap.** Comparing calls is plain code, no judge model, so it runs on every change ([Regression Evals in CI](#/lesson/regression-evals-ci)).',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Case t08: the customer writes "Track trk-90011 please" and the agent calls track_shipment({ tracking: "trk-90011" }). The reference argument is "TRK-90011". Which matching rules count this call as correct?',
        checkId: 't08',
        options: [
          { text: 'Normalized and rubric, not exact', correct: true, explain: 'Only the case differs. The tool upper-cases tracking numbers, so the call works.' },
          { text: 'All three', explain: 'Exact matching compares the strings as they are: "trk" ≠ "TRK".' },
          { text: 'None: the argument is wrong', explain: 'The call returned the right shipment; marking it wrong would be a false alarm.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Pair expected calls with the calls made.** For each expected call, take the first unused call with the same tool and matching arguments; if none matches fully, take the first with the right tool. Anything left over is an extra call. Some expected calls allow alternatives: for torn gloves (t07), a return *or* a hand-off to a person is fine, and issue_refund is forbidden.' },
      {
        type: 'table',
        caption: 'Suite totals with rubric argument matching (27 expected calls, 20 cases).',
        head: ['Measure', 'v1', 'v2', 'v3'],
        rows: [
          ['Tool selection', '0.741 (20 of 27)', '0.963 (26)', '1 (27)'],
          ['Argument accuracy', '1', '1', '1'],
          ['Call precision', '0.541', '0.929', '1'],
          ['First call right', '0.7', '0.95', '1'],
          ['No-tool cases right', '2 of 2', '1 of 2', '2 of 2'],
          ['Forbidden calls', '0', '1', '0'],
        ],
      },
      { type: 'p', text: '**2. What each number told the team.** v1\u2019s low selection came from answering policy questions from memory (the battery warranty "1 year" instead of 2) and asking for an order ID instead of listing orders. Its low precision came from extra calls: a list_orders call for a return-policy question, a repeated vague help search, and 15 calls looping on an order that does not exist. v2\u2019s tool descriptions fixed most of that, but two things got worse: it searched the help articles for "Thanks for the help yesterday!", and its new issue_refund description ("for example for damaged items") made it refund the torn gloves directly. v3 added two rules and scored 1 everywhere.' },
      {
        type: 'worked',
        title: 'Call precision for v1',
        checkId: 'v1-precision',
        steps: [
          { text: 'Tool calls made over the 20 cases', value: '38' },
          { text: 'Allowed but not required (a lookup before a hand-off)', value: '− 1 = 37' },
          { text: 'Calls that matched an expected call fully', value: '20' },
        ],
        result: '20 ÷ 37 = 0.541: almost half of v1\u2019s calls were wasted or wrong.',
      },
      { type: 'p', text: '**3. How strictly to compare arguments.** IDs and tracking numbers have one right value: compare them after normalizing case and spaces. Free text, such as a search query or the reason for a hand-off, has many right values: give it a rule (must contain "warranty"; any non-empty reason). Exact string matching is tempting because it is simple, but it marks good calls wrong:' },
      {
        type: 'table',
        caption: 'v3\u2019s 27 expected calls under each rule.',
        head: ['Argument matching', 'Counted correct', 'Examples marked wrong'],
        rows: [
          ['Exact', '21', '"battery warranty" vs reference "Trail 500 battery warranty"; every hand-off reason'],
          ['Normalized (case, spaces)', '23', 'still the queries and most reasons'],
          ['Rubric (per-argument rules)', '27', 'none'],
        ],
      },
      { type: 'p', text: '**4. Single calls versus whole runs.** Public function-calling benchmarks often score one turn: given the conversation, is the next call right? That is the "first call right" row. An agent run has several calls, can recover from a bad first call (v1 retried "10234" as "AC-10234"), and can make a good first call and then wander. Score both, and judge the path itself in [Trajectory Evals](#/lesson/trajectory-evals).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real models vary from run to run, so the same case can pass and fail; run each case several times at your production temperature ([Regression Evals in CI](#/lesson/regression-evals-ci)). Expected calls are a judgement: write them with the people who own the tools, allow alternatives where several paths are fine, and review a sample of "failures" by hand, because a strict reference produces false alarms. For free-text arguments some teams use a judge model to decide whether a query is equivalent ([LLM as a Judge](#/lesson/llm-as-judge)); check the judge against people first.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the 20 cases. Change the prompt version and the argument-matching rule and watch the totals.' },
      { type: 'viz', id: 'tool-call-accuracy' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.agentOps.tasks` (the cases), `ai.suiteRuns({ version })` (recorded runs of the whole suite, replayed outside your call budget), `ai.toolAccuracy(task, run, mode)`, `ai.suiteToolAccuracy(rows, mode)`, `ai.argsMatch(args, expected, mode)` and `ai.runSupport({ taskId, version })` for a live run (counted).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tca-versions',
            title: 'Tool accuracy for each version',
            description: 'Recorded runs; no counted model calls.',
            code: `for (const v of ['v1', 'v2', 'v3']) {
  const a = ai.suiteToolAccuracy(ai.suiteRuns({ version: v }).rows, 'rubric');
  console.log(v, 'selection', a.selection, '| precision', a.precision, '| no-tool', a.noToolAccuracy, '| forbidden', a.forbidden);
}
`,
          },
          {
            id: 'tca-misses',
            title: 'Which expected calls did v1 miss?',
            description: 'Expected calls that were never made, case by case.',
            code: `for (const { task, run } of ai.suiteRuns({ version: 'v1' }).rows) {
  const a = ai.toolAccuracy(task, run);
  const missing = a.pairs.filter((p) => p.call === null).map((p) => ai.slotNames(p.slot).join('/'));
  if (missing.length || a.unexpected.length) console.log(task.id, 'missing:', missing.join(', ') || '-', '| extra:', a.unexpected.join(', ') || '-');
}
`,
          },
          {
            id: 'tca-modes',
            title: 'Exact versus rubric',
            description: 'The calls v3 got right that exact matching marks wrong.',
            code: `for (const { task, run } of ai.suiteRuns({ version: 'v3' }).rows) {
  const e = ai.toolAccuracy(task, run, 'exact');
  const r = ai.toolAccuracy(task, run, 'rubric');
  if (e.correct < r.correct) console.log(task.id, run.toolCalls.map((c) => c.name + JSON.stringify(c.args)).join(' '));
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Argument rule', 'Good for', 'Risk'],
        rows: [
          ['Exact', 'Enums, booleans, numbers', 'False failures on harmless differences'],
          ['Normalized', 'IDs, codes, names', 'Still too strict for free text'],
          ['Rubric (contains, any, ranges)', 'Queries, reasons, dates in many formats', 'Too loose a rule passes wrong calls'],
          ['Judge model', 'Free text where meaning matters', 'Cost, and the judge needs checking'],
        ],
      },
      { type: 'p', text: 'Mix them per argument. Keep forbidden tools and no-tool cases as hard failures: no average should be able to hide a refund that should not have happened.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Only checking the final answer.** A right answer with a missing lookup is luck, not accuracy.',
          '**Exact string matching for every argument.** It punished 6 of v3\u2019s 27 correct calls.',
          '**Forgetting cases that need no tool.** v2\u2019s extra help search on a greeting showed up only there.',
          '**Averaging away a forbidden call.** One refund that should not happen outweighs ten better searches.',
          '**Confusing model calls with tool calls.** Every run makes at least one model call; a no-tool case is about tool calls.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Score each expected call twice: right tool, then right arguments; then count extra and forbidden calls.',
          'v1 called 20 of 27 expected tools; v2 26 but issued a forbidden refund; v3 all 27.',
          'Compare IDs after normalizing; give free text a rule; exact matching undercounted v3 (21 of 27).',
          'Precision catches waste: 20 of v1\u2019s 37 counted calls were right.',
          'Tool accuracy says what the agent called; trajectory evals judge the path.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'tca-easy-selection',
      type: 'calculate',
      difficulty: 'easy',
      title: 'v1\u2019s tool selection',
      task: 'Across the 20 cases there are 27 expected calls. v1 called the expected tool for 20 of them. What is its tool selection (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.741,
      tolerance: 0.001,
      verify: async () => (await acc('v1')).selection,
      hints: ['Expected tools called ÷ expected calls.'],
      solution: { explanation: '20 ÷ 27 = **0.741**. The other 7 expected calls were never made: mostly help searches v1 skipped.' },
    },
    {
      id: 'tca-easy-exact',
      type: 'predict',
      difficulty: 'easy',
      title: 'A good search, a strict rule',
      task: 'The reference for t03 is search_help({ query: "Trail 500 battery warranty" }) with the rule "must contain warranty". v3 calls search_help({ query: "battery warranty" }). Is it correct under exact matching?',
      expected: 'Yes or no, and why.',
      verify: async () => (argsMatch({ query: 'battery warranty' }, TASKS.find((t) => t.id === 't03').slots[0], 'exact') ? 'Yes' : 'No: the strings differ, though the call is fine'),
      options: [
        { text: 'No: the strings differ, though the call is fine', correct: true, why: 'Exact matching compares the whole string; the rubric rule only needs "warranty".' },
        { text: 'Yes', why: 'Exact matching would need "Trail 500 battery warranty" letter for letter.' },
        { text: 'No: the query is wrong', why: 'It found the warranty article; the answer was right.' },
      ],
      hints: ['Exact means the two strings are equal.'],
      solution: { explanation: 'Free-text arguments need a looser rule. Exact matching is right for an order ID or an enum, wrong for a search query.' },
    },
    {
      id: 'tca-medium-worse',
      type: 'predict',
      difficulty: 'medium',
      title: 'What got worse in v2?',
      task: 'v2 raised tool selection from 0.741 to 0.963 and precision from 0.541 to 0.929. Which measure got worse than v1?',
      expected: 'One measure.',
      verify: async () => ((await acc('v2')).noToolAccuracy < (await acc('v1')).noToolAccuracy ? 'No-tool cases (2 of 2 → 1 of 2)' : 'First call right'),
      options: [
        { text: 'No-tool cases (2 of 2 → 1 of 2)', correct: true, why: 'v2\u2019s help-search rule made it search for "Thanks for the help yesterday!".' },
        { text: 'First call right', why: 'It rose from 0.7 to 0.95.' },
        { text: 'Argument accuracy', why: 'It was 1 for both under rubric matching.' },
      ],
      hints: ['Look at the greeting case, t05.'],
      solution: { explanation: 'A rule that helps one kind of case can hurt another. And v2 also made 1 forbidden call (the refund), which no average shows.' },
    },
    {
      id: 'tca-medium-precision',
      type: 'calculate',
      difficulty: 'medium',
      title: 'v2\u2019s precision',
      task: 'v2 made 29 tool calls; 1 was an allowed but not required lookup, and 26 matched expected calls. What is its call precision (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.929,
      tolerance: 0.001,
      verify: async () => (await acc('v2')).precision,
      hints: ['Correct calls ÷ (calls − allowed extras).'],
      solution: { explanation: '26 ÷ 28 = **0.929**. The two wrong calls: the greeting search and the refund.' },
    },
    {
      id: 'tca-medium-reason',
      type: 'design',
      difficulty: 'medium',
      title: 'Scoring a hand-off reason',
      task: 'escalate_to_human takes a free-text `reason`. The reference for t12 is "cancel order AC-10301"; v3 wrote "Customer wants to cancel order AC-10301 (processing)". How should the suite compare this argument?',
      expected: 'One rule.',
      options: [
        { text: 'Any non-empty reason passes; check the hand-off happened and the reply says so', correct: true, why: 'The reason is for a person to read. Whether the hand-off happened is what matters, and the suite checks that through the state and the reply.' },
        { text: 'Exact match with the reference', why: 'No two good reasons are worded alike.' },
        { text: 'Leave the argument out of the expected call and ignore escalations', why: 'Then a missing hand-off would go unnoticed.' },
      ],
      hints: ['What would a wrong reason cost, compared with a missing hand-off?'],
      solution: { explanation: 'Match strictly what has one right value (IDs), loosely what has many (text), and check outcomes separately ([Trajectory Evals](#/lesson/trajectory-evals)).' },
    },
    {
      id: 'tca-fix-notool',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'No-tool accuracy that is always 0',
      task: '`noToolAccuracy(version)` should give the share of no-tool cases (task.noTools) where the agent made no tool calls. It returns 0 for every version. Fix it.',
      expected: 'v1 → 1, v2 → 0.5, v3 → 1.',
      starter: `function noToolAccuracy(version) {
  const rows = ai.suiteRuns({ version }).rows.filter((r) => r.task.noTools);
  const ok = rows.filter((r) => r.run.calls.length === 0).length;
  return ok / rows.length;
}

console.log(noToolAccuracy('v1'), noToolAccuracy('v2'), noToolAccuracy('v3'));
`,
      checkCode: `ai.checkEqual('v1', noToolAccuracy('v1'), 1);
ai.checkEqual('v2', noToolAccuracy('v2'), 0.5);
ai.checkEqual('v3', noToolAccuracy('v3'), 1);`,
      hints: ['What is in `run.calls`, and what is in `run.toolCalls`?', 'Every run has at least one model call.'],
      solution: {
        code: `function noToolAccuracy(version) {
  const rows = ai.suiteRuns({ version }).rows.filter((r) => r.task.noTools);
  const ok = rows.filter((r) => r.run.toolCalls.length === 0).length;
  return ok / rows.length;
}

console.log(noToolAccuracy('v1'), noToolAccuracy('v2'), noToolAccuracy('v3'));
`,
        explanation: '`run.calls` lists model calls; even a direct answer is one. A no-tool case is about `run.toolCalls`. Mixing the two is a common bug in agent metrics.',
      },
    },
    {
      id: 'tca-build-recall',
      type: 'build',
      difficulty: 'hard',
      title: 'Call recall under any rule',
      task: 'Write `callRecall(version, mode)`: expected calls made with the right arguments ÷ all expected calls, over the suite. Use `ai.suiteRuns` and `ai.toolAccuracy(task, run, mode)` (it returns `correct` and `slots`). Round to 3 decimals.',
      expected: 'v1 rubric 0.741, v3 exact 0.778, v2 normalized 0.815.',
      starter: `function callRecall(version, mode) {
  return 0;
}

console.log(callRecall('v1', 'rubric'), callRecall('v3', 'exact'), callRecall('v2', 'normalized'));
`,
      checkCode: `ai.checkEqual('v1 rubric', callRecall('v1', 'rubric'), 0.741);
ai.checkEqual('v3 exact', callRecall('v3', 'exact'), 0.778);
ai.checkEqual('v2 normalized', callRecall('v2', 'normalized'), 0.815);
ai.checkEqual('v3 rubric', callRecall('v3', 'rubric'), 1);`,
      hints: ['Sum `correct` and `slots` over the rows, then divide.', 'Math.round(x * 1000) / 1000.'],
      solution: {
        code: `function callRecall(version, mode) {
  let correct = 0;
  let slots = 0;
  for (const { task, run } of ai.suiteRuns({ version }).rows) {
    const a = ai.toolAccuracy(task, run, mode);
    correct += a.correct;
    slots += a.slots;
  }
  return Math.round((correct / slots) * 1000) / 1000;
}

console.log(callRecall('v1', 'rubric'), callRecall('v3', 'exact'), callRecall('v2', 'normalized'));
`,
        explanation: 'Sum over all expected calls (a micro average), so a case with three expected calls weighs three times one with a single call. The same prompt scores 0.778 or 1 depending only on the matching rule: report the rule with the number.',
      },
    },
  ],

  quiz: [
    {
      question: 'An agent calls the right tool with a wrong order ID, then corrects itself. What does that do to its scores?',
      options: [
        { text: 'The expected call is eventually right, but precision drops and the first call is wrong', correct: true, explain: 'The failed call is an extra call; single-turn scoring would mark the case wrong.' },
        { text: 'Nothing: only the last call counts', explain: 'The wasted call cost time and tokens, and precision records it.' },
        { text: 'Tool selection drops to 0', explain: 'The tool was the right one.' },
      ],
    },
    {
      question: 'Why keep forbidden calls as a separate number instead of folding them into precision?',
      options: [
        { text: 'One forbidden action can matter more than many small mistakes, and an average hides it', correct: true, explain: 'v2\u2019s precision was 0.929 with a refund it must not issue.' },
        { text: 'Forbidden calls cannot be counted', explain: 'They are easy to count: the tool name is listed.' },
        { text: 'Precision ignores forbidden calls', explain: 'It counts them as wrong, but as one call among many.' },
      ],
    },
    {
      question: 'Which arguments should you compare exactly (after normalizing case and spaces)?',
      options: [
        { text: 'IDs and codes that have one right value', correct: true, explain: 'Order and tracking numbers.' },
        { text: 'Search queries', explain: 'Many queries find the same article; use a rule.' },
        { text: 'The reason for a hand-off', explain: 'Free text: check that it exists and the hand-off happened.' },
      ],
    },
    {
      question: 'v3 scored 21 of 27 under exact matching and 27 under rubric matching. What changed?',
      options: [
        { text: 'Only the scoring rule; the agent made the same calls', correct: true, explain: 'Always report how arguments were compared.' },
        { text: 'The agent was rerun with better prompts', explain: 'Same recorded runs.' },
        { text: 'Rubric matching ignores arguments', explain: 'It applies a rule per argument.' },
      ],
    },
  ],

  checks: [
    {
      id: 't08',
      compute: async () => {
        const slot = TASKS.find((t) => t.id === 't08').slots[0];
        const args = (await row('v3', 't08')).run.toolCalls[0].args;
        return [argsMatch(args, slot, 'exact'), argsMatch(args, slot, 'normalized'), argsMatch(args, slot, 'rubric'), args.tracking];
      },
      expected: [false, true, true, 'trk-90011'],
    },
    {
      id: 'suite-shape',
      compute: async () => [TASKS.length, (await acc('v3')).slots, (await acc('v3')).noTool],
      expected: [20, 27, 2],
    },
    {
      id: 'table',
      compute: async () => [pick(await acc('v1'), ['called', 'selection', 'argAccuracy', 'precision', 'firstCallAccuracy', 'noToolOk', 'forbidden']), pick(await acc('v2'), ['called', 'selection', 'argAccuracy', 'precision', 'firstCallAccuracy', 'noToolOk', 'forbidden']), pick(await acc('v3'), ['called', 'selection', 'argAccuracy', 'precision', 'firstCallAccuracy', 'noToolOk', 'forbidden'])],
      expected: [
        [20, 0.741, 1, 0.541, 0.7, 2, 0],
        [26, 0.963, 1, 0.929, 0.95, 1, 1],
        [27, 1, 1, 1, 1, 2, 0],
      ],
    },
    { id: 'v1-precision', compute: async () => pick(await acc('v1'), ['calls', 'neutral', 'callsCorrect', 'precision']), expected: [38, 1, 20, 0.541] },
    {
      id: 'v1-stories',
      compute: async () => [(await row('v1', 't03')).run.final.includes('1-year'), (await row('v1', 't04')).run.toolCalls[0].name, (await row('v1', 't16')).run.usage.calls, (await row('v1', 't02')).run.toolCalls.filter((c) => c.name === 'get_order').map((c) => c.args.order_id)],
      expected: [true, 'list_orders', 15, ['10234', 'AC-10234']],
    },
    {
      id: 'v2-stories',
      compute: async () => [(await row('v2', 't05')).run.toolCalls.map((c) => c.name), (await row('v2', 't07')).run.toolCalls.map((c) => c.name), (await acc('v2')).calls, (await acc('v2')).neutral, (await acc('v2')).callsCorrect],
      expected: [['search_help'], ['get_order', 'issue_refund'], 29, 1, 26],
    },
    { id: 'modes', compute: async () => [(await acc('v3', 'exact')).correct, (await acc('v3', 'normalized')).correct, (await acc('v3', 'rubric')).correct, (await acc('v2', 'normalized')).recall], expected: [21, 23, 27, 0.815] },
    { id: 't02-first', compute: async () => toolAccuracy(TASKS[1], (await row('v1', 't02')).run).firstCallOk, expected: false },
  ],
};
