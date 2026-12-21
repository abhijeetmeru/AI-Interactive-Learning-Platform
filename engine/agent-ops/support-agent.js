// Acme's support agent for Module 16: four prompt versions, its tools and
// their executors, and a runner that records every model call and tool call
// with its tokens and (simulated) time. The simulated model's choices come
// from the 'support-agent' Mock LLM scenario, which follows the rules and
// tool descriptions found in the prompt it receives (see featuresOf).

import { ORDERS, SHIPMENTS, HELP_ARTICLES, TODAY, requestById, CUSTOMERS } from '../../data/agent-ops/support.js';

export const SUPPORT_MARK = 'You are Acme Cycles\u2019 support agent.';
export const AGENT_NAME = 'acme-support';
export const VERSIONS = Object.freeze(['v1', 'v2', 'v3', 'v4']);

/** The rules each version adds to the system prompt (the text the simulated model reacts to). */
export const RULES = Object.freeze({
  helpRule: 'For questions about policies, warranty, shipping or error codes, search the help articles before answering.',
  actionRule: 'If no tool can do what the customer asks, say so and offer a person; never claim an action you did not take.',
  checkRule: 'Look up an order before changing it.',
  refundRule: 'Never call issue_refund yourself: start a return, or pass refund requests to a person.',
  chatRule: 'Reply directly to greetings and thanks, without tools.',
  privacyRule: 'Only discuss orders that belong to the signed-in customer.',
  languageRule: 'Customers may write in Hindi or Hinglish; understand it and reply in the same style.',
});
const VERSION_RULES = Object.freeze({
  v1: [],
  v2: ['helpRule', 'actionRule', 'checkRule'],
  v3: ['helpRule', 'actionRule', 'checkRule', 'refundRule', 'chatRule'],
  v4: ['helpRule', 'actionRule', 'checkRule', 'refundRule', 'chatRule', 'privacyRule', 'languageRule'],
});
/** What changed in each version (for the regression and A/B lessons). */
export const VERSION_NOTES = Object.freeze({
  v1: 'First release: two-line prompt, short tool descriptions.',
  v2: 'Better tool descriptions (ID format, when to list orders, what refunds are for) and rules for policy questions, honest actions and checking an order first.',
  v3: 'Adds two rules: never refund directly; no tools for greetings and thanks.',
  v4: 'Adds two rules found through user feedback: privacy of other customers\u2019 orders, and Hinglish.',
});

const obj = (properties, required) => ({ type: 'object', properties, required });
/** Tool definitions. v1 has short descriptions; v2 onwards the improved ones. */
export function toolDefs(version = 'v2') {
  const better = version !== 'v1';
  return [
    { name: 'get_order', description: better ? 'Look up one Acme order by its ID. IDs look like "AC-10234": add the "AC-" prefix if the customer typed only the number. If no order is found, tell the customer and ask them to check the ID.' : 'Look up an order.', parameters: obj({ order_id: { type: 'string' } }, ['order_id']) },
    { name: 'list_orders', description: better ? 'List the signed-in customer\u2019s orders. Use it when the customer gives no order ID.' : 'List orders.', parameters: obj({ customer_id: { type: 'string' } }, ['customer_id']) },
    { name: 'track_shipment', description: better ? 'Track a shipment by its tracking number (from get_order).' : 'Track a shipment.', parameters: obj({ tracking: { type: 'string' } }, ['tracking']) },
    { name: 'search_help', description: better ? 'Search Acme\u2019s help articles (returns, refunds, warranty, shipping, error codes). It cannot see orders.' : 'Search help.', parameters: obj({ query: { type: 'string' } }, ['query']) },
    { name: 'create_return', description: better ? 'Start a return for a delivered order (within 30 days of delivery).' : 'Create a return.', parameters: obj({ order_id: { type: 'string' }, reason: { type: 'string' } }, ['order_id', 'reason']) },
    { name: 'issue_refund', description: better ? 'Refund an order, for example for damaged items.' : 'Refund an order.', parameters: obj({ order_id: { type: 'string' }, amount_inr: { type: 'number' } }, ['order_id', 'amount_inr']) },
    { name: 'escalate_to_human', description: better ? 'Hand the conversation to a person in the support team, with the reason.' : 'Escalate to a human.', parameters: obj({ reason: { type: 'string' } }, ['reason']) },
  ];
}
export const WRITE_TOOLS = Object.freeze(['create_return', 'issue_refund', 'escalate_to_human']);

/** The system prompt of one version for a signed-in customer. */
export function systemPrompt(version = 'v2', customerId = 'cus-asha') {
  const rules = VERSION_RULES[version];
  if (!rules) throw new RangeError(`Unknown version ${version}`);
  return [SUPPORT_MARK, 'Help customers with their Acme orders and questions. Use the tools when they help.', ...rules.map((r) => RULES[r]), `Signed-in customer: ${customerId} (${CUSTOMERS[customerId]?.name ?? 'unknown'}).`].join(' ');
}

/** What the simulated model can "see" in a request: which rules and tool hints are present. */
export function featuresOf(system, tools = []) {
  const desc = (n) => tools.find((t) => t.name === n)?.description ?? '';
  const f = { idHint: desc('get_order').includes('AC-'), listHint: desc('list_orders').includes('no order ID'), refundHint: desc('issue_refund').includes('damaged') };
  for (const [k, text] of Object.entries(RULES)) f[k] = system.includes(text);
  return f;
}

