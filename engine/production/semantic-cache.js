// Semantic caching (Module 19): reuse an earlier answer when a new question
// means the same thing. A question's vector is the average of the course's
// real all-MiniLM-L6-v2 word vectors for its content words (APPROXIMATE: a
// real sentence encoder reads the whole sentence, and words outside the
// course's 588-word vocabulary are dropped). The stream of questions, their
// popularity, the answers and the costs are simulated and seeded.

import { makeStep } from '../trace.js';
import { cosineSimilarity } from '../math/vector.js';
import { createRng, hashString } from '../random.js';
import { INTENTS } from '../../data/production/cache-queries.js';
import { callCost, callLatency, sum, round } from './models.js';

export const STOPWORDS = new Set('a an the is are was were be do does did can could will would should i you your my me we our us it its of to in on for with at by from and or what how when where which who why this that these those have has had there any about much many long get after'.split(' '));

/** Content words of a question that have a vector, after a tiny stemmer (drop a final "s" or "ed" if that is a known word). */
export function contentWords(store, text) {
  const words = (String(text).toLowerCase().match(/[a-z][a-z0-9]*/g) ?? []).filter((w) => !STOPWORDS.has(w));
  const known = (w) => (store.hasWord(w) ? w : store.hasWord(w.replace(/s$/, '')) ? w.replace(/s$/, '') : store.hasWord(w.replace(/ed$/, '')) ? w.replace(/ed$/, '') : null);
  return { used: words.map(known).filter(Boolean), dropped: words.filter((w) => !known(w)) };
}

/** The approximate question vector (null if no content word is known). */
export function questionVector(store, text) {
  const { used } = contentWords(store, text);
  return used.length ? store.embedApproximate(used.join(' ')).vector : null;
}

/** Exact-match key: lower case, punctuation and extra spaces removed. */
export const exactKey = (text) => String(text).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Personal questions mention an order number. */
export const isPersonal = (text) => /\bAC-\d+/i.test(text);

/** Greetings, sign-offs and extra details customers add (illustrative). */
export const PREFIXES = Object.freeze(['Hi, ', 'Hello! ', 'Quick question: ', 'Hey, ', 'Good morning, ']);
export const SUFFIXES = Object.freeze([' Thanks', ' Thank you!', ' :)', ' Cheers']);
export const DETAILS = Object.freeze([' this week', ' as a new customer', ' in December', ' today', ' for an e-bike']);

/** A day of questions (seeded): intents by popularity, a random phrasing, order numbers for personal ones. */
export function cacheStream({ n = 2000, seed = 'semantic-cache' } = {}) {
  const rng = createRng(hashString(seed));
  const total = sum(INTENTS.map((i) => i.popularity));
  const out = [];
  for (let k = 0; k < n; k++) {
    let u = rng() * total;
    let intent = INTENTS[INTENTS.length - 1];
    for (const i of INTENTS) {
      if ((u -= i.popularity) < 0) {
        intent = i;
        break;
      }
    }
    const phrasing = intent.phrasings[Math.floor(rng() * intent.phrasings.length)].replace('{n}', String(20000 + Math.floor(rng() * 400)));
    // How real customers type: greetings and sign-offs (ignored by the vector), and small extra details
    const prefix = rng() < 0.4 ? PREFIXES[Math.floor(rng() * PREFIXES.length)] : '';
    const suffix = rng() < 0.3 ? SUFFIXES[Math.floor(rng() * SUFFIXES.length)] : '';
    const detail = rng() < 0.5 ? DETAILS[Math.floor(rng() * DETAILS.length)] : '';
    const core = detail ? phrasing.replace(/([?.!]?)$/, `${detail}$1`) : phrasing;
    const text = prefix + (prefix ? core[0].toLowerCase() + core.slice(1) : core) + suffix;
    out.push({ id: `c${k + 1}`, intent: intent.id, personal: Boolean(intent.personal), text, at: Math.round(((k + rng()) / n) * 86400) });
  }
  return out;
}

