// Trace for the citations visualization: number the sources, get a cited
// answer, check each citation, show readable labels. State shape (drawn by
// visualizations/better-retrieval.js):
//
//   state = { question, sources: [{ n, label, text, cited }],
//             sentences: [{ sentence, cites, status?, reason? }], rendered: string|null }

import { makeStep } from './trace.js';
import { parseCitedAnswer, verifyCitations, renderCitations } from './citations.js';

/**
 * @param {{ question: string, sources: { n: number, label: string, text: string }[], answer: string, mode?: 'overlap'|'quote' }} o
 */
export function traceCitations({ question, sources, answer, mode = 'overlap' }) {
  const parsed = parseCitedAnswer(answer);
  const result = verifyCitations(answer, sources, { mode });
  const cited = new Set(parsed.flatMap((p) => p.cites));
  const src = (withCited) => sources.map((s) => ({ n: s.n, label: s.label, text: s.text, cited: withCited && cited.has(s.n) }));
  const statusCount = { supported: result.supported, unsupported: result.unsupported, invalid: result.invalid, uncited: result.uncited };
  const steps = [
    makeStep({ state: { question, sources: src(false), sentences: [], rendered: null }, operation: 'number the sources in the prompt', codeLine: 1, highlights: sources.map((s) => s.n), metrics: { sources: sources.length }, explanation: 'Each retrieved passage gets a number. The model is told to answer only from these and to cite the number after every sentence.' }),
    makeStep({ state: { question, sources: src(true), sentences: parsed.map((p) => ({ ...p })), rendered: null }, operation: 'split the answer into sentences and their [n] marks', codeLine: 2, highlights: [...cited], metrics: { sentences: parsed.length, 'citation marks': parsed.reduce((a, p) => a + p.cites.length, 0) }, explanation: 'Code reads the answer back: which sentence cites which source. A citation is only a claim by the model until it is checked.' }),
    makeStep({
      state: { question, sources: src(true), sentences: result.sentences.map((s) => ({ ...s })), rendered: null },
      operation: mode === 'quote' ? 'check each sentence appears word for word in its source' : 'check each cited source supports its sentence',
      codeLine: 3,
      highlights: result.sentences.map((_, i) => i),
      metrics: statusCount,
      explanation:
        mode === 'quote'
          ? 'Quote check: the sentence must appear word for word in a cited source. Strict, so honest paraphrases fail too.'
          : 'Overlap check: a cited source must contain every number in the sentence and at least half of its content words. Invalid numbers and missing citations are caught too.',
    }),
    makeStep({
      state: { question, sources: src(true), sentences: result.sentences.map((s) => ({ ...s })), rendered: renderCitations(answer, sources) },
      operation: 'show readable citations',
      codeLine: 4,
      highlights: [],
      metrics: { ...statusCount, 'answer passes': result.ok ? 'yes' : 'no' },
      explanation: result.ok ? 'Every claim is backed by the source it cites, so the [n] marks become labels a reader can follow.' : 'At least one sentence failed the check. Show it flagged, drop it, or ask the model again; do not present it as sourced.',
    }),
  ];
  return { steps, result };
}
