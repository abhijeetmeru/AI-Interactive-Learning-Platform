// Open vs closed models: rate your requirements, step through how each one
// tips the balance.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { CRITERIA, traceModelChoice } from '../../engine/model-choice.js';
import { renderChoice } from '../../visualizations/model-choice.js';

const LEVELS = ['0 — doesn’t matter', '1 — nice to have', '2 — important', '3 — critical'];
export const CHOICE_CODE = ['let open = 0, closed = 0;', 'for (const c of criteria) (c.favours === "open" ? open : closed) += importance[c.id];', 'return open > closed ? "open-weight" : "closed";'];

/** A starting profile: a small startup building a customer chatbot. */
export const DEFAULT_WEIGHTS = Object.freeze({ privacy: 1, customize: 0, offline: 0, volume: 0, quality: 2, ops: 3, speed: 3, spiky: 2 });

export function mountModelChoiceViz(container) {
  const selects = Object.fromEntries(
    CRITERIA.map((c) => [c.id, field(c.label, h('select', {}, LEVELS.map((l, i) => h('option', { value: String(i), selected: DEFAULT_WEIGHTS[c.id] === i }, l))))]),
  );
  const player = createPlayer({ title: 'Open-weight or closed? Weigh your requirements', render: renderChoice, codeLines: CHOICE_CODE, label: null, legend: ['selected'] });
  function update() {
    const weights = Object.fromEntries(Object.entries(selects).map(([id, f]) => [id, Number(f.input.value)]));
    player.setTrace(traceModelChoice(weights).steps, { startAt: 'end' });
  }
  Object.values(selects).forEach((f) => f.input.addEventListener('change', update));
  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'Rate how much each requirement matters to you. The defaults describe a small startup building a customer chatbot. This is a thinking aid — a simple, transparent tally, not a verdict.'),
    h('div', { class: 'viz-controls' }, Object.values(selects).map((f) => f.element)),
    player.element,
  );
  update();
  return { destroy: player.destroy };
}
