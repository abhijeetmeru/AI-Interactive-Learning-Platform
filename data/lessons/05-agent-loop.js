// Lesson #22 — The Agent Loop.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { TOOLS, createExecutors } from '../agent-world.js';

const runOrder = async (id = 'AC-10234') => {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return traceAgentRun({ llm, messages: [{ role: 'user', content: `Where is my order ${id}?` }], tools: [TOOLS.get_order, TOOLS.track_shipment], executors: createExecutors() });
};

export default {
  id: 'agent-loop',
  topic: 22,
  title: 'The Agent Loop',
  track: 'agents',
  level: 'beginner',
  module: 5,
  minutes: 30,
  summary: 'An agent is a model in a loop: think, use a tool, look at the result, repeat until the task is done. The model decides the next step — which makes agents flexible, and also slower, costlier and less predictable than a fixed workflow.',
  objectives: [
    'Write the agent loop: call the model, run requested tools, append results, repeat.',
    'Explain how the growing message history drives cost and latency per step.',
    'Decide between a fixed workflow and an agent for a task.',
  ],
  prerequisites: ['tool-calling'],
  related: ['tool-calling', 'react-pattern', 'stop-conditions', 'planning', 'trajectory-evals', 'state-checkpoints'],
  keyTerms: [
    { term: 'agent', definition: 'A system in which a model decides, step by step, which actions (tool calls) to take to complete a task.' },
    { term: 'agent loop', definition: 'The cycle of calling the model, running the tools it requests, adding the results to the conversation and calling it again.' },
    { term: 'workflow', definition: 'A fixed sequence of steps written in code, possibly using a model at some steps, where the code — not the model — decides what happens next.' },
    { term: 'trajectory', definition: 'The full sequence of steps an agent took: its thoughts, tool calls, results and final answer.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'How do you find out where a parcel is? You **think** ("I need the order first"), **act** (open the order page), **look** at the result ("it shipped, tracking TRK-88213"), think again ("now track it"), act (open the courier site), look ("arriving Monday") — and stop when you have the answer.' },
      { type: 'p', text: 'An [[agent]] does exactly this. The [[agent loop]] is: think → act (use a tool) → look at the result → repeat until the task is done.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The "thinking" is a model call, the "acting" is your code running a tool, and "looking" is adding the tool result to the conversation for the next model call. Nothing else is magic.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'In [Tool Calling](#/lesson/tool-calling) the model called one tool and answered. In an agent loop it may call many tools, one after another, each choice depending on earlier results:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `while (true) {
  const res = await llm.chat({ messages, tools });   // think
  messages.push(res.message);
  if (res.tool_calls.length === 0) return res.content; // done
  for (const call of res.tool_calls) {              // act
    messages.push(toolResult(call, run(call)));      // look
  }
}`,
        caption: 'The whole idea — plus stop conditions, covered in Stop Conditions.',
      },
      {
        type: 'table',
        head: ['', '[[workflow|Workflow]]', 'Agent'],
        rows: [
          ['Who decides the next step', 'Your code', 'The model'],
          ['Steps', 'Fixed, known in advance', 'Variable, decided at run time'],
          ['Predictability', 'High — easy to test', 'Lower — different paths for different inputs'],
          ['Best for', 'Tasks with a known recipe', 'Open-ended tasks where the path depends on what is found'],
        ],
      },
    ],
    whyNeeded: [
      { type: 'p', text: 'Many tasks can’t be planned in advance because the next step depends on what you find. If the order hasn’t shipped there is nothing to track; if it has, you need the tracking number from the first result to make the second call. Writing every branch in code works for small cases but becomes unmanageable as tools and situations multiply. An agent lets the model choose the path.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The agent gets "Where is my order AC-10234?" with tools get_order and track_shipment. The order has shipped. How many model calls does the run take?',
        checkId: 'calls',
        options: [
          { text: '1 — the model answers straight away', explain: 'It doesn’t know the order’s status without looking it up.' },
          { text: '2 — one tool call, then the answer', explain: 'The first result reveals a tracking number, which leads to a second tool call.' },
          { text: '3 — get_order, then track_shipment, then the answer', correct: true, explain: 'Right. Each tool result goes back to the model, which decides the next step.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Each turn of the loop sends the **whole conversation so far** — the task, every earlier thought, tool call and result. So the input grows with every step:' },
      {
        type: 'worked',
        title: 'The order run, step by step (simulated)',
        checkId: 'order-usage',
        steps: [
          { text: 'Call 1: task + tool definitions → asks for get_order' },
          { text: 'Call 2: + the order result → asks for track_shipment' },
          { text: 'Call 3: + the tracking result → final answer' },
          { text: 'Total input tokens across the 3 calls', value: '546' },
          { text: 'Total output tokens', value: '116' },
          { text: 'Simulated total time', value: '3.3 s' },
        ],
        result: 'Every step re-sends everything before it, so long agent runs grow expensive and slow (the same stateless-API effect as in Context Windows).',
      },
      { type: 'label', kind: 'simulated' },
      {
        type: 'list',
        items: [
          '**The model is the controller.** It chooses tools and arguments; your loop just executes and records. That is why tool descriptions and system prompts matter so much.',
          '**Results shape the next step.** A tool error, an empty result or an unexpected value changes the path — sometimes for the better (asking the user), sometimes into a loop ([Stop Conditions](#/lesson/stop-conditions)).',
          '**The trajectory is your debug log.** Record every step: which tool, which arguments, what came back ([Tracing](#/lesson/tracing), [Trajectory Evals](#/lesson/trajectory-evals)).',
          '**Start with a workflow.** If you can write the steps down, code them. Reach for an agent when the path genuinely depends on what is found.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Follow the order-tracking agent through its three model calls. Then try order AC-10301 (not shipped yet) in the playground: the same agent takes a shorter path.' },
      { type: 'viz', id: 'agent', options: { preset: 'order' } },
    ],
    code: [
      { type: 'p', text: '`ai.runAgent` implements the loop (with a step limit). Writing it yourself takes about ten lines.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'al-hand-loop',
            title: 'The loop by hand',
            description: 'Different orders, different paths.',
            code: `const tools = [
  { name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } },
  { name: 'track_shipment', description: 'Track a shipment by tracking number', parameters: { type: 'object', properties: { tracking: { type: 'string' } }, required: ['tracking'] } },
];
const orders = { 'AC-10234': { item: 'Acme Trail 500', status: 'shipped', tracking: 'TRK-88213' }, 'AC-10301': { item: 'Helmet (M)', status: 'processing', tracking: null } };
const run = {
  get_order: ({ order_id }) => (orders[order_id] ? { id: order_id, ...orders[order_id] } : { error: 'No order ' + order_id }),
  track_shipment: () => ({ carrier: 'Deccan Express', location: 'Hadapsar hub, Pune', eta: '2026-12-21' }),
};

async function agent(task, maxSteps = 6) {
  const messages = [{ role: 'user', content: task }];
  for (let step = 1; step <= maxSteps; step++) {
    const res = await ai.chat({ messages, tools });
    messages.push(ai.toMessage(res));
    if (res.tool_calls.length === 0) return res.content;
    for (const call of res.tool_calls) {
      console.log(\`  step \${step}: \${call.name}(\${JSON.stringify(call.arguments)})\`);
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(run[call.name](call.arguments)) });
    }
  }
  return 'Stopped: too many steps.';
}

for (const id of ['AC-10234', 'AC-10301']) {
  console.log(id + ':');
  console.log('  ' + await agent(\`Where is my order \${id}?\`));
}
`,
          },
          {
            id: 'al-run-agent',
            title: 'Using ai.runAgent',
            description: 'The same loop, with token usage per step.',
            code: `const tools = [
  { name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } },
  { name: 'track_shipment', description: 'Track a shipment by tracking number', parameters: { type: 'object', properties: { tracking: { type: 'string' } }, required: ['tracking'] } },
];
const result = await ai.runAgent({
  messages: [{ role: 'user', content: 'Where is my order AC-10234?' }],
  tools,
  executors: {
    get_order: () => ({ id: 'AC-10234', item: 'Acme Trail 500', status: 'shipped', tracking: 'TRK-88213' }),
    track_shipment: () => ({ carrier: 'Deccan Express', location: 'Hadapsar hub, Pune', eta: '2026-12-21' }),
  },
  maxSteps: 5,
  onStep: ({ step, response }) => console.log('step', step, 'input tokens', response.usage.input_tokens, response.tool_calls.map((c) => c.name)),
});
console.log(result.stopReason, '→', result.final);
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the heart of the loop:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const res = await ai.chat({ messages, tools });
messages.push(ai.toMessage(res));
if (res.tool_calls.length === 0) return res.content;
for (const call of res.tool_calls) {
  const result = runTool(call);
  messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
}`,
        notes: [
          { line: 1, text: 'Think: the model sees everything so far and decides what to do.' },
          { line: 2, text: 'Keep its message (with any tool calls) in the history.' },
          { line: 3, text: 'No tool calls means it has answered — the natural end of the loop.' },
          { line: 5, text: 'Act: validate and run in your code (see the dispatcher in Tool Calling).' },
          { line: 6, text: 'Look: the result becomes part of the next prompt.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Aspect', 'Agent', 'Workflow'],
        rows: [
          ['Handles unexpected situations', 'Often well', 'Only the cases you coded'],
          ['Cost and latency', 'Variable; grows with steps', 'Predictable'],
          ['Testing', 'Harder: many possible paths', 'Easier: fixed steps'],
          ['Failure modes', 'Loops, wrong tools, drifting off task', 'Rigid; breaks on unanticipated input'],
        ],
      },
      { type: 'p', text: 'Many production systems are mostly workflows with a small agent inside one step — the flexibility where it is needed, predictability everywhere else.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**No stop conditions** — a confused agent can loop until it runs out of money ([Stop Conditions](#/lesson/stop-conditions)).',
          '**Using an agent for a fixed recipe** — paying for flexibility you don’t need.',
          '**Letting the history grow without limit** — long runs hit the context window; summarise or trim old results.',
          '**Hiding tool errors** from the model — it can’t recover from what it can’t see.',
          '**Giving every agent every tool** — more choices, more mistakes, more risk ([Least-privilege Tools](#/lesson/least-privilege-tools)).',
          '**Not recording trajectories** — when it misbehaves, you can’t see why.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'An agent loop: call the model → run the tools it asks for → append results → repeat until it answers.',
          'The model decides the path; each result can change the next step.',
          'Every step re-sends the whole history, so cost and latency grow with the number of steps.',
          'Prefer a workflow when the steps are known; use an agent when the path depends on what is found — always with stop conditions and a recorded trajectory.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'al-calls',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the model calls',
      task: 'An agent needs **4 tool calls, one after another** (each depends on the previous result), then answers. How many model calls does the run make?',
      expected: 'A whole number.',
      answer: 5,
      tolerance: 0,
      verify: () => 4 + 1,
      hints: ['Each tool call is requested by one model call.', 'One more call writes the final answer.'],
      solution: { explanation: '4 calls that request tools + 1 final answer = **5**.' },
    },
    {
      id: 'al-when-stop',
      type: 'predict',
      difficulty: 'easy',
      title: 'When does the loop end naturally?',
      task: 'In the basic agent loop, what signals that the task is done?',
      expected: 'The natural end of the loop.',
      options: [
        { text: 'The model returns a response with no tool calls', correct: true, why: 'It has chosen to answer instead of acting.' },
        { text: 'A tool returns a result', why: 'Results feed the next step; they don’t end the loop.' },
        { text: 'The user closes the browser', why: 'The loop doesn’t know about the browser.' },
      ],
      hints: ['What does the model do when it no longer needs tools?'],
      solution: { explanation: 'A response without tool calls is the answer. (Stop conditions end it early when something goes wrong.)' },
    },
    {
      id: 'al-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Total tokens of a run',
      task: 'In the simulated order-tracking run (AC-10234), how many tokens (input + output) are used across all model calls? Check the visualization’s metrics or run "Using ai.runAgent".',
      expected: 'A token count.',
      answer: 662,
      tolerance: 0,
      verify: async () => {
        const r = await runOrder();
        return r.result.usage.input_tokens + r.result.usage.output_tokens;
      },
      hints: ['The visualization’s last step shows "tokens".'],
      solution: { explanation: '546 input + 116 output = **662** tokens for three model calls.' },
    },
    {
      id: 'al-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Workflow or agent?',
      task: 'Every night, Acme must: export yesterday’s orders, summarise them with an LLM, and email the summary to the sales team. Which design fits?',
      expected: 'The right level of autonomy.',
      options: [
        { text: 'An agent with export, summarise and email tools that decides what to do', why: 'The steps never change; an agent adds cost, unpredictability and risk (it chooses who to email).' },
        { text: 'A fixed workflow in code that calls the LLM only for the summary step', correct: true, why: 'Known steps → code them. Use the model only where language is needed.' },
        { text: 'Ask the LLM each night what it would like to do', why: 'Even less predictable.' },
      ],
      hints: ['Do the steps ever change?'],
      solution: { explanation: 'A known recipe is a workflow; save agents for tasks whose path depends on what is found.' },
    },
    {
      id: 'al-build-loop',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the agent loop',
      task: 'Write `runLoop(task, tools, executors, maxSteps)` that loops: call `ai.chat({ messages, tools })`, append `ai.toMessage(res)`, return `res.content` if there are no tool calls, otherwise run each call with `executors[call.name](call.arguments)` and append a tool message (with `tool_call_id` and JSON content). Return `"STOPPED"` after `maxSteps` model calls.',
      expected: 'runLoop("Where is my order AC-10234?", …) returns the answer with the arrival date.',
      starter: `async function runLoop(task, tools, executors, maxSteps) {
  const messages = [{ role: 'user', content: task }];
  // your loop here
}

const tools = [
  { name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } },
  { name: 'track_shipment', description: 'Track a shipment', parameters: { type: 'object', properties: { tracking: { type: 'string' } }, required: ['tracking'] } },
];
const executors = {
  get_order: () => ({ id: 'AC-10234', item: 'Acme Trail 500', status: 'shipped', tracking: 'TRK-88213' }),
  track_shipment: () => ({ carrier: 'Deccan Express', location: 'Hadapsar hub, Pune', eta: '2026-12-21' }),
};
console.log(await runLoop('Where is my order AC-10234?', tools, executors, 5));
`,
      checkCode: `if (typeof runLoop !== 'function') ai.check('defines runLoop()', false, 'Define async function runLoop(task, tools, executors, maxSteps).');
else {
  const t = [
    { name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } },
    { name: 'track_shipment', description: 'Track a shipment', parameters: { type: 'object', properties: { tracking: { type: 'string' } }, required: ['tracking'] } },
  ];
  const ex = {
    get_order: () => ({ id: 'AC-10234', item: 'Acme Trail 500', status: 'shipped', tracking: 'TRK-88213' }),
    track_shipment: () => ({ carrier: 'Deccan Express', location: 'Hadapsar hub, Pune', eta: '2026-12-21' }),
  };
  const out = await runLoop('Where is my order AC-10234?', t, ex, 5);
  ai.check('reaches the final answer', typeof out === 'string' && out.includes('2026-12-21'), 'Got: ' + out);
  const stuck = await runLoop('Find me a flight to Goa under ₹2,000', [{ name: 'search_flights', description: 'Search flights', parameters: { type: 'object', properties: { to: { type: 'string' } } } }], { search_flights: () => ({ results: [] }) }, 3);
  ai.checkEqual('stops after maxSteps', stuck, 'STOPPED');
}`,
      hints: ['for (let step = 1; step <= maxSteps; step++) { … }', 'Inside: res = await ai.chat(...); messages.push(ai.toMessage(res)); if (!res.tool_calls.length) return res.content;', 'After the for loop: return "STOPPED".'],
      solution: {
        explanation: 'Think, act, look — bounded by maxSteps so a stuck agent can’t run forever.',
        code: `async function runLoop(task, tools, executors, maxSteps) {
  const messages = [{ role: 'user', content: task }];
  for (let step = 1; step <= maxSteps; step++) {
    const res = await ai.chat({ messages, tools });
    messages.push(ai.toMessage(res));
    if (res.tool_calls.length === 0) return res.content;
    for (const call of res.tool_calls) {
      const result = executors[call.name](call.arguments);
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return 'STOPPED';
}

const tools = [
  { name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } },
  { name: 'track_shipment', description: 'Track a shipment', parameters: { type: 'object', properties: { tracking: { type: 'string' } }, required: ['tracking'] } },
];
const executors = {
  get_order: () => ({ id: 'AC-10234', item: 'Acme Trail 500', status: 'shipped', tracking: 'TRK-88213' }),
  track_shipment: () => ({ carrier: 'Deccan Express', location: 'Hadapsar hub, Pune', eta: '2026-12-21' }),
};
console.log(await runLoop('Where is my order AC-10234?', tools, executors, 5));
`,
      },
    },
    {
      id: 'al-fix-history',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: "does not match any earlier tool call"',
      task: 'This loop throws an invalid_request error on the second model call. Fix it.',
      expected: 'agent("What is the weather in Pune?") returns the weather answer.',
      starter: `const tools = [{ name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } }];

async function agent(task) {
  const messages = [{ role: 'user', content: task }];
  for (let step = 1; step <= 5; step++) {
    const res = await ai.chat({ messages, tools });
    if (res.tool_calls.length === 0) return res.content;
    for (const call of res.tool_calls) {
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ city: call.arguments.city, temp_c: 31, condition: 'sunny' }) });
    }
  }
  return 'STOPPED';
}

console.log(await agent('What is the weather in Pune?'));
`,
      checkCode: `if (typeof agent !== 'function') ai.check('defines agent()', false, 'Keep the function name.');
else {
  let out; try { out = await agent('What is the weather in Pune?'); } catch (e) { out = 'Error: ' + e.message; }
  ai.checkEqual('returns the answer', out, 'It is 31°C and sunny in Pune right now.');
}`,
      hints: ['The tool result refers to a call ID. Where is the message that contains that call?'],
      solution: {
        explanation: 'The assistant’s message (with its tool calls) was never added to the history, so the tool result referred to a call the conversation didn’t contain.',
        code: `const tools = [{ name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } }];

async function agent(task) {
  const messages = [{ role: 'user', content: task }];
  for (let step = 1; step <= 5; step++) {
    const res = await ai.chat({ messages, tools });
    messages.push(ai.toMessage(res));
    if (res.tool_calls.length === 0) return res.content;
    for (const call of res.tool_calls) {
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ city: call.arguments.city, temp_c: 31, condition: 'sunny' }) });
    }
  }
  return 'STOPPED';
}

console.log(await agent('What is the weather in Pune?'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What makes a system an agent rather than a workflow?',
      options: [
        { text: 'The model decides which step to take next', correct: true, explain: 'In a workflow, your code decides.' },
        { text: 'It uses an LLM', explain: 'Workflows can use LLMs too.' },
        { text: 'It has a user interface', explain: 'Unrelated.' },
      ],
    },
    {
      question: 'Why does each step of an agent run cost more than the previous one?',
      options: [
        { text: 'Each model call re-sends the whole growing history', correct: true, explain: 'Stateless APIs: everything so far is input again.' },
        { text: 'Providers charge more for later steps', explain: 'Prices are the same; the token count grows.' },
        { text: 'Tools get slower over time', explain: 'The growth is in the prompt.' },
      ],
    },
    {
      question: 'When should you prefer a fixed workflow?',
      options: [
        { text: 'When the steps are known in advance', correct: true, explain: 'Code them: cheaper, faster, easier to test.' },
        { text: 'Never — agents are always better', explain: 'Agents add cost and unpredictability.' },
        { text: 'Only when there are no tools', explain: 'Workflows often call tools in a fixed order.' },
      ],
    },
  ],

  checks: [
    {
      id: 'calls',
      compute: async () => {
        const r = await runOrder();
        return [r.result.usage.calls, r.result.toolCalls.map((c) => c.name)];
      },
      expected: [3, ['get_order', 'track_shipment']],
    },
    {
      id: 'order-usage',
      compute: async () => {
        const r = await runOrder();
        return [r.result.usage.input_tokens, r.result.usage.output_tokens, r.result.usage.latency_ms / 1000];
      },
      expected: [546, 116, 3.3],
    },
    { id: 'short-path', compute: async () => (await runOrder('AC-10301')).result.usage.calls, expected: 2 },
  ],
};
