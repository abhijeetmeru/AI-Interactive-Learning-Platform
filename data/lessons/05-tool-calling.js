// Lesson #21 — Tool Calling.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { TOOLS, createExecutors } from '../agent-world.js';

const setup = async () => {
  const tk = await loadRealTokenizer();
  return { tk, llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }) };
};
const WEATHER_Q = 'What is the weather in Pune?';

export default {
  id: 'tool-calling',
  topic: 21,
  title: 'Tool Calling',
  track: 'agents',
  level: 'beginner',
  module: 5,
  minutes: 30,
  summary: 'The model can’t check the weather or look up an order — but it can ask your code to. You describe tools; the model replies with a structured request to call one; your code runs it and sends back the result; the model answers.',
  objectives: [
    'Define a tool with a name, a description and a JSON-schema for its arguments.',
    'Run the four-step cycle: request with tools → tool call → run it in code → send the result back.',
    'Validate arguments, return errors as tool results, and keep control of what actually runs.',
  ],
  prerequisites: ['structured-outputs', 'system-prompts'],
  related: ['agent-loop', 'react-pattern', 'structured-outputs', 'mcp-servers', 'least-privilege-tools', 'tool-call-accuracy'],
  keyTerms: [
    { term: 'tool', definition: 'A function your application offers the model, described by a name, a description and a JSON schema for its arguments. Also called a function.' },
    { term: 'tool call', definition: 'A structured message from the model asking your code to run a tool with specific arguments.' },
    { term: 'tool result', definition: 'The output your code sends back after running a tool, linked to the call by its ID.' },
    { term: 'tool definition', definition: 'The description of a tool sent with the request: name, what it does, and the schema of its arguments.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'A customer asks: **"What’s the weather in Pune?"** The model has no window to look out of and no internet connection. But you told it about a [[tool]] called `get_weather(city)`. So instead of guessing, it replies:' },
      { type: 'code', lang: 'json', code: '{ "tool_call": { "name": "get_weather", "arguments": { "city": "Pune" } } }' },
      { type: 'p', text: 'Your code calls a real weather service, gets **"31°C, sunny"**, and sends that back. Now the model answers the customer: "It is 31°C and sunny in Pune right now."' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The model never runs anything. It only produces text in a special structured format asking for a call. Running it — or refusing to — is always your code’s decision.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Tool calling (also called function calling) has four steps:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Offer tools', detail: 'Send the messages plus tool definitions (name, description, argument schema).' },
          { label: '2. Model asks', detail: 'The model replies with a tool call: a tool name and arguments, plus an ID.' },
          { label: '3. Your code runs it', detail: 'Validate the arguments, call the real function, catch errors.' },
          { label: '4. Send the result', detail: 'Add a tool-result message with the same ID; call the model again for its answer.' },
        ],
      },
      { type: 'p', text: 'A [[tool definition]] looks like this — the description is what the model reads to decide when to use it:' },
      {
        type: 'code',
        lang: 'json',
        code: JSON.stringify(TOOLS.get_weather, null, 2),
      },
      { type: 'callout', kind: 'note', title: 'Principle vs product', text: 'Every provider supports this, with different field names: some send arguments as a JSON string to parse, others as an object; tool results go back as a "tool" message or a special content block. The four steps are the same everywhere.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'On its own, an LLM can only produce text from what it learned in training and what is in the prompt. It cannot:' },
      {
        type: 'list',
        items: [
          '**See live data** — today’s weather, an order’s status, a stock level.',
          '**Take actions** — create a ticket, issue a refund, send an email.',
          '**Compute exactly** — big arithmetic, date maths, database queries.',
        ],
      },
      { type: 'p', text: 'Tools connect the model to your systems. They are the foundation of agents ([The Agent Loop](#/lesson/agent-loop)) and of protocols like MCP ([MCP Servers](#/lesson/mcp-servers)).' },
    ],
    predict: [
      {
        type: 'predict',
        question: `"${WEATHER_Q}" is sent to the Mock LLM twice: once without tools, once with a get_weather tool. What happens?`,
        checkId: 'with-without',
        options: [
          { text: 'Both times it states a temperature', explain: 'Without a tool it has no way to know the current weather — inventing one would be a hallucination.' },
          { text: 'Without tools it says it has no live weather data; with the tool it replies with a get_weather call', correct: true, explain: 'Right. With the tool its first reply is not an answer at all — it is a request for your code to call get_weather({ city: "Pune" }).' },
          { text: 'With the tool, it fetches the weather itself and answers immediately', explain: 'The model never runs tools. Your code does, and then calls the model a second time.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'How does the model "know" to produce a tool call? Tool definitions are turned into text in the prompt (like the [chat template](#/lesson/system-prompts)), and the model was fine-tuned on many examples of calling tools in a special format. When a tool fits the request, a tool call becomes the most likely output.' },
      {
        type: 'worked',
        title: 'The weather conversation, message by message',
        checkId: 'weather-run',
        steps: [
          { text: 'user: "What is the weather in Pune?" (+ the get_weather definition)' },
          { text: 'assistant: tool call get_weather({ "city": "Pune" }) — no text answer yet', value: 'call 1' },
          { text: 'tool: { "city": "Pune", "temp_c": 31, "condition": "sunny" } — written by your code', value: '' },
          { text: 'assistant: "It is 31°C and sunny in Pune right now."', value: 'call 2' },
          { text: 'Tokens for the whole exchange (simulated)', value: '173' },
        ],
        result: 'Two model calls for one answer: tool calling always costs at least one extra round trip.',
      },
      { type: 'label', kind: 'simulated' },
      {
        type: 'list',
        items: [
          '**Tool definitions cost tokens** on every request: get_weather is 36 tokens; all seven tools in this course’s demos together are 280.',
          '**Arguments can be wrong** — a missing field, a wrong type, a city that doesn’t exist. Validate them against the schema before running anything.',
          '**Errors are results too.** Return `{ "error": "No order with ID AC-99" }` as the tool result; the model can apologise, ask for a correction or try something else.',
          '**The model chooses; your code permits.** Check permissions and limits in code before executing — especially for actions with side effects ([Least-privilege Tools](#/lesson/least-privilege-tools)).',
          '**Parallel calls:** a model may ask for several tools at once (e.g. weather in two cities); run them and return each result with its own ID.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the weather example message by message. Then switch the task to "Two tools: where is my order?" to see one tool’s result decide the next call.' },
      { type: 'viz', id: 'agent', options: { preset: 'weather' } },
    ],
    code: [
      { type: 'p', text: 'The four steps in code. The Mock LLM returns `tool_calls` with an `id`, a `name` and `arguments` (an object).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tc-four-steps',
            title: 'The four steps',
            description: 'Offer a tool, receive the call, run it, send the result.',
            code: `const tools = [{
  name: 'get_weather',
  description: 'Current weather for a city',
  parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
}];
const messages = [{ role: 'user', content: 'What is the weather in Pune?' }];

// 1. Offer the tool
const first = await ai.chat({ messages, tools });
console.log('finish_reason:', first.finish_reason, '| tool calls:', first.tool_calls);

// 2–3. The model asked; our code runs the (fake) weather service
const call = first.tool_calls[0];
const result = { city: call.arguments.city, temp_c: 31, condition: 'sunny' };

// 4. Send the result back with the same id, and ask again
messages.push(ai.toMessage(first), { role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
const second = await ai.chat({ messages, tools });
console.log(second.content);
`,
          },
          {
            id: 'tc-dispatch',
            title: 'A dispatcher with validation',
            description: 'Look up the function, check the arguments, return errors as results.',
            code: `const executors = {
  get_order: ({ order_id }) => (order_id === 'AC-10234' ? { status: 'shipped', tracking: 'TRK-88213' } : { error: 'No order with ID ' + order_id }),
};
const schemas = {
  get_order: { type: 'object', properties: { order_id: { type: 'string', pattern: '^AC-\\\\d{5}$' } }, required: ['order_id'], additionalProperties: false },
};

function runTool(call) {
  const fn = executors[call.name];
  if (!fn) return { error: \`Unknown tool \${call.name}\` };
  const problems = ai.validateJson(call.arguments, schemas[call.name]);
  if (problems.length) return { error: 'Invalid arguments: ' + problems.join('; ') };
  try { return fn(call.arguments); } catch (e) { return { error: e.message }; }
}

console.log(runTool({ name: 'get_order', arguments: { order_id: 'AC-10234' } }));
console.log(runTool({ name: 'get_order', arguments: { order_id: '10234' } }));
console.log(runTool({ name: 'delete_database', arguments: {} }));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the tool-result message:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `messages.push(ai.toMessage(first));
messages.push({
  role: 'tool',
  tool_call_id: call.id,
  content: JSON.stringify(result),
});`,
        notes: [
          { line: 1, text: 'First add the assistant’s message containing the tool call — the result must answer an earlier call.' },
          { line: 3, text: 'The "tool" role marks it as data from your code, not from the user.' },
          { line: 4, text: 'The ID links this result to the exact call (essential when several calls happen at once).' },
          { line: 5, text: 'Results are text: serialise objects as JSON, and keep them short — they cost input tokens.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Benefit', 'Cost'],
        rows: [
          ['Many specific tools', 'Precise actions', 'More tokens per request; the model may pick the wrong one'],
          ['A few general tools', 'Simpler choice', 'Each tool needs more logic and validation'],
          ['Rich descriptions with examples', 'Better tool choice and arguments', 'More tokens'],
          ['Return full raw data', 'Nothing lost', 'Huge tool results eat the context window; summarise or filter'],
        ],
      },
      { type: 'p', text: 'Tools vs RAG: use retrieval when the model needs to *read* knowledge (policies, manuals); use tools when it needs *live data* or to *do* something.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Thinking the model runs the tool.** It only asks. You run it — and you can refuse.',
          '**Not validating arguments** before calling real systems.',
          '**Vague descriptions** ("does stuff with orders") — the model guesses when to use the tool.',
          '**Throwing exceptions** instead of returning errors as tool results — the conversation breaks.',
          '**Forgetting the tool-call ID** or the assistant message with the call — most APIs reject the request.',
          '**Offering dangerous tools** (delete, pay, email anyone) without checks in code.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Tools are functions you describe with a name, a description and an argument schema.',
          'The model replies with a tool call; your code validates and runs it, then returns the result with the call’s ID.',
          'Tool calling costs an extra round trip and tokens for every definition.',
          'Return errors as results, keep results small, and enforce permissions in code.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'tc-who-runs',
      type: 'predict',
      difficulty: 'easy',
      title: 'Who runs the tool?',
      task: 'The model replies with a tool call `get_order({ "order_id": "AC-10234" })`. Who actually looks up the order?',
      expected: 'Who executes tools.',
      options: [
        { text: 'The model, inside the provider’s servers', why: 'The model only produces the request.' },
        { text: 'Your application code', correct: true, why: 'Your code decides whether and how to run it, then returns the result.' },
        { text: 'The user’s browser', why: 'Only if your app happens to run tools there — the model has nothing to do with it.' },
      ],
      hints: ['What does the model output?'],
      solution: { explanation: 'Your code. The model’s output is a structured request.' },
    },
    {
      id: 'tc-def-tokens',
      type: 'calculate',
      difficulty: 'easy',
      title: 'What do tool definitions cost?',
      task: 'Seven tool definitions add **280 tokens** to every request. How many extra input tokens is that over **10,000 requests**?',
      expected: 'Tokens.',
      answer: 2800000,
      tolerance: 0,
      verify: async () => (await loadRealTokenizer()).count(JSON.stringify(Object.values(TOOLS))) * 10000,
      hints: ['Tool definitions are sent with every request.'],
      solution: { explanation: '280 × 10,000 = **2,800,000** tokens — a reason to offer only the tools a task needs.' },
    },
    {
      id: 'tc-description',
      type: 'design',
      difficulty: 'medium',
      title: 'Write a useful description',
      task: 'Which description best helps the model use a tool that returns an order’s status?',
      expected: 'The most useful description.',
      options: [
        { text: '"orders"', why: 'Says nothing about what the tool does or what it needs.' },
        { text: '"Look up an Acme order by its ID (format AC-12345). Returns status, item and tracking number. Use when a customer asks about their order."', correct: true, why: 'What it does, what input looks like, what comes back, and when to use it.' },
        { text: '"This powerful tool can do anything related to orders, so use it often."', why: 'Vague, and encourages unnecessary calls.' },
      ],
      hints: ['What does the model need to decide when and how to call it?'],
      solution: { explanation: 'Purpose, input format, output, and when to use it.' },
    },
    {
      id: 'tc-error',
      type: 'predict',
      difficulty: 'medium',
      title: 'When the tool fails',
      task: 'The customer asks about order **AC-99999**, which doesn’t exist. `get_order` returns `{ "error": "No order with ID AC-99999" }` as the tool result. What does the Mock LLM do next?',
      expected: 'How the model handles the error.',
      options: [
        { text: 'It crashes the conversation', why: 'Errors returned as results are ordinary data to the model.' },
        { text: 'It tells the customer it couldn’t find the order and asks them to check the number', correct: true, why: 'Returning errors as results lets the model recover gracefully.' },
        { text: 'It invents a status for the order', why: 'Given an explicit error, it reports it.' },
      ],
      verify: async () => {
        const { llm } = await setup();
        const r = traceAgentRun({ llm, messages: [{ role: 'user', content: 'Where is my order AC-99999?' }], tools: [TOOLS.get_order, TOOLS.track_shipment], executors: createExecutors() });
        return /couldn't find order/.test(r.result.final) ? 'It tells the customer it couldn’t find the order and asks them to check the number' : 'no';
      },
      hints: ['The error arrives as a normal tool message.'],
      solution: { explanation: 'It reports the problem. Throwing an exception in your code would have ended the conversation instead.' },
    },
    {
      id: 'tc-build-dispatch',
      type: 'build',
      difficulty: 'hard',
      title: 'Write a tool dispatcher',
      task: 'Write `runTool(call, executors)` that returns `executors[call.name](call.arguments)`; returns `{ error: "Unknown tool <name>" }` if there is no such executor; and returns `{ error: <message> }` if the executor throws.',
      expected: 'Unknown tools and exceptions become error results instead of crashes.',
      starter: `function runTool(call, executors) {
  // your code here
}

const executors = { add: ({ a, b }) => a + b, boom: () => { throw new Error('service down'); } };
console.log(runTool({ name: 'add', arguments: { a: 2, b: 3 } }, executors));
`,
      checkCode: `if (typeof runTool !== 'function') ai.check('defines runTool()', false, 'Define function runTool(call, executors).');
else {
  const ex = { add: ({ a, b }) => a + b, boom: () => { throw new Error('service down'); } };
  ai.checkEqual('runs a known tool', runTool({ name: 'add', arguments: { a: 2, b: 3 } }, ex), 5);
  ai.checkEqual('unknown tool', runTool({ name: 'delete_all', arguments: {} }, ex), { error: 'Unknown tool delete_all' });
  let r; try { r = runTool({ name: 'boom', arguments: {} }, ex); } catch (e) { r = 'threw: ' + e.message; }
  ai.checkEqual('exceptions become errors', r, { error: 'service down' });
}`,
      hints: ['const fn = executors[call.name]; if (!fn) return { error: … }', 'Wrap the call in try/catch.'],
      solution: {
        explanation: 'A dispatcher that never throws keeps the conversation going: every outcome becomes a tool result the model can react to.',
        code: `function runTool(call, executors) {
  const fn = executors[call.name];
  if (!fn) return { error: \`Unknown tool \${call.name}\` };
  try {
    return fn(call.arguments);
  } catch (e) {
    return { error: e.message };
  }
}

const executors = { add: ({ a, b }) => a + b, boom: () => { throw new Error('service down'); } };
console.log(runTool({ name: 'add', arguments: { a: 2, b: 3 } }, executors));
`,
      },
    },
    {
      id: 'tc-fix-id',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the second request is rejected',
      task: 'This code gets the tool call, runs the tool, and asks again — but the second `ai.chat` throws an "invalid_request" error. Fix it so `weatherAnswer()` returns the model’s final answer.',
      expected: 'weatherAnswer() returns "It is 31°C and sunny in Pune right now."',
      starter: `const tools = [{ name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } }];

async function weatherAnswer() {
  const messages = [{ role: 'user', content: 'What is the weather in Pune?' }];
  const first = await ai.chat({ messages, tools });
  const result = { city: 'Pune', temp_c: 31, condition: 'sunny' };
  messages.push({ role: 'tool', content: JSON.stringify(result) });
  const second = await ai.chat({ messages, tools });
  return second.content;
}

console.log(await weatherAnswer());
`,
      checkCode: `if (typeof weatherAnswer !== 'function') ai.check('defines weatherAnswer()', false, 'Keep the function name.');
else {
  let out; try { out = await weatherAnswer(); } catch (e) { out = 'Error: ' + e.message; }
  ai.checkEqual('returns the final answer', out, 'It is 31°C and sunny in Pune right now.');
}`,
      hints: ['Read the error message: what does a tool result need?', 'The tool result must reference the call’s id — and the assistant message containing that call must come first.'],
      solution: {
        explanation: 'Two things were missing: the assistant message that contains the tool call, and the tool_call_id linking the result to it.',
        code: `const tools = [{ name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } }];

async function weatherAnswer() {
  const messages = [{ role: 'user', content: 'What is the weather in Pune?' }];
  const first = await ai.chat({ messages, tools });
  const call = first.tool_calls[0];
  const result = { city: call.arguments.city, temp_c: 31, condition: 'sunny' };
  messages.push(ai.toMessage(first));
  messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
  const second = await ai.chat({ messages, tools });
  return second.content;
}

console.log(await weatherAnswer());
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does the model return when it wants to use a tool?',
      options: [
        { text: 'A structured tool call: tool name, arguments and an ID', correct: true, explain: 'Your code then runs it.' },
        { text: 'The tool’s result', explain: 'It can’t produce the result; it has never run the tool.' },
        { text: 'An HTTP request to the tool’s server', explain: 'The model makes no network requests.' },
      ],
    },
    {
      question: 'The model asks to call `refund_order` for ₹50,000. What should happen?',
      options: [
        { text: 'Run it — the model asked', explain: 'The model chooses; your code must permit.' },
        { text: 'Your code checks permissions and limits first (and may require human approval)', correct: true, explain: 'Side-effecting actions need checks in code.' },
        { text: 'Ask the model if it is sure', explain: 'That is not a control.' },
      ],
    },
    {
      question: 'A tool throws an exception. What is the best response?',
      options: [
        { text: 'Crash the request', explain: 'The user gets nothing.' },
        { text: 'Return { "error": … } as the tool result so the model can react', correct: true, explain: 'The model can apologise, retry or ask for input.' },
        { text: 'Return an empty string', explain: 'The model may then invent a result.' },
      ],
    },
    {
      question: 'Why does the tool description matter so much?',
      options: [
        { text: 'The model reads it to decide when to call the tool and how to fill its arguments', correct: true, explain: 'It is part of the prompt.' },
        { text: 'It is shown to the user', explain: 'Users usually never see it.' },
        { text: 'It controls the tool’s performance', explain: 'It only affects the model’s decisions.' },
      ],
    },
  ],

  checks: [
    {
      id: 'with-without',
      compute: async () => {
        const { llm } = await setup();
        const a = llm.chatSync({ messages: [{ role: 'user', content: WEATHER_Q }] });
        const b = llm.chatSync({ messages: [{ role: 'user', content: WEATHER_Q }], tools: [TOOLS.get_weather] });
        return [/don't have access/.test(a.content), b.finish_reason, b.tool_calls[0].name, b.tool_calls[0].arguments];
      },
      expected: [true, 'tool_calls', 'get_weather', { city: 'Pune' }],
    },
    {
      id: 'weather-run',
      compute: async () => {
        const { llm } = await setup();
        const r = traceAgentRun({ llm, messages: [{ role: 'user', content: WEATHER_Q }], tools: [TOOLS.get_weather], executors: createExecutors() });
        return [r.result.usage.calls, r.result.usage.input_tokens + r.result.usage.output_tokens, r.result.final];
      },
      expected: [2, 173, 'It is 31°C and sunny in Pune right now.'],
    },
    {
      id: 'def-tokens',
      compute: async () => {
        const { tk } = await setup();
        return [tk.count(JSON.stringify([TOOLS.get_weather])), tk.count(JSON.stringify(Object.values(TOOLS)))];
      },
      expected: [36, 280],
    },
  ],
};
