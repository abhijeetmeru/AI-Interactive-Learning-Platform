// Chunking visualization: pick a document and a strategy, step through the chunks.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce, parseIntIn } from '../form.js';
import { traceChunking } from '../../engine/chunking.js';
import { ACME_DOCUMENTS, documentAsText } from '../../data/acme/corpus.js';
import { renderChunking } from '../../visualizations/chunking.js';

export const CHUNKING_CODE = [
  'const words = document.split(/\\s+/);',
  'for (const chunk of chunker(words, options)) chunks.push(chunk);',
  'return chunks; // each chunk is embedded and stored separately',
];

const STRATEGIES = [
  { id: 'fixed', label: 'Fixed size (words)' },
  { id: 'sentence', label: 'Sentences' },
  { id: 'heading', label: 'Headings (sections)' },
];

export function mountChunkingViz(container) {
  const docSel = field(
    'Document',
    h('select', {}, ACME_DOCUMENTS.map((d) => h('option', { value: d.id }, d.title)), h('option', { value: '__custom' }, 'My own text…')),
  );
  const custom = field('Your text', h('textarea', { rows: 6, value: '' }), { hint: 'Use lines starting with "# " or "## " for headings.' });
  custom.element.hidden = true;
  const strategy = field('Strategy', h('select', {}, STRATEGIES.map((s) => h('option', { value: s.id }, s.label))));
  const size = field('Chunk size (words)', h('input', { type: 'number', min: '5', max: '500', value: '60', inputMode: 'numeric' }));
  const overlap = field('Overlap (words)', h('input', { type: 'number', min: '0', max: '499', value: '10', inputMode: 'numeric' }));
  const maxWords = field('Max words per chunk', h('input', { type: 'number', min: '5', max: '500', value: '60', inputMode: 'numeric' }));
  const overlapS = field('Overlap (sentences)', h('input', { type: 'number', min: '0', max: '5', value: '0', inputMode: 'numeric' }));

  const player = createPlayer({ title: 'Cutting a document into chunks', render: renderChunking, codeLines: CHUNKING_CODE, label: null, legend: ['selected'] });

  function syncVisibility() {
    const s = strategy.input.value;
    size.element.hidden = s !== 'fixed';
    overlap.element.hidden = s !== 'fixed';
    maxWords.element.hidden = s !== 'sentence';
    overlapS.element.hidden = s !== 'sentence';
    custom.element.hidden = docSel.input.value !== '__custom';
  }

  function update() {
    if (docSel.input.value === '__custom' && custom.input.value.trim() === '') custom.input.value = documentAsText('city-3-manual');
    syncVisibility();
    for (const f of [size, overlap, maxWords, overlapS, custom]) f.setError(null);
    const s = strategy.input.value;
    const text = docSel.input.value === '__custom' ? custom.input.value : documentAsText(docSel.input.value);
    const opts = { strategy: s };
    if (s === 'fixed') {
      const a = parseIntIn(size.input.value, { min: 5, max: 500, name: 'Chunk size' });
      const b = parseIntIn(overlap.input.value, { min: 0, max: 499, name: 'Overlap' });
      size.setError(a.error ?? null);
      overlap.setError(b.error ?? null);
      if (a.error || b.error) return;
      if (b.value >= a.value) return overlap.setError('Overlap must be smaller than the chunk size.');
      Object.assign(opts, { size: a.value, overlap: b.value });
    } else if (s === 'sentence') {
      const a = parseIntIn(maxWords.input.value, { min: 5, max: 500, name: 'Max words' });
      const b = parseIntIn(overlapS.input.value, { min: 0, max: 5, name: 'Sentence overlap' });
      maxWords.setError(a.error ?? null);
      overlapS.setError(b.error ?? null);
      if (a.error || b.error) return;
      Object.assign(opts, { maxWords: a.value, overlapSentences: b.value });
    }
    try {
      player.setTrace(traceChunking(text, opts).steps, { startAt: 'end' });
    } catch (e) {
      custom.setError(e.message);
    }
  }
  const debounced = debounce(update, 200);
  for (const f of [docSel, strategy]) f.input.addEventListener('change', update);
  for (const f of [size, overlap, maxWords, overlapS, custom]) f.input.addEventListener('input', debounced);

  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'The same document cut three ways. Striped text belongs to two chunks (overlap). Watch where fixed-size chunks cut through sentences.'),
    h('div', { class: 'viz-controls viz-controls-3' }, docSel.element, strategy.element, size.element, overlap.element, maxWords.element, overlapS.element, custom.element),
    player.element,
  );
  update();
  return { destroy: player.destroy };
}
