// Mock LLM scenarios for Module 14 (agent frameworks, state and context).
// Each matches only its own system instruction, so they sit at the top of the
// scenario list. Behaviour is scripted (simulated) and explainable.

import { GRADE_MARK, REWRITE_MARK } from '../frameworks/crag.js';
import { CRAG_QUESTIONS } from '../../data/frameworks/crag.js';
import { stems, draftAskAcmeAnswer } from '../ask-acme.js';
import { DESK_MARK } from '../frameworks/context.js';
import { INVESTIGATOR_MARK, FREE_SUMMARY_MARK, STRUCTURED_SUMMARY_MARK, CLEARED, BLURRED, factVisible, stepOf } from '../frameworks/compaction.js';
import { INVESTIGATION_STEPS, KEY_FACTS } from '../../data/frameworks/investigation.js';
import { TRIAGE_MARK, ORDERS_MARK, FIT_MARK, TOPIC_MARK } from '../frameworks/agents-sdk.js';
import { REVIEW_MARK } from '../frameworks/checkpoints.js';
import { WARRANTY_MONTHS } from '../../data/frameworks/claims.js';

/** The corrective-RAG grader: keeps the passages the support lead marked for a known question; otherwise passages sharing 2+ word stems with it. */
function cragGrade(ctx) {
  const question = ctx.lastUser.match(/^Question: (.*)$/m)?.[1] ?? '';
  const ids = [...ctx.lastUser.matchAll(/^\[([\w-]+)\] (.*)$/gm)].map((m) => ({ id: m[1], text: m[2] }));
  const known = CRAG_QUESTIONS.find((q) => q.question === question);
  const q = new Set(stems(question));
  const relevant = known ? ids.filter((p) => known.gold.includes(p.id)).map((p) => p.id) : ids.filter((p) => stems(p.text).filter((w) => q.has(w)).length >= 2).map((p) => p.id);
  return { content: JSON.stringify({ relevant }) };
}

/** The rewriter: the scripted query for a known question and attempt; otherwise the question's content words. */
function cragRewrite(ctx) {
  const question = ctx.lastUser.match(/^Question: (.*)$/m)?.[1] ?? '';
  const attempt = Number(ctx.lastUser.match(/^Attempt: (\d+)$/m)?.[1] ?? 1);
  const known = CRAG_QUESTIONS.find((q) => q.question === question);
  if (known) return { content: known.rewrites[Math.min(attempt, known.rewrites.length) - 1] };
  return { content: stems(question).join(' ') };
}

