// Context window management (Module 19): every request must fit the
// model's window: system prompt, tools, retrieved pages, conversation and
// room for the answer. This file packs a long (invented) Acme support chat
// into an 8,192-token window (the max_model_len Module 18's vLLM server
// used) four ways and checks, turn by turn, whether the request fits, whether
// the system prompt survived, and whether three facts the customer gave early
// are still in front of the model. Token counts use the real o200k tokenizer
// passed in as `count`; the chat and the facts are invented.

import { makeStep } from '../trace.js';
import { ACME_DOCUMENTS, documentAsText, allPassages } from '../../data/acme/corpus.js';
import { sum, round } from './models.js';

export const WINDOW = 8192;
export const RESERVE_OUTPUT = 1024;

export const SYSTEM_PROMPT = 'You are the Acme Cycles support assistant. Answer only from the retrieved pages and the order tool. Never promise refunds over ₹5,000 without a human. Be brief and friendly.';

/** The three facts the customer gives early, and the text that carries each. */
export const FACTS = Object.freeze([
  Object.freeze({ id: 'order', turn: 1, label: 'order AC-20417 (City 300 Plus)', pattern: /AC-20417/ }),
  Object.freeze({ id: 'refund', turn: 4, label: '₹2,499 refund already approved for the charger', pattern: /₹2,499/ }),
  Object.freeze({ id: 'city', turn: 7, label: 'moving to Nashik; deliver there', pattern: /Nashik/ }),
]);

const USER_LINES = [
  'Hi, my order AC-20417 is a City 300 Plus and the charger does not work.',
  'I tried another socket, same problem. The light on the charger stays red.',
  'Can you check whether the charger is covered?',
  'Thanks. So the refund for the charger is approved?',
  'How long will the refund take to reach my card?',
  'Also, the rear light flickers when I go over bumps.',
  'I am moving to Nashik next month, so please deliver any replacement parts there.',
  'What does error E1042 mean? It showed up this morning.',
  'Is it safe to ride in the rain with the battery in?',
  'How often should I check the tyre pressure?',
  'The brakes squeal a little after I wash the bike.',
  'Can I fold the bike with the battery attached?',
];
const ASSISTANT_LINES = [
  'Thanks for the details. I can see your order. A red light on the charger usually means it is not charging. Let me check the warranty pages for you.',
  'Thanks for trying that. A charger that stays red with two sockets is most likely faulty. Chargers are covered for two years from delivery.',
  'Yes. Your charger is within the warranty period, so it is covered and I can arrange a refund or a replacement.',
  'Yes: I have approved a refund of ₹2,499 for the charger. You will get an email confirmation shortly.',
  'Refunds reach the original payment method within 7 days of approval, sometimes sooner for UPI.',
  'A flickering rear light is often a loose connector. Please check that the cable clicks into the light fully.',
  'Noted: any replacement parts will be delivered to your Nashik address once you add it to your account.',
  'E1042 means the battery is not seated correctly. Remove it and reinsert it until it clicks.',
  'Yes, the battery is sealed against rain, but do not wash the bike with a pressure washer.',
  'Check the tyre pressure every week; the right range is printed on the side of the tyre.',
  'Light squealing after washing is normal and stops after a few brakings. If it continues, clean the rotors with isopropyl alcohol.',
  'Yes, the City 300 folds with the battery in place; make sure the latch clicks shut.',
];

const REPEATABLE = [1, 2, 4, 5, 7, 8, 9, 10, 11];

/** The tool result the assistant fetched in turn t (kept in the history, as tool results are): the order lookup in the first turns, help searches after. */
function toolResult(t) {
  if (t < 4) {
    const events = Array.from({ length: 6 }, (_, k) => ({ at: `2026-12-${String(1 + ((t + k) % 20)).padStart(2, '0')}T${String(8 + k).padStart(2, '0')}:00:00Z`, event: ['order placed', 'payment captured', 'packed at Pune warehouse', 'handed to carrier', 'out for delivery', 'delivered'][k], by: 'acme-ops' }));
    return JSON.stringify({ tool: 'lookup_order', order: 'AC-20417', model: 'City 300 Plus', status: 'delivered', warranty_until: '2028-11-30', charger_refund: t >= 3 ? { amount_inr: 2499, status: 'approved' } : null, events });
  }
  const passages = allPassages().filter((p) => p.access === 'all');
  const hits = [0, 1, 2].map((k) => passages[(t * 3 + k) % passages.length]);
  return JSON.stringify({ tool: 'search_help', query: `turn ${t + 1}`, results: hits.map((p) => ({ id: p.id, heading: p.heading, text: p.text, score: 0.71 })) });
}

/** The retrieved pages for a turn: whole documents from the Acme corpus, chosen by topic. */
const DOC_IDS = ACME_DOCUMENTS.filter((d) => !/handbook|salary|security|ticket/.test(d.id)).map((d) => d.id);
const docsForTurn = (i) => [DOC_IDS[i % DOC_IDS.length], DOC_IDS[(i + 1) % DOC_IDS.length]];

