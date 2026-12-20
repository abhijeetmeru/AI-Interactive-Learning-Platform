// Retrieval visualizations (Module 7): BM25, HNSW, metadata filtering,
// hybrid search and reranking. They share the Acme passages, the precomputed
// embeddings and the hand-written relevance judgments.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce, nextId } from '../form.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { allPassages } from '../../data/acme/corpus.js';
import { PRESET_QUERIES } from '../../data/embeddings/items.js';
import { judgmentFor } from '../../data/acme/judgments.js';
import { createBM25, tokenizeForSearch, tokenizeNoStopwords } from '../../engine/search/bm25.js';
import { buildHNSW, exactTopK } from '../../engine/search/hnsw.js';
import { project2D } from '../../engine/math/pca2.js';
import { traceHNSW } from '../../engine/search/hnsw-trace.js';
import { traceBM25, traceHybrid, traceRerank, traceFilterModes } from '../../engine/search/rank-trace.js';
import { renderRankings, renderHNSW } from '../../visualizations/retrieval.js';

export const HNSW_PARAMS = Object.freeze({ M: 3, efConstruction: 16, seed: 2 });

export const BM25_CODE = ['const terms = tokenize(query);', 'const weight = (t) => idf(t);', 'docs.map((d) => sum(terms.map((t) => weight(t) * saturate(tf(t, d), length(d)))));', 'return sorted.slice(0, k);'];
export const HNSW_CODE = ['const entry = graph.entryPoint;', 'for (layer = top; layer > 0; layer--) node = greedyWalk(layer, node);', 'beam = searchLayer(0, node, ef);   // look at neighbours of the best unexplored', 'return beam.slice(0, k);'];
export const FILTER_CODE = ['const ranked = rankAll(query);', 'const post = ranked.slice(0, k).filter(allowed);', 'const pre = ranked.filter(allowed).slice(0, k);'];
export const HYBRID_CODE = ['const kw = bm25.search(query);', 'const vec = vectors.search(embed(query));', 'score[id] += 1 / (60 + rank) for each list', 'return sortByScore().slice(0, k);'];
export const RERANK_CODE = ['const candidates = hybridSearch(query, 20);', 'const scored = candidates.map((c) => rerank(query, c));', 'return scored.sort(byScore).slice(0, 3);'];

let shared = null;
/** Load the Acme data once and share it between the visualizations. */
export function loadRetrievalData() {
  shared ??= loadAcmeEmbeddings().then((store) => {
    const passages = allPassages();
    const byId = new Map(passages.map((p) => [p.id, p]));
    const docs = passages.map((p) => ({ id: p.id, text: `${p.heading}. ${p.text}` }));
    const items = store.entries.filter((e) => e.kind === 'passage').map((e) => ({ id: e.id, vector: Array.from(e.vector) }));
    return {
      store, passages, byId, items,
      label: (id) => byId.get(id)?.heading ?? id,
      bm25Plain: createBM25(docs),
      bm25Stop: createBM25(docs, { tokenize: tokenizeNoStopwords }),
    };
  });
  return shared;
}

function queryControls(store, { initial = PRESET_QUERIES[0], label = 'Query' } = {}) {
  const listId = nextId('q');
  const query = field(label, h('input', { type: 'text', value: initial, attrs: { list: listId } }), { hint: 'Pick an example or type your own. Typed text uses an approximate vector.' });
  return { query, datalist: h('datalist', { id: listId }, PRESET_QUERIES.map((q) => h('option', { value: q }))) };
}

function embedQuery(store, text, queryField) {
  const q = store.embed(text);
  queryField.setError(null);
  return q;
}

const shell = (container, intro, controls, player, extra) => replaceChildren(container, h('p', { class: 'viz-intro' }, intro), controls, player.element, extra);

