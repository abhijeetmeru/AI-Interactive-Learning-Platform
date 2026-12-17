// Renderer: chunking. Draws one step of engine/chunking.js#traceChunking:
// the document with each chunk's span coloured, overlaps striped, and the
// current chunk outlined.

import { h, replaceChildren } from '../modules/dom.js';

const PALETTE = 6;

/** Split text into segments at every chunk boundary, recording which chunks cover each segment. */
export function segmentText(text, chunks) {
  const cuts = new Set([0, text.length]);
  for (const c of chunks) {
    cuts.add(c.start);
    cuts.add(c.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const segs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === b) continue;
    const covering = chunks.filter((c) => c.start <= a && c.end >= b).map((c) => c.index);
    segs.push({ start: a, end: b, covering });
  }
  return segs;
}

/** @param {HTMLElement} stage @param {import('../engine/trace.js').Step} step */
export function renderChunking(stage, step) {
  const { text, chunks, current } = step.state;
  const segs = segmentText(text, chunks);
  const startOf = new Map(chunks.map((c) => [c.start, c.index]));

  const doc = h(
    'div',
    { class: 'chunk-doc', attrs: { 'aria-hidden': 'true' } },
    segs.map((s) => {
      const piece = text.slice(s.start, s.end);
      const first = s.covering[0];
      const overlap = s.covering.length > 1;
      const marker = startOf.has(s.start) ? h('span', { class: 'chunk-marker', dataset: { c: String(startOf.get(s.start) % PALETTE) } }, String(startOf.get(s.start) + 1)) : null;
      return h(
        'span',
        {
          class: ['chunk-seg', s.covering.length === 0 && 'is-uncovered', overlap && 'is-overlap', s.covering.includes(current) && 'is-current'],
          dataset: first !== undefined ? { c: String(first % PALETTE) } : {},
        },
        marker,
        piece,
      );
    }),
  );

  const list = h(
    'ol',
    { class: 'chunk-list', attrs: { 'aria-label': 'Chunks so far' } },
    chunks.map((c) =>
      h(
        'li',
        { class: ['chunk-item', c.index === current && 'is-current'], dataset: { c: String(c.index % PALETTE) } },
        h('span', { class: 'chunk-item-head' }, `Chunk ${c.index + 1}`, h('span', { class: 'muted' }, ` · ${c.wordCount} words${c.overlapStart !== null ? ' · overlaps previous' : ''}`)),
        h('span', { class: 'chunk-item-text' }, c.text.length > 160 ? c.text.slice(0, 157) + '…' : c.text),
      ),
    ),
  );

  replaceChildren(stage, h('div', { class: 'chunk-grid' }, doc, list));
}
