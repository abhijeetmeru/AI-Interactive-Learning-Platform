// Renderer: open vs closed scoring — two bars and the list of criteria.

import { h, replaceChildren } from '../modules/dom.js';
import { CRITERIA } from '../engine/model-choice.js';

export function renderChoice(stage, step) {
  const { open, closed, done, current, leaning } = step.state;
  const max = Math.max(open, closed, 1);
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'mc-scale' },
      h('div', { class: 'mc-side' }, h('span', { class: 'mc-label' }, 'Open-weight'), h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill mc-open', style: `width:${(open / max) * 100}%` })), h('strong', {}, String(open))),
      h('div', { class: 'mc-side' }, h('span', { class: 'mc-label' }, 'Closed (API)'), h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill mc-closed', style: `width:${(closed / max) * 100}%` })), h('strong', {}, String(closed))),
    ),
    leaning && h('p', { class: 'mc-result' }, 'Leaning: ', h('strong', {}, leaning)),
    h(
      'ol',
      { class: 'mc-list' },
      CRITERIA.map((c, i) => {
        const d = done.find((x) => x.id === c.id);
        return h(
          'li',
          { class: ['mc-item', i === current && 'is-current', !d && 'is-pending'] },
          h('span', { class: `badge ${c.favours === 'open' ? 'badge-easy' : 'badge-neutral'}` }, c.favours === 'open' ? 'open' : 'closed'),
          h('span', {}, c.label),
          h('span', { class: 'mc-weight' }, d ? `+${d.weight}` : '·'),
        );
      }),
    ),
  );
}
