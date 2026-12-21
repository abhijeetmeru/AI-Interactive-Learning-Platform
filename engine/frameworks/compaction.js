// Context compaction, for the Context Compaction lesson: a 24-step agent
// task whose tool results do not fit in the model's context window together.
// When the context passes a threshold, the runner compacts it with one of
// several strategies (drop the oldest exchanges, clear old tool results,
// summarize freely, summarize into a template, or let the agent keep notes)
// and we measure what that costs and what the final report still knows.
// The investigating agent and the summarizers are the Mock LLM (simulated);
// the runner, token counting, compaction and grading are real code.

import { INVESTIGATION_TASK, INVESTIGATION_STEPS, KEY_FACTS } from '../../data/frameworks/investigation.js';
import { makeStep } from '../trace.js';

export const INVESTIGATOR_MARK = 'You are Acme\u2019s operations agent.';
export const INVESTIGATOR_SYSTEM = `${INVESTIGATOR_MARK} Work through the investigation with the tools, one call at a time, then write a short report: cause, decision, numbers, open items. Write "unknown" for anything you can no longer see.`;
export const FREE_SUMMARY_MARK = 'Summarize this conversation so far so you can continue the task.';
export const STRUCTURED_SUMMARY_MARK = 'Compact the earlier work into the template below.';
export const STRUCTURED_TEMPLATE = `${STRUCTURED_SUMMARY_MARK} Copy identifiers (order IDs, batch numbers), names, dates and amounts exactly. Sections: Steps done; Facts found (one per line, exact); Decisions (who approved); Ruled out; Open items with deadlines.`;
export const CLEARED = '[tool result cleared to save space; call the tool again if you need it]';

export const STRATEGIES = Object.freeze({
  none: 'No compaction',
  'drop-oldest': 'Drop the oldest exchanges',
  'clear-results': 'Clear old tool results (keep the calls)',
  'summary-free': 'Summarize: "summarize the conversation so far"',
  'summary-structured': 'Summarize into a template with exact values',
  notes: 'The agent keeps notes; clear old tool results',
});

/** The free summary's vaguer version of each fact (what a summary written without a template keeps). */
export const BLURRED = Object.freeze({
  F1: 'Several City 3 orders to Mumbai are late.',
  F2: 'The courier\u2019s Bhiwandi hub was closed by flooding.',
  F3: 'A supplier\u2019s motor batch arrived about a week late.',
  F4: 'Warehouse staffing was checked and ruled out.',
  F5: 'Priya approved refunding the delivery fee.',
  F6: 'Refunds total about ₹3,000.',
  F7: 'One customer may cancel.',
  F8: 'Customers should be emailed soon.',
});

const lower = (s) => String(s).toLowerCase();
/** Is every check term of a fact present in a text? */
export const factVisible = (fact, text) => fact.check.every((c) => lower(text).includes(lower(c)));

/** The tools the agent may call (plus save_note for the notes strategy). */
export function investigationTools(withNotes = false) {
  const names = [...new Set(INVESTIGATION_STEPS.map((s) => s.tool))];
  const tools = names.map((name) => ({ name, description: `Acme operations tool: ${name.replace(/_/g, ' ')}`, parameters: { type: 'object', properties: {}, additionalProperties: true } }));
  if (withNotes) tools.push({ name: 'save_note', description: 'Save one key fact to your notes file. Notes are never cleared.', parameters: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } });
  return tools;
}

/** The plan step a tool call corresponds to (or null). */
export const stepOf = (name, args) => INVESTIGATION_STEPS.find((s) => s.tool === name && JSON.stringify(s.args) === JSON.stringify(args ?? {})) ?? null;

const PER_MESSAGE = 4;
/** Input tokens of a request, counted the way the Mock LLM counts them. */
export function contextTokens(messages, tools, countTokens) {
  let n = 0;
  for (const m of messages) {
    n += PER_MESSAGE + countTokens(typeof m.content === 'string' ? m.content : '');
    if (m.tool_calls) n += countTokens(JSON.stringify(m.tool_calls));
  }
  if (tools.length) n += countTokens(JSON.stringify(tools));
  return n;
}

/** Group the messages after the task into exchanges: an assistant tool call with its results, or a summary message. */
function exchanges(messages) {
  const head = messages.slice(0, 2);
  const groups = [];
  for (const m of messages.slice(2)) {
    if (m.role === 'tool') groups.at(-1).push(m);
    else groups.push([m]);
  }
  return { head, groups };
}
const flat = (head, groups) => [...head, ...groups.flat()];

