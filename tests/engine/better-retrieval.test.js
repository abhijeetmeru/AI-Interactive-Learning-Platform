// Module 8 engine: sentence chunks, query transformations, HyDE, contextual
// retrieval, parent-child lookup, document parsing, citations, their traces
// and the Mock LLM scenarios that simulate the model calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences, sentenceChunks, parentOf } from '../../engine/search/sentence-chunks.js';
import { rewriteMessages, parseRewriteRequest, naiveHistoryQuery, expandQuery, multiQuerySearch, REWRITE_INSTRUCTION } from '../../engine/search/query-transform.js';
import { hydeVector, HYDE_INSTRUCTION } from '../../engine/search/hyde.js';
import { situatePrompt, situateChunk, contextualText } from '../../engine/search/contextual.js';
import { parentsOf, containsFact } from '../../engine/search/parent-child.js';
import { loadBetterRetrieval, evaluateRuns } from '../../engine/search/better-retrieval.js';
import { traceQueryRewrite, traceHyde, traceContextual, traceParentChild } from '../../engine/search/better-trace.js';
import { fileOrderText, rowOrderText, parseLayout, parsingReport, findRepeatedNoise, findTables, joinLines, tableToMarkdown, groupRows } from '../../engine/parsing/layout.js';
import { traceParsing } from '../../engine/parsing/parse-trace.js';
import { numberSources, sourcesBlock, parseSourcesBlock, parseCitedAnswer, supports, quotes, verifyCitations, renderCitations, draftCitedAnswer, numbersIn, CITE_INSTRUCTION } from '../../engine/citations.js';
import { traceCitations } from '../../engine/citation-trace.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { allPassages, documentAsText } from '../../data/acme/corpus.js';
import { CONVERSATIONS, SYNONYMS, DECOMPOSITIONS, HYDE_DRAFTS } from '../../data/acme/query-examples.js';
import { CHUNK_QUESTIONS } from '../../data/acme/chunk-questions.js';
import { CITATION_EXAMPLES } from '../../data/acme/citation-examples.js';
import { PRICE_LIST_PAGES, PRICE_LIST_TRUTH } from '../../data/acme/price-list-pdf.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { mean, normalize, cosineSimilarity } from '../../engine/math/vector.js';
import { createRealTokenizer } from '../../engine/tokenizer/real.js';
import O200K from '../../assets/vendor/js-tiktoken/o200k_base.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const passages = allPassages();
const tk = createRealTokenizer(O200K);
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });

test('sentence splitting keeps initials ("Meera K. reported") inside one sentence', () => {
  assert.deepEqual(splitSentences('Customer Meera K. reported an error. It cleared.'), ['Customer Meera K. reported an error.', 'It cleared.']);
  assert.deepEqual(splitSentences('Inflate to 3.5 bar. Check it.'), ['Inflate to 3.5 bar.', 'Check it.']);
});

test('sentence chunks: every passage split, ids point back to the parent', () => {
  const chunks = sentenceChunks(passages);
  assert.equal(chunks.length, 92);
  assert.equal(new Set(chunks.map((c) => c.id)).size, chunks.length);
  for (const p of passages) assert.equal(chunks.filter((c) => c.parentId === p.id).map((c) => c.text).join(' '), p.text);
  assert.equal(parentOf('trail-charging#2'), 'trail-charging');
  assert.ok(CHUNK_QUESTIONS.every((q) => q.relevant.every((id) => chunks.some((c) => c.id === id && c.text.includes(q.fact) || c.id === id))));
  for (const q of CHUNK_QUESTIONS) assert.ok(q.relevant.some((id) => chunks.find((c) => c.id === id).text.includes(q.fact)), `${q.query}: an answer chunk holds the fact`);
});

