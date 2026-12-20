// HyDE — Hypothetical Document Embeddings (Gao, Ma, Lin and Callan, 2022).
// Instead of embedding the short question, ask a language model to write a
// pretend answer, embed THAT, and search for real passages near it. The
// pretend answer may contain false details; only its "shape" (vocabulary,
// style, length) is used to find real passages, never its facts.
//
// The paper averages the vectors of several generated documents together
// with the question's own vector. `hydeVector` supports both: the draft
// alone, or the mean of the question and the draft(s).

import { mean, normalize } from '../math/vector.js';

/** The HyDE instruction used by the lessons and recognised by the Mock LLM. */
export const HYDE_INSTRUCTION = 'Write a short passage that answers the question. Write it as if it came from a help article. Do not say that you are unsure.';

/**
 * @param {number[]} questionVector
 * @param {number[][]} draftVectors one or more pretend-answer vectors
 * @param {{ mode?: 'draft' | 'mean' }} [opts] 'draft' = average of the drafts only; 'mean' = average of question and drafts (as in the paper)
 * @returns {number[]} unit-length vector
 */
export function hydeVector(questionVector, draftVectors, { mode = 'mean' } = {}) {
  if (!Array.isArray(draftVectors) || draftVectors.length === 0) throw new RangeError('HyDE needs at least one draft vector');
  const vectors = mode === 'draft' ? draftVectors : [questionVector, ...draftVectors];
  return normalize(mean(vectors));
}
