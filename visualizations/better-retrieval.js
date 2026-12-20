// Renderers for two Module 8 visualizations: a PDF page as positioned text
// boxes (document parsing) and a cited answer with its checks (citations).
// The other Module 8 visualizations reuse renderRankings from retrieval.js.

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const STATUS_TEXT = { blocked: 'removed as header or footer', selected: 'part of a table' };

/** One page: every text box drawn at its position, with its reading-order number. State: see engine/parsing/parse-trace.js. */
export function renderPage(stage, step) {
  const { caption, width, height, boxes, text } = step.state;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'pdf-svg');
  svg.setAttribute('role', 'img');
  const ordered = boxes.filter((b) => b.order !== null).length;
  svg.setAttribute('aria-label', `Page layout: ${boxes.length} text boxes, ${ordered} numbered in reading order`);
  const add = (tag, attrs, content) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (content !== undefined) n.textContent = content;
    svg.append(n);
    return n;
  };
  add('rect', { x: 0, y: 0, width, height, class: 'pdf-page' });
  for (const b of boxes) {
    add('rect', { x: b.x - 3, y: b.y - 3, width: b.w + 6, height: b.h + 6, rx: 3, class: ['pdf-box', b.status && `is-${b.status}`].filter(Boolean).join(' ') });
    add('text', { x: b.x, y: b.y + b.h * 0.8, class: 'pdf-text', 'font-size': Math.max(8, Math.min(14, b.h * 0.75)) }, b.text);
    if (b.order !== null) {
      add('circle', { cx: b.x - 12, cy: b.y + b.h / 2, r: 9, class: 'pdf-order-dot' });
      add('text', { x: b.x - 12, y: b.y + b.h / 2 + 3.5, class: 'pdf-order', 'text-anchor': 'middle' }, String(b.order));
    }
  }
  const flagged = boxes.filter((b) => b.status);
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, caption),
    h('div', { class: 'pdf-grid' }, svg, h('div', { class: 'pdf-output' }, h('h4', { class: 'rk-title' }, 'Text a chunker would receive'), h('pre', { class: 'pdf-pre' }, text || '(nothing yet)'))),
    flagged.length > 0 && h('ul', { class: 'visually-hidden' }, flagged.map((b) => h('li', {}, `${b.text}: ${STATUS_TEXT[b.status]}`))),
    h('p', { class: 'field-hint' }, 'Numbers show the reading order. ⊘ striped = header or footer removed · ● blue = table cell.'),
  );
}

const CITE_SYMBOL = { supported: '✓', unsupported: '!', invalid: '⊘', uncited: '?', 'no-claim': '–' };
const CITE_TEXT = { supported: 'supported', unsupported: 'not supported by the cited source', invalid: 'cites a source that does not exist', uncited: 'no citation', 'no-claim': 'no factual claim' };

/** Sources, the answer's sentences and their check results. State: see engine/citation-trace.js. */
export function renderCitationCheck(stage, step) {
  const { question, sources, sentences, rendered } = step.state;
  const active = new Set(step.highlights.map(String));
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `Question: "${question}"`),
    h(
      'div',
      { class: 'rk-columns', style: '--cols:2' },
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Numbered sources' } },
        h('h4', { class: 'rk-title' }, 'Numbered sources'),
        h('ol', { class: 'cite-sources' }, sources.map((s) => h('li', { class: ['cite-source', s.cited && 'is-cited', active.has(String(s.n)) && 'is-active'] }, h('span', { class: 'cite-n' }, `[${s.n}]`), h('span', { class: 'cite-label' }, s.label), h('span', { class: 'cite-text' }, s.text), s.cited && h('span', { class: 'visually-hidden' }, 'cited in the answer')))),
      ),
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'The answer, sentence by sentence' } },
        h('h4', { class: 'rk-title' }, 'The answer, sentence by sentence'),
        sentences.length === 0
          ? h('p', { class: 'rk-sub' }, 'Waiting for the model\u2019s answer.')
          : h(
              'ol',
              { class: 'cite-sentences' },
              sentences.map((s, i) =>
                h(
                  'li',
                  { class: ['cite-sentence', s.status && `is-${s.status}`, active.has(String(i)) && 'is-active'] },
                  h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, s.status ? CITE_SYMBOL[s.status] : '•'),
                  h('span', {}, s.sentence, ' ', h('span', { class: 'cite-n' }, s.cites.length ? `[${s.cites.join(', ')}]` : '(no citation)')),
                  s.status && h('span', { class: 'rk-detail' }, `${CITE_TEXT[s.status]}: ${s.reason}`),
                ),
              ),
            ),
      ),
    ),
    rendered && h('div', { class: 'cite-rendered' }, h('h4', { class: 'rk-title' }, 'What the reader sees'), h('p', {}, rendered)),
  );
}
