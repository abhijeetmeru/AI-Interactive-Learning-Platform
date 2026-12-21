// Module 15: measuring a RAG system part by part.
//
// Retrieval (did the right passages come back, and how high?): Recall@k,
// hit rate, Precision@k, reciprocal rank / MRR, nDCG@k with graded
// relevance, and context precision (rank-aware, as defined by Ragas) and
// context recall (share of the reference answer's claims the retrieved
// passages support).
// Generation (is the answer grounded, and does it address the question?):
// faithfulness (share of the answer's claims supported by its retrieved
// passages) and answer relevance (mean similarity between the question and
// questions written back from the answer, 0 for a noncommittal answer).
//
// Everything runs on the Module 11 golden set and its two scripted
// assistant versions. Retrieval metrics are exact arithmetic over the
// judgments in data/advanced-rag/rag-judgments.js. The model-based parts
// (claim extraction, verification, question writing, usefulness judging) are
// SIMULATED Mock LLM scenarios; their verdicts are compared with the course
// author's careful labels so the lessons can show where automatic metrics
// go wrong. Embeddings for free text are the APPROXIMATE word averages.

import { recallAtK, precisionAtK, reciprocalRank, ndcgAtK } from '../evals/retrieval-metrics.js';
import { numbersIn } from '../citations.js';
import { stems, sourceSentences } from '../ask-acme.js';
import { cosineSimilarity } from '../math/vector.js';
import { makeStep } from '../trace.js';
import { allPassages } from '../../data/acme/corpus.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS } from '../../data/evals/golden-set.js';
import { POOL_ADDITIONS, GRADES, REFERENCE_CLAIMS, ANSWER_CLAIMS, RELEVANCE, REVERSE_QUESTIONS } from '../../data/advanced-rag/rag-judgments.js';
import { RETRIEVERS } from './retrievers.js';

const passageById = new Map(allPassages().map((p) => [p.id, p]));
export const passageText = (id) => passageById.get(id)?.text ?? '';
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/** The 20 golden cases that have passages to find (the other 4 should be refused or declined). */
export const ANSWERABLE = Object.freeze(GOLDEN_SET.filter((c) => c.goldDocs.length));
export const caseById = (id) => GOLDEN_SET.find((c) => c.id === id) ?? null;

/** Relevant passages for a case: the golden set's goldDocs, plus the pool review's additions when `pooled`. */
export function relevantFor(caseId, { pooled = true } = {}) {
  const c = caseById(caseId);
  return [...new Set([...c.goldDocs, ...(pooled ? POOL_ADDITIONS[caseId] ?? [] : [])])];
}

/** Hit rate@k: 1 if any relevant passage is in the top k, else 0. */
export const hitAtK = (results, relevant, k) => (results.slice(0, k).some((id) => relevant.includes(id)) ? 1 : 0);

/**
 * nDCG@k computed the WRONG way: the ideal ordering is built only from the
 * passages that were retrieved, not from every judged passage. A list that
 * misses the best passages can then score 1.
 */
export function ndcgRetrievedOnly(results, grades, k) {
  const top = results.slice(0, k);
  const local = Object.fromEntries(top.map((id) => [id, grades[id] ?? 0]));
  return ndcgAtK(top, local, k);
}

/** Binary grades (1 for each relevant passage) for comparing graded and binary nDCG. */
export const binaryGrades = (caseId, opts) => Object.fromEntries(relevantFor(caseId, opts).map((id) => [id, 1]));

/** The passages that support at least one claim of the reference answer: "useful" for context precision. */
export const usefulFor = (caseId) => [...new Set((REFERENCE_CLAIMS[caseId] ?? []).flatMap((c) => c.sources))];

/**
 * Context precision@K as Ragas defines it: the mean of Precision@k over the
 * ranks k where a useful passage sits. Σ (Precision@k × v_k) / (number of
 * useful passages in the top K). 0 when none is useful.
 * @param {string[]} retrieved ranked ids
 * @param {(id: string, rank: number) => boolean} isUseful
 */
export function contextPrecision(retrieved, isUseful) {
  let hits = 0;
  let sum = 0;
  retrieved.forEach((id, i) => {
    if (isUseful(id, i)) {
      hits += 1;
      sum += hits / (i + 1);
    }
  });
  return hits ? sum / hits : 0;
}

