// Module 15 visualizations: GraphRAG, agentic RAG, recall@k, MRR and nDCG,
// faithfulness, answer relevance and context precision.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { createRetrievers, RETRIEVERS } from '../../engine/advanced-rag/retrievers.js';
import { traceGraphRag, GRAPHRAG_CODE, RESOLUTION_MODES } from '../../engine/advanced-rag/graphrag.js';
import { traceAgentic, AGENTIC_CODE } from '../../engine/advanced-rag/agentic.js';
import { traceRetrievalEval, RETRIEVAL_EVAL_CODE, traceRankingEval, RANKING_CODE, traceFaithfulness, FAITH_CODE, traceRelevance, RELEVANCE_CODE, traceContext, CONTEXT_CODE, CONTEXT_SOURCES, USEFUL_MODES } from '../../engine/advanced-rag/rag-eval.js';
import { GRAPH_QUESTIONS } from '../../data/advanced-rag/launch-docs.js';
import { AGENTIC_QUESTIONS } from '../../data/advanced-rag/agentic.js';
import { renderGraphRag, renderAgentic, renderRecall, renderRanking, renderFaithfulness, renderRelevance, renderContext } from '../../visualizations/advanced-rag.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function setup() {
  const tk = await loadRealTokenizer();
  return { llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), countTokens: tk.count };
}
let retrieverCache = null;
async function retrieval() {
  retrieverCache ??= loadAcmeEmbeddings().then((store) => ({ store, retrievers: createRetrievers(store) }));
  return retrieverCache;
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));
const retrieverSelect = (value = 'hybrid') => select('Retriever', Object.entries(RETRIEVERS), { value });

export async function mountGraphRagViz(container) {
  loading(container);
  const { llm } = await setup();
  const q = select('Question', GRAPH_QUESTIONS.map((x) => [x.id, `${x.question} (${x.kind})`]), { value: 'gq-suppliers' });
  const mode = select('Entity resolution', Object.entries(RESOLUTION_MODES), { value: 'resolved', hint: 'Without it, "SMW", "Sahyadri Metals" and "Sahyadri Metal Works" are three different nodes.' });
  const player = createPlayer({ title: 'Index twelve documents into a graph, then answer one question both ways', render: renderGraphRag, codeLines: GRAPHRAG_CODE, label: 'simulated', legend: ['selected', 'relevant'] });
  function update() {
    player.setTrace(traceGraphRag({ llm, questionId: q.input.value, mode: mode.input.value }).steps, { startAt: 'end' });
  }
  on([q, mode], update);
  shell(container, 'Acme\u2019s 2027 launch documents spread each story across several notes. Build the knowledge graph document by document, merge names, find communities, then compare chunk RAG with GraphRAG on one question.', [q, mode], player.element, 'Documents are invented. Extraction is the course author\u2019s scripted output and the resolver, report writer and answerer are rule-based Mock LLM scenarios (simulated). The graph code, the Louvain communities, keyword search and token counts are real. Not Microsoft\u2019s GraphRAG library.');
  update();
  return { destroy: player.destroy };
}

