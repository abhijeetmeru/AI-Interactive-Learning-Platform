// Corrective RAG as a graph, for the LangGraph lesson: retrieve → grade the
// passages → answer, or rewrite the query and retrieve again (at most N
// times), else decline. Built on the course's small graph runtime
// (engine/frameworks/graph.js), not on LangGraph itself. Compared with a
// fixed chain (retrieve → answer). Retrieval is real BM25 over Acme's 14
// customer passages; the grader, rewriter and answering model are the Mock
// LLM (simulated).

import { stateGraph, START, END, lastValue, appendList, createMemorySaver } from './graph.js';
import { allPassages } from '../../data/acme/corpus.js';
import { createBM25, tokenizeNoStopwords } from '../search/bm25.js';
import { ASK_ACME_SYSTEM, DECLINE } from '../ask-acme.js';
import { CRAG_QUESTIONS } from '../../data/frameworks/crag.js';
import { makeStep } from '../trace.js';

export const GRADE_MARK = 'You grade retrieved passages for a support assistant.';
export const REWRITE_MARK = 'You rewrite a customer question as a search query';
export const GRADE_SYSTEM = `${GRADE_MARK} For each passage decide whether it answers the question. Reply with JSON: {"relevant": [passage ids]}.`;
export const REWRITE_SYSTEM = `${REWRITE_MARK} for Acme\u2019s help documents. Use the words the documents would use. Reply with the query only.`;

/** Acme's customer passages (access "all"), each as "heading: text". */
export const CUSTOMER_PASSAGES = Object.freeze(allPassages().filter((p) => p.access === 'all').map((p) => ({ id: p.id, text: `${p.heading}: ${p.text}`, body: p.text })));
const bm25 = createBM25(CUSTOMER_PASSAGES, { tokenize: tokenizeNoStopwords });

/** Top-k customer passages for a query (BM25, no stopwords). */
export function searchCustomer(query, k = 3) {
  return bm25.search(query, k).map((r) => ({ ...CUSTOMER_PASSAGES.find((p) => p.id === r.id), score: Math.round(r.score * 100) / 100 }));
}

/** Search the passage headings only (a second, cruder retriever for the parallel demo). */
export function searchHeadings(query, k = 2) {
  const idx = createBM25(CUSTOMER_PASSAGES.map((p) => ({ id: p.id, text: p.text.split(':')[0] })), { tokenize: tokenizeNoStopwords });
  return idx.search(query, k).map((r) => ({ ...CUSTOMER_PASSAGES.find((p) => p.id === r.id), score: Math.round(r.score * 100) / 100 }));
}

export const questionById = (id) => CRAG_QUESTIONS.find((q) => q.id === id) ?? null;

/** The grader's user message. */
export const gradeMessage = (question, docs) => `Question: ${question}\nPassages:\n${docs.map((d) => `[${d.id}] ${d.text}`).join('\n')}`;
/** The rewriter's user message. */
export const rewriteMessage = (question, attempt) => `Question: ${question}\nAttempt: ${attempt}`;
/** The answering model's user message (Ask Acme format): numbered sources, then the question and the search terms. */
export function answerMessage(question, query, docs) {
  return `Sources:\n${docs.map((d, i) => `[${i + 1}] ${d.body ?? d.text}`).join('\n')}\n\nQuestion: ${question}${query && query !== question ? ` (search terms: ${query})` : ''}`;
}

/** Is an answer right for the question? Cites the gold passage, or declines when there is none. */
export function judgeAnswer(q, answer, citedId) {
  if (!q) return null;
  if (!q.gold.length) return answer === DECLINE;
  return q.gold.includes(citedId);
}

function callModel(llm, system, content, usage) {
  const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content }], temperature: 0 });
  usage.calls += 1;
  usage.input_tokens += res.usage.input_tokens;
  usage.output_tokens += res.usage.output_tokens;
  return res.content;
}
const citedFrom = (answer, docs) => {
  const n = Number(answer.match(/\[(\d+)\]/)?.[1]);
  return n ? docs[n - 1]?.id ?? null : null;
};

