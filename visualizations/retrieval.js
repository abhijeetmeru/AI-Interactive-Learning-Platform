// Renderers for the retrieval visualizations: ranked columns (BM25, hybrid,
// rerank, filtering) and the HNSW graph.

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const SYMBOL = { selected: '●', relevant: '✓', irrelevant: '–', blocked: '⊘' };
const STATUS_TEXT = { selected: 'selected', relevant: 'relevant', irrelevant: 'not relevant', blocked: 'filtered out' };

/** Ranked columns with optional term weights above. State shape: see engine/search/rank-trace.js. */
export function renderRankings(stage, step) {
  const { caption, terms = [], columns } = step.state;
  const active = new Set(step.highlights.map(String));
  const maxTerm = Math.max(1e-9, ...terms.map((t) => t.value ?? 0));
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, caption),
    terms.length > 0 &&
      h(
        'ul',
        { class: 'rk-terms', attrs: { 'aria-label': 'Query words' } },
        terms.map((t) => h('li', { class: ['rk-term', active.has(t.term) && 'is-active'] }, h('span', { class: 'rk-term-word' }, t.term), t.value !== null && h('span', { class: 'rk-term-bar', attrs: { 'aria-hidden': 'true' } }, h('span', { style: `width:${(t.value / maxTerm) * 100}%` })), t.note && h('span', { class: 'rk-term-note' }, t.note))),
      ),
    h(
      'div',
      { class: 'rk-columns', style: `--cols:${Math.max(columns.length, 1)}` },
      columns.map((col) => {
        const max = Math.max(1e-9, ...col.rows.map((r) => Math.abs(r.value)));
        return h(
          'section',
          { class: 'rk-col', attrs: { 'aria-label': col.title } },
          h('h4', { class: 'rk-title' }, col.title),
          col.subtitle && h('p', { class: 'rk-sub' }, col.subtitle),
          h(
            'ol',
            { class: 'rk-list' },
            col.rows.map((r) =>
              h(
                'li',
                { class: ['rk-row', r.status && `is-${r.status}`, active.has(r.id) && 'is-active'] },
                h('span', { class: 'rk-label' }, r.label),
                h('span', { class: 'rk-bar', attrs: { 'aria-hidden': 'true' } }, h('span', { style: `width:${Math.max(0, r.value / max) * 100}%` })),
                h('span', { class: 'rk-value' }, r.valueText),
                h('span', { class: 'rk-mark', attrs: { 'aria-hidden': 'true' } }, r.status ? SYMBOL[r.status] : ''),
                r.status && h('span', { class: 'visually-hidden' }, STATUS_TEXT[r.status]),
                r.detail && h('span', { class: 'rk-detail' }, r.detail),
              ),
            ),
          ),
        );
      }),
    ),
  );
}

/** The HNSW graph: one layer's links, the walk so far and the current best. */
export function renderHNSW(stage, step) {
  const { positions, levels, edges, layer, current, visited, found, queryLabel, topLayer, entryId, top } = step.state;
  const W = 560;
  const H = 380;
  const pad = 26;
  const px = (id) => pad + positions[id].x * (W - 2 * pad);
  const py = (id) => pad + positions[id].y * (H - 2 * pad);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Graph layer ${layer}: ${found.length} best items so far, ${visited.length} items compared`);
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text) n.textContent = text;
    svg.append(n);
    return n;
  };
  for (const [a, b] of edges[layer]) el('line', { x1: px(a), y1: py(a), x2: px(b), y2: py(b), class: 'hnsw-edge' });
  const seen = new Set(visited);
  const best = new Set(found);
  const topIds = new Set((top ?? []).map((t) => t.id));
  for (const id of Object.keys(positions)) {
    if (levels[id] < layer) continue;
    const cls = ['hnsw-node', seen.has(id) && 'is-visited', best.has(id) && 'is-found', topIds.has(id) && 'is-top', id === current && 'is-current'].filter(Boolean).join(' ');
    el('circle', { cx: px(id), cy: py(id), r: id === current ? 9 : best.has(id) ? 7.5 : 6, class: cls });
    if (id === current || topIds.has(id) || id === entryId) el('text', { x: px(id) + 10, y: py(id) - 8, class: 'hnsw-label' }, id.replace(/^[a-z]+-/, ''));
  }
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `Query: "${queryLabel}" · showing layer ${layer} of ${topLayer} (layer 0 holds every item)`),
    svg,
    h('p', { class: 'field-hint' }, 'The picture squashes each item\u2019s many-dimensional vector onto a flat page, so distances drawn are only approximate. ● current, ◉ best so far, filled ring = compared with the query.'),
  );
}
