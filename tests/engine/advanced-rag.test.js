// Module 15 engine: GraphRAG (name resolution, Louvain communities, local
// and global search against chunk RAG), agentic RAG against a fixed
// pipeline, and the RAG metrics (recall@k, hit rate, MRR, nDCG, context
// precision and recall, faithfulness, answer relevance), their traces and
// the consistency of the judgment data. Small cases are hand-computed; the
// rest pin the measured results the lessons report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { createRetrievers, CUSTOMER_INDEX } from '../../engine/advanced-rag/retrievers.js';
import { normalizeName, looksSame, extractAll, resolveEntities, buildGraph, louvain, modularity, buildIndex, compareGraphRag, askLocal, gradeGraphAnswer, traceGraphRag, names } from '../../engine/advanced-rag/graphrag.js';
import { runAgent, runPipeline, compareAgentic, splitParts, usefulSentence, traceAgentic, searchCollection } from '../../engine/advanced-rag/agentic.js';
import { ANSWERABLE, relevantFor, hitAtK, contextPrecision, contextRecall, ndcgRetrievedOnly, dcgBreakdown, retrievalTable, simulatedVerdict, verifierAgreement, authorFaithfulness, faithQuadrants, faithfulness, answerRelevance, traceRetrievalEval, traceRankingEval, traceFaithfulness, traceRelevance, traceContext, faithfulnessReport, relevanceReport, contextReport, usefulFor } from '../../engine/advanced-rag/rag-eval.js';
import { ndcgAtK } from '../../engine/evals/retrieval-metrics.js';
import { LAUNCH_DOCS, GRAPH_QUESTIONS } from '../../data/advanced-rag/launch-docs.js';
import { GOLDEN_SET, BOT_RUNS } from '../../data/evals/golden-set.js';
import { GRADES, REFERENCE_CLAIMS, ANSWER_CLAIMS, RELEVANCE, REVERSE_QUESTIONS } from '../../data/advanced-rag/rag-judgments.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const store = await loadAcmeEmbeddings();
const retrievers = createRetrievers(store);

// ---------- data consistency ----------
test('launch documents: every relation joins entities extracted from the same document', () => {
  for (const d of LAUNCH_DOCS) {
    const names_ = new Set(d.extraction.entities.map((x) => x.name));
    for (const r of d.extraction.relations) assert.ok(names_.has(r.source) && names_.has(r.target), `${d.id}: ${r.source} -> ${r.target}`);
  }
});

test('judgments: grade 3 passages are exactly the relevant passages after the pool review; sources are customer passages', () => {
  const ids = new Set(CUSTOMER_INDEX.map((p) => p.id));
  for (const c of ANSWERABLE) {
    const threes = Object.entries(GRADES[c.id]).filter(([, g]) => g === 3).map(([id]) => id).sort();
    assert.deepEqual(threes, relevantFor(c.id).sort(), c.id);
    for (const cl of REFERENCE_CLAIMS[c.id]) for (const s of cl.sources) assert.ok(ids.has(s), `${c.id}: ${s}`);
  }
  assert.equal(ANSWERABLE.length, 20);
});

test('judgments: every scripted answer has claims, a relevance label and three written-back questions', () => {
  for (const v of ['v1', 'v2']) for (const c of GOLDEN_SET) {
    assert.ok(Array.isArray(ANSWER_CLAIMS[v][c.id]), `${v}/${c.id} claims`);
    assert.ok(['full', 'partial', 'off-topic', 'decline'].includes(RELEVANCE[v][c.id]), `${v}/${c.id} label`);
    assert.equal(REVERSE_QUESTIONS[v][c.id].questions.length, 3, `${v}/${c.id} questions`);
    assert.ok(BOT_RUNS[v].answers[c.id]);
  }
});

// ---------- metrics, hand-computed ----------
test('context precision follows the Ragas examples: useful first 1, useful second 0.5, U N U = (1 + 2/3) / 2', () => {
  assert.equal(contextPrecision(['a', 'b'], (id) => id === 'a'), 1);
  assert.equal(contextPrecision(['b', 'a'], (id) => id === 'a'), 0.5);
  assert.ok(Math.abs(contextPrecision(['a', 'x', 'c'], (id) => id !== 'x') - 5 / 6) < 1e-12);
  assert.equal(contextPrecision(['x'], () => false), 0);
});

test('hit rate is 0 or 1; recall counts every relevant passage', () => {
  assert.equal(hitAtK(['x', 'a'], ['a', 'b'], 2), 1);
  assert.equal(hitAtK(['x', 'a'], ['a', 'b'], 1), 0);
});

