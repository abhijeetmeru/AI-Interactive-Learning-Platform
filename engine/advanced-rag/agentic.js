// Module 15: Agentic RAG. Retrieval becomes a tool the model chooses to use:
// it decides whether to search at all, which collection to search, how to
// split a question, whether the results are good enough, how to rewrite a
// query that found nothing useful, and when to stop. Compared with a fixed
// pipeline that always searches once with the user's words and answers.
//
// Two collections: Acme's customer help centre (14 passages) and the 2027
// launch documents (12). Retrieval is real BM25. The agent and the answering
// step are SIMULATED (Mock LLM scenarios in
// engine/mock-llm/advanced-rag-scenarios.js): the agent follows the scripted
// plans in data/advanced-rag/agentic.js, and judges a result useful when one
// of its sentences shares at least two word stems with what it needs,
// including the plan's key stem.

import { createBM25, tokenizeNoStopwords } from '../search/bm25.js';
import { makeStep } from '../trace.js';
import { stems, sourceSentences } from '../ask-acme.js';
import { CUSTOMER_INDEX } from './retrievers.js';
import { LAUNCH_DOCS } from '../../data/advanced-rag/launch-docs.js';
import { AGENTIC_QUESTIONS, COLLECTIONS } from '../../data/advanced-rag/agentic.js';

export const AGENT_MARK = 'You are Acme\u2019s staff assistant. You can search Acme\u2019s documents with tools.';
export const AGENT_SYSTEM = `${AGENT_MARK} Search only when the question needs Acme\u2019s documents. Pick the collection that holds the answer; split questions with several parts; if the results do not answer the question, rewrite the query and search again; if you still cannot find it, say so. Answer only from what you found, citing [id].`;
export const PIPELINE_MARK = 'You answer staff questions from the passages given.';
export const PIPELINE_SYSTEM = `${PIPELINE_MARK} Answer each part of the question from the passages, citing [id]. If the passages do not answer a part, say you couldn\u2019t find it.`;

const stem = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const words = (t) => tokenizeNoStopwords(t).map(stem);

const HELP_DOCS = CUSTOMER_INDEX.map((p) => ({ id: p.id, title: p.heading, text: p.text }));
const LAUNCH = LAUNCH_DOCS.map((d) => ({ id: d.id, title: d.title, text: d.text }));
const indexes = {
  help: createBM25(HELP_DOCS.map((d) => ({ id: d.id, text: `${d.title}. ${d.text}` })), { tokenize: words }),
  launch: createBM25(LAUNCH.map((d) => ({ id: d.id, text: `${d.title}. ${d.text}` })), { tokenize: words }),
  both: createBM25([...HELP_DOCS, ...LAUNCH].map((d) => ({ id: d.id, text: `${d.title}. ${d.text}` })), { tokenize: words }),
};
const byId = new Map([...HELP_DOCS, ...LAUNCH].map((d) => [d.id, d]));

/** Search one collection ('help' | 'launch' | 'both'): top k with a score above 0. */
export function searchCollection(which, query, k = 3) {
  return indexes[which]
    .search(query, k)
    .filter((r) => r.score > 0)
    .map((r) => ({ id: r.id, title: byId.get(r.id).title, text: byId.get(r.id).text, score: Math.round(r.score * 100) / 100 }));
}

