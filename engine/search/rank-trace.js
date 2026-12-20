// Traces for the ranking-style retrieval visualizations: BM25, hybrid search
// (rank fusion), reranking and the three ways of combining a filter with
// similarity search. All use one state shape so one renderer draws them:
//
//   state = { caption, terms?: [{ term, value, note }],
//             columns: [{ title, subtitle?, rows: [{ id, label, value, valueText, detail?, status? }] }] }
//
// `status` is one of: 'selected' | 'relevant' | 'irrelevant' | 'blocked'.

import { makeStep } from '../trace.js';
import { reciprocalRankFusion, RRF_K } from './fusion.js';
import { standInRerank, RERANK_WEIGHTS } from './rerank.js';
import { tokenizeForSearch } from './bm25.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const row = (id, label, value, extra = {}) => ({ id, label, value, valueText: String(r3(value)), ...extra });
const mark = (relevant, id) => (relevant ? (relevant.includes(id) ? 'relevant' : 'irrelevant') : undefined);

/**
 * @param {{ bm25: ReturnType<import('./bm25.js').createBM25>, docs: { id: string, label: string }[], query: string, k?: number, relevant?: string[], tokenize?: (s: string) => string[] }} o
 */
export function traceBM25({ bm25, docs, query, k = 5, relevant, tokenize = tokenizeForSearch }) {
  const terms = [...new Set(tokenize(query))];
  const label = new Map(docs.map((d) => [d.id, d.label]));
  const termRows = terms.map((term) => ({ term, value: bm25.idf(term), note: `rarity weight (IDF) ${r3(bm25.idf(term))}` }));
  const scored = docs.map((d, i) => ({ id: d.id, ...bm25.explain(query, i) })).filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const top = scored.slice(0, k);
  const detail = (s) => s.terms.filter((t) => t.tf > 0).map((t) => `${t.term} ×${t.tf}: ${r3(t.contribution)}`).join(' + ');
  const base = { caption: `Query: "${query}"`, terms: [], columns: [] };
  const steps = [
    makeStep({ state: { ...base, terms: terms.map((term) => ({ term, value: null, note: '' })) }, operation: 'split the query into words', codeLine: 1, highlights: terms, metrics: { 'query words': terms.length }, explanation: `The query becomes ${terms.length} search words: ${terms.join(', ')}. Keyword search matches words, not meaning.` }),
    makeStep({ state: { ...base, terms: termRows }, operation: 'weigh each word by how rare it is', codeLine: 2, highlights: terms, metrics: { documents: bm25.N }, explanation: 'Words found in few documents get a high weight (IDF); words found almost everywhere get a low one. A code such as an error number is rare, so it dominates.' }),
    makeStep({
      state: { ...base, terms: termRows, columns: [{ title: 'Score each document', subtitle: `${scored.length} of ${bm25.N} documents contain at least one query word`, rows: scored.map((s) => row(s.id, label.get(s.id), s.score, { detail: detail(s) })) }] },
      operation: 'score every document that contains a query word',
      codeLine: 3,
      highlights: scored.map((s) => s.id),
      metrics: { 'documents scored': scored.length, 'documents skipped': bm25.N - scored.length },
      explanation: `For each word, a document earns weight × a saturating count of how often it appears, reduced for long documents. Documents with none of the words score 0 and are skipped: ${bm25.N - scored.length} of ${bm25.N} here.`,
    }),
    makeStep({
      state: { ...base, terms: termRows, columns: [{ title: `Top ${top.length}`, rows: top.map((s) => row(s.id, label.get(s.id), s.score, { detail: detail(s), status: mark(relevant, s.id) ?? 'selected' })) }] },
      operation: `return the top ${k}`,
      codeLine: 4,
      highlights: top.map((s) => s.id),
      metrics: { returned: top.length, 'top score': top[0] ? r3(top[0].score) : '–' },
      explanation: top.length ? 'The highest-scoring documents are returned. Keyword search returns nothing for words that appear nowhere, instead of always filling k slots.' : 'No document contains any query word, so keyword search returns nothing.',
    }),
  ];
  return { steps, result: top.map((s) => ({ id: s.id, score: s.score })) };
}

/**
 * @param {{ query: string, keyword: { id: string, score: number }[], vector: { id: string, score: number }[], label: (id: string) => string, k?: number, relevant?: string[], rrfK?: number }} o
 */