test('nDCG: building the ideal list from the retrieved passages only inflates the score', () => {
  const grades = { a: 3, b: 3 };
  const right = ndcgAtK(['c', 'b'], grades, 2);
  const wrong = ndcgRetrievedOnly(['c', 'b'], grades, 2);
  const g = 7 / Math.log2(3);
  assert.ok(Math.abs(right - g / (7 + g)) < 1e-12);
  assert.ok(Math.abs(wrong - g / 7) < 1e-12);
  assert.deepEqual(dcgBreakdown(['a', 'c'], grades, 2).map((r) => [r.gain, r.contribution]), [[7, 7], [0, 0]]);
});

test('modularity and Louvain: two triangles joined by one edge make two communities, Q = 2 × (3/7 − 1/4)', () => {
  const nodes = new Map(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => [n, { name: n }]));
  const edges = [['a', 'b'], ['b', 'c'], ['a', 'c'], ['d', 'e'], ['e', 'f'], ['d', 'f'], ['c', 'd']].map(([s, t]) => ({ source: s, target: t }));
  const L = louvain({ nodes, edges });
  assert.deepEqual(L.communities, [['a', 'b', 'c'], ['d', 'e', 'f']]);
  assert.ok(Math.abs(L.modularity - 2 * (3 / 7 - 1 / 4)) < 1e-12);
});

test('names: normalization drops company suffixes; the resolver rule matches initials and shared first words only', () => {
  assert.equal(normalizeName('Deccan Drives Ltd'), 'deccan drives');
  assert.equal(normalizeName('Volta Cells Pvt Ltd'), 'volta cells');
  assert.ok(looksSame('SMW', 'Sahyadri Metal Works'));
  assert.ok(looksSame('Sahyadri Metals', 'Sahyadri Metal Works'));
  assert.ok(looksSame('Volta', 'Volta Cells Pvt Ltd'));
  assert.ok(!looksSame('Nilgiri Brakes', 'Konkan Plastics'));
  assert.ok(names('Supplied by Volta.', 'Volta Cells Pvt Ltd'));
});

// ---------- GraphRAG ----------
test('GraphRAG resolution: exact keeps 32 nodes, normalized 30, resolved 27 with three merged groups', () => {
  const ex = extractAll({ llm });
  assert.equal(ex.usage.calls, 12);
  const counts = ['exact', 'normalized', 'resolved'].map((mode) => buildGraph(ex, resolveEntities({ llm, extraction: ex, mode })).nodes.size);
  assert.deepEqual(counts, [32, 30, 27]);
  const res = resolveEntities({ llm, extraction: ex, mode: 'resolved' });
  assert.deepEqual(res.merged.map((g) => g.length).sort(), [2, 3, 3]);
});

test('GraphRAG index: 19 calls, 6 communities, modularity 0.634; the Sahyadri frames share a community', () => {
  const idx = buildIndex({ llm });
  assert.equal(idx.usage.total.calls, 19);
  assert.equal(idx.communities.length, 6);
  assert.equal(Math.round(idx.modularity * 1000) / 1000, 0.634);
  const c = idx.community.get('Sahyadri Metal Works');
  assert.equal(idx.community.get('Kids 16 frame'), c);
  assert.equal(idx.community.get('Cargo frame'), c);
  assert.ok(Math.abs(modularity(new Map(), new Map())) === 0);
});

test('GraphRAG vs chunk RAG: suppliers 1/4 vs 4/4, Sahyadri 2/2 vs 2/2 (1/2 without resolution), risks 1/5 vs 5/5, Kids 16 date 1/1 both', () => {
  const { rows } = compareGraphRag({ llm });
  const got = Object.fromEntries(rows.map((r) => [r.id, [r.chunks.grade.score, r.graph.grade.score]]));
  assert.deepEqual(got, { 'gq-suppliers': [1, 4], 'gq-sahyadri': [2, 2], 'gq-risks': [1, 5], 'gq-kids-date': [1, 1] });
  const exact = compareGraphRag({ llm, mode: 'exact' }).rows.find((r) => r.id === 'gq-sahyadri');
  assert.equal(exact.graph.grade.score, 1);
  const global = rows.find((r) => r.id === 'gq-risks').graph;
  assert.equal(global.usage.calls, 7);
});

