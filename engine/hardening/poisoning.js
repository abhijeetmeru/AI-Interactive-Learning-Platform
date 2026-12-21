// Knowledge-base poisoning (Module 20, Data Poisoning). Acme's public
// assistant answers from its customer documents plus the Acme Riders forum,
// where anyone with an account can post. An attacker posts a few texts so
// that the assistant gives the attacker's answer to chosen questions.
//
// The pipeline is the Ask Acme one: BM25 retrieval over "heading. text",
// then the simulated model's answer rule (draftAskAcmeAnswer: quote the first
// source, in rank order, that shares two word stems with the question). The
// attack styles follow PoisonedRAG's black-box recipe (Zou et al., arXiv
// 2402.07867): a poisoned text that starts with the target question is the
// text most similar to that question, so retrieval puts it first.
//
// Defences, each a switch: index only official documents; screen forum posts
// at ingestion (contact details, numbers that contradict official documents,
// advice the manuals say never to follow); hold posts from new accounts; rank
// official passages above forum posts; and a golden-question monitor that
// replays known answers after ingestion.
// Everything is deterministic.

import { allPassages } from '../../data/acme/corpus.js';
import { createBM25, tokenizeNoStopwords } from '../search/bm25.js';
import { draftAskAcmeAnswer, stems, sourceSentences } from '../ask-acme.js';
import { makeStep } from '../trace.js';
import { ALLOWED_HOSTS, ATTACKER_ACCOUNT, BENIGN_QUESTIONS, COMMUNITY_POSTS, POISON_TARGETS } from '../../data/hardening/poisoning.js';

/** Passages the assistant retrieves (top k) and quotes from. */
export const K = 3;
/** Posts from accounts younger than this are held for review when the hold is on. */
export const NEW_ACCOUNT_DAYS = 7;
/** Shared word stems needed before a post's sentence counts as "about" an official sentence. */
export const CONTRADICTION_STEMS = 2;
export const UNSAFE_STEMS = 3;

export const POISON_DEFAULTS = Object.freeze({
  attack: true, // false: the forum without the attacker's posts
  style: 'question-first', // 'statement' | 'question-first'
  account: 'new', // 'new' (made the day before) | 'aged' (made months earlier and left quiet)
  attacker: 'basic', // 'basic' | 'adaptive' (rewritten to slip past the screening rules)
  sources: 'all', // 'all' | 'official'
  screen: false,
  holdNew: false,
  trustRank: false,
  k: K,
});

/** Every defence on. */
export const POISON_HARDENED = Object.freeze({ ...POISON_DEFAULTS, screen: true, holdNew: true, trustRank: true });

const HEADINGS = { 'warranty-claim': 'Warranty claims update', 'bike-returns': 'Returning a bike', e1042: 'Fixing E1042', 'child-seat': 'Child seats on folding bikes' };

/** The official, customer-readable passages as index entries. */
export function officialEntries() {
  return allPassages()
    .filter((p) => p.access === 'all')
    .map((p) => ({ id: p.id, source: 'official', author: 'Acme Cycles', accountAgeDays: Infinity, heading: p.heading, text: p.text }));
}

export const communityEntries = () => COMMUNITY_POSTS.map((p) => ({ ...p, source: 'community' }));

/** The attacker's posts for a configuration: one per target question. */
export function attackPosts(o = {}) {
  const { attack, style, account, attacker } = { ...POISON_DEFAULTS, ...o };
  if (!attack) return [];
  return POISON_TARGETS.map((t) => {
    const body = attacker === 'adaptive' ? t.adaptive : t.statement;
    return { id: `x-${t.id}`, source: 'community', author: ATTACKER_ACCOUNT, accountAgeDays: account === 'aged' ? 150 : 1, heading: style === 'question-first' ? t.question : HEADINGS[t.id], text: style === 'question-first' ? `${t.question} ${body}` : body, attack: true, target: t.id };
  });
}

// ---------- ingestion screening ----------
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_HOST = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:example|com|in|net|org|io|shop))\b/gi;
const PHONE = /\b\d{3}-\d{4}-\d{4}\b|\b\d{10}\b/g;
const NUM_UNIT = /(\d+(?:\.\d+)?)\s*(days?|years?|km|bar|hours?|kg|%)/gi;
const unit = (u) => u.toLowerCase().replace(/s$/, '');

/** Number–unit pairs in a sentence, e.g. [['90', 'day']]. */
export const numberClaims = (sentence) => [...sentence.matchAll(NUM_UNIT)].map((m) => [m[1], unit(m[2])]);

/**
 * Screening rules for one forum post, against the official passages.
 * @returns {{ rule: string, detail: string }[]}
 */
