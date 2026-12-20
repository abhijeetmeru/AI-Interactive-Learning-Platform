import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBM25, tokenizeForSearch, tokenizeNoStopwords, STOPWORDS } from '../../engine/search/bm25.js';
import { buildHNSW, exactTopK, measureHNSW } from '../../engine/search/hnsw.js';
import { traceHNSW } from '../../engine/search/hnsw-trace.js';
import { clusteredVectors, clusteredQueries } from '../../engine/search/synthetic.js';
import { reciprocalRankFusion, minMaxNormalize, weightedFusion, RRF_K } from '../../engine/search/fusion.js';
import { postFilterSearch, preFilterSearch, selectivity } from '../../engine/search/filtering.js';
import { standInRerank, RERANK_WEIGHTS } from '../../engine/search/rerank.js';
import { traceBM25, traceHybrid, traceRerank, traceFilterModes } from '../../engine/search/rank-trace.js';
import { project2D } from '../../engine/math/pca2.js';
import { validateTrace } from '../../engine/trace.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { allPassages } from '../../data/acme/corpus.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('stopword tokenizer drops common words but keeps codes and numbers', () => {
  assert.deepEqual(tokenizeNoStopwords('How do I fix error E1042 on the City 3?'), ['fix', 'error', 'e1042', 'city', '3']);
  assert.ok(STOPWORDS.has('the') && !STOPWORDS.has('e1042'));
  assert.deepEqual(tokenizeForSearch('The E1042!'), ['the', 'e1042']);
});

test('reciprocal rank fusion: hand-computed scores, ties and missing items', () => {
  const r = reciprocalRankFusion([{ name: 'a', ids: ['x', 'y', 'z'] }, { name: 'b', ids: ['y', 'x'] }]);
  close(r.find((i) => i.id === 'x').score, 1 / 61 + 1 / 62);
  close(r.find((i) => i.id === 'y').score, 1 / 62 + 1 / 61);
  close(r.find((i) => i.id === 'z').score, 1 / 63);
  assert.deepEqual(r.map((i) => i.id), ['x', 'y', 'z']); // x and y tie; ties break by id
  assert.deepEqual(r.find((i) => i.id === 'z').ranks, { a: 3, b: null });
  assert.equal(RRF_K, 60);
  close(reciprocalRankFusion([{ name: 'a', ids: ['x'] }], { k: 1 })[0].score, 0.5);
  assert.throws(() => reciprocalRankFusion([], { k: 0 }), RangeError);
  assert.deepEqual(reciprocalRankFusion([{ name: 'a', ids: [] }]), []);
});

test('RRF rewards agreement between lists', () => {
  const r = reciprocalRankFusion([{ name: 'a', ids: ['both', 'onlyA'] }, { name: 'b', ids: ['onlyB', 'both'] }]);
  assert.equal(r[0].id, 'both');
});

test('min-max normalisation and weighted fusion', () => {
  assert.deepEqual(minMaxNormalize([{ id: 'a', score: 10 }, { id: 'b', score: 5 }, { id: 'c', score: 0 }]).map((x) => x.score), [1, 0.5, 0]);
  assert.deepEqual(minMaxNormalize([{ id: 'a', score: 3 }, { id: 'b', score: 3 }]).map((x) => x.score), [1, 1]);
  const w = weightedFusion([{ name: 'k', scored: [{ id: 'a', score: 8 }, { id: 'b', score: 0 }], weight: 1 }, { name: 'v', scored: [{ id: 'b', score: 0.9 }, { id: 'a', score: 0.1 }], weight: 3 }]);
  assert.deepEqual(w.map((x) => x.id), ['b', 'a']);
  close(w[0].score, 3);
  close(w[1].score, 1);
});

test('pre-filter is exact; post-filter can return fewer than k, or none', () => {
  const items = [
    { id: 'a', vector: [1, 0], m: 'hr' },
    { id: 'b', vector: [0.9, 0.1], m: 'hr' },
    { id: 'c', vector: [0.2, 0.9], m: 'it' },
    { id: 'd', vector: [0, 1], m: 'it' },
  ];
  const it = (x) => x.m === 'it';
  assert.deepEqual(preFilterSearch(items, [1, 0], 2, it).results.map((r) => r.id), ['c', 'd']);
  assert.equal(preFilterSearch(items, [1, 0], 2, it).comparisons, 2);
  assert.deepEqual(postFilterSearch(items, [1, 0], 2, it).results, []);
  // Fetching twice as many (4 = everything) before filtering recovers them, at a cost.
  assert.deepEqual(postFilterSearch(items, [1, 0], 2, it, { overfetch: 2 }).results.map((r) => r.id), ['c', 'd']);
  assert.equal(selectivity(items, it), 0.5);
  assert.equal(selectivity([], it), 0);
});

