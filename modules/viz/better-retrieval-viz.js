// Module 8 visualizations: query rewriting, HyDE, contextual retrieval,
// parent-child chunking, document parsing and citations.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { loadBetterRetrieval } from '../../engine/search/better-retrieval.js';
import { traceQueryRewrite, traceHyde, traceContextual, traceParentChild } from '../../engine/search/better-trace.js';
import { naiveHistoryQuery } from '../../engine/search/query-transform.js';
import { hydeVector } from '../../engine/search/hyde.js';
import { traceParsing } from '../../engine/parsing/parse-trace.js';
import { traceCitations } from '../../engine/citation-trace.js';
import { numberSources, draftCitedAnswer } from '../../engine/citations.js';
import { CONVERSATIONS, HYDE_DRAFTS } from '../../data/acme/query-examples.js';
import { CHUNK_QUESTIONS } from '../../data/acme/chunk-questions.js';
import { CITATION_EXAMPLES } from '../../data/acme/citation-examples.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { PRICE_LIST_PAGES, PRICE_LIST_TRUTH } from '../../data/acme/price-list-pdf.js';
import { renderRankings } from '../../visualizations/retrieval.js';
import { renderPage, renderCitationCheck } from '../../visualizations/better-retrieval.js';

const K = 5;
const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const methodSelect = () =>
  select('Retriever', [['keyword', 'Keyword search (BM25, exact)'], ['vector', 'Vector search (approximate vectors)']], { value: 'keyword', hint: 'New text has no precomputed vector here, so vector search uses approximate (averaged word) vectors.' });
const shell = (container, intro, controls, player, extra) => replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), player.element, extra);
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));

export const REWRITE_CODE = ['search(followUp)', 'search(previousQuestions + followUp)', 'search(await model.rewrite(history, followUp))'];
export const HYDE_CODE = ['search(question)', 'const draft = await model.write("a short passage that answers: " + question)', 'search(draft)', 'search(combine(question, draft))'];
export const CONTEXT_CODE = ['index(chunks)', 'chunks.map((c) => context(c) + " " + c.text)   // once, ahead of time', 'indexWithContext.search(question)'];
export const PARENT_CODE = ['const children = childIndex.search(question, k);', 'const parents = unique(children.map((c) => parentOf(c)));'];
export const PARSE_CODE = ['boxes in file order', 'sort boxes by y, then x', 'drop text repeated on every page', 'group aligned rows into a table', 'read each column, join lines, fix hyphens'];
export const CITE_CODE = ['prompt = instructions + numbered(sources) + question', 'parse(answer) → sentences + [n]', 'verify each [n] against source n', 'replace [n] with labels'];

