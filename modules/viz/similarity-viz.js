// Cosine similarity visualization + vector database visualization.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce, nextId } from '../form.js';
import { traceCosine } from '../../engine/cosine-trace.js';
import { traceVectorSearch } from '../../engine/search/vector-trace.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { PRESET_QUERIES } from '../../data/embeddings/items.js';
import { allPassages } from '../../data/acme/corpus.js';
import { renderCosine, renderVectorSearch } from '../../visualizations/vector-search.js';

export const COSINE_CODE = ['const a = [3, 4], b = [4, 3];', 'const products = a.map((x, i) => x * b[i]);', 'const dot = sum(products);', 'const la = Math.hypot(...a), lb = Math.hypot(...b);', 'const cosine = dot / (la * lb);'];
export const VDB_CODE = ['store.add({ id, vector, metadata });', 'const pool = store.items.filter(matchesFilter);', 'const scores = pool.map((x) => cosine(query, x.vector));', 'scores.sort(byScoreDescending);', 'return scores.slice(0, k);'];

/** Parse "1, 2, 3" → numbers. */
export function parseVector(text) {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) return { error: 'Enter some numbers, e.g. 3, 4.' };
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return { error: 'Only numbers separated by commas, please.' };
  return { vector: nums };
}

export function mountCosineViz(container) {
  const a = field('Vector a', h('input', { type: 'text', value: '3, 4' }), { hint: '2 to 8 numbers separated by commas.' });
  const b = field('Vector b', h('input', { type: 'text', value: '4, 3' }));
  const presets = h(
    'div',
    { class: 'chip-row', attrs: { role: 'group', 'aria-label': 'Example vector pairs' } },
    [
      ['Similar', '3, 4', '4, 3'],
      ['Same direction, different length', '1, 2', '10, 20'],
      ['Right angle', '1, 0', '0, 1'],
      ['Opposite', '1, 1', '-1, -1'],
    ].map(([label, x, y]) => h('button', { type: 'button', class: 'chip', onClick: () => { a.input.value = x; b.input.value = y; update(); } }, label)),
  );
  const player = createPlayer({ title: 'Cosine similarity, step by step', render: renderCosine, codeLines: COSINE_CODE, label: null, legend: ['selected'] });
  function update() {
    const pa = parseVector(a.input.value);
    const pb = parseVector(b.input.value);
    a.setError(pa.error ?? null);
    b.setError(pb.error ?? null);
    if (pa.error || pb.error) return;
    try {
      player.setTrace(traceCosine(pa.vector, pb.vector).steps, { startAt: player.index || 0 });
      a.setError(null);
    } catch (e) {
      b.setError(e.message);
    }
  }
  [a.input, b.input].forEach((i) => i.addEventListener('input', debounce(update, 200)));
  replaceChildren(container, h('p', { class: 'viz-intro' }, 'Cosine similarity compares direction, not size. Try the examples: the same direction at ten times the length still scores 1.'), presets, h('div', { class: 'viz-controls viz-controls-2' }, a.element, b.element), player.element);
  update();
  return { destroy: player.destroy };
}

export async function mountVectorDbViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading precomputed embeddings…'));
  const store = await loadAcmeEmbeddings();
  const meta = new Map(allPassages().map((p) => [p.id, p]));
  const items = store.entries.filter((e) => e.kind === 'passage').map((e) => ({ id: e.id, vector: Array.from(e.vector), metadata: { heading: meta.get(e.id).heading, department: meta.get(e.id).department, type: meta.get(e.id).type, year: meta.get(e.id).year } }));
  const listId = nextId('q');
  const query = field('Query', h('input', { type: 'text', value: PRESET_QUERIES[0], attrs: { list: listId } }));
  const dl = h('datalist', { id: listId }, PRESET_QUERIES.map((q) => h('option', { value: q })));
  const filterSel = field('Metadata filter', h('select', {}, [['', 'none'], ['department:HR', 'department = HR'], ['department:Support', 'department = Support'], ['department:Product', 'department = Product'], ['type:manual', 'type = manual'], ['type:ticket', 'type = ticket']].map(([v, l]) => h('option', { value: v }, l))));
  const k = field('Return (k)', h('select', {}, [1, 3, 5].map((n) => h('option', { value: String(n), selected: n === 3 }, String(n)))));
  const player = createPlayer({ title: 'Searching a vector database', render: renderVectorSearch, codeLines: VDB_CODE, label: 'precomputed', legend: ['selected'] });
  function update() {
    try {
      const q = store.embed(query.input.value);
      const [fieldName, value] = filterSel.input.value ? filterSel.input.value.split(':') : [null, null];
      const filter = fieldName ? { field: fieldName, value } : null;
      query.setError(null);
      player.setTrace(traceVectorSearch({ items, queryVector: q.vector, k: Number(k.input.value), filter, queryLabel: query.input.value }).steps, { startAt: player.index || 0 });
    } catch (e) {
      query.setError(e.message);
    }
  }
  query.input.addEventListener('input', debounce(update, 250));
  filterSel.input.addEventListener('change', update);
  k.input.addEventListener('change', update);
  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'A vector database stores items with their vectors and metadata, and answers "which items are closest in meaning to this query?" — optionally restricted by a metadata filter. This one compares against every item; real ones use an index to avoid that.'),
    h('div', { class: 'viz-controls' }, query.element, filterSel.element, k.element, dl),
    player.element,
    h('p', { class: 'field-hint' }, `Embeddings: ${store.meta.model}, precomputed. Free-text queries use an approximate vector.`),
  );
  update();
  return { destroy: player.destroy };
}
