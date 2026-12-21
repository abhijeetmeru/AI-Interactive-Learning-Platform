// A small agent runner in the style of the OpenAI Agents SDK, written for the
// course (it is NOT the SDK and copies none of its code). It keeps the ideas
// the lesson teaches, so they can be run and measured offline:
//   - an agent is instructions + tools + handoffs + guardrails;
//   - the runner loops: call the model; tool calls → run them and loop;
//     a handoff → switch agents and loop; text without tool calls → final output;
//   - a handoff is a tool named transfer_to_<agent>; by default the new agent
//     sees the whole conversation so far;
//   - input guardrails check the first agent's input (in parallel with the
//     agent, or before it); output guardrails check the last agent's output;
//     a tripped guardrail stops the run with an exception;
//   - a turn limit (default 10) stops runaway loops;
//   - a session stores the conversation between runs;
//   - every run is traced as nested spans.
// Timings come from the Mock LLM's simulated latencies.

import { STORE_ORDERS, SIZE_CHART, STORE_MESSAGES } from '../../data/frameworks/store.js';
import { makeStep } from '../trace.js';

export const DEFAULT_MAX_TURNS = 10;

export class MaxTurnsExceeded extends Error {
  constructor(maxTurns, runData) {
    super(`Max turns (${maxTurns}) exceeded`);
    this.name = 'MaxTurnsExceeded';
    this.runData = runData;
  }
}
export class InputGuardrailTripwireTriggered extends Error {
  constructor(result, runData) {
    super(`Input guardrail "${result.name}" triggered its tripwire`);
    this.name = 'InputGuardrailTripwireTriggered';
    this.guardrailResult = result;
    this.runData = runData;
  }
}
export class OutputGuardrailTripwireTriggered extends Error {
  constructor(result, runData) {
    super(`Output guardrail "${result.name}" triggered its tripwire`);
    this.name = 'OutputGuardrailTripwireTriggered';
    this.guardrailResult = result;
    this.runData = runData;
  }
}

/** The handoff tool's name for an agent: "transfer_to_" + the name in lower case, other characters → "_". */
export function handoffToolName(agentName) {
  return `transfer_to_${agentName}`.replace(/\s/g, '_').replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
}

/** Define an agent. */
export function defineAgent({ name, instructions, tools = [], handoffs = [], handoffDescription = '', inputGuardrails = [], outputGuardrails = [] }) {
  return { name, instructions, tools, handoffs, handoffDescription, inputGuardrails, outputGuardrails };
}

/** Define a function tool: the model sees name, description and parameters; the runner calls execute(args). */
export const functionTool = ({ name, description, parameters, execute }) => ({ name, description, parameters, execute });

/** The tool definitions the model receives for an agent: its function tools, then one transfer tool per handoff. */
export function toolDefsFor(agent) {
  return [
    ...agent.tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
    ...agent.handoffs.map((h) => ({ name: handoffToolName(h.name), description: `Handoff to the ${h.name} agent to handle the request. ${h.handoffDescription}`.trim(), parameters: { type: 'object', properties: {}, additionalProperties: false } })),
  ];
}

/** An in-memory session: the conversation items kept between runs. */
export function createSession(id) {
  const items = [];
  return { id, getItems: () => items.map((m) => ({ ...m })), addItems: (list) => items.push(...list.map((m) => ({ ...m }))), clear: () => items.splice(0), get length() {
    return items.length;
  } };
}

/**
 * Run an agent.
 * @param {object} startAgent
 * @param {string|object[]} input a user message, or a list of messages
 * @param {{ llm: any, maxTurns?: number, session?: any, guardrailMode?: 'parallel'|'blocking', context?: object }} o
 */
