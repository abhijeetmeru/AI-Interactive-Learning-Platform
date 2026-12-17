// Next-token sampling visualization: controls + Player + renderer.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, slider, debounce, parseIntIn } from '../form.js';
import { dataLabel } from '../components.js';
import { traceSampling, sampleMany } from '../../engine/sampling.js';
import { FRUIT_LOGITS } from '../../engine/mock-llm/scenarios.js';
import { renderSampling } from '../../visualizations/sampling.js';

export const SAMPLING_CODE = [
  'const logits = model.nextTokenScores(prompt); // one score per candidate',
  'const scaled = logits.map((x) => x / temperature);',
  'const probs = softmax(scaled);',
  'const kept = topP(probs, p); // smallest set adding up to ≥ p',
  'const final = renormalize(kept);',
  'const token = pick(final, rng()); // draw a random number',
];

const DEFAULT_CANDIDATES = FRUIT_LOGITS.tokens.map((t, i) => `${t} ${FRUIT_LOGITS.logits[i]}`).join('\n');

/** Parse "word score" lines. @returns {{ tokens: string[], logits: number[] } | { error: string }} */
export function parseCandidates(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 12) return { error: 'Enter between 2 and 12 lines, each a word followed by its score, e.g. "apple 5".' };
  const tokens = [];
  const logits = [];
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^(.+?)\s+(-?\d+(?:\.\d+)?)$/);
    if (!m) return { error: `Line ${i + 1} ("${line}") should be a word, a space, then a number.` };
    if (tokens.includes(m[1])) return { error: `"${m[1]}" appears twice.` };
    if (Math.abs(Number(m[2])) > 50) return { error: `Line ${i + 1}: keep scores between −50 and 50.` };
    tokens.push(m[1]);
    logits.push(Number(m[2]));
  }
  return { tokens, logits };
}

export function mountSamplingViz(container) {
  const temp = slider('Temperature', { min: 0, max: 2, step: 0.1, value: 1, format: (v) => v.toFixed(1) });
  const topP = slider('Top-p', { min: 0.05, max: 1, step: 0.05, value: 1, format: (v) => v.toFixed(2) });
  const seed = field('Random seed', h('input', { type: 'number', value: '1', min: '0', max: '9999', inputMode: 'numeric' }), {
    hint: 'Same seed + same settings = same draw, every time.',
  });
  const cands = field('Candidate next words and their scores (logits)', h('textarea', { rows: 6, value: DEFAULT_CANDIDATES, spellcheck: false }), {
    hint: 'One per line: word, space, score. Illustrative numbers, not from a real model.',
  });
  const counts = h('div', { class: 'draws' });

  const player = createPlayer({ title: 'Prompt: "Name a fruit" → next word', render: renderSampling, codeLines: SAMPLING_CODE, label: 'illustrative', legend: ['selected', 'relevant', 'irrelevant'] });

  function update() {
    const parsed = parseCandidates(cands.input.value);
    cands.setError(parsed.error ?? null);
    const s = parseIntIn(seed.input.value, { min: 0, max: 9999, name: 'Seed' });
    seed.setError(s.error ?? null);
    if (parsed.error || s.error) return;
    const params = { ...parsed, temperature: Number(temp.input.value), topP: Number(topP.input.value), seed: s.value };
    player.setTrace(traceSampling(params).steps, { startAt: player.index });
    const many = sampleMany({ ...params, n: 20 });
    replaceChildren(
      counts,
      h('p', { class: 'viz-caption' }, `20 draws at these settings (seed ${s.value}): `, dataLabel('illustrative')),
      h(
        'ol',
        { class: 'draw-chart' },
        parsed.tokens.map((t) =>
          h(
            'li',
            { attrs: { 'aria-label': `${t}: ${many.counts[t]} of 20` } },
            h('span', { class: 'bar-label' }, t),
            h('span', { class: 'bar-track', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'bar-fill', style: `width:${(many.counts[t] / 20) * 100}%` })),
            h('span', { class: 'bar-value' }, String(many.counts[t])),
          ),
        ),
      ),
    );
  }
  const debounced = debounce(update, 120);
  for (const el of [temp.input, topP.input, seed.input, cands.input]) el.addEventListener('input', debounced);

  replaceChildren(
    container,
    h('div', { class: 'viz-controls' }, temp.element, topP.element, seed.element, h('details', { class: 'viz-advanced' }, h('summary', {}, 'Edit the candidate words'), cands.element)),
    player.element,
    counts,
  );
  update();
  return { destroy: player.destroy };
}
