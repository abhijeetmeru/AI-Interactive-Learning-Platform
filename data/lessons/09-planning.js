// Lesson #42 — Planning.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { tracePlanAndExecute, planWaves, resolveArgs, validatePlan, tripTotal, PLANNER_INSTRUCTION } from '../../engine/agents/planning.js';
import { OFFSITE_TASK, OFFSITE_TOOLS, OFFSITE_PLAN, createOffsiteExecutors } from '../agents/goa-offsite.js';

const tools = Object.values(OFFSITE_TOOLS);
async function runs(soldOut = false) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  const pe = tracePlanAndExecute({ llm, task: OFFSITE_TASK, tools, executors: createOffsiteExecutors({ soldOut }) }).result;
  const re = traceAgentRun({ llm, messages: [{ role: 'user', content: OFFSITE_TASK }], tools, executors: createOffsiteExecutors({ soldOut }) }).result;
  return { pe, re, tk, llm };
}
const secs = (ms) => Math.round(ms / 100) / 10;
const toolTokens = async () => (await loadRealTokenizer()).count(JSON.stringify(tools));
const results = { s1: createOffsiteExecutors().get_budget(), s2: createOffsiteExecutors().search_flights({ people: 4 }) };
results.s3 = createOffsiteExecutors().remaining_budget({ total: results.s1.total, spent: results.s2.cheapest.total });

