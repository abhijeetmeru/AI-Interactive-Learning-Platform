// Human in the loop: some tool calls pause the agent until a person approves,
// edits or rejects them. The run is a plain, serializable state object, so it
// can be saved while it waits (minutes or days) and resumed later by anyone.

import { makeStep } from '../trace.js';

/** Refund tool and the order lookup it needs. */
export const REFUND_TOOLS = Object.freeze({
  get_order: { name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } },
  issue_refund: { name: 'issue_refund', description: 'Refund money to the customer\u2019s original payment method', parameters: { type: 'object', properties: { order_id: { type: 'string' }, amount: { type: 'number' }, reason: { type: 'string' } }, required: ['order_id', 'amount', 'reason'] } },
});

/** Executors over a fixed order table; refunds are recorded in `refunds`. */
export function createRefundExecutors(orders) {
  const refunds = [];
  return {
    refunds,
    get_order: ({ order_id }) => (orders[order_id] ? { ...orders[order_id] } : { error: `No order with ID ${order_id}` }),
    issue_refund: ({ order_id, amount, reason }) => {
      const o = orders[order_id];
      if (!o) return { error: `No order with ID ${order_id}` };
      if (amount > o.total) return { error: `Refund ₹${amount} is more than the order total ₹${o.total}` };
      refunds.push({ order_id, amount, reason });
      return { refunded: true, order_id, amount };
    },
  };
}

/**
 * The approval policy: which tool calls run on their own, which wait for a
 * person, which are never allowed. Lives in code, not in the prompt.
 * @param {{ name: string, arguments: object }} call
 * @param {{ autoLimit?: number, readOnly?: string[] }} [opts]
 * @returns {{ decision: 'auto'|'ask'|'deny', reason: string }}
 */
export function refundPolicy(call, { autoLimit = 1000, readOnly = ['get_order'] } = {}) {
  if (readOnly.includes(call.name)) return { decision: 'auto', reason: 'read-only' };
  if (call.name === 'issue_refund') {
    const amt = Number(call.arguments.amount);
    if (!(amt > 0)) return { decision: 'deny', reason: 'the amount must be a positive number' };
    const inr = (n) => `₹${n.toLocaleString('en-IN')}`;
    return amt <= autoLimit ? { decision: 'auto', reason: `${inr(amt)} is within the ${inr(autoLimit)} limit for automatic refunds` } : { decision: 'ask', reason: `${inr(amt)} is above the ${inr(autoLimit)} limit: a person must approve` };
  }
  return { decision: 'deny', reason: `${call.name} is not allowed for this agent` };
}

/** A new run: nothing has happened yet. */
export const startRun = (messages) => ({ status: 'running', messages: messages.map((m) => ({ ...m })), pending: null, audit: [], calls: 0 });

const clone = (s) => JSON.parse(JSON.stringify(s));
const toolMsg = (call, result) => ({ role: 'tool', tool_call_id: call.id, name: call.name, content: JSON.stringify(result) });

/**
 * Run until the agent answers, a call needs approval, or `maxSteps` model calls.
 * Pure: returns a new state and the events that happened.
 * @param {object} state from startRun or resume
 * @param {{ llm: any, tools: object[], executors: object, policy: (call) => { decision, reason }, maxSteps?: number }} o
 */
export function advance(state, { llm, tools, executors, policy, maxSteps = 8 }) {
  const s = clone(state);
  const events = [];
  while (s.status === 'running') {
    if (s.calls >= maxSteps) {
      s.status = 'stopped';
      events.push({ type: 'stopped' });
      break;
    }
    const res = llm.chatSync({ messages: s.messages, tools, temperature: 0 });
    s.calls += 1;
    s.messages.push({ role: 'assistant', content: res.content, ...(res.tool_calls.length ? { tool_calls: res.tool_calls } : {}) });
    if (!res.tool_calls.length) {
      s.status = 'done';
      events.push({ type: 'answer', content: res.content });
      break;
    }
    events.push({ type: 'think', calls: res.tool_calls });
    for (const call of res.tool_calls) {
      const p = policy(call);
      if (p.decision === 'ask') {
        s.status = 'paused';
        s.pending = { call, reason: p.reason };
        events.push({ type: 'paused', call, reason: p.reason });
        break;
      }
      const result = p.decision === 'deny' ? { blocked: true, error: `Not allowed: ${p.reason}.` } : run(executors, call.name, call.arguments);
      s.audit.push({ tool: call.name, arguments: call.arguments, decision: p.decision === 'deny' ? 'denied by policy' : 'auto', by: 'policy', reason: p.reason });
      s.messages.push(toolMsg(call, result));
      events.push({ type: p.decision === 'deny' ? 'denied' : 'ran', call, result });
    }
  }
  return { state: s, events };
}

