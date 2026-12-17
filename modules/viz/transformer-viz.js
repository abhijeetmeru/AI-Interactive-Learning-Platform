// Transformer visualization: a prompt flows through embeddings and N layers
// (attention + MLP) to a next-token prediction. Plus a parameter calculator.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, slider, parseIntIn } from '../form.js';
import { dataLabel } from '../components.js';
import { traceForwardPass, FORWARD_PRESETS, transformerParams, weightMemoryBytes } from '../../engine/transformer.js';
import { renderTransformer } from '../../visualizations/transformer.js';

export const TRANSFORMER_CODE = [
  'let x = tokens.map((t, i) => embed(t) + position(i));',
  'for (const layer of layers) {',
  '  x = x + attention(x); // tokens share information',
  '  x = x + mlp(x);       // each token refined on its own',
  '}',
  'const probs = softmax(x.at(-1) · vocabulary); // next token',
];

const fmtBig = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} billion` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : n.toLocaleString('en-US'));

function mountCalculator(el) {
  const inputs = {
    layers: field('Layers', h('input', { type: 'number', value: '12', min: '1', max: '200' })),
    dModel: field('Vector size (d_model)', h('input', { type: 'number', value: '768', min: '8', max: '32768' })),
    vocab: field('Vocabulary size', h('input', { type: 'number', value: '50257', min: '10', max: '1000000' })),
    positions: field('Learned positions', h('input', { type: 'number', value: '1024', min: '0', max: '1000000' }), { hint: '0 if the model uses rotary positions (no learned table).' }),
  };
  const out = h('div', { class: 'calc-out', attrs: { 'aria-live': 'polite' } });
  const rules = { layers: [1, 200], dModel: [8, 32768], vocab: [10, 1000000], positions: [0, 1000000] };
  function update() {
    const v = {};
    for (const [k, f] of Object.entries(inputs)) {
      const r = parseIntIn(f.input.value, { min: rules[k][0], max: rules[k][1], name: f.element.querySelector('label').textContent });
      f.setError(r.error ?? null);
      if (r.error) return;
      v[k] = r.value;
    }
    const p = transformerParams(v);
    replaceChildren(
      out,
      h(
        'dl',
        { class: 'pg-metric-row' },
        [
          ['per layer (12·d²)', fmtBig(p.perLayer)],
          ['all layers', fmtBig(p.layersTotal)],
          ['embeddings', fmtBig(p.embeddings)],
          ['total ≈', fmtBig(p.total)],
          ['memory at 16-bit', `${(weightMemoryBytes(p.total) / 1e9).toFixed(2)} GB`],
        ].map(([k, val]) => h('div', {}, h('dt', {}, k), h('dd', {}, val))),
      ),
      h('p', { class: 'field-hint' }, 'Defaults match GPT-2 small (published size: 124 million). The formula ignores biases and layer-norm weights, and assumes an MLP 4× wider than d_model — real architectures vary.'),
    );
  }
  Object.values(inputs).forEach((f) => f.input.addEventListener('input', update));
  replaceChildren(el, h('div', { class: 'viz-controls' }, Object.values(inputs).map((f) => f.element)), out);
  update();
}

export function mountTransformerViz(container) {
  const promptSel = field('Prompt', h('select', {}, FORWARD_PRESETS.map((p) => h('option', { value: p.id }, p.prompt))));
  const layers = slider('Layers', { min: 1, max: 6, step: 1, value: 3 });
  const player = createPlayer({ title: 'One forward pass: the assembly line', render: renderTransformer, codeLines: TRANSFORMER_CODE, label: 'illustrative', legend: ['selected'] });
  function update() {
    const p = FORWARD_PRESETS.find((x) => x.id === promptSel.input.value);
    const { steps } = traceForwardPass({ tokens: p.prompt.split(' '), layers: Number(layers.input.value), candidates: p.candidates });
    player.setTrace(steps);
  }
  promptSel.input.addEventListener('change', update);
  layers.input.addEventListener('input', update);
  const calc = h('div', { class: 'viz-part' });
  replaceChildren(
    container,
    h('h3', { class: 'viz-part-title' }, '1. Follow a prompt through the layers'),
    h('p', { class: 'viz-intro' }, 'Vectors stay one-per-token all the way through; every layer updates every vector; only the last token’s vector predicts what comes next.'),
    h('div', { class: 'viz-controls viz-controls-2' }, promptSel.element, layers.element),
    player.element,
    h('p', { class: 'field-hint' }, 'The weights in this demo are random, so the colours carry no meaning — real models learn their weights from huge amounts of text. Words are shown as whole tokens, and the final probabilities are illustrative.'),
    h('h3', { class: 'viz-part-title' }, '2. How many parameters?'),
    h('p', { class: 'viz-intro' }, 'Most of a model’s size is in its layers: about 12·d² numbers per layer.', ' ', dataLabel('illustrative')),
    calc,
  );
  mountCalculator(calc);
  update();
  return { destroy: player.destroy };
}