/** Tokens of one uncached call (system prompt + question + retrieved help page; short answer). Illustrative. */
export const CALL = Object.freeze({ inputTokens: 900, outputTokens: 80 });
/** Simulated time to embed a question and search the cache. */
export const LOOKUP_MS = 25;

/**
 * Replay the stream through a cache.
 * @param {object} store the embedding store
 * @param {{ mode?: 'none'|'exact'|'semantic', threshold?: number, skipPersonal?: boolean, ttlHours?: number,
 *           policyChangeAt?: number|null, invalidateOnChange?: boolean, stream?: any[] }} o
 *   policyChangeAt: time (s) when the refund answer changes; cached refund answers from before become stale.
 */
const memo = new WeakMap();
export function simulateCache(store, opts = {}) {
  if (opts.stream) return runCache(store, opts);
  if (!memo.has(store)) memo.set(store, new Map());
  const m = memo.get(store);
  const key = JSON.stringify(opts);
  if (!m.has(key)) m.set(key, runCache(store, opts));
  return m.get(key);
}

function runCache(store, { mode = 'semantic', threshold = 0.9, skipPersonal = false, ttlHours = Infinity, policyChangeAt = null, invalidateOnChange = false, stream } = {}) {
  const qs = stream ?? cacheStream();
  const entries = [];
  const vec = new Map();
  const vOf = (t) => {
    if (!vec.has(t)) vec.set(t, questionVector(store, t));
    return vec.get(t);
  };
  let version = 1;
  const rows = [];
  for (const q of qs) {
    if (policyChangeAt !== null && version === 1 && q.at >= policyChangeAt) {
      version = 2;
      if (invalidateOnChange) for (const e of entries) if (e.intent === 'refund-policy') e.dead = true;
    }
    const live = entries.filter((e) => !e.dead && q.at - e.at <= ttlHours * 3600);
    let best = null;
    if (mode !== 'none' && !(skipPersonal && isPersonal(q.text))) {
      if (mode === 'exact') best = live.find((e) => e.key === exactKey(q.text)) ?? null;
      else {
        const v = vOf(q.text);
        for (const e of live) {
          const s = cosineSimilarity(v, e.vector);
          if (!best || s > best.score) best = { ...e, score: s, entry: e };
        }
        if (best && best.score < threshold) best = null;
      }
    }
    if (best) {
      const sameQuestion = best.intent === q.intent && (!q.personal || best.text === q.text);
      const stale = best.intent === 'refund-policy' && best.version !== version;
      rows.push({ id: q.id, text: q.text, intent: q.intent, hit: true, matched: best.text, matchedIntent: best.intent, score: best.score ?? 1, correct: sameQuestion && !stale, stale: sameQuestion && stale, cost: 0, latencyMs: LOOKUP_MS });
    } else {
      rows.push({ id: q.id, text: q.text, intent: q.intent, hit: false, correct: true, cost: callCost('large', CALL.inputTokens, CALL.outputTokens), latencyMs: (mode === 'none' ? 0 : LOOKUP_MS) + callLatency('large', CALL.outputTokens) });
      if (mode !== 'none' && !(skipPersonal && isPersonal(q.text))) entries.push({ text: q.text, key: exactKey(q.text), vector: mode === 'semantic' ? vOf(q.text) : null, intent: q.intent, at: q.at, version });
    }
  }
  const hits = rows.filter((r) => r.hit);
  const wrong = rows.filter((r) => !r.correct);
  const baseline = rows.length * callCost('large', CALL.inputTokens, CALL.outputTokens);
  return {
    rows,
    n: rows.length,
    hits: hits.length,
    hitRate: hits.length / rows.length,
    wrong: wrong.length,
    wrongRate: wrong.length / rows.length,
    stale: rows.filter((r) => r.stale).length,
    leaks: wrong.filter((r) => r.intent === 'order-status').length,
    precision: hits.length ? hits.filter((r) => r.correct).length / hits.length : 1,
    cost: sum(rows.map((r) => r.cost)),
    saving: 1 - sum(rows.map((r) => r.cost)) / baseline,
    meanLatencyMs: sum(rows.map((r) => r.latencyMs)) / rows.length,
    entries: entries.length,
  };
}

