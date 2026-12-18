// Renderers: request cost breakdown and the prompt-cache timeline.

import { h, replaceChildren } from '../modules/dom.js';
import { formatCost } from '../engine/cost.js';

export function renderRequestCost(stage, step) {
  const s = step.state;
  const total = (s.inputCost ?? 0) + (s.outputCost ?? 0);
  const row = (label, value, cls, note) =>
    h('div', { class: ['cost-row', step.highlights.includes(cls) && 'is-current'] }, h('span', { class: 'cost-label' }, label), h('span', { class: `cost-value cost-${cls}` }, value ?? '…'), note && h('span', { class: 'cost-note muted' }, note));
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'cost-tokens' },
      h('div', { class: 'cost-chip cost-chip-in' }, h('strong', {}, s.inputTokens.toLocaleString('en-US')), ' input tokens'),
      h('div', { class: 'cost-chip cost-chip-out' }, h('strong', {}, s.outputTokens.toLocaleString('en-US')), ' output tokens'),
    ),
    s.inputCost !== null &&
      h(
        'div',
        { class: 'cost-split', attrs: { role: 'img', 'aria-label': `Input ${formatCost(s.inputCost)}, output ${formatCost(s.outputCost ?? 0)}` } },
        h('span', { class: 'cost-split-in', style: `flex-basis:${total ? ((s.inputCost / total) * 100).toFixed(1) : 100}%` }, 'input'),
        s.outputCost !== null && h('span', { class: 'cost-split-out', style: `flex-basis:${total ? ((s.outputCost / total) * 100).toFixed(1) : 0}%` }, 'output'),
      ),
    h(
      'div',
      { class: 'cost-table' },
      row('Input', s.inputCost !== null ? formatCost(s.inputCost) : null, 'input', `× $${s.inputPricePerMillion}/M`),
      row('Output', s.outputCost !== null ? formatCost(s.outputCost) : null, 'output', `× $${s.outputPricePerMillion}/M`),
      row('Per request', s.perRequest !== null ? formatCost(s.perRequest) : null, 'request'),
      row(`Per day (${s.requestsPerDay.toLocaleString('en-US')} requests)`, s.perDay !== null ? formatCost(s.perDay) : null, 'month'),
      row(`Per ${s.days} days`, s.perMonth !== null ? formatCost(s.perMonth) : null, 'month'),
    ),
  );
}

export function renderPromptCache(stage, step) {
  const { rows, current, ttlSeconds } = step.state;
  const maxT = Math.max(...rows.map((r) => r.at), ttlSeconds);
  const maxCost = Math.max(...rows.map((r) => r.uncachedCost), 1e-12);
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `Each bar is one request. ✓ = cache hit (prefix reused), ✗ = miss. The cache lasts ${ttlSeconds}s after the last use.`),
    h(
      'ol',
      { class: 'cache-list' },
      rows.map((r, i) =>
        h(
          'li',
          { class: ['cache-row', r.hit ? 'is-hit' : 'is-miss', i === current && 'is-current'] },
          h('span', { class: 'cache-time' }, `${r.at}s`),
          h('span', { class: 'cache-mark', attrs: { 'aria-label': r.hit ? 'hit' : 'miss' } }, r.hit ? '✓' : '✗'),
          h(
            'span',
            { class: 'cache-bars', attrs: { 'aria-hidden': 'true' } },
            h('span', { class: 'cache-bar-full', style: `width:${((r.uncachedCost / maxCost) * 100).toFixed(1)}%` }),
            h('span', { class: 'cache-bar-paid', style: `width:${((r.cost / maxCost) * 100).toFixed(1)}%` }),
          ),
          h('span', { class: 'cache-cost' }, `${formatCost(r.cost)}`, r.hit && h('span', { class: 'muted' }, ` (not ${formatCost(r.uncachedCost)})`)),
        ),
      ),
    ),
    h('div', { class: 'cache-axis', attrs: { 'aria-hidden': 'true' } }, h('span', {}, '0s'), h('span', {}, `${maxT}s`)),
  );
}
