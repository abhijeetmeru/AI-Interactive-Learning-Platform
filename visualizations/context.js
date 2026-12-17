// Renderers: context window (messages filling a fixed "desk") and KV cache
// (which token positions are computed vs reused at each generation step).

import { h, replaceChildren } from '../modules/dom.js';

export function renderContextWindow(stage, step) {
  const { messages, kept, dropped, used, window, reserveForOutput } = step.state;
  const keptSet = new Set(kept);
  const budget = window - reserveForOutput;
  const hl = new Set(step.highlights);
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `The window holds ${window} tokens: ${budget} for the conversation, ${reserveForOutput} kept free for the reply.`),
    h(
      'div',
      { class: 'cw-bar', attrs: { role: 'img', 'aria-label': `${used} of ${budget} tokens used` } },
      kept.map((i) => h('span', { class: ['cw-seg', `cw-${messages[i].role}`, hl.has(i) && 'is-new'], style: `flex-basis:${(messages[i].tokens / window) * 100}%`, title: `${messages[i].role}: ${messages[i].tokens} tokens` })),
      h('span', { class: 'cw-free', style: `flex-basis:${(Math.max(0, budget - used) / window) * 100}%` }),
      h('span', { class: 'cw-reserve', style: `flex-basis:${(reserveForOutput / window) * 100}%` }, reserveForOutput ? 'reply' : ''),
    ),
    h(
      'ol',
      { class: 'cw-list' },
      messages.map((m, i) =>
        h(
          'li',
          { class: ['cw-msg', `cw-${m.role}`, !keptSet.has(i) && 'is-dropped', hl.has(i) && (dropped.includes(i) ? 'is-just-dropped' : 'is-new')] },
          h('span', { class: 'cw-role' }, m.role),
          h('span', { class: 'cw-text' }, m.content),
          h('span', { class: 'cw-tokens' }, `${m.tokens} tok`, !keptSet.has(i) && h('span', { class: 'cw-flag' }, ' · fell off')),
        ),
      ),
    ),
  );
}

export function renderKvCache(stage, step) {
  const { prompt, generated, step: t, cached } = step.state;
  const all = [...prompt, ...generated.slice(0, Math.max(0, t))];
  const cachedSet = new Set(cached);
  const current = prompt.length + t - 1;
  const cell = (tok, i, mode) =>
    h('span', { class: ['kv-tok', i < prompt.length ? 'is-prompt' : 'is-gen', mode === 'reuse' && 'is-reused', mode === 'compute' && 'is-computed', i === current && 'is-current'] }, tok.replaceAll(' ', '·') || '∅');
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, t === 0 ? 'The prompt' : `Step ${t}: writing token ${t} of ${generated.length}`),
    h('div', { class: 'kv-row' }, h('span', { class: 'kv-label' }, 'Without cache'), h('span', { class: 'tok-row' }, all.map((tok, i) => cell(tok, i, t > 0 && i < current ? 'compute' : i === current ? null : null)))),
    h('div', { class: 'kv-row' }, h('span', { class: 'kv-label' }, 'With cache'), h('span', { class: 'tok-row' }, all.map((tok, i) => cell(tok, i, t > 0 && cachedSet.has(i) ? 'reuse' : t > 0 && i < current ? 'compute' : null)))),
    h(
      'ul',
      { class: 'kv-legend' },
      h('li', {}, h('span', { class: 'kv-tok is-computed' }, '↻'), ' keys/values computed this step'),
      h('li', {}, h('span', { class: 'kv-tok is-reused' }, '✓'), ' reused from the cache'),
      h('li', {}, h('span', { class: 'kv-tok is-current' }, '●'), ' token being written'),
    ),
  );
}
