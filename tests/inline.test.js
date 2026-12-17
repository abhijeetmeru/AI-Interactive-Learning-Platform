import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, isSafeHref, lessonIdFromHref } from '../modules/lesson/inline.js';
import { LESSON_LOADERS, loadLesson } from '../data/lessons/index.js';

test('parses bold, italic, code, terms and links', () => {
  assert.deepEqual(parseInline('a **b** c'), [{ t: 'text', v: 'a ' }, { t: 'b', children: [{ t: 'text', v: 'b' }] }, { t: 'text', v: ' c' }]);
  assert.deepEqual(parseInline('*x*'), [{ t: 'i', v: 'x' }]);
  assert.deepEqual(parseInline('`a*b`'), [{ t: 'code', v: 'a*b' }]);
  assert.deepEqual(parseInline('[[vector]]'), [{ t: 'term', term: 'vector', v: 'vector' }]);
  assert.deepEqual(parseInline('[[vector|vectors]]'), [{ t: 'term', term: 'vector', v: 'vectors' }]);
  assert.deepEqual(parseInline('[BM25](#/lesson/bm25)'), [{ t: 'link', v: 'BM25', href: '#/lesson/bm25' }]);
});

test('bold can contain terms and links', () => {
  const [b] = parseInline('**Step 4, [[mean pooling]]**');
  assert.equal(b.t, 'b');
  assert.deepEqual(b.children[1], { t: 'term', term: 'mean pooling', v: 'mean pooling' });
});

test('maths with asterisks is not mistaken for italics', () => {
  assert.deepEqual(parseInline('2 * 3 * 4'), [{ t: 'text', v: '2 * 3 * 4' }]);
  assert.deepEqual(parseInline('a*b*c'), [{ t: 'text', v: 'a*b*c' }]);
});

test('unsafe links are left as plain text', () => {
  assert.equal(isSafeHref('javascript:alert(1)'), false);
  assert.equal(isSafeHref('http://example.com'), false);
  assert.equal(isSafeHref('https://example.com/x'), true);
  assert.deepEqual(parseInline('[x](javascript:alert(1))').every((n) => n.t === 'text'), true);
  assert.equal(lessonIdFromHref('#/lesson/hybrid-search'), 'hybrid-search');
});

/** Every string in a lesson, with its path. */
function* strings(value, path = '') {
  if (typeof value === 'string') yield [path, value];
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* strings(v, `${path}[${i}]`);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) if (!['code', 'starter', 'checkCode', 'formula'].includes(k)) yield* strings(v, `${path}.${k}`);
}

function plainText(nodes) {
  return nodes.map((n) => (n.t === 'b' ? plainText(n.children) : n.t === 'text' ? n.v : '')).join('');
}

for (const id of Object.keys(LESSON_LOADERS)) {
  test(`lesson "${id}": no unparsed markup left in any text`, async () => {
    const lesson = await loadLesson(id);
    for (const [path, s] of strings(lesson)) {
      const text = plainText(parseInline(s));
      assert.doesNotMatch(text, /\[\[|\]\]|\*\*|\]\(#|\]\(https/, `${id}${path}: "${s.slice(0, 80)}"`);
    }
  });

  test(`lesson "${id}": key-term definitions are plain text (shown without markup)`, async () => {
    const lesson = await loadLesson(id);
    for (const t of lesson.keyTerms) assert.ok(parseInline(t.definition).every((n) => n.t === 'text'), `definition of "${t.term}" contains markup`);
  });

  test(`lesson "${id}": every [[term]] has a key-term definition`, async () => {
    const lesson = await loadLesson(id);
    const defined = new Set(lesson.keyTerms.map((t) => t.term.toLowerCase()));
    const walk = (nodes) => nodes.flatMap((n) => (n.t === 'term' ? [n.term.toLowerCase()] : n.t === 'b' ? walk(n.children) : []));
    for (const [path, s] of strings(lesson)) for (const term of walk(parseInline(s))) assert.ok(defined.has(term), `${id}${path}: term "${term}" has no definition`);
  });
}
