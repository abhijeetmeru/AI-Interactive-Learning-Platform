// Renderer: BPE training. Draws one step of engine/tokenizer/bpe.js#trainBPE.

import { h, replaceChildren } from '../modules/dom.js';
import { encodeWord, END } from '../engine/tokenizer/bpe.js';

const chip = (text, highlighted, extra = '') =>
  h('span', { class: ['tok-chip', highlighted && 'is-selected', extra] }, text === END ? '_' : text.replaceAll(END, '_'));

/**
 * @param {{ getTestWord: () => string }} opts
 * @returns {(stage: HTMLElement, step: any) => void}
 */
export function createBpeRenderer({ getTestWord }) {
  return function renderBpe(stage, step) {
    const { words, candidates, merge, merges, vocab } = step.state;
    const newToken = merge ? merge.a + merge.b : null;
    const testWord = getTestWord();
    const encoded = testWord ? encodeWord(testWord, merges) : [];

    replaceChildren(
      stage,
      h(
        'div',
        { class: 'bpe-grid' },
        h(
          'div',
          { class: 'bpe-panel' },
          h('p', { class: 'viz-caption' }, merge ? 'Pair counts before this merge' : 'Most frequent neighbouring pairs'),
          h(
            'table',
            { class: 'mini-table' },
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Pair'), h('th', { scope: 'col' }, 'Count'))),
            h(
              'tbody',
              {},
              candidates.map((c, i) => {
                const isChosen = merge && i === 0;
                return h(
                  'tr',
                  { class: isChosen ? 'is-selected' : '' },
                  h('td', {}, chip(c.a, false), ' + ', chip(c.b, false), isChosen && h('span', { class: 'visually-hidden' }, ' (merged)')),
                  h('td', {}, String(c.count), isChosen && h('span', { class: 'viz-text-selected', attrs: { 'aria-hidden': 'true' } }, ' ●')),
                );
              }),
            ),
          ),
        ),
        h(
          'div',
          { class: 'bpe-panel bpe-words' },
          h('p', { class: 'viz-caption' }, 'Corpus, split into current tokens'),
          h(
            'ul',
            { class: 'bpe-word-list' },
            words.map((w) =>
              h(
                'li',
                {},
                h('span', { class: 'bpe-count' }, `×${w.count}`),
                h('span', { class: 'tok-row', attrs: { 'aria-label': `${w.word}: ${w.symbols.join(' ')}` } }, w.symbols.map((s) => chip(s, s === newToken))),
              ),
            ),
          ),
        ),
      ),
      testWord &&
        h(
          'div',
          { class: 'bpe-test' },
          h('p', { class: 'viz-caption' }, `"${testWord}" with the ${merges.length} merge${merges.length === 1 ? '' : 's'} learned so far → ${encoded.length} token${encoded.length === 1 ? '' : 's'}`),
          h('span', { class: 'tok-row', attrs: { 'aria-label': encoded.join(' ') } }, encoded.map((s) => chip(s, s === newToken))),
        ),
      h(
        'details',
        { class: 'bpe-vocab' },
        h('summary', {}, `Vocabulary (${vocab.length} tokens)`),
        h('span', { class: 'tok-row' }, vocab.map((v) => chip(v, v === newToken))),
      ),
    );
  };
}
