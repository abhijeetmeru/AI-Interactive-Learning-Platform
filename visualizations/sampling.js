// Renderer: next-token sampling. Draws one step of engine/sampling.js#traceSampling.

import { h, replaceChildren } from '../modules/dom.js';

const pct = (x) => `${(x * 100).toFixed(1)}%`;

/** @param {HTMLElement} stage @param {import('../engine/trace.js').Step} step */
export function renderSampling(stage, step) {
  const { tokens, logits, scaled, probs, kept, cumulative, random, chosen } = step.state;
  const keptSet = kept ? new Set(kept) : null;
  const cumByIndex = cumulative ? new Map(cumulative.map((c) => [c.index, c.cumulative])) : null;

  let values;
  let mode;
  if (probs) {
    values = probs;
    mode = 'prob';
  } else {
    values = scaled ?? logits;
    mode = scaled ? 'scaled' : 'logit';
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = (v) => (mode === 'prob' ? v / Math.max(max, 1e-9) : (v - min + (max - min) * 0.08 + 1e-9) / ((max - min) * 1.08 + 1e-9));

  const rows = tokens.map((tok, i) => {
    let status = null;
    if (chosen === i) status = 'selected';
    else if (keptSet) status = keptSet.has(i) ? 'relevant' : 'irrelevant';
    const value = mode === 'prob' ? pct(values[i]) : values[i].toFixed(2);
    const symbol = status === 'selected' ? '●' : status === 'relevant' ? '✓' : status === 'irrelevant' ? '–' : '';
    const statusText = status === 'selected' ? ' (chosen)' : status === 'relevant' ? ' (kept)' : status === 'irrelevant' ? ' (removed by top-p)' : '';
    return h(
      'li',
      { class: ['bar-row', status && `is-${status}`], attrs: { 'aria-label': `${tok}: ${value}${statusText}` } },
      h('span', { class: 'bar-label' }, tok),
      h('span', { class: 'bar-track', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'bar-fill', style: `width:${(Math.max(0, width(values[i])) * 100).toFixed(1)}%` })),
      h('span', { class: 'bar-value' }, value, cumByIndex && h('span', { class: 'bar-cum' }, ` Σ ${pct(cumByIndex.get(i))}`)),
      h('span', { class: `bar-status viz-text-${status ?? 'none'}`, attrs: { 'aria-hidden': 'true' } }, symbol),
    );
  });

  const heading = mode === 'logit' ? 'Raw scores (logits)' : mode === 'scaled' ? 'Scores ÷ temperature' : cumulative ? 'Probabilities, with running total (Σ) from most likely' : 'Probabilities';

  const parts = [h('p', { class: 'viz-caption' }, heading), h('ol', { class: 'bar-chart' }, rows)];

  if (random !== null && probs) {
    // A 0–1 line split into each kept token's slice, with the random number marked.
    let start = 0;
    const segs = [];
    probs.forEach((p, i) => {
      if (p <= 0) return;
      segs.push(
        h(
          'span',
          { class: ['line-seg', i === chosen && 'is-selected'], style: `left:${start * 100}%;width:${p * 100}%`, title: `${tokens[i]}: ${pct(start)}–${pct(start + p)}` },
          p > 0.08 ? tokens[i] : '',
        ),
      );
      start += p;
    });
    parts.push(
      h(
        'div',
        { class: 'number-line', attrs: { role: 'img', 'aria-label': `Random number ${random.toFixed(3)} falls in the slice for ${tokens[chosen]}` } },
        h('div', { class: 'number-line-track' }, segs, h('span', { class: 'line-marker', style: `left:${random * 100}%` }, h('span', {}, `r = ${random.toFixed(3)}`))),
        h('div', { class: 'number-line-axis', attrs: { 'aria-hidden': 'true' } }, h('span', {}, '0'), h('span', {}, '1')),
      ),
    );
  }
  replaceChildren(stage, parts);
}