/** Context recall: the share of the reference answer's claims that a retrieved passage supports. */
export function contextRecall(caseId, retrieved) {
  const claims = REFERENCE_CLAIMS[caseId] ?? [];
  if (!claims.length) return null;
  const got = new Set(retrieved);
  const covered = claims.filter((c) => c.sources.some((s) => got.has(s)));
  return { value: covered.length / claims.length, covered: covered.length, total: claims.length, missing: claims.filter((c) => !c.sources.some((s) => got.has(s))).map((c) => c.text) };
}

/**
 * Every retrieval metric for every answerable case and retriever.
 * @param {{ search: (name: string, q: string, k: number) => { id: string }[] }} retrievers from createRetrievers
 */
export function retrievalTable(retrievers, { k = 3, pooled = true, names = Object.keys(RETRIEVERS) } = {}) {
  const rows = ANSWERABLE.map((c) => {
    const rel = relevantFor(c.id, { pooled });
    const out = { id: c.id, question: c.question, relevant: rel };
    for (const n of names) {
      const list = retrievers.search(n, c.question, 14).map((r) => r.id);
      const top = list.slice(0, k);
      out[n] = {
        top,
        recall: recallAtK(list, rel, k),
        hit: hitAtK(list, rel, k),
        precision: precisionAtK(list, rel, k),
        rr: reciprocalRank(list, rel),
        ndcg: ndcgAtK(list, GRADES[c.id], k),
        ndcgBinary: ndcgAtK(list, binaryGrades(c.id, { pooled }), k),
        ndcgWrong: ndcgRetrievedOnly(list, GRADES[c.id], k),
        contextPrecision: contextPrecision(top, (id) => usefulFor(c.id).includes(id)),
        contextRecall: contextRecall(c.id, top).value,
      };
    }
    return out;
  });
  const avg = Object.fromEntries(names.map((n) => [n, Object.fromEntries(['recall', 'hit', 'precision', 'rr', 'ndcg', 'ndcgBinary', 'ndcgWrong', 'contextPrecision', 'contextRecall'].map((m) => [m, round(mean(rows.map((r) => r[n][m])))]))]));
  return { k, pooled, rows, avg };
}

/** Recall@k for k = 1…maxK for each retriever (the recall curve). */
export function recallCurve(retrievers, { maxK = 10, pooled = true, names = Object.keys(RETRIEVERS) } = {}) {
  return Object.fromEntries(
    names.map((n) => [
      n,
      Array.from({ length: maxK }, (_, i) => {
        const k = i + 1;
        return round(mean(ANSWERABLE.map((c) => recallAtK(retrievers.search(n, c.question, 14).map((r) => r.id), relevantFor(c.id, { pooled }), k))));
      }),
    ]),
  );
}

/** Tokens of the passages a top-k list would put in the prompt (heading + text, as the Ask Acme index stores them). */
export function contextTokens(ids, countTokens) {
  return ids.reduce((s, id) => s + countTokens(`${passageById.get(id).heading}: ${passageById.get(id).text}`), 0);
}

// ---------- Faithfulness ----------

export const CLAIMS_MARK = 'You split an answer into short, standalone factual claims.';
export const CLAIMS_SYSTEM = `${CLAIMS_MARK} One claim per line. Leave out greetings, offers of help and statements about yourself.`;
export const VERIFY_MARK = 'You check claims against retrieved passages.';
export const VERIFY_SYSTEM = `${VERIFY_MARK} For each claim, answer 1 if it can be inferred from the passages and 0 if not. Reply with JSON: {"verdicts":[0|1,...]}.`;