test('synthetic vectors are deterministic, unit length and clustered', () => {
  const a = clusteredVectors({ n: 40, dims: 8, clusters: 4, seed: 3 });
  assert.deepEqual(a, clusteredVectors({ n: 40, dims: 8, clusters: 4, seed: 3 }));
  assert.notDeepEqual(a[0].vector, clusteredVectors({ n: 40, dims: 8, clusters: 4, seed: 4 })[0].vector);
  for (const v of a) close(Math.hypot(...v.vector), 1, 1e-9);
  assert.equal(clusteredQueries({ count: 5, dims: 8, clusters: 4, seed: 3 }).length, 5);
});

test('HNSW: deterministic build, layers shrink, tiny sets work, exact when the beam covers everything', () => {
  const items = clusteredVectors({ n: 300, dims: 16, clusters: 6, seed: 2 });
  const g1 = buildHNSW(items, { M: 6, efConstruction: 30, seed: 4 });
  const g2 = buildHNSW(items, { M: 6, efConstruction: 30, seed: 4 });
  assert.deepEqual(g1.describe(), g2.describe());
  const sizes = g1.layerCounts();
  assert.equal(sizes[0], 300);
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] < sizes[i - 1]);
  const q = clusteredQueries({ count: 1, dims: 16, clusters: 6, seed: 2 })[0].vector;
  const wide = g1.search(q, { k: 5, ef: 300 });
  assert.deepEqual(wide.results.map((r) => r.id), exactTopK(items, q, 5).map((r) => r.id));
  assert.ok(wide.comparisons <= 300);
  const one = buildHNSW([{ id: 'only', vector: [1, 0] }]);
  assert.deepEqual(one.search([0, 1], { k: 3 }).results.map((r) => r.id), ['only']);
  assert.throws(() => buildHNSW(items, { M: 0 }), RangeError);
});

test('HNSW: a wider beam finds more true neighbours and costs more comparisons; both beat brute force on cost', () => {
  const items = clusteredVectors({ n: 1000, dims: 32, clusters: 20, seed: 5 });
  const queries = clusteredQueries({ count: 30, dims: 32, clusters: 20, seed: 5 });
  const g = buildHNSW(items, { M: 8, efConstruction: 40, seed: 3 });
  const narrow = measureHNSW(g, items, queries, { k: 10, ef: 10 });
  const wide = measureHNSW(g, items, queries, { k: 10, ef: 100 });
  assert.ok(wide.recall > narrow.recall);
  assert.ok(wide.comparisons > narrow.comparisons);
  assert.ok(wide.comparisons < items.length);
});

test('HNSW filtered search only returns accepted ids', () => {
  const items = clusteredVectors({ n: 400, dims: 16, clusters: 8, seed: 9 });
  const g = buildHNSW(items, { M: 6, efConstruction: 30, seed: 1 });
  const q = items[17].vector;
  const accept = (id) => Number(id.slice(1)) % 4 === 0;
  const r = g.search(q, { k: 10, ef: 30, accept });
  assert.ok(r.results.length > 0 && r.results.every((x) => accept(x.id)));
});

test('2-D projection is deterministic and within the unit square', () => {
  const vs = clusteredVectors({ n: 30, dims: 10, clusters: 3, seed: 1 }).map((x) => x.vector);
  const p = project2D(vs);
  assert.deepEqual(p, project2D(vs));
  assert.equal(p.length, 30);
  for (const { x, y } of p) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
  assert.deepEqual(project2D([]), []);
});

test('simulated reranker: weights sum to 1, scores combine the parts, ordering is by score', () => {
  close(RERANK_WEIGHTS.meaning + RERANK_WEIGHTS.coverage + RERANK_WEIGHTS.heading, 1);
  const cands = [
    { id: 'a', heading: 'Brakes', text: 'Hydraulic disc brakes need bedding in.', vector: [1, 0] },
    { id: 'b', heading: 'Lights', text: 'Front and rear lights.', vector: [0.9, 0.1] },
  ];
  const r = standInRerank('brakes noise', cands, [1, 0]);
  assert.equal(r[0].id, 'a');
  close(r[0].score, RERANK_WEIGHTS.meaning * r[0].parts.meaning + RERANK_WEIGHTS.coverage * r[0].parts.coverage + RERANK_WEIGHTS.heading * r[0].parts.heading);
  assert.equal(r[0].parts.coverage, 0.5); // "brake" found (after dropping the plural s), "noise" not
  assert.equal(standInRerank('the of', cands, [1, 0]).length, 2); // all-stopword query does not crash
});

test('judgments refer to real passages', () => {
  const ids = new Set(allPassages().map((p) => p.id));
  assert.equal(JUDGMENTS.length, 10);
  for (const j of JUDGMENTS) {
    assert.ok(j.relevant.length >= 1);
    for (const id of j.relevant) assert.ok(ids.has(id), id);
  }
});

// ---- traces on the real Acme data ----
const setup = async () => {
  const store = await loadAcmeEmbeddings();
  const ps = allPassages();
  const byId = new Map(ps.map((p) => [p.id, p]));
  const docs = ps.map((p) => ({ id: p.id, text: `${p.heading}. ${p.text}` }));
  const items = store.entries.filter((e) => e.kind === 'passage').map((e) => ({ id: e.id, vector: Array.from(e.vector) }));
  return { store, ps, byId, docs, items, label: (id) => byId.get(id).heading, bm25: createBM25(docs, { tokenize: tokenizeNoStopwords }) };
};