/**
 * Compact the messages. Returns the new messages and what it cost.
 * @param {{ messages: object[], strategy: string, llm: any, tools: object[], countTokens: Function, target: number, keepRecent: number }} o
 */
export function compact({ messages, strategy, llm, tools, countTokens, target, keepRecent }) {
  const { head, groups } = exchanges(messages);
  const cost = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const size = (g) => contextTokens(flat(head, g), tools, countTokens);
  if (strategy === 'drop-oldest') {
    const g = [...groups];
    while (g.length > keepRecent && size(g) > target) g.shift();
    return { messages: flat(head, g), cost, removed: groups.length - g.length };
  }
  if (strategy === 'clear-results' || strategy === 'notes') {
    const g = groups.map((x) => x.map((m) => ({ ...m })));
    let cleared = 0;
    for (let i = 0; i < g.length - keepRecent && size(g) > target; i++) {
      for (const m of g[i]) {
        if (m.role === 'tool' && m.content !== CLEARED && m.name !== 'save_note') {
          m.content = CLEARED;
          cleared += 1;
        }
      }
    }
    return { messages: flat(head, g), cost, removed: cleared };
  }
  // Summaries: everything but the last keepRecent exchanges becomes one summary message.
  const old = groups.slice(0, Math.max(0, groups.length - keepRecent));
  if (!old.length) return { messages, cost, removed: 0 };
  const transcript = old
    .flat()
    .map((m) => (m.role === 'assistant' && m.tool_calls?.length ? `assistant called ${m.tool_calls.map((c) => `${c.name}(${JSON.stringify(c.arguments)})`).join(', ')}` : `${m.role}: ${m.content}`))
    .join('\n');
  const system = strategy === 'summary-structured' ? STRUCTURED_TEMPLATE : FREE_SUMMARY_MARK;
  const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: transcript }], temperature: 0 });
  cost.calls = 1;
  cost.input_tokens = res.usage.input_tokens;
  cost.output_tokens = res.usage.output_tokens;
  return { messages: [...head, { role: 'user', content: `Summary of your earlier work:\n${res.content}` }, ...groups.slice(old.length).flat()], cost, removed: old.length, summary: res.content };
}

/** Grade a report: which key facts it states exactly (all check terms present). */
export function gradeReport(report) {
  return KEY_FACTS.map((f) => ({ id: f.id, label: f.label, kept: factVisible(f, report ?? '') }));
}

/**
 * Run the investigation with one compaction strategy.
 * @param {{ llm: any, countTokens: Function, strategy?: string, threshold?: number, target?: number, keepRecent?: number, maxCalls?: number }} o
 */
export function runInvestigation({ llm, countTokens, strategy = 'summary-structured', threshold = 6000, target = 3000, keepRecent = 3, maxCalls = 40 }) {
  const tools = investigationTools(strategy === 'notes');
  let messages = [{ role: 'system', content: INVESTIGATOR_SYSTEM }, { role: 'user', content: INVESTIGATION_TASK }];
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const compactCost = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const perCall = [];
  const events = [];
  const stepCalls = {};
  let report = null;
  let error = null;
  let notes = 0;
  while (usage.calls < maxCalls) {
    const before = contextTokens(messages, tools, countTokens);
    if (strategy !== 'none' && before > threshold) {
      const c = compact({ messages, strategy, llm, tools, countTokens, target, keepRecent });
      messages = c.messages;
      for (const k of Object.keys(compactCost)) compactCost[k] += c.cost[k];
      events.push({ type: 'compact', atCall: usage.calls + 1, before, after: contextTokens(messages, tools, countTokens), removed: c.removed, summary: c.summary ?? null, cost: c.cost });
    }
    let res;
    try {
      res = llm.chatSync({ messages, tools, temperature: 0 });
    } catch (err) {
      error = { code: err.code ?? err.name, message: err.message, atCall: usage.calls + 1 };
      break;
    }
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    perCall.push(res.usage.input_tokens);
    if (!res.tool_calls.length) {
      report = res.content;
      break;
    }
    messages = [...messages, { role: 'assistant', content: res.content, tool_calls: res.tool_calls }];
    for (const c of res.tool_calls) {
      let out;
      if (c.name === 'save_note') {
        notes += 1;
        out = 'Saved.';
      } else {
        const step = stepOf(c.name, c.arguments);
        stepCalls[step?.id ?? c.name] = (stepCalls[step?.id ?? c.name] ?? 0) + 1;
        out = step ? step.result : 'Unknown request.';
      }
      messages = [...messages, { role: 'tool', tool_call_id: c.id, name: c.name, content: out }];
    }
  }
  if (!report && !error) error = { code: 'max_calls', message: `Stopped after ${maxCalls} model calls without a report.`, atCall: usage.calls };
  const facts = gradeReport(report);
  return {
    strategy,
    finished: Boolean(report),
    report,
    error,
    facts,
    kept: facts.filter((f) => f.kept).length,
    usage,
    compactCost,
    compactions: events.length,
    events,
    perCall,
    maxContext: Math.max(0, ...perCall),
    repeatedSteps: Object.values(stepCalls).reduce((s, n) => s + Math.max(0, n - 1), 0),
    notes,
    totalTokens: usage.input_tokens + usage.output_tokens + compactCost.input_tokens + compactCost.output_tokens,
  };
}