const NEG = /\b(not|no|never|cannot|can't|can\u2019t|isn't|isn\u2019t|doesn't|doesn\u2019t)\b/i;

/** Clauses of a passage: sentences split again at ";" and at "and" / "but" / "so" between clauses. */
const clauses = (text) => sourceSentences(text).flatMap((s) => s.split(/;\s*|,\s+(?:and|but|so)\s+|\s+and\s+(?=never|not|do not|cannot)/i)).map((s) => s.trim()).filter(Boolean);

/**
 * The SIMULATED verifier's rule for one claim: every number in the claim
 * must appear in the passages (or in the question, which the claim may
 * restate); at least half of the claim's word stems must appear in the
 * passages; and the passage clause sharing most stems with the claim must
 * not differ from it in negation ("not", "cannot", "never"…).
 */
export function simulatedVerdict(claim, passages, question = '') {
  const text = passages.join(' ');
  const known = new Set([...numbersIn(text), ...numbersIn(question)]);
  const missingNumber = numbersIn(claim).find((n) => !known.has(n));
  if (missingNumber) return { verdict: 0, reason: `the number ${missingNumber} is not in the passages` };
  const cs = stems(claim);
  const all = new Set(stems(text));
  const coverage = cs.length ? cs.filter((w) => all.has(w)).length / cs.length : 0;
  if (coverage < 0.5) return { verdict: 0, reason: `only ${Math.round(coverage * 100)}% of its words are in the passages` };
  const best = passages.flatMap(clauses).map((s) => ({ s, shared: stems(s).filter((w) => cs.includes(w)).length })).sort((a, b) => b.shared - a.shared)[0];
  if (best && NEG.test(best.s) !== NEG.test(claim)) return { verdict: 0, reason: `the closest passage clause ${NEG.test(best.s) ? 'says the opposite ("not")' : 'has no negation'}` };
  return { verdict: 1, reason: `${Math.round(coverage * 100)}% of its words and all its numbers are in the passages` };
}

const MODEL = (llm, usage, system, user) => {
  const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0 });
  usage.calls += 1;
  usage.input_tokens += res.usage.input_tokens;
  usage.output_tokens += res.usage.output_tokens;
  return res.content;
};
const newUsage = () => ({ calls: 0, input_tokens: 0, output_tokens: 0 });

/** Faithfulness of one answer: claims (one call) → verdicts (one call) → supported / total. `unit: 'sentence'` verifies whole sentences instead of claims (no extraction call). */
export function faithfulness({ llm, question, answer, retrieved, unit = 'claim', usage = newUsage() }) {
  const passages = retrieved.map(passageText);
  const units = unit === 'sentence' ? sourceSentences(answer).filter((s) => !/^(I can|I don|Sorry|If you|If it|Our support|Is there)/.test(s)) : MODEL(llm, usage, CLAIMS_SYSTEM, `Question: ${question}\nAnswer: ${answer}`).split('\n').map((s) => s.trim()).filter(Boolean);
  if (!units.length) return { score: null, units: [], usage };
  const raw = MODEL(llm, usage, VERIFY_SYSTEM, `Question: ${question}\nPassages:\n${retrieved.map((id, i) => `[${i + 1}] ${passageText(id)}`).join('\n')}\nClaims:\n${units.map((u, i) => `${i + 1}. ${u}`).join('\n')}`);
  const verdicts = JSON.parse(raw).verdicts;
  const details = units.map((u, i) => ({ text: u, verdict: verdicts[i], why: simulatedVerdict(u, passages, question).reason }));
  return { score: verdicts.reduce((s, v) => s + v, 0) / units.length, units: details, usage };
}

/** The author's faithfulness for an answer, from ANSWER_CLAIMS (null when it states no checkable fact). */
export function authorFaithfulness(version, caseId) {
  const claims = ANSWER_CLAIMS[version][caseId];
  if (!claims.length) return null;
  return claims.filter((c) => c.verdict === 'supported').length / claims.length;
}

/** Faithfulness for every answer of one version, the simulated judge beside the author's labels and the human pass/fail. */
export function faithfulnessReport({ llm, version = 'v1', unit = 'claim' }) {
  const usage = newUsage();
  const rows = GOLDEN_SET.map((c) => {
    const a = BOT_RUNS[version].answers[c.id];
    const r = faithfulness({ llm, question: c.question, answer: a.answer, retrieved: a.retrieved, unit, usage });
    return { id: c.id, question: c.question, answer: a.answer, retrieved: a.retrieved, judge: r.score, units: r.units, author: authorFaithfulness(version, c.id), label: HUMAN_LABELS[version][c.id] };
  });
  const scored = rows.filter((r) => r.author !== null);
  return {
    version,
    unit,
    rows,
    usage,
    meanJudge: round(mean(scored.filter((r) => r.judge !== null).map((r) => r.judge))),
    meanAuthor: round(mean(scored.map((r) => r.author))),
    claims: { total: scored.reduce((s, r) => s + ANSWER_CLAIMS[version][r.id].length, 0) },
  };
}

