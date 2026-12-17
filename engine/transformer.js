// Transformer arithmetic that is small enough to check by hand:
//  - parameter counts for a decoder-only transformer (GPT-style)
//  - a toy forward pass ("assembly line") with tiny deterministic weights,
//    used to show how vectors flow through the layers.

import { makeStep } from './trace.js';
import { createRng, hashString } from './random.js';
import { selfAttention } from './attention.js';
import { softmax } from './sampling.js';

/**
 * Approximate parameter count of a decoder-only transformer.
 * Per layer: attention 4·d² (Q, K, V, output projections) + MLP 2·d·(4d) = 12·d²
 * (ignoring small biases and layer-norm weights). Plus token embeddings V·d
 * (often shared with the output layer) and learned positions P·d if used.
 * @param {{ layers: number, dModel: number, vocab: number, positions?: number, mlpRatio?: number }} c
 */
export function transformerParams({ layers, dModel, vocab, positions = 0, mlpRatio = 4 }) {
  const attention = 4 * dModel * dModel;
  const mlp = 2 * dModel * mlpRatio * dModel;
  const perLayer = attention + mlp;
  const embeddings = vocab * dModel + positions * dModel;
  return { attention, mlp, perLayer, layersTotal: perLayer * layers, embeddings, total: perLayer * layers + embeddings };
}

/** Memory needed just to hold the weights: parameters × bytes per parameter (2 for 16-bit). */
export const weightMemoryBytes = (params, bytesPerParam = 2) => params * bytesPerParam;

function randomMatrix(rows, cols, rng, scale) {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => (rng() * 2 - 1) * scale));
}
const matVec = (M, v) => M.map((row) => row.reduce((s, w, i) => s + w * v[i], 0));
const add = (a, b) => a.map((x, i) => x + b[i]);

/**
 * Toy forward pass through `layers` layers with d-dimensional vectors.
 * Weights are pseudo-random (seeded) — the numbers carry no meaning; the
 * point is the SHAPE of the computation: one vector per token, every layer
 * updates every vector (attention mixes tokens, the MLP refines each), and
 * only the last token's final vector is used to predict the next token.
 * @param {{ tokens: string[], layers?: number, d?: number, candidates: { tokens: string[], logits: number[] } }} o
 *   `candidates` are illustrative next-token scores shown at the end.
 */
export function traceForwardPass({ tokens, layers = 3, d = 6, candidates }) {
  if (tokens.length === 0) throw new RangeError('Need at least one token');
  if (tokens.length > 16) throw new RangeError('Keep it to 16 tokens or fewer for the visualization');
  const rng = createRng(hashString(tokens.join('|')) ^ 0x5eed);
  const embed = (t, pos) =>
    Array.from({ length: d }, (_, i) => {
      const r = createRng(hashString(t) + i * 7919)();
      return (r * 2 - 1) * 0.8 + Math.sin((pos + 1) * (i + 1) * 0.7) * 0.2; // token meaning + position
    });
  const W = Array.from({ length: layers }, () => ({
    q: randomMatrix(d, d, rng, 0.5),
    k: randomMatrix(d, d, rng, 0.5),
    v: randomMatrix(d, d, rng, 0.5),
    mlp: randomMatrix(d, d, rng, 0.6),
  }));

  let X = tokens.map((t, i) => embed(t, i));
  const steps = [];
  const snapshot = (label) => ({ label, vectors: X.map((v) => v.map((x) => Number(x.toFixed(3)))) });
  const history = [snapshot('embeddings')];
  steps.push(
    makeStep({
      state: { tokens, history: history.slice(), stage: 'embed', layer: 0, prediction: null },
      operation: 'look up embeddings',
      codeLine: 1,
      highlights: tokens.map((_, i) => i),
      metrics: { tokens: tokens.length, 'vector size': d, layers },
      explanation: `Each of the ${tokens.length} tokens becomes a vector of ${d} numbers (real models use thousands), plus information about its position in the text.`,
    }),
  );

  for (let l = 0; l < layers; l++) {
    const { q, k, v, mlp } = W[l];
    const Q = X.map((x) => matVec(q, x));
    const K = X.map((x) => matVec(k, x));
    const V = X.map((x) => matVec(v, x));
    const att = selfAttention({ tokens, Q, K, V, causal: true });
    X = X.map((x, i) => add(x, att.outputs[i])); // residual: keep what we had, add what attention found
    history.push(snapshot(`layer ${l + 1} · attention`));
    steps.push(
      makeStep({
        state: { tokens, history: history.slice(), stage: 'attention', layer: l + 1, attention: att.weights.map((r) => r.map((x) => Number(x.toFixed(3)))), prediction: null },
        operation: `layer ${l + 1}: attention`,
        codeLine: 3,
        highlights: tokens.map((_, i) => i),
        metrics: { tokens: tokens.length, 'vector size': d, layer: `${l + 1} of ${layers}` },
        explanation: `Layer ${l + 1}, attention: every token looks back at earlier tokens and adds a blend of what it found to its own vector. This is how words share context.`,
      }),
    );
    X = X.map((x) => add(x, matVec(mlp, x).map(Math.tanh)));
    history.push(snapshot(`layer ${l + 1} · MLP`));
    steps.push(
      makeStep({
        state: { tokens, history: history.slice(), stage: 'mlp', layer: l + 1, prediction: null },
        operation: `layer ${l + 1}: feed-forward (MLP)`,
        codeLine: 4,
        highlights: tokens.map((_, i) => i),
        metrics: { tokens: tokens.length, 'vector size': d, layer: `${l + 1} of ${layers}` },
        explanation: `Layer ${l + 1}, feed-forward: each token's vector is refined on its own by a small neural network. Attention moves information between tokens; the MLP processes it.`,
      }),
    );
  }

  const probs = softmax(candidates.logits);
  const order = probs.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
  const prediction = order.map(([p, i]) => ({ token: candidates.tokens[i], p }));
  steps.push(
    makeStep({
      state: { tokens, history: history.slice(), stage: 'predict', layer: layers, prediction },
      operation: 'predict the next token',
      codeLine: 6,
      highlights: [tokens.length - 1],
      metrics: { tokens: tokens.length, 'most likely next': prediction[0].token, probability: `${(prediction[0].p * 100).toFixed(0)}%` },
      explanation: `Only the LAST token's final vector is used: it is compared with every token in the vocabulary to get a score each, and softmax turns scores into probabilities. "${prediction[0].token}" is most likely (${(prediction[0].p * 100).toFixed(0)}%).`,
    }),
  );
  return { steps, prediction, final: X };
}

/** Illustrative next-token scores for the forward-pass demo prompts. */
export const FORWARD_PRESETS = Object.freeze([
  { id: 'cat-sat', prompt: 'The cat sat on the', candidates: { tokens: ['mat', 'floor', 'sofa', 'roof', 'moon'], logits: [3.1, 2.6, 2.2, 1.4, -0.5] } },
  { id: 'acme', prompt: 'Acme Cycles is based in', candidates: { tokens: ['Pune', 'India', 'Mumbai', 'the', 'Paris'], logits: [3.4, 2.5, 1.6, 1.2, -0.8] } },
  { id: 'capital', prompt: 'The capital of France is', candidates: { tokens: ['Paris', 'a', 'located', 'Lyon', 'Berlin'], logits: [4.2, 1.9, 1.5, 0.4, -0.6] } },
]);