/** Hit rate and wrong answers at each threshold (personal questions skipped). */
export function thresholdTable(store, thresholds = [0.7, 0.8, 0.85, 0.9, 0.95, 0.99]) {
  return thresholds.map((t) => {
    const r = simulateCache(store, { threshold: t, skipPersonal: true });
    return { threshold: t, hitRate: r.hitRate, wrong: r.wrong, wrongRate: r.wrongRate, precision: r.precision, saving: r.saving };
  });
}

/** Similarities between every pair of phrasings: same intent vs different intent. */
export function pairStats(store) {
  const qs = INTENTS.filter((i) => !i.personal).flatMap((i) => i.phrasings.map((p) => ({ intent: i.id, text: p, v: questionVector(store, p) })));
  const same = [];
  const diff = [];
  for (let i = 0; i < qs.length; i++) {
    for (let j = i + 1; j < qs.length; j++) {
      const s = cosineSimilarity(qs[i].v, qs[j].v);
      (qs[i].intent === qs[j].intent ? same : diff).push({ score: s, a: qs[i].text, b: qs[j].text });
    }
  }
  same.sort((a, b) => a.score - b.score);
  diff.sort((a, b) => b.score - a.score);
  return { same, diff };
}

export const CACHE_CODE = ['skip the cache for personal questions (order numbers, account data)', 'v = embed(question); best = most similar cached question (same tenant, same version)', 'if similarity(v, best) ≥ threshold: return best.answer', 'else: call the model, store (question, v, answer, time, version)', 'expire entries after the TTL; drop them when the source document changes'];

/** Trace: the first questions of the day through the cache, then the totals. */
export function traceSemanticCache(store, { threshold = 0.9, skipPersonal = true, show = 14 } = {}) {
  const stream = cacheStream().slice(0, 400);
  const run = simulateCache(store, { threshold, skipPersonal, stream });
  const steps = [];
  const shown = [];
  let entries = 0;
  for (const r of run.rows.slice(0, show)) {
    if (!r.hit && !(skipPersonal && isPersonal(r.text))) entries += 1;
    shown.push({ id: r.id, text: r.text, hit: r.hit, matched: r.matched ?? null, score: r.score != null ? round(r.score, 3) : null, correct: r.correct });
    steps.push(
      makeStep({
        state: { threshold, rows: [...shown], entries, summary: null },
        operation: r.hit ? (r.correct ? 'hit' : 'wrong hit') : 'miss → model',
        codeLine: r.hit ? 3 : skipPersonal && isPersonal(r.text) ? 1 : 4,
        highlights: [r.id],
        metrics: { similarity: r.score != null ? r.score.toFixed(3) : '–', 'cached questions': entries },
        explanation: r.hit
          ? `"${r.text}" is ${r.score.toFixed(3)} similar to the cached "${r.matched}" (threshold ${threshold}), so the cached answer is returned in about ${LOOKUP_MS} ms. ${r.correct ? 'It is the right answer.' : 'But that answer is for a different question: a wrong answer, served instantly.'}`
          : skipPersonal && isPersonal(r.text)
            ? `"${r.text}" mentions an order number: personal, so it skips the cache and goes to the model.`
            : `"${r.text}" has no cached question at ${threshold} or above, so the model answers it and the answer is cached.`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { threshold, rows: shown, entries: run.entries, summary: { hitRate: run.hitRate, wrong: run.wrong, saving: run.saving, n: run.n } },
      operation: `first ${run.n} questions`,
      codeLine: 3,
      metrics: { 'hit rate': `${round(run.hitRate * 100, 1)}%`, 'wrong answers': run.wrong, 'cost saved': `${round(run.saving * 100, 1)}%` },
      explanation: `Over the first ${run.n} questions: ${round(run.hitRate * 100, 1)}% came from the cache, ${run.wrong} of them with a wrong answer, and the model bill fell by ${round(run.saving * 100, 1)}%.`,
    }),
  );
  return { steps, result: run };
}