export function traceHybrid({ query, keyword, vector, label, k = 5, relevant, rrfK = RRF_K }) {
  const kw = keyword.slice(0, k);
  const vec = vector.slice(0, k);
  const fused = reciprocalRankFusion([{ name: 'keyword', ids: kw.map((x) => x.id) }, { name: 'vector', ids: vec.map((x) => x.id) }], { k: rrfK });
  const kwCol = { title: 'Keyword search (BM25)', subtitle: 'score = BM25', rows: kw.map((x, i) => row(x.id, label(x.id), x.score, { detail: `rank ${i + 1}`, status: mark(relevant, x.id) })) };
  const vecCol = { title: 'Vector search', subtitle: 'score = cosine similarity', rows: vec.map((x, i) => row(x.id, label(x.id), x.score, { detail: `rank ${i + 1}`, status: mark(relevant, x.id) })) };
  const caption = `Query: "${query}"`;
  const steps = [
    makeStep({ state: { caption, columns: [kwCol] }, operation: 'keyword search', codeLine: 1, highlights: kw.map((x) => x.id), metrics: { 'keyword results': kw.length }, explanation: 'Keyword search ranks documents by shared words. Its scores are BM25 scores.' }),
    makeStep({ state: { caption, columns: [kwCol, vecCol] }, operation: 'vector search', codeLine: 2, highlights: vec.map((x) => x.id), metrics: { 'keyword results': kw.length, 'vector results': vec.length }, explanation: 'Vector search ranks the same documents by closeness in meaning. Its scores are cosine similarities — a different scale, so the two scores cannot simply be added.' }),
    makeStep({
      state: { caption, columns: [{ title: 'Only the positions matter', subtitle: `each list gives 1 / (${rrfK} + rank)`, rows: fused.map((f) => row(f.id, label(f.id), f.score, { detail: Object.entries(f.ranks).map(([n, r]) => `${n}: ${r === null ? 'absent' : `rank ${r} → ${r3(1 / (rrfK + r))}`}`).join(' · ') })) }] },
      operation: 'give each item 1 / (60 + rank) from each list',
      codeLine: 3,
      highlights: fused.map((f) => f.id),
      metrics: { candidates: fused.length, 'in both lists': fused.filter((f) => Object.values(f.ranks).every((r) => r !== null)).length },
      explanation: `Each list awards an item 1 / (${rrfK} + its rank), and an item's awards add up. Using ranks instead of scores avoids comparing BM25 with cosine. Items near the top of both lists earn the most.`,
    }),
    makeStep({
      state: { caption, columns: [{ title: 'Fused ranking', rows: fused.slice(0, k).map((f) => row(f.id, label(f.id), f.score, { detail: Object.entries(f.ranks).map(([n, r]) => `${n}: ${r ?? '–'}`).join(' · '), status: mark(relevant, f.id) ?? 'selected' })) }] },
      operation: `return the top ${k}`,
      codeLine: 4,
      highlights: fused.slice(0, k).map((f) => f.id),
      metrics: { returned: Math.min(k, fused.length) },
      explanation: 'Sorted by combined score. An item both retrievers like beats an item only one of them likes.',
    }),
  ];
  return { steps, result: fused.slice(0, k).map((f) => ({ id: f.id, score: f.score })) };
}

/**
 * @param {{ query: string, queryVector: number[], candidates: { id: string, heading: string, text: string, vector: ArrayLike<number> }[], idf: (t: string) => number, n?: number, relevant?: string[] }} o
 *   candidates arrive in first-stage order.
 */
