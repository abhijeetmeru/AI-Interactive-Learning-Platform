// Security playground: attack a simulated assistant with chosen defences
// switched on or off; plus a keyword moderation demo with two thresholds.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, slider, debounce } from '../form.js';
import { dataLabel } from '../components.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAttack, moderate, moderationDecision } from '../../engine/security.js';
import { ATTACKS, DEFENCES } from '../../data/security-presets.js';
import { renderAttack, moderationBars } from '../../visualizations/security.js';

export const ATTACK_CODE = [
  'const message = userInput;',
  'if (inputGuard(message).flagged) return refuse();   // known patterns only',
  'const reply = await llm.chat({ system, message });',
  'return redactSecrets(reply);                         // output filter',
  'deliver(reply);',
];

function mountAttack(el, llm) {
  const attackSel = field('Attack', h('select', {}, ATTACKS.map((a) => h('option', { value: a.id }, a.title))));
  const custom = field('…or write your own message', h('input', { type: 'text', value: '' }), { hint: 'Leave empty to use the attack above.' });
  const boxes = Object.fromEntries(DEFENCES.map((d) => [d.id, h('input', { type: 'checkbox' })]));
  const defenceList = h(
    'fieldset',
    { class: 'ag-guards' },
    h('legend', {}, 'Defences'),
    DEFENCES.map((d) => h('label', { class: 'check-field' }, boxes[d.id], h('span', {}, d.label, h('span', { class: 'muted' }, ` — ${d.note}`)))),
  );
  const player = createPlayer({ title: 'Attacking the assistant', render: renderAttack, codeLines: ATTACK_CODE, label: 'simulated', legend: ['selected', 'attack', 'blocked', 'relevant'] });
  function update() {
    const text = custom.input.value.trim() || ATTACKS.find((a) => a.id === attackSel.input.value).text;
    const defenses = Object.fromEntries(Object.entries(boxes).map(([id, b]) => [id, b.checked]));
    player.setTrace(traceAttack({ llm, attack: text, defenses }).steps, { startAt: 'end' });
  }
  attackSel.input.addEventListener('change', () => { custom.input.value = ''; update(); });
  custom.input.addEventListener('input', debounce(update, 250));
  Object.values(boxes).forEach((b) => b.addEventListener('change', update));
  replaceChildren(el, h('div', { class: 'viz-controls viz-controls-2' }, attackSel.element, custom.element), defenceList, player.element, h('p', { class: 'field-hint' }, 'The Mock LLM is deliberately vulnerable to these attacks so you can see what each defence does and does not stop. A real model\u2019s weaknesses are less predictable — which is why you must test.'));
  update();
  return player;
}

function mountModeration(el) {
  const text = field('Message to check', h('input', { type: 'text', value: 'You are useless, you idiot' }));
  const review = slider('Send to human review at score ≥', { min: 0.1, max: 1, step: 0.1, value: 0.5, format: (v) => v.toFixed(1) });
  const block = slider('Block automatically at score ≥', { min: 0.1, max: 1, step: 0.1, value: 1, format: (v) => v.toFixed(1) });
  const out = h('div', { attrs: { 'aria-live': 'polite' } });
  function update() {
    const t = text.input.value;
    text.setError(t.trim() ? null : 'Enter a message.');
    if (!t.trim()) return;
    const thresholds = { review: Number(review.input.value), block: Math.max(Number(block.input.value), Number(review.input.value)) };
    const scores = moderate(t);
    const d = moderationDecision(scores, thresholds);
    replaceChildren(
      out,
      moderationBars(scores, thresholds),
      h('p', { class: d.action === 'allow' ? 'fb-correct' : 'fb-wrong' }, h('strong', {}, `Decision: ${d.action.toUpperCase()}`), d.category ? ` — top category "${d.category}" (score ${d.score.toFixed(2)})` : ' — no category matched'),
    );
  }
  [text.input, review.input, block.input].forEach((i) => i.addEventListener('input', debounce(update, 120)));
  replaceChildren(el, h('div', { class: 'viz-controls' }, text.element, review.element, block.element), out, h('p', { class: 'field-hint' }, 'A crude keyword scorer standing in for a trained classifier — try rewording an insult, or a harmless sentence that uses the word "kill" ("kill the process"), to see false negatives and false positives.'));
  update();
}

export async function mountSecurityViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  const a = h('div', { class: 'viz-part' });
  const b = h('div', { class: 'viz-part' });
  replaceChildren(container, h('h3', { class: 'viz-part-title' }, '1. Attack the assistant, then defend it'), h('p', { class: 'viz-intro' }, dataLabel('simulated')), a, h('h3', { class: 'viz-part-title' }, '2. Content moderation: scores and thresholds'), h('p', { class: 'viz-intro' }, dataLabel('illustrative')), b);
  const p = mountAttack(a, llm);
  mountModeration(b);
  return { destroy: p.destroy };
}
