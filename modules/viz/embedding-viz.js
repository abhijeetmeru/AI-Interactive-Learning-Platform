// Embedding space visualization: Acme passages as points (2D PCA view of
// 384-dimension embeddings); type a query and step through nearest-neighbour search.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce, nextId } from '../form.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { traceNearest } from '../../engine/embeddings/trace.js';
import { fitPCA } from '../../engine/math/pca.js';
import { allPassages } from '../../data/acme/corpus.js';
import { PRESET_QUERIES, LESSON_WORDS } from '../../data/embeddings/items.js';
import { createEmbeddingRenderer, TYPE_STYLE } from '../../visualizations/embedding-space.js';

export const EMBEDDING_CODE = [
  'const passages = store.all(); // precomputed vectors, 384 numbers each',
  'const q = embed(query);',
  'const scores = passages.map((p) => cosine(q, p.vector));',
  'const ranked = sortDescending(scores);',
  'const results = ranked.slice(0, k);',
];

export async function mountEmbeddingViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading precomputed embeddings…'));
  const store = await loadAcmeEmbeddings();
  const meta = new Map(allPassages().map((p) => [p.id, p]));
  const passages = store.entries.filter((e) => e.kind === 'passage');
  const pca = fitPCA(passages.map((p) => p.vector));
  const points = passages.map((p) => {
    const [x, y] = pca.project(p.vector);
    const m = meta.get(p.id);
    return { id: p.id, x, y, type: m.type, heading: m.heading, doc: m.docTitle };
  });

  const listId = nextId('queries');
  const query = field('Query', h('input', { type: 'text', value: PRESET_QUERIES[0], attrs: { list: listId }, spellcheck: false }), {
    hint: 'Pick a suggestion or type your own. Exact suggestions use the real model’s vector; other text is approximated from word vectors.',
  });
  const datalist = h('datalist', { id: listId }, [...PRESET_QUERIES, ...LESSON_WORDS].map((q) => h('option', { value: q })));
  const k = field('Results (k)', h('select', {}, [1, 2, 3, 4, 5].map((n) => h('option', { value: String(n), selected: n === 3 }, String(n)))));

  const tooltip = h('div', { class: 'embed-tooltip', hidden: true, attrs: { 'aria-hidden': 'true' } });
  let layout = null;
  const renderer = createEmbeddingRenderer({ points, project: pca.project, onLayout: (l) => (layout = l) });
  const player = createPlayer({ title: 'Nearest neighbours in embedding space', render: renderer, codeLines: EMBEDDING_CODE, label: 'precomputed', legend: ['selected'] });

  function update() {
    try {
      const { steps } = traceNearest(store, query.input.value, { k: Number(k.input.value) });
      query.setError(null);
      player.setTrace(steps, { startAt: player.index || 0 });
    } catch (e) {
      query.setError(e.message);
    }
  }
  query.input.addEventListener('input', debounce(update, 250));
  k.input.addEventListener('change', update);

  const legend = h(
    'ul',
    { class: 'shape-legend', attrs: { 'aria-label': 'Document types' } },
    Object.values(TYPE_STYLE).map((t) => h('li', {}, h('span', { class: `shape shape-${t.shape}`, style: `color: var(${t.color})`, attrs: { 'aria-hidden': 'true' } }), t.label)),
    h('li', {}, h('span', { class: 'shape shape-star', attrs: { 'aria-hidden': 'true' } }, '★'), 'Your query'),
  );

  replaceChildren(
    container,
    h(
      'p',
      { class: 'viz-intro' },
      `Each point is one passage from the Acme Cycles documents. The real embeddings have ${store.dims} numbers each; this 2D picture keeps about ${Math.round((pca.explained[0] + pca.explained[1]) * 100)}% of how spread out they are, so similarity is always computed on the full vectors, not on the picture.`,
    ),
    h('div', { class: 'viz-controls viz-controls-2' }, query.element, k.element, datalist),
    player.element,
    legend,
    h('p', { class: 'field-hint' }, `Embeddings: ${store.meta.model}, generated ${store.meta.generated}.`),
  );

  // Hover tooltip with the passage heading (mouse users; the result list carries the same information).
  const canvasWrap = container.querySelector('.player-stage');
  canvasWrap.style.position = 'relative';
  canvasWrap.append(tooltip);
  canvasWrap.addEventListener('pointermove', (e) => {
    const canvas = canvasWrap.querySelector('canvas');
    if (!layout || !canvas) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const hit = layout.screen.find((p) => (p.sx - x) ** 2 + (p.sy - y) ** 2 < 100);
    if (!hit) {
      tooltip.hidden = true;
      return;
    }
    tooltip.hidden = false;
    tooltip.textContent = `${hit.heading} — ${hit.doc}`;
    tooltip.style.left = `${canvas.offsetLeft + hit.sx + 12}px`;
    tooltip.style.top = `${canvas.offsetTop + hit.sy - 8}px`;
  });
  canvasWrap.addEventListener('pointerleave', () => (tooltip.hidden = true));

  // Redraw the canvas when its column changes size.
  let lastWidth = 0;
  const ro = new ResizeObserver(() => {
    const w = canvasWrap.clientWidth;
    if (Math.abs(w - lastWidth) > 4) {
      lastWidth = w;
      player.goTo(player.index);
    }
  });
  ro.observe(canvasWrap);

  update();
  return {
    destroy() {
      ro.disconnect();
      player.destroy();
    },
  };
}