/**
 * Build the chat: `turns` user/assistant pairs (lines cycle after the first 12)
 * with the order tool's result in each turn, real token counts, plus the
 * retrieved pages for each turn.
 */
export function buildChat(count, { turns = 30 } = {}) {
  const messages = [];
  for (let t = 0; t < turns; t++) {
    // after the first 12 turns, follow-ups reuse lines that carry none of the three facts
    const k = REPEATABLE[t % REPEATABLE.length];
    const u = t < USER_LINES.length ? USER_LINES[t] : `${USER_LINES[k]} (follow-up ${t + 1})`;
    const a = t < ASSISTANT_LINES.length ? ASSISTANT_LINES[t] : `${ASSISTANT_LINES[k]} Is there anything else about this I can help with?`;
    messages.push({ id: `u${t + 1}`, turn: t + 1, role: 'user', text: u, tokens: count(u) + 4 });
    const tool = toolResult(t);
    messages.push({ id: `t${t + 1}`, turn: t + 1, role: 'tool', text: tool, tokens: count(tool) + 4 });
    messages.push({ id: `a${t + 1}`, turn: t + 1, role: 'assistant', text: a, tokens: count(a) + 4 });
  }
  const docs = Object.fromEntries(DOC_IDS.map((id) => [id, { id, text: documentAsText(id), tokens: count(documentAsText(id)) + 4 }]));
  return { messages, docs, system: { text: SYSTEM_PROMPT, tokens: count(SYSTEM_PROMPT) + 4 }, turns };
}

/** The facts summary a budgeted strategy keeps pinned (written once, when each fact appears). */
const pinnedText = (turn) =>
  `Known facts: ${FACTS.filter((f) => f.turn <= turn)
    .map((f) => f.label)
    .join('; ')}.`;

/**
 * Pack the request for turn `turn` (the user's message of that turn is the newest).
 * strategy:
 *  - 'everything': system + whole history + this turn's pages (may not fit)
 *  - 'trim-front': everything, then drop items from the FRONT until it fits (the system prompt goes first)
 *  - 'last-n': system + this turn's pages + the last `n` messages
 *  - 'budgeted': system, the new message, pinned facts, pages within a budget, then as many recent messages as fit
 */
export function packContext(chat, turn, { strategy = 'budgeted', window = WINDOW, reserve = RESERVE_OUTPUT, n = 6, docShare = 0.4, count } = {}) {
  const history = chat.messages.filter((m) => m.turn < turn || (m.turn === turn && m.role === 'user'));
  const pages = docsForTurn(turn).map((id) => chat.docs[id]);
  const limit = window - reserve;
  let items;
  if (strategy === 'everything' || strategy === 'trim-front') {
    items = [{ kind: 'system', ...chat.system }, ...pages.map((p) => ({ kind: 'page', ...p })), ...history.map((m) => ({ kind: 'message', ...m }))];
    if (strategy === 'trim-front') while (sum(items.map((x) => x.tokens)) > limit && items.length > 1) items.shift();
  } else if (strategy === 'last-n') {
    items = [{ kind: 'system', ...chat.system }, ...pages.map((p) => ({ kind: 'page', ...p })), ...history.slice(-n).map((m) => ({ kind: 'message', ...m }))];
  } else if (strategy === 'budgeted') {
    const newest = history.at(-1);
    const pinned = { kind: 'pinned', id: 'facts', text: pinnedText(turn), tokens: count ? count(pinnedText(turn)) + 4 : Math.ceil(pinnedText(turn).length / 3) };
    items = [{ kind: 'system', ...chat.system }, pinned, { kind: 'message', ...newest }];
    let left = limit - sum(items.map((x) => x.tokens));
    const pageBudget = Math.floor(left * docShare);
    let usedPages = 0;
    for (const p of pages) {
      if (usedPages + p.tokens <= pageBudget) {
        items.push({ kind: 'page', ...p });
        usedPages += p.tokens;
      }
    }
    left -= usedPages;
    const older = history.slice(0, -1).reverse();
    for (const m of older) {
      if (m.tokens > left) break;
      items.push({ kind: 'message', ...m });
      left -= m.tokens;
    }
  } else throw new RangeError(`unknown strategy ${strategy}`);
  const tokens = sum(items.map((x) => x.tokens));
  const text = items.map((x) => x.text).join('\n');
  return {
    turn,
    strategy,
    tokens,
    fits: tokens <= limit,
    hasSystem: items.some((x) => x.kind === 'system'),
    pages: items.filter((x) => x.kind === 'page').length,
    messages: items.filter((x) => x.kind === 'message').length,
    facts: Object.fromEntries(FACTS.filter((f) => f.turn < turn).map((f) => [f.id, f.pattern.test(text)])),
    items: items.map((x) => ({ kind: x.kind, id: x.id, tokens: x.tokens })),
  };
}

