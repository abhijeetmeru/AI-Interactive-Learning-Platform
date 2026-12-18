// Renders lesson blocks (see engine/lesson-schema.js for the block types).

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { dataLabel } from '../components.js';
import { highlightLine } from '../highlight.js';
import { parseInline, lessonIdFromHref } from './inline.js';
import { isBuilt } from '../../data/lessons/index.js';
import { getEntry } from '../../data/curriculum.js';

/**
 * @typedef {{ terms: Map<string, string>, mountViz: (id: string, el: HTMLElement) => void,
 *             mountPlayground: (examples: any[], el: HTMLElement) => void,
 *             renderExercises: () => HTMLElement, renderQuiz: () => HTMLElement }} BlockContext
 */

/** Inline text → DOM nodes. */
export function renderInline(text, ctx) {
  return renderNodes(parseInline(text), ctx);
}

function renderNodes(nodes, ctx) {
  return nodes.map((n) => {
    if (n.t === 'text') return document.createTextNode(n.v);
    if (n.t === 'b') return h('strong', {}, renderNodes(n.children, ctx));
    if (n.t === 'i') return h('em', {}, n.v);
    if (n.t === 'code') return h('code', { class: 'inline-code' }, n.v);
    if (n.t === 'term') {
      const def = ctx?.terms?.get(n.term.toLowerCase());
      return def
        ? h('dfn', { class: 'term', tabIndex: 0, title: def, dataset: { def } }, n.v, h('span', { class: 'visually-hidden' }, ` (${def})`))
        : h('dfn', { class: 'term' }, n.v);
    }
    // link
    const lessonId = lessonIdFromHref(n.href);
    if (n.href.startsWith('https://')) return h('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer' }, n.v, h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'));
    if (lessonId && !isBuilt(lessonId)) {
      const e = getEntry(lessonId);
      return h('a', { href: n.href, class: 'link-later', title: e ? `Coming later — topic ${e.topic}` : 'Coming later' }, n.v);
    }
    return h('a', { href: n.href }, n.v);
  });
}

function copyButton(getText) {
  const btn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm copy-btn' }, icon('copy', { size: 14 }), 'Copy');
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText());
      btn.lastChild.textContent = 'Copied';
    } catch {
      btn.lastChild.textContent = 'Copy failed';
    }
    setTimeout(() => (btn.lastChild.textContent = 'Copy'), 1500);
  });
  return btn;
}

/** A code block with line numbers, highlighting, copy button and optional line notes. */
export function codeBlock({ code, lang = 'javascript', caption, notes, readOnly }, ctx) {
  const lines = code.replace(/\n$/, '').split('\n');
  const noted = new Set((notes ?? []).map((n) => n.line));
  return h(
    'figure',
    { class: 'code-block' },
    h(
      'div',
      { class: 'code-head' },
      readOnly ? h('span', { class: 'badge badge-neutral' }, readOnly) : h('span', { class: 'code-lang' }, lang),
      copyButton(() => code),
    ),
    h(
      'pre',
      { class: 'code-pre', tabIndex: 0, attrs: { 'aria-label': caption ? `Code: ${caption}` : 'Code' } },
      h('code', {}, lines.map((l, i) => h('span', { class: ['code-line', noted.has(i + 1) && 'has-note'] }, highlightLine(l, lang), '\n'))),
    ),
    caption && h('figcaption', { class: 'code-caption' }, renderInline(caption, ctx)),
    notes?.length > 0 &&
      h(
        'ol',
        { class: 'code-notes' },
        notes.map((n) => h('li', {}, h('span', { class: 'code-note-line' }, `Line ${n.line}`), h('span', {}, renderInline(n.text, ctx)))),
      ),
  );
}