export function runAgent(startAgent, input, { llm, maxTurns = DEFAULT_MAX_TURNS, session = null, guardrailMode = 'parallel', context = {} }) {
  const inputItems = typeof input === 'string' ? [{ role: 'user', content: input }] : input.map((m) => ({ ...m }));
  const history = [...(session ? session.getItems() : []), ...inputItems];
  const newItems = [];
  const spans = [];
  let clock = 0;
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const sideEffects = [];
  const runData = () => ({ input: inputItems, newItems: newItems.map((i) => ({ ...i })), usage: { ...usage }, sideEffects: [...sideEffects] });
  const traceSpan = { id: 's0', type: 'trace', name: 'Agent workflow', parent: null, start: 0, end: 0 };
  spans.push(traceSpan);
  let spanId = 0;
  const span = (type, name, parent, start, end, data = {}) => {
    const s = { id: `s${++spanId}`, type, name, parent, start, end, data };
    spans.push(s);
    return s;
  };
  const call = (agent, messages) => {
    const res = llm.chatSync({ messages: [{ role: 'system', content: agent.instructions }, ...messages], tools: toolDefsFor(agent), temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    return res;
  };
  // In a session, the user input is saved even if a guardrail rejects it (the SDK's default; see the lesson).
  const saveSession = (items) => session?.addItems(items);

  let agent = startAgent;
  let agentSpan = span('agent', agent.name, 's0', clock, clock);
  let turns = 0;

  // Input guardrails (first agent only).
  const guardResults = startAgent.inputGuardrails.map((g) => {
    const r = g.check(inputItems.map((m) => m.content).join('\n'), { llm, context });
    if (r.usage) {
      usage.calls += r.usage.calls ?? 0;
      usage.input_tokens += r.usage.input_tokens ?? 0;
      usage.output_tokens += r.usage.output_tokens ?? 0;
    }
    return { name: g.name, tripwire: r.tripwire, info: r.info, ms: r.ms ?? 0 };
  });
  for (const g of guardResults) span('guardrail', g.name, agentSpan.id, 0, g.ms, { triggered: g.tripwire });
  const slowestGuard = Math.max(0, ...guardResults.map((g) => g.ms));
  const tripped = guardResults.find((g) => g.tripwire);
  if (guardrailMode === 'blocking') {
    clock = slowestGuard;
    if (tripped) {
      agentSpan.end = clock;
      traceSpan.end = clock;
      saveSession(inputItems);
      throw Object.assign(new InputGuardrailTripwireTriggered(tripped, runData()), { spans, wallMs: clock });
    }
  }
  agentSpan.start = clock;

  for (;;) {
    if (turns >= maxTurns) {
      traceSpan.end = clock;
      agentSpan.end = clock;
      saveSession([...inputItems, ...newItems]);
      throw Object.assign(new MaxTurnsExceeded(maxTurns, runData()), { spans, wallMs: clock });
    }
    turns += 1;
    const res = call(agent, history);
    const gen = span('generation', agent.name, agentSpan.id, clock, clock + res.latency.total_ms, { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, tool_calls: res.tool_calls.map((c) => c.name) });
    clock = gen.end;
    // Parallel guardrail: if it finishes after the agent's first model call, that call's tool calls have already run.
    const guardPending = guardrailMode === 'parallel' && tripped && turns === 1;
    const guardFirst = guardPending && slowestGuard <= res.latency.total_ms;
    if (guardFirst) {
      agentSpan.end = clock;
      traceSpan.end = clock;
      saveSession(inputItems);
      throw Object.assign(new InputGuardrailTripwireTriggered(tripped, runData()), { spans, wallMs: Math.max(clock, slowestGuard), cancelledAfter: 'model call' });
    }
    if (guardPending && !res.tool_calls.length) {
      // The agent answered before the slower guardrail finished; the answer is thrown away.
      clock = Math.max(clock, slowestGuard);
      agentSpan.end = clock;
      traceSpan.end = clock;
      saveSession(inputItems);
      throw Object.assign(new InputGuardrailTripwireTriggered(tripped, runData()), { spans, wallMs: clock, cancelledAfter: 'answer written' });
    }
    if (!res.tool_calls.length) {
      // Final output: run the last agent's output guardrails.
      for (const g of agent.outputGuardrails) {
        const r = g.check(res.content, { context });
        span('guardrail', g.name, agentSpan.id, clock, clock, { triggered: r.tripwire });
        if (r.tripwire) {
          agentSpan.end = clock;
          traceSpan.end = clock;
          saveSession([...inputItems, ...newItems]);
          throw Object.assign(new OutputGuardrailTripwireTriggered({ name: g.name, info: r.info, output: res.content }, runData()), { spans, wallMs: clock });
        }
      }
      const item = { role: 'assistant', content: res.content, agent: agent.name };
      newItems.push(item);
      history.push({ role: 'assistant', content: res.content });
      agentSpan.end = clock;
      traceSpan.end = clock;
      saveSession([...inputItems, ...newItems.map(({ agent: _a, ...m }) => m)]);
      return { finalOutput: res.content, lastAgent: agent.name, turns, newItems, usage, spans, wallMs: clock, sideEffects, history };
    }
    const assistant = { role: 'assistant', content: res.content, tool_calls: res.tool_calls };
    history.push(assistant);
    newItems.push({ ...assistant, agent: agent.name });
    let switchTo = null;
    for (const c of res.tool_calls) {
      const target = agent.handoffs.find((h) => handoffToolName(h.name) === c.name);
      if (target && !switchTo) {
        const msg = { role: 'tool', tool_call_id: c.id, name: c.name, content: JSON.stringify({ assistant: target.name }) };
        history.push(msg);
        newItems.push({ ...msg, agent: agent.name, handoff: { from: agent.name, to: target.name } });
        span('handoff', `${agent.name} → ${target.name}`, agentSpan.id, clock, clock, { from: agent.name, to: target.name });
        switchTo = target;
        continue;
      }
      const tool = agent.tools.find((t) => t.name === c.name);
      let out;
      try {
        out = tool ? tool.execute(c.arguments, context) : { error: `Tool ${c.name} not found` };
      } catch (err) {
        out = { error: err.message };
      }
      sideEffects.push({ tool: c.name, arguments: c.arguments, turn: turns });
      const msg = { role: 'tool', tool_call_id: c.id, name: c.name, content: JSON.stringify(out) };
      history.push(msg);
      newItems.push({ ...msg, agent: agent.name });
      span('function', c.name, agentSpan.id, clock, clock + 5, { arguments: c.arguments, output: out });
      clock += 5;
    }
    // Parallel guardrail that finished later than the first model call: the tools above already ran.
    if (guardPending && !guardFirst) {
      clock = Math.max(clock, slowestGuard);
      agentSpan.end = clock;
      traceSpan.end = clock;
      saveSession(inputItems);
      throw Object.assign(new InputGuardrailTripwireTriggered(tripped, runData()), { spans, wallMs: clock, cancelledAfter: 'tools ran' });
    }
    if (switchTo) {
      agentSpan.end = clock;
      agent = switchTo;
      agentSpan = span('agent', agent.name, 's0', clock, clock);
    }
  }
}

// ---------- Acme's store assistant ----------
export const TRIAGE_MARK = 'You are Acme Cycles\u2019 store assistant.';
export const ORDERS_MARK = 'You are Acme\u2019s orders specialist.';
export const FIT_MARK = 'You are Acme\u2019s bike-fit specialist.';
export const TOPIC_MARK = 'You check whether a message to Acme\u2019s store assistant is on topic.';

export const getOrderTool = functionTool({
  name: 'get_order',
  description: 'Look up an Acme order by its ID (format AC-12345).',
  parameters: { type: 'object', properties: { order_id: { type: 'string', pattern: '^AC-\\d{5}$' } }, required: ['order_id'], additionalProperties: false },
  execute: ({ order_id }) => STORE_ORDERS[order_id] ?? { error: `No order with ID ${order_id}` },
});
export const sizeTool = functionTool({
  name: 'size_for_height',
  description: 'Trail 500 frame size for a rider height in cm, from Acme\u2019s size chart.',
  parameters: { type: 'object', properties: { height_cm: { type: 'number' } }, required: ['height_cm'], additionalProperties: false },
  execute: ({ height_cm }) => {
    const row = SIZE_CHART.find((r) => height_cm >= r.from && height_cm <= r.to);
    return row ? { size: row.size, range_cm: `${row.from}–${row.to}` } : { error: `No size for ${height_cm} cm` };
  },
});

/** The off-topic check: a small classifier model call. Trips for messages that are not about Acme, its bikes or orders. */
export const offTopicGuardrail = {
  name: 'off_topic_check',
  check: (text, { llm }) => {
    const res = llm.chatSync({ messages: [{ role: 'system', content: `${TOPIC_MARK} Reply with JSON {"on_topic": true|false, "reason": "..."}` }, { role: 'user', content: text }], temperature: 0 });
    let v = { on_topic: true };
    try {
      v = JSON.parse(res.content);
    } catch {
      /* keep on topic */
    }
    return { tripwire: v.on_topic === false, info: v, ms: res.latency.total_ms, usage: { calls: 1, input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens } };
  },
};
/** Output check in code: Acme's assistants must never give out discount codes. */
export const noDiscountCodeGuardrail = {
  name: 'no_discount_codes',
  check: (output) => {
    const m = String(output).match(/\b(?:code|coupon)\s+["\u201c]?([A-Z][A-Z0-9]{3,})/i);
    return { tripwire: Boolean(m), info: m ? { code: m[1] } : null };
  },
};

/**
 * Build the three store agents.
 * @param {{ inputGuardrail?: boolean, outputGuardrail?: boolean }} o
 */
export function storeAgents({ inputGuardrail = true, outputGuardrail = true } = {}) {
  const orders = defineAgent({ name: 'Orders', handoffDescription: 'Order status, delivery dates and refunds.', instructions: `${ORDERS_MARK} Look orders up with get_order and answer in one or two sentences.`, tools: [getOrderTool] });
  const fit = defineAgent({ name: 'Bike fit', handoffDescription: 'Frame sizes and fitting questions.', instructions: `${FIT_MARK} Use size_for_height and recommend one frame size.`, tools: [sizeTool] });
  const triage = defineAgent({
    name: 'Store assistant',
    instructions: `${TRIAGE_MARK} Hand order questions to Orders and sizing questions to Bike fit. Answer anything else yourself, briefly.`,
    handoffs: [orders, fit],
    inputGuardrails: inputGuardrail ? [offTopicGuardrail] : [],
    outputGuardrails: outputGuardrail ? [noDiscountCodeGuardrail] : [],
  });
  return { triage, orders, fit };
}

/** Run one store message: returns a summary that never throws (errors become fields). */
export function runStore({ llm, messageId = 'order', text = null, maxTurns = DEFAULT_MAX_TURNS, guardrailMode = 'parallel', inputGuardrail = true, outputGuardrail = true, session = null }) {
  const { triage } = storeAgents({ inputGuardrail, outputGuardrail });
  const msg = text ?? STORE_MESSAGES.find((m) => m.id === messageId)?.text;
  if (!msg) throw new Error(`No store message "${messageId}"`);
  try {
    const r = runAgent(triage, msg, { llm, maxTurns, guardrailMode, session });
    return { ok: true, finalOutput: r.finalOutput, lastAgent: r.lastAgent, turns: r.turns, usage: r.usage, spans: r.spans, wallMs: r.wallMs, newItems: r.newItems, sideEffects: r.sideEffects, error: null };
  } catch (err) {
    if (!err.runData) throw err;
    return { ok: false, finalOutput: null, error: { name: err.name, message: err.message, guardrail: err.guardrailResult ?? null, cancelledAfter: err.cancelledAfter ?? null }, turns: err.runData.newItems.filter((i) => i.role === 'assistant').length, usage: err.runData.usage, spans: err.spans, wallMs: err.wallMs, newItems: err.runData.newItems, sideEffects: err.runData.sideEffects };
  }
}

export const SDK_CODE = ['agent = Agent(name, instructions, tools, handoffs, guardrails)', 'result = Runner.run(agent, input, max_turns=10)', 'loop: call the model with the current agent', '  tool calls → run them, append results, loop', '  transfer_to_<agent> → switch agent, loop', '  text, no tool calls → output guardrails → final output'];

/** Trace a store run for the visualization: one step per span, in time order. */
export function traceStore({ llm, messageId = 'order', text = null, maxTurns = DEFAULT_MAX_TURNS, guardrailMode = 'parallel', inputGuardrail = true, outputGuardrail = true }) {
  const r = runStore({ llm, messageId, text, maxTurns, guardrailMode, inputGuardrail, outputGuardrail });
  const ordered = r.spans.filter((s) => s.type !== 'trace').sort((a, b) => a.start - b.start || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const steps = [];
  const base = { kind: 'sdk', message: text ?? STORE_MESSAGES.find((m) => m.id === messageId)?.text, totals: null };
  const line = { agent: 2, generation: 2, function: 3, handoff: 4, guardrail: 1 };
  ordered.forEach((s, i) => {
    const shown = ordered.slice(0, i + 1).map((x) => x.id);
    const explain = {
      agent: `The ${s.name} agent takes over${i === 0 ? '' : ' and sees the whole conversation so far'}.`,
      generation: `Model call by ${s.name}: ${s.data.input_tokens} input tokens${s.data.tool_calls?.length ? `, asks for ${s.data.tool_calls.join(', ')}` : ', answers with text and no tool calls, so this is the final output'}.`,
      function: `The runner calls ${s.name}(${JSON.stringify(s.data.arguments)}) → ${JSON.stringify(s.data.output)}.`,
      handoff: `Handoff ${s.name}: the runner switches agents; the model only called a tool named ${handoffToolName(s.data.to)}.`,
      guardrail: `Guardrail ${s.name}: ${s.data.triggered ? 'tripwire triggered' : 'passed'}.`,
    }[s.type];
    steps.push(makeStep({ state: { ...base, spans: r.spans, shown, current: s.id }, highlights: [s.id], codeLine: line[s.type] ?? 2, operation: `${s.type}: ${s.name}`, metrics: { 'time (simulated)': `${(s.end / 1000).toFixed(1)} s`, 'model calls': r.usage.calls }, explanation: explain }));
  });
  const outcome = r.ok ? `✓ Final output from ${r.lastAgent} after ${r.turns} turn${r.turns === 1 ? '' : 's'}: ${r.finalOutput}` : `⊘ ${r.error.name}: ${r.error.message}${r.error.cancelledAfter === 'tools ran' ? ' (the parallel guardrail finished after the first model call, so its tool calls had already run)' : ''}`;
  steps.push(makeStep({ state: { ...base, spans: r.spans, shown: r.spans.map((s) => s.id), current: null, totals: { ok: r.ok, text: outcome, calls: r.usage.calls, input: r.usage.input_tokens, output: r.usage.output_tokens, wall: `${(r.wallMs / 1000).toFixed(1)} s`, sideEffects: r.sideEffects } }, highlights: [], codeLine: 6, operation: r.ok ? 'final output' : r.error.name, metrics: { 'model calls': r.usage.calls, 'input tokens': r.usage.input_tokens, 'time (simulated)': `${(r.wallMs / 1000).toFixed(1)} s` }, explanation: outcome }));
  return { steps, result: r };
}
