// Milestone 8 reference content: glossary, comparisons, decision guides and
// Revision Mode data. Content may state no number that the engine does not
// compute, every lesson link must resolve, and every path through a guide must
// end in a recommendation.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLOSSARY } from '../data/glossary.js';
import { buildGlossary, glossaryModuleSource, searchGlossary, termKey, termLetter, lettersIn } from '../engine/glossary.js';
import { loadAllLessons } from '../scripts/build-glossary.mjs';
import { COMPARISONS, getComparison } from '../data/comparisons.js';
import { GUIDES, getGuide } from '../data/guides.js';
import { FORMULAS } from '../data/revision/formulas.js';
import { CHEAT_SHEETS, SECURITY_CHECKLIST, INTERVIEW_QUESTIONS } from '../data/revision/sheets.js';
import { validateComparison, strayNumbers, allStrings, lessonLinks, termRefs } from '../engine/reference-content.js';
import { validateGuide, allPaths, walkGuide } from '../engine/decision-tree.js';
import { validateLesson, BLOCK_FIELDS } from '../engine/lesson-schema.js';
import { isBuilt } from '../data/lessons/index.js';
import { TRACKS } from '../data/tracks.js';

const lessons = await loadAllLessons();
const keys = new Set(GLOSSARY.map((e) => e.key));
const trackIds = new Set(TRACKS.map((t) => t.id));

// ---------- Glossary ----------
test('data/glossary.js is up to date with the lessons (run node scripts/build-glossary.mjs)', () => {
  const fresh = glossaryModuleSource(buildGlossary(lessons));
  assert.equal(readFileSync(new URL('../data/glossary.js', import.meta.url), 'utf8'), fresh);
});

test('every key term of every lesson is in the glossary, linked to that lesson', () => {
  let terms = 0;
  for (const l of lessons) {
    for (const t of l.keyTerms) {
      terms += 1;
      const e = GLOSSARY.find((g) => g.key === termKey(t.term));
      assert.ok(e, `${l.id}: ${t.term}`);
      assert.ok(e.lessons.includes(l.id), `${t.term} lists ${l.id}`);
      assert.ok(e.definitions.some((d) => d.definition === t.definition.trim()), `${t.term}: ${l.id}'s wording is kept`);
    }
  }
  assert.ok(GLOSSARY.length <= terms);
  assert.ok(GLOSSARY.length > 500, `${GLOSSARY.length} entries`);
});