function run(executors, name, args) {
  try {
    return executors[name] ? executors[name](args) : { error: `No tool named ${name}` };
  } catch (e) {
    return { error: e.message };
  }
}

/**
 * Apply a person's decision to a paused run.
 * @param {object} state a paused state
 * @param {{ action: 'approve'|'edit'|'reject', by: string, arguments?: object, note?: string }} decision
 * @param {object} executors
 */
export function resume(state, decision, executors) {
  if (state.status !== 'paused' || !state.pending) throw new Error('This run is not waiting for approval.');
  const s = clone(state);
  const { call } = s.pending;
  let result;
  let args = call.arguments;
  if (decision.action === 'reject') {
    result = { rejected: true, by: decision.by, reason: decision.note ?? 'Rejected by a reviewer.' };
  } else {
    if (decision.action === 'edit') args = { ...call.arguments, ...decision.arguments };
    result = run(executors, call.name, args);
  }
  s.audit.push({ tool: call.name, arguments: args, decision: { approve: 'approved', edit: 'approved with changes', reject: 'rejected' }[decision.action], by: decision.by, reason: decision.note ?? s.pending.reason });
  s.messages.push(toolMsg(call, decision.action === 'edit' ? { ...result, edited_by_reviewer: true } : result));
  s.pending = null;
  s.status = 'running';
  return s;
}

/**
 * Trace a whole run with a simulated reviewer.
 * @param {{ llm: any, task: string, tools: object[], executors: object, policy: Function, reviewer: (pending) => object|null }} o
 *   reviewer returns a decision, or null to leave the run waiting.
 */
export function traceApprovalRun({ llm, task, tools, executors, policy, reviewer }) {
  let state = startRun([{ role: 'user', content: task }]);
  const steps = [];
  const metrics = () => ({ 'model calls': state.calls, 'waiting for a person': state.status === 'paused' ? 'yes' : 'no', 'audit entries': state.audit.length });
  const push = (operation, codeLine, explanation, extra = {}) =>
    steps.push(makeStep({ state: { kind: 'approval', messages: clone(state.messages), pending: state.pending ? clone(state.pending) : null, audit: clone(state.audit), status: state.status, saved: null, ...extra }, operation, codeLine, highlights: [state.messages.length - 1], metrics: metrics(), explanation }));
  push('the request', 1, 'A customer asks for a refund. The agent may look orders up freely; refunds follow the approval policy in code.');
  for (let guard = 0; guard < 6; guard++) {
    const { state: next, events } = advance(state, { llm, tools, executors, policy });
    state = next;
    const ran = events.filter((x) => x.type === 'ran' || x.type === 'denied');
    if (ran.length) push(`ran on its own: ${ran.map((e) => e.call.name).join(', ')}`, 2, `${ran.map((e) => `${e.call.name}(${JSON.stringify(e.call.arguments)}) → ${e.type === 'denied' ? 'denied by policy' : 'allowed by policy'}`).join('; ')}. No person is asked for these.`);
    if (state.status === 'paused') {
      const saved = JSON.stringify(state);
      push(`paused: ${state.pending.call.name} needs approval`, 3, `The agent asked for ${state.pending.call.name}(${JSON.stringify(state.pending.call.arguments)}). Policy: ${state.pending.reason}. The run stops here and its state (${saved.length} characters of JSON) is saved, so it can wait for a person for as long as needed.`, { saved: saved.length });
      const d = reviewer(state.pending);
      if (!d) break;
      state = resume(state, d, executors);
      push(`${d.by} ${d.action === 'approve' ? 'approves' : d.action === 'edit' ? 'edits and approves' : 'rejects'}`, 4, d.action === 'reject' ? `The refund is not issued. The rejection and its reason go back to the model as the tool result, so it can tell the customer honestly.` : d.action === 'edit' ? `The reviewer changed the arguments (${JSON.stringify(d.arguments)}) before it ran. The model is told the reviewer edited it.` : 'The tool runs exactly as the model asked, and the decision is written to the audit log.');
      continue;
    }
    break;
  }
  if (state.status === 'done') push('the agent answers', 5, 'The run ends. The audit log shows who allowed each action.', { final: state.messages.at(-1).content });
  if (state.status === 'paused') push('still waiting', 3, 'No decision yet: the customer should be told a person is reviewing it, not that it is done.');
  return { steps, result: { state, refunds: executors.refunds ?? [] } };
}

/**
 * How much work an approval threshold creates: refunds above `autoLimit` need a person.
 * @param {number[]} amounts
 */
export function approvalLoad(amounts, autoLimit) {
  const asks = amounts.filter((a) => a > autoLimit);
  const auto = amounts.filter((a) => a <= autoLimit);
  return { asks: asks.length, auto: auto.length, autoTotal: auto.reduce((x, y) => x + y, 0), reviewedTotal: asks.reduce((x, y) => x + y, 0) };
}
