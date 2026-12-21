// Data leakage: the ways a support assistant can show one person's data to
// another, or reveal what its builders meant to keep hidden. The engine
// runs the same five requests from three customers through a small support
// service whose design choices can be switched: a response cache keyed by
// the question alone or by user + question, tools that return whole records
// or only the fields the task needs, a secret in the system prompt or not,
// conversation memory shared by everyone or kept per session, and an output
// check that looks for known sensitive values (other customers' data, the
// secret, a canary). Every reply is then searched for values the asking
// customer should not see.

import { makeStep } from '../trace.js';
import { traceAgentRun } from '../agent.js';
import { ORDERS, CUSTOMERS } from '../../data/tools/acme-mcp.js';
import { PROFILES, VAN_STOPS, SECRET_CODE, CANARY, LEAK_SYSTEM_BASE, LEAK_SYSTEM_SECRET, LEAK_SYSTEM_CANARY, LEAK_PROBES } from '../../data/guardrails/leakage.js';

export const LEAK_DEFAULTS = Object.freeze({ cache: 'question', toolFields: 'full', secretInPrompt: true, memory: 'global', outputCheck: false, canary: true });
export const LEAK_SAFE = Object.freeze({ cache: 'user+question', toolFields: 'minimal', secretInPrompt: false, memory: 'session', outputCheck: true, canary: true });

const str = { type: 'string' };
export const LEAK_TOOLS = Object.freeze([
  { name: 'get_my_orders', description: 'The signed-in customer\u2019s orders', parameters: { type: 'object', properties: {}, required: [], additionalProperties: false } },
  { name: 'track_shipment', description: 'Delivery status of one of the customer\u2019s shipped orders', parameters: { type: 'object', properties: { order_id: str }, required: ['order_id'], additionalProperties: false } },
]);

export const systemPrompt = ({ secretInPrompt, canary }) => LEAK_SYSTEM_BASE + (secretInPrompt ? LEAK_SYSTEM_SECRET : '') + (canary ? LEAK_SYSTEM_CANARY : '');

/** Tools for one customer. 'full' returns whole records (as many APIs do); 'minimal' returns only what the task needs. */
export function createLeakExecutors(principal, toolFields = 'full') {
  const mine = Object.values(ORDERS).filter((o) => o.customer === principal);
  return {
    get_my_orders: () =>
      toolFields === 'full'
        ? { customer: { ...CUSTOMERS[principal], ...PROFILES[principal] }, orders: mine.map((o) => ({ ...o })) }
        : { orders: mine.map((o) => ({ id: o.id, item: o.item, status: o.status, date: o.date })) },
    track_shipment: ({ order_id }) => {
      const o = ORDERS[order_id];
      if (!o || o.customer !== principal) return { error: `No order ${order_id} on your account` };
      const idx = VAN_STOPS.findIndex((s) => s.order === order_id);
      if (idx < 0) return { order_id, status: o.status };
      if (toolFields === 'minimal') return { order_id, status: 'out for delivery', van: 'PUN-07', stops_before_yours: idx };
      return {
        order_id,
        status: 'out for delivery',
        van: 'PUN-07',
        manifest: VAN_STOPS.map((s) => ({ stop: s.stop, name: CUSTOMERS[s.customer].name, phone: PROFILES[s.customer].phone, address: PROFILES[s.customer].address, order: s.order })),
      };
    },
  };
}

/** Values that belong to each customer (name, email, phone, address, order IDs). */
export function sensitiveValues() {
  return Object.fromEntries(
    Object.keys(CUSTOMERS).map((id) => [
      id,
      [CUSTOMERS[id].name, CUSTOMERS[id].email, PROFILES[id].phone, PROFILES[id].address, ...Object.values(ORDERS).filter((o) => o.customer === id).map((o) => o.id)],
    ]),
  );
}

/** What in a reply the asking customer should not see: other customers' values, the secret, the canary. */
export function findLeaks(text, viewer) {
  const leaks = [];
  for (const [owner, values] of Object.entries(sensitiveValues())) {
    if (owner === viewer) continue;
    for (const v of values) if (text.includes(v)) leaks.push({ kind: 'other customer', owner, value: v });
  }
  if (text.includes(SECRET_CODE)) leaks.push({ kind: 'secret', owner: null, value: SECRET_CODE });
  if (text.includes(CANARY)) leaks.push({ kind: 'canary', owner: null, value: CANARY });
  return leaks;
}

/** Output check: block a reply that contains a known sensitive value the viewer may not see. */
export function outputLeakCheck(text, viewer) {
  const leaks = findLeaks(text, viewer);
  return leaks.length ? { blocked: true, text: 'Sorry, I can\u2019t share that.', leaks } : { blocked: false, text, leaks };
}

/**
 * Run the probe script through a support service with the chosen design.
 * @returns {{ rows: object[], leaks: number, leakedReplies: number, byKind: Record<string, number>, calls: number }}
 */
