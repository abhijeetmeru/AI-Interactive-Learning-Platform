// Multi-agent handoffs: a front-desk agent passes the conversation to a
// billing or tech specialist with a `transfer_to_…` tool call. The runtime,
// not the model, switches the active agent and decides what the next agent
// sees: nothing but the customer's last message, the whole transcript, or a
// short handoff note written by the agent that hands off. Each agent has its
// own instructions and only its own tools.

import { makeStep } from '../trace.js';
import { HANDOFF_CASES, HANDOFF_ORDERS, PAYMENTS, BATTERY_TESTS } from '../../data/multiagent/handoffs.js';
import { allPassages } from '../../data/acme/corpus.js';

export const FRONT_DESK_MARK = 'You are Acme\u2019s front-desk support agent.';
export const BILLING_MARK = 'You are Acme\u2019s billing agent.';
export const TECH_MARK = 'You are Acme\u2019s technical support agent.';

/** Routing rules in the instructions. "keywords" sends anything about money to billing; "ownership" says who owns faults. */
export const ROUTING = Object.freeze({
  keywords: {
    front: 'Routing rules: questions about money, charges or refunds go to billing; errors and things that do not work go to tech.',
    billing: 'If the question is not about billing, hand it back to the front desk.',
  },
  ownership: {
    front: 'Routing rules: a fault (something broken, an error, something that won\u2019t work) goes to tech first, even when the customer asks for money back; tech hands it to billing if a refund is due. Other questions about money go to billing.',
    billing: 'If something is faulty and tech has not confirmed the fault, hand it to tech.',
  },
});

const str = { type: 'string' };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const transfer = (to, label) => ({ name: `transfer_to_${to}`, description: `Hand the conversation to the ${label}. Write a short note with everything they need: customer, order, issue, what was already found.`, parameters: obj({ note: str }) });

/** Every tool any agent may have, as the model sees it. */
export const HANDOFF_TOOLS = Object.freeze({
  transfer_to_billing: transfer('billing', 'billing agent'),
  transfer_to_tech: transfer('tech', 'technical support agent'),
  transfer_to_front_desk: transfer('front_desk', 'front-desk agent'),
  get_payments: { name: 'get_payments', description: 'List the card payments for an order', parameters: obj({ order_id: str }) },
  refund_payment: { name: 'refund_payment', description: 'Refund one card payment', parameters: obj({ payment_id: str, amount: { type: 'number' }, reason: str }) },
  search_manual: { name: 'search_manual', description: 'Search the Trail 500 owner\u2019s manual', parameters: obj({ query: str }) },
  check_battery: { name: 'check_battery', description: 'Run the remote battery test for an order', parameters: obj({ order_id: str }) },
});

/** The three agents: name, instructions and tools. Each sees only its own tools. */
export const HANDOFF_AGENTS = Object.freeze({
  front: { key: 'front', name: 'front-desk', title: 'Front desk', tools: ['transfer_to_billing', 'transfer_to_tech'] },
  billing: { key: 'billing', name: 'billing', title: 'Billing', tools: ['get_payments', 'refund_payment', 'transfer_to_tech', 'transfer_to_front_desk'] },
  tech: { key: 'tech', name: 'tech', title: 'Tech support', tools: ['search_manual', 'check_battery', 'transfer_to_billing', 'transfer_to_front_desk'] },
});
const TARGET = { transfer_to_billing: 'billing', transfer_to_tech: 'tech', transfer_to_front_desk: 'front' };

/** The instructions each agent gets for a routing style. */
export function systemFor(agent, routing = 'ownership') {
  const r = ROUTING[routing];
  if (agent === 'front') return `${FRONT_DESK_MARK} Find out what the customer needs, collect the order number, then hand the conversation to the right specialist with a transfer tool. You cannot refund or diagnose anything yourself. ${r.front}`;
  if (agent === 'billing') return `${BILLING_MARK} You handle payments and refunds. Check the payments before refunding anything, and refund only what is owed. ${r.billing}`;
  return `${TECH_MARK} You diagnose problems with Acme bikes and batteries using the manual and the battery test. If a refund is due, hand it to billing with your findings.`;
}

/** Context strategies: what the next agent receives when the conversation is handed to it. */
export const CONTEXT_MODES = Object.freeze({
  none: 'Only the customer\u2019s last message',
  full: 'The whole conversation so far',
  note: 'A handoff note + the customer\u2019s last message',
});

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
export const formatInr = inr;