export async function mountBM25Viz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const d = await loadRetrievalData();
  const { query, datalist } = queryControls(d.store, { initial: 'My bike shows error E1042' });
  const stop = h('input', { type: 'checkbox', checked: true });
  const stopField = field('Ignore common words (the, how, can …)', stop, { inline: true });
  const player = createPlayer({ title: 'BM25 keyword search', render: renderRankings, codeLines: BM25_CODE, label: 'precomputed', legend: ['relevant', 'irrelevant'] });
  function update() {
    const text = query.input.value.trim();
    if (!text) return query.setError('Type a question.');
    query.setError(null);
    const bm25 = stop.checked ? d.bm25Stop : d.bm25Plain;
    const j = judgmentFor(text);
    player.setTrace(traceBM25({ bm25, docs: d.passages.map((p) => ({ id: p.id, label: p.heading })), query: text, k: 5, relevant: j?.relevant, tokenize: stop.checked ? tokenizeNoStopwords : tokenizeForSearch }).steps, { startAt: player.index || 0 });
  }
  query.input.addEventListener('input', debounce(update, 250));
  stop.addEventListener('change', update);
  shell(container, 'BM25 scores each document by the query words it contains, weighting rare words more. Try "My bike shows error E1042", then "What do engineers earn?" — no passage says "engineers", and the only match for "earn" is the interns policy, so keyword search misses the salary passage.', h('div', { class: 'viz-controls' }, query.element, stopField.element, datalist), player, h('p', { class: 'field-hint' }, 'Passages marked ✓ are the ones a person judged relevant for the example questions.'));
  update();
  return { destroy: player.destroy };
}

export async function mountHNSWViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Building the index…'));
  const d = await loadRetrievalData();
  const graph = buildHNSW(d.items, HNSW_PARAMS);
  const pos = project2D(d.items.map((i) => i.vector));
  const positions = Object.fromEntries(d.items.map((it, i) => [it.id, pos[i]]));
  const { query, datalist } = queryControls(d.store);
  const k = field('Return (k)', h('select', {}, [1, 3, 5].map((n) => h('option', { value: String(n), selected: n === 3 }, String(n)))));
  const ef = field('Beam width (ef)', h('select', {}, [3, 4, 6, 10, 20].map((n) => h('option', { value: String(n), selected: n === 4 }, String(n)))), { hint: 'Wider = more comparisons, better recall.' });
  const player = createPlayer({ title: 'HNSW graph search', render: renderHNSW, codeLines: HNSW_CODE, label: 'precomputed', legend: ['selected'] });
  function update() {
    try {
      const q = embedQuery(d.store, query.input.value, query);
      const kk = Number(k.input.value);
      const exact = exactTopK(d.items, q.vector, kk).map((r) => r.id);
      player.setTrace(traceHNSW({ graph, queryVector: q.vector, queryLabel: query.input.value, k: kk, ef: Math.max(Number(ef.input.value), kk), positions, exact }).steps, { startAt: 0 });
    } catch (e) {
      query.setError(e.message);
    }
  }
  query.input.addEventListener('input', debounce(update, 250));
  k.input.addEventListener('change', update);
  ef.input.addEventListener('change', update);
  shell(container, `An HNSW index links items into layers. The search enters at the top, hops towards the query, drops down a layer, and finally explores neighbours on layer 0. With only ${graph.size} passages the saving is modest; the measured numbers in the lesson use thousands of items.`, h('div', { class: 'viz-controls' }, query.element, k.element, ef.element, datalist), player);
  update();
  return { destroy: player.destroy };
}

const FILTERS = [
  ['access:not-hr', 'Only what a non-HR employee may see (access ≠ hr)', (p) => p.access !== 'hr'],
  ['dept:Product', 'department = Product', (p) => p.department === 'Product'],
  ['dept:Support', 'department = Support', (p) => p.department === 'Support'],
  ['type:ticket', 'type = ticket', (p) => p.type === 'ticket'],
];

export async function mountFilterViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const d = await loadRetrievalData();
  const { query, datalist } = queryControls(d.store, { initial: 'What do engineers earn?' });
  const sel = field('Metadata filter', h('select', {}, FILTERS.map(([v, l]) => h('option', { value: v }, l))));
  const k = field('Return (k)', h('select', {}, [1, 3, 5].map((n) => h('option', { value: String(n), selected: n === 3 }, String(n)))));
  const player = createPlayer({ title: 'Filter before or after ranking', render: renderRankings, codeLines: FILTER_CODE, label: 'precomputed', legend: ['selected', 'blocked'] });
  function update() {
    try {
      const q = embedQuery(d.store, query.input.value, query);
      const [, label, test] = FILTERS.find((f) => f[0] === sel.input.value);
      const ranked = d.store.nearest(q.vector, { k: d.items.length }).map((r) => ({ id: r.id, score: r.score }));
      player.setTrace(traceFilterModes({ query: query.input.value, ranked, allowed: (id) => test(d.byId.get(id)), label: d.label, k: Number(k.input.value), filterLabel: label }).steps, { startAt: player.index || 0 });
    } catch (e) {
      query.setError(e.message);
    }
  }
  query.input.addEventListener('input', debounce(update, 250));
  sel.input.addEventListener('change', update);
  k.input.addEventListener('change', update);
  shell(container, 'The same filter, applied two ways. Post-filtering ranks first and drops failures afterwards, so it can return too few results — even none. Pre-filtering narrows the pool first. Try the interns question with department = Product.', h('div', { class: 'viz-controls' }, query.element, sel.element, k.element, datalist), player);
  update();
  return { destroy: player.destroy };
}