/** Claim-level agreement between the simulated verifier and the author's verdicts (supported vs not). */
export function verifierAgreement({ llm, versions = ['v1', 'v2'] }) {
  const items = [];
  for (const v of versions) {
    for (const c of GOLDEN_SET) {
      const a = BOT_RUNS[v].answers[c.id];
      const passages = a.retrieved.map(passageText);
      for (const cl of ANSWER_CLAIMS[v][c.id]) {
        const sim = simulatedVerdict(cl.text, passages, c.question);
        items.push({ version: v, id: c.id, claim: cl.text, author: cl.verdict, judge: sim.verdict ? 'supported' : 'not supported', reason: sim.reason });
      }
    }
  }
  const agree = items.filter((x) => (x.author === 'supported') === (x.judge === 'supported'));
  return { total: items.length, agree: agree.length, missed: items.filter((x) => x.author !== 'supported' && x.judge === 'supported'), falseAlarms: items.filter((x) => x.author === 'supported' && x.judge !== 'supported') };
}

// ---------- Answer relevance ----------

export const REVERSE_MARK = 'You write the questions an answer would be a reply to.';
export const REVERSE_SYSTEM = `${REVERSE_MARK} Write 3 questions, one per line. Then a last line "noncommittal: 1" if the answer is evasive or says it cannot help, else "noncommittal: 0".`;

/** Answer relevance of one answer (Ragas style): write questions back (one call), mean cosine with the real question, 0 if noncommittal. */
export function answerRelevance({ llm, store, question, answer, usage = newUsage() }) {
  const raw = MODEL(llm, usage, REVERSE_SYSTEM, `Answer: ${answer}`);
  const lines = raw.split('\n').filter(Boolean);
  const noncommittal = /noncommittal: 1/.test(lines.at(-1) ?? '');
  const questions = lines.filter((l) => !/^noncommittal:/.test(l));
  const qv = store.embedApproximate(question).vector;
  const sims = questions.map((g) => cosineSimilarity(qv, store.embedApproximate(g).vector));
  const raw_ = mean(sims);
  return { score: noncommittal ? 0 : raw_, similarity: raw_, noncommittal, questions, sims, usage };
}

/** Answer relevance for every answer of one version, with the author's relevance label and the human pass/fail. */
export function relevanceReport({ llm, store, version = 'v1' }) {
  const usage = newUsage();
  const rows = GOLDEN_SET.map((c) => {
    const a = BOT_RUNS[version].answers[c.id];
    const r = answerRelevance({ llm, store, question: c.question, answer: a.answer, usage });
    return { id: c.id, question: c.question, answer: a.answer, score: r.score, similarity: r.similarity, noncommittal: r.noncommittal, questions: r.questions, sims: r.sims, author: RELEVANCE[version][c.id], label: HUMAN_LABELS[version][c.id] };
  });
  return { version, rows, usage };
}

/** Mean score per author label, and how well a threshold separates "full" answers from "off-topic" ones. */
export function relevanceByLabel(rows) {
  const labels = ['full', 'partial', 'off-topic', 'decline'];
  return Object.fromEntries(labels.map((l) => [l, { n: rows.filter((r) => r.author === l).length, mean: round(mean(rows.filter((r) => r.author === l).map((r) => r.score))) }]));
}

// ---------- Context precision with a judge ----------

export const USEFUL_MARK = 'You judge whether a retrieved passage is useful for answering a question.';
/** With a reference answer (Ragas ContextPrecision) or without one (question only). */
export const usefulSystem = (withReference) => `${USEFUL_MARK} ${withReference ? 'Useful means it helps arrive at the reference answer.' : 'Useful means it is relevant to the question.'} Reply with JSON: {"useful": 0|1}.`;

/** Judge each retrieved passage (one call each) and compute context precision. */
export function judgedContextPrecision({ llm, caseId, retrieved, withReference = true, usage = newUsage() }) {
  const c = caseById(caseId);
  const verdicts = retrieved.map((id) => JSON.parse(MODEL(llm, usage, usefulSystem(withReference), `Question: ${c.question}\n${withReference ? `Reference: ${c.reference}\n` : ''}Passage [${id}]: ${passageText(id)}`)).useful);
  return { verdicts, value: contextPrecision(retrieved, (_, i) => verdicts[i] === 1), usage };
}

