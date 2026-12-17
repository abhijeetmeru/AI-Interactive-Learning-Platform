import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBM25, tokenizeForSearch } from '../../engine/search/bm25.js';
import { createVectorStore } from '../../engine/search/vector-store.js';
import { recallAtK, precisionAtK, reciprocalRank, meanReciprocalRank, ndcgAtK } from '../../engine/evals/retrieval-metrics.js';
import { chunkFixed, chunkSentences, chunkHeadings, traceChunking } from '../../engine/chunking.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { documentAsText, ACME_DOCUMENTS, allPassages } from '../../data/acme/corpus.js';

const close = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('search tokenizer keeps codes like E1042 whole', () => {
  assert.deepEqual(tokenizeForSearch('Error E1042: battery!'), ['error', 'e1042', 'battery']);
});

test('BM25 matches a hand-computed score', () => {
  const bm = createBM25([
    { id: 'd1', text: 'error E1042 battery' },
    { id: 'd2', text: 'battery care battery' },
    { id: 'd3', text: 'brakes squeal' },
  ]);
  // N=3, n(e1042)=1 → IDF = ln(2.5/1.5 + 1) = 0.98083; avgdl = 8/3
  close(bm.idf('e1042'), Math.log(2.5 / 1.5 + 1));
  // tf=1, |d1|=3 → 0.98083·2.2 / (1 + 1.2·(0.25 + 0.75·3/(8/3))) = 0.93312
  close(bm.explain('e1042', 0).score, 0.93312);
  assert.deepEqual(bm.search('E1042').map((r) => r.id), ['d1']);
  // rare words weigh more than common ones
  assert.ok(bm.idf('e1042') > bm.idf('battery'));
});

test('BM25 on the Acme corpus finds both passages mentioning E1042', () => {
  const bm = createBM25(allPassages());
  // The short support ticket outranks the manual: it contains both query words and is shorter.
  assert.deepEqual(bm.search('error E1042', 2).map((r) => r.id).sort(), ['ticket-4471', 'trail-error-codes']);
});

test('vector store returns nearest by cosine and applies metadata filters', () => {
  const vs = createVectorStore();
  vs.add({ id: 'a', vector: [1, 0], metadata: { dept: 'HR' } });
  vs.add({ id: 'b', vector: [0.8, 0.6], metadata: { dept: 'IT' } });
  vs.add({ id: 'c', vector: [0, 1], metadata: { dept: 'HR' } });
  assert.deepEqual(vs.search([1, 0.1], { k: 2 }).map((r) => r.id), ['a', 'b']);
  assert.deepEqual(vs.search([1, 0.1], { k: 2, filter: (m) => m.dept === 'HR' }).map((r) => r.id), ['a', 'c']);
  assert.throws(() => vs.add({ id: 'd', vector: [1, 2, 3] }), RangeError);
  assert.throws(() => vs.add({ id: 'a', vector: [1, 1] }));
});

test('Recall@5: 3 relevant, 2 in the top 5 → 2/3', () => {
  close(recallAtK(['a', 'x', 'b', 'y', 'z', 'c'], ['a', 'b', 'c'], 5), 2 / 3);
  close(precisionAtK(['a', 'x', 'b', 'y', 'z'], ['a', 'b', 'c'], 5), 2 / 5);
});

test('reciprocal rank and MRR', () => {
  assert.equal(reciprocalRank(['x', 'a'], ['a']), 0.5);
  assert.equal(reciprocalRank(['x', 'y'], ['a']), 0);
  close(meanReciprocalRank([{ results: ['a'], relevant: ['a'] }, { results: ['x', 'a'], relevant: ['a'] }, { results: ['x'], relevant: ['a'] }]), 0.5);
});

test('nDCG rewards putting the most relevant result first', () => {
  // results [b, a] with grades a=3, b=1: DCG = 1/1 + 7/log2(3) = 5.4165; ideal = 7 + 1/log2(3) = 7.6309
  close(ndcgAtK(['b', 'a'], { a: 3, b: 1 }, 2), 0.70981);
  close(ndcgAtK(['a', 'b'], { a: 3, b: 1 }, 2), 1);
});

test('fixed-size chunking with overlap', () => {
  const chunks = chunkFixed('a b c d e f g h i j', { size: 4, overlap: 1 });
  assert.deepEqual(chunks.map((c) => c.text), ['a b c d', 'd e f g', 'g h i j']);
  assert.equal(chunks[0].overlapStart, null);
  assert.equal(chunks[1].overlapStart, chunks[0].end);
  assert.deepEqual(chunkFixed('a b c d e', { size: 2 }).map((c) => c.text), ['a b', 'c d', 'e']);
  assert.throws(() => chunkFixed('a b', { size: 3, overlap: 3 }), RangeError);
});

test('sentence chunking keeps sentences whole', () => {
  const chunks = chunkSentences('One two. Three four five. Six.', { maxWords: 5 });
  assert.deepEqual(chunks.map((c) => c.text), ['One two. Three four five.', 'Six.']);
  const overlapping = chunkSentences('A b. C d. E f.', { maxWords: 4, overlapSentences: 1 });
  assert.deepEqual(overlapping.map((c) => c.text), ['A b. C d.', 'C d. E f.']);
  assert.equal(overlapping[1].overlapStart, overlapping[0].end);
  // decimals and e-mail-like dots are not sentence ends
  assert.equal(chunkSentences('Inflate to 3.5 bar. Email a@b.example now.', { maxWords: 4 }).length, 2);
});

test('heading chunking makes one chunk per section', () => {
  const chunks = chunkHeadings('# Title\n\n## A\nx y\n\n## B\nz');
  assert.deepEqual(chunks.map((c) => c.heading), ['A', 'B']);
  assert.equal(chunks[0].text, '## A\nx y');
  const handbook = chunkHeadings(documentAsText('handbook'));
  assert.equal(handbook.length, ACME_DOCUMENTS.find((d) => d.id === 'handbook').sections.length);
});

test('chunk offsets always point at the chunk text', () => {
  const text = documentAsText('trail-500-manual');
  for (const chunks of [chunkFixed(text, { size: 40, overlap: 8 }), chunkSentences(text, { maxWords: 50 }), chunkHeadings(text)]) {
    for (const c of chunks) assert.equal(text.slice(c.start, c.end), c.text);
  }
});

test('chunking traces are valid and end with the full chunk list', () => {
  const text = documentAsText('handbook');
  for (const opts of [{ strategy: 'fixed', size: 60, overlap: 10 }, { strategy: 'sentence', maxWords: 60 }, { strategy: 'heading' }]) {
    const { steps, chunks } = traceChunking(text, opts);
    assert.deepEqual(validateTrace(steps), []);
    assert.deepEqual(finalStep(steps).state.chunks, chunks);
  }
  assert.throws(() => traceChunking('   ', { strategy: 'heading' }), RangeError);
});
