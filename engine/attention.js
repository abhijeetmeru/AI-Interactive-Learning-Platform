// Scaled dot-product self-attention on tiny, hand-checkable numbers.
//
// For every token i:  score(i, j) = (q_i · k_j) / √d      (how relevant token j is to token i)
//                     weights(i)  = softmax over j of score(i, j)   (masked: j ≤ i in a causal model)
//                     output(i)   = Σ_j weights(i, j) · v_j          (a blend of the tokens it attends to)
// Real models compute q, k, v by multiplying each token's vector by learned
// matrices, use many heads in parallel and many layers. The arithmetic per
// head is exactly this.

import { dot } from './math/vector.js';
import { softmax } from './sampling.js';
import { makeStep } from './trace.js';

/**
 * @param {{ tokens: string[], Q: number[][], K: number[][], V: number[][], causal?: boolean }} input
 * @returns {{ scores: (number|null)[][], weights: number[][], outputs: number[][], d: number }}
 *   scores[i][j] is null where the causal mask hides token j from token i.
 */
export function selfAttention({ tokens, Q, K, V, causal = true }) {
  const n = tokens.length;
  if (![Q, K, V].every((m) => m.length === n)) throw new RangeError('Q, K and V need one row per token');
  const d = K[0].length;
  const scale = Math.sqrt(d);
  const scores = [];
  const weights = [];
  const outputs = [];
  for (let i = 0; i < n; i++) {
    const row = K.map((k, j) => (causal && j > i ? null : dot(Q[i], k) / scale));
    const visible = row.map((s, j) => [s, j]).filter(([s]) => s !== null);
    const probs = softmax(visible.map(([s]) => s));
    const w = new Array(n).fill(0);
    visible.forEach(([, j], idx) => (w[j] = probs[idx]));
    const out = new Array(V[0].length).fill(0);
    w.forEach((wj, j) => V[j].forEach((x, c) => (out[c] += wj * x)));
    scores.push(row);
    weights.push(w);
    outputs.push(out);
  }
  return { scores, weights, outputs, d };
}

/** Index of the token that token `i` attends to most (ties → earliest). */
export function strongestLink(weights, i) {
  const row = weights[i];
  return row.indexOf(Math.max(...row));
}

const fmt = (x) => (x === null ? '–' : x.toFixed(2));

/**
 * Trace of attention for ONE query token, step by step.
 * State: { tokens, query, rawScores, scaled, weights, output, allWeights }
 */
export function traceAttention({ tokens, Q, K, V, causal = true, query }) {
  if (!(query >= 0 && query < tokens.length)) throw new RangeError('Pick a token in the sentence');
  const full = selfAttention({ tokens, Q, K, V, causal });
  const d = full.d;
  const raw = K.map((k, j) => (causal && j > query ? null : dot(Q[query], k)));
  const scaled = full.scores[query];
  const weights = full.weights[query];
  const output = full.outputs[query];
  const top = strongestLink(full.weights, query);
  const base = { tokens, query, rawScores: null, scaled: null, weights: null, output: null, allWeights: full.weights, causal };
  const steps = [];
  steps.push(
    makeStep({
      state: base,
      operation: 'pick a token',
      codeLine: 1,
      highlights: [query],
      metrics: { tokens: tokens.length, 'vector size (d)': d },
      explanation: `We follow "${tokens[query]}". Like every token, it has a query vector q ("what am I looking for?"), a key vector k ("what do I contain?") and a value vector v ("what do I pass on?").`,
    }),
  );
  steps.push(
    makeStep({
      state: { ...base, rawScores: raw },
      operation: 'query · key for every token',
      codeLine: 2,
      highlights: raw.map((s, j) => (s === null ? null : j)).filter((j) => j !== null),
      metrics: { tokens: tokens.length, 'vector size (d)': d, [`q·k with "${tokens[top]}"`]: fmt(raw[top]) },
      explanation:
        `Multiply "${tokens[query]}"'s query with each token's key (a dot product). A bigger number means "this token is relevant to me".` +
        (causal && query < tokens.length - 1 ? ' Tokens after it are hidden (–): a text-generating model may only look back.' : ''),
    }),
  );
  steps.push(
    makeStep({
      state: { ...base, rawScores: raw, scaled },
      operation: `divide by √d = ${Math.sqrt(d).toFixed(2)}`,
      codeLine: 3,
      highlights: [top],
      metrics: { tokens: tokens.length, '√d': Math.sqrt(d).toFixed(2) },
      explanation: `Divide every score by √${d}. With long vectors, dot products grow large and softmax would put almost everything on one token; scaling keeps the scores in a sensible range.`,
    }),
  );
  steps.push(
    makeStep({
      state: { ...base, rawScores: raw, scaled, weights },
      operation: 'softmax → attention weights',
      codeLine: 4,
      highlights: [top],
      metrics: { tokens: tokens.length, [`weight on "${tokens[top]}"`]: `${(weights[top] * 100).toFixed(1)}%` },
      explanation: `Softmax turns the scores into weights that add up to 100%. "${tokens[query]}" puts ${(weights[top] * 100).toFixed(0)}% of its attention on "${tokens[top]}".`,
    }),
  );
  steps.push(
    makeStep({
      state: { ...base, rawScores: raw, scaled, weights, output },
      operation: 'weighted sum of values',
      codeLine: 5,
      highlights: [top],
      metrics: { tokens: tokens.length, output: `[${output.map((x) => x.toFixed(2)).join(', ')}]` },
      explanation: `The new vector for "${tokens[query]}" is a blend of the value vectors, weighted by attention — so it now carries information from "${tokens[top]}". The next layer works with this enriched vector.`,
    }),
  );
  return { steps, result: { weights, output, top, all: full } };
}
