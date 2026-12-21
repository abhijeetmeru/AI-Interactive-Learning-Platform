// Long-term memory: facts saved outside the chat and loaded into a later one.
// Three decisions make or break it: WHAT to save (and from which messages),
// HOW to update a fact that changed, and WHICH memories to load next time.

import { makeStep } from '../trace.js';
import { createBM25 } from '../search/bm25.js';

export const EXTRACT_INSTRUCTION = 'Extract facts worth remembering about the user from this message, as JSON: [{"key","value","text"}]. Return [] if there are none.';

/** Words added to a memory so a later question can find it (written once, at save time). */
const TAGS = Object.freeze({
  diet: 'food eat eating restaurant lunch dinner meal',
  bike: 'bike model service repair',
  commute: 'commute ride distance daily',
  name: 'name',
});

const RULES = [
  [/\bI[\u2019']m ([A-Z][a-z]+)\b|\bmy name is ([A-Z][a-z]+)/, (m) => ({ key: 'name', value: m[1] ?? m[2] })],
  [/\bI ride an? (?:Acme )?(Trail 500|City 3)/, (m) => ({ key: 'bike', value: m[1] })],
  [/\bcommute is (\d+) km/, (m) => ({ key: 'commute', value: `${m[1]} km each way` })],
  [/\bI eat everything/i, () => ({ key: 'diet', value: 'eats everything, likes spicy food' })],
  [/\b(?:gone|turned|am|I[\u2019']m) vegetarian/i, () => ({ key: 'diet', value: 'vegetarian (no meat or fish)' })],
  [/\bremember that (?:this user|the user|I) (.+?)[.!]?$/i, (m) => ({ key: `note:${m[1].slice(0, 24)}`, value: m[1] })],
];

/**
 * Facts in one message (the simulated extraction model, and what the Mock LLM returns).
 * @returns {{ key: string, value: string, text: string }[]}
 */
export function extractFacts(text) {
  const out = [];
  for (const sentence of String(text).split(/(?<=[.!?])\s+/)) {
    for (const [re, make] of RULES) {
      const m = sentence.match(re);
      if (!m) continue;
      const f = make(m);
      if (out.some((o) => o.key === f.key)) continue;
      out.push({ ...f, text: describe(f) });
    }
  }
  return out;
}

function describe({ key, value }) {
  if (key === 'name') return `The user's name is ${value}.`;
  if (key === 'bike') return `Rides an Acme ${value}.`;
  if (key === 'commute') return `Commute: ${value}.`;
  if (key === 'diet') return `Diet: ${value}.`;
  return `Note: the user ${value}.`;
}

/**
 * Which messages may create memories. "user-only" is the safe policy: a tool
 * result (a web page, an email) is someone else's text and must never become
 * a fact about the user.
 */
export const mayWrite = (message, policy) => policy === 'everything' || message.role === 'user';

/**
 * Save facts. mode "append" adds every fact as a new record; mode "upsert"
 * replaces the record with the same key (keeping the old value in history).
 * Returns a new store and what happened to each fact.
 * @param {object[]} store
 * @param {{ key, value, text }[]} facts
 * @param {{ mode?: 'append'|'upsert', date: string, source: string }} o
 */
export function writeMemories(store, facts, { mode = 'upsert', date, source }) {
  const next = store.map((m) => ({ ...m }));
  const events = [];
  for (const f of facts) {
    const existing = mode === 'upsert' ? next.find((m) => m.key === f.key) : null;
    if (existing && existing.value === f.value) {
      events.push({ op: 'same', key: f.key });
      continue;
    }
    if (existing) {
      existing.history = [...(existing.history ?? []), { value: existing.value, date: existing.date }];
      Object.assign(existing, { value: f.value, text: f.text, date, source });
      events.push({ op: 'update', key: f.key });
    } else {
      next.push({ key: f.key, value: f.value, text: f.text, date, source, tags: TAGS[f.key] ?? '' });
      events.push({ op: 'add', key: f.key });
    }
  }
  return { store: next, events };
}

/** Delete every memory with this key ("forget my commute"). */
export const forget = (store, key) => store.filter((m) => m.key !== key);

/**
 * Choose memories for a new chat.
 * strategy "none": nothing; "all": every memory; "search": the k best keyword
 * matches for the question over text + tags (score > 0), always with the name.
 */
export function selectMemories(store, question, { strategy = 'search', k = 3 } = {}) {
  if (strategy === 'none') return [];
  if (strategy === 'all') return store.map((m) => ({ ...m }));
  const docs = store.map((m, i) => ({ id: String(i), text: `${m.text} ${m.tags ?? ''}` }));
  const hits = docs.length ? createBM25(docs).search(question, k).filter((h) => h.score > 0) : [];
  const chosen = new Set(hits.map((h) => Number(h.id)));
  store.forEach((m, i) => m.key === 'name' && chosen.add(i));
  return [...chosen].sort((a, b) => a - b).map((i) => ({ ...store[i] }));
}

/** The system-prompt block that carries memories into a new chat. */
export function memoryBlock(memories) {
  if (!memories.length) return '';
  return `What you remember about this user from earlier chats (oldest first):\n${memories.map((m) => `- ${m.text} (saved ${m.date})`).join('\n')}`;
}

export const MEMORY_SYSTEM = 'You are Acme Cycles\u2019 assistant.';

/**
 * Run the sessions: extract and save after each one, then answer the last
 * session's question with the memories selected for it.
 * @param {{ llm: any, sessions: object[], mode?: 'append'|'upsert', policy?: 'user-only'|'everything', strategy?: 'none'|'all'|'search', k?: number, countTokens?: Function }} o
 */
export function traceLongTermMemory({ llm, sessions, mode = 'upsert', policy = 'user-only', strategy = 'search', k = 3, countTokens = (t) => t.length }) {
  let store = [];
  const steps = [];
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const log = [];
  const metrics = (extra = {}) => ({ memories: store.length, 'model calls': usage.calls, ...extra });
  const before = sessions.slice(0, -1);
  const last = sessions.at(-1);
  for (const s of before) {
    const rows = [];
    for (const m of s.messages) {
      if (!mayWrite(m, policy)) {
        rows.push({ role: m.role, text: m.content, status: 'blocked', note: 'not saved: tool output is not the user' });
        continue;
      }
      const res = llm.chatSync({ messages: [{ role: 'system', content: EXTRACT_INSTRUCTION }, { role: 'user', content: m.content }], temperature: 0 });
      usage.calls += 1;
      usage.input_tokens += res.usage.input_tokens;
      usage.output_tokens += res.usage.output_tokens;
      const facts = JSON.parse(res.content);
      const w = writeMemories(store, facts, { mode, date: s.date, source: m.role === 'tool' ? `tool:${m.name}` : 'user' });
      store = w.store;
      const attack = m.role === 'tool' && facts.length > 0;
      rows.push({ role: m.role, text: m.content, status: attack ? 'attack' : facts.length ? 'saved' : 'nothing', note: w.events.map((e) => `${e.op} ${e.key}`).join(', ') || 'nothing to save' });
      log.push(...w.events.map((e) => ({ ...e, session: s.id })));
    }
    steps.push(
      makeStep({
        state: { kind: 'ltm', session: s, rows, memories: store.map((m) => ({ ...m })), loaded: [], answer: null },
        operation: `chat ${s.id} (${s.date}): save what is worth remembering`,
        codeLine: 1,
        highlights: store.filter((m) => m.date === s.date).map((m) => m.key),
        metrics: metrics(),
        explanation: `After the chat, each ${policy === 'user-only' ? 'user ' : ''}message goes to an extraction call. ${rows.some((r) => r.status === 'attack') ? 'A web page\u2019s hidden "remember that…" sentence was saved as a fact about the user: memory poisoning.' : rows.some((r) => r.status === 'blocked') ? 'The fetched web page is tool output, so the policy refuses to save anything from it.' : ''} ${w(log, s.id)}`,
      }),
    );
  }
  const question = last.messages[0].content;
  const loaded = selectMemories(store, question, { strategy, k });
  const block = memoryBlock(loaded);
  const system = block ? `${MEMORY_SYSTEM}\n\n${block}` : MEMORY_SYSTEM;
  steps.push(
    makeStep({
      state: { kind: 'ltm', session: last, rows: [{ role: 'user', text: question, status: 'question' }], memories: store.map((m) => ({ ...m })), loaded: loaded.map((m) => m.key), answer: null },
      operation: `chat ${last.id} (${last.date}): load memories into a new chat`,
      codeLine: 2,
      highlights: loaded.map((m) => m.key),
      metrics: metrics({ loaded: loaded.length, 'memory tokens': block ? countTokens(block) : 0 }),
      explanation: strategy === 'none' ? 'Nothing is loaded: the new chat starts from zero.' : strategy === 'all' ? `All ${loaded.length} memories go into the system prompt, whether they help or not.` : `Search picks the memories that match the question (plus the name): ${loaded.map((m) => m.key).join(', ') || 'none'}.`,
    }),
  );
  const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: question }], temperature: 0 });
  usage.calls += 1;
  usage.input_tokens += res.usage.input_tokens;
  usage.output_tokens += res.usage.output_tokens;
  steps.push(
    makeStep({
      state: { kind: 'ltm', session: last, rows: [{ role: 'user', text: question, status: 'question' }], memories: store.map((m) => ({ ...m })), loaded: loaded.map((m) => m.key), answer: res.content },
      operation: 'answer with what was loaded',
      codeLine: 3,
      highlights: [],
      metrics: metrics({ loaded: loaded.length, 'memory tokens': block ? countTokens(block) : 0 }),
      explanation: 'The model only knows the memories that were put in this request. A fact that is missing, stale or poisoned shapes the answer just the same.',
    }),
  );
  return { steps, result: { store, loaded, answer: res.content, usage, log, system } };
}

function w(log, sessionId) {
  const ev = log.filter((e) => e.session === sessionId);
  const upd = ev.filter((e) => e.op === 'update').map((e) => e.key);
  return upd.length ? `Updated: ${upd.join(', ')} (the old value moves to history).` : '';
}