/** Run every turn with one strategy. */
export function simulateChat(chat, opts = {}) {
  const rows = [];
  for (let t = 1; t <= chat.turns; t++) rows.push(packContext(chat, t, opts));
  const factChecks = rows.flatMap((r) => Object.values(r.facts));
  return {
    strategy: opts.strategy ?? 'budgeted',
    rows,
    overflows: rows.filter((r) => !r.fits).length,
    firstOverflow: rows.find((r) => !r.fits)?.turn ?? null,
    missingSystem: rows.filter((r) => !r.hasSystem).length,
    factsKept: factChecks.filter(Boolean).length / factChecks.length,
    meanTokens: sum(rows.map((r) => r.tokens)) / rows.length,
    maxTokens: Math.max(...rows.map((r) => r.tokens)),
  };
}

export function compareStrategies(chat, count) {
  return ['everything', 'trim-front', 'last-n', 'budgeted'].map((s) => simulateChat(chat, { strategy: s, count }));
}

/** How far "characters ÷ 4" is from the real token count, for some texts. */
export function estimateErrors(count, texts) {
  return texts.map((t) => {
    const real = count(t);
    const est = Math.ceil(t.length / 4);
    return { text: t, real, estimate: est, ratio: real / est };
  });
}

/** Sample texts for the estimate check: English, numbers and codes, Hindi, and JSON. */
export const ESTIMATE_SAMPLES = Object.freeze([
  ASSISTANT_LINES[1],
  'Order AC-20417: ₹2,499 refund, ref RF-88213-B, 2026-12-21T10:15:00Z.',
  'मेरा ऑर्डर अभी तक नहीं आया है, कृपया जल्दी भेजें।',
  JSON.stringify({ order: 'AC-20417', items: [{ sku: 'CHG-300', qty: 1, price: 2499 }], status: 'refund_approved' }),
]);

/** Put the most relevant pages at the start and end, the least relevant in the middle (Lost in the Middle). */
export function edgeOrder(ranked) {
  const front = [];
  const back = [];
  ranked.forEach((x, i) => (i % 2 === 0 ? front.push(x) : back.unshift(x)));
  return [...front, ...back];
}

export const CONTEXT_CODE = ['limit = window − room reserved for the answer', 'always: system prompt + the new message + pinned facts', 'pages: best first, within their share of what is left', 'history: newest first, while it fits', 'count with the real tokenizer; never trim from the front'];

/** Trace: one turn per step for a strategy. */
export function traceContext(chat, { strategy = 'budgeted', count } = {}) {
  const run = simulateChat(chat, { strategy, count });
  const steps = [];
  for (const r of run.rows.filter((x) => x.turn % 3 === 0 || x.turn === 1 || !x.fits)) {
    const facts = Object.entries(r.facts);
    steps.push(
      makeStep({
        state: { strategy, window: WINDOW, reserve: RESERVE_OUTPUT, row: r },
        operation: `turn ${r.turn}`,
        codeLine: r.fits ? (strategy === 'budgeted' ? 4 : 2) : 1,
        highlights: [r.turn],
        metrics: { tokens: `${r.tokens.toLocaleString('en-US')} of ${(WINDOW - RESERVE_OUTPUT).toLocaleString('en-US')}`, fits: r.fits ? 'yes' : 'no', 'system prompt': r.hasSystem ? 'kept' : 'lost', 'early facts present': facts.length ? `${facts.filter(([, v]) => v).length} of ${facts.length}` : '–' },
        explanation: `Turn ${r.turn}: ${r.tokens.toLocaleString('en-US')} tokens (${r.messages} messages, ${r.pages} pages). ${r.fits ? 'It fits, with room for the answer.' : 'Too long: the provider would reject the request.'}${!r.hasSystem ? ' The system prompt was trimmed away, so the rules are gone.' : ''}${facts.some(([, v]) => !v) ? ` Missing: ${facts.filter(([, v]) => !v).map(([k]) => FACTS.find((f) => f.id === k).label).join('; ')}.` : ''}`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { strategy, window: WINDOW, reserve: RESERVE_OUTPUT, row: run.rows.at(-1), summary: { overflows: run.overflows, missingSystem: run.missingSystem, factsKept: run.factsKept, meanTokens: run.meanTokens } },
      operation: `all ${chat.turns} turns`,
      codeLine: 5,
      metrics: { 'requests too long': run.overflows, 'system prompt lost': run.missingSystem, 'facts kept': `${round(run.factsKept * 100, 1)}%`, 'mean tokens': Math.round(run.meanTokens) },
      explanation: `Over ${chat.turns} turns: ${run.overflows} requests too long, the system prompt missing from ${run.missingSystem}, early facts present ${round(run.factsKept * 100, 1)}% of the time, ${Math.round(run.meanTokens).toLocaleString('en-US')} tokens per request on average.`,
    }),
  );
  return { steps, result: run };
}