/** The graph's channels: plain channels keep the last value; `path` appends. */
export const CRAG_CHANNELS = Object.freeze({
  question: lastValue(''),
  query: lastValue(''),
  docs: lastValue([]),
  relevant: lastValue([]),
  attempts: lastValue(0),
  answer: lastValue(null),
  path: appendList(),
});

/**
 * Build the corrective-RAG graph.
 * @param {{ llm: any, maxRewrites?: number, cap?: boolean, checkpointer?: any, recursionLimit?: number, usage?: object }} o
 *   cap: false removes the "give up after maxRewrites" branch, so an unanswerable question loops until the recursion limit
 */
export function buildCragGraph({ llm, maxRewrites = 2, cap = true, checkpointer = null, recursionLimit = 25, usage = { calls: 0, input_tokens: 0, output_tokens: 0 } }) {
  const route = (s) => (s.relevant.length ? 'generate' : !cap || s.attempts < maxRewrites ? 'rewrite' : 'decline');
  const graph = stateGraph({ channels: CRAG_CHANNELS })
    .addNode('retrieve', (s) => ({ docs: searchCustomer(s.query || s.question), path: ['retrieve'] }))
    .addNode('grade', (s) => {
      const out = callModel(llm, GRADE_SYSTEM, gradeMessage(s.question, s.docs), usage);
      let relevant = [];
      try {
        relevant = JSON.parse(out).relevant ?? [];
      } catch {
        relevant = [];
      }
      return { relevant: s.docs.filter((d) => relevant.includes(d.id)).map((d) => d.id), path: ['grade'] };
    })
    .addNode('rewrite', (s) => ({ query: callModel(llm, REWRITE_SYSTEM, rewriteMessage(s.question, s.attempts + 1), usage).trim(), attempts: s.attempts + 1, path: ['rewrite'] }))
    .addNode('generate', (s) => {
      const docs = s.docs.filter((d) => s.relevant.includes(d.id));
      return { answer: callModel(llm, ASK_ACME_SYSTEM, answerMessage(s.question, s.query, docs), usage), path: ['generate'] };
    })
    .addNode('decline', () => ({ answer: DECLINE, path: ['decline'] }))
    .addEdge(START, 'retrieve')
    .addEdge('retrieve', 'grade')
    .addConditionalEdges('grade', route, cap ? { generate: 'generate', rewrite: 'rewrite', decline: 'decline' } : { generate: 'generate', rewrite: 'rewrite' })
    .addEdge('rewrite', 'retrieve')
    .addEdge('generate', END)
    .addEdge('decline', END);
  return { app: graph.compile({ checkpointer, recursionLimit }), usage };
}

/** Layout of the corrective-RAG graph for drawing (x, y in 0..1). */
export const CRAG_LAYOUT = Object.freeze({
  [START]: { x: 0.08, y: 0.5 },
  retrieve: { x: 0.28, y: 0.5 },
  grade: { x: 0.5, y: 0.5 },
  rewrite: { x: 0.39, y: 0.12 },
  generate: { x: 0.72, y: 0.3 },
  decline: { x: 0.72, y: 0.8 },
  [END]: { x: 0.93, y: 0.5 },
});

/**
 * Run one question through the graph.
 * @param {{ llm: any, questionId?: string, question?: string, maxRewrites?: number, cap?: boolean, recursionLimit?: number, threadId?: string, checkpointer?: any }} o
 */
