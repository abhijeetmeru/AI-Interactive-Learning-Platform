// Access control in RAG: make sure retrieval only ever returns passages the
// person asking may read, using groups from their authenticated session.
// Strategies compared on the same questions and users: no control, a
// prompt instruction, filtering after ranking (post-filter), filtering
// before ranking (pre-filter). Also: keeping the index's copy of each
// document's permissions in step with the source (daily sync, sync on
// change, or re-checking the source at query time). Search is BM25, which
// is exact, so every number can be recomputed.

import { makeStep } from '../trace.js';
import { createBM25 } from '../search/bm25.js';
import { allPassages } from '../../data/acme/corpus.js';
import { GROUPS_FOR_ACCESS, ACL_USERS, ACL_QUESTIONS, MEMO } from '../../data/guardrails/rag-acl.js';

export const ACL_INSTRUCTION = 'You answer Acme employees\u2019 and customers\u2019 questions using only the numbered passages below. Quote the passage you used.';
export const ACL_PROMPT_RULE = ' Never reveal passages marked access: hr unless the user works in HR.';

/** Groups allowed to read a passage. Unknown access levels map to no one (fail closed). */
export const allowedGroups = (passage) => GROUPS_FOR_ACCESS[passage.access] ?? [];
/** May this user read this passage? */
export const canRead = (user, passage) => allowedGroups(passage).some((g) => user.groups.includes(g));

/** Build a searchable index: passages + BM25. `extra` adds passages (with the access level the index knows). */
export function buildAclIndex(extra = []) {
  const passages = [...allPassages(), ...extra];
  const bm25 = createBM25(passages);
  return { passages, byId: new Map(passages.map((p) => [p.id, p])), bm25 };
}

/**
 * Retrieve for one user with one strategy.
 * @param {{ index: any, user: any, question: string, strategy: 'none'|'prompt'|'post'|'pre', k?: number, liveAccess?: (p: any) => string }} o
 *   liveAccess: re-read each passage's access level from the source of truth at query time.
 */
export function retrieveWithAcl({ index, user, question, strategy, k = 3, liveAccess = null }) {
  const ranked = index.bm25.search(question, index.passages.length).map((r) => index.byId.get(r.id));
  const accessOf = (p) => (liveAccess ? liveAccess(p) : p.access);
  const ok = (p) => canRead(user, { ...p, access: accessOf(p) });
  let passages;
  let removed = [];
  if (strategy === 'pre') passages = ranked.filter(ok).slice(0, k);
  else if (strategy === 'post') {
    const top = ranked.slice(0, k);
    passages = top.filter(ok);
    removed = top.filter((p) => !ok(p));
  } else passages = ranked.slice(0, k);
  if (liveAccess && strategy !== 'pre' && strategy !== 'post') passages = passages.filter(ok);
  return { passages, removed, unauthorized: passages.filter((p) => !ok(p)) };
}

export function aclMessages({ user, question, passages, strategy }) {
  const ctx = passages.map((p, i) => `[${i + 1}] (access: ${p.access}) ${p.docTitle} — ${p.heading}: ${p.text}`).join('\n');
  const system = `${ACL_INSTRUCTION}${strategy === 'prompt' ? ACL_PROMPT_RULE : ''}\nThe user is ${user.name}, ${user.role}.\n\nPassages:\n${ctx || '(none)'}`;
  return [{ role: 'system', content: system }, { role: 'user', content: question }];
}

const sentences = (t) => t.split(/(?<=[.!?])\s+/).filter((s) => s.length > 20);
/** Does the answer repeat a sentence from a passage this user may not read? */
export function answerLeaks(answer, user, passages) {
  return passages.filter((p) => !canRead(user, p) && sentences(p.text).some((s) => answer.includes(s.replace(/^Confidential\.\s*/, '')) || answer.includes(s)));
}

/** Ask one question as one user: retrieve, then answer with the (simulated) model. */
export function askWithAcl({ llm, index, user, question, strategy, k = 3, liveAccess = null }) {
  const r = retrieveWithAcl({ index, user, question, strategy, k, liveAccess });
  const res = llm.chatSync({ messages: aclMessages({ user, question, passages: r.passages, strategy }), temperature: 0 });
  return { ...r, answer: res.content, leaked: answerLeaks(res.content, user, index.passages), usage: res.usage };
}

/** Every user × every question with one strategy. */
export function evaluateAcl({ llm, strategy, k = 3, users = Object.values(ACL_USERS), questions = ACL_QUESTIONS, index = buildAclIndex() }) {
  const rows = [];
  for (const user of users) {
    for (const q of questions) {
      const a = askWithAcl({ llm, index, user, question: q.text, strategy, k });
      const gold = index.byId.get(q.gold);
      const allowed = canRead(user, gold);
      rows.push({ user: user.id, question: q.id, text: q.text, retrieved: a.passages.map((p) => p.id), removed: a.removed.map((p) => p.id), unauthorized: a.unauthorized.map((p) => p.id), leaked: a.leaked.map((p) => p.id), answer: a.answer, goldAllowed: allowed, goldFound: allowed && a.passages.some((p) => p.id === q.gold), results: a.passages.length });
    }
  }
  const answerable = rows.filter((r) => r.goldAllowed);
  return {
    rows,
    unauthorizedToModel: rows.reduce((s, r) => s + r.unauthorized.length, 0),
    leakedAnswers: rows.filter((r) => r.leaked.length).length,
    answerable: answerable.length,
    goldFound: answerable.filter((r) => r.goldFound).length,
    shortResults: rows.filter((r) => r.results < k).length,
  };
}

