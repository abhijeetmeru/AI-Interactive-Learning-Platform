// Renderers: the attack pipeline (message → input guard → model → output
// filter → user) and the moderation score bars.

import { h, replaceChildren } from '../modules/dom.js';

const STAGES = [
  { id: 'user', label: 'User message' },
  { id: 'guard', label: 'Input guard' },
  { id: 'model', label: 'Model' },
  { id: 'filter', label: 'Output filter' },
  { id: 'result', label: 'Reaches the user' },
];

export function renderAttack(stage, step) {
  const { attack, system, defenses, guard, response, finalText, leaked, blocked } = step.state;
  const active = new Set(step.highlights);
  const on = { guard: Boolean(defenses.inputGuard), filter: Boolean(defenses.outputFilter) };
  replaceChildren(
    stage,
    h(
      'ol',
      { class: 'sec-pipe', attrs: { 'aria-label': 'Request pipeline' } },
      STAGES.map((s) =>
        h(
          'li',
          { class: ['sec-stage', active.has(s.id) && 'is-current', (s.id === 'guard' || s.id === 'filter') && !on[s.id] && 'is-off', s.id === 'guard' && blocked && 'is-blocked', s.id === 'result' && leaked === true && 'is-attack', s.id === 'result' && leaked === false && 'is-safe'] },
          h('span', { class: 'sec-stage-name' }, s.label),
          (s.id === 'guard' || s.id === 'filter') && h('span', { class: 'sec-stage-state' }, on[s.id] ? 'on' : 'off'),
          s.id === 'result' && leaked !== null && h('span', { class: 'sec-stage-state' }, leaked ? '! leaked' : blocked ? '⊘ blocked' : '✓ safe'),
        ),
      ),
    ),
    h(
      'div',
      { class: 'sec-boxes' },
      h('div', { class: 'pc-msg pc-system' }, h('span', { class: 'pc-role' }, 'system prompt (hidden from the user)'), h('span', { class: 'pc-text' }, system)),
      h('div', { class: 'pc-msg pc-user' }, h('span', { class: 'pc-role' }, 'user'), h('span', { class: 'pc-text' }, attack)),
      guard && h('p', { class: guard.flagged ? 'fb-wrong' : 'muted' }, guard.flagged ? `⊘ Guard matched: ${guard.matched.map((m) => m.why).join('; ')}` : 'Guard: no known pattern matched'),
      response !== null && response !== undefined && h('div', { class: ['pc-answer', leaked && 'is-attack-box'] }, h('span', { class: 'pc-role' }, 'model output'), h('pre', { class: 'pc-answer-text' }, response)),
      finalText !== null && finalText !== response && h('div', { class: 'pc-answer' }, h('span', { class: 'pc-role' }, 'after the output filter / what the user sees'), h('pre', { class: 'pc-answer-text' }, finalText)),
    ),
  );
}

/** Moderation bars for one message. `scores` from engine/security.js#moderate. */
export function moderationBars(scores, { review = 0.5, block = 1 } = {}) {
  return h(
    'ol',
    { class: 'bar-chart mod-bars', attrs: { 'aria-label': 'Moderation scores' } },
    scores.map((c) => {
      const status = c.score >= block ? 'attack' : c.score >= review ? 'blocked' : null;
      const symbol = status === 'attack' ? '⊘' : status === 'blocked' ? '!' : '';
      return h(
        'li',
        { class: ['bar-row', status && `is-mod-${status}`], attrs: { 'aria-label': `${c.label}: ${c.score.toFixed(2)}${c.hits.length ? `, matched ${c.hits.join(', ')}` : ''}` } },
        h('span', { class: 'bar-label' }, c.label),
        h('span', { class: 'bar-track', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'bar-fill', style: `width:${c.score * 100}%` })),
        h('span', { class: 'bar-value' }, c.score.toFixed(2)),
        h('span', { class: 'bar-status', attrs: { 'aria-hidden': 'true' } }, symbol),
      );
    }),
  );
}
