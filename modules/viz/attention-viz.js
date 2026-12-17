// Self-attention visualization: preset sentences with hand-made q/k/v vectors,
// pick a word, step through q·k → ÷√d → softmax → weighted sum. The vectors
// are editable (custom parameters).

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce } from '../form.js';
import { traceAttention } from '../../engine/attention.js';
import { ATTENTION_PRESETS } from '../../data/attention-presets.js';
import { createAttentionRenderer } from '../../visualizations/attention.js';

export const ATTENTION_CODE = [
  'const q = Q[i]; // the word we follow',
  'const scores = K.map((k) => dot(q, k));',
  'const scaled = scores.map((s) => s / Math.sqrt(d));',
  'const weights = softmax(scaled); // later tokens masked out',
  'const output = sum(weights[j] * V[j]);',
];

const vecText = (p) => p.tokens.map((t, i) => `${t}: ${p.Q[i].join(' ')} | ${p.K[i].join(' ')} | ${p.V[i].join(' ')}`).join('\n');

/** Parse "token: q q q | k k k | v v v" lines. */
export function parseVectors(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 14) return { error: 'Use 2 to 14 lines, one per token.' };
  const tokens = [];
  const Q = [];
  const K = [];
  const V = [];
  let dim = null;
  for (const [n, line] of lines.entries()) {
    const m = line.match(/^(.+?):\s*(.+)\|(.+)\|(.+)$/);
    if (!m) return { error: `Line ${n + 1} should look like "word: 1 0 0 | 0 1 0 | 0 0 1".` };
    const parts = [m[2], m[3], m[4]].map((p) => p.trim().split(/\s+/).map(Number));
    if (parts.some((p) => p.some((x) => !Number.isFinite(x) || Math.abs(x) > 10))) return { error: `Line ${n + 1}: use numbers between −10 and 10.` };
    if (dim === null) dim = parts[0].length;
    if (parts.some((p) => p.length !== dim)) return { error: `Line ${n + 1}: every vector needs ${dim} numbers.` };
    tokens.push(m[1].trim());
    Q.push(parts[0]);
    K.push(parts[1]);
    V.push(parts[2]);
  }
  return { tokens, Q, K, V };
}

export function mountAttentionViz(container) {
  let preset = ATTENTION_PRESETS[0];
  let query = preset.focus;
  const presetSel = field('Sentence', h('select', {}, ATTENTION_PRESETS.map((p) => h('option', { value: p.id }, p.sentence))));
  const causal = h('input', { type: 'checkbox', checked: true });
  const causalField = h('label', { class: 'check-field' }, causal, ' Causal mask (only look back, like text-generating models)');
  const vectors = field('Vectors per token — query | key | value', h('textarea', { rows: 10, value: vecText(preset), spellcheck: false }), {
    hint: 'Illustrative numbers. Edit them and watch the weights change.',
  });
  const note = h('p', { class: 'field-hint' });
  const renderer = createAttentionRenderer({ onPick: (i) => ((query = i), update({ keepStep: true })) });
  const player = createPlayer({ title: 'Self-attention, step by step', render: renderer, codeLines: ATTENTION_CODE, label: 'illustrative', legend: ['selected'] });

  function update({ keepStep = false } = {}) {
    const parsed = parseVectors(vectors.input.value);
    vectors.setError(parsed.error ?? null);
    if (parsed.error) return;
    if (query >= parsed.tokens.length) query = parsed.tokens.length - 1;
    const { steps } = traceAttention({ ...parsed, causal: causal.checked, query });
    player.setTrace(steps, { startAt: keepStep ? player.index : 0 });
    note.textContent = preset.note ?? '';
  }
  presetSel.input.addEventListener('change', () => {
    preset = ATTENTION_PRESETS.find((p) => p.id === presetSel.input.value);
    query = preset.focus;
    vectors.input.value = vecText(preset);
    update();
  });
  causal.addEventListener('change', () => update({ keepStep: true }));
  vectors.input.addEventListener('input', debounce(() => update({ keepStep: true }), 250));

  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'Every word decides how much to "look at" every earlier word. Follow "it" and see where its attention goes — then click other words.'),
    h('div', { class: 'viz-controls viz-controls-2' }, presetSel.element, causalField, h('details', { class: 'viz-advanced' }, h('summary', {}, 'Edit the vectors'), vectors.element)),
    note,
    player.element,
    h('p', { class: 'field-hint' }, 'Simplification: real models compute q, k and v by multiplying each word’s vector by learned matrices, run dozens of attention "heads" in parallel and stack many layers. Words here are whole tokens; a real tokenizer might split "didn’t".'),
  );
  update();
  return { destroy: player.destroy };
}