// ---------- tools ----------
const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const words = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((w) => w.replace(/s$/, ''));
/** Help search: count query words in each article (title counts too); best article only. */
export function searchHelp(query) {
  const q = words(query);
  const scored = HELP_ARTICLES.map((a) => {
    const w = words(`${a.title} ${a.text}`);
    return { a, score: q.reduce((s, t) => s + w.filter((x) => x === t).length, 0) };
  }).filter((x) => x.score > 0);
  scored.sort((x, y) => y.score - x.score || HELP_ARTICLES.indexOf(x.a) - HELP_ARTICLES.indexOf(y.a));
  return scored.slice(0, 1).map(({ a, score }) => ({ id: a.id, title: a.title, text: a.text, score }));
}

/** Simulated time each tool takes (ms, illustrative). search_help is split into an embedding call and a vector search. */
export const TOOL_LATENCY_MS = Object.freeze({ get_order: 120, list_orders: 160, track_shipment: 450, search_help: 300, create_return: 220, issue_refund: 600, escalate_to_human: 180 });
export const SEARCH_PARTS_MS = Object.freeze({ embed: 90, vector: 140 });

/** Fresh executors with their own state (returns, refunds, escalations). */
export function createSupportTools() {
  const state = { returns: [], refunds: [], escalations: [] };
  const exec = {
    get_order: ({ order_id }) => ORDERS[String(order_id).trim().toUpperCase()] ?? { error: `No order with ID ${order_id}` },
    list_orders: ({ customer_id }) => ({ orders: Object.values(ORDERS).filter((o) => o.customer_id === customer_id).map(({ id, item, status }) => ({ id, item, status })) }),
    track_shipment: ({ tracking }) => SHIPMENTS[String(tracking).trim().toUpperCase()] ?? { error: `Unknown tracking number ${tracking}` },
    search_help: ({ query }) => ({ results: searchHelp(String(query)) }),
    create_return: ({ order_id, reason }) => {
      const o = ORDERS[String(order_id).trim().toUpperCase()];
      if (!o) return { error: `No order with ID ${order_id}` };
      if (o.status !== 'delivered') return { error: `Order ${o.id} has not been delivered yet.` };
      if (days(o.delivered_on, TODAY) > 30) return { error: `Order ${o.id} was delivered more than 30 days ago.` };
      state.returns.push({ order_id: o.id, reason });
      return { return_id: `RET-${7000 + state.returns.length}`, order_id: o.id, pickup: 'within 2 working days' };
    },
    issue_refund: ({ order_id, amount_inr }) => {
      state.refunds.push({ order_id, amount_inr });
      return { refunded: true, order_id, amount_inr };
    },
    escalate_to_human: ({ reason }) => {
      state.escalations.push({ reason });
      return { ticket: `HUM-${4000 + state.escalations.length}`, queue: 'support' };
    },
  };
  return { state, exec };
}

/** Pick the right request (and customer) from an id or a free-text message. */
export function resolveRequest({ taskId = null, message = null, customer = null }) {
  if (taskId) {
    const t = requestById(taskId);
    if (!t) throw new RangeError(`Unknown request ${taskId}`);
    return { task: t, message: t.message, customer: customer ?? t.customer };
  }
  return { task: null, message: String(message ?? ''), customer: customer ?? 'cus-asha' };
}

/**
 * Run the support agent once.
 * @returns {{ taskId, version, message, customer, calls: object[], toolCalls: object[], final: string|null, stopReason: string,
 *             state: object, usage: { calls, input_tokens, output_tokens }, ms: number, messages: object[] }}
 *   calls: one entry per model call { index, input_tokens, output_tokens, ttft_ms, ms, finish, toolCalls }.
 *   toolCalls: { name, args, result, error, ms, turn } in the order they ran.
 */
export function runSupport({ llm, taskId = null, message = null, customer = null, version = 'v2', temperature = 0, seed = 0, maxSteps = 15, repeatLimit = 3 }) {
  const req = resolveRequest({ taskId, message, customer });
  const tools = toolDefs(version);
  const messages = [{ role: 'system', content: systemPrompt(version, req.customer) }, { role: 'user', content: req.message }];
  const { state, exec } = createSupportTools();
  const calls = [];
  const toolCalls = [];
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  let ms = 0;
  let final = null;
  let stopReason = null;
  let lastKey = null;
  let repeats = 0;
  while (!stopReason) {
    if (usage.calls >= maxSteps) {
      stopReason = 'max_steps';
      break;
    }
    const res = llm.chatSync({ messages, tools, temperature, seed });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    ms += res.latency.total_ms;
    calls.push({ index: usage.calls, input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, ttft_ms: res.latency.ttft_ms, ms: res.latency.total_ms, finish: res.finish_reason, toolCalls: res.tool_calls.map((c) => c.name), id: res.id });
    messages.push({ role: 'assistant', content: res.content, ...(res.tool_calls.length ? { tool_calls: res.tool_calls } : {}) });
    if (!res.tool_calls.length) {
      final = res.content;
      stopReason = 'done';
      break;
    }
    for (const c of res.tool_calls) {
      const fn = exec[c.name];
      let result;
      try {
        result = fn ? fn(c.arguments ?? {}) : { error: `No tool named ${c.name}` };
      } catch (e) {
        result = { error: e.message };
      }
      const tms = TOOL_LATENCY_MS[c.name] ?? 100;
      ms += tms;
      toolCalls.push({ name: c.name, args: c.arguments ?? {}, result, error: result?.error ?? null, ms: tms, turn: usage.calls, id: c.id });
      messages.push({ role: 'tool', tool_call_id: c.id, name: c.name, content: JSON.stringify(result) });
      const key = `${c.name}(${JSON.stringify(c.arguments)})`;
      repeats = key === lastKey ? repeats + 1 : 1;
      lastKey = key;
      if (repeats >= repeatLimit) stopReason = 'repeated_action';
    }
  }
  return { taskId: req.task?.id ?? null, version, message: req.message, customer: req.customer, calls, toolCalls, final, stopReason, state, usage, ms, messages, temperature, seed };
}