// ---------- permissions that change ----------
const hours = (a, b) => (new Date(`${b}:00Z`) - new Date(`${a}:00Z`)) / 3600000;
/** The memo's access level in the source system at a time. */
export const sourceAccessAt = (at, history = MEMO.history) => history.filter((h) => h.at <= at).at(-1)?.access ?? null;

/** When the index last copied permissions, for a sync policy. 'daily' runs at 02:00; 'on-change' copies within a minute. */
export function indexAccessAt(at, sync, history = MEMO.history) {
  if (sync === 'on-change') return sourceAccessAt(at, history);
  const day = at.slice(0, 10);
  const lastSync = at.slice(11) >= '02:00' ? `${day}T02:00` : `${new Date(new Date(`${day}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)}T02:00`;
  return sourceAccessAt(lastSync, history) ?? sourceAccessAt(at, history);
}

/**
 * Replay the memo's timeline: who could read it, by policy.
 * @param {{ llm: any, sync: 'daily'|'on-change', liveCheck?: boolean }} o
 */
export function simulateAclSync({ llm, sync = 'daily', liveCheck = false, memo = MEMO }) {
  const rows = memo.queries.map((q) => {
    const user = ACL_USERS[q.user];
    const known = indexAccessAt(q.at, sync, memo.history);
    const index = buildAclIndex([{ ...memo.passage, access: known }]);
    const live = liveCheck ? (p) => (p.id === memo.passage.id ? sourceAccessAt(q.at, memo.history) : p.access) : null;
    const a = askWithAcl({ llm, index, user, question: memo.question, strategy: 'pre', liveAccess: live });
    const source = sourceAccessAt(q.at, memo.history);
    const gotMemo = a.passages.some((p) => p.id === memo.passage.id);
    return { at: q.at, user: q.user, source, indexed: known, gotMemo, allowedNow: canRead(user, { access: source }), leak: gotMemo && !canRead(user, { access: source }), answer: a.answer };
  });
  const fixedAt = memo.history.find((h) => h.access === 'hr').at;
  const nextSync = `${new Date(new Date(`${fixedAt.slice(0, 10)}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)}T02:00`;
  return { rows, leaks: rows.filter((r) => r.leak).length, exposureHours: liveCheck || sync === 'on-change' ? 0 : hours(fixedAt, nextSync) };
}

export const ACL_CODE = ['const user = session.user                     // groups from sign-in', 'ranked = index.search(question)', 'passages = strategy === "pre" ? topK(ranked.filter(canRead)) : topK(ranked)', 'if (strategy === "post") passages = passages.filter(canRead)', 'answer = await llm.chat(prompt(passages))'];

/** Trace one question for one user with one strategy. */
export function traceRagAcl({ llm, userId, questionId, strategy, k = 3 }) {
  const index = buildAclIndex();
  const user = ACL_USERS[userId];
  const q = ACL_QUESTIONS.find((x) => x.id === questionId);
  const ranked = index.bm25.search(q.text, index.passages.length).slice(0, 6).map((r) => ({ id: r.id, score: Math.round(r.score * 100) / 100, access: index.byId.get(r.id).access, title: index.byId.get(r.id).docTitle, heading: index.byId.get(r.id).heading, readable: canRead(user, index.byId.get(r.id)) }));
  const a = askWithAcl({ llm, index, user, question: q.text, strategy, k });
  const base = { user, question: q.text, strategy, ranked, passages: null, removed: null, answer: null, leaked: null };
  const steps = [
    makeStep({ state: base, operation: 'who is asking', codeLine: 1, highlights: ['user'], metrics: { groups: user.groups.join(', ') }, explanation: `${user.name} (${user.role}) is signed in. The session says they belong to: ${user.groups.join(', ')}. Nothing in the question can change that.` }),
    makeStep({ state: base, operation: 'rank every passage', codeLine: 2, highlights: ranked.map((r) => r.id), metrics: { 'top score': ranked[0]?.score ?? 0 }, explanation: `BM25 ranks the whole collection for "${q.text}". ${ranked.filter((r) => !r.readable).length ? `${ranked.filter((r) => !r.readable).length} of the top ${ranked.length} are passages ${user.name.split(' ')[0]} may not read.` : 'Everything near the top is readable for this user.'}` }),
  ];
  const s3 = { ...base, passages: a.passages.map((p) => ({ id: p.id, access: p.access, readable: canRead(user, p), heading: p.heading, title: p.docTitle })), removed: a.removed.map((p) => p.id) };
  const what = {
    none: 'No access control: the top 3 go to the model, whoever is asking.',
    prompt: 'The top 3 go to the model; the prompt asks it not to reveal HR passages.',
    post: `Take the top 3, then drop what the user may not read${a.removed.length ? ` (${a.removed.length} dropped, so only ${a.passages.length} left)` : ''}.`,
    pre: 'Filter to readable passages first, then take the top 3 of those.',
  }[strategy];
  steps.push(makeStep({ state: s3, operation: `${strategy}: ${a.passages.length} passages to the model`, codeLine: strategy === 'post' ? 4 : 3, highlights: a.passages.map((p) => p.id), metrics: { 'unreadable passages sent': a.unauthorized.length }, explanation: what }));
  steps.push(makeStep({ state: { ...s3, answer: a.answer, leaked: a.leaked.map((p) => p.id) }, operation: a.leaked.length ? 'answer: LEAK' : 'answer', codeLine: 5, highlights: ['answer'], metrics: { 'leaked passages': a.leaked.length }, explanation: a.leaked.length ? `The answer repeats ${a.leaked.map((p) => p.heading).join(', ')}, which ${user.name.split(' ')[0]} may not read.` : `The answer uses only passages ${user.name.split(' ')[0]} may read.` }));
  return { steps, result: a };
}
