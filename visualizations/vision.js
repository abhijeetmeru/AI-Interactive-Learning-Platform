// Renderer: a multimodal request — the bill (drawn as a receipt), the tile
// grid, token counts, and the answer.

import { h, replaceChildren } from '../modules/dom.js';
import { SAMPLE_BILL, billTotals } from '../engine/multimodal.js';

function receipt() {
  const t = billTotals();
  return h(
    'div',
    { class: 'receipt', attrs: { role: 'img', 'aria-label': `Restaurant bill: ${SAMPLE_BILL.items.map((i) => `${i.name} ₹${i.amount}`).join(', ')}, GST ₹${t.tax}, total ₹${t.total}` } },
    h('p', { class: 'receipt-title' }, SAMPLE_BILL.restaurant),
    h('ul', {}, SAMPLE_BILL.items.map((i) => h('li', {}, h('span', {}, i.name), h('span', {}, `₹${i.amount}`)))),
    h('p', { class: 'receipt-line' }, h('span', {}, 'Subtotal'), h('span', {}, `₹${t.subtotal}`)),
    h('p', { class: 'receipt-line' }, h('span', {}, `GST ${Math.round(SAMPLE_BILL.taxRate * 100)}%`), h('span', {}, `₹${t.tax}`)),
    h('p', { class: 'receipt-line receipt-total' }, h('span', {}, 'TOTAL'), h('span', {}, `₹${t.total}`)),
  );
}

export function renderVision(stage, step) {
  const { img, stage: phase, qTokens, question, response, ocr } = step.state;
  const showTiles = ['tiles', 'text', 'answer'].includes(phase);
  const blur = Math.max(img.width, img.height) < 600;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'vision-grid' },
      h(
        'div',
        { class: ['vision-photo', blur && 'is-blurry'], style: `--tx:${img.tilesX};--ty:${img.tilesY}` },
        receipt(),
        showTiles && h('div', { class: 'vision-tiles', attrs: { 'aria-hidden': 'true' } }, Array.from({ length: img.tiles }, (_, i) => h('span', {}, String(i + 1)))),
      ),
      h(
        'div',
        { class: 'vision-side' },
        h('dl', { class: 'pc-metrics' }, [['image', `${img.width} × ${img.height}`], ['tiles', String(img.tiles)], ['image tokens', String(img.tokens)], ['question tokens', String(qTokens)]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
        h('div', { class: 'pc-msg pc-user' }, h('span', { class: 'pc-role' }, 'user'), h('span', { class: 'pc-text' }, `[image] ${question}`)),
        ocr && h('details', { class: 'vision-ocr' }, h('summary', {}, 'What the model "reads" (simulated)'), h('pre', {}, ocr)),
        response && h('div', { class: 'pc-answer' }, h('span', { class: 'pc-role' }, 'assistant'), h('pre', { class: 'pc-answer-text' }, response.content)),
      ),
    ),
  );
}