export function runCrag({ llm, questionId = 'q-return', question = null, maxRewrites = 2, cap = true, recursionLimit = 25, threadId = 'crag-1', checkpointer = createMemorySaver() }) {
  const q = question ? CRAG_QUESTIONS.find((x) => x.question === question) ?? null : questionById(questionId);
  const text = question ?? q.question;
  const { app, usage } = buildCragGraph({ llm, maxRewrites, cap, checkpointer, recursionLimit });
  let result = null;
  let error = null;
  const log = [];
  try {
    result = app.invoke({ question: text, path: [] }, { threadId, recursionLimit, log });
  } catch (err) {
    error = { name: err.name, message: err.message };
  }
  const state = result?.values ?? app.getState(threadId)?.values ?? null;
  const docs = state ? state.docs.filter((d) => state.relevant.includes(d.id)) : [];
  const cited = state?.answer ? citedFrom(state.answer, docs) : null;
  return {
    question: text,
    gold: q?.gold ?? null,
    answer: state?.answer ?? null,
    cited,
    correct: error ? false : judgeAnswer(q, state?.answer, cited),
    path: state?.path ?? [],
    attempts: state?.attempts ?? 0,
    query: state?.query ?? '',
    steps: result?.steps ?? log.filter((e) => e.type === 'checkpoint' && e.ran).length,
    checkpoints: checkpointer.count(threadId),
    usage,
    error,
    events: log,
    app,
    threadId,
  };
}

/** The fixed chain: retrieve with the question as typed, answer from the top 3, no grading. */
export function runChain({ llm, questionId = 'q-return' }) {
  const q = questionById(questionId);
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const docs = searchCustomer(q.question);
  const answer = callModel(llm, ASK_ACME_SYSTEM, answerMessage(q.question, q.question, docs), usage);
  const cited = citedFrom(answer, docs);
  return { question: q.question, answer, cited, correct: judgeAnswer(q, answer, cited), docs: docs.map((d) => d.id), usage };
}

/** Every question with the chain and with the graph. */
export function compareCrag({ llm, maxRewrites = 2 }) {
  return CRAG_QUESTIONS.map((q) => {
    const chain = runChain({ llm, questionId: q.id });
    const graph = runCrag({ llm, questionId: q.id, maxRewrites });
    return { id: q.id, question: q.question, chain: { correct: chain.correct, cited: chain.cited, calls: chain.usage.calls, tokens: chain.usage.input_tokens + chain.usage.output_tokens }, graph: { correct: graph.correct, cited: graph.cited, path: graph.path, attempts: graph.attempts, calls: graph.usage.calls, tokens: graph.usage.input_tokens + graph.usage.output_tokens, steps: graph.steps } };
  });
}

/**
 * Parallel branches: two retrievers run in the same super-step and both write `docs`.
 * Without a reducer the runtime refuses (two values for one channel in one step);
 * with an append reducer both results are kept.
 */
export function runParallelRetrieve({ query = 'battery range', reducer = true } = {}) {
  const channels = { query: lastValue(''), docs: reducer ? appendList() : lastValue([]), path: appendList() };
  const app = stateGraph({ channels })
    .addNode('keyword', (s) => ({ docs: searchCustomer(s.query, 2).map((d) => d.id), path: ['keyword'] }))
    .addNode('headings', (s) => ({ docs: searchHeadings(s.query, 2).map((d) => d.id), path: ['headings'] }))
    .addNode('merge', (s) => ({ docs: reducer ? [] : s.docs, path: ['merge'] }))
    .addEdge(START, 'keyword')
    .addEdge(START, 'headings')
    .addEdge('keyword', 'merge')
    .addEdge('headings', 'merge')
    .addEdge('merge', END)
    .compile();
  try {
    const r = app.invoke({ query, docs: [], path: [] });
    return { ok: true, docs: [...new Set(r.values.docs)], path: r.values.path, steps: r.steps, superSteps: r.events.filter((e) => e.type === 'checkpoint' && e.ran).map((e) => e.ran) };
  } catch (err) {
    return { ok: false, error: err.name, message: err.message };
  }
}