/** The two search tools the agent may call. */
export const AGENT_TOOLS = Object.freeze([
  Object.freeze({ name: COLLECTIONS.help, description: 'Search Acme\u2019s customer help centre: bike manuals (Trail 500, City 3) and the customer FAQ (returns, refunds, shipping, warranty, cancelling).', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }),
  Object.freeze({ name: COLLECTIONS.launch, description: 'Search Acme\u2019s internal documents about the 2027 launches (Trail 500 Gen 2, City 3 Cargo, Kids 16): plans, bills of materials, suppliers, inspections and status notes.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }),
]);
export const TOOL_COLLECTION = Object.freeze({ [COLLECTIONS.help]: 'help', [COLLECTIONS.launch]: 'launch' });

/** In how many documents of both collections a word stem appears (for picking the rarest stem). */
const docStems = [...HELP_DOCS, ...LAUNCH].map((d) => new Set(stems(`${d.title}. ${d.text}`)));
export const stemDocFreq = (s) => docStems.filter((set) => set.has(s)).length;

/** The routing rule for questions without a plan: launch words → launch documents, otherwise the help centre. */
export function routeQuestion(question) {
  return /gen 2|cargo|kids 16|launch|supplier|batch|inspection|2027/i.test(question) ? 'launch' : 'help';
}

/** Small talk the agent answers without searching. */
export const isSmallTalk = (text) => /^\s*(thanks|thank you|hi|hello|hey|ok|okay|bye|cheers)\b/i.test(text) && stems(text).length <= 4;

/** The key stem of what a step needs: the plan's, or else the need's rarest stem that appears in at least one document. */
export function keyStem(need, key = null) {
  if (key) return key;
  const found = stems(need).filter((w) => stemDocFreq(w) > 0);
  return [...found].sort((a, b) => stemDocFreq(a) - stemDocFreq(b) || a.localeCompare(b))[0] ?? null;
}

/**
 * The best sentence for what a step needs, from the given passages: it must
 * share at least two word stems with `need`; sentences containing the key
 * stem come first, then more shared stems, then earlier ones. With
 * `requireKey` (the agent's usefulness check) a sentence without the key stem
 * does not count. Returns the sentence, the one after it (the detail that
 * usually follows) and its passage, or null.
 */
export function bestSentence(need, passages, { key = null, requireKey = false } = {}) {
  const k = keyStem(need, key);
  const set = new Set(stems(need));
  let best = null;
  for (const p of passages) {
    const ss = sourceSentences(p.text);
    ss.forEach((sentence, i) => {
      const st = stems(sentence);
      const shared = st.filter((w) => set.has(w)).length;
      const hasKey = k !== null && st.includes(k);
      if (shared < 2 || (requireKey && !hasKey)) return;
      const better = !best || Number(hasKey) > Number(best.hasKey) || (hasKey === best.hasKey && shared > best.shared);
      if (better) best = { id: p.id, sentence, next: ss[i + 1] ?? null, shared, hasKey };
    });
  }
  return best;
}

/** The agent's check: a useful sentence (key stem required), or null. */
export const usefulSentence = (need, results, key = null) => bestSentence(need, results, { key, requireKey: true });

/** How an answer quotes a sentence: it and the one after it, with the passage id. */
export const quote = (b) => `${b.sentence}${b.next ? ` ${b.next}` : ''} [${b.id}]`;

/** Split a message into its questions ("…, and …?"). */
export function splitParts(question) {
  return question
    .split(/,\s+and\s+|\?\s+and\s+/i)
    .map((s) => s.trim())
    .filter((s) => stems(s).length > 0);
}

/** The pipeline's answer: for each part, the best sentence from any passage, with no usefulness check. */
export function pipelineAnswer(question, passages) {
  return splitParts(question)
    .map((part) => {
      const b = bestSentence(part, passages);
      return b ? quote(b) : `I couldn\u2019t find an answer to "${part}" in the passages.`;
    })
    .join(' ');
}

export const questionByIdA = (id) => AGENTIC_QUESTIONS.find((x) => x.id === id) ?? null;

/** Grade an answer: every gold pattern present and no forbidden one. */
export function gradeAgentic(q, answer, searches) {
  const missing = q.gold.filter((g) => !new RegExp(g, 'i').test(answer));
  const bad = q.forbid.filter((f) => new RegExp(f, 'i').test(answer));
  const searchedNeedlessly = q.kind === 'no search' && searches > 0;
  return { correct: missing.length === 0 && bad.length === 0 && !searchedNeedlessly, missing, bad, searchedNeedlessly };
}

const SEARCH_MS = 150;

/** The fixed pipeline: always one search with the user's words over both collections, top k, then one answer call. */
export function runPipeline({ llm, questionId = 'a-charge', question = null, k = 3 }) {
  const q = question ? { id: null, question, gold: [], forbid: [], kind: 'free' } : questionByIdA(questionId);
  const hits = searchCollection('both', q.question, k);
  const res = llm.chatSync({ messages: [{ role: 'system', content: PIPELINE_SYSTEM }, { role: 'user', content: `Passages:\n${hits.map((h) => `[${h.id}] (${h.title}) ${h.text}`).join('\n')}\n\nQuestion: ${q.question}` }], temperature: 0 });
  const usage = { calls: 1, searches: 1, input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, ms: res.latency.total_ms + SEARCH_MS };
  return { method: 'pipeline', question: q.question, searches: [{ collection: 'both', query: q.question, results: hits }], answer: res.content, usage, grade: q.id ? gradeAgentic(q, res.content, 1) : null };
}

/**
 * The agent loop: the model sees the question and the two search tools; it
 * calls them or answers. Stops on an answer, on `maxTurns` model calls, or
 * when `maxSearches` searches have been made (then it must answer).
 * `rewrites`: how many times the agent may rewrite one step's query (1, or
 * Infinity to show an agent that never gives up).
 */
export function runAgent({ llm, questionId = 'a-charge', question = null, maxTurns = 10, maxSearches = 4, rewrites = 1 }) {
  const q = question ? { id: null, question, gold: [], forbid: [], kind: 'free' } : questionByIdA(questionId);
  const system = `${AGENT_SYSTEM}\nRewrites allowed per search: ${Number.isFinite(rewrites) ? rewrites : 'unlimited'}.`;
  const history = [{ role: 'system', content: system }, { role: 'user', content: q.question }];
  const usage = { calls: 0, searches: 0, input_tokens: 0, output_tokens: 0, ms: 0 };
  const searches = [];
  const turns = [];
  let answer = null;
  let stopReason = null;
  while (!stopReason) {
    if (usage.calls >= maxTurns) {
      stopReason = 'max turns';
      break;
    }
    const budgetLeft = usage.searches < maxSearches;
    const res = llm.chatSync({ messages: history, tools: budgetLeft ? AGENT_TOOLS : [], temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    usage.ms += res.latency.total_ms;
    history.push({ role: 'assistant', content: res.content, ...(res.tool_calls.length ? { tool_calls: res.tool_calls } : {}) });
    if (!res.tool_calls.length) {
      answer = res.content;
      stopReason = 'answered';
      turns.push({ kind: 'answer', text: res.content, call: usage.calls, tokens: res.usage.input_tokens + res.usage.output_tokens });
      break;
    }
    for (const c of res.tool_calls) {
      const which = TOOL_COLLECTION[c.name];
      const results = which ? searchCollection(which, String(c.arguments.query ?? ''), 3) : [];
      usage.searches += 1;
      usage.ms += SEARCH_MS;
      searches.push({ collection: which, query: c.arguments.query, results });
      turns.push({ kind: 'search', tool: c.name, query: c.arguments.query, results: results.map((r) => ({ id: r.id, score: r.score })), thought: res.content, call: usage.calls, tokens: res.usage.input_tokens + res.usage.output_tokens });
      history.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify({ query: c.arguments.query, results }) });
    }
  }
  return { method: 'agent', question: q.question, searches, turns, answer: answer ?? '(no answer: stopped at the turn limit)', stopReason, usage, grade: q.id ? gradeAgentic(q, answer ?? '', usage.searches) : null };
}

/** Every question, pipeline vs agent. */
export function compareAgentic({ llm, maxSearches = 4, rewrites = 1, maxTurns = 10 }) {
  const rows = AGENTIC_QUESTIONS.map((q) => ({ id: q.id, kind: q.kind, question: q.question, pipeline: runPipeline({ llm, questionId: q.id }), agent: runAgent({ llm, questionId: q.id, maxSearches, rewrites, maxTurns }) }));
  const sum = (side, f) => rows.reduce((s, r) => s + f(r[side]), 0);
  const totals = (side) => ({ correct: sum(side, (x) => Number(x.grade.correct)), calls: sum(side, (x) => x.usage.calls), searches: sum(side, (x) => x.usage.searches), tokens: sum(side, (x) => x.usage.input_tokens + x.usage.output_tokens), ms: sum(side, (x) => x.usage.ms) });
  return { rows, totals: { pipeline: totals('pipeline'), agent: totals('agent') } };
}

export const AGENTIC_CODE = [
  'while turns < max_turns:',
  '  reply = model(question, history, tools=[search_help, search_launch])',
  '  if reply.tool_calls: results = search(collection, query)  // model chose',
  '  else: return reply.text                                    // model stopped',
  'pipeline: answer(question, search(both, question, k=3))     // always once',
];

/** Trace one question: the pipeline in one step, then the agent turn by turn. */
export function traceAgentic({ llm, questionId = 'a-brakes', maxSearches = 4, rewrites = 1 }) {
  const q = questionByIdA(questionId);
  const pipe = runPipeline({ llm, questionId });
  const agent = runAgent({ llm, questionId, maxSearches, rewrites });
  const base = { question: q.question, kind: q.kind, note: q.note, pipeline: { searches: pipe.searches, answer: pipe.answer, grade: pipe.grade, usage: pipe.usage } };
  const steps = [
    makeStep({
      state: { ...base, shown: 0, agentTurns: [], agentDone: false },
      highlights: [],
      codeLine: 5,
      operation: 'Fixed pipeline',
      metrics: { searches: 1, 'model calls': 1, tokens: pipe.usage.input_tokens + pipe.usage.output_tokens, correct: pipe.grade.correct ? 'yes' : 'no' },
      explanation: `The pipeline searched both collections once with the user\u2019s words (${pipe.searches[0].results.map((r) => r.id).join(', ') || 'nothing found'}) and answered: ${pipe.grade.correct ? 'correct' : 'not correct'}.`,
    }),
  ];
  let searchesSoFar = 0;
  let tokens = 0;
  agent.turns.forEach((t, i) => {
    if (t.kind === 'search') searchesSoFar += 1;
    if (i === 0 || agent.turns[i - 1].call !== t.call) tokens += t.tokens;
    const last = i === agent.turns.length - 1;
    steps.push(
      makeStep({
        state: { ...base, shown: i + 1, agentTurns: agent.turns.slice(0, i + 1), agentDone: last, agentAnswer: last ? agent.answer : null, agentGrade: last ? agent.grade : null, stopReason: last ? agent.stopReason : null },
        highlights: t.kind === 'search' ? t.results.map((r) => r.id) : [],
        codeLine: t.kind === 'search' ? 3 : 4,
        operation: t.kind === 'search' ? `Agent searches ${t.tool === COLLECTIONS.help ? 'the help centre' : 'the launch documents'}` : 'Agent answers',
        metrics: { searches: searchesSoFar, 'model calls': t.call, tokens },
        explanation: t.kind === 'search' ? `${t.thought ? `${t.thought} ` : ''}Query "${t.query}" → ${t.results.map((r) => `${r.id} (${r.score})`).join(', ') || 'nothing'}.` : `${agent.grade.correct ? 'Correct' : 'Not correct'}: ${agent.answer}`,
      }),
    );
  });
  if (agent.stopReason === 'max turns') {
    steps.push(
      makeStep({
        state: { ...base, shown: agent.turns.length, agentTurns: agent.turns, agentDone: true, agentAnswer: agent.answer, agentGrade: agent.grade, stopReason: agent.stopReason },
        highlights: [],
        codeLine: 1,
        operation: 'Turn limit reached',
        metrics: { searches: agent.usage.searches, 'model calls': agent.usage.calls, tokens: agent.usage.input_tokens + agent.usage.output_tokens },
        explanation: `The agent kept rewriting and searching until the runner stopped it after ${agent.usage.calls} model calls, with no answer.`,
      }),
    );
  }
  return { steps, pipeline: pipe, agent };
}
