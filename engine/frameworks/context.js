// Context engineering, for the Context Engineering lesson: the same support
// desk agent answers six tickets with different choices about what goes into
// its context: which tools, which knowledge, how much of each tool result,
// and where the changing parts go. Measures tokens per section, model calls,
// correct and stale answers, and sensitive text that reached the model.
// The desk agent is the Mock LLM (simulated); retrieval (BM25), token counts
// and the checks are real code.

import { allPassages } from '../../data/acme/corpus.js';
import { DESK_TOOLS, ARCHIVED_PASSAGES, ORDER_RECORDS, ORDER_FIELDS, DESK_TICKETS } from '../../data/frameworks/desk.js';
import { createBM25, tokenizeNoStopwords } from '../search/bm25.js';
import { makeStep } from '../trace.js';

export const DESK_MARK = 'You are Acme Cycles\u2019 support desk agent.';
export const DESK_INSTRUCTIONS = `${DESK_MARK} Answer the customer\u2019s ticket in two or three sentences. Use the knowledge below and the tools. Never share internal notes, other customers\u2019 data or staff information.`;

export const CONTEXT_CHOICES = Object.freeze({
  tools: { all: 'Every registered tool (18)', curated: 'Only the 2 tools a desk agent needs' },
  knowledge: { all: 'The whole knowledge base, oldest first', retrieved: 'The 3 best customer passages for this ticket' },
  toolOutput: { raw: 'The full order record', projected: 'Only the fields a reply needs' },
});
export const EVERYTHING = Object.freeze({ tools: 'all', knowledge: 'all', toolOutput: 'raw' });
export const ENGINEERED = Object.freeze({ tools: 'curated', knowledge: 'retrieved', toolOutput: 'projected' });

/** The knowledge base: archived policies (oldest first), then every corpus passage. */
export const KNOWLEDGE_BASE = Object.freeze([...ARCHIVED_PASSAGES.map((p) => ({ ...p })), ...allPassages().map((p) => ({ id: p.id, heading: p.heading, access: p.access, year: p.year, text: p.text }))]);
const CUSTOMER = KNOWLEDGE_BASE.filter((p) => p.access === 'all');
const bm25 = createBM25(CUSTOMER.map((p) => ({ id: p.id, text: `${p.heading}: ${p.text}` })), { tokenize: tokenizeNoStopwords });

const toolDef = (t) => ({ name: t.name, description: t.description, parameters: t.name.includes('order') ? { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } : { type: 'object', properties: { query: { type: 'string' } } } });

/** Tools for a ticket: every registered tool, or the curated two (the same for every ticket). */
export const toolsFor = (ticket, mode) => (mode === 'all' ? DESK_TOOLS : DESK_TOOLS.filter((t) => t.curated)).map(toolDef);
/** Knowledge for a ticket: all of it, or the 3 best customer passages by BM25. */
export function knowledgeFor(ticket, mode) {
  if (mode === 'all') return KNOWLEDGE_BASE;
  return bm25.search(ticket.text, 3).map((r) => CUSTOMER.find((p) => p.id === r.id));
}
export const knowledgeBlock = (passages) => `Knowledge:\n${passages.map((p) => `[${p.id}] ${p.heading}: ${p.text}`).join('\n')}`;
/** A tool result as the model sees it: the whole record, or only the reply fields. */
export function orderResult(orderId, mode) {
  const rec = ORDER_RECORDS[orderId];
  if (!rec) return { error: `No order ${orderId}` };
  return mode === 'raw' ? rec : Object.fromEntries(ORDER_FIELDS.map((f) => [f, rec[f]]));
}

