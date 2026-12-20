// Renderers: cosine arithmetic (arrows for 2D + calculation) and vector
// database search (every item with its score, filtered-out items struck).

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const fmt = (x) => (x === null || x === undefined ? '…' : Number(x.toFixed(4)).toString());

function arrows(a, b) {
  const S = 220;
  const c = S / 2;
  const maxLen = Math.max(...a.map(Math.abs), ...b.map(Math.abs), 1e-9);
  const scale = 90 / maxLen;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${S} ${S}`);
  svg.setAttribute('class', 'vectors-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Two arrows: a = [${a.join(', ')}] and b = [${b.join(', ')}]`);
  const line = (x1, y1, x2, y2, attrs = {}) => {
    const l = document.createElementNS(NS, 'line');
    for (const [k, v] of Object.entries({ x1, y1, x2, y2, ...attrs })) l.setAttribute(k, String(v));
    svg.append(l);
  };
  line(8, c, S - 8, c, { class: 'vec-axis' });
  line(c, 8, c, S - 8, { class: 'vec-axis' });
  [[a, 'a', 'var(--vec-0)'], [b, 'b', 'var(--vec-1)']].forEach(([v, name, color]) => {
    const x = c + v[0] * scale;
    const y = c - v[1] * scale;
    line(c, c, x, y, { stroke: color, 'stroke-width': 3.5, 'stroke-linecap': 'round' });
    const dot = document.createElementNS(NS, 'circle');
    for (const [k, val] of Object.entries({ cx: x, cy: y, r: 5, fill: color })) dot.setAttribute(k, String(val));
    svg.append(dot);
    const t = document.createElementNS(NS, 'text');
    for (const [k, val] of Object.entries({ x: x + (v[0] < 0 ? -8 : 8), y: y - 8, 'text-anchor': v[0] < 0 ? 'end' : 'start', class: 'vec-label', fill: color })) t.setAttribute(k, String(val));
    t.textContent = name;
    svg.append(t);
  });
  return svg;
}

export function renderCosine(stage, step) {
  const { a, b, products, dot, na, nb, cos, angle } = step.state;
  const row = (label, vals) => h('tr', {}, h('th', { scope: 'row' }, label), vals.map((v) => h('td', {}, fmt(v))));
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'cos-grid' },
      a.length === 2 ? h('div', { class: 'cos-arrows' }, arrows(a, b), h('p', { class: 'field-hint' }, 'Arrows from the origin; the angle between them is what cosine measures.')) : h('p', { class: 'field-hint' }, `${a.length} dimensions: too many to draw, but the same arithmetic applies.`),
      h(
        'div',
        { class: 'cos-calc' },
        h('table', { class: 'mini-table' }, h('tbody', {}, row('a', a), row('b', b), products && row('a × b', products))),
        h(
          'dl',
          { class: 'pg-metric-row' },
          [['a · b', dot], ['|a|', na], ['|b|', nb], ['cosine', cos]].map(([k, v]) => h('div', { class: step.highlights.includes('result') && k === 'cosine' ? 'is-selected' : '' }, h('dt', {}, k), h('dd', {}, fmt(v)))),
          angle !== null && h('div', {}, h('dt', {}, 'angle'), h('dd', {}, `${angle.toFixed(1)}°`)),
        ),
      ),
    ),
  );
}

export function renderVectorSearch(stage, step) {
  const { items, excluded, scores, ranked, top, queryLabel, filter } = step.state;
  const excl = new Set(excluded);
  const score = new Map((scores ?? []).map((s) => [s.id, s.score]));
  const topIds = new Set((top ?? []).map((t) => t.id));
  const order = ranked ? ranked.map((r) => r.id).concat(items.map((i) => i.id).filter((id) => excl.has(id))) : items.map((i) => i.id);
  const meta = new Map(items.map((i) => [i.id, i.metadata]));
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, queryLabel ? `Query: "${queryLabel}"${filter ? ` · filter ${filter.field} = "${filter.value}"` : ''}` : ''),
    h(
      'ol',
      { class: 'vdb-list', attrs: { 'aria-label': 'Stored items' } },
      order.map((id) => {
        const m = meta.get(id);
        const s = score.get(id);
        const isTop = topIds.has(id);
        return h(
          'li',
          { class: ['vdb-row', excl.has(id) && 'is-excluded', isTop && 'is-top', step.highlights.includes(id) && 'is-active'] },
          h('span', { class: 'vdb-id' }, m.heading ?? id),
          h('span', { class: 'vdb-meta' }, `${m.department} · ${m.type}`),
          h('span', { class: 'vdb-bar', attrs: { 'aria-hidden': 'true' } }, s !== undefined && h('span', { style: `width:${Math.max(0, s) * 100}%` })),
          h('span', { class: 'vdb-score' }, excl.has(id) ? 'filtered out' : s !== undefined ? s.toFixed(3) : ''),
          h('span', { class: 'bar-status viz-text-selected', attrs: { 'aria-hidden': 'true' } }, isTop ? '●' : excl.has(id) ? '⊘' : ''),
        );
      }),
    ),
  );
}