export async function mountRewriteViz(container) {
  loading(container);
  const d = await loadBetterRetrieval();
  const chat = select('Conversation', CONVERSATIONS.map((c) => [c.id, `"${c.turns[0].content}" → "${c.followUp}"`]), { value: CONVERSATIONS[2].id });
  const method = methodSelect();
  const player = createPlayer({ title: 'Rewrite the follow-up before searching', render: renderRankings, codeLines: REWRITE_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  function update() {
    const c = CONVERSATIONS.find((x) => x.id === chat.input.value);
    const search = method.input.value === 'keyword' ? (q) => d.s.keyword(q, K) : (q) => d.passageVectorApprox(q, K);
    player.setTrace(traceQueryRewrite({ turns: c.turns, followUp: c.followUp, naive: naiveHistoryQuery(c.turns, c.followUp), rewrite: c.rewrite, search, label: d.s.label, relevant: c.relevant }).steps, { startAt: player.index || 0 });
  }
  chat.input.addEventListener('change', update);
  method.input.addEventListener('change', update);
  shell(container, 'A follow-up like "How do I fix it?" means nothing to a search engine. Compare searching it as typed, gluing the earlier questions on, and asking the model for a standalone question. The rewrites are scripted (simulated); passages marked ✓ answer the follow-up.', [chat, method], player);
  update();
  return { destroy: player.destroy };
}

export async function mountHydeViz(container) {
  loading(container);
  const d = await loadBetterRetrieval();
  const question = select('Question', JUDGMENTS.map((j) => [j.query, j.query]), { value: 'What do engineers earn?' });
  const method = methodSelect();
  const player = createPlayer({ title: 'HyDE: search with a pretend answer', render: renderRankings, codeLines: HYDE_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  function update() {
    const j = JUDGMENTS.find((x) => x.query === question.input.value);
    const draft = HYDE_DRAFTS[j.query];
    const keyword = method.input.value === 'keyword';
    const search = keyword ? (q) => d.s.keyword(q, K) : (q) => d.passageVectorApprox(q, K);
    const combined = keyword ? d.s.keyword(`${j.query} ${draft}`, K) : d.s.store.nearest(hydeVector(d.approx(j.query), [d.approx(draft)]), { k: K }).map((r) => ({ id: r.id, score: r.score }));
    player.setTrace(traceHyde({ query: j.query, draft, search, combined, combinedTitle: keyword ? 'Question + pretend answer as one query' : 'Average of both vectors', method: keyword ? 'BM25 score' : 'cosine (approximate vectors)', label: d.s.label, relevant: j.relevant }).steps, { startAt: player.index || 0 });
  }
  question.input.addEventListener('change', update);
  method.input.addEventListener('change', update);
  shell(container, 'HyDE asks the model to write a pretend answer first, then searches for real passages that look like it. The pretend answers are scripted to sound like a general-purpose model that has never seen Acme\u2019s documents, so some of their facts are wrong.', [question, method], player);
  update();
  return { destroy: player.destroy };
}

export async function mountContextualViz(container) {
  loading(container);
  const d = await loadBetterRetrieval();
  const question = select('Question', CHUNK_QUESTIONS.map((q) => [q.query, q.query]), { value: CHUNK_QUESTIONS[1].query });
  const method = methodSelect();
  const player = createPlayer({ title: 'Contextual retrieval', render: renderRankings, codeLines: CONTEXT_CODE, label: 'simulated', legend: ['relevant', 'irrelevant'] });
  const text = (id, index) => d.indexText(d.chunkById.get(id), index);
  function update() {
    const q = CHUNK_QUESTIONS.find((x) => x.query === question.input.value);
    const m = method.input.value;
    player.setTrace(traceContextual({ query: q.query, bare: d.searchChunks(q.query, { index: 'raw', method: m, k: K }), withContext: d.searchChunks(q.query, { index: 'context', method: m, k: K }), text, relevant: q.relevant, method: m === 'keyword' ? 'keyword search (BM25)' : 'vector search (approximate vectors)' }).steps, { startAt: player.index || 0 });
  }
  question.input.addEventListener('change', update);
  method.input.addEventListener('change', update);
  shell(container, `The Acme passages cut into ${d.chunks.length} one-sentence chunks. Search them as they are, then with a context sentence added to each (written by the simulated model from the document title, section and page). Chunks marked ✓ answer the question.`, [question, method], player);
  update();
  return { destroy: player.destroy };
}

export async function mountParentChildViz(container) {
  loading(container);
  const d = await loadBetterRetrieval();
  const question = select('Question', CHUNK_QUESTIONS.map((q) => [q.query, q.query]), { value: CHUNK_QUESTIONS[4].query });
  const k = select('Children to match', [['1', '1'], ['3', '3'], ['5', '5']], { value: '3' });
  const index = select('Child index', [['raw', 'Sentences as they are'], ['context', 'Sentences with context']], { value: 'raw' });
  const player = createPlayer({ title: 'Search children, return parents', render: renderRankings, codeLines: PARENT_CODE, label: 'precomputed', legend: ['relevant', 'irrelevant'] });
  function update() {
    const q = CHUNK_QUESTIONS.find((x) => x.query === question.input.value);
    const children = d.searchChunks(q.query, { index: index.input.value, k: Number(k.input.value) });
    const parents = d.parentSearch(q.query, { index: index.input.value, parents: Number(k.input.value), pool: Number(k.input.value) });
    player.setTrace(traceParentChild({ query: q.query, children, parents, childText: (id) => d.chunkById.get(id).text, parentText: (id) => d.s.byId.get(id).text, tokens: d.tokens, fact: q.fact }).steps, { startAt: player.index || 0 });
  }
  for (const c of [question, k, index]) c.input.addEventListener('change', update);
  shell(container, 'Children are single sentences (precise to match); parents are the sections they came from (complete to read). ✓ marks text that contains the fact the answer needs. Try the E1042 question: the best-matching sentence names the error but not the fix.', [question, k, index], player);
  update();
  return { destroy: player.destroy };
}

export async function mountParsingViz(container) {
  const page = select('Page', [['1', 'Page 1: two columns and a table'], ['2', 'Page 2: one column']], { value: '1' });
  const player = createPlayer({ title: 'From positioned text to clean text', render: renderPage, codeLines: PARSE_CODE, label: 'illustrative', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceParsing(PRICE_LIST_PAGES, PRICE_LIST_TRUTH, Number(page.input.value)).steps, { startAt: player.index || 0 });
  }
  page.input.addEventListener('change', update);
  shell(container, 'A two-page price list as a PDF library returns it: pieces of text with positions. Step through three ways of reading it and watch the text a chunker would receive.', [page], player);
  update();
  return { destroy: player.destroy };
}

export async function mountCitationsViz(container) {
  loading(container);
  const d = await loadBetterRetrieval();
  const example = select('Question', CITATION_EXAMPLES.map((e) => [e.id, e.question]), { value: 'interns' });
  const answer = select('Answer to check', [['model', 'The model\u2019s answer (simulated)'], ['careless', 'A careless answer (hand-written)']], { value: 'careless' });
  const mode = select('Check', [['overlap', 'Word overlap (allows paraphrase)'], ['quote', 'Exact quote (strict)']], { value: 'overlap' });
  const player = createPlayer({ title: 'Check every citation', render: renderCitationCheck, codeLines: CITE_CODE, label: 'simulated', legend: ['relevant', 'blocked'] });
  function update() {
    const e = CITATION_EXAMPLES.find((x) => x.id === example.input.value);
    const sources = numberSources(e.sourceIds.map((id) => d.s.byId.get(id)));
    const text = answer.input.value === 'model' ? draftCitedAnswer(e.question, sources) : e.careless;
    player.setTrace(traceCitations({ question: e.question, sources, answer: text, mode: mode.input.value }).steps, { startAt: player.index || 0 });
  }
  for (const c of [example, answer, mode]) c.input.addEventListener('change', update);
  shell(container, 'Number the sources, let the model cite them, then check every citation in code before showing the answer. Try the careless answer with both checks: word overlap catches some mistakes and misses others.', [example, answer, mode], player);
  update();
  return { destroy: player.destroy };
}
