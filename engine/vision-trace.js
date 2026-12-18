// Trace of a multimodal request: an image is resized and cut into tiles,
// tiles become image tokens, text is tokenized, and the (simulated) model
// answers from what it "reads" in the image.

import { makeStep } from './trace.js';
import { imageTokens, billTotals, billAsText, SAMPLE_BILL } from './multimodal.js';

/**
 * @param {{ llm: any, countTokens: (s: string) => number, width: number, height: number, question: string }} o
 */
export function traceImageRequest({ llm, countTokens, width, height, question }) {
  if (!question.trim()) throw new RangeError('Enter a question about the image');
  const img = imageTokens({ width, height });
  const qTokens = countTokens(question);
  const request = { messages: [{ role: 'user', content: [{ type: 'image', image_id: SAMPLE_BILL.id, width, height }, { type: 'text', text: question }] }], temperature: 0 };
  const res = llm.chatSync(request);
  const base = { width, height, img, question, qTokens, response: null, ocr: null };
  const steps = [
    makeStep({
      state: base,
      operation: 'the photo',
      codeLine: 1,
      metrics: { 'photo size': `${width} × ${height} px` },
      explanation: `A ${width} × ${height} photo of the bill is attached to the question.`,
    }),
    makeStep({
      state: { ...base, stage: 'resize' },
      operation: 'resize',
      codeLine: 2,
      metrics: { 'resized to': `${img.width} × ${img.height} px` },
      explanation:
        img.width !== width || img.height !== height
          ? `The image is scaled down to fit a ${2000}-pixel limit (illustrative): ${img.width} × ${img.height}. Extra resolution above the limit costs nothing — and helps nothing.`
          : 'The image is within the size limit, so it is used as it is.',
    }),
    makeStep({
      state: { ...base, stage: 'tiles' },
      operation: 'cut into tiles',
      codeLine: 3,
      highlights: ['tiles'],
      metrics: { tiles: `${img.tilesX} × ${img.tilesY} = ${img.tiles}`, 'image tokens': img.tokens },
      explanation: `It is cut into ${img.tiles} tiles. A vision encoder turns each tile into vectors the language model can read alongside text — here ${img.tokens} image tokens (illustrative formula).`,
    }),
    makeStep({
      state: { ...base, stage: 'text' },
      operation: 'add the question',
      codeLine: 4,
      metrics: { 'image tokens': img.tokens, 'question tokens': qTokens, 'input tokens (incl. overhead)': res.usage.input_tokens },
      explanation: `The question is only ${qTokens} tokens — the picture is ${Math.round(img.tokens / Math.max(qTokens, 1))}× larger. Images are often the most expensive part of a multimodal request.`,
    }),
    makeStep({
      state: { ...base, stage: 'answer', ocr: Math.max(img.width, img.height) >= 600 ? billAsText() : null, response: { content: res.content, usage: res.usage } },
      operation: 'the model answers',
      codeLine: 5,
      highlights: ['answer'],
      metrics: { answer: res.content.length > 40 ? res.content.slice(0, 38) + '…' : res.content, 'output tokens': res.usage.output_tokens },
      explanation: Math.max(img.width, img.height) >= 600 ? `The model reads the line items and does the arithmetic: ${billTotals().subtotal} + ${billTotals().tax} = ${billTotals().total}. (The "reading" is simulated by the Mock LLM.)` : 'At this size the text is unreadable, so a careful model asks for a better photo instead of guessing.',
    }),
  ];
  return { steps, result: { image: img, response: res } };
}
