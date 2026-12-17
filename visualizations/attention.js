// Renderer: self-attention. Draws one step of engine/attention.js#traceAttention:
// a token row with this step's numbers, the full attention heatmap, and the output vector.

import { h, replaceChildren } from '../modules/dom.js';

const f2 = (x) => (x === null ? '–' : x.toFixed(2));

/** @param {{ onPick: (i: number) => void }} opts */
export function createAttentionRenderer({ onPick }) {
  return function renderAttention(stage, step) {
    const { tokens, query, rawScores, scaled, weights, output, allWeights, causal } = step.state;
    const shown = weights ?? scaled ?? rawScores;
    const label = weights ? 'attention weight' : scaled ? 'score ÷ √d' : rawScores ? 'q · k' : null;
    const maxW = weights ? Math.max(...weights) : 1;

    const tokenRow = h(
      'div',
      { class: 'att-tokens', attrs: { role: 'group', 'aria-label': 'Tokens — choose one to follow' } },
      tokens.map((t, j) => {
        const hidden = causal && j > query;
        const w = weights ? weights[j] : null;
        return h(
          'button',
          {
            type: 'button',
            class: ['att-token', j === query && 'is-query', hidden && 'is-masked', weights && j === weights.indexOf(maxW) && j !== query && 'is-top'],
            style: w !== null ? `--w:${(w / maxW).toFixed(3)}` : '',
            attrs: { 'aria-pressed': String(j === query), 'aria-label': `${t}${shown ? `, ${label} ${f2(shown[j])}` : ''}${hidden ? ', hidden by the causal mask' : ''}` },
            onClick: () => onPick(j),
          },
          h('span', { class: 'att-word' }, t),
          shown && h('span', { class: 'att-num' }, weights ? (hidden ? '–' : `${(w * 100).toFixed(0)}%`) : f2(shown[j])),
        );
      }),
    );

    const n = tokens.length;
    const grid = h(
      'div',
      { class: 'att-heat', style: `grid-template-columns: auto repeat(${n}, minmax(18px, 1fr))`, attrs: { role: 'table', 'aria-label': 'Attention weights: rows attend to columns' } },
      h('span', { class: 'att-corner', attrs: { role: 'columnheader' } }, '↓ looks at →'),
      tokens.map((t) => h('span', { class: 'att-col', attrs: { role: 'columnheader' } }, t)),
      allWeights.map((row, i) => [
        h('span', { class: ['att-rowhead', i === query && 'is-query'], attrs: { role: 'rowheader' } }, tokens[i]),
        row.map((w, j) =>
          h('span', {
            class: ['att-cell', i === query && 'is-query-row', causal && j > i && 'is-masked'],
            style: `--w:${w.toFixed(3)}`,
            title: `${tokens[i]} → ${tokens[j]}: ${(w * 100).toFixed(1)}%`,
            attrs: { role: 'cell', 'aria-label': `${tokens[i]} to ${tokens[j]}: ${(w * 100).toFixed(0)} percent` },
          }),
        ),
      ]),
    );

    replaceChildren(
      stage,
      h('p', { class: 'viz-caption' }, label ? `Following "${tokens[query]}" — ${label} for each token (click another word to follow it)` : 'Click a word to follow it'),
      tokenRow,
      output && h('p', { class: 'att-output' }, h('strong', {}, `New vector for "${tokens[query]}": `), h('code', {}, `[${output.map((x) => x.toFixed(2)).join(', ')}]`), h('span', { class: 'muted' }, ' — dimensions mean [animal, place, feeling] in this toy')),
      h('p', { class: 'viz-caption' }, 'All attention weights (darker = more attention). Each row adds up to 100%.'),
      h('div', { class: 'att-heat-wrap' }, grid),
    );
  };
}