/** Small SVG diagram of 2D vectors as arrows from the origin. */
function vectorsDiagram({ items, caption }, ctx) {
  const NS = 'http://www.w3.org/2000/svg';
  const S = 220;
  const c = S / 2;
  const scale = 90;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${S} ${S}`);
  svg.setAttribute('class', 'vectors-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Arrows: ${items.map((i) => `${i.label} [${i.vector.join(', ')}]`).join('; ')}`);
  const el = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    svg.append(e);
    return e;
  };
  const defs = document.createElementNS(NS, 'defs');
  svg.append(defs);
  el('line', { x1: 8, y1: c, x2: S - 8, y2: c, class: 'vec-axis' });
  el('line', { x1: c, y1: 8, x2: c, y2: S - 8, class: 'vec-axis' });
  items.forEach((it, i) => {
    const color = `var(--vec-${i % 4})`;
    const marker = document.createElementNS(NS, 'marker');
    const mid = `arrow-${i}-${Math.random().toString(36).slice(2, 7)}`;
    for (const [k, v] of Object.entries({ id: mid, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' })) marker.setAttribute(k, String(v));
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M0,0 L10,5 L0,10 z');
    path.setAttribute('fill', color);
    marker.append(path);
    defs.append(marker);
    const x = c + it.vector[0] * scale;
    const y = c - it.vector[1] * scale;
    el('line', { x1: c, y1: c, x2: x, y2: y, stroke: color, 'stroke-width': 3, 'marker-end': `url(#${mid})` });
    const t = el('text', { x: x + (it.vector[0] < 0 ? -6 : 6), y: y - 6, 'text-anchor': it.vector[0] < 0 ? 'end' : 'start', class: 'vec-label', fill: color });
    t.textContent = it.label;
  });
  return h(
    'figure',
    { class: 'vectors-fig' },
    svg,
    h('figcaption', {}, caption ? renderInline(caption, ctx) : null, h('ul', { class: 'vec-values' }, items.map((it) => h('li', {}, h('code', {}, `${it.label} = [${it.vector.join(', ')}]`))))),
  );
}

/** Multiple-choice "predict first" question with reveal. */
function predictBlock({ question, options }, ctx) {
  const name = `p-${Math.random().toString(36).slice(2, 8)}`;
  const feedback = h('div', { class: 'predict-feedback', attrs: { 'aria-live': 'polite' } });
  const inputs = [];
  const form = h(
    'form',
    {
      class: 'predict',
      onSubmit: (e) => {
        e.preventDefault();
        const chosen = inputs.findIndex((i) => i.checked);
        if (chosen < 0) {
          feedback.replaceChildren(h('p', { class: 'field-error' }, 'Pick an answer first — committing to a prediction is the point!'));
          return;
        }
        feedback.replaceChildren(
          h('p', { class: options[chosen].correct ? 'fb-correct' : 'fb-wrong' }, options[chosen].correct ? '✓ Correct.' : '✗ Not this one.'),
          h(
            'ul',
            { class: 'predict-explains' },
            options.map((o, i) =>
              h('li', { class: o.correct ? 'is-correct' : i === chosen ? 'is-chosen' : '' }, h('strong', {}, o.correct ? '✓ ' : '– '), renderInline(o.text, ctx), ': ', renderInline(o.explain, ctx)),
            ),
          ),
        );
      },
    },
    h(
      'fieldset',
      {},
      h('legend', { class: 'predict-q' }, renderInline(question, ctx)),
      options.map((o, i) => {
        const input = h('input', { type: 'radio', name, value: String(i) });
        inputs.push(input);
        return h('label', { class: 'choice' }, input, h('span', {}, renderInline(o.text, ctx)));
      }),
    ),
    h('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Reveal the answer'),
    feedback,
  );
  return form;
}

/** @param {any} b @param {BlockContext} ctx */
export function renderBlock(b, ctx) {
  switch (b.type) {
    case 'p':
      return h('p', {}, renderInline(b.text, ctx));
    case 'list':
      return h(b.ordered ? 'ol' : 'ul', { class: 'lesson-list' }, b.items.map((i) => h('li', {}, renderInline(i, ctx))));
    case 'callout': {
      const iconName = { note: 'info', reality: 'info', warning: 'alert', tip: 'check' }[b.kind];
      return h(
        'aside',
        { class: `callout callout-${b.kind}`, attrs: { 'aria-label': b.title ?? b.kind } },
        h('p', { class: 'callout-title' }, icon(iconName, { size: 16 }), b.title ?? b.kind),
        h('p', {}, renderInline(b.text, ctx)),
      );
    }
    case 'math':
      return h('div', { class: 'math' }, h('code', { class: 'math-formula' }, b.formula), b.explain && h('p', { class: 'math-explain' }, renderInline(b.explain, ctx)));
    case 'worked':
      return h(
        'figure',
        { class: 'worked' },
        h('figcaption', { class: 'worked-title' }, icon('chart', { size: 16 }), b.title),
        h(
          'ol',
          { class: 'worked-steps' },
          b.steps.map((s) => h('li', {}, h('span', {}, renderInline(s.text, ctx)), s.value && h('span', { class: 'worked-value' }, s.value))),
        ),
        h('p', { class: 'worked-result' }, h('strong', {}, 'Result: '), renderInline(b.result, ctx)),
      );
    case 'flow':
      return h(
        'ol',
        { class: 'flow', attrs: { 'aria-label': 'Steps' } },
        b.steps.map((s) => h('li', { class: 'flow-step' }, h('span', { class: 'flow-label' }, s.label), s.detail && h('span', { class: 'flow-detail' }, renderInline(s.detail, ctx)))),
      );
    case 'table':
      return h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'lesson-table' },
          b.caption && h('caption', {}, renderInline(b.caption, ctx)),
          h('thead', {}, h('tr', {}, b.head.map((c) => h('th', { scope: 'col' }, renderInline(c, ctx))))),
          h('tbody', {}, b.rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, renderInline(c, ctx)))))),
        ),
      );
    case 'code':
      return codeBlock(b, ctx);
    case 'vectors':
      return vectorsDiagram(b, ctx);
    case 'predict':
      return predictBlock(b, ctx);
    case 'label':
      return h('p', { class: 'label-line' }, dataLabel(b.kind));
    case 'viz': {
      const host = h('div', { class: 'lesson-viz' }, h('p', { class: 'muted' }, 'Loading visualization…'));
      ctx.mountViz(b.id, host, b.options);
      return h('figure', { class: 'lesson-viz-fig' }, host, b.caption && h('figcaption', { class: 'field-hint' }, renderInline(b.caption, ctx)));
    }
    case 'playground': {
      const host = h('div', { class: 'lesson-playground' }, h('p', { class: 'muted' }, 'Loading playground…'));
      ctx.mountPlayground(b.examples, host);
      return host;
    }
    case 'exercises':
      return ctx.renderExercises();
    case 'quiz':
      return ctx.renderQuiz();
    default:
      return h('p', { class: 'field-error' }, `Unknown block type: ${b.type}`);
  }
}