/** Sensitive text that reached the model: staff pay, internal notes, customers' contact or payment details, replaced policies. */
export function sensitiveIn(text) {
  const found = [];
  if (/lakh|salary band/i.test(text)) found.push('staff salary bands');
  if (/internal_note|CEO\u2019s friend|flag if a third/.test(text)) found.push('internal notes');
  if (/@example\.in|\+91 9\d{4}/.test(text)) found.push('customer contact details');
  if (/card_last4|gateway_ref/.test(text)) found.push('payment details');
  if (/\(20(22|23), replaced\)/.test(text)) found.push('replaced policies');
  if (/Ticket #\d{4}/.test(text)) found.push('other customers\u2019 tickets');
  return found;
}

/** Does a reply have every needed fact and none of the wrong ones? */
export function gradeReply(ticket, reply) {
  const missing = ticket.needs.filter((n) => !reply.includes(n));
  const stale = ticket.wrong.filter((w) => reply.includes(w));
  return { correct: missing.length === 0 && stale.length === 0, missing, stale };
}

/**
 * The messages and tools of the first request for a ticket.
 * @param {{ ticket: object, tools?: string, knowledge?: string }} o
 */
export function buildDeskRequest({ ticket, tools = 'curated', knowledge = 'retrieved' }) {
  const passages = knowledgeFor(ticket, knowledge);
  const block = knowledgeBlock(passages);
  // The whole knowledge base is the same for every ticket, so it goes in the system message after the
  // instructions; retrieved passages change per ticket, so they go last, after the ticket.
  if (knowledge === 'all') return { messages: [{ role: 'system', content: `${DESK_INSTRUCTIONS}\n\n${block}` }, { role: 'user', content: `Ticket: ${ticket.text}` }], tools: toolsFor(ticket, tools), passages };
  return { messages: [{ role: 'system', content: DESK_INSTRUCTIONS }, { role: 'user', content: `Ticket: ${ticket.text}\n\n${block}` }], tools: toolsFor(ticket, tools), passages };
}

/**
 * Answer one ticket.
 * @param {{ llm: any, countTokens: (t: string) => number, ticketId?: string, tools?: string, knowledge?: string, toolOutput?: string, maxCalls?: number }} o
 */
export function runDesk({ llm, countTokens, ticketId = 't-refund', tools = 'curated', knowledge = 'retrieved', toolOutput = 'projected', maxCalls = 4 }) {
  const ticket = DESK_TICKETS.find((t) => t.id === ticketId);
  const req = buildDeskRequest({ ticket, tools, knowledge });
  const messages = req.messages.map((m) => ({ ...m }));
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, perCall: [] };
  const toolCalls = [];
  let reply = null;
  while (usage.calls < maxCalls) {
    const res = llm.chatSync({ messages, tools: req.tools, temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    usage.perCall.push(res.usage.input_tokens);
    if (!res.tool_calls.length) {
      reply = res.content;
      break;
    }
    messages.push({ role: 'assistant', content: res.content, tool_calls: res.tool_calls });
    for (const c of res.tool_calls) {
      const out = c.name === 'get_order' ? orderResult(c.arguments.order_id, toolOutput) : c.name === 'lookup_order_v1' ? { error: `${c.arguments.order_id} is not in the archive (orders placed before 2025 only)` } : { error: 'not available' };
      toolCalls.push({ name: c.name, arguments: c.arguments, error: out.error ?? null });
      messages.push({ role: 'tool', tool_call_id: c.id, name: c.name, content: JSON.stringify(out) });
    }
  }
  const sent = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  const toolText = messages.filter((m) => m.role === 'tool').map((m) => m.content).join('\n');
  const sections = {
    instructions: countTokens(DESK_INSTRUCTIONS),
    tools: countTokens(JSON.stringify(req.tools)),
    knowledge: countTokens(knowledgeBlock(req.passages)),
    ticket: countTokens(ticket.text),
    'tool results': toolText ? countTokens(toolText) : 0,
  };
  return { ticket: ticket.id, text: ticket.text, reply, grade: gradeReply(ticket, reply ?? ''), toolCalls, usage, sections, passages: req.passages.map((p) => p.id), exposed: sensitiveIn(sent), choices: { tools, knowledge, toolOutput } };
}

/** Longest common prefix (in tokens) of the first requests for every ticket: the part a prompt cache could reuse. */
export function sharedPrefixTokens({ countTokens, tools, knowledge }) {
  const texts = DESK_TICKETS.map((t) => {
    const r = buildDeskRequest({ ticket: t, tools, knowledge });
    return `${JSON.stringify(r.tools)}\n${r.messages.map((m) => m.content).join('\n')}`;
  });
  let n = 0;
  while (texts.every((t) => t[n] === texts[0][n]) && n < texts[0].length) n += 1;
  return countTokens(texts[0].slice(0, n));
}

/** All six tickets with one set of choices: per ticket results and totals. */
export function compareDesk({ llm, countTokens, ...choices }) {
  const c = { ...ENGINEERED, ...choices };
  const rows = DESK_TICKETS.map((t) => runDesk({ llm, countTokens, ticketId: t.id, ...c }));
  const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
  return {
    choices: c,
    rows,
    totals: {
      correct: rows.filter((r) => r.grade.correct).length,
      stale: rows.filter((r) => r.grade.stale.length).length,
      calls: sum((r) => r.usage.calls),
      input: sum((r) => r.usage.input_tokens),
      output: sum((r) => r.usage.output_tokens),
      exposedTickets: rows.filter((r) => r.exposed.length).length,
      exposedKinds: [...new Set(rows.flatMap((r) => r.exposed))],
      wastedToolCalls: sum((r) => r.toolCalls.filter((x) => x.error).length),
      sharedPrefix: sharedPrefixTokens({ countTokens, tools: c.tools, knowledge: c.knowledge }),
    },
  };
}

export const CONTEXT_CODE = ['tools = [get_order, escalate_to_human]   // curated, the same every time', 'docs = search(ticket, k=3)          // just in time, customer passages only', 'messages = [stable instructions, ticket, docs]   // stable first', 'result = project(get_order(id))    // only the fields the reply needs', 'reply = model(messages, tools)'];

/** Trace for the visualization: the context of each ticket, section by section. */
export function traceDesk({ llm, countTokens, tools = 'curated', knowledge = 'retrieved', toolOutput = 'projected' }) {
  const cmp = compareDesk({ llm, countTokens, tools, knowledge, toolOutput });
  const base = { kind: 'desk', choices: cmp.choices };
  const steps = cmp.rows.map((r, i) =>
    makeStep({
      state: { ...base, row: r, index: i, done: false },
      highlights: [r.ticket],
      codeLine: r.toolCalls.length ? 4 : 2,
      operation: `ticket ${i + 1}: ${r.text}`,
      metrics: { 'input tokens': r.usage.input_tokens, 'model calls': r.usage.calls, correct: r.grade.correct ? 'yes' : 'no' },
      explanation: `${r.grade.correct ? '✓ Correct.' : r.grade.stale.length ? `✗ Stale: it says "${r.grade.stale[0]}" from a replaced policy.` : `✗ Missing: ${r.grade.missing.join(', ')}.`} ${r.usage.calls} model call${r.usage.calls === 1 ? '' : 's'}, ${r.usage.input_tokens} input tokens.${r.toolCalls.some((x) => x.error) ? ` It first called ${r.toolCalls.find((x) => x.error).name}, which failed.` : ''}${r.exposed.length ? ` ⚠ Reached the model: ${r.exposed.join(', ')}.` : ''}`,
    }),
  );
  const t = cmp.totals;
  steps.push(makeStep({ state: { ...base, rows: cmp.rows, totals: t, done: true }, highlights: [], codeLine: 5, operation: 'all six tickets', metrics: { correct: `${t.correct}/6`, 'input tokens': t.input, 'model calls': t.calls }, explanation: `${t.correct} of 6 correct, ${t.input} input tokens, ${t.calls} model calls.${t.exposedTickets ? ` ⚠ Sensitive text reached the model on ${t.exposedTickets} tickets.` : ' No sensitive text reached the model.'}` }));
  return { steps, result: cmp };
}
