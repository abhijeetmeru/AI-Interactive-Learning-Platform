// Short-term memory: the model remembers nothing between calls, so "memory"
// within a chat is the message history your code sends again on every call.
// This module builds that history under four strategies and measures what
// each costs (input tokens) and what it forgets.

import { makeStep } from '../trace.js';
/** Text of a message's content (string, or text parts of a multimodal message). */
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p?.type === 'text').map((p) => p.text).join('\n') : '');

export const SUMMARY_INSTRUCTION = 'Summarize the conversation so far for your own memory: keep names, order numbers, products and decisions. Reply with one short paragraph.';

export const STRATEGIES = Object.freeze({
  full: 'Send the whole history',
  'last-n': 'Send only the last N messages',
  'token-budget': 'Send the newest messages that fit a token budget',
  summary: 'Summarize older messages, send the summary + the last N',
});

const FACT_PATTERNS = [
  [/\bmy name is ([A-Z][a-z]+)/, (m) => `the user\u2019s name is ${m[1]}`],
  [/\b(?:the user\u2019s name is|user is called) ([A-Z][a-z]+)/, (m) => `the user\u2019s name is ${m[1]}`],
  [/\b(AC-\d{5})\b/, (m) => `order ${m[1]}`],
  [/\b(Trail 500|City 3)\b/, (m) => `bike: ${m[1]}`],
];
const TOPICS = [
  [/charg/i, 'charging'],
  [/stor/i, 'storage'],
  [/E\d{4}/, 'error codes'],
  [/brake/i, 'brakes'],
  [/warrant/i, 'warranty'],
  [/return/i, 'returns'],
];

/**
 * The deterministic summary the Mock LLM writes (simulated): facts found by
 * simple patterns, plus the topics discussed. Keeps facts from an earlier
 * summary, so summarizing again does not lose them.
 * @param {{ role: string, content: string }[]} messages
 */
export function summarizeMessages(messages) {
  const facts = [];
  const topics = [];
  for (const m of messages) {
    const text = textOf(m.content);
    for (const [re, f] of FACT_PATTERNS) {
      const hit = text.match(re);
      if (hit && !facts.includes(f(hit))) facts.push(f(hit));
    }
    for (const t of text.match(/topics so far: ([^.]+)\./)?.[1]?.split(', ') ?? []) if (t !== 'none' && !topics.includes(t)) topics.push(t);
    if (m.role === 'user') for (const [re, t] of TOPICS) if (re.test(text) && !topics.includes(t)) topics.push(t);
  }
  return `Earlier in this chat: ${facts.length ? facts.join('; ') : 'no personal details given'}. topics so far: ${topics.join(', ') || 'none'}.`;
}

/** What the user told the assistant, as the recall question needs it. */
export function recallFacts(messages) {
  let name = null;
  let order = null;
  for (const m of messages) {
    const text = textOf(m.content);
    name ??= text.match(/\bmy name is ([A-Z][a-z]+)/)?.[1] ?? text.match(/\buser\u2019s name is ([A-Z][a-z]+)/)?.[1] ?? null;
    order ??= text.match(/\b(AC-\d{5})\b/)?.[1] ?? null;
  }
  return { name, order };
}

/** Indexes of the newest messages whose tokens fit `budget` (always at least the last one). */
export function newestWithin(messages, budget, countTokens) {
  const keep = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const t = countTokens(textOf(messages[i].content));
    if (keep.length && used + t > budget) break;
    keep.unshift(i);
    used += t;
  }
  return keep;
}

/**
 * Build the messages to send for the next call.
 * @param {{ system: string, history: { role: string, content: string }[], strategy: keyof STRATEGIES, n?: number, budget?: number,
 *           countTokens: (t: string) => number, summary?: string|null, summarizedUpTo?: number }} o history ends with the new user message;
 *   for "summary", messages before `summarizedUpTo` are covered by `summary` and left out
 * @returns {{ messages: object[], kept: number[], dropped: number[] }}
 */
export function buildContext({ system, history, strategy, n = 6, budget = 200, countTokens, summary = null, summarizedUpTo = 0 }) {
  const all = history.map((_, i) => i);
  let kept = all;
  if (strategy === 'last-n') kept = all.slice(-n);
  if (strategy === 'summary') kept = all.slice(summary ? summarizedUpTo : 0);
  if (strategy === 'token-budget') kept = newestWithin(history, budget, countTokens);
  const dropped = all.filter((i) => !kept.includes(i));
  const sys = strategy === 'summary' && summary && dropped.length ? `${system}\n\n${summary}` : system;
  return { messages: [{ role: 'system', content: sys }, ...kept.map((i) => history[i])], kept, dropped };
}

/**
 * Replay a whole chat under one strategy. Every turn sends a request (the
 * assistant replies are the scripted ones); the final turn asks the recall
 * question and keeps the model's real (Mock LLM) answer.
 * @param {{ llm: any, countTokens: Function, system: string, turns: { user: string, assistant: string }[], question: string,
 *           strategy: string, n?: number, budget?: number, batch?: number }} o
 *   batch: for "summary", how many extra messages may pile up before the next summary call
 */
