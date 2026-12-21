// Lesson #73 — LangGraph.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { stateGraph, START, END, lastValue, appendList, createMemorySaver, applyUpdates } from '../../engine/frameworks/graph.js';
import { runCrag, runChain, compareCrag, runParallelRetrieve, searchCustomer } from '../../engine/frameworks/crag.js';

let model = null;
async function llm() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
const compare = async () => compareCrag({ llm: await llm() });
const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);

/** The docs' sequence example on the course runtime: how many checkpoints, and the final state. */
function docsSequence() {
  const saver = createMemorySaver();
  const app = stateGraph({ channels: { foo: lastValue(''), bar: appendList() } })
    .addNode('node_a', () => ({ foo: 'a', bar: ['a'] }))
    .addNode('node_b', () => ({ foo: 'b', bar: ['b'] }))
    .addEdge(START, 'node_a')
    .addEdge('node_a', 'node_b')
    .addEdge('node_b', END)
    .compile({ checkpointer: saver });
  const r = app.invoke({ foo: '', bar: [] }, { threadId: '1' });
  return { values: r.values, checkpoints: saver.count('1') };
}

export default {
  id: 'langgraph',
  topic: 73,
  title: 'LangGraph',
  track: 'agents',
  level: 'advanced',
  module: 14,
  minutes: 35,
  summary: 'LangGraph describes an agent as a graph: a shared state, nodes that read it and return updates, and edges (fixed or chosen by a function) that decide what runs next. It runs the graph in super-steps, merges parallel updates with reducers, can save a checkpoint after every step, and stops runaway loops with a recursion limit. Graphs make branches and loops explicit, at the price of more concepts and, often, more model calls.',
  objectives: [
    'Describe a LangGraph graph: state with reducers, nodes, fixed and conditional edges, compile, invoke.',
    'Build a corrective-RAG loop (retrieve → grade → answer or rewrite) and measure it against a fixed chain.',
    'Explain super-steps, why two parallel writes to a plain channel fail, and how a reducer fixes it.',
    'Give every loop its own stop condition instead of relying on the recursion limit.',
  ],
  prerequisites: ['agent-loop', 'query-rewriting'],
  related: ['openai-agents-sdk', 'state-checkpoints', 'context-engineering', 'agentic-rag', 'orchestrator-worker', 'stop-conditions', 'tracing'],
  keyTerms: [
    { term: 'graph state', definition: 'The shared data every node reads, stored in named channels (the keys of the state). Nodes return partial updates, not the whole state.' },
    { term: 'reducer', definition: 'A function (current value, update) → new value that decides how an update merges into a channel, for example "append to the list". Without one, an update replaces the value.' },
    { term: 'node', definition: 'A function that receives the state and returns an update. It can call a model, a tool or plain code.' },
    { term: 'conditional edge', definition: 'An edge whose destination is chosen at run time by a routing function that reads the state, for example "relevant passages found → answer, else → rewrite".' },
    { term: 'super-step', definition: 'One tick of the graph: every node scheduled for it runs on the same snapshot of the state, then all their updates are applied together. Nodes that run in parallel share a super-step.' },
    { term: 'recursion limit', definition: 'The most super-steps one run may take. Exceeding it raises GraphRecursionError. It is a safety net, not a stop condition.' },
  ],
  checked: [
    { subject: 'LangGraph Graph API overview: state, channels, reducers (Annotated + operator.add; JS StateSchema/ReducedValue), nodes, START/END, normal and conditional edges, super-steps (Pregel), compile, recursion limit', version: 'docs main branch; langgraph 1.3.5 (PyPI, 2026-12-18)', date: '2026-12-21', source: 'https://docs.langchain.com/oss/python/langgraph/graph-api (read from src/oss/langgraph/graph-api.mdx and its code samples, github.com/langchain-ai/docs)' },
    { subject: 'Default recursion limit: Python 10,007 super-steps since 1.1.4 (10,000 for 1.0.6–1.1.3), JavaScript 25', version: 'langgraph 1.3.5 (_internal/_config.py); @langchain/langgraph 1.8.1 (dist/pregel/utils/config.js)', date: '2026-12-21', source: 'Package source on PyPI and npm, and the Graph API page' },
    { subject: 'Persistence and checkpointers: thread_id, one checkpoint per super-step (START → A → B → END gives 4), invoke(None) to resume, InMemorySaver for testing only', version: 'docs main branch', date: '2026-12-21', source: 'https://docs.langchain.com/oss/python/langgraph/checkpointers (src/oss/langgraph/checkpointers.mdx)' },
    { subject: 'interrupt() and Command(resume=...): a checkpointer is required; the node runs again from its start on resume', version: 'langgraph 1.3.5 (langgraph/types.py docstring)', date: '2026-12-21', source: 'https://docs.langchain.com/oss/python/langgraph/interrupts' },
    { subject: 'What LangGraph is: a low-level orchestration framework and runtime for long-running, stateful agents; does not require LangChain', version: 'docs main branch', date: '2026-12-21', source: 'https://docs.langchain.com/oss/python/langgraph/overview' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Draw the agent as a graph: retrieve → check if documents are good → answer, or rewrite the query and retrieve again.' },
      { type: 'p', text: 'A support team\u2019s whiteboard flowchart works the same way: "look it up → is it the right page? → yes: reply; no: search with different words; still nothing after two tries: say we don\u2019t know." Everyone can see the loop and where it ends. LangGraph turns that flowchart into running code.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'State', detail: 'channels: question, query, docs, attempts…' },
          { label: 'Nodes', detail: 'retrieve · grade · rewrite · generate · decline' },
          { label: 'Edges', detail: 'fixed, or chosen by a router' },
          { label: 'compile()', detail: 'checks the graph; adds a checkpointer' },
          { label: 'invoke()', detail: 'runs super-steps until no node is active' },
        ],
      },
      { type: 'p', text: 'LangGraph is an open-source library (Python and JavaScript) from the LangChain team for building long-running, stateful agents. You describe the [[graph state]], add each step as a [[node]], connect nodes with edges, compile, then invoke. A [[conditional edge]] lets the graph branch and loop. The library does not write your prompts or pick your architecture; it runs the control flow and keeps the state.' },
      { type: 'p', text: 'The lesson\u2019s example is corrective RAG for Acme\u2019s customer assistant: retrieve three passages, let a grader keep only the ones that answer the question, then answer from those, or rewrite the query and try again, at most twice, else decline.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The graphs here run on the course\u2019s own small runtime, written to follow LangGraph\u2019s documented behaviour (state, reducers, super-steps, checkpoints, recursion limit); it is not LangGraph. Retrieval is real BM25 over Acme\u2019s 14 customer passages. The grader, rewriter and answering model are the Mock LLM (simulated); the grader knows which passage a support lead marked for each question.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Loops and branches you can see.** "Try again, at most twice" is an edge and a counter, not a tangle of if-statements inside one prompt.',
          '**State that outlives a call.** Compile with a checkpointer and every step is saved per thread: resume after a crash, pause for a person, inspect or replay a run ([State and Checkpoints](#/lesson/state-checkpoints)).',
          '**Parallel steps.** Nodes that do not depend on each other run in the same super-step; reducers merge their updates.',
          '**Testable pieces.** Each node is a plain function you can unit-test; the routing is code, not a model\u2019s mood.',
          '**But more machinery.** Graphs add concepts (channels, reducers, super-steps) and usually more model calls than a single prompt or a fixed chain.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A fixed chain (retrieve the top 3 passages with the customer\u2019s words, answer from them) gets "My bike\u2019s battery runs out fast, how far should it go?". BM25 ranks "Error codes" first, because it mentions the bike and the battery. What does the chain do?',
        checkId: 'chain-range',
        options: [
          { text: 'Answers confidently from the error-codes passage', correct: true, explain: 'Nothing in a chain checks whether the passages fit. It answered with battery-contact advice and E2001, citing the error codes.' },
          { text: 'Notices the passages are wrong and searches again', explain: 'A chain has no way back: retrieve, then answer, always.' },
          { text: 'Declines', explain: 'The answering model found sentences that share words with the question, so it answered.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. State and reducers.** The state is a set of channels. By default an update replaces a channel\u2019s value; a [[reducer]] combines instead. From LangGraph\u2019s documentation (Python — read-only, run locally):' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (langgraph 1.3.5 docs)',
        code: `import operator
from typing import Annotated

from typing_extensions import TypedDict


class State(TypedDict):
    foo: int
    bar: Annotated[list[str], operator.add]`,
        notes: [
          { line: 8, text: 'No reducer: an update overwrites foo.' },
          { line: 9, text: 'operator.add is the reducer: an update is appended to bar.' },
        ],
      },
      {
        type: 'worked',
        title: 'Two updates through the reducers',
        checkId: 'reducer',
        steps: [
          { text: 'Start', value: '{ foo: 1, bar: ["hi"] }' },
          { text: 'A node returns { bar: ["bye"] }: bar has a reducer, so it appends', value: '{ foo: 1, bar: ["hi", "bye"] }' },
          { text: 'Another returns { foo: 2 }: foo has none, so it replaces', value: '{ foo: 2, bar: ["hi", "bye"] }' },
        ],
        result: 'Nodes return only what they change; the reducers decide how it merges.',
      },
      { type: 'p', text: '**2. Nodes, edges, compile, invoke.** The smallest graph from the documentation, in Python and in JavaScript (read-only):' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (langgraph 1.3.5 docs)',
        code: `from typing_extensions import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    text: str


def node_a(state: State):
    return {"text": state["text"] + "a"}


graph = (
    StateGraph(State)
    .add_node("node_a", node_a)
    .add_edge(START, "node_a")
    .add_edge("node_a", END)
    .compile()
)

graph.invoke({"text": ""})
# {'text': 'a'}`,
      },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only (@langchain/langgraph 1.8.1 docs)',
        code: `import { END, START, StateGraph, StateSchema } from "@langchain/langgraph";
import * as z from "zod";

const State = new StateSchema({
  text: z.string(),
});

const graph = new StateGraph(State)
  .addNode("nodeA", (state) => ({ text: \`\${state.text}a\` }))
  .addEdge(START, "nodeA")
  .addEdge("nodeA", END)
  .compile();

await graph.invoke({ text: "" });
// { text: 'a' }`,
      },
      { type: 'p', text: 'A conditional edge takes a routing function, optionally with a map from its return values to node names: `graph.add_conditional_edges("node_a", routing_function, {"path_a": "node_b", "path_b": "node_c"})`. The corrective-RAG graph on the course runtime uses the same shape:' },
      {
        type: 'code',
        lang: 'js',
        code: `const route = (s) => (s.relevant.length ? 'generate' : s.attempts < 2 ? 'rewrite' : 'decline');

const app = ai.graph.stateGraph({ channels: ai.crag.channels })
  .addNode('retrieve', (s) => ({ docs: ai.searchCustomer(s.query || s.question) }))
  .addNode('grade', gradeNode)        // model call → { relevant: [ids] }
  .addNode('rewrite', rewriteNode)    // model call → { query, attempts: s.attempts + 1 }
  .addNode('generate', generateNode)  // model call → { answer }
  .addNode('decline', () => ({ answer: ai.askAcme.decline }))
  .addEdge(ai.graph.START, 'retrieve')
  .addEdge('retrieve', 'grade')
  .addConditionalEdges('grade', route, { generate: 'generate', rewrite: 'rewrite', decline: 'decline' })
  .addEdge('rewrite', 'retrieve')     // the loop
  .addEdge('generate', ai.graph.END)
  .addEdge('decline', ai.graph.END)
  .compile({ checkpointer: ai.graph.createMemorySaver() });`,
        notes: [
          { line: 1, text: 'The router reads the state and names the next node. The counter (attempts) lives in the state.' },
          { line: 4, text: 'A node returns only the channels it changes.' },
          { line: 11, text: 'Three possible destinations after grading.' },
          { line: 12, text: 'This edge makes the loop.' },
        ],
      },
      { type: 'p', text: '**3. Chain versus graph, measured.** Six customer questions; the right answer cites the passage the support lead marked, or declines when Acme\u2019s documents have no answer:' },
      {
        type: 'table',
        caption: 'Six questions, fixed chain vs corrective-RAG graph (simulated models, real BM25).',
        head: ['Question', 'Chain', 'Graph path', 'Graph calls'],
        rows: [
          ['How long do I have to send a bike back?', '✗ declined', 'retrieve → grade → rewrite → retrieve → grade → generate ✓', '4'],
          ['My bike\u2019s battery runs out fast…', '✗ cited the error codes', 'same loop, one rewrite ✓', '4'],
          ['My bike shows E1042 on the display…', '✓', 'retrieve → grade → generate ✓', '2'],
          ['When will my parcel turn up?', '✗ declined', 'one rewrite ✓', '4'],
          ['Can I get my money back if I return it?', '✓', 'retrieve → grade → generate ✓', '2'],
          ['Do you sell skateboards?', '✓ declined', 'two rewrites → decline ✓', '5'],
        ],
      },
      { type: 'p', text: 'The chain got 3 of 6 right with 6 model calls and 1,660 tokens; the graph got 6 of 6 with 21 calls and 3,508 tokens. The rewrite helps because customers\u2019 words ("send a bike back") are not the documents\u2019 words ("returns window"). The grade step costs a call every time, even when the first retrieval was fine.' },
      { type: 'p', text: '**4. Super-steps and parallel nodes.** LangGraph runs in [[super-step]]s, in the style of Google\u2019s Pregel: nodes scheduled together run on the same snapshot of the state, then their updates are applied together. Two retrievers started from START run in one super-step and both write `docs`:' },
      {
        type: 'list',
        items: [
          'With `docs` as a plain channel, the course runtime refuses: two values for one channel in one step (LangGraph raises an InvalidUpdateError in the same situation).',
          'With an append reducer, both results are kept: super-steps [keyword, headings] then [merge], passages city-range, city-tyres and trail-charging.',
        ],
      },
      { type: 'p', text: 'LangGraph\u2019s documentation also warns against giving one node both a fixed edge and a conditional edge: both paths can run.' },
      { type: 'p', text: '**5. Loops need their own stop.** Remove the "decline" branch and ask about skateboards: the graph loops retrieve → grade → rewrite until the [[recursion limit]] stops it. On the course runtime (limit 25, the JavaScript default) that was 25 super-steps, 16 model calls and a GraphRecursionError instead of an answer.' },
      {
        type: 'worked',
        title: 'The same loop under the Python default',
        checkId: 'python-limit',
        steps: [
          { text: 'Python\u2019s default recursion limit (since langgraph 1.1.4)', value: '10,007 super-steps' },
          { text: 'One trip round the loop: retrieve, grade, rewrite', value: '3 super-steps, 2 model calls' },
          { text: 'Trips before the limit, after the first retrieve: ⌊10,006 ÷ 3⌋', value: '3,335' },
          { text: 'Model calls', value: '3,335 × 2 = 6,670' },
        ],
        result: 'A safety net that high will not save your budget. Count attempts in the state and route to a "give up" node.',
      },
      { type: 'p', text: '**6. Checkpoints and threads.** Compile with a checkpointer and invoke with a thread ID (`{"configurable": {"thread_id": "1"}}` in Python) and the graph saves a checkpoint at every super-step boundary. The documentation\u2019s sequence START → node_a → node_b → END produces exactly 4 checkpoints (the empty start, the input, after node_a, after node_b); the course runtime produces the same 4. One corrective-RAG question with one rewrite saved 8. [State and Checkpoints](#/lesson/state-checkpoints) uses them to resume after a crash.' },
      { type: 'p', text: '**7. Human in the loop.** Inside a node, `interrupt(value)` pauses the run and returns the value to your app; `graph.invoke(Command(resume=answer), config)` continues it. It needs a checkpointer, and the interrupted node runs again from its beginning when resumed, so anything it did before `interrupt()` happens twice.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'LangGraph also has Send for map-reduce fan-out, Command for routing and updating in one return, subgraphs, streaming, node caching, retries and timeouts, a functional API, long-term stores, and tracing through LangSmith. Prebuilt agent loops (LangChain agents, Deep Agents) are built on it. The course runtime implements only what this lesson measures; check the current documentation before relying on a detail, because defaults change (the Python recursion limit went from 25 to 10,000 to 10,007).',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a question, change the number of rewrites or remove the give-up branch, and step through the super-steps.' },
      { type: 'viz', id: 'crag-graph' },
    ],
    code: [
      { type: 'p', text: 'The playground has the course runtime (`ai.graph`: `stateGraph`, `START`, `END`, `lastValue`, `appendList`, `counter`, `createMemorySaver`), the corrective-RAG pieces (`ai.crag`, `ai.searchCustomer`, `ai.runCrag`, `ai.runChain`, `ai.compareCrag`) and `ai.runParallelRetrieve`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'lg-tiny',
            title: 'A graph with a reducer',
            description: 'Two nodes in sequence, one appending channel, a checkpointer (no model calls).',
            code: `const { stateGraph, START, END, lastValue, appendList, createMemorySaver } = ai.graph;
const saver = createMemorySaver();
const app = stateGraph({ channels: { foo: lastValue(''), bar: appendList() } })
  .addNode('node_a', () => ({ foo: 'a', bar: ['a'] }))
  .addNode('node_b', () => ({ foo: 'b', bar: ['b'] }))
  .addEdge(START, 'node_a').addEdge('node_a', 'node_b').addEdge('node_b', END)
  .compile({ checkpointer: saver });
console.log(app.invoke({ foo: '', bar: [] }, { threadId: '1' }).values);
for (const cp of app.getStateHistory('1')) console.log('step', cp.step, 'next', cp.next, JSON.stringify(cp.values));
`,
          },
          {
            id: 'lg-crag',
            title: 'Chain vs graph',
            description: 'All six questions both ways (27 model calls).',
            code: `for (const r of ai.compareCrag()) {
  console.log(r.question, '| chain', r.chain.correct ? '✓' : '✗', '| graph', r.graph.correct ? '✓' : '✗', r.graph.path.join(' → '), '|', r.graph.calls, 'calls');
}
`,
          },
          {
            id: 'lg-limit',
            title: 'A loop without a stop',
            description: 'Remove the give-up branch and watch the recursion limit fire (16 model calls).',
            code: `const r = ai.runCrag({ questionId: 'q-skate', cap: false });
console.log(r.error);
console.log('super-steps:', r.steps, '| model calls:', r.usage.calls);
console.log('with the cap:', ai.runCrag({ questionId: 'q-skate' }).path.join(' → '));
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
          ['One prompt or a fixed chain', 'Cheapest, simplest, easy to test', 'No way back when a step goes wrong'],
          ['Your own loop ([The Agent Loop](#/lesson/agent-loop))', 'Full control, no dependency', 'You build persistence, pausing, parallel steps and tracing yourself'],
          ['A graph framework (LangGraph)', 'Explicit branches and loops, checkpoints, interrupts, replay, parallel nodes', 'More concepts; graph-shaped thinking; usually more model calls'],
          ['An agent SDK ([OpenAI Agents SDK](#/lesson/openai-agents-sdk))', 'Agents, tools, handoffs and guardrails in a few lines', 'The model decides the control flow; less explicit structure'],
        ],
      },
      { type: 'p', text: 'Reach for a graph when the control flow matters: loops with limits, branches you must test, steps that may wait for a person, or runs long enough to need saving. For "call the model with a tool or two", a graph is overhead.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Trusting the recursion limit to end a loop.** It ends the run with an error; a counter in the state ends it with an answer.',
          '**Returning the whole state from a node.** Return only what changed; with reducers, returning a list again appends it again.',
          '**Parallel writes to a plain channel.** Give the channel a reducer, or let each branch write its own channel.',
          '**A fixed edge and a conditional edge on the same node.** Both paths can run.',
          '**Side effects before `interrupt()` or in a node that may be retried.** The node runs again from the top; make the effect idempotent or move it.',
          '**InMemorySaver in production.** It loses every checkpoint when the process restarts; use a database-backed checkpointer.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A LangGraph graph is state (channels with optional reducers) + nodes + fixed or conditional edges, compiled and invoked.',
          'Corrective RAG as a graph: 6 of 6 right with 21 calls, against 3 of 6 with 6 calls for a fixed chain.',
          'Super-steps run parallel nodes on one snapshot; parallel writes need a reducer.',
          'Every loop needs a counter and a way out; the recursion limit (25 in JavaScript, 10,007 in Python) is only a net.',
          'A checkpointer saves every super-step per thread, which makes resuming, pausing and replaying possible.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'lg-parallel',
      type: 'predict',
      difficulty: 'easy',
      title: 'Two writers, one channel',
      task: 'Two nodes run in the same super-step and both return an update for `docs`, which has no reducer. What happens?',
      expected: 'The outcome of the super-step.',
      verify: () => (runParallelRetrieve({ reducer: false }).error === 'InvalidUpdateError' ? 'The run stops with an error: a plain channel takes one value per step' : 'The second value wins'),
      options: [
        { text: 'The run stops with an error: a plain channel takes one value per step', correct: true, why: 'The runtime cannot know which value you meant. Add a reducer or use two channels.' },
        { text: 'The second value wins', why: 'Within a super-step there is no "second": both ran on the same snapshot.' },
        { text: 'The values are appended', why: 'Only a reducer appends.' },
      ],
      hints: ['What does a channel without a reducer do with an update?'],
      solution: { explanation: 'Parallel nodes share a super-step, so their updates arrive together. A plain channel refuses two; `appendList()` (or `operator.add` in Python) combines them.' },
    },
    {
      id: 'lg-checkpoints',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the checkpoints',
      task: 'With a checkpointer, how many checkpoints does START → node_a → node_b → END save in one run?',
      expected: 'A whole number.',
      answer: 4,
      tolerance: 0,
      verify: () => docsSequence().checkpoints,
      hints: ['One before anything runs, one with the input, then one per node.'],
      solution: { explanation: '**4**: the empty start, the input, after node_a, after node_b. LangGraph\u2019s documentation lists the same four.' },
    },
    {
      id: 'lg-skate-calls',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The cost of giving up properly',
      task: 'With at most 2 rewrites, how many model calls does the graph make for "Do you sell skateboards?" before it declines?',
      expected: 'A whole number.',
      answer: 5,
      tolerance: 0,
      verify: async () => runCrag({ llm: await llm(), questionId: 'q-skate' }).usage.calls,
      hints: ['grade, rewrite, grade, rewrite, grade… then decline is plain code.'],
      solution: { explanation: '3 grades + 2 rewrites = **5**. The decline node is code, so it costs nothing. The chain declined with 1 call, because its answering model found nothing to quote.' },
    },
    {
      id: 'lg-no-cap',
      type: 'predict',
      difficulty: 'medium',
      title: 'No way out',
      task: 'You remove the decline branch (the router can only say "generate" or "rewrite"). What stops the skateboard question?',
      expected: 'What ends the run.',
      verify: async () => (runCrag({ llm: await llm(), questionId: 'q-skate', cap: false }).error?.name === 'GraphRecursionError' ? 'The recursion limit, with a GraphRecursionError' : 'The router'),
      options: [
        { text: 'The recursion limit, with a GraphRecursionError', correct: true, why: '25 super-steps and 16 model calls on the course runtime, and no answer.' },
        { text: 'The grader eventually accepts a passage', why: 'Nothing in Acme\u2019s documents is about skateboards.' },
        { text: 'The router', why: 'Without the decline branch the router can only keep looping.' },
      ],
      hints: ['What limits the number of super-steps?'],
      solution: { explanation: 'The recursion limit is a safety net: it stops the run with an error. Put an attempts counter in the state and a route to a give-up node.' },
    },
    {
      id: 'lg-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Where the counter lives',
      task: 'Where should the "at most two rewrites" counter live?',
      expected: 'The right place for loop state.',
      options: [
        { text: 'In the graph state, incremented by the rewrite node and read by the router', correct: true, why: 'It is saved in every checkpoint, survives a resume, and the routing stays a pure function of the state.' },
        { text: 'In a global variable in your module', why: 'A resumed or parallel run would share or lose it.' },
        { text: 'In the rewrite prompt: "stop after two tries"', why: 'The model cannot see how many times it has been called.' },
      ],
      hints: ['What does a checkpoint save?'],
      solution: { explanation: 'Everything the graph needs to decide its next step belongs in the state. Then a checkpoint captures it and a resumed run behaves the same.' },
    },
    {
      id: 'lg-build-loop',
      type: 'build',
      difficulty: 'hard',
      title: 'A loop with a way out',
      task: 'Complete `route(s)` so the graph tries a search, then retries while nothing is found, and goes to "give_up" after 3 attempts. The `search` node increments `attempts` and sets `found` once `attempts` reaches `s.foundAt` (never, if foundAt is 0). Return "done" when found, "give_up" when attempts ≥ 3, else "search".',
      expected: 'Found on attempt 2 → done after 2 attempts; never found → give_up after 3 attempts; no recursion error.',
      starter: `const { stateGraph, START, END, lastValue } = ai.graph;

function route(s) {
  return 'search';
}

function build() {
  return stateGraph({ channels: { foundAt: lastValue(0), attempts: lastValue(0), found: lastValue(false), outcome: lastValue(null) } })
    .addNode('search', (s) => ({ attempts: s.attempts + 1, found: s.foundAt > 0 && s.attempts + 1 >= s.foundAt }))
    .addNode('done', () => ({ outcome: 'answered' }))
    .addNode('give_up', () => ({ outcome: 'declined' }))
    .addEdge(START, 'search')
    .addConditionalEdges('search', route, { search: 'search', done: 'done', give_up: 'give_up' })
    .addEdge('done', END)
    .addEdge('give_up', END)
    .compile({ recursionLimit: 25 });
}

console.log(build().invoke({ foundAt: 2 }).values);
`,
      checkCode: `let a, b, err = null;
try {
  a = build().invoke({ foundAt: 2 }).values;
  b = build().invoke({ foundAt: 0 }).values;
} catch (e) { err = e.name; }
ai.check('no GraphRecursionError', err === null, String(err));
ai.checkEqual('found on attempt 2 → answered', a && [a.outcome, a.attempts], ['answered', 2]);
ai.checkEqual('never found → declined after 3', b && [b.outcome, b.attempts], ['declined', 3]);
ai.checkEqual('route reads the state', [route({ found: true, attempts: 1 }), route({ found: false, attempts: 3 }), route({ found: false, attempts: 1 })], ['done', 'give_up', 'search']);`,
      hints: ['Check found first, then the counter.', 'The router must return one of the keys of the path map.'],
      solution: {
        code: `const { stateGraph, START, END, lastValue } = ai.graph;

function route(s) {
  if (s.found) return 'done';
  if (s.attempts >= 3) return 'give_up';
  return 'search';
}

function build() {
  return stateGraph({ channels: { foundAt: lastValue(0), attempts: lastValue(0), found: lastValue(false), outcome: lastValue(null) } })
    .addNode('search', (s) => ({ attempts: s.attempts + 1, found: s.foundAt > 0 && s.attempts + 1 >= s.foundAt }))
    .addNode('done', () => ({ outcome: 'answered' }))
    .addNode('give_up', () => ({ outcome: 'declined' }))
    .addEdge(START, 'search')
    .addConditionalEdges('search', route, { search: 'search', done: 'done', give_up: 'give_up' })
    .addEdge('done', END)
    .addEdge('give_up', END)
    .compile({ recursionLimit: 25 });
}

console.log(build().invoke({ foundAt: 2 }).values);
`,
        explanation: 'The router is a pure function of the state. Success first, then the counter, then "try again". The recursion limit never comes into play.',
      },
    },
    {
      id: 'lg-fix-reducer',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Parallel retrievers that crash',
      task: 'Two retrievers start from START and run in the same super-step; both return `{ docs: [...] }`. The run fails with an InvalidUpdateError. Fix the channel so both results are kept (and `merge` sees all of them).',
      expected: 'The run finishes; docs holds the keyword results and the heading results; super-steps are [keyword, headings] then [merge].',
      starter: `const { stateGraph, START, END, lastValue, appendList } = ai.graph;

function build() {
  return stateGraph({ channels: { query: lastValue(''), docs: lastValue([]), seen: lastValue(0) } })
    .addNode('keyword', (s) => ({ docs: ai.searchCustomer(s.query, 2).map((d) => d.id) }))
    .addNode('headings', (s) => ({ docs: ai.searchHeadings(s.query, 2).map((d) => d.id) }))
    .addNode('merge', (s) => ({ seen: new Set(s.docs).size }))
    .addEdge(START, 'keyword').addEdge(START, 'headings')
    .addEdge('keyword', 'merge').addEdge('headings', 'merge').addEdge('merge', END)
    .compile();
}

console.log(build().invoke({ query: 'battery range' }).values);
`,
      checkCode: `let r = null, err = null;
try { r = build().invoke({ query: 'battery range' }); } catch (e) { err = e.name; }
ai.check('the run finishes', err === null, String(err));
ai.checkEqual('both results kept', r && [...new Set(r.values.docs)].sort(), ['city-range', 'city-tyres', 'trail-charging']);
ai.checkEqual('merge saw 3 distinct passages', r && r.values.seen, 3);
ai.checkEqual('two super-steps', r && r.steps, 2);`,
      hints: ['Which channel do both nodes write?', 'ai.graph.appendList() combines writes.'],
      solution: {
        code: `const { stateGraph, START, END, lastValue, appendList } = ai.graph;

function build() {
  return stateGraph({ channels: { query: lastValue(''), docs: appendList(), seen: lastValue(0) } })
    .addNode('keyword', (s) => ({ docs: ai.searchCustomer(s.query, 2).map((d) => d.id) }))
    .addNode('headings', (s) => ({ docs: ai.searchHeadings(s.query, 2).map((d) => d.id) }))
    .addNode('merge', (s) => ({ seen: new Set(s.docs).size }))
    .addEdge(START, 'keyword').addEdge(START, 'headings')
    .addEdge('keyword', 'merge').addEdge('headings', 'merge').addEdge('merge', END)
    .compile();
}

console.log(build().invoke({ query: 'battery range' }).values);
`,
        explanation: 'Parallel branches deliver their updates in the same super-step. An append reducer combines them; a plain channel cannot choose and refuses.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does a reducer decide?',
      options: [
        { text: 'How a node\u2019s update merges into a channel (replace, append, add…)', correct: true, explain: 'Without one, the update replaces the value.' },
        { text: 'Which node runs next', explain: 'Edges and routers decide that.' },
        { text: 'How many tokens the state may use', explain: 'Reducers know nothing about tokens.' },
      ],
    },
    {
      question: 'Why did the corrective-RAG graph beat the fixed chain (6 of 6 vs 3 of 6)?',
      options: [
        { text: 'It checked the passages and rewrote the query in the documents\u2019 words when they did not fit', correct: true, explain: 'Three questions needed one rewrite; the skateboard question correctly ended in decline.' },
        { text: 'It used a better search engine', explain: 'Both used the same BM25.' },
        { text: 'It made fewer model calls', explain: 'It made more: 21 against 6.' },
      ],
    },
    {
      question: 'What is a super-step?',
      options: [
        { text: 'One tick in which all scheduled nodes run on the same state, then their updates are applied together', correct: true, explain: 'Parallel nodes share a super-step; a checkpoint is saved at its boundary.' },
        { text: 'A node that calls several tools', explain: 'Tools have nothing to do with it.' },
        { text: 'The final step of a graph', explain: 'Every tick is a super-step.' },
      ],
    },
    {
      question: 'A loop must end. What should end it?',
      options: [
        { text: 'A counter in the state and a route to a give-up node', correct: true, explain: 'It ends with an answer, and the counter is saved in every checkpoint.' },
        { text: 'The recursion limit', explain: 'It stops with an error, after 25 super-steps in JavaScript or 10,007 in Python.' },
        { text: 'An instruction in the prompt', explain: 'The model cannot count its own calls.' },
      ],
    },
  ],

  checks: [
    {
      id: 'chain-range',
      compute: async () => {
        const r = runChain({ llm: await llm(), questionId: 'q-range' });
        return [r.cited, r.correct, searchCustomer('My bike\u2019s battery runs out fast, how far should it go?')[0].id];
      },
      expected: ['trail-error-codes', false, 'trail-error-codes'],
    },
    {
      id: 'reducer',
      compute: () => {
        const ch = { foo: lastValue(0), bar: appendList() };
        const a = applyUpdates(ch, { foo: 1, bar: ['hi'] }, [{ node: 'x', update: { bar: ['bye'] } }]).values;
        const b = applyUpdates(ch, a, [{ node: 'y', update: { foo: 2 } }]).values;
        return [a, b];
      },
      expected: [{ foo: 1, bar: ['hi', 'bye'] }, { foo: 2, bar: ['hi', 'bye'] }],
    },
    {
      id: 'compare',
      compute: async () => {
        const rows = await compare();
        return [rows.filter((r) => r.chain.correct).length, rows.filter((r) => r.graph.correct).length, sum(rows, (r) => r.chain.calls), sum(rows, (r) => r.graph.calls), sum(rows, (r) => r.chain.tokens), sum(rows, (r) => r.graph.tokens), rows.map((r) => r.graph.calls), rows.map((r) => r.graph.attempts)];
      },
      expected: [3, 6, 6, 21, 1660, 3508, [4, 4, 2, 4, 2, 5], [1, 1, 0, 1, 0, 2]],
    },
    {
      id: 'parallel',
      compute: () => {
        const bad = runParallelRetrieve({ reducer: false });
        const good = runParallelRetrieve({ reducer: true });
        return [bad.error, good.superSteps, good.docs];
      },
      expected: ['InvalidUpdateError', [['keyword', 'headings'], ['merge']], ['city-range', 'city-tyres', 'trail-charging']],
    },
    {
      id: 'uncapped',
      compute: async () => {
        const r = runCrag({ llm: await llm(), questionId: 'q-skate', cap: false });
        return [r.error.name, r.steps, r.usage.calls];
      },
      expected: ['GraphRecursionError', 25, 16],
    },
    { id: 'python-limit', compute: () => [Math.floor((10007 - 1) / 3), Math.floor((10007 - 1) / 3) * 2], expected: [3335, 6670] },
    {
      id: 'checkpoints',
      compute: async () => [docsSequence().checkpoints, docsSequence().values, runCrag({ llm: await llm(), questionId: 'q-return' }).checkpoints],
      expected: [4, { foo: 'b', bar: ['a', 'b'] }, 8],
    },
  ],
};