/** Every strategy with the same settings. */
export function compareCompaction({ llm, countTokens, ...o }) {
  return Object.keys(STRATEGIES).map((strategy) => runInvestigation({ llm, countTokens, strategy, ...o }));
}

export const COMPACTION_CODE = ['tokens = count(messages)', 'if tokens > threshold:', '  messages = compact(messages, down to target)  // drop / clear / summarize / notes', 'response = model(messages, tools)', 'final report: what can it still see?'];

/** Trace for the visualization: input tokens per call, compactions marked, then the report graded fact by fact. */
export function traceCompaction({ llm, countTokens, strategy = 'summary-structured', threshold = 6000, target = 3000, keepRecent = 3 }) {
  const r = runInvestigation({ llm, countTokens, strategy, threshold, target, keepRecent });
  const base = { kind: 'compaction', strategy, threshold, target, window: llm.contextWindow ?? 8192 };
  const steps = [];
  const marks = r.events.map((e) => e.atCall);
  const chunk = 6;
  for (let upto = chunk; upto < r.perCall.length + chunk; upto += chunk) {
    const n = Math.min(upto, r.perCall.length);
    const comps = r.events.filter((e) => e.atCall <= n);
    const last = comps.at(-1);
    steps.push(makeStep({ state: { ...base, perCall: r.perCall.slice(0, n), marks, done: false }, highlights: [], codeLine: last && last.atCall > n - chunk ? 3 : 4, operation: `calls 1–${n}`, metrics: { 'model calls': n, 'largest context': Math.max(...r.perCall.slice(0, n)), compactions: comps.length }, explanation: last && last.atCall > n - chunk ? `Before call ${last.atCall} the context was ${last.before} tokens, over the ${threshold}-token threshold; ${strategy === 'drop-oldest' ? `${last.removed} old exchanges were dropped` : strategy.startsWith('summary') ? `${last.removed} old exchanges became one summary (${last.cost.input_tokens} + ${last.cost.output_tokens} tokens for the summary call)` : `${last.removed} old tool results were cleared`}, leaving ${last.after}.` : strategy === 'none' ? 'Every tool result stays in the context, so each call reads all the earlier ones.' : 'The context grows by one tool result per call.' }));
    if (n === r.perCall.length) break;
  }
  if (!steps.length) steps.push(makeStep({ state: { ...base, perCall: [], marks, done: false }, operation: 'start', codeLine: 1, metrics: {}, explanation: 'Starting.' }));
  const outcome = r.finished ? `${r.kept} of 8 key facts in the report. ${r.usage.calls} agent calls${r.compactCost.calls ? ` + ${r.compactCost.calls} summary calls` : ''}, ${r.totalTokens} tokens in all${r.repeatedSteps ? `, ${r.repeatedSteps} steps done twice` : ''}.` : `⊘ No report: ${r.error.message}`;
  steps.push(makeStep({ state: { ...base, perCall: r.perCall, marks, done: true, result: { finished: r.finished, facts: r.facts, report: r.report, error: r.error, text: outcome, notes: r.notes } }, highlights: [], codeLine: 5, operation: r.finished ? 'the report' : 'failed', metrics: { 'facts kept': `${r.kept}/8`, 'model calls': r.usage.calls + r.compactCost.calls, 'tokens in all': r.totalTokens }, explanation: outcome }));
  return { steps, result: r };
}
