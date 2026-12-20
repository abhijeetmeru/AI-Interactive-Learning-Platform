// Lesson #24 — Stop Conditions.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { TOOLS, createExecutors } from '../agent-world.js';

const FLIGHT = 'Find me a flight to Goa under ₹2,000';
const runStuck = async (stop) => {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return traceAgentRun({ llm, messages: [{ role: 'user', content: FLIGHT }], tools: [TOOLS.search_flights], executors: createExecutors(), stop });
};

export default {
  id: 'stop-conditions',
  topic: 24,
  title: 'Stop Conditions',
  track: 'agents',
  level: 'beginner',
  module: 5,
  minutes: 25,
  summary: 'An agent must know when to stop: when the task is done — and, crucially, when it is not getting anywhere. Step limits, token or cost budgets, repetition detection and time limits keep a confused agent from looping forever.',
  objectives: [
    'List the standard stop conditions and what each protects against.',
    'Implement step limits, budgets and repeated-action detection.',
    'Decide what the app should do when an agent is stopped.',
  ],
  prerequisites: ['agent-loop'],
  related: ['agent-loop', 'token-budgets', 'human-in-the-loop', 'trajectory-evals', 'cost-per-request', 'provider-rate-limits'],
  keyTerms: [
    { term: 'stop condition', definition: 'A rule that ends an agent run — because the task is done or because continuing is no longer worthwhile.' },
    { term: 'step limit', definition: 'The maximum number of model calls (or tool calls) one run may make.' },
    { term: 'budget', definition: 'A cap on tokens, money or time for one run.' },
    { term: 'repetition detection', definition: 'Noticing that the agent keeps making the same action with the same arguments, a sign it is stuck.' },
    { term: 'graceful stop', definition: 'Ending a run with a useful message or hand-off to a person instead of an error or silence.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'You ask an assistant to find a flight to Goa under ₹2,000. There are none. A sensible person searches, maybe tries once more, then says "I couldn’t find any — want to raise the budget?". A naive agent searches again… and again… and again — paying for every attempt.' },
      { type: 'p', text: '[[stop condition|Stop conditions]] end the run: when the task is **done**, after **10 steps**, when the **budget** is used up, or when the agent **repeats the same action 3 times**.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Models are not good at noticing they are stuck. Stop conditions must live in your code, outside the model, where they always run.' },
    ],
    whatIsIt: [
      {
        type: 'table',
        head: ['Condition', 'Fires when', 'Protects against'],
        rows: [
          ['Task done', 'The model answers without calling a tool', '— (the happy path)'],
          ['[[step limit|Step limit]]', 'N model calls have been made', 'Endless loops'],
          ['Token / cost [[budget]]', 'Total tokens or money reaches a cap', 'Runaway bills, especially as history grows'],
          ['[[repetition detection|Repetition]]', 'The same tool call (name + arguments) N times in a row', 'An agent stuck retrying the same thing'],
          ['Time limit', 'Wall-clock time exceeds a limit', 'Users waiting forever; slow tools'],
          ['Human hand-off', 'The agent asks for help, or a risky action needs approval', 'Acting beyond its competence ([Human in the Loop](#/lesson/human-in-the-loop))'],
        ],
      },
    ],
    whyNeeded: [
      { type: 'p', text: 'Agents fail in ways normal code doesn’t: a tool keeps returning nothing, the model misreads an error and retries forever, or two tools bounce the agent back and forth. Because each step re-sends a growing history ([The Agent Loop](#/lesson/agent-loop)), a stuck agent gets *more* expensive per step the longer it runs. Without limits, one confused run can burn through a day’s budget — and the user is left waiting with no answer.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The flight search always returns no results and the model keeps repeating the same search. Limits: at most 8 model calls, no token budget, stop after the same call 3 times in a row. Which condition stops the run?',
        checkId: 'which-fires',
        options: [
          { text: 'The step limit, after 8 calls', explain: 'Repetition is detected sooner: the third identical search happens on call 3.' },
          { text: 'The repetition check, after 3 identical searches', correct: true, explain: 'Right — after 3 calls. Repetition detection catches a stuck agent early and cheaply.' },
          { text: 'Task done — the model eventually gives up', explain: 'This model never gives up by itself; only your stop conditions end the run.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Check the conditions at the top of every loop iteration, and after every tool call:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `for (let step = 1; ; step++) {
  if (step > MAX_STEPS) return stop('max_steps');
  if (usage.totalTokens >= MAX_TOKENS) return stop('budget');
  const res = await llm.chat({ messages, tools });
  if (!res.tool_calls.length) return res.content;           // done
  for (const call of res.tool_calls) {
    repeats = sameAsLast(call) ? repeats + 1 : 1;
    if (repeats >= REPEAT_LIMIT) return stop('repeated_action');
    // … run the tool, append the result …
  }
}`,
      },
      {
        type: 'worked',
        title: 'How the stuck search ends under different limits (simulated)',
        checkId: 'stuck-runs',
        steps: [
          { text: 'Repeat limit 3 (other limits loose)', value: 'stops after 3 calls' },
          { text: 'No repeat check, step limit 5', value: 'stops after 5 calls' },
          { text: 'No repeat check, budget of 1,500 tokens', value: 'stops after 7 calls' },
          { text: 'Tokens used by 8 calls with no early stop', value: '2,438' },
        ],
        result: 'Each limit catches the problem; repetition detection catches it earliest. Use several together — they protect against different failures.',
      },
      { type: 'label', kind: 'simulated' },
      {
        type: 'list',
        items: [
          '**Repetition can be fuzzy.** A stuck agent may vary arguments slightly ("Goa", "goa", "GOA"). Normalise arguments, or watch for no progress (no new information) over several steps.',
          '**Count what costs money.** Steps are easy to count, but a budget in tokens or currency tracks the real cost as the history grows.',
          '**A [[graceful stop|graceful stop]] matters as much as the stop.** Tell the user what was tried and what they can do ("No flights under ₹2,000 — try a higher budget or other dates?"), log the trajectory, or hand over to a person.',
          '**Different tasks, different limits.** A quick lookup might allow 5 steps; a research task 30. Set limits from measured trajectories, not guesses.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'The stuck flight search. Change the stop conditions — set the repeat check to "never", try a 2,000-token budget, lower the step limit — and see which fires first.' },
      { type: 'viz', id: 'agent', options: { preset: 'stuck' } },
    ],
    code: [
      { type: 'p', text: 'Write the checks yourself; `ai.runAgent` also enforces a step limit (at most 25 in the playground), and the playground stops a run after 50 model calls.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sc-guarded',
            title: 'A loop with three stop conditions',
            description: 'Step limit, token budget and repetition — with a graceful message.',
            code: `const tools = [{ name: 'search_flights', description: 'Search flights', parameters: { type: 'object', properties: { to: { type: 'string' }, max_price: { type: 'number' } }, required: ['to'] } }];
const LIMITS = { maxSteps: 8, maxTokens: 5000, repeatLimit: 3 };

async function agent(task) {
  const messages = [{ role: 'user', content: task }];
  let tokens = 0, lastCall = null, repeats = 0;
  for (let step = 1; step <= LIMITS.maxSteps; step++) {
    if (tokens >= LIMITS.maxTokens) return { stopped: 'budget', step, tokens };
    const res = await ai.chat({ messages, tools });
    tokens += res.usage.input_tokens + res.usage.output_tokens;
    messages.push(ai.toMessage(res));
    if (!res.tool_calls.length) return { answer: res.content, step, tokens };
    for (const call of res.tool_calls) {
      const key = call.name + JSON.stringify(call.arguments);
      repeats = key === lastCall ? repeats + 1 : 1;
      lastCall = key;
      if (repeats >= LIMITS.repeatLimit) return { stopped: 'repeated_action', step, tokens };
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ results: [] }) });
    }
  }
  return { stopped: 'max_steps', tokens };
}

const out = await agent('Find me a flight to Goa under ₹2,000');
console.log(out);
if (out.stopped) console.log('Tell the user: "I couldn\\u2019t find flights to Goa under ₹2,000. Would you like to raise the budget or try other dates?"');
`,
          },
          {
            id: 'sc-growth',
            title: 'A stuck agent gets more expensive per step',
            description: 'Watch input tokens grow with every retry.',
            code: `const r = await ai.runAgent({
  messages: [{ role: 'user', content: 'Find me a flight to Goa under ₹2,000' }],
  tools: [{ name: 'search_flights', description: 'Search flights', parameters: { type: 'object', properties: { to: { type: 'string' } } } }],
  executors: { search_flights: () => ({ results: [] }) },
  maxSteps: 6,
  onStep: ({ step, response }) => console.log('step', step, 'input tokens', response.usage.input_tokens),
});
console.log('stopReason:', r.stopReason);
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — repetition detection:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const key = call.name + JSON.stringify(call.arguments);
repeats = key === lastCall ? repeats + 1 : 1;
lastCall = key;
if (repeats >= REPEAT_LIMIT) return stop('repeated_action');`,
        notes: [
          { line: 1, text: 'A call is identified by tool name plus arguments. (Normalise arguments if the model varies case or spacing.)' },
          { line: 2, text: 'Count consecutive identical calls; any different call resets the count.' },
          { line: 4, text: 'Stop gracefully: return a reason your app can turn into a helpful message.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Limit', 'Too strict', 'Too loose'],
        rows: [
          ['Step limit', 'Gives up on genuinely long tasks', 'Wastes money on stuck runs'],
          ['Budget', 'Stops useful work on large documents', 'One bad run costs a fortune'],
          ['Repeat limit', 'Stops a legitimate retry after a transient error', 'Lets the agent spin'],
          ['Time limit', 'Cuts off slow but valid work', 'Users wait too long'],
        ],
      },
      { type: 'p', text: 'Measure real trajectories ([Trajectory Evals](#/lesson/trajectory-evals)) and set limits a little above what successful runs need.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**No limits at all** — "the model will figure it out".',
          '**Only a step limit** — steps get more expensive as history grows; budget in tokens or money too.',
          '**Asking the model to decide when to stop** — it is the part that is confused.',
          '**Silent failures** — stopping without telling the user what happened or what to do next.',
          '**Off-by-one limits** — allowing one extra (expensive) step.',
          '**Exact-match repetition only** — missing loops where the arguments change slightly.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Stop when done — and also on step limits, token/cost budgets, repeated actions and time limits.',
          'Stop conditions live in your code; the model can’t be trusted to notice it is stuck.',
          'Use several conditions together; repetition detection catches stuck agents early.',
          'Stop gracefully: explain, suggest a next step, log the trajectory or hand over to a person.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sc-default',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which condition fires?',
      task: 'Limits: step limit 10, no budget, repeat limit 2. A stuck agent repeats the same search every step. When does it stop?',
      expected: 'The step at which it stops.',
      options: [
        { text: 'After 2 calls (repetition)', correct: true, why: 'The second identical call reaches the repeat limit of 2.' },
        { text: 'After 10 calls (step limit)', why: 'Repetition fires much earlier.' },
        { text: 'Never', why: 'At least the step limit would stop it.' },
      ],
      verify: async () => ((await runStuck({ maxSteps: 10, repeatLimit: 2 })).result.usage.calls === 2 ? 'After 2 calls (repetition)' : 'no'),
      hints: ['Which limit is reached first?'],
      solution: { explanation: 'Repetition after 2 identical calls.' },
    },
    {
      id: 'sc-budget-math',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How many steps fit in the budget?',
      task: 'Each step of an agent costs about **300 tokens** (pretend it doesn’t grow). With a budget of **2,000 tokens** checked before each step (stop when the total so far is ≥ 2,000), how many steps run?',
      expected: 'A whole number.',
      answer: 7,
      tolerance: 0,
      verify: () => {
        let total = 0;
        let steps = 0;
        while (total < 2000) {
          total += 300;
          steps++;
        }
        return steps;
      },
      hints: ['Before step k, the total is 300 × (k − 1).', 'Step 7 starts at 1,800 (< 2,000); step 8 would start at 2,100.'],
      solution: { explanation: 'Steps 1–7 start below 2,000 tokens (0, 300, …, 1,800), so **7** run — and the total reaches 2,100, a little over the budget. Budgets checked before a step can overshoot by one step.' },
    },
    {
      id: 'sc-which-first',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Budget vs step limit',
      task: 'In the visualization, set the repeat check to "never", the step limit to 10 and the token budget to 1,000. After how many model calls does the stuck search stop?',
      expected: 'A number of model calls.',
      answer: 5,
      tolerance: 0,
      verify: async () => (await runStuck({ maxSteps: 10, maxTokens: 1000, repeatLimit: 99 })).result.usage.calls,
      hints: ['Watch the "tokens" metric grow; the budget is checked before each call.'],
      solution: { explanation: 'The budget of 1,000 tokens is reached after **5** calls — because each retry re-sends a longer history.' },
    },
    {
      id: 'sc-design',
      type: 'design',
      difficulty: 'medium',
      title: 'What to do when stopped',
      task: 'Acme’s refund agent hits its step limit while trying to find a customer’s order. What should the app do?',
      expected: 'The best user experience and safety.',
      options: [
        { text: 'Show "Error 500"', why: 'Unhelpful, and the customer still has a problem.' },
        { text: 'Retry the whole run with a higher limit, automatically and repeatedly', why: 'May loop again and multiply cost.' },
        { text: 'Tell the customer it couldn’t find the order, ask them to confirm the order number, and offer a hand-off to a human agent with the trajectory attached', correct: true, why: 'Graceful: explains, suggests a next step, and lets a person continue with context.' },
      ],
      hints: ['A stop should still help the user.'],
      solution: { explanation: 'Graceful stop: explain, suggest, escalate with context.' },
    },
    {
      id: 'sc-build-repeat',
      type: 'build',
      difficulty: 'hard',
      title: 'Write repetition detection',
      task: 'Write `stuckAt(calls, limit)` where `calls` is an array of `{ name, arguments }`. Return the index (0-based) of the call at which the same call has occurred `limit` times **in a row**, or `-1` if that never happens. Compare calls by name plus `JSON.stringify(arguments)`.',
      expected: 'stuckAt([a, a, b, b, b], 3) === 4 when the last three are identical.',
      starter: `function stuckAt(calls, limit) {
  // your code here
}

const s = { name: 'search_flights', arguments: { to: 'Goa' } };
const t = { name: 'search_flights', arguments: { to: 'Goa', max_price: 3000 } };
console.log(stuckAt([s, s, t, t, t], 3));
`,
      checkCode: `if (typeof stuckAt !== 'function') ai.check('defines stuckAt()', false, 'Define function stuckAt(calls, limit).');
else {
  const s = { name: 'search_flights', arguments: { to: 'Goa' } };
  const t = { name: 'search_flights', arguments: { to: 'Goa', max_price: 3000 } };
  ai.checkEqual('three in a row at index 4', stuckAt([s, s, t, t, t], 3), 4);
  ai.checkEqual('never stuck', stuckAt([s, t, s, t], 2), -1);
  ai.checkEqual('limit 2', stuckAt([s, s], 2), 1);
  ai.checkEqual('different arguments are different calls', stuckAt([s, t, s], 2), -1);
}`,
      hints: ['Keep the previous key and a running count.', 'key = c.name + JSON.stringify(c.arguments).', 'When count reaches limit, return the current index.'],
      solution: {
        explanation: 'A running count of consecutive identical calls; any different call resets it.',
        code: `function stuckAt(calls, limit) {
  let last = null;
  let count = 0;
  for (let i = 0; i < calls.length; i++) {
    const key = calls[i].name + JSON.stringify(calls[i].arguments);
    count = key === last ? count + 1 : 1;
    last = key;
    if (count >= limit) return i;
  }
  return -1;
}

const s = { name: 'search_flights', arguments: { to: 'Goa' } };
const t = { name: 'search_flights', arguments: { to: 'Goa', max_price: 3000 } };
console.log(stuckAt([s, s, t, t, t], 3));
`,
      },
    },
    {
      id: 'sc-fix-offbyone',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: one call too many',
      task: 'This agent is supposed to make **at most 3 model calls**, but it makes 4 on a stuck task. Fix the loop condition (keep it a while loop).',
      expected: 'On the stuck flight search, the loop makes exactly 3 model calls.',
      starter: `const tools = [{ name: 'search_flights', description: 'Search flights', parameters: { type: 'object', properties: { to: { type: 'string' } } } }];
const MAX_CALLS = 3;
let calls = 0;

async function agent(task) {
  const messages = [{ role: 'user', content: task }];
  while (calls <= MAX_CALLS) {
    const res = await ai.chat({ messages, tools });
    calls++;
    messages.push(ai.toMessage(res));
    if (!res.tool_calls.length) return res.content;
    for (const c of res.tool_calls) messages.push({ role: 'tool', tool_call_id: c.id, content: '{"results":[]}' });
  }
  return 'STOPPED';
}

console.log(await agent('Find me a flight to Goa under ₹2,000'), 'after', calls, 'calls');
`,
      checkCode: `if (typeof agent !== 'function') ai.check('defines agent()', false, 'Keep the function name.');
else {
  calls = 0;
  const out = await agent('Find me a flight to Goa under ₹2,000');
  ai.checkEqual('stops', out, 'STOPPED');
  ai.checkEqual('exactly 3 model calls', calls, 3);
}`,
      hints: ['calls starts at 0. With <=, how many times does the loop body run?'],
      solution: {
        explanation: 'With `calls <= MAX_CALLS` the loop runs for calls = 0, 1, 2 and 3 — four times. Use `<`.',
        code: `const tools = [{ name: 'search_flights', description: 'Search flights', parameters: { type: 'object', properties: { to: { type: 'string' } } } }];
const MAX_CALLS = 3;
let calls = 0;

async function agent(task) {
  const messages = [{ role: 'user', content: task }];
  while (calls < MAX_CALLS) {
    const res = await ai.chat({ messages, tools });
    calls++;
    messages.push(ai.toMessage(res));
    if (!res.tool_calls.length) return res.content;
    for (const c of res.tool_calls) messages.push({ role: 'tool', tool_call_id: c.id, content: '{"results":[]}' });
  }
  return 'STOPPED';
}

console.log(await agent('Find me a flight to Goa under ₹2,000'), 'after', calls, 'calls');
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Why must stop conditions live in your code rather than in the prompt?',
      options: [
        { text: 'The model is the part that gets confused; code checks always run', correct: true, explain: 'A stuck model won’t reliably notice it is stuck.' },
        { text: 'Prompts can’t contain numbers', explain: 'They can; they just aren’t enforced.' },
        { text: 'It is required by every API', explain: 'It is a design necessity, not an API rule.' },
      ],
    },
    {
      question: 'Why add a token budget when you already have a step limit?',
      options: [
        { text: 'Steps get more expensive as history grows, so a step limit doesn’t bound cost well', correct: true, explain: 'Budget what actually costs money.' },
        { text: 'Budgets make agents smarter', explain: 'They only bound cost.' },
        { text: 'A step limit is never needed', explain: 'Use both.' },
      ],
    },
    {
      question: 'What is a graceful stop?',
      options: [
        { text: 'Ending with a helpful message, a suggestion or a hand-off — and logging the trajectory', correct: true, explain: 'The user still gets somewhere.' },
        { text: 'Stopping without telling the user', explain: 'That is a silent failure.' },
        { text: 'Retrying forever quietly', explain: 'That is the problem stop conditions solve.' },
      ],
    },
  ],

  checks: [
    { id: 'which-fires', compute: async () => [(await runStuck({ maxSteps: 8, repeatLimit: 3 })).result.stopReason, (await runStuck({ maxSteps: 8, repeatLimit: 3 })).result.usage.calls], expected: ['repeated_action', 3] },
    {
      id: 'stuck-runs',
      compute: async () => {
        const a = await runStuck({ repeatLimit: 3, maxSteps: 50 });
        const b = await runStuck({ repeatLimit: 99, maxSteps: 5 });
        const c = await runStuck({ repeatLimit: 99, maxSteps: 50, maxTokens: 1500 });
        const d = await runStuck({ repeatLimit: 99, maxSteps: 8 });
        return [a.result.usage.calls, b.result.usage.calls, c.result.usage.calls, d.result.usage.input_tokens + d.result.usage.output_tokens];
      },
      expected: [3, 5, 7, 2438],
    },
  ],
};