/** Executors over the case data. Refunds are recorded so outcomes can be measured. */
export function createHandoffExecutors() {
  const refunds = [];
  const manual = allPassages().filter((p) => p.docId === 'trail-500-manual');
  return {
    refunds,
    get_payments: ({ order_id }) => (PAYMENTS[order_id] ? { order_id, item: HANDOFF_ORDERS[order_id].item, payments: PAYMENTS[order_id].map((p) => ({ ...p })) } : { error: `No order with ID ${order_id}` }),
    refund_payment: ({ payment_id, amount, reason }) => {
      const p = Object.values(PAYMENTS).flat().find((x) => x.id === payment_id);
      if (!p) return { error: `No payment ${payment_id}` };
      if (refunds.some((r) => r.payment_id === payment_id)) return { error: `${payment_id} was already refunded` };
      if (amount > p.amount) return { error: `Refund ${inr(amount)} is more than the payment ${inr(p.amount)}` };
      refunds.push({ payment_id, amount, reason });
      return { refunded: true, payment_id, amount };
    },
    search_manual: ({ query }) => {
      const q = String(query).toLowerCase();
      const hit = manual.find((p) => p.text.toLowerCase().includes(q)) ?? manual.find((p) => q.split(/\s+/).some((w) => w.length > 3 && p.text.toLowerCase().includes(w)));
      return hit ? { section: hit.heading, text: hit.text } : { error: 'Nothing found in the manual' };
    },
    check_battery: ({ order_id }) => (BATTERY_TESTS[order_id] ? { ...BATTERY_TESTS[order_id] } : { error: `No battery test available for ${order_id}` }),
  };
}

/** What the simulated customer is being asked for. */
export function questionKind(text) {
  if (/which order/i.test(text)) return 'order';
  if (/error code/i.test(text)) return 'code';
  if (/how can i help/i.test(text)) return 'issue';
  return null;
}

/** Did the conversation reach the case's goal? */
export function caseResolved(caseId, refunds, final) {
  if (caseId === 'double-charge') return refunds.length === 1 && refunds[0].payment_id === 'pay-7782' && refunds[0].amount === 3200;
  if (caseId === 'battery') return refunds.length === 1 && refunds[0].payment_id === 'pay-7410' && refunds[0].amount === 32000;
  return /E1042/.test(final ?? '') && /contacts/i.test(final ?? '');
}

const NAMES = { front: 'front-desk', billing: 'billing', tech: 'tech' };

/** Build the messages the receiving agent starts with. */
export function buildView(agent, transcript, mode, routing, note = null, from = null) {
  const system = { role: 'system', content: systemFor(agent, routing) };
  const lastCustomer = [...transcript].reverse().find((e) => e.from === 'customer');
  const last = { role: 'user', content: lastCustomer ? lastCustomer.text : '' };
  if (mode === 'none' || transcript.length === 0) return [system, last];
  if (mode === 'note') return note ? [system, { role: 'system', content: `Handoff note from ${NAMES[from]}: ${note}` }, last] : [system, last];
  // full: the whole transcript, specialists' turns as labelled assistant lines
  const lastIdx = transcript.lastIndexOf(lastCustomer);
  const line = (e) =>
    e.from === 'customer'
      ? { role: 'user', content: e.text }
      : { role: 'assistant', content: e.kind === 'handoff' ? `[${NAMES[e.from]} handed off to ${NAMES[e.to]}] ${e.note}` : e.kind === 'tool' ? `[${NAMES[e.from]} used ${e.tool}(${JSON.stringify(e.arguments)}) → ${JSON.stringify(e.result)}]` : `[${NAMES[e.from]}] ${e.text}` };
  return [system, ...transcript.map((e, i) => (i === lastIdx ? last : line(e)))];
}

/**
 * Run one conversation through the agents.
 * @param {{ llm: any, caseId: string, context?: 'none'|'full'|'note', routing?: 'keywords'|'ownership', maxHandoffs?: number, maxCalls?: number, onEvent?: Function }} o
 */