test('query transformations: rewrite request round trip, naive history, expansion, multi-query', () => {
  const c = CONVERSATIONS[0];
  const msgs = rewriteMessages(c.turns, c.followUp);
  assert.equal(msgs[0].content, REWRITE_INSTRUCTION);
  assert.deepEqual(parseRewriteRequest(msgs[1].content), { turns: c.turns, followUp: c.followUp });
  assert.equal(parseRewriteRequest('no transcript here'), null);
  assert.equal(naiveHistoryQuery(c.turns, c.followUp), `${c.turns[0].content} ${c.followUp}`);
  assert.deepEqual(expandQuery('What do engineers earn?', SYNONYMS), { query: 'What do engineers earn? engineer engineering salary pay', added: ['engineer', 'engineering', 'salary', 'pay'] });
  assert.deepEqual(expandQuery('Can I work from home?', {}), { query: 'Can I work from home?', added: [] });
  const fused = multiQuerySearch(['a', 'b'], (q) => (q === 'a' ? ['x', 'y'] : ['y', 'z']));
  assert.deepEqual(fused.map((f) => f.id), ['y', 'x', 'z']);
  close(fused[0].score, 1 / 62 + 1 / 61);
  assert.throws(() => multiQuerySearch([], () => []), RangeError);
  for (const d of DECOMPOSITIONS) assert.ok(d.subQueries.length >= 2 && d.relevant.length === 2);
});

test('HyDE vector: draft-only and question+draft averages (hand-computed in 2D)', () => {
  const q = [1, 0];
  const d = [0, 1];
  const both = hydeVector(q, [d]);
  close(both[0], Math.SQRT1_2);
  close(both[1], Math.SQRT1_2);
  assert.deepEqual(hydeVector(q, [d], { mode: 'draft' }), [0, 1]);
  const three = hydeVector(q, [d, [0, 1]]);
  close(three[1] / three[0], 2); // (1, 2) / 3, normalised
  assert.throws(() => hydeVector(q, []), RangeError);
  assert.match(HYDE_INSTRUCTION, /short passage that answers the question/);
  assert.equal(Object.keys(HYDE_DRAFTS).length, JUDGMENTS.length);
  for (const j of JUDGMENTS) assert.ok(HYDE_DRAFTS[j.query], j.query);
});

test('approximate embedding: average of word vectors, available even for precomputed text', async () => {
  const store = await loadAcmeEmbeddings();
  const q = 'What do engineers earn?';
  assert.equal(store.embed(q).source, 'precomputed');
  const a = store.embedApproximate(q);
  assert.equal(a.source, 'approximate');
  const expected = normalize(mean(a.usedWords.map((w) => store.get(`vocab-${w}`).vector)));
  close(cosineSimilarity(a.vector, expected), 1, 1e-9);
  assert.ok(cosineSimilarity(a.vector, store.embed(q).vector) < 0.99);
  assert.throws(() => store.embedApproximate('zzzz qqqq'), RangeError);
});

test('contextual retrieval helpers: Anthropic prompt wording, simulated context, indexed text', () => {
  const p = situatePrompt('DOC', 'CHUNK');
  assert.ok(p.startsWith('<document>\nDOC\n</document>'));
  assert.match(p, /<chunk>\nCHUNK\n<\/chunk>/);
  assert.match(p, /Answer only with the succinct context and nothing else\.$/);
  const chunk = { docTitle: 'Acme City 3 Owner’s Manual', heading: 'Folding the bike', page: 4, text: 'Folded, it weighs 17 kg.' };
  assert.equal(situateChunk(chunk), 'This chunk is from "Acme City 3 Owner’s Manual", section "Folding the bike" (page 4).');
  assert.equal(contextualText(chunk, 'Ctx.'), 'Ctx. Folded, it weighs 17 kg.');
  assert.equal(contextualText(chunk, null), chunk.text);
});

test('parent lookup keeps the best position of each parent and drops repeats', () => {
  const out = parentsOf([{ id: 'a#2' }, { id: 'b#1' }, { id: 'a#1' }, { id: 'c#3' }]);
  assert.deepEqual(out, [{ id: 'a', children: ['a#2', 'a#1'], bestRank: 1 }, { id: 'b', children: ['b#1'], bestRank: 2 }, { id: 'c', children: ['c#3'], bestRank: 4 }]);
  assert.equal(parentsOf([{ id: 'a#1' }, { id: 'b#1' }], 1).length, 1);
  assert.ok(containsFact(['Weighs 17 KG folded'], '17 kg'));
  assert.ok(!containsFact(['nothing'], '17 kg'));
});

