// Renderer: embedding space. Draws one step of engine/embeddings/trace.js#traceNearest
// as a 2D scatter plot (PCA projection) on a canvas, plus an accessible
// ranked list of results.

import { h, replaceChildren } from '../modules/dom.js';

/** Marker shape per document type, so types are distinguishable without colour. */
export const TYPE_STYLE = Object.freeze({
  handbook: { shape: 'circle', color: '--track-agents', label: 'Handbook' },
  confidential: { shape: 'diamond', color: '--track-security', label: 'Confidential' },
  manual: { shape: 'square', color: '--track-rag', label: 'Manual' },
  faq: { shape: 'triangle', color: '--track-system-design', label: 'FAQ' },
  policy: { shape: 'cross', color: '--track-llm', label: 'Policy' },
  ticket: { shape: 'ring', color: '--track-evals', label: 'Ticket' },
});

function drawMarker(ctx, shape, x, y, r) {
  ctx.beginPath();
  if (shape === 'circle' || shape === 'ring') ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (shape === 'square') ctx.rect(x - r, y - r, 2 * r, 2 * r);
  else if (shape === 'diamond') {
    ctx.moveTo(x, y - r * 1.3);
    ctx.lineTo(x + r * 1.3, y);
    ctx.lineTo(x, y + r * 1.3);
    ctx.lineTo(x - r * 1.3, y);
    ctx.closePath();
  } else if (shape === 'triangle') {
    ctx.moveTo(x, y - r * 1.25);
    ctx.lineTo(x + r * 1.15, y + r * 0.9);
    ctx.lineTo(x - r * 1.15, y + r * 0.9);
    ctx.closePath();
  } else if (shape === 'cross') {
    ctx.rect(x - r, y - r / 3, 2 * r, (2 * r) / 3);
    ctx.rect(x - r / 3, y - r, (2 * r) / 3, 2 * r);
  }
  if (shape === 'ring') {
    ctx.lineWidth = 2.5;
    ctx.stroke();
  } else ctx.fill();
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * @param {{ points: {id:string, type:string, heading:string, x:number, y:number}[], project: (v:ArrayLike<number>) => number[], onLayout?: (layout: any) => void }} opts
 *   `points` are passage positions in PCA space; the renderer scales them to the canvas.
 */
export function createEmbeddingRenderer({ points, project, onLayout }) {
  const canvas = h('canvas', { class: 'embed-canvas' });
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  return function renderEmbedding(stage, step) {
    const { query, queryVector, scores, ranked, top } = step.state;
    const topIds = new Set((top ?? []).map((t) => t.id));
    const scoreById = new Map((scores ?? []).map((s) => [s.id, s.score]));
    const qPos = queryVector ? project(queryVector) : null;

    // Layout: fit all points (and the query) into the canvas with padding.
    const all = qPos ? [...points.map((p) => [p.x, p.y]), qPos] : points.map((p) => [p.x, p.y]);
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];

    if (!canvas.isConnected) {
      replaceChildren(stage, h('div', { class: 'embed-grid' }, h('div', { class: 'embed-canvas-wrap' }, canvas), h('div', { class: 'embed-results' })));
    }
    const resultsEl = stage.querySelector('.embed-results');
    const wrap = canvas.parentElement;
    const w = Math.max(200, wrap.clientWidth);
    const hgt = Math.round(Math.min(420, Math.max(260, w * 0.7)));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hgt}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);

    const pad = 28;
    const sx = (x) => pad + ((x - minX) / (maxX - minX || 1)) * (w - 2 * pad);
    const sy = (y) => hgt - pad - ((y - minY) / (maxY - minY || 1)) * (hgt - 2 * pad);
    const screen = points.map((p) => ({ ...p, sx: sx(p.x), sy: sy(p.y) }));
    onLayout?.({ screen, query: qPos ? { sx: sx(qPos[0]), sy: sy(qPos[1]), text: query } : null });

    // Lines from the query to the top results.
    if (qPos && top) {
      ctx.strokeStyle = css('--viz-selected');
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      for (const p of screen.filter((p) => topIds.has(p.id))) {
        ctx.beginPath();
        ctx.moveTo(sx(qPos[0]), sy(qPos[1]));
        ctx.lineTo(p.sx, p.sy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    for (const p of screen) {
      const style = TYPE_STYLE[p.type] ?? TYPE_STYLE.handbook;
      const dim = top && !topIds.has(p.id);
      ctx.globalAlpha = dim ? 0.35 : scores && !top ? 0.4 + 0.6 * Math.max(0, scoreById.get(p.id)) : 1;
      ctx.fillStyle = css(style.color);
      ctx.strokeStyle = css(style.color);
      drawMarker(ctx, style.shape, p.sx, p.sy, topIds.has(p.id) ? 7 : 5);
      ctx.globalAlpha = 1;
      if (topIds.has(p.id)) {
        ctx.strokeStyle = css('--viz-selected');
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (qPos) {
      ctx.fillStyle = css('--viz-selected');
      star(ctx, sx(qPos[0]), sy(qPos[1]), 11);
      ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = css('--text');
      const label = query.length > 28 ? query.slice(0, 27) + '…' : query;
      const qx = Math.min(sx(qPos[0]) + 14, w - ctx.measureText(label).width - 6);
      ctx.fillText(label, qx, sy(qPos[1]) - 10);
    }

    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      `Scatter plot of ${points.length} passages in 2D.` + (qPos ? ` The query "${query}" is shown as a star.` : '') + (top ? ` Nearest: ${top.map((t) => points.find((p) => p.id === t.id)?.heading).join(', ')}.` : ''),
    );

    const list = ranked ?? (scores ? scores.slice().sort((a, b) => b.score - a.score) : null);
    replaceChildren(
      resultsEl,
      h('p', { class: 'viz-caption' }, list ? (top ? `Top ${top.length} results` : 'Cosine similarity with the query') : 'Passages'),
      list
        ? h(
            'ol',
            { class: 'embed-result-list' },
            (top ?? list.slice(0, 8)).map((r) => {
              const p = points.find((x) => x.id === r.id);
              return h(
                'li',
                { class: topIds.has(r.id) ? 'is-selected' : '' },
                h('span', { class: 'embed-score' }, r.score.toFixed(3)),
                h('span', {}, p.heading, h('span', { class: 'muted' }, ` · ${TYPE_STYLE[p.type]?.label ?? p.type}`)),
              );
            }),
          )
        : h('p', { class: 'muted' }, 'Pick or type a query, then step forward to see which passages are closest in meaning.'),
    );
  };
}
