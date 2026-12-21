// Lesson #69 — Orchestrator-Worker Pattern.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { runOrchestrator, runSolo, runWorker, contextGrowth, planFor, searchSpecs } from '../../engine/multiagent/orchestrator.js';
import { SCOOTER_TASK } from '../../data/multiagent/scooters.js';

let model = null;
async function llm() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
const orch = async (o = {}) => runOrchestrator({ llm: await llm(), ...o });
const s1 = (ms) => Math.round(ms / 100) / 10;

export default {
  id: 'orchestrator-worker',
  topic: 69,
  title: 'Orchestrator-Worker Pattern',
  track: 'agents',
  level: 'advanced',
  module: 13,
  minutes: 30,
  summary: 'An orchestrator agent splits a task into independent subtasks, gives each to a worker agent with a written brief, runs the workers (often in parallel) and combines their short results. Each worker gets a small, fresh context. The pattern costs extra calls and tokens, so it pays off when subtasks are big or independent enough; and because the brief is all a worker knows, a vague brief produces confident wrong answers.',
  objectives: [
    'Describe the orchestrator-worker pattern: plan, brief, run workers, combine.',
    'Write worker briefs with an objective, search hints, an output format and boundaries.',
    'Measure calls, tokens, context size and time for one agent versus orchestrator and workers.',
    'Handle a failed worker without letting the orchestrator invent its result.',
  ],
  prerequisites: ['agent-loop', 'planning'],
  related: ['multi-agent-handoffs', 'a2a-protocol', 'context-engineering', 'cost-per-request', 'p95-latency', 'langgraph', 'trajectory-evals'],
  keyTerms: [
    { term: 'orchestrator', definition: 'The agent that splits a task into subtasks, hands them out and combines the results. It never does the subtasks itself.' },
    { term: 'worker', definition: 'An agent that does one subtask from a brief, in its own fresh context, and returns a short result to the orchestrator.' },
    { term: 'brief', definition: 'The written instructions a worker receives: what to find, where to look, what to return and what is out of scope. It is all the worker knows.' },
    { term: 'fan-out', definition: 'Starting several workers at once on independent subtasks, then waiting for all of them (fan-in).' },
    { term: 'context isolation', definition: 'Each worker sees only its brief and its own tool results, not the other workers\u2019 material or the whole conversation.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A manager agent splits "research electric scooters" into price, range and safety; three workers research one each; the manager combines the results.' },
      { type: 'p', text: 'An editor planning a buyer\u2019s guide does not write it alone. Three reporters each get a short assignment ("prices from the official spec sheets, in rupees") and come back with a paragraph; the editor puts the page together. The quality of the page depends on the assignments as much as on the reporters.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Orchestrator plans', detail: 'subtasks as JSON briefs' },
          { label: 'Fan-out', detail: 'one worker per brief, in parallel' },
          { label: 'Each worker', detail: 'fresh context · search · short report' },
          { label: 'Fan-in', detail: 'wait for every report' },
          { label: 'Orchestrator combines', detail: 'missing → "unknown"' },
        ],
      },
      { type: 'p', text: 'The [[orchestrator]] is an agent whose output is a plan: a list of subtasks, each with a [[brief]]. Your code starts one [[worker]] per subtask, here all at once ([[fan-out]]), collects their reports, and asks the orchestrator to combine them. Workers never talk to the user and never see each other\u2019s work.' },
      { type: 'p', text: 'The course task: compare the price, range and safety of three scooters Acme is considering (Volta S2, Zippi Go, Urbo 9), from a small library of spec sheets, catalogues and a brochure. The answer key is what a careful person reads off the spec sheets.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Brands, models and specifications are invented. The planner, workers and combiner are the Mock LLM (simulated): workers search with the words of their brief and report what the passages say. Search, timing and scoring are real code.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Small, clean contexts.** A worker reads only its brief and its own results, so its context stays small however big the whole job is ([[context isolation]]).',
          '**Parallel time.** Independent subtasks can run at the same time; the slowest worker, not the sum, sets the time.',
          '**Specialised workers.** Each worker can have its own instructions and tools.',
          '**But more calls and tokens.** Planning and combining are extra model calls, and every brief and report is extra text. On small tasks one agent can be cheaper and faster.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The orchestrator gives the range worker the brief "range" and nothing else. The spec sheets say "Distance per charge: 62 km"; the catalogues say "The Volta range now includes the S1, S2 and S2 Pro". What does the worker report for the Volta S2?',
        checkId: 'vague',
        options: [
          { text: 'The product line-up from the catalogue', correct: true, explain: 'The word "range" matches the catalogues, and nothing in the brief says it means kilometres.' },
          { text: '62 km', explain: 'The spec sheet never uses the word "range", so a search for "range" does not find it.' },
          { text: '"not found"', explain: 'It finds something and reports it confidently, which is worse.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Plan.** The orchestrator returns JSON, so code can run it: `{"subtasks":[{"id":"w2","topic":"range","brief":"…"}]}`. A good brief has four parts:' },
      {
        type: 'code',
        lang: 'text',
        code: `Objective: how far each model goes on one full charge, in km.
  Spec sheets call this "distance per charge". This is NOT the product line-up.
Search for: distance per charge km
Use the spec sheets. Return one value per model, or "not found".`,
        notes: [
          { line: 1, text: 'What to find, with the unit, in words the worker cannot misread.' },
          { line: 2, text: 'Boundaries: what the word does not mean here.' },
          { line: 3, text: 'Where to look and how: the worker does not know the library\u2019s vocabulary.' },
          { line: 4, text: 'The output format, including what to say when nothing is found.' },
        ],
      },
      { type: 'p', text: '**2. Fan out, then fan in.** In JavaScript the workers are just promises: `await Promise.all(subtasks.map(runWorker))`. Each worker made 2 calls (search, then report) and read about 510–530 input tokens; the largest single context anywhere in the run was 366 tokens.' },
      { type: 'p', text: '**3. Combine.** The orchestrator gets the task plus the three short JSON reports (242 input tokens) and writes the table. Where a report is missing it writes "unknown". With specific briefs all 9 cells matched the spec sheets.' },
      {
        type: 'table',
        caption: 'The scooter comparison three ways (from the engine; times simulated).',
        head: ['Setup', 'Model calls', 'Input + output tokens', 'Largest context', 'Time', 'Cells correct'],
        rows: [
          ['One agent, searching 3 times', '4', '1,679 + 154', '722', '4.4 s', '9 of 9'],
          ['Orchestrator + 3 workers in parallel', '8', '1,908 + 524', '366', '9.4 s', '9 of 9'],
          ['Same, workers one after another', '8', '1,908 + 524', '366', '13.5 s', '9 of 9'],
        ],
      },
      { type: 'p', text: 'On this small task the single agent wins: fewer calls, fewer tokens, less time. The orchestrator\u2019s plan alone is 205 output tokens and takes 4.6 s to write, longer than any worker. Running the workers in parallel saves 4.1 s over running them one by one, but cannot pay back the planning.' },
      { type: 'p', text: '**4. When it pays off.** The single agent\u2019s context grows with every search because it keeps every result; each call rereads all of them. Workers keep only their own. A little arithmetic (illustrative token counts) shows where that matters:' },
      {
        type: 'worked',
        title: '12 topics, 2,000-token search results, 500-token instructions',
        checkId: 'growth',
        steps: [
          { text: 'One agent: call i reads 500 + i × 2,000 tokens, for i = 0 … 12', value: '500 + 2,500 + … + 24,500' },
          { text: 'Total for one agent', value: '162,500 input tokens; the last call reads 24,500' },
          { text: 'Workers: each reads about 560, then 2,560; plus the plan and the combine step', value: '39,880 input tokens; no call above 2,560' },
        ],
        result: 'With big results and many topics, splitting reads about a quarter of the tokens and keeps every context small. With 3 topics of 200 tokens it reads more (2,120 vs 1,600).',
      },
      { type: 'p', text: '**5. Briefs decide quality.** The same run with one-word briefs ("price", "range", "safety") got only 3 of 9 cells right. Prices were fine; "range" came back as product line-ups; "safety" found only the brochure\u2019s "safest scooter in its class" for the Volta and nothing for the others. Nothing failed: every worker did exactly what its brief said.' },
      { type: 'p', text: '**6. Failed workers.** If the safety worker\u2019s search times out, it reports the error and the orchestrator writes "unknown" in that column: 6 of 9 correct and 3 honest gaps, rather than 3 plausible guesses. Retrying a failed worker once is usually worth it; inventing its result never is.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real orchestrators often decide the number of workers at run time, let workers use many tool calls, and sometimes run a second round when results conflict. Expect more tokens than a single agent for the same question, and measure your own task rather than trusting a general rule.',
      },
    ],
    visual: [
      { type: 'p', text: 'Switch between the orchestrator and one agent, vague and specific briefs, parallel and sequential workers, and make a worker fail.' },
      { type: 'viz', id: 'orchestrator' },
    ],
    code: [
      { type: 'p', text: 'The playground has the task, library and answer key (`ai.scooters`), `ai.searchSpecs`, `ai.planFor(task, style)`, `ai.runWorker(subtask)`, `ai.runOrchestrator({ briefs, parallel, failTopic })`, `ai.runSolo()` and `ai.contextGrowth({...})`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ow-compare',
            title: 'One agent vs orchestrator',
            description: 'Calls, tokens, time and correctness (12 model calls).',
            code: `const solo = ai.runSolo();
const team = ai.runOrchestrator({ briefs: 'specific' });
for (const [name, r] of [['one agent', solo], ['orchestrator', team]]) {
  console.log(name, '| calls', r.usage.calls, '| in', r.usage.input_tokens, '| out', r.usage.output_tokens, '| largest context', r.usage.maxInput, '| time', (r.wallMs / 1000).toFixed(1) + ' s', '| correct', r.score.correct + '/9');
}
console.log(team.answer);
`,
          },
          {
            id: 'ow-brief',
            title: 'Write a brief',
            description: 'Run one worker with your own brief and see what it finds.',
            code: `const brief = 'range';   // try: 'Objective: km per charge…\\nSearch for: distance per charge km'
const w = ai.runWorker({ id: 'w2', topic: 'range', brief });
console.log('searched:', w.searches[0].query, '→', w.searches[0].found);
console.log(w.finding.values);
console.log('correct:', ai.scoreTable(ai.tableFrom([w.finding])).cells.filter((c) => c.topic === 'range' && c.ok).length, 'of 3');
`,
          },
          {
            id: 'ow-growth',
            title: 'When does splitting pay?',
            description: 'Illustrative arithmetic: tokens read by one agent vs workers.',
            code: `for (const topics of [3, 6, 12]) {
  for (const resultTokens of [200, 2000]) {
    const g = ai.contextGrowth({ topics, resultTokens, baseTokens: 500 });
    console.log(topics, 'topics ×', resultTokens, 'tokens → one agent', g.soloTotal, '| workers', g.workersTotal, '| largest', g.soloLargest, 'vs', g.workerLargest);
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
        head: ['Approach', 'Strengths', 'Costs'],
        rows: [
          ['One agent', 'Fewest calls; sees everything; simplest', 'Context grows with every step; one thing at a time'],
          ['Orchestrator + workers', 'Small, isolated contexts; parallel time; specialised workers', 'Extra planning and combining calls; briefs can lose meaning'],
          ['Fixed pipeline in code (no planner)', 'Predictable, cheap, testable', 'Only for tasks whose split never changes'],
          ['Handoffs ([Multi-agent Handoffs](#/lesson/multi-agent-handoffs))', 'The user talks to the specialist', 'No one combines results'],
        ],
      },
      { type: 'p', text: 'If the split is always the same (price, range, safety), you may not need a planner at all: write the three briefs in code and keep only the workers and the combine step. Use a planning orchestrator when the subtasks depend on the request.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**One-word briefs.** The worker cannot ask what you meant; it answers the question as written.',
          '**Assuming multi-agent is faster or cheaper.** Measure: on the scooter task it was neither.',
          '**Dependent subtasks in parallel.** If one worker needs another\u2019s result, run them in order or merge them.',
          '**Overlapping briefs.** Two workers researching the same thing waste calls and may disagree.',
          '**Filling gaps.** A failed worker\u2019s cell should say "unknown", not a value the orchestrator made up.',
          '**Long reports.** Workers should return what the combine step needs, not everything they read; otherwise the orchestrator\u2019s context grows instead.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Orchestrator plans and combines; workers do one brief each in a small, fresh context.',
          'The brief is the whole interface: one-word briefs got 3 of 9 cells right, specific briefs 9 of 9.',
          'On the small scooter task one agent was cheaper and faster (4 calls, 4.4 s vs 8 calls, 9.4 s).',
          'Splitting pays when results are big and topics many: 39,880 vs 162,500 input tokens in the 12-topic example.',
          'A failed worker becomes "unknown", never a guess.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ow-sees',
      type: 'predict',
      difficulty: 'easy',
      title: 'What a worker knows',
      task: 'What does the safety worker see when it starts?',
      expected: 'The worker\u2019s starting context.',
      verify: () => 'Its own instructions and its brief, nothing else',
      options: [
        { text: 'Its own instructions and its brief, nothing else', correct: true, why: 'Context isolation: no user task, no other workers.' },
        { text: 'The whole task and the other workers\u2019 results', why: 'Workers run in parallel and never see each other.' },
        { text: 'The orchestrator\u2019s full conversation', why: 'That is what keeps worker contexts small.' },
      ],
      hints: ['Look at runWorker\u2019s messages.'],
      solution: { explanation: 'A worker starts with its system prompt and `Brief: …`. That is why the brief must contain everything it needs.' },
    },
    {
      id: 'ow-calls',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the calls',
      task: 'How many model calls does the orchestrator run make in total (planner, three workers, combiner)?',
      expected: 'A whole number.',
      answer: 8,
      tolerance: 0,
      verify: async () => (await orch()).usage.calls,
      hints: ['Each worker searches, then reports.'],
      solution: { explanation: '1 plan + 3 × 2 worker calls + 1 combine = **8**, twice the single agent\u2019s 4.' },
    },
    {
      id: 'ow-time',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Parallel saving',
      task: 'How many seconds (simulated, one decimal) does running the three workers in parallel save compared with running them one after another?',
      expected: 'Seconds, one decimal.',
      answer: 4.1,
      tolerance: 0.05,
      verify: async () => s1((await orch({ parallel: false })).wallMs - (await orch()).wallMs),
      hints: ['Parallel time = planner + slowest worker + combiner.'],
      solution: { explanation: '13.5 s − 9.4 s = **4.1 s**: the two faster workers no longer add their time. The 4.6 s plan still dominates.' },
    },
    {
      id: 'ow-safety',
      type: 'predict',
      difficulty: 'medium',
      title: 'A one-word safety brief',
      task: 'With the brief "safety", what does the safety worker report for the Zippi Go?',
      expected: 'The Zippi Go\u2019s safety cell.',
      verify: async () => ((await orch({ briefs: 'vague' })).rows.find((r) => r.model === 'Zippi Go').safety === 'not found' ? '"not found"' : 'its brakes and IP rating'),
      options: [
        { text: '"not found"', correct: true, why: 'Spec sheets list brakes and water resistance, never the word "safety"; only the Volta brochure says "safest".' },
        { text: 'its brakes and IP rating', why: 'The search for "safety" never reaches the spec sheets.' },
        { text: 'The Volta brochure\u2019s claim', why: 'The brochure is about the Volta only.' },
      ],
      hints: ['Which passages contain the word "safety"?'],
      solution: { explanation: '"not found", and the Volta gets a marketing claim instead of its brakes. The specific brief says what safety means here (brakes, IP rating) and which words to search for.' },
    },
    {
      id: 'ow-fail',
      type: 'design',
      difficulty: 'medium',
      title: 'A worker fails',
      task: 'The safety worker\u2019s search times out. What should the orchestrator do?',
      expected: 'How to handle the missing result.',
      options: [
        { text: 'Retry once; if it still fails, mark safety "unknown" and say so in the answer', correct: true, why: 'Honest gaps can be filled later; invented values are trusted and wrong.' },
        { text: 'Fill in safety from what the model already knows', why: 'That is a guess presented as research.' },
        { text: 'Throw the whole comparison away', why: 'Price and range are still good: 6 of 9 cells.' },
      ],
      hints: ['What does the combine step do with a missing report?'],
      solution: { explanation: 'The engine\u2019s combiner writes "unknown" for a failed worker (6 of 9 correct, 3 honest gaps). Add one retry, and surface the gap to the user.' },
    },
    {
      id: 'ow-brief',
      type: 'build',
      difficulty: 'hard',
      title: 'A brief that works',
      task: 'Write `rangeBrief` so that the range worker reports the distance per charge for all three scooters. The worker searches with the words after "Search for:" (or the whole brief if there is no such line). Spec sheets say "Distance per charge: 62 km"; catalogues use "range" for the product line-up.',
      expected: 'All 3 range cells match the spec sheets (62, 45 and 80 km).',
      starter: `const rangeBrief = 'range';

const w = ai.runWorker({ id: 'w2', topic: 'range', brief: rangeBrief });
console.log('searched:', w.searches[0].query, '→', w.searches[0].found);
console.log(w.finding.values);
`,
      checkCode: `const w = ai.runWorker({ id: 'w2', topic: 'range', brief: rangeBrief });
ai.check('the brief has a "Search for:" line', /Search for:/.test(rangeBrief), 'Add a line starting "Search for:".');
ai.checkEqual('Volta S2', w.finding.values['Volta S2'], '62 km');
ai.checkEqual('Zippi Go', w.finding.values['Zippi Go'], '45 km');
ai.checkEqual('Urbo 9', w.finding.values['Urbo 9'], '80 km');
ai.check('found only spec sheets', w.searches[0].found.every((id) => id.startsWith('spec-')), w.searches[0].found.join(', '));`,
      hints: ['Search for the words the spec sheets use.', 'Say what "range" means and what it does not mean.'],
      solution: {
        code: `const rangeBrief = \`Objective: how far each model goes on one full charge, in km. Spec sheets call this "distance per charge". Not the product line-up.
Search for: distance per charge km
Use the spec sheets. Return one value per model, or "not found".\`;

const w = ai.runWorker({ id: 'w2', topic: 'range', brief: rangeBrief });
console.log('searched:', w.searches[0].query, '→', w.searches[0].found);
console.log(w.finding.values);
`,
        explanation: 'The worker cannot see the task, the library or your intention. Objective with unit, the library\u2019s own words, a boundary and an output format turn 0 of 3 into 3 of 3.',
      },
    },
    {
      id: 'ow-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The combiner that guesses',
      task: '`combine(findings)` builds one row per model with price, range and safety. When a worker failed (its finding has an `error` and no `values`), it should write "unknown". This version falls back to the first finding instead, so a failed safety worker silently fills the safety column with prices. Fix it.',
      expected: 'With the safety worker failing, every safety cell is "unknown"; the other columns are unchanged.',
      starter: `function combine(findings) {
  return ai.scooters.models.map((model) => {
    const row = { model };
    for (const topic of ['price', 'range', 'safety']) {
      const f = findings.find((x) => x.topic === topic && x.values) ?? findings[0];
      row[topic] = f.values[model];
    }
    return row;
  });
}

const run = ai.runOrchestrator({ failTopic: 'safety' });
console.log(combine(run.workers.map((w) => w.finding)));
`,
      checkCode: `const run = ai.runOrchestrator({ failTopic: 'safety' });
const rows = combine(run.workers.map((w) => w.finding));
ai.checkEqual('three rows', rows.length, 3);
ai.checkEqual('safety is unknown', rows.map((r) => r.safety), ['unknown', 'unknown', 'unknown']);
ai.checkEqual('prices kept', rows.map((r) => r.price), ['₹54,900', '₹39,999', '₹61,500']);
ai.checkEqual('ranges kept', rows.map((r) => r.range), ['62 km', '45 km', '80 km']);`,
      hints: ['What should happen when `find` returns undefined?'],
      solution: {
        code: `function combine(findings) {
  return ai.scooters.models.map((model) => {
    const row = { model };
    for (const topic of ['price', 'range', 'safety']) {
      const f = findings.find((x) => x.topic === topic && x.values);
      row[topic] = f ? f.values[model] ?? 'unknown' : 'unknown';
    }
    return row;
  });
}

const run = ai.runOrchestrator({ failTopic: 'safety' });
console.log(combine(run.workers.map((w) => w.finding)));
`,
        explanation: 'A fallback that "keeps the table full" turns a visible failure into a silent wrong answer. Missing is a value: show it.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is the orchestrator\u2019s job?',
      options: [
        { text: 'Split the task into briefs, start the workers and combine their results', correct: true, explain: 'It plans and combines; workers do the subtasks.' },
        { text: 'Do the research itself while workers watch', explain: 'Then there would be no workers.' },
        { text: 'Talk to the user while workers take over the conversation', explain: 'That is a handoff, not orchestration.' },
      ],
    },
    {
      question: 'Why did one-word briefs get only 3 of 9 cells right?',
      options: [
        { text: 'Workers only know their brief, and "range" and "safety" matched the wrong passages', correct: true, explain: 'Nothing failed; the briefs were ambiguous.' },
        { text: 'The workers ran in parallel', explain: 'Parallel or not, the same briefs give the same results.' },
        { text: 'The orchestrator combined them wrongly', explain: 'It combined exactly what the workers reported.' },
      ],
    },
    {
      question: 'On the small scooter task, which used fewer tokens and less time?',
      options: [
        { text: 'One agent: 4 calls, 1,679 input tokens, 4.4 s', correct: true, explain: 'Planning and combining cost more than they saved.' },
        { text: 'The orchestrator with parallel workers', explain: '8 calls, 1,908 input tokens, 9.4 s.' },
        { text: 'They were identical', explain: 'Same answer, different cost.' },
      ],
    },
    {
      question: 'When does orchestrator-worker clearly pay off?',
      options: [
        { text: 'Many independent subtasks with large results, where one context would keep growing', correct: true, explain: 'Workers keep their contexts small; the 12-topic example read about a quarter of the tokens.' },
        { text: 'Always: more agents are always better', explain: 'It costs extra calls and tokens.' },
        { text: 'When each step needs the previous step\u2019s result', explain: 'Dependent steps cannot run in parallel.' },
      ],
    },
  ],

  checks: [
    {
      id: 'vague',
      compute: async () => {
        const v = await orch({ briefs: 'vague' });
        return [v.rows[0].range, v.rows[1].safety, v.rows[0].safety, v.score.correct, searchSpecs('range').map((p) => p.id)];
      },
      expected: ['The Volta range now includes the S1, S2 and S2 Pro, each in six colours.', 'not found', 'The safest scooter in its class: safety is our promise to every rider.', 3, ['cat-volta', 'cat-zippi', 'cat-urbo']],
    },
    {
      id: 'orch',
      compute: async () => {
        const r = await orch();
        const seq = await orch({ parallel: false });
        return [r.usage.calls, r.usage.input_tokens, r.usage.output_tokens, r.usage.maxInput, s1(r.wallMs), s1(seq.wallMs), r.score.correct, r.planner.output_tokens, s1(r.planner.latency_ms), r.synth.input_tokens, Math.min(...r.workers.map((w) => w.usage.input_tokens)), Math.max(...r.workers.map((w) => w.usage.input_tokens)), r.workers.map((w) => w.usage.calls)];
      },
      expected: [8, 1908, 524, 366, 9.4, 13.5, 9, 205, 4.6, 242, 508, 530, [2, 2, 2]],
    },
    {
      id: 'solo',
      compute: async () => {
        const r = runSolo({ llm: await llm() });
        return [r.usage.calls, r.usage.input_tokens, r.usage.output_tokens, r.usage.maxInput, s1(r.wallMs), r.score.correct];
      },
      expected: [4, 1679, 154, 722, 4.4, 9],
    },
    { id: 'fail', compute: async () => { const r = await orch({ failTopic: 'safety' }); return [r.score.correct, r.rows.map((x) => x.safety)]; }, expected: [6, ['unknown', 'unknown', 'unknown']] },
    {
      id: 'growth',
      compute: () => {
        const big = contextGrowth({ topics: 12, resultTokens: 2000, baseTokens: 500 });
        const small = contextGrowth({ topics: 3, resultTokens: 200, baseTokens: 100 });
        return [big.soloTotal, big.soloLargest, big.workersTotal, big.workerLargest, small.workersTotal, small.soloTotal];
      },
      expected: [162500, 24500, 39880, 2560, 2120, 1600],
    },
    { id: 'plan', compute: async () => [planFor(SCOOTER_TASK).map((s) => s.topic), (await runWorker({ llm: await llm(), subtask: planFor(SCOOTER_TASK)[1] })).finding.values['Urbo 9']], expected: [['price', 'range', 'safety'], '80 km'] },
  ],
};