test('Module 8 toolkit: indexes, search, parents, tokens and the evaluation helper', async () => {
  const d = await loadBetterRetrieval();
  assert.equal(d.chunks.length, 92);
  assert.equal(d.indexText(d.chunkById.get('city-folding#2'), 'heading'), 'Folding the bike. Folded, it measures 80 × 40 × 70 cm and weighs 17 kg including the battery.');
  assert.equal(d.searchChunks('How much does the City 3 weigh when folded?', { index: 'context', k: 1 })[0].id, 'city-folding#2');
  assert.equal(d.searchChunks('How often are API keys rotated?', { method: 'vector', k: 1 })[0].id, 'security-secrets#2');
  assert.deepEqual(d.searchChunks('zzzz', { method: 'vector' }), []);
  assert.equal(d.parentSearch('What should I do when my bike shows error E1042?', { parents: 1 })[0].id, 'ticket-4471');
  assert.equal(d.tokens(['hello world', 'hello']), 3);
  const ev = evaluateRuns([{ query: 'a', relevant: ['x'] }, { query: 'b', relevant: ['y'] }], (q) => (q === 'a' ? ['x'] : ['z', 'y']), 1);
  assert.deepEqual([ev.recall, ev.mrr, ev.hits, ev.rr, ev.top], [0.5, 0.75, 1, [1, 0.5], ['x', 'z']]);
});

test('Module 8 retrieval traces are well formed and end on their results', async () => {
  const d = await loadBetterRetrieval();
  const c = CONVERSATIONS[2];
  const search = (q) => d.s.keyword(q, 5);
  const t1 = traceQueryRewrite({ turns: c.turns, followUp: c.followUp, naive: naiveHistoryQuery(c.turns, c.followUp), rewrite: c.rewrite, search, label: d.s.label, relevant: c.relevant });
  const j = JUDGMENTS[8];
  const t2 = traceHyde({ query: j.query, draft: HYDE_DRAFTS[j.query], search, combined: search(`${j.query} ${HYDE_DRAFTS[j.query]}`), combinedTitle: 'both', method: 'BM25', label: d.s.label, relevant: j.relevant });
  const q = CHUNK_QUESTIONS[1];
  const t3 = traceContextual({ query: q.query, bare: d.searchChunks(q.query), withContext: d.searchChunks(q.query, { index: 'context' }), text: (id, i) => d.indexText(d.chunkById.get(id), i), relevant: q.relevant, method: 'BM25' });
  const q5 = CHUNK_QUESTIONS[4];
  const t4 = traceParentChild({ query: q5.query, children: d.searchChunks(q5.query, { k: 3 }), parents: d.parentSearch(q5.query, { parents: 3, pool: 3 }), childText: (id) => d.chunkById.get(id).text, parentText: (id) => d.s.byId.get(id).text, tokens: d.tokens, fact: q5.fact });
  for (const t of [t1, t2, t3, t4]) {
    assert.deepEqual(validateTrace(t.steps), []);
    const last = finalStep(t.steps).state.columns.at(-1);
    assert.deepEqual(last.rows.map((r) => r.id), t.result.map((r) => r.id));
  }
  assert.equal(t4.steps[0].metrics['fact in children'], 'no');
  assert.equal(finalStep(t4.steps).metrics['fact in parents'], 'yes');
});

test('document parsing: three readers measured against the truth', () => {
  const file = parsingReport(fileOrderText(PRICE_LIST_PAGES), PRICE_LIST_TRUTH);
  const rows = parsingReport(rowOrderText(PRICE_LIST_PAGES), PRICE_LIST_TRUTH);
  const parsed = parseLayout(PRICE_LIST_PAGES);
  const layout = parsingReport(parsed.text, PRICE_LIST_TRUTH);
  assert.deepEqual([file.sentencesIntact, file.rowsIntact, file.noiseLeft], [7, 0, 3]);
  assert.deepEqual([rows.sentencesIntact, rows.rowsIntact, rows.noiseLeft], [2, 4, 3]);
  assert.deepEqual([layout.sentencesIntact, layout.rowsIntact, layout.noiseLeft, layout.sentencesTotal, layout.rowsTotal], [8, 4, 0, 8, 4]);
  assert.deepEqual(file.brokenSentences, ['We confirm your appointment by SMS the day before.']);
  assert.ok(parsed.text.includes('| Brake pad replacement | 30 min | 1,500 |'));
  assert.ok(parsed.text.startsWith('# Service prices and booking'));
  assert.deepEqual(parsed.noise, ['Acme Cycles · Service Price List 2026', 'Page 1 of 2', 'Acme Cycles · Service Price List 2026', 'Page 2 of 2']);
});