export async function mountAgenticViz(container) {
  loading(container);
  const { llm } = await setup();
  const q = select('Question', AGENTIC_QUESTIONS.map((x) => [x.id, `${x.question} (${x.kind})`]), { value: 'a-brakes' });
  const rewrites = select('Rewrites per search', [['1', '1'], ['unlimited', 'unlimited']], { value: '1' });
  const budget = select('Search budget', [['4', '4 searches'], ['unlimited', 'none (turn limit 10)']], { value: '4' });
  const player = createPlayer({ title: 'Fixed pipeline versus a retrieval agent', render: renderAgentic, codeLines: AGENTIC_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    const r = rewrites.input.value === 'unlimited' ? Infinity : Number(rewrites.input.value);
    const b = budget.input.value === 'unlimited' ? Infinity : Number(budget.input.value);
    player.setTrace(traceAgentic({ llm, questionId: q.input.value, rewrites: r, maxSearches: b }).steps, { startAt: 'end' });
  }
  on([q, rewrites, budget], update);
  shell(container, 'Acme\u2019s staff assistant can search the customer help centre or the 2027 launch documents. The pipeline always searches both once with the user\u2019s words; the agent decides what to search, checks what it found and stops when it has an answer or gives up.', [q, rewrites, budget], player.element, 'The agent follows scripted plans and a stated usefulness rule (Mock LLM, simulated). Keyword search, the turn limit and the search budget are real code; times are simulated latencies plus 150 ms per search.');
  update();
  return { destroy: player.destroy };
}

export async function mountRecallViz(container) {
  loading(container);
  const { retrievers } = await retrieval();
  const r = retrieverSelect('hybrid');
  const k = select('k (passages kept)', ['1', '2', '3', '5', '10'].map((n) => [n, n]), { value: '3' });
  const pooled = select('Relevance judgments', [['yes', 'after the pool review'], ['no', 'the golden set\u2019s original marks']], { value: 'yes', hint: 'The pool review found one more relevant passage (faq-warranty for g09).' });
  const player = createPlayer({ title: 'Recall@k over the 20 answerable golden questions', render: renderRecall, codeLines: RETRIEVAL_EVAL_CODE, label: 'precomputed', legend: ['relevant', 'irrelevant'] });
  function update() {
    player.setTrace(traceRetrievalEval({ retrievers, retriever: r.input.value, k: Number(k.input.value), pooled: pooled.input.value === 'yes' }).steps, { startAt: 'end' });
  }
  on([r, k, pooled], update);
  shell(container, 'For each golden question, how many of its relevant passages made the top k? Change k and the retriever and watch recall, hit rate and precision move.', [r, k, pooled], player.element, 'Real BM25 and precomputed embeddings over Acme\u2019s 14 customer passages; questions that were not precomputed use approximate word-average vectors. The reranker is the course\u2019s simulated stand-in.');
  update();
  return { destroy: player.destroy };
}

export async function mountRankingViz(container) {
  loading(container);
  const { retrievers } = await retrieval();
  const r = retrieverSelect('hybrid');
  const k = select('k', ['3', '5'].map((n) => [n, n]), { value: '5' });
  const ideal = select('Ideal list built from', [['judged', 'every judged passage (correct)'], ['retrieved', 'the retrieved passages only (a common mistake)']], { value: 'judged' });
  const player = createPlayer({ title: 'Reciprocal rank and nDCG, case by case', render: renderRanking, codeLines: RANKING_CODE, label: 'precomputed', legend: ['relevant', 'irrelevant'] });
  function update() {
    player.setTrace(traceRankingEval({ retrievers, retriever: r.input.value, k: Number(k.input.value), ideal: ideal.input.value }).steps, { startAt: 'end' });
  }
  on([r, k, ideal], update);
  shell(container, 'MRR looks only at the first relevant passage. nDCG gives every passage credit by its grade (★★★ answers it, ★★ answers part, ★ on topic) and discounts lower ranks.', [r, k, ideal], player.element, 'Graded judgments are the course author\u2019s, on the fictional Acme data (illustrative).');
  update();
  return { destroy: player.destroy };
}

export async function mountFaithfulnessViz(container) {
  loading(container);
  const { llm } = await setup();
  const version = select('Assistant version', [['v1', 'v1 (keyword search, plain prompt)'], ['v2', 'v2 (hybrid search, clearer rules)']], { value: 'v1' });
  const unit = select('Check', [['claim', 'claim by claim'], ['sentence', 'whole sentences']], { value: 'claim', hint: 'A sentence can hide one false claim among true ones.' });
  const player = createPlayer({ title: 'Faithfulness: is every claim in the answer supported by its retrieved passages?', render: renderFaithfulness, codeLines: FAITH_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  function update() {
    player.setTrace(traceFaithfulness({ llm, version: version.input.value, unit: unit.input.value }).steps, { startAt: 'end' });
  }
  on([version, unit], update);
  shell(container, 'Each golden answer is split into claims and every claim is checked against the passages that answer actually retrieved. Compare the simulated judge with a careful reader\u2019s verdicts, and faithfulness with whether the answer was right.', [version, unit], player.element, 'Answers are the Module 11 scripted answers. The claim splitter returns the course author\u2019s split; the verifier is a stated rule (Mock LLM, simulated) that can be fooled.');
  update();
  return { destroy: player.destroy };
}

export async function mountRelevanceViz(container) {
  loading(container);
  const [{ llm }, { store }] = await Promise.all([setup(), retrieval()]);
  const version = select('Assistant version', [['v1', 'v1'], ['v2', 'v2']], { value: 'v1' });
  const player = createPlayer({ title: 'Answer relevance: can the question be rebuilt from the answer?', render: renderRelevance, codeLines: RELEVANCE_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceRelevance({ llm, store, version: version.input.value }).steps, { startAt: 'end' });
  }
  on([version], update);
  shell(container, 'Three questions are written back from each answer and compared with the real question. Answers that address the question score high, off-topic ones lower, and refusals are set to 0.', [version], player.element, 'The written-back questions are the course author\u2019s (simulated question writer). Similarities use approximate word-average vectors, which crowd all scores into a narrow band; a real embedding model spreads them more.');
  update();
  return { destroy: player.destroy };
}

export async function mountContextPrecisionViz(container) {
  loading(container);
  const [{ llm }, { retrievers }] = await Promise.all([setup(), retrieval()]);
  const source = select('Retrieved passages from', Object.entries(CONTEXT_SOURCES), { value: 'v1' });
  const mode = select('Who decides a passage is useful', Object.entries(USEFUL_MODES), { value: 'reference', hint: 'Judges cost one model call per passage.' });
  const player = createPlayer({ title: 'Context precision and context recall, case by case', render: renderContext, codeLines: CONTEXT_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  function update() {
    player.setTrace(traceContext({ llm, retrievers, source: source.input.value, mode: mode.input.value }).steps, { startAt: 'end' });
  }
  on([source, mode], update);
  shell(container, 'Of the passages retrieved, how many were useful, and did the useful ones come first? And did the passages cover every claim of the reference answer?', [source, mode], player.element, 'Reference claims and their sources are the course author\u2019s. The judges are stated rules (Mock LLM, simulated); retrieval is real.');
  update();
  return { destroy: player.destroy };
}