export function simulateChat({ llm, countTokens, system, turns, question, strategy, n = 6, budget = 200, batch = 4 }) {
  const history = [];
  let summary = null;
  let summarizedUpTo = 0; // messages [0, summarizedUpTo) are covered by the summary
  const perTurn = [];
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, summaryCalls: 0, summaryTokens: 0 };
  const userMessages = [...turns.map((t) => t.user), question];
  let answer = null;
  let last = null;
  userMessages.forEach((u, turn) => {
    history.push({ role: 'user', content: u });
    // Summarize in batches: once more than n + batch messages are unsummarized, fold all but the last n into the summary.
    if (strategy === 'summary' && history.length - summarizedUpTo > n + batch) {
      const newlyDropped = history.slice(summarizedUpTo, history.length - n);
      {
        const msgs = [{ role: 'system', content: SUMMARY_INSTRUCTION }, { role: 'user', content: [summary ?? '', ...newlyDropped.map((m) => `${m.role}: ${m.content}`)].filter(Boolean).join('\n') }];
        const res = llm.chatSync({ messages: msgs, temperature: 0 });
        summary = res.content;
        summarizedUpTo = history.length - n;
        usage.summaryCalls += 1;
        usage.summaryTokens += res.usage.input_tokens + res.usage.output_tokens;
      }
    }
    const ctx = buildContext({ system, history, strategy, n, budget, countTokens, summary, summarizedUpTo });
    const res = llm.chatSync({ messages: ctx.messages, temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    perTurn.push({ turn: turn + 1, inputTokens: res.usage.input_tokens, kept: ctx.kept.length, dropped: ctx.dropped.length });
    const isLast = turn === userMessages.length - 1;
    if (isLast) {
      answer = res.content;
      last = { ...ctx, summary: strategy === 'summary' && ctx.dropped.length ? summary : null, inputTokens: res.usage.input_tokens };
    }
    history.push({ role: 'assistant', content: isLast ? res.content : turns[turn].assistant });
  });
  const facts = recallFacts([{ role: 'user', content: answer ?? '' }]);
  return { answer, recalled: { name: /\bAsha\b/.test(answer ?? ''), order: /AC-10234/.test(answer ?? '') }, factsInAnswer: facts, perTurn, usage, last, history };
}

/**
 * Trace for the visualization: the final request under one strategy, message
 * by message (kept, dropped or summarized), then the model's answer.
 */
export function traceShortTermMemory(o) {
  const run = simulateChat(o);
  const { countTokens } = o;
  const full = run.history.slice(0, -1); // everything before the final answer
  const keptSet = new Set(run.last.kept);
  const rows = full.map((m, i) => ({ role: m.role, text: m.content, tokens: countTokens(m.content), status: keptSet.has(i) ? 'kept' : run.last.summary ? 'summarized' : 'dropped' }));
  const base = { kind: 'memory', strategy: o.strategy, system: o.system, summary: null, answer: null };
  const metrics = (extra = {}) => ({ 'messages in the chat': full.length, ...extra });
  const steps = [
    makeStep({ state: { ...base, rows: rows.map((r) => ({ ...r, status: 'kept' })) }, operation: 'the whole chat so far', codeLine: 1, highlights: [0], metrics: metrics({ 'tokens (all messages)': rows.reduce((a, r) => a + r.tokens, 0) }), explanation: `Asha has sent ${o.turns.length + 1} messages. The model keeps nothing between calls: whatever your code sends is all it knows. Her name and order are in message 1.` }),
    makeStep({
      state: { ...base, rows, summary: run.last.summary },
      operation: `build the request: ${STRATEGIES[o.strategy].toLowerCase()}`,
      codeLine: 2,
      highlights: run.last.dropped,
      metrics: metrics({ 'messages sent': run.last.kept.length, 'messages left out': run.last.dropped.length, 'input tokens (final call)': run.last.inputTokens }),
      explanation:
        o.strategy === 'full'
          ? 'Everything is sent again. Nothing is forgotten, but every call costs more than the one before.'
          : o.strategy === 'summary'
            ? `The ${run.last.dropped.length} oldest messages are replaced by a summary (kept up to date by ${run.usage.summaryCalls} extra model call(s) during the chat), and the ${run.last.kept.length} newest are sent as they are.`
            : `${run.last.dropped.length} older messages are left out; the model will never see them.`,
    }),
    makeStep({
      state: { ...base, rows, summary: run.last.summary, answer: run.answer },
      operation: 'the model answers from what it was sent',
      codeLine: 3,
      highlights: [],
      metrics: metrics({ 'remembers name': run.recalled.name ? 'yes' : 'no', 'remembers order': run.recalled.order ? 'yes' : 'no', 'input tokens (whole chat)': run.usage.input_tokens + run.usage.summaryTokens }),
      explanation: run.recalled.name && run.recalled.order ? 'The facts were in the request, so the answer can use them.' : 'The facts were not in the request, so the model cannot know them, however capable it is.',
    }),
  ];
  return { steps, result: run };
}