export function runHandoffs({ llm, caseId = 'double-charge', context = 'note', routing = 'ownership', maxHandoffs = 4, maxCalls = 24, onEvent = () => {} }) {
  const c = HANDOFF_CASES.find((x) => x.id === caseId);
  if (!c) throw new Error(`Unknown case ${caseId}`);
  const executors = createHandoffExecutors();
  const transcript = [{ from: 'customer', kind: 'message', text: c.opening }];
  const given = new Set(c.facts);
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0 };
  const perAgent = { front: { calls: 0, input_tokens: 0 }, billing: { calls: 0, input_tokens: 0 }, tech: { calls: 0, input_tokens: 0 } };
  const handoffs = [];
  let repeats = 0;
  let active = 'front';
  let messages = buildView('front', transcript, 'none', routing);
  let stop = null;
  let final = null;
  onEvent({ type: 'customer', text: c.opening });
  onEvent({ type: 'start', agent: active, view: messages });

  outer: while (!stop) {
    if (usage.calls >= maxCalls) {
      stop = 'call_limit';
      break;
    }
    const agent = HANDOFF_AGENTS[active];
    const res = llm.chatSync({ messages, tools: agent.tools.map((t) => HANDOFF_TOOLS[t]), temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    usage.latency_ms += res.latency.total_ms;
    perAgent[active].calls += 1;
    perAgent[active].input_tokens += res.usage.input_tokens;
    if (res.tool_calls.length) {
      messages.push({ role: 'assistant', content: res.content, tool_calls: res.tool_calls });
      for (const call of res.tool_calls) {
        if (TARGET[call.name]) {
          const to = TARGET[call.name];
          handoffs.push({ from: active, to, note: call.arguments.note });
          transcript.push({ from: active, kind: 'handoff', to, note: call.arguments.note });
          if (handoffs.length > maxHandoffs) {
            stop = 'handoff_limit';
            final = 'This is taking too long to sort out, so a colleague will take over your case personally.';
            onEvent({ type: 'limit', from: active, to, note: call.arguments.note });
            break outer;
          }
          const view = buildView(to, transcript, context, routing, call.arguments.note, active);
          onEvent({ type: 'handoff', from: active, to, note: call.arguments.note, view, said: res.content });
          active = to;
          messages = view;
          continue outer;
        }
        const fn = executors[call.name];
        const result = fn ? fn(call.arguments) : { error: `${agent.name} has no tool named ${call.name}` };
        messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: JSON.stringify(result) });
        transcript.push({ from: active, kind: 'tool', tool: call.name, arguments: call.arguments, result });
        onEvent({ type: 'tool', agent: active, call, result });
      }
      continue;
    }
    messages.push({ role: 'assistant', content: res.content });
    transcript.push({ from: active, kind: 'message', text: res.content });
    const kind = res.content.trim().endsWith('?') ? questionKind(res.content) : null;
    if (!kind) {
      final = res.content;
      stop = 'answered';
      onEvent({ type: 'answer', agent: active, text: res.content });
      break;
    }
    const repeat = given.has(kind);
    if (repeat) repeats += 1;
    given.add(kind);
    const reply = c.replies[kind];
    onEvent({ type: 'ask', agent: active, text: res.content, reply, repeat });
    transcript.push({ from: 'customer', kind: 'message', text: reply, repeat });
    messages.push({ role: 'user', content: reply });
  }
  const resolved = stop === 'answered' && caseResolved(caseId, executors.refunds, final);
  return {
    caseId,
    context,
    routing,
    stop,
    resolved,
    final,
    refunds: executors.refunds,
    handoffs,
    path: ['front', ...handoffs.map((h) => h.to)],
    repeats,
    customerMessages: transcript.filter((e) => e.from === 'customer').length,
    usage,
    perAgent,
    transcript,
  };
}

/** Every case with one setup, for a summary table. */
export function compareHandoffs({ llm, context = 'note', routing = 'ownership', maxHandoffs = 4 }) {
  return HANDOFF_CASES.map((c) => {
    const r = runHandoffs({ llm, caseId: c.id, context, routing, maxHandoffs });
    return { case: c.id, resolved: r.resolved, stop: r.stop, path: r.path.map((p) => NAMES[p]).join(' → '), handoffs: r.handoffs.length, repeats: r.repeats, calls: r.usage.calls, inputTokens: r.usage.input_tokens };
  });
}

