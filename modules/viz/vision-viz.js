// Multimodal visualization: a photo of a bill plus a question, through
// resizing, tiling, token counting, and a (simulated) answer.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, slider, debounce } from '../form.js';
import { dataLabel } from '../components.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceImageRequest } from '../../engine/vision-trace.js';
import { renderVision } from '../../visualizations/vision.js';

export const VISION_CODE = [
  'const image = { type: "image", image_id, width, height };',
  'const resized = fitWithin(image, maxSide);',
  'const tiles = cutIntoTiles(resized); // → image tokens',
  'const content = [image, { type: "text", text: question }];',
  'const res = await llm.chat({ messages: [{ role: "user", content }] });',
];

export async function mountVisionViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  const w = slider('Photo width (px)', { min: 200, max: 4000, step: 100, value: 1200, format: String });
  const hgt = slider('Photo height (px)', { min: 200, max: 4000, step: 100, value: 2200, format: String });
  const q = field('Question', h('input', { type: 'text', value: "What's the total including tax?" }));
  const player = createPlayer({ title: 'A photo and a question in one request', render: renderVision, codeLines: VISION_CODE, label: 'simulated', legend: ['selected'] });
  function update() {
    const question = q.input.value.trim();
    q.setError(question ? null : 'Enter a question.');
    if (!question) return;
    player.setTrace(traceImageRequest({ llm, countTokens: tk.count, width: Number(w.input.value), height: Number(hgt.input.value), question }).steps, { startAt: player.index || 0 });
  }
  w.input.addEventListener('input', debounce(update, 120));
  hgt.input.addEventListener('input', debounce(update, 120));
  q.input.addEventListener('input', debounce(update, 250));
  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'Change the photo size and watch the image tokens change; make it tiny and see what happens to the answer. ', dataLabel('simulated'), ' ', dataLabel('illustrative')),
    h('div', { class: 'viz-controls viz-controls-3' }, w.element, hgt.element, q.element),
    player.element,
    h('p', { class: 'field-hint' }, 'The Mock LLM cannot see pictures: it "reads" this one known bill from stored data. The tile formula uses made-up round numbers; each provider publishes its own.'),
  );
  update();
  return { destroy: player.destroy };
}
