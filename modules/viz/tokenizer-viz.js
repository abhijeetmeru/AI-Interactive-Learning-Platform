// Tokenizer visualization: (1) a real tokenizer on your text, with counts and
// a cost estimate; (2) BPE training on a toy corpus, stepped in the Player.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce, parseIntIn } from '../form.js';
import { dataLabel } from '../components.js';
import { loadRealTokenizer, REAL_TOKENIZER_NAME } from '../../engine/tokenizer/real.js';
import { trainBPE, TOY_CORPUS } from '../../engine/tokenizer/bpe.js';
import { requestCost, formatCost, ILLUSTRATIVE_PRICES } from '../../engine/cost.js';
import { createBpeRenderer } from '../../visualizations/bpe.js';

export const BPE_CODE = [
  "let words = corpus.map((w) => [...w, '_']); // start from characters",
  'for (let m = 0; m < numMerges; m++) {',
  '  const [a, b] = mostFrequentPair(words);',
  '  words = words.map((w) => merge(w, a, b));',
  '  merges.push([a, b]);',
  '}',
];

const SAMPLE_TEXT = 'Acme Cycles ships unbelievable e-bikes from Pune. Delivery costs ₹1,200 — or is it free? 🚲';

function mountRealTokenizer(container) {
  const text = field('Your text', h('textarea', { rows: 3, value: SAMPLE_TEXT }));
  const price = field('Price per 1 million input tokens ($)', h('input', { type: 'number', min: '0', step: '0.01', value: String(ILLUSTRATIVE_PRICES.inputPricePerMillion) }), {
    hint: 'Type the real price from your provider. The default is illustrative.',
  });
  const out = h('div', { class: 'tok-output', attrs: { 'aria-live': 'polite' } }, h('p', { class: 'muted' }, 'Loading tokenizer (≈2 MB, once)…'));
  let tk = null;

  function update() {
    if (!tk) return;
    const value = text.input.value;
    if (value.length > 20000) {
      text.setError('Please keep it under 20,000 characters.');
      return;
    }
    text.setError(null);
    const p = Number(price.input.value);
    price.setError(price.input.value === '' || !(p >= 0) ? 'Enter a price of 0 or more.' : null);
    const tokens = tk.tokenize(value);
    const words = (value.match(/\S+/g) ?? []).length;
    const cost = p >= 0 ? requestCost({ inputTokens: tokens.length, outputTokens: 0, inputPricePerMillion: p, outputPricePerMillion: 0 }).total : null;
    replaceChildren(
      out,
      h(
        'dl',
        { class: 'stat-row stat-row-sm' },
        [
          ['characters', value.length],
          ['words', words],
          ['tokens', tokens.length],
          ['characters per token', tokens.length ? (value.length / tokens.length).toFixed(1) : '–'],
        ].map(([k, v]) => h('div', { class: 'stat' }, h('dt', {}, k), h('dd', {}, String(v)))),
      ),
      h(
        'p',
        { class: 'tok-cost' },
        cost === null ? '' : `Sending this as input would cost ${formatCost(cost)} at $${p} per million tokens. `,
        Number(price.input.value) === ILLUSTRATIVE_PRICES.inputPricePerMillion && dataLabel('illustrative'),
      ),
      h(
        'p',
        { class: 'tok-chips', attrs: { 'aria-label': `${tokens.length} tokens` } },
        tokens.map((t, i) =>
          h(
            'span',
            { class: 'tok-real', dataset: { c: String(i % 6) }, title: `Token ID ${t.id}` },
            h('span', { class: 'tok-real-text' }, t.text.replaceAll(' ', '·').replaceAll('\n', '↵') || '∅'),
            h('span', { class: 'tok-real-id' }, String(t.id)),
          ),
        ),
      ),
      h('p', { class: 'field-hint' }, '“·” marks a space; “�” is part of a character split across tokens.'),
    );
  }

  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, `A real tokenizer: OpenAI’s ${REAL_TOKENIZER_NAME} encoding. Other model families split text differently, so counts vary between models.`),
    h('div', { class: 'viz-controls viz-controls-2' }, text.element, price.element),
    out,
  );
  const debounced = debounce(update, 100);
  text.input.addEventListener('input', debounced);
  price.input.addEventListener('input', debounced);
  loadRealTokenizer()
    .then((t) => {
      tk = t;
      update();
    })
    .catch(() => replaceChildren(out, h('p', { class: 'field-error' }, 'The tokenizer data could not be loaded. Check that the app is served by a local web server.')));
}

function mountBpe(container) {
  const corpus = field('Training text (toy corpus)', h('textarea', { rows: 3, value: TOY_CORPUS, spellcheck: false }), { hint: 'Letters a–z only are used; repeat words to make them frequent.' });
  const merges = field('Number of merges', h('input', { type: 'number', min: '0', max: '60', value: '17', inputMode: 'numeric' }));
  const word = field('Word to encode', h('input', { type: 'text', value: 'unbelievable', spellcheck: false }));

  const renderer = createBpeRenderer({ getTestWord: () => (word.input.value.toLowerCase().match(/[a-z]+/) ?? [''])[0] });
  const player = createPlayer({ title: 'How BPE learns tokens', render: renderer, codeLines: BPE_CODE, label: 'illustrative', legend: ['selected'] });

  function update() {
    const m = parseIntIn(merges.input.value, { min: 0, max: 60, name: 'Number of merges' });
    merges.setError(m.error ?? null);
    if (m.error) return;
    try {
      const { steps } = trainBPE(corpus.input.value, m.value);
      corpus.setError(null);
      player.setTrace(steps, { startAt: 'end' });
    } catch (e) {
      corpus.setError(e.message);
    }
  }
  const debounced = debounce(update, 200);
  corpus.input.addEventListener('input', debounced);
  merges.input.addEventListener('input', debounced);
  word.input.addEventListener('input', debounce(() => player.goTo(player.index), 100));

  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'Byte-Pair Encoding builds a vocabulary by repeatedly merging the most frequent pair of neighbouring symbols. Step through the merges and watch "unbelievable" become fewer, longer tokens.'),
    h('div', { class: 'viz-controls viz-controls-3' }, corpus.element, merges.element, word.element),
    player.element,
    h('p', { class: 'field-hint' }, 'Simplification: real tokenizers work on bytes, split text with a regular expression first, and learn 100,000+ merges from huge corpora.'),
  );
  update();
  return player;
}

export function mountTokenizerViz(container) {
  const real = h('div', { class: 'viz-part' });
  const bpe = h('div', { class: 'viz-part' });
  replaceChildren(container, h('h3', { class: 'viz-part-title' }, '1. Tokenize your own text'), real, h('h3', { class: 'viz-part-title' }, '2. Step through BPE training'), bpe);
  mountRealTokenizer(real);
  const player = mountBpe(bpe);
  return { destroy: player.destroy };
}