test('glossary entries: introduced by the first lesson in curriculum order, sorted, valid tracks and letters', () => {
  const order = new Map(lessons.map((l, i) => [l.id, i]));
  for (const e of GLOSSARY) {
    assert.ok(trackIds.has(e.track), e.key);
    assert.equal(e.letter, termLetter(e.term));
    const idx = e.lessons.map((id) => order.get(id));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${e.key} lessons in course order`);
    assert.equal(e.definitions[0].lesson, e.lessons[0]);
    for (const id of e.lessons) assert.ok(isBuilt(id), id);
  }
  const sorted = [...GLOSSARY].sort((a, b) => a.key.localeCompare(b.key, 'en'));
  assert.deepEqual(GLOSSARY.map((e) => e.key), sorted.map((e) => e.key));
});

test('buildGlossary merges duplicates and keeps differing wordings (hand-made lessons)', () => {
  const g = buildGlossary([
    { id: 'a', track: 'rag', module: 1, keyTerms: [{ term: 'Chunk', definition: 'A piece of a document.' }, { term: 'BM25', definition: 'Keyword ranking.' }] },
    { id: 'b', track: 'llm', module: 2, keyTerms: [{ term: 'chunk', definition: 'A piece of a document.' }, { term: '429.', definition: 'Too many requests.' }] },
    { id: 'c', track: 'evals', module: 3, keyTerms: [{ term: 'chunk ', definition: 'A passage that is indexed.' }] },
  ]);
  assert.deepEqual(g.map((e) => e.key), ['429', 'bm25', 'chunk']);
  const chunk = g.find((e) => e.key === 'chunk');
  assert.deepEqual(chunk.lessons, ['a', 'b', 'c']);
  assert.equal(chunk.track, 'rag');
  assert.deepEqual(chunk.definitions.map((d) => d.lesson), ['a', 'c']);
  assert.equal(g[0].letter, '#');
});

test('searchGlossary: exact, then prefix, then word prefix, then definition; filters by track and letter', () => {
  const entries = buildGlossary([
    { id: 'x', track: 'rag', module: 1, keyTerms: [{ term: 'vector', definition: 'A list of numbers.' }, { term: 'vector database', definition: 'Stores embeddings.' }, { term: 'embedding vector', definition: 'Output of a model.' }, { term: 'cosine similarity', definition: 'Angle between two vector arrows.' }] },
    { id: 'y', track: 'llm', module: 2, keyTerms: [{ term: 'token', definition: 'A piece of text.' }] },
  ]);
  assert.deepEqual(searchGlossary(entries, { query: 'vector' }).map((e) => e.key), ['vector', 'vector database', 'embedding vector', 'cosine similarity']);
  assert.deepEqual(searchGlossary(entries, { query: 'Piece of' }).map((e) => e.key), ['token']);
  assert.deepEqual(searchGlossary(entries, { track: 'llm' }).map((e) => e.key), ['token']);
  assert.deepEqual(searchGlossary(entries, { letter: 'C' }).map((e) => e.key), ['cosine similarity']);
  assert.deepEqual(searchGlossary(entries, { query: 'zzz' }), []);
  assert.deepEqual(lettersIn(entries), ['C', 'E', 'T', 'V']);
});

// ---------- Comparisons ----------
test('comparisons are valid and link only to built lessons', () => {
  assert.ok(COMPARISONS.length >= 10);
  assert.equal(new Set(COMPARISONS.map((c) => c.id)).size, COMPARISONS.length);
  for (const c of COMPARISONS) {
    assert.deepEqual(validateComparison(c, { lessonExists: isBuilt }), [], c.id);
    assert.ok(trackIds.has(c.track), c.id);
    assert.equal(getComparison(c.id), c);
  }
  assert.equal(getComparison('nope'), null);
});

test('validateComparison catches the mistakes it exists for', () => {
  const bad = { id: 'x', title: 'T', summary: 'S', track: 'rag', confusion: 'C', columns: [{ name: 'A', lesson: 'bm25' }, { name: 'B', lesson: 'missing' }], rows: [{ aspect: 'a', cells: ['1'] }], chooseWhen: ['only one'] };
  const errors = validateComparison(bad, { lessonExists: isBuilt }).join('\n');
  assert.match(errors, /missing lesson "missing"/);
  assert.match(errors, /at least three rows/);
  assert.match(errors, /needs 2 cells/);
  assert.match(errors, /one entry per column/);
});

// ---------- Decision guides ----------
test('every decision guide is valid, every path ends in a recommendation, every result is reachable', () => {
  assert.ok(GUIDES.length >= 6);
  for (const g of GUIDES) {
    assert.deepEqual(validateGuide(g, { lessonExists: isBuilt }), [], g.id);
    assert.ok(trackIds.has(g.track));
    const paths = allPaths(g);
    const results = Object.entries(g.nodes).filter(([, n]) => n.type === 'result').map(([id]) => id);
    assert.deepEqual(new Set(paths.map((p) => p.result)), new Set(results), `${g.id}: all results reachable`);
    for (const p of paths) {
      const w = walkGuide(g, p.answers);
      assert.equal(w.done, true);
      assert.equal(w.id, p.result);
    }
    assert.equal(getGuide(g.id), g);
  }
});

test('validateGuide rejects cycles, dead ends, unreachable nodes and missing lessons', () => {
  const base = (nodes) => ({ id: 't', title: 'T', summary: 'S', track: 'rag', start: 'a', nodes });
  const res = { type: 'result', title: 'R', text: 'x', why: ['y'], lessons: ['bm25'] };
  assert.match(validateGuide(base({ a: { type: 'question', text: 'Q', options: [{ label: '1', next: 'b' }, { label: '2', next: 'r' }] }, b: { type: 'question', text: 'Q2', options: [{ label: '1', next: 'a' }, { label: '2', next: 'r' }] }, r: res })).join(), /cycle/);
  assert.match(validateGuide(base({ a: { type: 'question', text: 'Q', options: [{ label: '1', next: 'zz' }, { label: '2', next: 'r' }] }, r: res })).join(), /missing node "zz"/);
  assert.match(validateGuide(base({ a: { type: 'question', text: 'Q', options: [{ label: '1', next: 'r' }, { label: '2', next: 'r' }] }, r: res, lost: res })).join(), /"lost" cannot be reached/);
  assert.match(validateGuide(base({ a: { type: 'question', text: 'Q', options: [{ label: '1', next: 'r' }, { label: '2', next: 'r' }] }, r: { ...res, lessons: ['no-such'] } }), { lessonExists: isBuilt }).join(), /lesson "no-such"/);
  assert.match(validateGuide(base({ a: { type: 'question', text: 'Q', options: [{ label: '1', next: 'r' }] }, r: res })).join(), /at least two options/);
});

test('walkGuide ignores answers that are out of range or past a result', () => {
  const g = GUIDES[0];
  assert.equal(walkGuide(g, []).id, g.start);
  assert.equal(walkGuide(g, [99]).steps.length, 0);
  const p = allPaths(g)[0];
  const w = walkGuide(g, [...p.answers, 0, 1]);
  assert.equal(w.id, p.result);
  assert.equal(w.steps.length, p.answers.length);
});

// ---------- Revision content ----------
test('every formula example equals the engine value', () => {
  assert.equal(new Set(FORMULAS.map((f) => f.id)).size, FORMULAS.length);
  for (const f of FORMULAS) {
    const v = f.compute();
    assert.ok(Math.abs(v - f.expected) <= f.tolerance, `${f.id}: ${v} vs ${f.expected}`);
    assert.equal(typeof f.format(v), 'string');
    assert.ok(isBuilt(f.lesson), f.lesson);
    assert.ok(trackIds.has(f.track));
  }
});

test('formula examples were also worked out by hand', () => {
  const get = (id) => FORMULAS.find((f) => f.id === id).compute();
  // nDCG: DCG = 7/log2(3) + 3/log2(4); ideal = 7 + 3/log2(3).
  assert.ok(Math.abs(get('ndcg') - (7 / Math.log2(3) + 1.5) / (7 + 3 / Math.log2(3))) < 1e-12);
  // Cohen's kappa: pₒ = 5/6, pₑ = (4/6)(3/6) + (2/6)(3/6) = 1/2.
  assert.ok(Math.abs(get('kappa') - (5 / 6 - 0.5) / 0.5) < 1e-12);
  // pass@3 with 7 of 10: 1 − C(3,3)/C(10,3) = 1 − 1/120.
  assert.ok(Math.abs(get('pass-at-k-any') - (1 - 1 / 120)) < 1e-12);
  // KV cache: 2 × 16 × 8 × 64 × 2.
  assert.equal(get('kv-cache-memory'), 2 * 16 * 8 * 64 * 2);
});

test('cheat sheets use valid blocks, and every lesson they name exists', () => {
  for (const s of CHEAT_SHEETS) {
    for (const b of s.blocks) {
      assert.ok(BLOCK_FIELDS[b.type], `${s.id}: block type ${b.type}`);
      for (const f of BLOCK_FIELDS[b.type]) assert.notEqual(b[f], undefined, `${s.id}: ${b.type}.${f}`);
      if (b.type === 'table') for (const r of b.rows) assert.equal(r.length, b.head.length);
    }
    for (const l of s.lessons) assert.ok(isBuilt(l), l);
  }
});

test('security checklist and interview questions: unique ids, real lessons', () => {
  const ids = SECURITY_CHECKLIST.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const g of SECURITY_CHECKLIST) for (const i of g.items) assert.ok(isBuilt(i.lesson), i.lesson);
  assert.equal(new Set(INTERVIEW_QUESTIONS.map((q) => q.id)).size, INTERVIEW_QUESTIONS.length);
  for (const q of INTERVIEW_QUESTIONS) {
    assert.ok(isBuilt(q.lesson), q.lesson);
    assert.ok(trackIds.has(q.track));
  }
  assert.ok(INTERVIEW_QUESTIONS.length >= 30);
  for (const t of TRACKS) assert.ok(INTERVIEW_QUESTIONS.some((q) => q.track === t.id), `interview questions for ${t.id}`);
});

// ---------- Rules for all reference text ----------
const REFERENCE = { comparisons: COMPARISONS, guides: GUIDES, cheatSheets: CHEAT_SHEETS, checklist: SECURITY_CHECKLIST, interview: INTERVIEW_QUESTIONS };

test('reference text states no numbers (the lessons hold the measured ones)', () => {
  for (const [name, data] of Object.entries(REFERENCE)) {
    for (const s of allStrings(data)) assert.deepEqual(strayNumbers(s), [], `${name}: "${s.slice(0, 90)}"`);
  }
  assert.deepEqual(strayNumbers('p95 and A2A and the OWASP Top 10, BM25'), []);
  assert.deepEqual(strayNumbers('it saved 42% in 3 runs'), ['42', '3']);
});

test('reference text: every inline lesson link resolves and every [[term]] is in the glossary', () => {
  for (const data of [...Object.values(REFERENCE), FORMULAS]) {
    for (const s of allStrings(data)) {
      for (const id of lessonLinks(s)) assert.ok(isBuilt(id), `link to ${id}`);
      for (const t of termRefs(s)) assert.ok(keys.has(termKey(t)), `[[${t}]] is in the glossary`);
    }
  }
});

test('validateLesson still accepts the lessons (Milestone 8 changed no lesson)', async () => {
  const { getEntry } = await import('../data/curriculum.js');
  for (const l of lessons.slice(0, 5)) assert.deepEqual(validateLesson(l, getEntry(l.id)), []);
});