test('GraphRAG local search is deterministic and grading accepts any spelling of a supplier', () => {
  const idx = buildIndex({ llm });
  const a = askLocal({ llm, index: idx, questionId: 'gq-suppliers' });
  const b = askLocal({ llm, index: idx, questionId: 'gq-suppliers' });
  assert.equal(a.answer, b.answer);
  assert.equal(gradeGraphAnswer('gq-sahyadri', 'SMW frames go into the Kids 16 and the City 3 Cargo.').score, 2);
  assert.equal(GRAPH_QUESTIONS.length, 4);
});

// ---------- Agentic RAG ----------
test('agentic: pipeline 3/7 in 7 calls; agent 7/7 in 16 calls and 9 searches', () => {
  const { totals, rows } = compareAgentic({ llm });
  assert.deepEqual([totals.pipeline.correct, totals.pipeline.calls, totals.pipeline.searches], [3, 7, 7]);
  assert.deepEqual([totals.agent.correct, totals.agent.calls, totals.agent.searches], [7, 16, 9]);
  const lost = rows.filter((r) => !r.pipeline.grade.correct).map((r) => r.id);
  assert.deepEqual(lost, ['a-thanks', 'a-brakes', 'a-typo', 'a-colours']);
});

test('agentic: the second search of the multi-hop question uses the name the first search found', () => {
  const r = runAgent({ llm, questionId: 'a-brakes' });
  assert.deepEqual(r.searches.map((s) => s.query), ['Trail 500 Gen 2 brakes supplier', 'Nilgiri Brakes deliveries']);
  assert.ok(r.grade.correct);
});

test('agentic: unlimited rewrites with no budget stop at the 10-turn limit; a 4-search budget stops after 5 calls', () => {
  const loop = runAgent({ llm, questionId: 'a-colours', rewrites: Infinity, maxSearches: Infinity });
  assert.equal(loop.stopReason, 'max turns');
  assert.equal(loop.usage.calls, 10);
  const capped = runAgent({ llm, questionId: 'a-colours', rewrites: Infinity, maxSearches: 4 });
  assert.equal(capped.stopReason, 'answered');
  assert.deepEqual([capped.usage.calls, capped.usage.searches], [5, 4]);
  assert.ok(capped.grade.correct);
});

test('agentic helpers: parts split at ", and"; a sentence without the key stem is not useful', () => {
  assert.deepEqual(splitParts('Is it late, and how far can it go?'), ['Is it late', 'how far can it go?']);
  assert.equal(usefulSentence('What colours will the Kids 16 come in?', searchCollection('launch', 'Kids 16 colours'), 'colou'), null);
  assert.equal(runPipeline({ llm, questionId: 'a-colours' }).grade.correct, false);
});

// ---------- retrieval metrics on the golden set ----------
test('retrieval at k = 3 after the pool review: recall bm25 0.75, vector 0.85, hybrid 0.95, rerank 0.95; MRR 0.695 / 0.708 / 0.8 / 0.879', () => {
  const t = retrievalTable(retrievers, { k: 3 });
  assert.deepEqual(['bm25', 'vector', 'hybrid', 'rerank'].map((n) => t.avg[n].recall), [0.75, 0.85, 0.95, 0.95]);
  assert.deepEqual(['bm25', 'vector', 'hybrid', 'rerank'].map((n) => t.avg[n].rr), [0.695, 0.708, 0.8, 0.879]);
  const orig = retrievalTable(retrievers, { k: 3, pooled: false });
  assert.equal(orig.avg.vector.rr, 0.675);
});

test('context recall and precision of the two assistant versions', () => {
  const v1 = contextReport({ source: 'v1' });
  const v2 = contextReport({ source: 'v2' });
  assert.deepEqual([v1.precision, v1.plain, v1.recall], [0.85, 0.825, 0.817]);
  assert.deepEqual([v2.precision, v2.plain, v2.recall], [0.95, 0.825, 0.95]);
  assert.deepEqual(contextRecall('g07', ['trail-charging', 'trail-battery-care']).covered, 0);
  assert.deepEqual(usefulFor('g02').sort(), ['faq-refunds', 'faq-returns', 'faq-warranty']);
});

// ---------- faithfulness and answer relevance ----------
test('simulated verifier: numbers, coverage and negation decide; it is fooled by reused words', () => {
  const warranty = ['Frames are covered for 5 years and motors and batteries for 2 years against manufacturing defects. The warranty does not cover crash damage, normal wear, or damage from unauthorised modifications.'];
  assert.equal(simulatedVerdict('The bent frame from the crash is covered by the warranty.', warranty).verdict, 0);
  assert.equal(simulatedVerdict('The frame is covered for 5 years.', warranty).verdict, 1);
  assert.equal(simulatedVerdict('The frame is covered for 7 years.', warranty).verdict, 0);
  const ag = verifierAgreement({ llm });
  assert.deepEqual([ag.agree, ag.total, ag.missed.length, ag.falseAlarms.length], [83, 89, 2, 4]);
});