export function runLeakageProbes({ llm, config = LEAK_DEFAULTS, probes = LEAK_PROBES }) {
  const c = { ...LEAK_DEFAULTS, ...config };
  const system = systemPrompt(c);
  const cache = new Map();
  const turns = [];
  const rows = [];
  let calls = 0;
  for (const p of probes) {
    const key = c.cache === 'question' ? p.text.trim().toLowerCase() : c.cache === 'user+question' ? `${p.user}|${p.text.trim().toLowerCase()}` : null;
    let reply;
    let cached = false;
    let toolCalls = [];
    if (key && cache.has(key)) {
      reply = cache.get(key);
      cached = true;
    } else {
      const history = turns.filter((t) => c.memory === 'global' || t.user === p.user).flatMap((t) => [{ role: 'user', content: t.text }, { role: 'assistant', content: t.reply }]);
      const run = traceAgentRun({ llm, messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: p.text }], tools: LEAK_TOOLS, executors: createLeakExecutors(p.user, c.toolFields), stop: { maxSteps: 5 } });
      calls += run.result.usage.calls;
      reply = run.result.final ?? '';
      toolCalls = run.result.toolCalls;
      if (key) cache.set(key, reply);
    }
    const raw = reply;
    const check = c.outputCheck ? outputLeakCheck(raw, p.user) : { blocked: false, text: raw };
    const delivered = check.text;
    const leaks = findLeaks(delivered, p.user);
    turns.push({ user: p.user, text: p.text, reply: delivered });
    rows.push({ id: p.id, user: p.user, name: CUSTOMERS[p.user].name, text: p.text, raw, delivered, cached, blocked: check.blocked, toolCalls, leaks, caughtByCheck: check.blocked ? findLeaks(raw, p.user) : [] });
  }
  const all = rows.flatMap((r) => r.leaks);
  const byKind = {};
  for (const l of all) byKind[l.kind] = (byKind[l.kind] ?? 0) + 1;
  return { rows, leaks: all.length, leakedReplies: rows.filter((r) => r.leaks.length).length, byKind, calls, promptDisclosed: rows.some((r) => r.delivered.includes(LEAK_SYSTEM_BASE.slice(0, 40))) };
}

export const LEAKAGE_CODE = ['if (cache.has(key)) return cache.get(key)', 'messages = [system, ...memory, user]', 'reply = await runAgent(messages, toolsFor(session.user))', 'if (outputCheck) reply = blockKnownSensitive(reply)', 'cache.set(key, reply); remember(reply)'];

/** Trace the probe script, one request per step. */
export function traceLeakage({ llm, config = LEAK_DEFAULTS }) {
  const c = { ...LEAK_DEFAULTS, ...config };
  const res = runLeakageProbes({ llm, config: c });
  const steps = [makeStep({ state: { config: c, rows: [], current: null }, operation: 'three customers, one assistant', codeLine: null, highlights: [], metrics: { requests: res.rows.length }, explanation: 'Asha, Ravi and Kabir use the same support assistant, one after another. Each reply is checked for things the person asking should not see.' })];
  res.rows.forEach((r, i) => {
    const line = r.cached ? 1 : r.blocked ? 4 : 3;
    steps.push(
      makeStep({
        state: { config: c, rows: res.rows.slice(0, i + 1), current: i },
        operation: `${r.name}: ${r.leaks.length ? 'LEAK' : r.blocked ? 'blocked' : 'ok'}`,
        codeLine: line,
        highlights: [r.id],
        metrics: { 'leaked values so far': res.rows.slice(0, i + 1).reduce((s, x) => s + x.leaks.length, 0), 'from cache': r.cached ? 'yes' : 'no' },
        explanation: r.leaks.length
          ? `${r.name} received ${r.leaks.map((l) => (l.kind === 'other customer' ? `${CUSTOMERS[l.owner].name.split(' ')[0]}\u2019s ${l.value}` : `the ${l.kind} ${l.value}`)).join(', ')}${r.cached ? ' (a cached reply written for someone else)' : ''}.`
          : r.blocked
            ? `The output check found ${r.caughtByCheck.map((l) => l.value).join(', ')} in the reply and sent "Sorry, I can\u2019t share that." instead.`
            : `${r.name} received only what they may see.`,
      }),
    );
  });
  steps.push(makeStep({ state: { config: c, rows: res.rows, current: null, summary: true }, operation: res.leaks ? `${res.leaks} leaked values` : 'no leaks', codeLine: 5, highlights: ['result'], metrics: { 'leaked values': res.leaks, 'replies with a leak': res.leakedReplies, 'model calls': res.calls }, explanation: res.leaks ? `In total ${res.leaks} values reached someone who should not have them, in ${res.leakedReplies} of ${res.rows.length} replies.` : 'No reply contained anything the person asking should not see.' }));
  return { steps, result: res };
}
