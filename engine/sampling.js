// Next-token sampling: logits → temperature → softmax → top-p → random draw.
//
// A model outputs one raw score ("logit") per possible next token. Higher
// logit = more likely. Softmax turns logits into probabilities that add up
// to 1. Temperature reshapes the distribution; top-p (nucleus sampling)
// removes the unlikely tail; then one token is drawn at random.

import { makeStep } from './trace.js';
import { createRng } from './random.js';

/**
 * Softmax: p_i = e^(x_i) / Σ e^(x_j). Subtracting the max first doesn't change
 * the result but avoids overflow for large logits.
 * @param {number[]} logits
 */
export function softmax(logits) {
  if (logits.length === 0) throw new RangeError('softmax needs at least one logit');
  const max = Math.max(...logits);
  const exps = logits.map((x) => Math.exp(x - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

/**
 * Probabilities after temperature T. T = 1 leaves the distribution unchanged;
 * T < 1 sharpens it (the favourite gets even more likely); T > 1 flattens it.
 * T = 0 is defined as greedy decoding: all probability on the highest logit
 * (ties go to the earliest token).
 */
export function applyTemperature(logits, temperature) {
  if (!Number.isFinite(temperature) || temperature < 0) throw new RangeError('temperature must be ≥ 0');
  if (temperature === 0) {
    const best = logits.indexOf(Math.max(...logits));
    return logits.map((_, i) => (i === best ? 1 : 0));
  }
  return softmax(logits.map((x) => x / temperature));
}

/**
 * Top-p (nucleus) filter: sort tokens by probability, keep the smallest set
 * whose probabilities add up to at least p, and renormalize the survivors.
 * @param {number[]} probs
 * @param {number} p in (0, 1]
 * @returns {{ probs: number[], kept: number[], order: number[], cumulative: number[] }}
 *   `probs` is aligned with the input (0 for removed tokens); `order` lists
 *   indices from most to least likely with `cumulative` sums alongside.
 */
export function topPFilter(probs, p) {
  if (!(p > 0 && p <= 1)) throw new RangeError('top-p must be in (0, 1]');
  const order = probs.map((_, i) => i).sort((a, b) => probs[b] - probs[a] || a - b);
  const cumulative = [];
  let running = 0;
  const kept = [];
  for (const i of order) {
    running += probs[i];
    cumulative.push(running);
    kept.push(i);
    if (running >= p - 1e-12) break;
  }
  // cumulative for display covers every token, not just kept ones
  for (let k = cumulative.length; k < order.length; k++) {
    running += probs[order[k]];
    cumulative.push(running);
  }
  const keptMass = kept.reduce((s, i) => s + probs[i], 0);
  const filtered = probs.map((q, i) => (kept.includes(i) ? q / keptMass : 0));
  return { probs: filtered, kept, order, cumulative };
}

/**
 * Pick an index given probabilities and a uniform random number r in [0, 1):
 * walk the cumulative sum until it passes r.
 */
export function sampleIndex(probs, r) {
  if (!(r >= 0 && r < 1)) throw new RangeError('r must be in [0, 1)');
  let running = 0;
  let lastPositive = -1;
  for (let i = 0; i < probs.length; i++) {
    if (probs[i] > 0) lastPositive = i;
    running += probs[i];
    if (r < running) return i;
  }
  return lastPositive; // guards against rounding when r is very close to 1
}

/**
 * One full sampling decision.
 * @param {{ tokens: string[], logits: number[], temperature?: number, topP?: number, seed?: number, r?: number }} o
 *   Pass `r` to fix the random number directly, or `seed` to generate it.
 */
export function sampleNext({ tokens, logits, temperature = 1, topP = 1, seed = 0, r }) {
  if (tokens.length !== logits.length) throw new RangeError('tokens and logits must have the same length');
  const afterTemperature = applyTemperature(logits, temperature);
  const nucleus = topPFilter(afterTemperature, topP);
  const random = r ?? createRng(seed)();
  const index = sampleIndex(nucleus.probs, random);
  return { index, token: tokens[index], random, afterTemperature, final: nucleus.probs, kept: nucleus.kept, order: nucleus.order };
}

/**
 * Sample `n` times with consecutive random numbers from one seed, to show how
 * often each token comes out at a given setting.
 */
export function sampleMany({ tokens, logits, temperature = 1, topP = 1, seed = 0, n = 20 }) {
  const rng = createRng(seed);
  const counts = Object.fromEntries(tokens.map((t) => [t, 0]));
  const sequence = [];
  for (let i = 0; i < n; i++) {
    const { token } = sampleNext({ tokens, logits, temperature, topP, r: rng() });
    counts[token] += 1;
    sequence.push(token);
  }
  return { counts, sequence };
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;

/**
 * Trace of one sampling decision, step by step, for the Player.
 * State per step: { tokens, logits, scaled, probs, cumulative, kept, random, chosen }.
 */
export function traceSampling({ tokens, logits, temperature = 1, topP = 1, seed = 0, r }) {
  const result = sampleNext({ tokens, logits, temperature, topP, seed, r });
  const steps = [];
  const base = { tokens, logits, scaled: null, probs: null, cumulative: null, kept: null, random: null, chosen: null };

  steps.push(
    makeStep({
      state: { ...base },
      operation: 'raw scores (logits)',
      codeLine: 1,
      metrics: { candidates: tokens.length, temperature, topP },
      explanation: `The model gives every candidate token a raw score called a logit. "${tokens[logits.indexOf(Math.max(...logits))]}" has the highest score, but scores are not probabilities yet.`,
    }),
  );

  const scaled = temperature === 0 ? logits.slice() : logits.map((x) => x / temperature);
  steps.push(
    makeStep({
      state: { ...base, scaled },
      operation: temperature === 0 ? 'temperature 0 → greedy' : 'divide by temperature',
      codeLine: 2,
      highlights: tokens.map((_, i) => i),
      metrics: { candidates: tokens.length, temperature, topP },
      explanation:
        temperature === 0
          ? 'Temperature 0 means "always take the top-scoring token" (greedy decoding), so there is no randomness at all.'
          : temperature < 1
            ? `Dividing by ${temperature} (less than 1) stretches the gaps between scores, so the favourite becomes even more likely.`
            : temperature > 1
              ? `Dividing by ${temperature} (more than 1) shrinks the gaps between scores, so unlikely tokens get a bigger share.`
              : 'Temperature 1 leaves the scores unchanged.',
    }),
  );

  const probs = result.afterTemperature;
  steps.push(
    makeStep({
      state: { ...base, scaled, probs },
      operation: 'softmax → probabilities',
      codeLine: 3,
      highlights: [probs.indexOf(Math.max(...probs))],
      metrics: { candidates: tokens.length, temperature, topP, 'top probability': pct(Math.max(...probs)) },
      explanation:
        temperature === 0
          ? `All probability goes to "${tokens[probs.indexOf(1)]}".`
          : 'Softmax turns scores into probabilities: raise e to each score, then divide by the total so they add up to 100%.',
    }),
  );

  const { order, cumulative, kept } = topPFilter(probs, topP);
  steps.push(
    makeStep({
      state: { ...base, scaled, probs, cumulative: order.map((i, k) => ({ index: i, cumulative: cumulative[k] })), kept },
      operation: 'top-p filter',
      codeLine: 4,
      highlights: kept,
      metrics: { candidates: tokens.length, kept: kept.length, temperature, topP },
      explanation:
        topP >= 1
          ? 'Top-p is 1, so every token stays in the running.'
          : `Sorted from most to least likely, the first ${kept.length} token${kept.length === 1 ? '' : 's'} already add up to at least ${pct(topP)}. Everything after that is removed.`,
    }),
  );

  steps.push(
    makeStep({
      state: { ...base, scaled, probs: result.final, cumulative: null, kept },
      operation: 'renormalize',
      codeLine: 5,
      highlights: kept,
      metrics: { candidates: tokens.length, kept: kept.length, temperature, topP },
      explanation: 'The surviving probabilities are scaled up so they again add up to 100%.',
    }),
  );

  steps.push(
    makeStep({
      state: { ...base, scaled, probs: result.final, kept, random: result.random, chosen: result.index },
      operation: 'draw a random number',
      codeLine: 6,
      highlights: [result.index],
      metrics: { candidates: tokens.length, kept: kept.length, temperature, topP, random: result.random.toFixed(3), chosen: result.token },
      explanation:
        temperature === 0
          ? `Greedy decoding picks "${result.token}" every time.`
          : `A random number ${result.random.toFixed(3)} lands inside "${result.token}"'s slice of the 0–1 line, so "${result.token}" is the next token. A different random number could pick a different token.`,
    }),
  );

  return { steps, result };
}