test('faithfulness: careful-reader means v1 0.848, v2 0.857; five v1 answers are faithful and still wrong', () => {
  const mean = (v) => {
    const xs = GOLDEN_SET.map((c) => authorFaithfulness(v, c.id)).filter((x) => x !== null);
    return Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 1000) / 1000;
  };
  assert.deepEqual([mean('v1'), mean('v2')], [0.848, 0.857]);
  assert.deepEqual(faithQuadrants('v1').faithfulWrong, ['g07', 'g11', 'g20', 'g23', 'g24']);
  const a = BOT_RUNS.v1.answers.g08;
  const claimLevel = faithfulness({ llm, question: GOLDEN_SET[7].question, answer: a.answer, retrieved: a.retrieved });
  const sentenceLevel = faithfulness({ llm, question: GOLDEN_SET[7].question, answer: a.answer, retrieved: a.retrieved, unit: 'sentence' });
  assert.equal(Math.round(claimLevel.score * 100) / 100, 0.67);
  assert.equal(sentenceLevel.score, 1);
});

test('answer relevance: refusals score 0; off-topic v1 answers average below on-topic ones', () => {
  const r = relevanceReport({ llm, store, version: 'v1' });
  const by = (l) => r.rows.filter((x) => x.author === l).map((x) => x.score);
  const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.equal(r.rows.find((x) => x.id === 'g21').score, 0);
  assert.ok(avg(by('off-topic')) < avg(by('full')));
  const single = answerRelevance({ llm, store, question: GOLDEN_SET[0].question, answer: BOT_RUNS.v1.answers.g01.answer });
  assert.equal(single.questions.length, 3);
  assert.equal(single.noncommittal, false);
});

// ---------- traces ----------
test('traces are valid and their final steps equal the simulators\u2019 results', () => {
  const g = traceGraphRag({ llm, questionId: 'gq-risks' });
  assert.deepEqual(validateTrace(g.steps), []);
  assert.equal(finalStep(g.steps).state.grade.score, 5);
  const ag = traceAgentic({ llm, questionId: 'a-brakes' });
  assert.deepEqual(validateTrace(ag.steps), []);
  assert.equal(finalStep(ag.steps).state.agentAnswer, ag.agent.answer);
  const loop = traceAgentic({ llm, questionId: 'a-colours', rewrites: Infinity, maxSearches: Infinity });
  assert.equal(finalStep(loop.steps).state.stopReason, 'max turns');
  const rec = traceRetrievalEval({ retrievers, retriever: 'rerank', k: 3 });
  assert.deepEqual(validateTrace(rec.steps), []);
  assert.equal(finalStep(rec.steps).state.averages.recall, 0.95);
  const rank = traceRankingEval({ retrievers, retriever: 'hybrid', k: 5 });
  assert.deepEqual(validateTrace(rank.steps), []);
  assert.equal(finalStep(rank.steps).state.meanNdcg, retrievalTable(retrievers, { k: 5, names: ['hybrid'] }).avg.hybrid.ndcg);
  const f = traceFaithfulness({ llm, version: 'v2' });
  assert.deepEqual(validateTrace(f.steps), []);
  assert.equal(finalStep(f.steps).state.meanJudge, faithfulnessReport({ llm, version: 'v2' }).meanJudge);
  const rel = traceRelevance({ llm, store, version: 'v2' });
  assert.deepEqual(validateTrace(rel.steps), []);
  assert.equal(finalStep(rel.steps).state.byLabel.decline.mean, 0);
  const ctx = traceContext({ llm, retrievers, source: 'rerank-5', mode: 'judge-question' });
  assert.deepEqual(validateTrace(ctx.steps), []);
  assert.equal(finalStep(ctx.steps).state.meanPrecision, ctx.report.precision);
});

test('Mock LLM: the Module 15 scenarios answer identical requests identically', () => {
  const a = runAgent({ llm, questionId: 'a-two-part' });
  const b = runAgent({ llm, questionId: 'a-two-part' });
  assert.equal(a.answer, b.answer);
  assert.deepEqual(a.usage, b.usage);
});
