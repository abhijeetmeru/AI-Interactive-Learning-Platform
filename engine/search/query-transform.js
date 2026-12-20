// Query transformations (Module 8): change the query before searching.
//
//  - Conversational rewrite: turn a follow-up ("What about interns?") into a
//    standalone question using the chat history. Real systems ask a language
//    model; the course's Mock LLM returns scripted rewrites (see
//    data/acme/query-examples.js), and `naiveHistoryQuery` shows the cheap
//    alternative of gluing the history on.
//  - Expansion: add synonyms from a hand-written list so keyword search can
//    match the documents' words.
//  - Multi-query (decomposition): split a question into several, search each,
//    fuse the result lists with Reciprocal Rank Fusion.

import { reciprocalRankFusion } from './fusion.js';
import { tokenizeForSearch } from './bm25.js';

/** The rewrite instruction used by the lessons and recognised by the Mock LLM. */
export const REWRITE_INSTRUCTION =
  'Rewrite the user\u2019s last message as a standalone search query. Use the conversation to fill in what it refers to. Reply with the query only.';

/**
 * The messages for a rewrite request: the instruction, the history as a transcript, and the follow-up.
 * @param {{ role: string, content: string }[]} turns earlier messages
 * @param {string} followUp
 */
export function rewriteMessages(turns, followUp) {
  const transcript = turns.map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`).join('\n');
  return [
    { role: 'system', content: REWRITE_INSTRUCTION },
    { role: 'user', content: `Conversation:\n${transcript}\n\nLast message: ${followUp}` },
  ];
}

/** Read the transcript and last message back out of a rewrite request (used by the Mock LLM). */
export function parseRewriteRequest(text) {
  const m = String(text).match(/Conversation:\s*\n([\s\S]*?)\n\s*\nLast message:\s*(.+)\s*$/);
  if (!m) return null;
  const turns = m[1]
    .split('\n')
    .map((line) => line.match(/^(User|Assistant):\s*(.*)$/))
    .filter(Boolean)
    .map((x) => ({ role: x[1] === 'User' ? 'user' : 'assistant', content: x[2] }));
  return { turns, followUp: m[2].trim() };
}

/** The cheap alternative to rewriting: every user message in the chat glued together. */
export function naiveHistoryQuery(turns, followUp) {
  return [...turns.filter((t) => t.role === 'user').map((t) => t.content), followUp].join(' ');
}

/**
 * Add synonyms after each query word that has an entry in `synonyms`.
 * @param {string} query
 * @param {Record<string, readonly string[]>} synonyms
 * @returns {{ query: string, added: string[] }}
 */
export function expandQuery(query, synonyms) {
  const added = [];
  for (const word of tokenizeForSearch(query)) for (const s of synonyms[word] ?? []) if (!added.includes(s)) added.push(s);
  return { query: added.length ? `${query} ${added.join(' ')}` : query, added };
}

/**
 * Run several queries and merge their ranked lists with RRF.
 * @param {string[]} queries
 * @param {(q: string) => string[]} retrieve  returns ids, best first
 * @returns {{ id: string, score: number, ranks: Record<string, number|null> }[]}
 */
export function multiQuerySearch(queries, retrieve) {
  if (!Array.isArray(queries) || queries.length === 0) throw new RangeError('multiQuerySearch needs at least one query');
  return reciprocalRankFusion(queries.map((q, i) => ({ name: `q${i + 1}`, ids: retrieve(q) })));
}
