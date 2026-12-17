// Renderer: the transformer "assembly line". Draws one step of
// engine/transformer.js#traceForwardPass — one row per stage, one column per
// token, each cell a strip of the token's vector values.

import { h, replaceChildren } from '../modules/dom.js';

function strip(vec) {
  return h(
    'span',
    { class: 'vec-strip', attrs: { 'aria-hidden': 'true' } },
    vec.map((x) => h('span', { class: x >= 0 ? 'pos' : 'neg', style: `--a:${Math.min(1, Math.abs(x) / 1.5).toFixed(2)}` })),
  );
}

export function renderTransformer(stage, step) {
  const { tokens, history, prediction } = step.state;
  const n = tokens.length;
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, 'Each row is the state after a stage; each column is one token. Colour shows the numbers in its vector (orange positive, blue negative).'),
    h(
      'div',
      { class: 'tf-wrap' },
      h(
        'div',
        { class: 'tf-grid', style: `grid-template-columns: 9.5em repeat(${n}, minmax(54px, 1fr))` },
        h('span', { class: 'tf-head' }, 'stage'),
        tokens.map((t, i) => h('span', { class: ['tf-head', 'tf-token', i === n - 1 && prediction && 'is-last'] }, t)),
        history.map((row, r) => [
          h('span', { class: ['tf-stage', r === history.length - 1 && 'is-current'] }, row.label),
          row.vectors.map((v, i) => h('span', { class: ['tf-cell', r === history.length - 1 && 'is-current', i === n - 1 && prediction && 'is-last'], title: `[${v.join(', ')}]` }, strip(v))),
        ]),
      ),
    ),
    prediction &&
      h(
        'div',
        { class: 'tf-predict' },
        h('p', { class: 'viz-caption' }, `Next-token probabilities after "${tokens.join(' ')}"`),
        h(
          'ol',
          { class: 'bar-chart' },
          prediction.map((p, i) =>
            h(
              'li',
              { class: ['bar-row', i === 0 && 'is-selected'], attrs: { 'aria-label': `${p.token}: ${(p.p * 100).toFixed(1)}%` } },
              h('span', { class: 'bar-label' }, p.token),
              h('span', { class: 'bar-track', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'bar-fill', style: `width:${(p.p / prediction[0].p) * 100}%` })),
              h('span', { class: 'bar-value' }, `${(p.p * 100).toFixed(1)}%`),
              h('span', { class: 'bar-status viz-text-selected', attrs: { 'aria-hidden': 'true' } }, i === 0 ? '●' : ''),
            ),
          ),
        ),
      ),
  );
}