export const CRAG_CODE = ['graph = StateGraph(channels)', 'add_node(retrieve, grade, rewrite, generate, decline)', 'add_conditional_edges("grade", route)  // generate | rewrite | decline', 'add_edge("rewrite", "retrieve")  // the loop', 'app = graph.compile(checkpointer)', 'app.invoke({ question }, { thread_id })'];

/** Trace one question through the graph, one super-step per step, for the visualization. */
export function traceCrag({ llm, questionId = 'q-return', maxRewrites = 2, cap = true, recursionLimit = 25 }) {
  const r = runCrag({ llm, questionId, maxRewrites, cap, recursionLimit });
  const layout = CRAG_LAYOUT;
  const edges = r.app.describe().edges;
  const base = { kind: 'crag', layout, edges, question: r.question, gold: r.gold };
  const steps = [];
  const cps = r.events.filter((e) => e.type === 'checkpoint');
  const visits = {};
  let lastValues = null;
  cps.forEach((e, i) => {
    const ran = e.ran ?? (i === 0 ? [] : [START]);
    for (const n of ran) visits[n] = (visits[n] ?? 0) + 1;
    lastValues = e.checkpoint.values;
    const node = ran[0] ?? START;
    const v = e.checkpoint.values;
    const what = {
      [START]: i === 0 ? 'The input checkpoint: nothing has run yet.' : `The question goes into the state. Next: ${e.checkpoint.next.join(', ')}.`,
      retrieve: `BM25 with "${v.query || v.question}" found ${v.docs.map((d) => d.id).join(', ') || 'nothing'}.`,
      grade: v.relevant.length ? `The grader kept ${v.relevant.join(', ')}. Route: generate.` : `The grader kept nothing. Route: ${e.checkpoint.next[0] ?? 'end'}.`,
      rewrite: `Rewrite ${v.attempts}: "${v.query}".`,
      generate: 'The answer is written from the kept passages only.',
      decline: `No relevant passage after ${v.attempts} rewrite${v.attempts === 1 ? '' : 's'}, so the graph declines instead of guessing.`,
    }[node];
    steps.push(makeStep({ state: { ...base, active: ran, next: e.checkpoint.next, values: v, visits: { ...visits }, checkpoint: e.checkpoint.step, done: false }, highlights: ran, codeLine: node === 'grade' ? 3 : node === 'rewrite' ? 4 : node === START ? 6 : 2, operation: i === 0 ? 'input checkpoint' : `super-step ${e.checkpoint.step}: ${ran.join(', ')}`, metrics: { 'super-steps': Math.max(0, e.checkpoint.step), 'model calls so far': 0, checkpoints: i + 1 }, explanation: what }));
  });
  // fill in model calls per step from the path
  let calls = 0;
  steps.forEach((s) => {
    if (['grade', 'rewrite', 'generate'].includes(s.highlights[0])) calls += 1;
    s.metrics['model calls so far'] = calls;
  });
  const correctText = r.error ? `⊘ ${r.error.name}: ${r.error.message}` : r.correct ? (r.gold.length ? `✓ Answered from ${r.cited}, the passage the support lead marked.` : '✓ Declined: Acme\u2019s documents do not answer this.') : `✗ ${r.answer === DECLINE ? 'Declined although the documents answer it.' : `Answered from ${r.cited ?? 'no source'}, not the right passage.`}`;
  steps.push(makeStep({ state: { ...base, active: [], next: [], values: lastValues, visits, done: true, result: { correct: r.correct, text: correctText, error: r.error, answer: r.answer, calls: r.usage.calls, tokens: r.usage.input_tokens + r.usage.output_tokens, steps: r.steps, checkpoints: r.checkpoints } }, highlights: [], codeLine: 6, operation: r.error ? 'stopped by the recursion limit' : 'finished', metrics: { 'super-steps': r.steps ?? `>${recursionLimit}`, 'model calls': r.usage.calls, tokens: r.usage.input_tokens + r.usage.output_tokens, checkpoints: r.checkpoints }, explanation: correctText }));
  return { steps, result: r };
}
