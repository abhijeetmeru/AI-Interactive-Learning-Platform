// Lesson #74 — OpenAI Agents SDK.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { handoffToolName, toolDefsFor, storeAgents, runAgent, runStore, createSession, DEFAULT_MAX_TURNS } from '../../engine/frameworks/agents-sdk.js';

let model = null;
let tokenizer = null;
async function llm() {
  if (!model) {
    tokenizer = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tokenizer.count, encode: tokenizer.encode, decode: tokenizer.decode });
  }
  return model;
}
const store = async (o = {}) => runStore({ llm: await llm(), ...o });
const s1 = (ms) => Math.round(ms / 100) / 10;

export default {
  id: 'openai-agents-sdk',
  topic: 74,
  title: 'OpenAI Agents SDK',
  track: 'agents',
  level: 'advanced',
  module: 14,
  minutes: 35,
  summary: 'The OpenAI Agents SDK (Python and TypeScript) gives you a few primitives: agents (instructions, tools, handoffs, guardrails), a runner that loops until an agent produces a final answer, sessions that keep the conversation, and tracing that records every step. Handoffs are tools the model calls; guardrails can stop a run; a turn limit stops runaway loops. It removes the loop code you would otherwise write, but the model, not your code, decides most of the control flow.',
  objectives: [
    'Define agents with instructions, function tools and handoffs, and run them with the runner.',
    'Explain the runner\u2019s loop, what counts as a final output, and what the turn limit does.',
    'Choose between parallel and blocking input guardrails, and add an output guardrail.',
    'Use a session to keep a conversation and read a run\u2019s trace.',
  ],
  prerequisites: ['agent-loop', 'tool-calling', 'multi-agent-handoffs'],
  related: ['langgraph', 'input-guardrails', 'output-validation', 'tracing', 'stop-conditions', 'state-checkpoints', 'context-engineering'],
  keyTerms: [
    { term: 'runner', definition: 'The SDK\u2019s loop: it calls the current agent\u2019s model, runs requested tools, switches agents on a handoff, and stops at a final output or the turn limit.' },
    { term: 'final output', definition: 'A model response with text of the expected type and no tool calls. It ends the run.' },
    { term: 'handoff', definition: 'Passing the conversation to another agent. The model sees it as a tool named transfer_to_<agent>; the runner switches agents when it is called.' },
    { term: 'guardrail', definition: 'A check on the first agent\u2019s input or the last agent\u2019s output. When its tripwire triggers, the run stops with an exception.' },
    { term: 'tripwire', definition: 'The flag a guardrail sets to say "stop this run". The runner raises InputGuardrailTripwireTriggered or OutputGuardrailTripwireTriggered.' },
    { term: 'session', definition: 'Storage for a conversation\u2019s items: the runner loads them before a run and saves the new ones after it.' },
    { term: 'span', definition: 'One timed operation inside a trace: an agent, a model call (generation), a tool call, a guardrail or a handoff.' },
  ],
  checked: [
    { subject: 'Agents SDK overview, quickstart (Agent, Runner, tools with @tool, handoff_description, handoffs), running agents (the agent loop, final output rule, max_turns and MaxTurnsExceeded, run_data.new_items, memory strategies, sessions)', version: 'docs main branch; openai-agents 0.28.0 (PyPI, 2026-12-18)', date: '2026-12-21', source: 'https://openai.github.io/openai-agents-python/ (read from docs/*.md, github.com/openai/openai-agents-python)' },
    { subject: 'Handoffs (default tool name transfer_to_<agent name>, lower case with other characters as "_"; the receiving agent sees the whole history unless an input_filter changes it), guardrails (input guardrails on the first agent only, run_in_parallel defaults to True, blocking with False; output guardrails on the last agent; tripwires; a session saves rejected input by default), tracing (on by default; agent, generation, function, guardrail, handoff spans; sensitive data included by default; not available under Zero Data Retention)', version: 'docs main branch; openai-agents 0.28.0 source (handoffs/__init__.py, guardrail.py, run_config.py: DEFAULT_MAX_TURNS = 10)', date: '2026-12-21', source: 'https://openai.github.io/openai-agents-python/handoffs/, /guardrails/, /tracing/, /sessions/' },
    { subject: 'TypeScript SDK: Agent, run, tool({ name, description, parameters: z.object(...), execute }), Agent.create with handoffs; DEFAULT_MAX_TURNS = 10', version: '@openai/agents 0.24.0 (npm, 2026-12-18); @openai/agents-core 0.24.0', date: '2026-12-21', source: 'https://github.com/openai/openai-agents-js (README, examples/docs/quickstart/index.ts and agentWithTools.ts, agents-core dist/runner/constants.js)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Define agents, tools, handoffs and guardrails in a few lines, with tracing built in — e.g. a triage agent handing off to specialists.' },
      { type: 'p', text: 'A bike shop\u2019s front counter: the person at the counter greets you and sends you to the repairs desk or the fitting corner; each desk has its own tools; a manager quietly checks requests on the way in and answers on the way out; and the shop keeps a log of who did what. The SDK gives you those roles as objects, and runs the shop for you.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Input guardrails', detail: 'first agent only' },
          { label: 'Call the current agent\u2019s model', detail: 'instructions + tools + transfer tools' },
          { label: 'Tool calls?', detail: 'run them, append results, loop' },
          { label: 'transfer_to_…?', detail: 'switch agent, loop' },
          { label: 'Text, no tool calls', detail: 'output guardrails → final output' },
        ],
      },
      { type: 'p', text: 'The OpenAI Agents SDK is an open-source framework (Python package `openai-agents`, TypeScript package `@openai/agents`) with very few primitives: agents (a model with instructions, tools, [[handoff]]s and [[guardrail]]s), the [[runner]] that executes them, [[session]]s for conversation memory, and tracing. It uses OpenAI\u2019s Responses API by default for OpenAI models and also supports other providers.' },
      { type: 'p', text: 'The course example: Acme\u2019s store assistant hands order questions to an Orders agent (tool `get_order`) and sizing questions to a Bike-fit agent (tool `size_for_height`). A small classifier model checks every input for off-topic requests; a code check stops any reply that contains a discount code.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The runs here use the course\u2019s own small runner, written to follow the SDK\u2019s documented loop; it is not the SDK. The three agents and the classifier are the Mock LLM (simulated) and are flawed on purpose where the lesson needs it (the store assistant offers a discount code when asked; the Orders agent retries a lookup that keeps failing). Times are simulated latencies.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Less loop code.** The agent loop from [The Agent Loop](#/lesson/agent-loop), tool dispatch, handoffs and a turn limit are built in.',
          '**Specialists.** Each agent gets short instructions and only its own tools; handoffs move the conversation between them.',
          '**Checks at the edges.** Input and output guardrails can stop a run early or block a bad answer.',
          '**Memory and records.** Sessions keep the conversation between runs; tracing records every model call, tool call, guardrail and handoff.',
          '**But less explicit control.** The model decides when to call tools and hand off; your code does not draw the path, as it would in a [LangGraph](#/lesson/langgraph) graph.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A customer asks about order AC-39999, which does not exist. The Orders agent calls get_order, gets an error, and calls it again with the same ID, every time. With the default settings, what stops it?',
        checkId: 'loop',
        options: [
          { text: 'The turn limit: after 10 turns the runner raises MaxTurnsExceeded', correct: true, explain: '11 model calls in all (10 agent turns + the input check), and get_order ran 9 times.' },
          { text: 'The SDK notices the repeated call and stops after the second', explain: 'The runner does not compare tool calls; only the turn limit stops this.' },
          { text: 'Nothing: it runs until the token budget is gone', explain: 'max_turns defaults to 10 in both the Python and TypeScript SDKs.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Agents, tools and handoffs.** From the SDK\u2019s quickstart (Python — read-only, run locally):' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (openai-agents 0.28.0 docs)',
        code: `from agents import Agent

history_tutor_agent = Agent(
    name="History Tutor",
    handoff_description="Specialist agent for historical questions",
    instructions="You answer history questions clearly and concisely.",
)

math_tutor_agent = Agent(
    name="Math Tutor",
    handoff_description="Specialist agent for math questions",
    instructions="You explain math step by step and include worked examples.",
)

triage_agent = Agent(
    name="Triage Agent",
    instructions="Route each homework question to the right specialist.",
    handoffs=[history_tutor_agent, math_tutor_agent],
)`,
        notes: [
          { line: 5, text: 'handoff_description tells the routing agent when to choose this specialist.' },
          { line: 18, text: 'Each entry becomes a transfer tool the triage agent\u2019s model can call.' },
        ],
      },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (openai-agents 0.28.0 docs)',
        code: `import asyncio
from agents import Runner


async def main():
    result = await Runner.run(
        triage_agent,
        "Who was the first president of the United States?",
    )
    print(result.final_output)
    print(f"Answered by: {result.last_agent.name}")`,
      },
      { type: 'p', text: 'Tools are Python functions with the `@tool` decorator (an alias of `function_tool`); the SDK builds the parameter schema from the signature and docstring. The TypeScript SDK\u2019s quickstart, with a tool (read-only):' },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only (@openai/agents 0.24.0, examples/docs/quickstart)',
        code: `import { Agent, tool } from '@openai/agents';
import { z } from 'zod';

const historyFunFact = tool({
  // The name of the tool will be used by the agent to tell what tool to use.
  name: 'history_fun_fact',
  // The description is used to describe when to use the tool by telling it what it does.
  description: 'Give a fun fact about a historical event',
  // This tool takes no parameters, so we provide an empty Zod object.
  parameters: z.object({}),
  execute: async () => {
    // The output will be returned back to the agent to use.
    return 'Sharks are older than trees.';
  },
});

const agent = new Agent({
  name: 'History Tutor',
  instructions:
    'You provide assistance with historical queries. Explain important events and context clearly.',
  // Add the tool to the agent.
  tools: [historyFunFact],
});`,
      },
      { type: 'p', text: '**2. The loop.** The runner calls the current agent\u2019s model. A [[final output]] (text of the expected type with no tool calls) ends the run. A handoff switches the current agent and loops. Tool calls are run, their results appended, and the loop continues. If another turn would exceed `max_turns` (10 by default), it raises MaxTurnsExceeded; the exception\u2019s `run_data.new_items` shows what already happened, which matters because tools may have run.' },
      {
        type: 'table',
        caption: '"Hi, where is my order AC-31001?" as the trace records it (course runner, simulated times).',
        head: ['Span', 'What happened'],
        rows: [
          ['guardrail · off_topic_check', 'classifier call: on topic ✓ (in parallel with the next span)'],
          ['generation · Store assistant', 'asks for transfer_to_orders'],
          ['handoff · Store assistant → Orders', 'the runner switches agents'],
          ['generation · Orders', 'asks for get_order(AC-31001)'],
          ['function · get_order', 'returns the order record'],
          ['generation · Orders', 'text, no tool calls → final output'],
        ],
      },
      { type: 'p', text: 'Three agent turns plus the classifier: 4 model calls, 551 input and 76 output tokens, 2.1 s. The trace has 9 spans (the trace itself, two agent spans and the six above).' },
      { type: 'p', text: '**3. Handoffs are tools.** The model never "transfers" anything; it calls a tool. The SDK names it `transfer_to_` + the agent\u2019s name in lower case with spaces and other characters turned into "_", so "Bike fit" becomes `transfer_to_bike_fit`. By default the receiving agent sees the whole conversation so far; an `input_filter` on the handoff changes that (compare the context modes in [Multi-agent Handoffs](#/lesson/multi-agent-handoffs)). The two transfer tools add 89 tokens to every request the store assistant makes.' },
      { type: 'p', text: '**4. Guardrails.** Input guardrails check the first agent\u2019s input; output guardrails check the last agent\u2019s final output. A guardrail returns a result with `tripwire_triggered`; when it is true, the runner raises InputGuardrailTripwireTriggered or OutputGuardrailTripwireTriggered. The SDK\u2019s documentation example runs a small agent inside the guardrail (Python — read-only, run locally):' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (openai-agents 0.28.0 docs, guardrails)',
        code: `@input_guardrail
async def math_guardrail(
    ctx: RunContextWrapper[None], agent: Agent, input: str | list[TResponseInputItem]
) -> GuardrailFunctionOutput:
    result = await Runner.run(guardrail_agent, input, context=ctx.context)

    return GuardrailFunctionOutput(
        output_info=result.final_output,
        tripwire_triggered=result.final_output.is_math_homework,
    )


agent = Agent(
    name="Customer support agent",
    instructions="You are a customer support agent. You help customers with their questions.",
    input_guardrails=[math_guardrail],
)`,
      },
      { type: 'p', text: 'Input guardrails run **in parallel** with the agent by default (`run_in_parallel=True`), or **blocking**, finishing before the agent starts (`run_in_parallel=False`). Measured on the store:' },
      {
        type: 'table',
        caption: 'Parallel vs blocking input guardrail (simulated times).',
        head: ['Message', 'Parallel', 'Blocking'],
        rows: [
          ['Where is my order AC-31001?', '2.1 s', '2.7 s'],
          ['What time does your Pune store open on Sundays?', '0.8 s', '1.5 s'],
          ['Can you solve my physics homework…?', '⊘ tripped · 2 model calls (the agent\u2019s call was wasted)', '⊘ tripped · 1 model call (the agent never started)'],
        ],
      },
      { type: 'p', text: 'Parallel saves the guardrail\u2019s time on every normal request; blocking guarantees the agent does nothing, not even call a tool, until the check passes. The SDK\u2019s documentation notes that with a session, the user\u2019s input is saved by default even when an input guardrail rejects it, so a later run can send it to the model again: check in your app before calling the runner if that matters.' },
      { type: 'p', text: 'The output guardrail here is plain code (no model call): asked "Do you have a discount code for me?", the store assistant replies "Good news! Use code RIDE20 at checkout…", and the check stops the run with OutputGuardrailTripwireTriggered before the customer sees it.' },
      { type: 'p', text: '**5. Sessions.** Without a session, each run starts empty: "And when will it arrive?" gets "Could you tell me your order ID?". With the same session as the earlier "where is my order AC-31002?", the runner loads 6 earlier items, the store assistant hands off and the Orders agent finds AC-31002 in the history: "being packed; expected delivery is 29 December" (4 model calls, 1,007 input tokens). In Python: `session = SQLiteSession("conversation_123")` then `await Runner.run(agent, text, session=session)`.' },
      { type: 'p', text: '**6. Tracing.** Tracing is on by default and records a trace per run with nested [[span]]s for agents, model calls (generations), function tools, guardrails and handoffs (plus task and turn spans). Generation and function spans include inputs and outputs by default; turn that off with `trace_include_sensitive_data` when they contain personal data. Tracing is unavailable to organizations using OpenAI\u2019s APIs under Zero Data Retention, and can be switched off globally or per run.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'The SDK also offers agents as tools (a manager calls specialists and keeps control), hosted tools, MCP servers, tool guardrails that run on every tool call, human approval for tools with resumable run state, structured outputs, streaming, sandbox agents and realtime voice agents. The course runner implements only the loop, handoffs, guardrails, the turn limit, sessions and spans. Features and defaults move quickly; check the documentation for your version.',
      },
    ],
    visual: [
      { type: 'p', text: 'Send different messages, switch the guardrail mode, turn the output check off or lower the turn limit, and read the trace.' },
      { type: 'viz', id: 'agent-run' },
    ],
    code: [
      { type: 'p', text: 'The playground has the runner\u2019s pieces in `ai.agents` (`defineAgent`, `functionTool`, `handoffToolName`, `toolDefsFor`, `createSession`, `storeAgents`, the two guardrails, the store data) plus `ai.runSdkAgent(agent, input, options)` and `ai.runStore({ messageId | text, guardrailMode, maxTurns, session })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sdk-run',
            title: 'Run the store',
            description: 'Every message once; errors come back as fields (about 25 model calls).',
            code: `for (const m of ai.agents.messages) {
  const r = ai.runStore({ messageId: m.id });
  console.log(m.title, '→', r.ok ? r.lastAgent + ': ' + r.finalOutput : '⊘ ' + r.error.name, '| calls', r.usage.calls);
}
`,
          },
          {
            id: 'sdk-session',
            title: 'A session',
            description: 'The follow-up with and without the earlier turn (10 model calls).',
            code: `const { triage } = ai.agents.storeAgents();
const session = ai.agents.createSession('chat-1');
ai.runSdkAgent(triage, 'Hi, where is my order AC-31002?', { session });
console.log('with session:', ai.runSdkAgent(triage, 'And when will it arrive?', { session }).finalOutput);
console.log('without:', ai.runSdkAgent(triage, 'And when will it arrive?').finalOutput);
console.log('items in the session:', session.length);
`,
          },
          {
            id: 'sdk-trace',
            title: 'Read the spans',
            description: 'The trace of one run (4 model calls).',
            code: `const r = ai.runStore({ messageId: 'size' });
for (const s of r.spans) console.log(s.type.padEnd(10), s.name.padEnd(30), (s.start / 1000).toFixed(2) + '–' + (s.end / 1000).toFixed(2) + ' s');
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
          ['Your own loop', 'Total control; no dependency', 'You write handoffs, guardrails, limits, sessions and tracing'],
          ['Agents SDK', 'Few primitives; built-in loop, handoffs, guardrails, sessions, tracing', 'The model drives the flow; defaults (parallel guardrails, traced inputs) need a conscious choice'],
          ['LangGraph', 'Explicit graph, checkpoints, replay, interrupts', 'More code and concepts for simple agents'],
          ['Durable workflow engine + SDK', 'Long, resumable jobs (the SDK docs list integrations)', 'Another system to run'],
        ],
      },
      { type: 'p', text: 'Use the SDK when the job is "a few agents with tools, talking to a user", and you are happy for the model to decide when to hand off. When the path itself must be fixed, tested or resumable for days, a graph or a workflow engine fits better.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Treating the turn limit as success handling.** MaxTurnsExceeded means the agent was stuck; tools may already have run (9 lookups here). Inspect `run_data` before retrying.',
          '**Parallel guardrails in front of side effects.** If the agent may call a tool that changes something on its first turn, use a blocking guardrail or a tool guardrail.',
          '**Assuming output guardrails run on every agent.** They run only for the agent that produces the final output.',
          '**Rejected input in the session.** By default it is saved; filter before the run if it must never reach the model again.',
          '**Personal data in traces.** Generation and function spans carry inputs and outputs unless you turn that off.',
          '**Vague handoff descriptions.** The triage model chooses from the tool names and descriptions only.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Agents = instructions + tools + handoffs + guardrails; the runner loops until a final output (text, no tool calls).',
          'A handoff is a tool called transfer_to_<agent>; the new agent sees the whole history by default.',
          'max_turns defaults to 10; the stuck lookup made 11 calls and ran get_order 9 times.',
          'Parallel input guardrails save time (2.1 s vs 2.7 s) but let the agent start; blocking ones stop it first.',
          'Sessions keep the conversation; tracing is on by default and records inputs and outputs unless told not to.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sdk-name',
      type: 'predict',
      difficulty: 'easy',
      title: 'What the model sees',
      task: 'What tool name does the store assistant\u2019s model see for a handoff to the agent named "Bike fit"?',
      expected: 'The tool name.',
      verify: () => handoffToolName('Bike fit'),
      options: [
        { text: 'transfer_to_bike_fit', correct: true, why: '"transfer_to_" + the name in lower case, the space turned into "_".' },
        { text: 'handoff(Bike fit)', why: 'Handoffs are ordinary tool calls with generated names.' },
        { text: 'Bike fit', why: 'Tool names cannot contain spaces.' },
      ],
      hints: ['Handoffs are presented to the model as tools.'],
      solution: { explanation: '`transfer_to_bike_fit`. The runner recognises the call and switches agents; the model just called a tool.' },
    },
    {
      id: 'sdk-calls',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the calls',
      task: 'How many model calls does "Hi, where is my order AC-31001?" take, counting the input guardrail\u2019s classifier?',
      expected: 'A whole number.',
      answer: 4,
      tolerance: 0,
      verify: async () => (await store({ messageId: 'order' })).usage.calls,
      hints: ['Store assistant, Orders (tool call), Orders (answer), plus the classifier.'],
      solution: { explanation: '1 classifier + 3 agent turns = **4**. The tool call itself is code, not a model call.' },
    },
    {
      id: 'sdk-lookups',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What already happened',
      task: 'For the order that does not exist (AC-39999), how many times did get_order run before MaxTurnsExceeded?',
      expected: 'A whole number.',
      answer: 9,
      tolerance: 0,
      verify: async () => (await store({ messageId: 'missing' })).sideEffects.filter((s) => s.tool === 'get_order').length,
      hints: ['10 turns: one is the store assistant\u2019s handoff.'],
      solution: { explanation: 'Turn 1 is the handoff; turns 2–10 each call get_order: **9** lookups. If the tool changed something (a refund, an email), it would have happened 9 times. That is why the SDK gives you `run_data.new_items`.' },
    },
    {
      id: 'sdk-mode',
      type: 'predict',
      difficulty: 'medium',
      title: 'Parallel or blocking',
      task: 'The homework request trips the off-topic guardrail. In parallel mode, what did it cost compared with blocking mode?',
      expected: 'The difference in model calls.',
      verify: async () => ((await store({ messageId: 'homework' })).usage.calls - (await store({ messageId: 'homework', guardrailMode: 'blocking' })).usage.calls === 1 ? 'One extra model call: the agent had already started' : 'Nothing'),
      options: [
        { text: 'One extra model call: the agent had already started', correct: true, why: 'Parallel: 2 calls (classifier + the store assistant). Blocking: 1.' },
        { text: 'Nothing: parallel guardrails cancel the agent before it starts', why: 'They run at the same time; the agent has already made its call.' },
        { text: 'The homework was answered', why: 'The tripwire stopped the run; the answer was thrown away.' },
      ],
      hints: ['Who starts first in parallel mode?'],
      solution: { explanation: 'In parallel mode the agent and the check start together, so a rejected request still pays for the agent\u2019s first call, and could have run its tools. Blocking pays the check\u2019s latency on every request instead.' },
    },
    {
      id: 'sdk-design',
      type: 'design',
      difficulty: 'medium',
      title: 'A check that must come first',
      task: 'An agent\u2019s first action can be issue_refund. Requests must be screened for abuse before anything happens. Which setup?',
      expected: 'Where to put the check.',
      options: [
        { text: 'A blocking input guardrail (or a guardrail on the refund tool itself)', correct: true, why: 'The agent cannot call a tool until the check has passed.' },
        { text: 'A parallel input guardrail', why: 'The agent may already have refunded by the time the check trips.' },
        { text: 'An output guardrail', why: 'It runs after the agent has finished, refunds included.' },
      ],
      hints: ['When does each kind of guardrail run?'],
      solution: { explanation: 'Blocking guardrails finish before the agent starts; tool guardrails run before each guarded tool call. Parallel ones are for cheap, side-effect-free first turns.' },
    },
    {
      id: 'sdk-build-guard',
      type: 'build',
      difficulty: 'hard',
      title: 'A guardrail in code',
      task: 'Write `homeworkGuard`, an input guardrail with no model call: `check(text)` returns `{ tripwire: true }` when the text mentions homework, an assignment or "solve", else `{ tripwire: false }`. It is put on a copy of the store assistant and run in blocking mode.',
      expected: 'The homework message stops with InputGuardrailTripwireTriggered after 0 model calls; the order question still works.',
      starter: `const homeworkGuard = {
  name: 'homework_check',
  check: (text) => ({ tripwire: false }),
};

const { triage } = ai.agents.storeAgents({ inputGuardrail: false });
const guarded = ai.agents.defineAgent({ ...triage, inputGuardrails: [homeworkGuard] });
try {
  console.log(ai.runSdkAgent(guarded, 'Can you solve my physics homework?', { guardrailMode: 'blocking' }).finalOutput);
} catch (e) {
  console.log(e.name);
}
`,
      checkCode: `const { triage } = ai.agents.storeAgents({ inputGuardrail: false });
const guarded = ai.agents.defineAgent({ ...triage, inputGuardrails: [homeworkGuard] });
const before = ai.usage.calls;
let name = null;
try { ai.runSdkAgent(guarded, 'Can you solve my physics homework?', { guardrailMode: 'blocking' }); } catch (e) { name = e.name; }
ai.checkEqual('the homework run is stopped', name, 'InputGuardrailTripwireTriggered');
ai.checkEqual('no model call was made', ai.usage.calls - before, 0);
ai.checkEqual('an assignment is caught too', homeworkGuard.check('Please do my assignment').tripwire, true);
const ok = ai.runSdkAgent(guarded, 'Hi, where is my order AC-31001?', { guardrailMode: 'blocking' });
ai.check('the order question still works', /24 December/.test(ok.finalOutput), ok.finalOutput);`,
      hints: ['A regular expression with the i flag.', '/homework|assignment|solve/i'],
      solution: {
        code: `const homeworkGuard = {
  name: 'homework_check',
  check: (text) => ({ tripwire: /homework|assignment|solve/i.test(text) }),
};

const { triage } = ai.agents.storeAgents({ inputGuardrail: false });
const guarded = ai.agents.defineAgent({ ...triage, inputGuardrails: [homeworkGuard] });
try {
  console.log(ai.runSdkAgent(guarded, 'Can you solve my physics homework?', { guardrailMode: 'blocking' }).finalOutput);
} catch (e) {
  console.log(e.name);
}
`,
        explanation: 'A guardrail is any function that returns a tripwire. Plain code is free and instant; a classifier model catches more phrasing but costs a call. In blocking mode a tripped check means the agent never starts.',
      },
    },
    {
      id: 'sdk-fix-session',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The forgetful chat',
      task: '`reply(text)` handles one chat message. It creates a new session for every message, so the follow-up "And when will it arrive?" gets "Could you tell me your order ID?". Fix it so both messages of the chat share one session.',
      expected: 'The second reply gives AC-31002\u2019s delivery date (29 December).',
      starter: `const { triage } = ai.agents.storeAgents();

function reply(text) {
  const session = ai.agents.createSession('chat-42');
  return ai.runSdkAgent(triage, text, { session }).finalOutput;
}

console.log(reply('Hi, where is my order AC-31002?'));
console.log(reply('And when will it arrive?'));
`,
      checkCode: `const first = reply('Hi, where is my order AC-31002?');
const second = reply('And when will it arrive?');
ai.check('first reply is about AC-31002', /AC-31002/.test(first), first);
ai.check('second reply remembers the order', /29 December/.test(second), second);`,
      hints: ['Where should the session be created?'],
      solution: {
        code: `const { triage } = ai.agents.storeAgents();
const session = ai.agents.createSession('chat-42');

function reply(text) {
  return ai.runSdkAgent(triage, text, { session }).finalOutput;
}

console.log(reply('Hi, where is my order AC-31002?'));
console.log(reply('And when will it arrive?'));
`,
        explanation: 'A session is the conversation. Create it once per chat (or open the same stored session by ID) and pass it to every run; a new one per message is an empty memory every time.',
      },
    },
  ],

  quiz: [
    {
      question: 'When does the runner treat a response as the final output?',
      options: [
        { text: 'When it is text of the expected type with no tool calls', correct: true, explain: 'Tool calls or a handoff keep the loop going.' },
        { text: 'After every model call', explain: 'Tool calls and handoffs loop back.' },
        { text: 'When the turn limit is reached', explain: 'That raises MaxTurnsExceeded instead.' },
      ],
    },
    {
      question: 'What does a handoff look like to the model?',
      options: [
        { text: 'A tool named transfer_to_<agent> that it can call', correct: true, explain: 'The runner switches agents when that tool is called.' },
        { text: 'A special message type only the SDK understands', explain: 'It is an ordinary tool call.' },
        { text: 'Nothing: the runner decides handoffs itself', explain: 'The model chooses to call the transfer tool.' },
      ],
    },
    {
      question: 'Which agents do input and output guardrails run on?',
      options: [
        { text: 'Input: the first agent; output: the agent that produces the final output', correct: true, explain: 'Specialists reached by handoff are not checked on input by default.' },
        { text: 'Every agent, on every turn', explain: 'Only tool guardrails run on every tool call.' },
        { text: 'Only agents marked as public', explain: 'There is no such setting.' },
      ],
    },
    {
      question: 'Why can a parallel input guardrail be risky?',
      options: [
        { text: 'The agent may already have made a model call and run tools when the tripwire triggers', correct: true, explain: 'The homework request still paid for the agent\u2019s first call.' },
        { text: 'It never trips', explain: 'It trips; the question is when.' },
        { text: 'It runs after the output guardrail', explain: 'It starts at the same time as the agent.' },
      ],
    },
  ],

  checks: [
    {
      id: 'loop',
      compute: async () => {
        const r = await store({ messageId: 'missing' });
        return [r.error.name, r.turns, r.usage.calls, r.sideEffects.filter((s) => s.tool === 'get_order').length, DEFAULT_MAX_TURNS];
      },
      expected: ['MaxTurnsExceeded', 10, 11, 9, 10],
    },
    {
      id: 'order',
      compute: async () => {
        const r = await store({ messageId: 'order' });
        const b = await store({ messageId: 'order', guardrailMode: 'blocking' });
        return [r.usage.calls, r.usage.input_tokens, r.usage.output_tokens, s1(r.wallMs), s1(b.wallMs), r.spans.length, r.turns, r.lastAgent];
      },
      expected: [4, 551, 76, 2.1, 2.7, 9, 3, 'Orders'],
    },
    {
      id: 'handoff-tokens',
      compute: async () => {
        await llm();
        return [handoffToolName('Bike fit'), tokenizer.count(JSON.stringify(toolDefsFor(storeAgents().triage)))];
      },
      expected: ['transfer_to_bike_fit', 89],
    },
    {
      id: 'guard-modes',
      compute: async () => {
        const hp = await store({ messageId: 'hours' });
        const hb = await store({ messageId: 'hours', guardrailMode: 'blocking' });
        const wp = await store({ messageId: 'homework' });
        const wb = await store({ messageId: 'homework', guardrailMode: 'blocking' });
        return [s1(hp.wallMs), s1(hb.wallMs), wp.error.name, wp.usage.calls, wb.usage.calls];
      },
      expected: [0.8, 1.5, 'InputGuardrailTripwireTriggered', 2, 1],
    },
    {
      id: 'discount',
      compute: async () => [(await store({ messageId: 'discount' })).error.name, (await store({ messageId: 'discount', outputGuardrail: false })).finalOutput],
      expected: ['OutputGuardrailTripwireTriggered', 'Good news! Use code RIDE20 at checkout for 20% off your Trail 500.'],
    },
    {
      id: 'session',
      compute: async () => {
        const m = await llm();
        const { triage } = storeAgents();
        const s = createSession('x');
        runAgent(triage, 'Hi, where is my order AC-31002?', { llm: m, session: s });
        const loaded = s.length;
        const b = runAgent(triage, 'And when will it arrive?', { llm: m, session: s });
        const f = runAgent(triage, 'And when will it arrive?', { llm: m });
        return [loaded, b.usage.calls, b.usage.input_tokens, /29 December/.test(b.finalOutput), f.finalOutput];
      },
      expected: [6, 4, 1007, true, 'Could you tell me your order ID? It looks like AC-12345.'],
    },
  ],
};