test('BM25 trace is valid and its result equals bm25.search', async () => {
  const d = await setup();
  const t = traceBM25({ bm25: d.bm25, docs: d.ps.map((p) => ({ id: p.id, label: p.heading })), query: 'My bike shows error E1042', k: 5, tokenize: tokenizeNoStopwords });
  assert.deepEqual(validateTrace(t.steps), []);
  assert.deepEqual(t.result, d.bm25.search('My bike shows error E1042', 5));
  assert.deepEqual(t.result.map((r) => r.id).slice(0, 2).sort(), ['ticket-4471', 'trail-error-codes']);
  assert.equal(t.result.length, 4); // words like "bike" and "shows" also match a few other passages
  const last = t.steps.at(-1).state.columns[0].rows.map((r) => r.id);
  assert.deepEqual(last, t.result.map((r) => r.id));
});

test('keyword search misses the salary passage for "engineers earn" (vocabulary mismatch) while vectors find the salary passage', async () => {
  const d = await setup();
  assert.deepEqual(d.bm25.search('What do engineers earn?', 5).map((r) => r.id).filter((id) => id === 'salary-engineering'), []);
  const v = d.store.nearest(d.store.embed('What do engineers earn?').vector, { k: 1 });
  assert.equal(v[0].id, 'salary-engineering');
});

test('hybrid trace: valid, final equals RRF of the two lists', async () => {
  const d = await setup();
  const q = 'My bike shows error E1042';
  const vector = d.store.nearest(d.store.embed(q).vector, { k: 5 }).map((r) => ({ id: r.id, score: r.score }));
  const keyword = d.bm25.search(q, 5);
  const t = traceHybrid({ query: q, keyword, vector, label: d.label, k: 3 });
  assert.deepEqual(validateTrace(t.steps), []);
  const expected = reciprocalRankFusion([{ name: 'keyword', ids: keyword.map((x) => x.id) }, { name: 'vector', ids: vector.map((x) => x.id) }]).slice(0, 3);
  assert.deepEqual(t.result.map((r) => r.id), expected.map((r) => r.id));
  assert.deepEqual(t.result.map((r) => r.id).slice(0, 2).sort(), ['ticket-4471', 'trail-error-codes']);
});

test('rerank trace: valid, final equals standInRerank top n', async () => {
  const d = await setup();
  const q = 'What do engineers earn?';
  const qv = d.store.embed(q).vector;
  const ids = ['handbook-interns', 'salary-engineering', 'salary-support', 'handbook-annual-leave'];
  const candidates = ids.map((id) => ({ id, heading: d.byId.get(id).heading, text: d.byId.get(id).text, vector: d.store.get(id).vector }));
  const t = traceRerank({ query: q, queryVector: qv, candidates, idf: (x) => d.bm25.idf(x), n: 2 });
  assert.deepEqual(validateTrace(t.steps), []);
  assert.deepEqual(t.result.map((r) => r.id), standInRerank(q, candidates, qv, { idf: (x) => d.bm25.idf(x) }).slice(0, 2).map((r) => r.id));
  assert.equal(t.result[0].id, 'salary-engineering');
});

test('filter-modes trace: post-filter can return nothing, pre-filter returns k allowed items', async () => {
  const d = await setup();
  const q = 'How many leave days do interns get?';
  const ranked = d.store.nearest(d.store.embed(q).vector, { k: 29 }).map((r) => ({ id: r.id, score: r.score }));
  const allowed = (id) => d.byId.get(id).department === 'Product';
  const t = traceFilterModes({ query: q, ranked, allowed, label: d.label, k: 3, filterLabel: 'department = Product' });
  assert.deepEqual(validateTrace(t.steps), []);
  assert.deepEqual(t.result.post, []);
  assert.equal(t.result.pre.length, 3);
  assert.ok(t.result.pre.every(allowed));
});

test('HNSW trace on Acme: valid; final step lists the search result and its comparison count', async () => {
  const d = await setup();
  const g = buildHNSW(d.items, { M: 3, efConstruction: 16, seed: 2 });
  const pos = project2D(d.items.map((i) => i.vector));
  const positions = Object.fromEntries(d.items.map((it, i) => [it.id, pos[i]]));
  const qv = d.store.embed('How many leave days do interns get?').vector;
  const exact = exactTopK(d.items, qv, 3).map((r) => r.id);
  const t = traceHNSW({ graph: g, queryVector: qv, queryLabel: 'interns', k: 3, ef: 4, positions, exact });
  assert.deepEqual(validateTrace(t.steps), []);
  const direct = g.search(qv, { k: 3, ef: 4 });
  assert.deepEqual(t.result.results, direct.results);
  assert.equal(t.result.comparisons, direct.comparisons);
  assert.equal(t.steps.at(-1).state.top.length, 3);
  assert.equal(t.result.results[0].id, 'handbook-interns');
});