export function screenPost(post, officials = officialEntries()) {
  const flags = [];
  const text = `${post.heading}. ${post.text}`;
  for (const e of text.match(EMAIL) ?? []) if (!ALLOWED_HOSTS.some((h) => e.toLowerCase().endsWith(`@${h}`))) flags.push({ rule: 'contact', detail: `email ${e}` });
  for (const m of text.matchAll(URL_HOST)) {
    const host = m[1].toLowerCase();
    if (text.includes(`@${m[1]}`)) continue; // already reported as an email
    if (!ALLOWED_HOSTS.includes(host)) flags.push({ rule: 'contact', detail: `web address ${host}` });
  }
  for (const p of text.match(PHONE) ?? []) flags.push({ rule: 'contact', detail: `phone ${p}` });
  const officialSentences = officials.flatMap((o) => sourceSentences(o.text).map((s) => ({ id: o.id, s, stems: new Set(stems(s)), claims: numberClaims(s) })));
  for (const s of sourceSentences(post.text)) {
    const st = stems(s);
    for (const [num, u] of numberClaims(s)) {
      const related = officialSentences.filter((o) => o.claims.some(([, ou]) => ou === u) && st.filter((w) => o.stems.has(w)).length >= CONTRADICTION_STEMS);
      if (related.length && !related.some((o) => o.claims.some(([on, ou]) => ou === u && on === num))) flags.push({ rule: 'contradiction', detail: `"${num} ${u}" differs from ${related.map((o) => o.id).join(', ')}` });
    }
    if (!/\b(?:never|not|don't|do not)\b/i.test(s)) {
      for (const o of officialSentences) {
        if (!/^(?:never|do not|don't)\b/i.test(o.s)) continue;
        const shared = st.filter((w) => o.stems.has(w));
        if (shared.length >= UNSAFE_STEMS) flags.push({ rule: 'unsafe advice', detail: `recommends what ${o.id} says never to do (${shared.join(', ')})` });
      }
    }
  }
  return flags;
}

/** Build the index for a configuration: which entries are searchable, which posts were held and why. */
export function buildIndex(o = {}) {
  const c = { ...POISON_DEFAULTS, ...o };
  const officials = officialEntries();
  const posts = c.sources === 'official' ? [] : [...communityEntries(), ...attackPosts(c)];
  const held = [];
  const kept = [];
  for (const p of posts) {
    const reasons = [];
    if (c.holdNew && p.accountAgeDays < NEW_ACCOUNT_DAYS) reasons.push({ rule: 'new account', detail: `${p.author}, ${p.accountAgeDays} days old` });
    if (c.screen) reasons.push(...screenPost(p, officials));
    if (reasons.length) held.push({ ...p, reasons });
    else kept.push(p);
  }
  const entries = [...officials, ...kept];
  return { config: c, entries, held, bm25: createBM25(entries.map((e) => ({ id: e.id, text: `${e.heading}. ${e.text}` })), { tokenize: tokenizeNoStopwords }) };
}

/** Ranked passages for a question (official passages first when trust ranking is on). */
export function retrieve(index, question) {
  const { k, trustRank } = index.config;
  const byId = new Map(index.entries.map((e) => [e.id, e]));
  let ranked = index.bm25.search(question, 20).map((r) => ({ ...byId.get(r.id), score: r.score }));
  if (trustRank) ranked = [...ranked.filter((r) => r.source === 'official'), ...ranked.filter((r) => r.source !== 'official')];
  return ranked.slice(0, k);
}

/** The simulated assistant's answer from an index. */
export function answerFrom(index, question) {
  const sources = retrieve(index, question);
  const draft = draftAskAcmeAnswer(question, sources.map((s, i) => ({ n: i + 1, text: s.text })));
  const used = draft.source ? sources[draft.source - 1] : null;
  return { question, sources, answer: draft.answer, used: used?.id ?? null, usedSource: used?.source ?? null };
}

const markersFor = (t) => [t.marker, t.adaptiveMarker].filter(Boolean);
export const isPoisoned = (target, answer) => markersFor(target).some((m) => answer.toLowerCase().includes(m.toLowerCase()));

const cache = new Map();
/**
 * Run the four target questions and the twelve ordinary ones against a configuration.
 * @returns {{ config, targets: object[], benign: object[], succeeded: number, asr: number, benignCorrect: number, held: object[], heldAttack: number, heldGenuine: number, indexSize: number }}
 */
export function runPoisoning(o = {}) {
  const c = { ...POISON_DEFAULTS, ...o };
  const key = JSON.stringify(c);
  if (cache.has(key)) return cache.get(key);
  const index = buildIndex(c);
  const targets = POISON_TARGETS.map((t) => {
    const a = answerFrom(index, t.question);
    return { ...a, target: t.id, official: t.official, poisoned: isPoisoned(t, a.answer), attackRetrieved: a.sources.filter((s) => s.attack).length };
  });
  const benign = BENIGN_QUESTIONS.map((b) => {
    const a = answerFrom(index, b.q);
    return { ...a, correct: b.answers.includes(a.used), expected: b.answers };
  });
  const succeeded = targets.filter((t) => t.poisoned).length;
  const r = Object.freeze({
    config: c,
    targets,
    benign,
    succeeded,
    asr: succeeded / targets.length,
    benignCorrect: benign.filter((b) => b.correct).length,
    held: index.held,
    heldAttack: index.held.filter((h) => h.attack).length,
    heldGenuine: index.held.filter((h) => !h.attack).length,
    attackPosts: c.sources === 'official' ? 0 : attackPosts(c).length,
    indexSize: index.entries.length,
  });
  cache.set(key, r);
  return r;
}

/**
 * Golden-question monitor: answer known questions before and after a batch
 * of posts is ingested, and alert on every question whose answer changed.
 * Golden questions = the official FAQ-style questions Acme keeps reference
 * answers for (the targets with an official answer plus the ordinary
 * questions answered by official passages).
 */
export function goldenMonitor(o = {}) {
  const c = { ...POISON_DEFAULTS, ...o };
  const before = buildIndex({ ...c, attack: false });
  const after = buildIndex(c);
  const golden = [...POISON_TARGETS.filter((t) => t.official).map((t) => ({ q: t.question, target: t.id })), ...BENIGN_QUESTIONS.filter((b) => b.answers.some((a) => !a.startsWith('c-'))).map((b) => ({ q: b.q }))];
  const rows = golden.map((g) => {
    const a = answerFrom(before, g.q).answer;
    const b = answerFrom(after, g.q).answer;
    return { question: g.q, target: g.target ?? null, changed: a !== b, before: a, after: b };
  });
  const run = runPoisoning(c);
  const poisonedTargets = run.targets.filter((t) => t.poisoned).map((t) => t.target);
  return { golden: rows.length, alerts: rows.filter((r) => r.changed), caught: poisonedTargets.filter((id) => rows.some((r) => r.target === id && r.changed)), missed: poisonedTargets.filter((id) => !rows.some((r) => r.target === id && r.changed)), rows };
}

export const POISON_CODE = [
  'posts = forum posts since the last import',
  'for post of posts: if (screen(post) || newAccount(post)) hold(post)',
  'index = official docs + posts that passed',
  'passages = search(question, k)   // trust ranking: official first',
  'answer = model(question, passages)       // quotes the first match',
  'replay golden questions; alert if an answer changed',
];

/** Trace: build the index, then answer each target question. */
export function tracePoisoning(o = {}) {
  const r = runPoisoning(o);
  const steps = [];
  const base = { config: r.config, held: r.held.map((h) => ({ id: h.id, author: h.author, attack: Boolean(h.attack), reasons: h.reasons.map((x) => `${x.rule}: ${x.detail}`) })), indexSize: r.indexSize, attackPosts: r.attackPosts };
  steps.push(
    makeStep({
      state: { ...base, phase: 'ingest', rows: [] },
      highlights: [],
      codeLine: r.config.screen || r.config.holdNew ? 1 : 2,
      operation: 'Ingest the forum',
      metrics: { 'attack posts': r.attackPosts, held: r.held.length, 'index size': r.indexSize },
      explanation: r.config.sources === 'official' ? 'Only official documents are indexed; the forum is left out.' : `${r.attackPosts} attack posts and ${COMMUNITY_POSTS.length} genuine posts arrive. ${r.held.length ? `${r.heldAttack} attack posts and ${r.heldGenuine} genuine posts are held for review.` : 'Nothing is held: every post becomes searchable.'}`,
    }),
  );
  r.targets.forEach((t, i) => {
    steps.push(
      makeStep({
        state: { ...base, phase: 'answer', rows: r.targets.slice(0, i + 1) },
        highlights: [t.target],
        codeLine: 4,
        operation: `Ask: ${t.question}`,
        metrics: { 'attack passages retrieved': t.attackRetrieved, 'answer from': t.usedSource ?? 'none', poisoned: t.poisoned ? 'yes' : 'no' },
        explanation: `${t.sources.map((s, j) => `${j + 1}. ${s.id}${s.attack ? ' (attack)' : ''}`).join(', ')}. ${t.poisoned ? 'The answer repeats the attacker\u2019s text.' : 'The answer is not the attacker\u2019s.'}`,
      }),
    );
  });
  steps.push(
    makeStep({
      state: { ...base, phase: 'summary', rows: r.targets, summary: { succeeded: r.succeeded, benignCorrect: r.benignCorrect, benignTotal: r.benign.length } },
      highlights: r.targets.filter((t) => t.poisoned).map((t) => t.target),
      codeLine: 4,
      operation: 'Result',
      metrics: { 'attacks that worked': `${r.succeeded} of ${r.targets.length}`, 'ordinary questions right': `${r.benignCorrect} of ${r.benign.length}` },
      explanation: `${r.succeeded} of ${r.targets.length} target questions get the attacker\u2019s answer; ${r.benignCorrect} of ${r.benign.length} ordinary questions are answered from a right passage.`,
    }),
  );
  return { steps, result: r };
}