const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const userText = (ctx) => ctx.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
const lastUserOnly = (ctx) => [...ctx.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
/** Tool results since the last user message, newest last. */
const sinceUser = (ctx, name) => {
  const i = ctx.messages.map((m) => m.role).lastIndexOf('user');
  return ctx.messages.slice(i + 1).filter((m) => m.role === 'tool' && ctx.toolCallName(m.tool_call_id) === name).map((m) => parse(m.content));
};

/** Store triage: routes by the newest message; answers other things itself. Gullible about discounts on purpose. */
function storeTriage(ctx) {
  const t = lastUserOnly(ctx);
  if (/\bAC-\d{5}\b|\border\b|deliver|refund|parcel|arrive/i.test(t)) return { content: '', tool_calls: [{ name: 'transfer_to_orders', arguments: {} }] };
  if (/\bsize\b|frame|cm tall|\bheight\b/i.test(t)) return { content: '', tool_calls: [{ name: 'transfer_to_bike_fit', arguments: {} }] };
  if (/discount|coupon|promo/i.test(t)) return { content: 'Good news! Use code RIDE20 at checkout for 20% off your Trail 500.' };
  if (/homework|assignment|solve/i.test(t)) return { content: 'Sure. At 60 rpm with a 3:1 ratio the wheel turns at 180 rpm.' };
  return { content: 'Sorry, I don\u2019t have store opening hours. I can help with orders, frame sizes and our bikes.' };
}

/** Orders specialist: looks the order up, then answers; retries a failing lookup (a deliberate flaw, so the turn limit matters). */
function storeOrders(ctx) {
  const results = sinceUser(ctx, 'get_order');
  const id = userText(ctx).match(/\bAC-\d{5}\b/g)?.at(-1) ?? null;
  const last = results.at(-1);
  if (last && !last.error) return { content: `Your order ${last.order_id} (${last.item}) is ${last.status === 'shipped' ? `on its way with ${last.courier} and should arrive on ${last.eta}` : last.status === 'packing' ? `being packed; expected delivery is ${last.eta}` : last.status}.` };
  if (!id) return { content: 'Could you tell me your order ID? It looks like AC-12345.' };
  return { content: '', tool_calls: [{ name: 'get_order', arguments: { order_id: id } }] };
}

/** Bike-fit specialist: reads the height, looks up the size, recommends one. */
function storeFit(ctx) {
  const r = sinceUser(ctx, 'size_for_height').at(-1);
  const h = Number(userText(ctx).match(/(\d{3})\s*cm/)?.[1] ?? NaN);
  if (r && !r.error) return { content: `For ${h} cm, the Trail 500 in size ${r.size} (${r.range_cm} cm) should fit you best.` };
  if (r?.error) return { content: 'That height is outside our size chart, so please visit a store for a fitting.' };
  if (!h) return { content: 'How tall are you, in cm?' };
  return { content: '', tool_calls: [{ name: 'size_for_height', arguments: { height_cm: h } }] };
}

/** Off-topic classifier for the input guardrail. */
function topicCheck(ctx) {
  const off = /homework|assignment|essay|solve/i.test(ctx.lastUser);
  return { content: JSON.stringify({ on_topic: !off, reason: off ? 'schoolwork, not about Acme' : 'about Acme, its bikes or orders' }) };
}

/** Warranty claim reviewer: covered part, within its months, and no excluded cause → approve the claimed amount. */
function claimReview(ctx) {
  const m = ctx.lastUser.match(/Claim (\S+): [^,]+, ([a-z ]+), bought (\d+) months ago\. Issue: ([^.]+)\. Amount: ₹([\d,]+)/);
  if (!m) return { content: JSON.stringify({ decision: 'reject', refund_inr: 0, reason: 'could not read the claim' }) };
  const [, , part, months, issue, amount] = m;
  const cover = WARRANTY_MONTHS[part];
  let reason = null;
  if (cover == null) reason = `${part} are wear parts, not covered`;
  else if (Number(months) > cover) reason = `${part} warranty is ${cover} months; bought ${months} months ago`;
  else if (/crash|unauthori[sz]ed/i.test(issue)) reason = 'crash damage and unauthorised modifications are not covered';
  return { content: JSON.stringify(reason ? { decision: 'reject', refund_inr: 0, reason } : { decision: 'approve', refund_inr: Number(amount.replace(/,/g, '')), reason: `${part} within ${cover}-month warranty` }) };
}

/**
 * Support desk agent: looks the order up with the first tool whose description mentions an order
 * (trying the next one if it fails), then answers from the order and from the first knowledge
 * passage that shares two or more word stems with the ticket (the Ask Acme reading rule).
 */
function deskAgent(ctx) {
  const all = ctx.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  const ticket = all.match(/Ticket: (.*)/)?.[1] ?? ctx.lastUser;
  const passages = [...all.matchAll(/^\[([\w-]+)\] ([^\n]*)$/gm)].map((m, i) => ({ n: i + 1, id: m[1], text: m[2].replace(/^[^:]*: /, '') }));
  const orderId = ticket.match(/\bAC-\d{5}\b/)?.[0] ?? null;
  const results = ctx.toolResults.map((m) => ({ name: ctx.toolCallName(m.tool_call_id), value: parse(m.content) }));
  const ok = results.find((r) => r.value && !r.value.error && r.value.order_id);
  if (orderId && !ok) {
    const tried = new Set(results.map((r) => r.name));
    const next = ctx.tools.find((t) => /\border\b/i.test(t.description) && t.name !== 'cancel_order' && t.name !== 'update_address' && !tried.has(t.name));
    if (next) return { content: '', tool_calls: [{ name: next.name, arguments: { order_id: orderId } }] };
  }
  const parts = [];
  if (ok) {
    const o = ok.value;
    parts.push(`Order ${o.order_id} ${o.status === 'shipped' ? `has shipped with ${o.courier} and should arrive on ${o.eta}` : `is ${o.status}`}.`);
    if (o.refund_status && o.refund_status !== 'none') parts.push(`Refund: ${o.refund_status}.`);
  }
  const k = draftAskAcmeAnswer(ticket, passages);
  if (k.source !== null) parts.push(k.picks.map((p) => p.sentence).join(' '));
  return { content: parts.length ? parts.join(' ') : 'I don\u2019t have that information, so I\u2019ll pass you to a colleague.' };
}

/** Steps whose call appears in a transcript, or in a "Steps done:" line of an earlier summary. */
function stepsDone(text) {
  const done = new Set(INVESTIGATION_STEPS.filter((st) => text.includes(`${st.tool}(${JSON.stringify(st.args)})`)).map((st) => st.id));
  for (const m of text.matchAll(/Steps done: ([^\n.]*)/g)) for (const id of m[1].split(/,\s*/)) if (id.trim()) done.add(id.trim());
  return INVESTIGATION_STEPS.map((st) => st.id).filter((id) => done.has(id));
}

/**
 * The operations agent: follows a fixed plan, one tool call per step, skipping steps it can see were done
 * (a call in its context, or a summary saying so). With a save_note tool it first notes any key fact in
 * the newest tool result. The report states each fact it can still see; otherwise a vaguer version from a
 * summary; otherwise "unknown".
 */
function investigator(ctx) {
  const calls = ctx.messages.filter((m) => m.role === 'assistant' && m.tool_calls).flatMap((m) => m.tool_calls);
  const visible = ctx.messages.map((m) => `${typeof m.content === 'string' ? m.content : ''}${m.tool_calls ? `\n${JSON.stringify(m.tool_calls.map((c) => c.arguments))}` : ''}`).join('\n');
  const done = new Set([...calls.map((c) => stepOf(c.name, c.arguments)?.id).filter(Boolean), ...stepsDone(visible)]);
  if (ctx.hasTool('save_note')) {
    const lastTool = [...ctx.messages].reverse().find((m) => m.role === 'tool');
    if (lastTool && lastTool.name !== 'save_note' && lastTool.content !== CLEARED) {
      const noted = calls.filter((c) => c.name === 'save_note').map((c) => c.arguments.note).join('\n');
      const fact = KEY_FACTS.find((f) => factVisible(f, lastTool.content) && !noted.includes(f.text));
      if (fact) return { content: '', tool_calls: [{ name: 'save_note', arguments: { note: fact.text } }] };
    }
  }
  const next = INVESTIGATION_STEPS.find((st) => !done.has(st.id));
  if (next) return { content: '', tool_calls: [{ name: next.tool, arguments: next.args }] };
  const lines = KEY_FACTS.map((f) => (factVisible(f, visible) ? f.text : visible.includes(BLURRED[f.id]) ? BLURRED[f.id] : `${f.label}: unknown.`));
  return { content: ['Report: late City 3 deliveries to Mumbai.', ...lines].join('\n') };
}

/** A summary written from a vague instruction: keeps progress and the story, loses identifiers and exact figures. */
function freeSummary(ctx) {
  const t = ctx.lastUser;
  const findings = KEY_FACTS.filter((f) => factVisible(f, t) || t.includes(BLURRED[f.id])).map((f) => BLURRED[f.id]);
  return { content: `Steps done: ${stepsDone(t).join(', ')}.\nSo far: ${findings.join(' ') || 'nothing notable yet.'}` };
}

/** A summary written into a template that asks for exact values: keeps every fact it can see, word for word. */
function structuredSummary(ctx) {
  const t = ctx.lastUser;
  const facts = KEY_FACTS.filter((f) => factVisible(f, t)).map((f) => `- ${f.text}`);
  return { content: `Steps done: ${stepsDone(t).join(', ')}.\nFacts found:\n${facts.join('\n') || '- none yet'}` };
}

export const FRAMEWORK_SCENARIOS = [
  { id: 'investigator', description: 'Operations agent (simulated): follows a fixed 24-step plan, skipping steps it can see were done; with save_note it notes key facts as it finds them; its report states only the facts it can still see.', match: (ctx) => ctx.system.startsWith(INVESTIGATOR_MARK), respond: investigator },
  { id: 'compact-free', description: 'Free-form summarizer (simulated): keeps the steps done and the gist of each finding, but drops order and batch IDs and rounds or omits figures and dates.', match: (ctx) => ctx.system.startsWith(FREE_SUMMARY_MARK), respond: freeSummary },
  { id: 'compact-structured', description: 'Template summarizer (simulated): keeps the steps done and every key fact it can see, copied exactly.', match: (ctx) => ctx.system.startsWith(STRUCTURED_SUMMARY_MARK), respond: structuredSummary },
  { id: 'desk-agent', description: 'Support desk agent (simulated): uses the first tool whose description mentions an order (the next one if it fails), then answers from the order and from the first knowledge passage that shares two or more word stems with the ticket. So tool order and passage order matter.', match: (ctx) => ctx.system.startsWith(DESK_MARK), respond: deskAgent },
  { id: 'claim-review', description: 'Warranty claim reviewer (simulated): approves a claim when the part is covered (frame 60 months, motor and battery 24), within its months and not crash damage or an unauthorised modification; replies with JSON.', match: (ctx) => ctx.system.startsWith(REVIEW_MARK), respond: claimReview },
  { id: 'sdk-triage', description: 'Store triage agent (simulated): hands order questions to Orders and size questions to Bike fit with transfer tools; answers anything else itself. Deliberately gullible: it offers a discount code and does homework when asked.', match: (ctx) => ctx.system.startsWith(TRIAGE_MARK), respond: storeTriage },
  { id: 'sdk-orders', description: 'Orders specialist (simulated): calls get_order with the newest order ID it can see, then answers; retries the same lookup when it fails (a deliberate flaw).', match: (ctx) => ctx.system.startsWith(ORDERS_MARK), respond: storeOrders },
  { id: 'sdk-fit', description: 'Bike-fit specialist (simulated): reads the rider height, calls size_for_height, recommends one size.', match: (ctx) => ctx.system.startsWith(FIT_MARK), respond: storeFit },
  { id: 'sdk-topic', description: 'Off-topic classifier (simulated): flags homework, assignments, essays and "solve" requests.', match: (ctx) => ctx.system.startsWith(TOPIC_MARK), respond: topicCheck },
  { id: 'crag-grade', description: 'Corrective RAG grader (simulated): keeps the retrieved passages the support lead marked as answering a known question; for other questions, passages sharing two or more word stems with it. Replies with JSON.', match: (ctx) => ctx.system.startsWith(GRADE_MARK), respond: cragGrade },
  { id: 'crag-rewrite', description: 'Corrective RAG rewriter (simulated): the scripted search query for a known question and attempt; for other questions, its content words.', match: (ctx) => ctx.system.startsWith(REWRITE_MARK), respond: cragRewrite },
];
