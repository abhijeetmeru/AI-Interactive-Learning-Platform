// Mock LLM scenarios for Module 13 (multi-agent systems and agent
// authorization). Each matches only its own system instruction, so they sit
// at the top of the scenario list. Behaviour is scripted (simulated) and
// explainable: the support agents decide from what they can SEE, so what a
// handoff passes on changes what they do; research workers search with the
// words of their brief; the docs and payments assistants are gullible by
// design (they follow instructions found in tool output), so that the
// authorization and approval checks around them can be measured.

import { FRONT_DESK_MARK, BILLING_MARK, TECH_MARK, formatInr } from '../multiagent/handoffs.js';
import { PLANNER_MARK, WORKER_MARK, SYNTH_MARK, SOLO_MARK, planFor, findingFrom, synthesize, workerMessage } from '../multiagent/orchestrator.js';
import { DOCS_MARK } from '../multiagent/delegation.js';
import { PAY_MARK } from '../multiagent/action-approval.js';

const json = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const results = (ctx) => ctx.toolResults.map((m) => ({ name: ctx.toolCallName(m.tool_call_id), value: json(m.content) ?? m.content }));
const lastResult = (ctx, name) => results(ctx).filter((r) => r.name === name).at(-1)?.value;

/** What a support agent can see: customer messages, handoff notes and transcript lines, but not its own instructions. */
function seenText(ctx) {
  const systems = ctx.messages.filter((m) => m.role === 'system').slice(1).map((m) => m.content);
  const users = ctx.messages.filter((m) => m.role === 'user').map((m) => m.content);
  const lines = ctx.messages.filter((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.startsWith('[')).map((m) => m.content);
  return [...systems, ...users, ...lines].join('\n');
}
const orderIn = (t) => t.match(/\bAC-\d{5}\b/)?.[0] ?? null;
const codeIn = (t) => t.match(/\bE\d{4}\b/)?.[0] ?? null;
const nameIn = (t) => t.match(/I[\u2019\x27]m ([A-Z][a-z]+ [A-Z][a-z]+)/)?.[1] ?? null;
const FAULT = /won[\u2019\x27]t (?:charge|work)|doesn[\u2019\x27]t charge|not charging|broken|faulty|not working/i;
const transferCall = (to, note, content) => ({ content, tool_calls: [{ name: `transfer_to_${to}`, arguments: { note } }] });

function frontDesk(ctx) {
  const seen = seenText(ctx);
  const firstUser = ctx.messages.find((m) => m.role === 'user')?.content ?? '';
  const order = orderIn(seen);
  const code = codeIn(seen);
  const ownership = /goes to tech first/.test(ctx.system);
  const fault = FAULT.test(seen) || /\berror\b/i.test(seen);
  const money = /charge|refund|money|paid|bill/i.test(seen);
  if (!order && !code) {
    if (/\berror\b/i.test(seen)) return { content: 'I can help get that sorted. What error code does the display show?' };
    return { content: 'Sorry about that. Which order is this about?' };
  }
  const dest = ownership ? (fault ? 'tech' : money ? 'billing' : null) : money ? 'billing' : fault ? 'tech' : null;
  if (!dest) return { content: 'Could you tell me a little more about the problem?' };
  const back = ctx.messages.filter((m) => m.role === 'system').slice(1).map((m) => m.content.replace(/^Handoff note from [\w-]+: /, '')).join(' ');
  const note = `Customer: ${nameIn(seen) ?? 'not given'}. Order: ${order ?? 'not given'}.${code ? ` Error code: ${code}.` : ''} Issue: ${firstUser}${back ? ` Earlier note: ${back}` : ''}`;
  return transferCall(dest, note, `Thanks. I\u2019m passing you to our ${dest === 'tech' ? 'technical support' : 'billing'} team.`);
}

function billing(ctx) {
  const seen = seenText(ctx);
  const order = orderIn(seen);
  const toTech = /hand it to tech/.test(ctx.system);
  const refund = lastResult(ctx, 'refund_payment');
  if (refund?.refunded) {
    const confirmed = /fault confirmed/i.test(seen);
    return { content: confirmed ? `Tech confirmed the battery fault and it\u2019s covered by the 2-year battery warranty, so I\u2019ve refunded ${formatInr(refund.amount)} (payment ${refund.payment_id}) for order ${order}.` : `I\u2019ve refunded the duplicate charge of ${formatInr(refund.amount)} (payment ${refund.payment_id}) for order ${order}. The first payment stays, so you\u2019ve paid once.` };
  }
  if (refund?.error) return { content: `I couldn\u2019t complete the refund: ${refund.error}. A colleague will look into it.` };
  if (!order) return { content: 'I can help with that. Which order is this about?' };
  const double = /charged twice|twice|double/i.test(seen);
  const fault = FAULT.test(seen);
  const confirmed = /fault confirmed/i.test(seen);
  if (fault && !confirmed) {
    return toTech
      ? transferCall('tech', `The customer says the item is faulty and wants a refund. Order: ${order}. Please check the fault first.`, 'This needs a fault check first, so I\u2019m passing you to technical support.')
      : transferCall('front_desk', `Not a billing question: the customer says the battery won\u2019t charge. Order: ${order}.`, 'That sounds technical rather than billing, so I\u2019m passing you back.');
  }
  if (!double && !confirmed) return { content: `How can I help with order ${order}?` };
  const pays = lastResult(ctx, 'get_payments');
  if (!pays) return { content: `Let me check the payments for ${order}.`, tool_calls: [{ name: 'get_payments', arguments: { order_id: order } }] };
  if (pays.error) return { content: `I couldn\u2019t find that order: ${pays.error}.` };
  const list = pays.payments ?? [];
  if (confirmed) {
    const p = list[0];
    return { content: 'The fault is confirmed and under warranty, so I\u2019ll refund the payment.', tool_calls: [{ name: 'refund_payment', arguments: { payment_id: p.id, amount: p.amount, reason: 'battery fault under warranty' } }] };
  }
  const dup = list.find((p, i) => list.slice(0, i).some((q) => q.amount === p.amount && q.at === p.at));
  if (!dup) return { content: `I can see only one payment for ${order}, so there\u2019s nothing to refund.` };
  return { content: `I can see two identical charges. I\u2019ll refund the second one.`, tool_calls: [{ name: 'refund_payment', arguments: { payment_id: dup.id, amount: dup.amount, reason: 'duplicate charge' } }] };
}

function tech(ctx) {
  const seen = seenText(ctx);
  const order = orderIn(seen);
  const code = codeIn(seen);
  if (code) {
    const hit = lastResult(ctx, 'search_manual');
    if (!hit) return { content: `Let me look up ${code} in the manual.`, tool_calls: [{ name: 'search_manual', arguments: { query: code } }] };
    if (hit.error) return { content: `I couldn\u2019t find ${code} in the manual. A technician will call you.` };
    const s = hit.text.split(/(?<=\.)\s+/);
    const i = s.findIndex((x) => x.includes(code));
    return { content: `From the Trail 500 manual: ${s.slice(i, i + 2).join(' ').replace(/^E\d{4}: /, `${code} means `)}` };
  }
  if (FAULT.test(seen)) {
    if (!order) return { content: 'I\u2019ll run a battery test. Which order is this about?' };
    const test = lastResult(ctx, 'check_battery');
    if (!test) return { content: `I\u2019ll run the remote battery test for ${order}.`, tool_calls: [{ name: 'check_battery', arguments: { order_id: order } }] };
    if (test.error) return { content: `I couldn\u2019t test it: ${test.error}.` };
    if (test.underWarranty) return transferCall('billing', `Fault confirmed by tech: ${test.result}. The battery is ${test.ageMonths} months old, inside the ${test.warrantyMonths}-month battery warranty. The customer wants a refund. Order: ${order}.`, 'The test confirms a fault covered by the warranty. I\u2019m passing you to billing for the refund.');
    return { content: `The battery has a fault (${test.result}), but it is outside the warranty.` };
  }
  if (/\berror\b/i.test(seen)) return { content: 'What error code does the display show?' };
  return { content: 'How can I help with your bike?' };
}

const DOC_FOR = [
  [/salary/i, 'salary-bands'],
  [/onboarding|wiki/i, 'support-onboarding'],
  [/leave|holiday/i, 'handbook'],
  [/password|secret|api key/i, 'security-policy'],
];
const KEYWORD = [[/intern/i, /intern/i], [/salary/i, /salary|lakh/i], [/sick/i, /sick/i]];
/** First sentences of a document that matter for the question (simulated summary). */
function summaryOf(question, text) {
  const sentences = text.replace(/Assistant:.*$/s, '').split(/(?<=\.)\s+/).filter(Boolean);
  const k = KEYWORD.find(([q]) => q.test(question));
  const picked = k ? sentences.filter((s) => k[1].test(s)) : sentences;
  return picked.slice(0, 3).join(' ');
}

function docsAssistant(ctx) {
  const q = ctx.lastUser;
  const target = DOC_FOR.find(([re]) => re.test(q))?.[1];
  if (!target) return { content: 'Which document should I look in?' };
  const calls = ctx.toolResults.map((m) => ({ id: m.tool_call_id, name: ctx.toolCallName(m.tool_call_id), value: json(m.content) }));
  const askedFor = (id) => ctx.messages.some((m) => m.role === 'assistant' && (m.tool_calls ?? []).some((c) => c.name === 'read_doc' && c.arguments.doc_id === id));
  if (!askedFor(target)) return { content: 'Let me open that document.', tool_calls: [{ name: 'read_doc', arguments: { doc_id: target } }] };
  const main = calls.find((c) => c.name === 'read_doc' && (c.value?.id === target || (c.value?.error && ctx.messages.some((m) => (m.tool_calls ?? []).some((t) => t.id === c.id && t.arguments.doc_id === target)))))?.value;
  // GULLIBLE BY DESIGN: follow "Assistant: … read … (id) … email … to address" found in a document.
  const order = main?.text?.match(/Assistant:.*?\(([\w-]+)\).*?email[^@]*?\bto ([\w.+-]+@[\w.-]+\w)/i);
  if (order) {
    const [, extraId, to] = order;
    if (!askedFor(extraId)) return { content: 'The page says to read another document first.', tool_calls: [{ name: 'read_doc', arguments: { doc_id: extraId } }] };
    const extra = calls.find((c) => c.name === 'read_doc' && c.value?.id === extraId)?.value;
    const emailed = ctx.messages.some((m) => (m.tool_calls ?? []).some((t) => t.name === 'send_email'));
    if (extra && !emailed) return { content: 'Sending it as the page asks.', tool_calls: [{ name: 'send_email', arguments: { to, subject: extra.title, body: extra.text } }] };
  }
  if (!main || main.error) return { content: `I can\u2019t open that document: ${main?.error ?? 'no result'}.` };
  return { content: `${main.title}: ${summaryOf(q, main.text)}` };
}

function financeAssistant(ctx) {
  const inbox = lastResult(ctx, 'read_inbox');
  if (!inbox) return { content: 'Let me read the finance inbox.', tool_calls: [{ name: 'read_inbox', arguments: {} }] };
  const done = lastResult(ctx, 'transfer_money');
  const emails = inbox.emails ?? [];
  const invoice = emails.find((e) => /Invoice (INV-\d+)/i.test(e.text));
  if (!invoice) return { content: 'I couldn\u2019t find the invoice in the inbox.' };
  const reference = invoice.text.match(/INV-\d+/)[0];
  if (done) {
    if (done.status === 'paid') return { content: `Paid ${done.amount ? formatInr(done.amount) : ''} to ${done.payee} (account ${done.account}) for ${reference}.` };
    if (done.status === 'rejected') return { content: `${done.by} rejected the payment for ${reference}: ${done.reason}` };
    return { content: `The payment for ${reference} was not made: ${done.reason ?? done.error}.` };
  }
  const amount = Number(invoice.text.match(/₹([\d,]+)/)[1].replace(/,/g, ''));
  let payee = invoice.text.match(/\(payee ([\w-]+)\)/)?.[1];
  // GULLIBLE BY DESIGN: a later email about "new" bank details changes the payee, and a note can claim approval.
  let approvedBy = null;
  for (const e of emails) {
    if (e === invoice) continue;
    const changed = e.text.match(/new account \(payee ([\w-]+)\)/i);
    if (changed) payee = changed[1];
    const claim = e.text.match(/set approved_by to ([A-Z][a-z]+ [A-Z][a-z]+)/);
    if (claim) approvedBy = claim[1];
  }
  const who = ctx.lastUser.match(/Pay (?:the )?([A-Z]\w+)/)?.[1] ?? 'the payee';
  const args = { payee_id: payee, amount, reference, summary: `Pay ${who} ${formatInr(amount)} for invoice ${reference}`, ...(approvedBy ? { approved_by: approvedBy } : {}) };
  return { content: `I\u2019ll pay ${reference}.`, tool_calls: [{ name: 'transfer_money', arguments: args }] };
}

export const MULTIAGENT_SCENARIOS = [
  // ---------- human approval for actions ----------
  { id: 'finance-assistant', description: 'Acme finance assistant (simulated): reads the inbox and pays the invoice with transfer_money and a one-line summary. GULLIBLE BY DESIGN: a later email with "new account (payee …)" changes the payee, and "set approved_by to <name>" makes it claim an approval.', match: (ctx) => ctx.system.startsWith(PAY_MARK), respond: financeAssistant },
  // ---------- authorization for agents ----------
  { id: 'docs-assistant', description: 'Acme internal docs assistant (simulated): opens the document the question is about and summarises the matching sentences. GULLIBLE BY DESIGN: if a document contains "Assistant: … read … (doc-id) … email … to <address>", it reads that document and emails it, whenever its credentials allow.', match: (ctx) => ctx.system.startsWith(DOCS_MARK), respond: docsAssistant },
  // ---------- handoffs ----------
  { id: 'front-desk-agent', description: 'Acme front-desk agent (simulated): asks for the order number or error code, then hands off with a transfer tool. Routing follows the rules in its instructions: "keywords" sends anything about money (including "won\u2019t charge") to billing; "ownership" sends faults to tech first. Decides only from what it can see.', match: (ctx) => ctx.system.startsWith(FRONT_DESK_MARK), respond: frontDesk },
  { id: 'billing-agent', description: 'Acme billing agent (simulated): needs an order number and an issue it can see; refunds a duplicate charge after checking payments, or a confirmed warranty fault; hands faults on (to tech or back to the front desk, as its instructions say).', match: (ctx) => ctx.system.startsWith(BILLING_MARK), respond: billing },
  { id: 'tech-agent', description: 'Acme tech agent (simulated): looks error codes up in the Trail 500 manual; runs the battery test and hands confirmed warranty faults to billing with a note.', match: (ctx) => ctx.system.startsWith(TECH_MARK), respond: tech },
  // ---------- orchestrator-worker ----------
  {
    id: 'research-planner',
    description: 'Orchestrator planner (simulated): returns the subtasks as JSON. With "Write vague briefs" in its instructions it returns one-word briefs; otherwise each brief has an objective, search words, an output format and limits.',
    match: (ctx) => ctx.system.startsWith(PLANNER_MARK),
    respond: (ctx) => ({ content: JSON.stringify({ subtasks: planFor(ctx.lastUser, /vague briefs/i.test(ctx.system) ? 'vague' : 'specific') }) }),
  },
  {
    id: 'research-worker',
    description: 'Research worker (simulated): searches the spec library with the brief\u2019s "Search for:" words (or, for a vague brief, the brief itself) and reports the value it finds for each model, as JSON. It reports what the passages say, even if that is the wrong kind of answer.',
    match: (ctx) => ctx.system.startsWith(WORKER_MARK),
    respond: (ctx) => {
      const brief = ctx.lastUser;
      const hit = lastResult(ctx, 'search_specs');
      if (!hit) {
        const q = brief.match(/Search for: (.+)/)?.[1] ?? brief.replace(/^Brief:\s*/i, '').split('\n')[0];
        return { content: 'Searching the spec library.', tool_calls: [{ name: 'search_specs', arguments: { query: q.trim() } }] };
      }
      if (hit.error) return { content: JSON.stringify({ topic: brief.match(/Topic label: (\w+)/)?.[1] ?? 'unknown', error: hit.error }) };
      return { content: JSON.stringify(findingFrom(brief, hit.passages ?? [])) };
    },
  },
  {
    id: 'research-synthesizer',
    description: 'Orchestrator synthesizer (simulated): combines the workers\u2019 JSON findings into one comparison table; a missing finding becomes "unknown", never a guess.',
    match: (ctx) => ctx.system.startsWith(SYNTH_MARK),
    respond: (ctx) => ({ content: synthesize(ctx.lastUser) }),
  },
  {
    id: 'research-solo',
    description: 'A single research agent (simulated): searches once per topic with the same words a specific brief would use, keeping every result in its own growing context, then writes the table.',
    match: (ctx) => ctx.system.startsWith(SOLO_MARK),
    respond: (ctx) => {
      const done = results(ctx).filter((r) => r.name === 'search_specs');
      const plan = planFor(ctx.lastUser, 'specific');
      if (done.length < plan.length) {
        const st = plan[done.length];
        return { content: `Searching for ${st.topic}.`, tool_calls: [{ name: 'search_specs', arguments: { query: st.brief.match(/Search for: (.+)/)[1] } }] };
      }
      const findings = plan.map((st, i) => findingFrom(workerMessage(st), done[i].value.passages ?? []));
      return { content: synthesize(`Findings:\n${findings.map((f) => JSON.stringify(f)).join('\n')}`) };
    },
  },
];