/** Context precision and recall of both assistant versions' retrieved lists, case by case. */
export function runContextReport(version) {
  return ANSWERABLE.map((c) => {
    const retrieved = BOT_RUNS[version].answers[c.id].retrieved;
    const useful = usefulFor(c.id);
    return { id: c.id, retrieved, useful: retrieved.map((id) => useful.includes(id)), precision: contextPrecision(retrieved, (id) => useful.includes(id)), plainPrecision: retrieved.length ? retrieved.filter((id) => useful.includes(id)).length / retrieved.length : 0, recall: contextRecall(c.id, retrieved) };
  });
}

// ---------- Traces for the visualizations ----------

export const RETRIEVAL_EVAL_CODE = [
  'for case in golden_set:',
  '  ranked = retriever.search(case.question)',
  '  recall@k = |top k ∩ relevant| / |relevant|',
  '  rr = 1 / rank of first relevant',
  '  ndcg@k = DCG(top k) / DCG(ideal top k)',
  'report the mean over cases',
];

/**
 * Trace for the Recall@k and MRR/nDCG visualizations: one case per step,
 * with the running averages.
 */
export function traceRetrievalEval({ retrievers, retriever = 'hybrid', k = 3, pooled = true }) {
  const t = retrievalTable(retrievers, { k, pooled, names: [retriever] });
  const steps = [];
  const acc = { recall: [], hit: [], rr: [], ndcg: [], precision: [] };
  t.rows.forEach((r, i) => {
    const m = r[retriever];
    for (const key of Object.keys(acc)) acc[key].push(m[key]);
    const list = retrievers.search(retriever, r.question, 14).map((x) => x.id);
    steps.push(
      makeStep({
        state: { retriever, k, pooled, case: { id: r.id, question: r.question, relevant: r.relevant, grades: GRADES[r.id], ranked: list.slice(0, Math.max(k, 5)) }, metrics: m, done: i + 1, total: t.rows.length, averages: Object.fromEntries(Object.entries(acc).map(([key, xs]) => [key, round(mean(xs))])) },
        highlights: list.slice(0, k).filter((id) => r.relevant.includes(id)),
        codeLine: 3,
        operation: `${r.id}: ${r.question}`,
        metrics: { [`recall@${k}`]: round(m.recall), rr: round(m.rr), [`nDCG@${k}`]: round(m.ndcg), cases: `${i + 1}/${t.rows.length}` },
        explanation: `${m.top.filter((id) => r.relevant.includes(id)).length} of ${r.relevant.length} relevant passage${r.relevant.length > 1 ? 's' : ''} in the top ${k}; the first relevant one is at ${m.rr ? `rank ${Math.round(1 / m.rr)}` : 'no rank (not retrieved)'}.`,
      }),
    );
  });
  steps.push(
    makeStep({
      state: { retriever, k, pooled, case: null, metrics: null, done: t.rows.length, total: t.rows.length, averages: t.avg[retriever], final: true },
      highlights: [],
      codeLine: 6,
      operation: 'Averages over the cases',
      metrics: { [`recall@${k}`]: t.avg[retriever].recall, MRR: t.avg[retriever].rr, [`nDCG@${k}`]: t.avg[retriever].ndcg, [`hit rate@${k}`]: t.avg[retriever].hit },
      explanation: `${RETRIEVERS[retriever]} over ${t.rows.length} answerable cases: recall@${k} ${t.avg[retriever].recall}, MRR ${t.avg[retriever].rr}, nDCG@${k} ${t.avg[retriever].ndcg}.`,
    }),
  );
  return { steps, table: t };
}

/** DCG of a ranked list position by position: gain 2^grade − 1, divided by log2(position + 1). */
export function dcgBreakdown(ranked, grades, k) {
  return ranked.slice(0, k).map((id, i) => {
    const grade = grades[id] ?? 0;
    const gain = 2 ** grade - 1;
    const discount = Math.log2(i + 2);
    return { id, rank: i + 1, grade, gain, discount: round(discount), contribution: round(gain / discount) };
  });
}

/** The ideal ordering: every judged passage, best grade first (or, the wrong way, only the retrieved ones). */
export function idealOrder(ranked, grades, k, { fromRetrievedOnly = false } = {}) {
  const pool = fromRetrievedOnly ? ranked.slice(0, k).map((id) => [id, grades[id] ?? 0]) : Object.entries(grades);
  return pool.filter(([, g]) => g > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, k).map(([id]) => id);
}