export default {
  id: 'planning',
  topic: 42,
  title: 'Planning',
  track: 'agents',
  level: 'intermediate',
  module: 9,
  minutes: 35,
  summary: 'Planning means writing the steps down before doing them. In plan-and-execute, one model call produces the whole plan as data (tools, arguments, dependencies); code checks it, runs it in order and calls the model again only to re-plan after a failure and to write the answer. It needs far fewer model calls than ReAct, can be checked and approved before anything runs, but goes stale when the world surprises it.',
  objectives: [
    'Describe plan-and-execute and how it differs from ReAct (deciding one step at a time).',
    'Represent a plan as data: steps with a tool, arguments, references to earlier results and dependencies; check it in code before running it.',
    'Run independent steps together (waves), and re-plan when a step fails.',
    'Choose between planning first and deciding as you go, using measured calls, tokens and time.',
  ],
  prerequisites: ['agent-loop', 'react-pattern'],
  related: ['stop-conditions', 'structured-outputs', 'reflection', 'human-in-the-loop', 'orchestrator-worker', 'trajectory-evals'],
  keyTerms: [
    { term: 'plan', definition: 'A list of steps written before any of them runs. Here each step names a tool, its arguments and the steps it depends on.' },
    { term: 'plan-and-execute', definition: 'An agent design: a planner call writes the whole plan, code (or a cheaper executor) carries it out, and the model is called again only to re-plan or to write the answer.' },
    { term: 'dependency', definition: 'A step that must finish before another can start, because the second step uses its result.' },
    { term: 'wave', definition: 'A group of steps whose dependencies are all finished, so they can run at the same time.' },
    { term: 're-planning', definition: 'Asking the planner for new steps after one step failed, keeping the results of the steps that worked.' },
    { term: 'reference', definition: 'An argument that points at an earlier step\u2019s result, such as {"$ref": "s3.hotel_cap"}, filled in by code just before the step runs.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: '"Plan a 3-day Goa trip": first write a step list (budget, flights, hotel, itinerary), then do each step.' },
      { type: 'p', text: 'Nobody books a hotel before checking the budget. You write the list, notice which steps depend on which, do them in order, and change the list if the hotel you wanted is full. An agent that [[plan|plans]] does the same: it writes the steps down first, and only then starts calling tools.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'In the [ReAct pattern](#/lesson/react-pattern) the model decides one step at a time: think, call one tool, look at the result, think again. [[Plan-and-execute]] splits that into two jobs:' },
      {
        type: 'flow',
        steps: [
          { label: 'Planner', detail: '1 model call: all steps as JSON' },
          { label: 'Check the plan', detail: 'code: tools, dependencies' },
          { label: 'Execute', detail: 'code runs the tools in order' },
          { label: 'Re-plan if a step fails', detail: '1 model call' },
          { label: 'Writer', detail: '1 model call: the answer' },
        ],
      },
      { type: 'p', text: 'The course example is a real-feeling version of the easy example: the 4-person Acme support team flies from Pune to Goa for a 3-day offsite with ₹60,000. Five tools are available: `get_budget`, `search_flights`, `remaining_budget`, `search_hotels` and `list_activities`.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Airlines, hotels and prices are invented. The plan, the re-plan and the ReAct choices come from the Mock LLM, scripted to behave like a careful model (simulated). The tools are plain code, and all token counts use a real tokenizer (o200k).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Fewer model calls.** Tools that need no judgment run in code; the model is not asked "what next?" after every result.',
          '**A plan can be checked before anything happens.** Unknown tools, missing steps and loops are caught in code, and a person can approve the plan first ([Human in the Loop](#/lesson/human-in-the-loop)).',
          '**Parallel work.** Steps that do not depend on each other can run at the same time.',
          '**Predictable behaviour.** The same plan runs the same way; logs show what was intended, not only what happened.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The offsite task needs five tool calls. ReAct calls the model once per tool, plus once for the answer. Plan-and-execute calls a planner and a writer. How many model calls does each make when nothing goes wrong?',
        checkId: 'calls-compare',
        options: [
          { text: 'ReAct 6, plan-and-execute 2', correct: true, explain: 'ReAct: 5 tool decisions + 1 answer. Plan-and-execute: 1 planner + 1 writer; the 5 tools run in code.' },
          { text: 'ReAct 5, plan-and-execute 5', explain: 'Plan-and-execute does not ask the model before each tool: that is the point.' },
          { text: 'Both 2', explain: 'ReAct must see each result before choosing the next step.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The plan is data.** The planner is told to answer with JSON only (as in [Structured Outputs](#/lesson/structured-outputs)). Each step names a tool, its arguments and its [[dependency|dependencies]]. An argument that needs an earlier result is a [[reference]]: `{"$ref": "s3.hotel_cap"}` means "the `hotel_cap` field of step s3\u2019s result".' },
      { type: 'code', lang: 'json', code: JSON.stringify(OFFSITE_PLAN.steps.slice(2, 4).map(({ id, tool, args, dependsOn }) => ({ id, tool, args, dependsOn })), null, 1), notes: [{ line: 1, text: 'Two of the five steps. The planner never sees prices: it only says where each number comes from.' }] },
      { type: 'p', text: 'Why references and not numbers? The planner writes the plan *before* any tool runs, so it cannot know the flight price. If it guessed a number, the plan would be wrong; a reference is filled in by code with the real result just before the step runs.' },
      {
        type: 'worked',
        title: 'Filling in the references (checked against the engine)',
        checkId: 'hotel-cap',
        steps: [
          { text: 's1 get_budget', value: '₹60,000, 4 people, 2 nights' },
          { text: 's2 search_flights: cheapest is Konkan Air, ₹3,900 × 4', value: '₹15,600' },
          { text: 's3 remaining_budget(60,000, 15,600)', value: 'left ₹44,400; hotel limit = half = ₹22,200' },
          { text: 's4 search_hotels(Baga, 2 nights, 2 rooms, max ₹22,200): Sea Breeze Inn ₹4,800 × 2 × 2', value: '₹19,200 ✓' },
        ],
        result: 'Every number comes from a tool result, never from the planner\u2019s imagination.',
      },
      { type: 'p', text: '**2. Check before running.** Code rejects a plan that uses a tool the agent does not have, depends on a step that does not exist, uses a reference without declaring the dependency, or has a cycle (s1 waits for s2 while s2 waits for s1). These checks cost no model call and catch the planner\u2019s mistakes before they touch anything.' },
      { type: 'p', text: '**3. Run in waves.** A step can start when every step it depends on has finished. Grouping steps that are ready at the same time gives [[wave|waves]]:' },
      {
        type: 'table',
        caption: 'The offsite plan in dependency order (from the engine).',
        head: ['Wave', 'Steps', 'Why they can start'],
        rows: [
          ['1', 's1 budget, s5 activities in Baga', 'they need nothing'],
          ['2', 's2 flights', 'needs s1 (group size)'],
          ['3', 's3 remaining budget', 'needs s1 and s2'],
          ['4', 's4 hotel', 'needs s1 and s3'],
        ],
      },
      { type: 'p', text: 'Five steps in four waves: only s1 and s5 can run side by side. Real tools that wait on the network (searches, APIs) save time this way; the course runs them one after another, so its timings do not include this gain.' },
      { type: 'p', text: '**4. [[Re-planning]].** If a step fails, the rest of the plan was written on a false assumption. Make Sea Breeze Inn sell out and `search_hotels` in Baga finds nothing within ₹22,200 (Calangute Palms costs ₹27,600). The executor stops, sends the planner what finished and what failed, and gets new steps: a hotel in Panaji (Fontainhas Stay, ₹17,600) and activities there. The trip now costs **₹42,400** instead of **₹43,200**.' },
      { type: 'p', text: '**Measured on this task** (Mock LLM, o200k token counts, simulated time):' },
      {
        type: 'table',
        caption: 'Plan-and-execute vs ReAct on the offsite task (from the engine).',
        head: ['Run', 'Model calls', 'Tokens (in + out)', 'Time (simulated)'],
        rows: [
          ['Plan-and-execute', '2', '501 + 343', '8.3 s'],
          ['ReAct', '6', '3,307 + 272', '7.8 s'],
          ['Plan-and-execute, hotel sold out', '3 (one re-plan)', '1,048 + 448', '11.1 s'],
          ['ReAct, hotel sold out', '7', '4,168 + 319', '9.1 s'],
        ],
      },
      { type: 'p', text: 'Plan-and-execute uses about a quarter of the tokens, mostly because ReAct sends the growing conversation and the tool definitions (263 tokens) with every call. But it is *not* faster here: writing the plan is 256 output tokens in one go, and output tokens are slow (about 6.1 s for the planner call alone). Fewer calls is not the same as less waiting.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real planners write steps in many styles (numbered text, JSON, code), and executors can be plain code, a cheaper model, or a full ReAct agent per step. A step that needs judgment ("pick the nicest hotel") needs a model call, which plan-and-execute would also pay for. And real plans fail in messier ways than an empty search result: timeouts, partial data, results that look fine but are wrong.',
      },
    ],
    visual: [
      { type: 'p', text: 'Run the offsite both ways. Then make Sea Breeze Inn sell out and watch where each approach notices: plan-and-execute at the failed step, ReAct at its next thought.' },
      { type: 'viz', id: 'planning' },
    ],
    code: [
      { type: 'p', text: 'The playground has the offsite world (`ai.offsite`), the plan helpers (`ai.validatePlan`, `ai.planWaves`, `ai.resolveArgs`, `ai.runStep`) and both runs (`ai.planAndExecute()`, `ai.reactOffsite()`).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'pl-compare',
            title: 'Plan first or decide as you go',
            description: 'Calls and tokens for both approaches, with and without the sold-out hotel.',
            code: `for (const soldOut of [false, true]) {
  const pe = ai.planAndExecute({ soldOut });
  const re = ai.reactOffsite({ soldOut });
  console.log(soldOut ? 'hotel sold out' : 'normal');
  console.table([
    { approach: 'plan-and-execute', calls: pe.usage.calls, tokens: pe.usage.input_tokens + pe.usage.output_tokens, replans: pe.replans },
    { approach: 'ReAct', calls: re.usage.calls, tokens: re.usage.input_tokens + re.usage.output_tokens },
  ]);
  console.log(pe.final);
}
`,
          },
          {
            id: 'pl-execute',
            title: 'A tiny executor',
            description: 'Check the plan, then run it wave by wave, filling in references.',
            code: `const plan = ai.offsite.plan;
const toolNames = Object.keys(ai.offsite.tools);
console.log('problems:', ai.validatePlan(plan, toolNames));

const executors = ai.offsite.createExecutors();
const results = {};
for (const wave of ai.planWaves(plan)) {
  for (const id of wave) {
    const step = plan.steps.find((s) => s.id === id);
    const { args, result } = ai.runStep(step, executors, results);
    results[id] = result;
    console.log(id, step.tool, JSON.stringify(args), '→', ai.stepFailed(result) ? 'FAILED' : 'ok');
  }
}
console.log(ai.summarizeTrip(Object.values(results)));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['', 'Plan-and-execute', 'ReAct (step by step)'],
        rows: [
          ['Model calls', 'Few: plan, (re-plan), answer', 'One per step + the answer'],
          ['Tokens', 'Low: each call is short', 'Grows: history re-sent every call'],
          ['Checkable up front', 'Yes: validate or approve the plan', 'No: steps appear one by one'],
          ['Parallel steps', 'Yes: waves', 'Usually one at a time'],
          ['Surprises', 'Needs a failure check and a re-plan', 'Adapts at the next thought'],
          ['Best for', 'Known procedures, many tool steps', 'Open-ended searching and exploring'],
        ],
      },
      { type: 'p', text: 'A common middle ground: plan at the start, run each step with a small ReAct loop, and re-plan on failure. Whatever you choose, keep [stop conditions](#/lesson/stop-conditions): a planner that keeps writing failing plans is as stuck as a looping agent, which is why the engine allows at most 2 re-plans.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Letting the planner invent numbers.** It writes the plan before any result exists; use references to results.',
          '**Running a plan without checking it.** One unknown tool or missing step, and the run fails halfway with side effects already done.',
          '**No failure check.** An empty search result is not an error, but the next steps assumed it found something.',
          '**Throwing everything away on failure.** Re-plan from where you are; keep finished results.',
          '**Plan-and-execute for open-ended research.** When each result decides what to look for next, a plan written up front is mostly guesswork.',
          '**Assuming fewer calls means faster.** A long plan is many slow output tokens; measure.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Plan-and-execute: one planner call writes all steps as data; code checks and runs them; the model returns only to re-plan or answer.',
          'Use references ({"$ref": "s3.hotel_cap"}) for numbers that only exist after a tool runs.',
          'Check plans in code (tools, dependencies, references, cycles); run independent steps in waves.',
          'On the offsite: 2 model calls instead of 6 and about a quarter of the tokens, but not faster, because the plan itself is long output.',
          'Detect failed steps and re-plan from the finished results; ReAct adapts on its own but pays for every step.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'pl-waves',
      type: 'predict',
      difficulty: 'easy',
      title: 'How many waves?',
      task: 'The offsite plan: s1 budget (needs nothing), s2 flights (needs s1), s3 remaining budget (needs s1, s2), s4 hotel (needs s1, s3), s5 activities (needs nothing). How many waves does it run in?',
      expected: 'A number of waves.',
      verify: () => `${planWaves(OFFSITE_PLAN).length} waves`,
      options: [
        { text: '4 waves', correct: true, why: 's1 and s5 first, then s2, then s3, then s4.' },
        { text: '5 waves', why: 's1 and s5 need nothing, so they share the first wave.' },
        { text: '2 waves', why: 's2, s3 and s4 form a chain: each needs the one before.' },
      ],
      hints: ['Start with every step that depends on nothing.'],
      solution: { explanation: '**4 waves**: [s1, s5] → [s2] → [s3] → [s4]. The chain budget → flights → remaining → hotel sets the length; only the activities can run beside it.' },
    },
    {
      id: 'pl-calls',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Calls after a failure',
      task: 'With Sea Breeze Inn sold out, plan-and-execute needs one re-plan. How many model calls does the whole run make?',
      expected: 'A whole number.',
      answer: 3,
      tolerance: 0,
      verify: async () => (await runs(true)).pe.usage.calls,
      hints: ['Planner, re-planner, writer.'],
      solution: { explanation: '**3**: the planner, one re-plan after `search_hotels` fails in Baga, and the writer. The seven tool runs (five planned, two new) cost no model calls. ReAct needs 7 calls for the same trip.' },
    },
    {
      id: 'pl-ref',
      type: 'predict',
      difficulty: 'medium',
      title: 'Fill in the reference',
      task: 'Step s4 has the argument `"max_total": {"$ref": "s3.hotel_cap"}`. After s1, s2 and s3 have run, what value does code put there?',
      expected: 'The hotel limit in rupees.',
      verify: () => `${resolveArgs({ $ref: 's3.hotel_cap' }, results)}`,
      options: [
        { text: '22200', correct: true, why: '₹60,000 − ₹15,600 = ₹44,400 left; half of it is the hotel limit.' },
        { text: '44400', why: 'That is `s3.remaining`; the hotel gets half.' },
        { text: '60000', why: 'That is the whole budget (`s1.total`).' },
      ],
      hints: ['remaining_budget returns { remaining, hotel_cap }, where hotel_cap is half of what is left.'],
      solution: { explanation: '**22200**. The planner wrote only *where* the number comes from; code fills it in from s3\u2019s real result just before s4 runs.' },
    },
    {
      id: 'pl-tool-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The price of re-sending tools',
      task: 'The five tool definitions are 263 tokens. ReAct sends them with each of its 6 model calls on the offsite task. How many input tokens go to tool definitions alone?',
      expected: 'A whole number of tokens.',
      answer: 1578,
      tolerance: 0,
      verify: async () => (await toolTokens()) * (await runs()).re.usage.calls,
      hints: ['263 × 6.'],
      solution: { explanation: '263 × 6 = **1,578** of ReAct\u2019s 3,307 input tokens: almost half. The planner sees the tools once, as a short list. [Prompt caching](#/lesson/prompt-caching) can make repeated tool definitions cheaper, but they still fill the context.' },
    },
    {
      id: 'pl-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Which design?',
      task: 'An assistant investigates why a customer\u2019s e-bike keeps showing errors: it reads the ticket, then depending on the error code it might check firmware notes, the battery log, or recent repairs, and each finding decides what to look at next. Which design fits best?',
      expected: 'The design that matches how much is known up front.',
      options: [
        { text: 'ReAct (decide each step after seeing the last result), with stop conditions', correct: true, why: 'Each finding changes the next step, so a plan written up front would mostly be guesses.' },
        { text: 'Plan-and-execute with a fixed five-step plan', why: 'The steps are not known until the error code and the logs have been read.' },
        { text: 'No tools: answer from the ticket alone', why: 'The answer is in the logs and notes, which only tools can read.' },
      ],
      hints: ['Could you write the steps down before reading anything?'],
      solution: { explanation: 'Plan when you know the procedure (the offsite: budget, flights, hotel); decide as you go when results decide the path. A hybrid also works: a short plan ("read the ticket, then investigate") with a ReAct loop for the investigation.' },
    },
    {
      id: 'pl-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write planWaves',
      task: 'Write `waves(plan)` that groups `plan.steps` into waves: each wave holds the ids of steps whose `dependsOn` are all in earlier waves, in plan order. Return `null` if some steps can never start (a cycle).',
      expected: 'For the offsite plan: `[["s1","s5"],["s2"],["s3"],["s4"]]`.',
      starter: `function waves(plan) {
  // your code here
  return [];
}

console.log(waves(ai.offsite.plan));
`,
      checkCode: `if (typeof waves !== 'function') ai.check('defines waves()', false, 'Define waves(plan).');
else {
  ai.checkEqual('the offsite plan', waves(ai.offsite.plan), [['s1', 's5'], ['s2'], ['s3'], ['s4']]);
  ai.checkEqual('independent steps share one wave', waves({ steps: [{ id: 'a', dependsOn: [] }, { id: 'b', dependsOn: [] }] }), [['a', 'b']]);
  ai.checkEqual('a cycle returns null', waves({ steps: [{ id: 'a', dependsOn: ['b'] }, { id: 'b', dependsOn: ['a'] }] }), null);
  ai.checkEqual('an empty plan has no waves', waves({ steps: [] }), []);
}`,
      hints: ['Keep a set of finished ids. Repeat: take every unfinished step whose dependencies are all finished.', 'If a round finds no ready step but some are left, it is a cycle.'],
      solution: {
        code: `function waves(plan) {
  const done = new Set();
  let left = plan.steps.slice();
  const out = [];
  while (left.length) {
    const ready = left.filter((s) => s.dependsOn.every((d) => done.has(d)));
    if (ready.length === 0) return null;
    out.push(ready.map((s) => s.id));
    for (const s of ready) done.add(s.id);
    left = left.filter((s) => !done.has(s.id));
  }
  return out;
}

console.log(waves(ai.offsite.plan));
`,
        explanation: 'This is a topological sort done in layers (Kahn\u2019s algorithm). Each layer is safe to run in parallel. Returning null for a cycle lets the plan check reject it before any tool runs.',
      },
    },
    {
      id: 'pl-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The reference that is always empty',
      task: 'This `lookup(results, ref)` should read "s3.hotel_cap" from the results of step s3, but it returns `undefined`, so s4 searches with no price limit. Fix it.',
      expected: 'lookup(results, "s3.hotel_cap") returns 22200.',
      starter: `function lookup(results, ref) {
  const [id, ...path] = ref.split('.');
  let value = results;
  for (const key of path) value = value?.[key];
  return value;
}

const results = { s1: { total: 60000 }, s3: { remaining: 44400, hotel_cap: 22200 } };
console.log(lookup(results, 's3.hotel_cap'));
`,
      checkCode: `const r = { s1: { total: 60000 }, s2: { cheapest: { total: 15600 } }, s3: { remaining: 44400, hotel_cap: 22200 } };
ai.checkEqual('s3.hotel_cap', lookup(r, 's3.hotel_cap'), 22200);
ai.checkEqual('a nested path', lookup(r, 's2.cheapest.total'), 15600);
ai.checkEqual('a whole result', lookup(r, 's1'), { total: 60000 });`,
      hints: ['Which object should the walk along `path` start from?'],
      solution: {
        code: `function lookup(results, ref) {
  const [id, ...path] = ref.split('.');
  let value = results[id];
  for (const key of path) value = value?.[key];
  return value;
}

const results = { s1: { total: 60000 }, s3: { remaining: 44400, hotel_cap: 22200 } };
console.log(lookup(results, 's3.hotel_cap'));
`,
        explanation: 'The walk must start at `results[id]`, the result of the referenced step. The bug looked for `results.hotel_cap`, found nothing, and quietly passed `undefined`. The course engine throws when a path is missing instead, so a broken reference fails loudly before the tool runs.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is the main difference between plan-and-execute and ReAct?',
      options: [
        { text: 'Plan-and-execute decides all steps before running any; ReAct decides each step after seeing the last result', correct: true, explain: 'That is why plan-and-execute needs fewer model calls and why ReAct adapts more easily.' },
        { text: 'Only ReAct can use tools', explain: 'Both use tools; they differ in when the steps are chosen.' },
        { text: 'Plan-and-execute never calls a model', explain: 'It calls a planner and a writer, and re-plans after failures.' },
      ],
    },
    {
      question: 'Why does the plan use {"$ref": "s2.cheapest.total"} instead of a number?',
      options: [
        { text: 'The plan is written before the flight search runs, so the price is not known yet', correct: true, explain: 'Code fills in the real value just before the step that needs it.' },
        { text: 'JSON cannot hold numbers', explain: 'It can; the number simply does not exist when the plan is written.' },
        { text: 'To hide the price from the user', explain: 'It is about timing, not privacy.' },
      ],
    },
    {
      question: 'Sea Breeze Inn is sold out, so the planned hotel search returns nothing. What should the executor do?',
      options: [
        { text: 'Stop, keep the finished results, and ask the planner for new steps', correct: true, explain: 'The later steps assumed a hotel was found; re-planning from where you are avoids redoing finished work.' },
        { text: 'Carry on with the remaining steps', explain: 'They would plan activities and costs around a hotel that does not exist.' },
        { text: 'Start the whole run again from scratch', explain: 'That repeats every finished tool call and may fail the same way.' },
      ],
    },
    {
      question: 'On the offsite task, plan-and-execute used 2 model calls and ReAct 6, yet plan-and-execute was slower (8.3 s vs 7.8 s). Why?',
      options: [
        { text: 'The planner writes the whole plan as one long output, and output tokens are slow to generate', correct: true, explain: 'The planner call alone took about 6.1 s for 256 output tokens.' },
        { text: 'Code runs tools more slowly than a model', explain: 'Tool runs take no simulated model time.' },
        { text: 'ReAct skips some tools', explain: 'Both ran the same five tools and gave the same plan.' },
      ],
    },
  ],

  checks: [
    {
      id: 'calls-compare',
      compute: async () => {
        const { pe, re } = await runs();
        return [re.usage.calls, pe.usage.calls, pe.usage.toolRuns];
      },
      expected: [6, 2, 5],
    },
    { id: 'hotel-cap', compute: () => [results.s1.total, results.s2.cheapest.total, results.s3.remaining, results.s3.hotel_cap, createOffsiteExecutors().search_hotels({ area: 'Baga', nights: 2, rooms: 2, max_total: 22200 }).cheapest.total], expected: [60000, 15600, 44400, 22200, 19200] },
    { id: 'waves', compute: () => [planWaves(OFFSITE_PLAN), validatePlan(OFFSITE_PLAN, tools.map((t) => t.name))], expected: [[['s1', 's5'], ['s2'], ['s3'], ['s4']], []] },
    {
      id: 'calangute',
      compute: () => createOffsiteExecutors().search_hotels({ area: 'Baga', nights: 2, rooms: 2, max_total: 1e9 }).options.map((o) => o.total),
      expected: [19200, 27600],
    },
    {
      id: 'measured',
      compute: async () => {
        const a = await runs(false);
        const b = await runs(true);
        const row = (u) => [u.calls, u.input_tokens, u.output_tokens, secs(u.latency_ms)];
        return [...row(a.pe.usage), ...row(a.re.usage), ...row(b.pe.usage), ...row(b.re.usage), b.pe.replans, tripTotal(a.pe.final), tripTotal(b.pe.final), b.pe.plan.find((s) => s.id === 's6').result.cheapest.total];
      },
      expected: [2, 501, 343, 8.3, 6, 3307, 272, 7.8, 3, 1048, 448, 11.1, 7, 4168, 319, 9.1, 1, 43200, 42400, 17600],
    },
    {
      id: 'planner-call',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
        const res = llm.chatSync({ messages: [{ role: 'system', content: PLANNER_INSTRUCTION }, { role: 'user', content: `Task: ${OFFSITE_TASK}\nTools:\n${tools.map((t) => `- ${t.name}: ${t.description}`).join('\n')}` }], temperature: 0 });
        return [res.usage.output_tokens, secs(res.latency.total_ms), await toolTokens()];
      },
      expected: [256, 6.1, 263],
    },
    { id: 'quarter', compute: async () => { const { pe, re } = await runs(); return Math.round(((pe.usage.input_tokens + pe.usage.output_tokens) / (re.usage.input_tokens + re.usage.output_tokens)) * 100) / 100; }, expected: 0.24 },
  ],
};