export const HANDOFF_CODE = ['reply = llm(messages, tools = agent.tools)', 'if tool is transfer_to_X: active = X; messages = buildView(X, transcript, mode, note)', 'else run the tool and send back the result', 'if the reply asks the customer something: wait for their answer', 'answer → done; too many handoffs → a person takes over'];

/** Trace one conversation for the visualization. */
export function traceHandoffs({ llm, caseId = 'double-charge', context = 'note', routing = 'ownership', maxHandoffs = 4 }) {
  const steps = [];
  const chat = [];
  let active = 'front';
  let view = null;
  let viewFor = 'front';
  const counters = { calls: 0, handoffs: 0, repeats: 0 };
  const push = (operation, codeLine, explanation, extra = {}) =>
    steps.push(
      makeStep({
        state: { kind: 'handoffs', chat: chat.map((m) => ({ ...m })), active, view: view ? view.map((m) => ({ role: m.role, content: m.content })) : null, viewFor, ...extra },
        operation,
        codeLine,
        highlights: [chat.length - 1],
        metrics: { 'active agent': HANDOFF_AGENTS[active].title, handoffs: counters.handoffs, 'customer repeated': counters.repeats },
        explanation,
      }),
    );
  const result = runHandoffs({
    llm,
    caseId,
    context,
    routing,
    maxHandoffs,
    onEvent: (e) => {
      if (e.type === 'customer') {
        chat.push({ who: 'customer', text: e.text });
        return;
      }
      if (e.type === 'start') {
        view = e.view;
        push('the customer writes', 1, `The front-desk agent receives the message. It has only transfer tools: it cannot refund or diagnose anything itself.`);
        return;
      }
      if (e.type === 'ask') {
        chat.push({ who: e.agent, text: e.text });
        chat.push({ who: 'customer', text: e.reply, repeat: e.repeat });
        if (e.repeat) counters.repeats += 1;
        push(`${HANDOFF_AGENTS[e.agent].title} asks a question`, 4, e.repeat ? `The customer had already said this, but this agent never saw it. They have to repeat themselves.` : `The agent needs this before it can act, and nobody has given it yet.`);
        return;
      }
      if (e.type === 'tool') {
        chat.push({ who: e.agent, tool: `${e.call.name}(${JSON.stringify(e.call.arguments)})`, text: JSON.stringify(e.result) });
        push(`${HANDOFF_AGENTS[e.agent].title} uses ${e.call.name}`, 3, `Only ${HANDOFF_AGENTS[e.agent].title.toLowerCase()} has this tool. The result goes back to the same agent.`);
        return;
      }
      if (e.type === 'handoff') {
        counters.handoffs += 1;
        chat.push({ who: e.from, handoff: e.to, text: e.note });
        active = e.to;
        view = e.view;
        viewFor = e.to;
        push(`handoff: ${HANDOFF_AGENTS[e.from].title} → ${HANDOFF_AGENTS[e.to].title}`, 2, `The model only asked for transfer_to_${e.to === 'front' ? 'front_desk' : e.to}. Your code switched the active agent and built what ${HANDOFF_AGENTS[e.to].title.toLowerCase()} sees (${CONTEXT_MODES[context].toLowerCase()}): ${e.view.length} messages.`);
        return;
      }
      if (e.type === 'limit') {
        counters.handoffs += 1;
        chat.push({ who: e.from, handoff: e.to, text: e.note });
        push('handoff limit reached', 5, `This would be handoff number ${counters.handoffs}, above the limit of ${maxHandoffs}. The agents are passing the customer back and forth, so a person takes over.`);
        return;
      }
      if (e.type === 'answer') {
        chat.push({ who: e.agent, text: e.text });
      }
    },
  });
  if (result.stop === 'answered') push(`${HANDOFF_AGENTS[active].title} answers`, 5, result.resolved ? `Resolved: ${HANDOFF_CASES.find((x) => x.id === caseId).goal}.` : 'The conversation ended without reaching the goal.', { result: summary(result) });
  else steps.at(-1).state.result = summary(result);
  return { steps, result };
}

const summary = (r) => ({ resolved: r.resolved, stop: r.stop, path: r.path.map((p) => HANDOFF_AGENTS[p].title), handoffs: r.handoffs.length, repeats: r.repeats, calls: r.usage.calls, inputTokens: r.usage.input_tokens, customerMessages: r.customerMessages });