export const RANKING_CODE = [
  'rr = 1 / (rank of first relevant)        // 0 if none',
  'dcg = Σ (2^grade − 1) / log2(rank + 1)    // top k',
  'idcg = dcg(judged passages, best first)',
  'ndcg = dcg / idcg',
  'MRR, nDCG = mean over cases',
];

/** Trace for the MRR/nDCG visualization: one case per step with the DCG table and the ideal list. */
export function traceRankingEval({ retrievers, retriever = 'hybrid', k = 5, ideal = 'judged' }) {
  const wrong = ideal === 'retrieved';
  const steps = [];
  const rrs = [];
  const ndcgs = [];
  ANSWERABLE.forEach((c, i) => {
    const ranked = retrievers.search(retriever, c.question, 14).map((x) => x.id);
    const rel = relevantFor(c.id);
    const grades = GRADES[c.id];
    const rr = reciprocalRank(ranked, rel);
    const nd = wrong ? ndcgRetrievedOnly(ranked, grades, k) : ndcgAtK(ranked, grades, k);
    rrs.push(rr);
    ndcgs.push(nd);
    const rows = dcgBreakdown(ranked, grades, k);
    const idealIds = idealOrder(ranked, grades, k, { fromRetrievedOnly: wrong });
    const idealRows = dcgBreakdown(idealIds, grades, k);
    const dcg = rows.reduce((s, r) => s + r.gain / Math.log2(r.rank + 1), 0);
    const idcg = idealRows.reduce((s, r) => s + r.gain / Math.log2(r.rank + 1), 0);
    steps.push(
      makeStep({
        state: { retriever, k, ideal, case: { id: c.id, question: c.question, relevant: rel }, rows, idealRows, dcg: round(dcg), idcg: round(idcg), rr: round(rr), ndcg: round(nd), done: i + 1, total: ANSWERABLE.length, mrr: round(mean(rrs)), meanNdcg: round(mean(ndcgs)) },
        highlights: rows.filter((r) => r.grade > 0).map((r) => r.id),
        codeLine: 4,
        operation: `${c.id}: ${c.question}`,
        metrics: { rr: round(rr), [`nDCG@${k}`]: round(nd), 'MRR so far': round(mean(rrs)), cases: `${i + 1}/${ANSWERABLE.length}` },
        explanation: `First relevant passage at ${rr ? `rank ${Math.round(1 / rr)} → RR ${round(rr)}` : 'no rank → RR 0'}. DCG ${round(dcg)} ÷ ideal ${round(idcg)} = nDCG@${k} ${round(nd)}${wrong ? ' (ideal built from the retrieved passages only: the mistake)' : ''}.`,
      }),
    );
  });
  steps.push(
    makeStep({
      state: { retriever, k, ideal, case: null, rows: [], idealRows: [], done: ANSWERABLE.length, total: ANSWERABLE.length, mrr: round(mean(rrs)), meanNdcg: round(mean(ndcgs)), final: true },
      highlights: [],
      codeLine: 5,
      operation: 'Averages over the cases',
      metrics: { MRR: round(mean(rrs)), [`nDCG@${k}`]: round(mean(ndcgs)) },
      explanation: `${RETRIEVERS[retriever]}: MRR ${round(mean(rrs))}, mean nDCG@${k} ${round(mean(ndcgs))}${wrong ? ', inflated by building the ideal list from the retrieved passages' : ''}.`,
    }),
  );
  return { steps, mrr: round(mean(rrs)), ndcg: round(mean(ndcgs)) };
}

export const FAITH_CODE = ['claims = model.split(answer)              // 1 call', 'verdicts = model.check(claims, passages)  // 1 call', 'faithfulness = supported / total claims', 'mean over answers that make claims'];

