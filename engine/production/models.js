// Module 19: the two illustrative models every lesson in the module uses, and
// how a simulated request turns into cost, latency and a correct or wrong
// answer. Nothing here is a real model or a real price: prices are the
// course's illustrative defaults (the large model uses the course-wide
// $1 / $4 per million tokens), and quality and speed are invented so the
// trade-offs are visible. Learners replace the prices with real ones.

import { requestCost } from '../cost.js';
import { createRng, hashString } from '../random.js';

/** A well-mixed uniform number in [0, 1) from any key parts (same parts → same number). */
export const uniform = (...parts) => createRng(hashString(parts.join(':')))();

/** Illustrative model tiers. Prices are dollars per million tokens. */
export const MODELS = Object.freeze({
  small: Object.freeze({ id: 'small', label: 'Small model', inputPrice: 0.1, outputPrice: 0.4, ttftMs: 180, msPerOutputToken: 6, contextWindow: 32768 }),
  large: Object.freeze({ id: 'large', label: 'Large model', inputPrice: 1, outputPrice: 4, ttftMs: 420, msPerOutputToken: 18, contextWindow: 200000 }),
});

/**
 * Probability that a model answers a request of this difficulty correctly
 * (simulated). The small model is nearly as good on easy questions and much
 * worse on hard ones.
 */
export function quality(model, difficulty) {
  if (model === 'small') return Math.max(0, 0.985 - 0.9 * difficulty);
  if (model === 'large') return Math.max(0, 0.975 - 0.18 * difficulty);
  throw new RangeError(`unknown model ${model}`);
}

/**
 * Whether a model answers this request correctly. Every request carries one
 * fixed uniform draw u, so a request the small model gets right is (almost
 * always) one the large model gets right too, as with real models of the same
 * family.
 */
export const isCorrect = (req, model) => req.u < quality(model, req.difficulty);

/** Cost in dollars of one call. prices: { small: {inputPrice, outputPrice}, large: … } to override. */
export function callCost(model, inputTokens, outputTokens, prices = MODELS) {
  const p = prices[model] ?? MODELS[model];
  return requestCost({ inputTokens, outputTokens, inputPricePerMillion: p.inputPrice, outputPricePerMillion: p.outputPrice }).total;
}

/** Simulated latency in ms of one call: first token, then each output token. */
export const callLatency = (model, outputTokens) => MODELS[model].ttftMs + MODELS[model].msPerOutputToken * outputTokens;

/** Cost, latency and correctness of answering `req` with `model`. */
export function answer(req, model, prices) {
  return { model, cost: callCost(model, req.inputTokens, req.outputTokens, prices), latencyMs: callLatency(model, req.outputTokens), correct: isCorrect(req, model) };
}

/** Percentile (nearest rank) of a list of numbers. */
export function pct(xs, p) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

export const sum = (xs) => xs.reduce((a, b) => a + b, 0);
export const avg = (xs) => (xs.length ? sum(xs) / xs.length : 0);
export const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d;