async function firstStage(d, text, n) {
  const q = d.store.embed(text);
  const vector = d.store.nearest(q.vector, { k: n }).map((r) => ({ id: r.id, score: r.score }));
  const keyword = d.bm25Stop.search(text, n);
  return { q, vector, keyword };
}

export async function mountHybridViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const d = await loadRetrievalData();
  const { query, datalist } = queryControls(d.store, { initial: 'What do engineers earn?' });
  const k = field('Return (k)', h('select', {}, [3, 5].map((n) => h('option', { value: String(n), selected: n === 3 }, String(n)))));
  const player = createPlayer({ title: 'Hybrid search with Reciprocal Rank Fusion', render: renderRankings, codeLines: HYBRID_CODE, label: 'precomputed', legend: ['relevant', 'irrelevant'] });
  async function update() {
    try {
      const text = query.input.value;
      const { vector, keyword } = await firstStage(d, text, 5);
      embedQuery(d.store, text, query);
      player.setTrace(traceHybrid({ query: text, keyword, vector, label: d.label, k: Number(k.input.value), relevant: judgmentFor(text)?.relevant }).steps, { startAt: player.index || 0 });
    } catch (e) {
      query.setError(e.message);
    }
  }
  query.input.addEventListener('input', debounce(update, 250));
  k.input.addEventListener('change', update);
  shell(container, 'Keyword search and vector search fail in different ways. Hybrid search runs both and merges the two ranked lists using only their positions. Note the "What do engineers earn?" case: keyword search finds nothing useful, and the merged list is not automatically better than vector search alone.', h('div', { class: 'viz-controls' }, query.element, k.element, datalist), player);
  update();
  return { destroy: player.destroy };
}

export async function mountRerankViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const d = await loadRetrievalData();
  const { query, datalist } = queryControls(d.store, { initial: 'What do engineers earn?' });
  const n = field('Candidates to rerank', h('select', {}, [4, 6, 8].map((x) => h('option', { value: String(x), selected: x === 6 }, String(x)))));
  const keep = field('Keep', h('select', {}, [1, 2, 3].map((x) => h('option', { value: String(x), selected: x === 3 }, String(x)))));
  const player = createPlayer({ title: 'Retrieve many, rerank, keep a few', render: renderRankings, codeLines: RERANK_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  async function update() {
    try {
      const text = query.input.value;
      const { reciprocalRankFusion } = await import('../../engine/search/fusion.js');
      const { q, vector, keyword } = await firstStage(d, text, 10);
      query.setError(null);
      const order = reciprocalRankFusion([{ name: 'keyword', ids: keyword.map((x) => x.id) }, { name: 'vector', ids: vector.map((x) => x.id) }]).slice(0, Number(n.input.value));
      const candidates = order.map((o) => ({ id: o.id, heading: d.byId.get(o.id).heading, text: d.byId.get(o.id).text, vector: d.store.get(o.id).vector }));
      player.setTrace(traceRerank({ query: text, queryVector: q.vector, candidates, idf: (t) => d.bm25Stop.idf(t), n: Number(keep.input.value), relevant: judgmentFor(text)?.relevant }).steps, { startAt: player.index || 0 });
    } catch (e) {
      query.setError(e.message);
    }
  }
  query.input.addEventListener('input', debounce(update, 250));
  n.input.addEventListener('change', update);
  keep.input.addEventListener('change', update);
  shell(container, 'A reranker takes a short list from the fast first stage and orders it more carefully. The scorer here is a SIMULATED stand-in (a real one is a neural model that cannot run offline), so watch the pipeline, not the accuracy.', h('div', { class: 'viz-controls' }, query.element, n.element, keep.element, datalist), player);
  update();
  return { destroy: player.destroy };
}