export function traceRerank({ query, queryVector, candidates, idf, n = 3, relevant }) {
  const label = new Map(candidates.map((c) => [c.id, c.heading]));
  const reranked = standInRerank(query, candidates, queryVector, { idf });
  const caption = `Query: "${query}"`;
  const before = { title: 'First stage (fast)', subtitle: 'order from hybrid search', rows: candidates.map((c, i) => row(c.id, c.heading, candidates.length - i, { valueText: `#${i + 1}`, status: mark(relevant, c.id) })) };
  const w = RERANK_WEIGHTS;
  const scoring = { title: 'Rerank (slow, careful)', subtitle: 'reads query and passage together — SIMULATED stand-in', rows: reranked.map((r) => row(r.id, label.get(r.id), r.score, { detail: `meaning ${r3(r.parts.meaning)}×${w.meaning} + word coverage ${r3(r.parts.coverage)}×${w.coverage} + heading ${r3(r.parts.heading)}×${w.heading}` })) };
  const top = reranked.slice(0, n);
  const steps = [
    makeStep({ state: { caption, columns: [before] }, operation: 'candidates from the first stage', codeLine: 1, highlights: candidates.map((c) => c.id), metrics: { candidates: candidates.length }, explanation: `The fast first stage returned ${candidates.length} candidates. It is built to be quick and to find the right passages somewhere in the list, not to order them perfectly.` }),
    makeStep({ state: { caption, columns: [before, scoring] }, operation: 'score each candidate against the query', codeLine: 2, highlights: reranked.map((r) => r.id), metrics: { 'model calls': candidates.length, candidates: candidates.length }, explanation: 'A reranker scores the query together with each candidate, one pair at a time — that is why it is slower and only run on a short list. This simulated stand-in blends meaning, how many query words appear, and heading overlap.' }),
    makeStep({
      state: { caption, columns: [{ title: `Keep the best ${n}`, subtitle: 'sent to the language model', rows: top.map((r) => row(r.id, label.get(r.id), r.score, { detail: `was #${candidates.findIndex((c) => c.id === r.id) + 1}`, status: mark(relevant, r.id) ?? 'selected' })) }] },
      operation: `keep the top ${n}`,
      codeLine: 3,
      highlights: top.map((r) => r.id),
      metrics: { kept: top.length, dropped: candidates.length - top.length },
      explanation: `Only the best ${n} go into the prompt: less noise for the model to be distracted by, and fewer tokens to pay for.`,
    }),
  ];
  return { steps, result: top.map((r) => ({ id: r.id, score: r.score })) };
}

/**
 * Compare post-filtering and pre-filtering for one query.
 * @param {{ query: string, ranked: { id: string, score: number }[], allowed: (id: string) => boolean, label: (id: string) => string, k?: number, filterLabel: string }} o
 *   `ranked` is the full similarity ranking of all items, best first.
 */
export function traceFilterModes({ query, ranked, allowed, label, k = 3, filterLabel }) {
  const caption = `Query: "${query}" · filter: ${filterLabel}`;
  const topK = ranked.slice(0, k);
  const post = topK.filter((r) => allowed(r.id));
  const pool = ranked.filter((r) => allowed(r.id));
  const pre = pool.slice(0, k);
  const unfiltered = { title: `Top ${k} with no filter`, rows: topK.map((r) => row(r.id, label(r.id), r.score, { status: allowed(r.id) ? undefined : 'blocked' })) };
  const steps = [
    makeStep({ state: { caption, columns: [unfiltered] }, operation: 'search without a filter', codeLine: 1, highlights: topK.map((r) => r.id), metrics: { compared: ranked.length, 'top k': k }, explanation: `Ranking all ${ranked.length} items gives these ${k}. ${topK.filter((r) => !allowed(r.id)).length} of them fail the filter (${filterLabel}).` }),
    makeStep({
      state: { caption, columns: [unfiltered, { title: 'Post-filter', subtitle: 'rank first, then drop', rows: post.map((r) => row(r.id, label(r.id), r.score, { status: 'selected' })) }] },
      operation: 'post-filter: take the top k, then drop what fails',
      codeLine: 2,
      highlights: post.map((r) => r.id),
      metrics: { returned: post.length, requested: k },
      explanation: `Dropping failures after the cut-off leaves ${post.length} of the ${k} results you asked for${post.length === 0 ? ' — nothing at all, even though allowed items exist' : ''}.`,
    }),
    makeStep({
      state: { caption, columns: [unfiltered, { title: 'Post-filter', subtitle: 'rank first, then drop', rows: post.map((r) => row(r.id, label(r.id), r.score, { status: 'selected' })) }, { title: 'Pre-filter', subtitle: 'drop first, then rank', rows: pre.map((r) => row(r.id, label(r.id), r.score, { status: 'selected' })) }] },
      operation: 'pre-filter: drop what fails, then take the top k',
      codeLine: 3,
      highlights: pre.map((r) => r.id),
      metrics: { returned: pre.length, requested: k, compared: pool.length },
      explanation: `Filtering first leaves a pool of ${pool.length}, so you get ${pre.length} results, all allowed. They may be weak matches — a filter restricts the pool, it cannot make a poor pool good.`,
    }),
  ];
  return { steps, result: { post: post.map((r) => r.id), pre: pre.map((r) => r.id) } };
}