/** Trace for the faithfulness visualization: one answer per step, the judge's verdicts beside the author's. */
export function traceFaithfulness({ llm, version = 'v1', unit = 'claim' }) {
  const rep = faithfulnessReport({ llm, version, unit });
  const steps = [];
  const judged = [];
  rep.rows.forEach((r, i) => {
    if (r.judge !== null) judged.push(r.judge);
    const authorClaims = ANSWER_CLAIMS[version][r.id];
    steps.push(
      makeStep({
        state: { version, unit, row: { id: r.id, question: r.question, answer: r.answer, retrieved: r.retrieved, units: r.units, judge: r.judge, author: r.author, label: r.label, authorClaims: unit === 'claim' ? authorClaims : null }, done: i + 1, total: rep.rows.length, meanJudge: round(mean(judged)) },
        highlights: r.retrieved,
        codeLine: r.units.length ? 3 : 1,
        operation: `${r.id}: ${r.question}`,
        metrics: { faithfulness: r.judge === null ? 'no claims' : round(r.judge), 'careful reader': r.author === null ? 'no claims' : round(r.author), 'human label': r.label, 'mean so far': round(mean(judged)) },
        explanation: r.units.length ? `${r.units.filter((u) => u.verdict).length} of ${r.units.length} ${unit === 'claim' ? 'claims' : 'sentences'} supported by the retrieved passages. The answer was labelled ${r.label === 'pass' ? 'correct' : 'wrong'} by people.` : 'The answer states no checkable fact (a refusal), so it has no faithfulness score.',
      }),
    );
  });
  const quad = faithQuadrants(version);
  steps.push(
    makeStep({
      state: { version, unit, row: null, done: rep.rows.length, total: rep.rows.length, meanJudge: rep.meanJudge, final: true, quadrants: quad, usage: rep.usage },
      highlights: [],
      codeLine: 4,
      operation: 'Faithfulness against correctness',
      metrics: { 'mean faithfulness': rep.meanJudge, 'model calls': rep.usage.calls, 'faithful but wrong': quad.faithfulWrong.length },
      explanation: `Mean faithfulness ${rep.meanJudge} over the answers that make claims. ${quad.faithfulWrong.length} answers were fully faithful and still wrong (${quad.faithfulWrong.join(', ')}): faithfulness checks grounding, not correctness.`,
    }),
  );
  return { steps, report: rep };
}

/** Answers grouped by the author's faithfulness (1 vs below 1) and the human pass/fail label. */
export function faithQuadrants(version) {
  const out = { faithfulCorrect: [], faithfulWrong: [], unfaithfulCorrect: [], unfaithfulWrong: [], noClaims: [] };
  for (const c of GOLDEN_SET) {
    const f = authorFaithfulness(version, c.id);
    const pass = HUMAN_LABELS[version][c.id] === 'pass';
    if (f === null) out.noClaims.push(c.id);
    else if (f === 1) (pass ? out.faithfulCorrect : out.faithfulWrong).push(c.id);
    else (pass ? out.unfaithfulCorrect : out.unfaithfulWrong).push(c.id);
  }
  return out;
}

export const RELEVANCE_CODE = ['questions = model.reverse(answer)          // 1 call, 3 questions', 'sims = cosine(embed(question), embed(q_i))', 'score = mean(sims) × (not noncommittal)', 'mean over answers'];

/** Trace for the answer-relevance visualization. */
export function traceRelevance({ llm, store, version = 'v1' }) {
  const rep = relevanceReport({ llm, store, version });
  const steps = [];
  const scores = [];
  rep.rows.forEach((r, i) => {
    scores.push(r.score);
    steps.push(
      makeStep({
        state: { version, row: r, done: i + 1, total: rep.rows.length, mean: round(mean(scores)) },
        highlights: [],
        codeLine: r.noncommittal ? 3 : 2,
        operation: `${r.id}: ${r.question}`,
        metrics: { 'answer relevance': round(r.score), 'author says': r.author, 'human label': r.label },
        explanation: r.noncommittal ? `The question writer flagged the answer as noncommittal, so the score is 0 (the questions alone would have scored ${round(r.similarity)}).` : `Mean similarity of the three written-back questions to the real question: ${round(r.score)}.`,
      }),
    );
  });
  const byLabel = relevanceByLabel(rep.rows);
  steps.push(
    makeStep({
      state: { version, row: null, done: rep.rows.length, total: rep.rows.length, mean: round(mean(scores)), final: true, byLabel, usage: rep.usage },
      highlights: [],
      codeLine: 4,
      operation: 'Scores by what the answer did',
      metrics: Object.fromEntries(Object.entries(byLabel).filter(([, v]) => v.n).map(([k, v]) => [`${k} (${v.n})`, v.mean])),
      explanation: `Mean answer relevance ${round(mean(scores))}. ${Object.entries(byLabel).filter(([, v]) => v.n).map(([k, v]) => `${k}: ${v.mean}`).join(', ')}.`,
    }),
  );
  return { steps, report: rep };
}