test('document parsing helpers: rows, noise, tables, joined lines and hyphens', () => {
  const noise = findRepeatedNoise(PRICE_LIST_PAGES);
  assert.deepEqual([...noise].sort(), ['p1-footer', 'p1-header', 'p2-footer', 'p2-header']);
  assert.equal(findRepeatedNoise([PRICE_LIST_PAGES[0]]).size, 0);
  const tables = findTables(PRICE_LIST_PAGES[0].boxes.filter((b) => b.size === 10));
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].cells[2], ['Brake pad replacement', '30 min', '1,500']);
  assert.equal(tableToMarkdown([['a', 'b'], ['1', '2']]), '| a | b |\n| --- | --- |\n| 1 | 2 |');
  const line = (y, text) => ({ id: text, x: 0, y, w: 10, h: 12, size: 10, text });
  assert.deepEqual(joinLines([line(0, 'We confirm your appoint-'), line(14, 'ment by SMS.'), line(60, 'New paragraph.')]), ['We confirm your appointment by SMS.', 'New paragraph.']);
  assert.deepEqual(joinLines([line(0, 'Well-'), line(14, 'Known')]), ['Well- Known']);
  assert.equal(groupRows(PRICE_LIST_PAGES[0].boxes).find((r) => r.y === 104).boxes.length, 2);
});

test('document parsing trace: valid, and its last step shows the layout reader\u2019s text', () => {
  const t = traceParsing(PRICE_LIST_PAGES, PRICE_LIST_TRUTH, 1);
  assert.deepEqual(validateTrace(t.steps), []);
  assert.equal(t.steps.length, 5);
  assert.equal(finalStep(t.steps).state.text, parseLayout([PRICE_LIST_PAGES[0]]).text);
  assert.equal(finalStep(t.steps).metrics['sentences intact'], '8 of 8');
  assert.equal(t.result.text, parseLayout(PRICE_LIST_PAGES).text);
  assert.equal(t.steps[0].metrics['table rows intact'], '0 of 4');
});

test('citations: numbering, prompt block, parsing [n] formats', () => {
  const src = numberSources(['handbook-interns', 'faq-refunds'].map((id) => passages.find((p) => p.id === id)));
  assert.deepEqual(src.map((s) => [s.n, s.label]), [[1, 'Handbook, p. 14'], [2, 'Customer FAQ, p. 1']]);
  const block = sourcesBlock(src);
  assert.ok(block.startsWith('Sources:\n[1] (Handbook, p. 14) Interns get 12 days'));
  assert.deepEqual(parseSourcesBlock(`${block}\n\nQuestion: x`).map((s) => s.n), [1, 2]);
  assert.deepEqual(parseCitedAnswer('A is true [1]. B too [1, 2]. C [2][3]! D has none.'), [
    { sentence: 'A is true.', cites: [1] },
    { sentence: 'B too.', cites: [1, 2] },
    { sentence: 'C!', cites: [2, 3] },
    { sentence: 'D has none.', cites: [] },
  ]);
  assert.deepEqual(numbersIn('From ₹1,200 to 4.5 bar, 2-year'), ['1,200', '4.5', '2']);
});