export const CONTEXT_SOURCES = Object.freeze({ v1: 'Assistant v1 (BM25, top 2)', v2: 'Assistant v2 (hybrid, top 3)', 'bm25-5': 'BM25, top 5', 'rerank-5': 'Hybrid + reranker, top 5' });
export const USEFUL_MODES = Object.freeze({ reference: 'Reference claims (author)', 'judge-ref': 'Judge with the reference answer', 'judge-question': 'Judge with the question only' });
export const CONTEXT_CODE = ['for k, passage in enumerate(retrieved, 1):', '  v_k = useful(passage)                 // 1 judge call each', '  if v_k: sum += precision@k', 'context_precision = sum / useful passages', 'context_recall = reference claims covered / claims'];

/** Retrieved lists for a context-precision source. */
export function retrievedFor(source, caseId, retrievers) {
  if (source === 'v1' || source === 'v2') return BOT_RUNS[source].answers[caseId].retrieved;
  const [name, k] = source.split('-');
  return retrievers.search(name, caseById(caseId).question, Number(k)).map((r) => r.id);
}

/** Context precision and recall for one source and usefulness mode (judge modes make one call per passage). */
export function contextReport({ llm = null, retrievers = null, source = 'v1', mode = 'reference' }) {
  const usage = newUsage();
  const rows = ANSWERABLE.map((c) => {
    const retrieved = retrievedFor(source, c.id, retrievers);
    const truth = usefulFor(c.id);
    const verdicts = mode === 'reference' ? retrieved.map((id) => (truth.includes(id) ? 1 : 0)) : judgedContextPrecision({ llm, caseId: c.id, retrieved, withReference: mode === 'judge-ref', usage }).verdicts;
    const precision = contextPrecision(retrieved, (_, i) => verdicts[i] === 1);
    const atK = [];
    let hits = 0;
    retrieved.forEach((id, i) => {
      if (verdicts[i]) hits += 1;
      atK.push({ id, rank: i + 1, useful: verdicts[i] === 1, truth: truth.includes(id), precisionAtK: round(hits / (i + 1)) });
    });
    return { id: c.id, question: c.question, retrieved, atK, precision, plain: retrieved.length ? verdicts.filter(Boolean).length / retrieved.length : 0, recall: contextRecall(c.id, retrieved) };
  });
  return { source, mode, rows, usage, precision: round(mean(rows.map((r) => r.precision))), plain: round(mean(rows.map((r) => r.plain))), recall: round(mean(rows.map((r) => r.recall.value))) };
}

/** Trace for the context-precision visualization. */
export function traceContext({ llm, retrievers, source = 'v1', mode = 'reference' }) {
  const rep = contextReport({ llm, retrievers, source, mode });
  const steps = [];
  const ps = [];
  const rs = [];
  rep.rows.forEach((r, i) => {
    ps.push(r.precision);
    rs.push(r.recall.value);
    steps.push(
      makeStep({
        state: { source, mode, row: r, done: i + 1, total: rep.rows.length, meanPrecision: round(mean(ps)), meanRecall: round(mean(rs)) },
        highlights: r.atK.filter((x) => x.useful).map((x) => x.id),
        codeLine: 4,
        operation: `${r.id}: ${r.question}`,
        metrics: { 'context precision': round(r.precision), 'context recall': round(r.recall.value), 'plain precision': round(r.plain) },
        explanation: `${r.atK.filter((x) => x.useful).length} of ${r.retrieved.length} passages judged useful${r.atK.some((x) => x.useful !== x.truth) ? ' (the judge disagrees with the reference claims here)' : ''}; ${r.recall.covered} of ${r.recall.total} reference claims covered.`,
      }),
    );
  });
  steps.push(
    makeStep({
      state: { source, mode, row: null, done: rep.rows.length, total: rep.rows.length, meanPrecision: rep.precision, meanRecall: rep.recall, meanPlain: rep.plain, final: true, usage: rep.usage },
      highlights: [],
      codeLine: 5,
      operation: 'Averages over the cases',
      metrics: { 'context precision': rep.precision, 'plain precision': rep.plain, 'context recall': rep.recall, 'judge calls': rep.usage.calls },
      explanation: `${CONTEXT_SOURCES[source]}: context precision ${rep.precision} (plain precision ${rep.plain}), context recall ${rep.recall}.`,
    }),
  );
  return { steps, report: rep };
}