test('citations: overlap and quote checks, invalid and uncited sentences, labels', () => {
  const e = CITATION_EXAMPLES[0];
  const src = numberSources(e.sourceIds.map((id) => passages.find((p) => p.id === id)));
  const overlap = verifyCitations(e.careless, src);
  assert.deepEqual(overlap.sentences.map((s) => s.status), ['supported', 'supported', 'invalid', 'uncited']);
  const quote = verifyCitations(e.careless, src, { mode: 'quote' });
  assert.deepEqual(quote.sentences.map((s) => s.status), ['unsupported', 'supported', 'invalid', 'uncited']);
  assert.equal(supports('Interns get 12 days.', src[2].text).supported, true);
  assert.equal(supports('Interns get 14 days.', src[2].text).numbersFound, false);
  assert.equal(quotes('interns are NOT eligible for leave carry over', src[2].text).supported, true);
  const model = draftCitedAnswer(e.question, src);
  assert.equal(verifyCitations(model, src).ok, true);
  assert.equal(renderCitations('X [3]. Y [9].', src), 'X [Handbook, p. 14]. Y [9].');
  assert.equal(draftCitedAnswer('zebra giraffe', src), 'The sources do not contain the answer to this question.');
});

test('citations trace is well formed and ends with the verification result', () => {
  const e = CITATION_EXAMPLES[1];
  const src = numberSources(e.sourceIds.map((id) => passages.find((p) => p.id === id)));
  const t = traceCitations({ question: e.question, sources: src, answer: e.careless });
  assert.deepEqual(validateTrace(t.steps), []);
  assert.deepEqual(finalStep(t.steps).state.sentences.map((s) => s.status), t.result.sentences.map((s) => s.status));
  assert.equal(finalStep(t.steps).metrics['answer passes'], t.result.ok ? 'yes' : 'no');
});

test('Mock LLM: rewrite, HyDE, situate and cited-answer scenarios are deterministic', async () => {
  const c = CONVERSATIONS[2];
  const r1 = await llm.chat({ messages: rewriteMessages(c.turns, c.followUp) });
  assert.equal(r1.scenario, 'rewrite-query');
  assert.equal(r1.content, c.rewrite);
  const r2 = await llm.chat({ messages: rewriteMessages([{ role: 'user', content: 'Does the City 3 have lights?' }], 'Do they turn on by themselves?') });
  assert.equal(r2.content, 'city 3 lights Do they turn on by themselves?');
  const r3 = await llm.chat({ messages: [{ role: 'system', content: HYDE_INSTRUCTION }, { role: 'user', content: 'What do engineers earn?' }] });
  assert.equal(r3.scenario, 'hyde-draft');
  assert.equal(r3.content, HYDE_DRAFTS['What do engineers earn?']);
  const r4 = await llm.chat({ messages: [{ role: 'system', content: HYDE_INSTRUCTION }, { role: 'user', content: 'Is the shop open on Sunday?' }] });
  assert.match(r4.content, /^Is the shop open on Sunday: /);
  const r5 = await llm.chat({ messages: [{ role: 'user', content: situatePrompt(documentAsText('city-3-manual'), 'Folded, it measures 80 × 40 × 70 cm and weighs 17 kg including the battery.') }] });
  assert.equal(r5.scenario, 'situate-chunk');
  assert.equal(r5.content, 'This chunk is from "Acme City 3 Owner’s Manual", section "Folding the bike" (page 4).');
  const r6 = await llm.chat({ messages: [{ role: 'user', content: situatePrompt('# Some other file\nText.', 'Not in the corpus.') }] });
  assert.equal(r6.content, 'This chunk is from "Some other file".');
  const e = CITATION_EXAMPLES[0];
  const src = numberSources(e.sourceIds.map((id) => passages.find((p) => p.id === id)));
  const msgs = [{ role: 'system', content: CITE_INSTRUCTION }, { role: 'user', content: `${sourcesBlock(src)}\n\nQuestion: ${e.question}` }];
  const r7 = await llm.chat({ messages: msgs });
  assert.equal(r7.scenario, 'cited-answer');
  assert.equal(r7.content, draftCitedAnswer(e.question, src));
  assert.deepEqual(await llm.chat({ messages: msgs }), r7);
  // the older grounded-answer scenario is unchanged
  const r8 = await llm.chat({ messages: [{ role: 'user', content: 'Context:\n[handbook-interns] Interns get 12 days of paid leave.\nQuestion: How many days do interns get?' }] });
  assert.equal(r8.scenario, 'grounded-answer');
});
