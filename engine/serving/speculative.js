// Speculative decoding, implemented exactly as Leviathan et al. (2023) and
// Chen et al. (2023) describe it, on two small "language models" that the
// browser can run: word n-gram models built from the Acme corpus. The
// TARGET is a trigram model (the "big" model whose outputs we want); the
// DRAFT is a cruder bigram or unigram model (the "small" model). They are
// toys — real targets and drafts are neural networks — but the algorithm,
// the acceptance rule, the proof that outputs follow the target's
// distribution and the expected-speedup formula are the real ones.
//
//   draft γ tokens x1..xγ from q (cheap, one after another)
//   run the target once on all of them → p1..p(γ+1)
//   accept xi while r ≤ p(xi)/q(xi), r ~ U(0,1)
//   at the first rejection sample from norm(max(0, p − q)) and stop;
//   if all γ are accepted, sample one more token from p(γ+1).
//
// Timing uses the performance model in hardware.js: checking γ + 1 tokens
// in one target pass costs about the same as generating one token while
// decoding is limited by memory bandwidth, which is where the speedup comes
// from.

import { allPassages } from '../../data/acme/corpus.js';
import { createRng, hashString } from '../random.js';
import { stepTime, MODEL } from './hardware.js';
import { makeStep } from '../trace.js';

/** Words and punctuation of the Acme passages (all but HR-only ones), lower-cased. */
export function corpusTokens() {
  const text = allPassages()
    .filter((p) => p.access !== 'hr')
    .map((p) => p.text)
    .join(' \n ');
  return text.toLowerCase().match(/[a-z0-9₹]+(?:['’.,-][a-z0-9]+)*|[.,;:!?()]/g) ?? [];
}

/**
 * An interpolated n-gram model: p(w | context) = Σ λk · P_k(w | last k−1 words) + λ0 / |V|.
 * @param {string[]} tokens training text
 * @param {number[]} lambdas [uniform, unigram, bigram, trigram] weights (sum to 1)
 */
export function ngramModel(tokens, lambdas, name) {
  const vocab = [...new Set(tokens)].sort();
  const index = new Map(vocab.map((w, i) => [w, i]));
  const V = vocab.length;
  const ids = tokens.map((t) => index.get(t));
  const uni = new Float64Array(V);
  const bi = new Map();
  const tri = new Map();
  const bump = (m, key, id) => {
    let row = m.get(key);
    if (!row) m.set(key, (row = new Map()));
    row.set(id, (row.get(id) ?? 0) + 1);
  };
  ids.forEach((id, i) => {
    uni[id] += 1;
    if (i >= 1) bump(bi, ids[i - 1], id);
    if (i >= 2) bump(tri, `${ids[i - 2]} ${ids[i - 1]}`, id);
  });
  const total = ids.length;
  const cache = new Map();
  function dist(ctx) {
    const a = ctx.length >= 2 ? ctx[ctx.length - 2] : null;
    const b = ctx.length >= 1 ? ctx[ctx.length - 1] : null;
    const key = `${a} ${b}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const [l0, l1, l2, l3] = lambdas;
    const p = new Float64Array(V);
    for (let w = 0; w < V; w++) p[w] = l0 / V + (l1 * uni[w]) / total;
    const add = (row, weight) => {
      if (!row || !weight) return false;
      let n = 0;
      for (const c of row.values()) n += c;
      for (const [w, c] of row) p[w] += (weight * c) / n;
      return true;
    };
    // back off: weight of a missing context goes to the lower orders
    let spare = 0;
    if (!add(b === null ? null : bi.get(b), l2)) spare += l2;
    if (!add(a === null ? null : tri.get(key), l3)) spare += l3;
    if (spare) {
      const s = 1 - spare;
      for (let w = 0; w < V; w++) p[w] /= s;
    }
    cache.set(key, p);
    return p;
  }
  return { name, vocab, index, V, dist, lambdas };
}

let models = null;
/** The target and the drafts, built once. */
export function speculativeModels() {
  if (models) return models;
  const toks = corpusTokens();
  models = {
    tokens: toks,
    target: ngramModel(toks, [0.001, 0.049, 0.2, 0.75], 'target (trigram)'),
    drafts: {
      bigram: ngramModel(toks, [0.01, 0.29, 0.7, 0], 'draft (bigram)'),
      unigram: ngramModel(toks, [0.05, 0.95, 0, 0], 'draft (unigram)'),
    },
  };
  models.drafts.same = models.target;
  return models;
}

export const DRAFT_LABELS = Object.freeze({ bigram: 'Bigram draft (decent)', unigram: 'Unigram draft (weak)', same: 'Draft = target (perfect)' });

/** Apply temperature: p^(1/T), renormalized; T = 0 → all mass on the most likely token. */
export function withTemperature(p, T) {
  if (T === 1) return p;
  const out = new Float64Array(p.length);
  if (T === 0) {
    let best = 0;
    for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
    out[best] = 1;
    return out;
  }
  let s = 0;
  for (let i = 0; i < p.length; i++) s += (out[i] = p[i] ** (1 / T));
  for (let i = 0; i < p.length; i++) out[i] /= s;
  return out;
}

function sample(p, rng) {
  const u = rng();
  let acc = 0;
  for (let i = 0; i < p.length; i++) {
    acc += p[i];
    if (u < acc) return i;
  }
  return p.length - 1;
}

/**
 * One speculative decoding step.
 * @returns {{ drafted: number[], accepted: number, emitted: number[], resampled: boolean, ratios: number[] }}
 */
export function speculativeStep({ target, draft, ctx, gamma, rng, temperature = 1 }) {
  const drafted = [];
  const qs = [];
  const c = [...ctx];
  for (let i = 0; i < gamma; i++) {
    const q = withTemperature(draft.dist(c), temperature);
    const x = sample(q, rng);
    drafted.push(x);
    qs.push(q);
    c.push(x);
  }
  // one target pass scores every drafted position plus one more
  const ps = [];
  for (let i = 0; i <= gamma; i++) ps.push(withTemperature(target.dist([...ctx, ...drafted.slice(0, i)]), temperature));
  const emitted = [];
  const ratios = [];
  for (let i = 0; i < gamma; i++) {
    const x = drafted[i];
    const ratio = qs[i][x] > 0 ? ps[i][x] / qs[i][x] : 0;
    ratios.push(ratio);
    const r = rng();
    if (r <= ratio) {
      emitted.push(x);
      continue;
    }
    // rejected: sample from the leftover distribution norm(max(0, p − q))
    const left = new Float64Array(target.V);
    let s = 0;
    for (let w = 0; w < target.V; w++) s += (left[w] = Math.max(0, ps[i][w] - qs[i][w]));
    if (s > 0) for (let w = 0; w < target.V; w++) left[w] /= s;
    emitted.push(s > 0 ? sample(left, rng) : sample(ps[i], rng));
    return { drafted, accepted: i, emitted, resampled: true, ratios };
  }
  emitted.push(sample(ps[gamma], rng));
  return { drafted, accepted: gamma, emitted, resampled: false, ratios };
}

export const START = Object.freeze(['the', 'city']);

/**
 * Generate text with the target alone or with speculative decoding.
 * @param {{ method?: 'plain'|'speculative', gamma?: number, draft?: string, tokens?: number, seed?: string, temperature?: number, prompt?: string[] }} o
 */
export function generate({ method = 'speculative', gamma = 4, draft = 'bigram', tokens = 200, seed = 'spec', temperature = 1, prompt = START } = {}) {
  const m = speculativeModels();
  const rng = createRng(hashString(`${seed}|${method}|${gamma}|${draft}|${temperature}`));
  const ctx = prompt.map((w) => m.target.index.get(w));
  const out = [];
  const iterations = [];
  let targetCalls = 0;
  let draftCalls = 0;
  let accepted = 0;
  let rejections = 0;
  while (out.length < tokens) {
    if (method === 'plain') {
      out.push(sample(withTemperature(m.target.dist([...ctx, ...out]), temperature), rng));
      targetCalls += 1;
      continue;
    }
    const step = speculativeStep({ target: m.target, draft: m.drafts[draft], ctx: [...ctx, ...out], gamma, rng, temperature });
    targetCalls += 1;
    draftCalls += gamma;
    accepted += step.accepted;
    if (step.resampled) rejections += 1;
    iterations.push({ drafted: step.drafted.map((i) => m.target.vocab[i]), accepted: step.accepted, emitted: step.emitted.map((i) => m.target.vocab[i]), resampled: step.resampled });
    out.push(...step.emitted);
  }
  const words = out.slice(0, tokens).map((i) => m.target.vocab[i]);
  const alpha = accepted + rejections ? accepted / (accepted + rejections) : 1;
  return { method, gamma, draft, temperature, words, text: words.join(' ').replace(/ ([.,;:!?)])/g, '$1'), targetCalls, draftCalls, iterations, accepted, rejections, alpha, tokensPerTargetCall: out.length / targetCalls };
}

/** Expected tokens per target pass: (1 − α^(γ+1)) / (1 − α). */
export function expectedTokens(alpha, gamma) {
  return alpha >= 1 ? gamma + 1 : (1 - alpha ** (gamma + 1)) / (1 - alpha);
}

/** Leviathan et al.'s walltime improvement: (1 − α^(γ+1)) / ((1 − α)(γc + 1)). */
export function improvementFactor(alpha, gamma, c) {
  return expectedTokens(alpha, gamma) / (gamma * c + 1);
}

/** Best γ (1–12) for a given α and cost ratio c. */
export function bestGamma(alpha, c) {
  let best = { gamma: 1, factor: improvementFactor(alpha, 1, c) };
  for (let g = 2; g <= 12; g++) {
    const f = improvementFactor(alpha, g, c);
    if (f > best.factor) best = { gamma: g, factor: f };
  }
  return best;
}

/**
 * Check that speculative sampling reproduces the target's distribution:
 * draw the first emitted token many times from one context and compare
 * frequencies with p (target) and q (draft) by total variation distance.
 */
export function distributionCheck({ draft = 'bigram', gamma = 4, samples = 20000, seed = 'dist', context = ['the', 'rear'], temperature = 1 } = {}) {
  const m = speculativeModels();
  const ctx = context.map((w) => m.target.index.get(w));
  const rng = createRng(hashString(seed));
  const counts = new Float64Array(m.target.V);
  for (let s = 0; s < samples; s++) counts[speculativeStep({ target: m.target, draft: m.drafts[draft], ctx, gamma, rng, temperature }).emitted[0]] += 1;
  const p = withTemperature(m.target.dist(ctx), temperature);
  const q = withTemperature(m.drafts[draft].dist(ctx), temperature);
  let tvP = 0;
  let tvQ = 0;
  let pq = 0;
  let minPQ = 0;
  for (let w = 0; w < m.target.V; w++) {
    const f = counts[w] / samples;
    tvP += Math.abs(f - p[w]);
    tvQ += Math.abs(f - q[w]);
    pq += Math.abs(p[w] - q[w]);
    minPQ += Math.min(p[w], q[w]);
  }
  // the noise floor: the same number of draws straight from p
  const direct = new Float64Array(m.target.V);
  for (let s = 0; s < samples; s++) direct[sample(p, rng)] += 1;
  let tvDirect = 0;
  for (let w = 0; w < m.target.V; w++) tvDirect += Math.abs(direct[w] / samples - p[w]);
  const top = [...p.keys()]
    .sort((a, b) => p[b] - p[a])
    .slice(0, 6)
    .map((w) => ({ word: m.target.vocab[w], target: p[w], draft: q[w], observed: counts[w] / samples }));
  return { samples, tvToTarget: tvP / 2, tvToDraft: tvQ / 2, tvTargetDraft: pq / 2, tvDirect: tvDirect / 2, alphaHere: minPQ, top };
}

/**
 * Time to generate a result with the performance model.
 * Plain: one decode step per token. Speculative: γ draft steps (each c × a
 * target decode step) + one target pass over γ + 1 tokens per iteration.
 * `batch` sequences decode together, so verification costs grow with it.
 */
export function timing({ targetCalls, tokens, method, gamma = 4, c = 0.05, batch = 1, context = 500, gpu = 'gpu-24' }) {
  const decode = stepTime({ decode: Array(batch).fill(context) }, { gpu }).ms;
  if (method === 'plain') return { ms: tokens * decode, msPerToken: decode, decodeMs: decode };
  const verify = stepTime({ prefill: Array.from({ length: batch }, () => ({ start: context, tokens: gamma + 1 })) }, { gpu }).ms;
  const ms = targetCalls * (gamma * c * decode + verify);
  return { ms, msPerToken: ms / tokens, decodeMs: decode, verifyMs: verify };
}

/** Speedup of speculative decoding over plain decoding at several batch sizes (α, γ fixed). */
export function batchSpeedup({ alpha, gamma = 4, c = 0.05, batches = [1, 8, 32, 64, 128, 256], context = 500, gpu = 'gpu-24' }) {
  const perToken = expectedTokens(alpha, gamma);
  return batches.map((batch) => {
    const decode = stepTime({ decode: Array(batch).fill(context) }, { gpu }).ms;
    const verify = stepTime({ prefill: Array.from({ length: batch }, () => ({ start: context, tokens: gamma + 1 })) }, { gpu }).ms;
    const spec = (gamma * c * decode + verify) / perToken;
    return { batch, plainMs: decode, specMs: spec, speedup: decode / spec, verifyOverDecode: verify / decode };
  });
}

/**
 * Prompt-lookup (n-gram) drafting with greedy verification on a known
 * output: when the target's answer copies long stretches of the prompt (an
 * edit, a summary with quotes), the last n output tokens are looked up in
 * the prompt and the k tokens that followed them there become the draft.
 * Under greedy decoding the target's output is fixed, so a draft token is
 * accepted exactly when it equals the target's next token.
 * @param {{ source: number[], output: number[], n?: number, k?: number }} o token ids
 */
export function promptLookup({ source, output, n = 3, k = 5 }) {
  let pos = 0;
  let passes = 0;
  let proposed = 0;
  let accepted = 0;
  const steps = [];
  while (pos < output.length) {
    let draft = [];
    if (pos >= n) {
      const tail = output.slice(pos - n, pos).join(',');
      for (let i = source.length - n - 1; i >= 0; i--) {
        if (source.slice(i, i + n).join(',') === tail) {
          draft = source.slice(i + n, i + n + k);
          break;
        }
      }
    }
    let a = 0;
    while (a < draft.length && pos + a < output.length && draft[a] === output[pos + a]) a += 1;
    passes += 1;
    proposed += draft.length;
    accepted += a;
    const emitted = Math.min(a + 1, output.length - pos);
    steps.push({ pos, draft: draft.length, accepted: a, emitted });
    pos += emitted;
  }
  return { tokens: output.length, passes, proposed, accepted, tokensPerPass: output.length / passes, steps };
}

/** The editing example: a support reply with mistakes, and the corrected version a model returns. */
export const EDIT_TASK = Object.freeze({
  instruction: 'Fix the spelling and grammar in this reply. Change nothing else.',
  source:
    'Hi Asha, thank you for writting to Acme Cycles. Your City 300 was dispatched from our Pune warehouse on Monday and should arive by Thursday. The tracking number is in the email we sent you, and you can follow the parcel on the courier website. If the bike arrives damaged, please take photos before you sign for it and reply to this email within 48 hours so we can arange a replacement. Your frame is covered by a 2-year warrenty and your first service after 300 km is free. Thanks again for chosing Acme!',
  output:
    'Hi Asha, thank you for writing to Acme Cycles. Your City 300 was dispatched from our Pune warehouse on Monday and should arrive by Thursday. The tracking number is in the email we sent you, and you can follow the parcel on the courier website. If the bike arrives damaged, please take photos before you sign for it and reply to this email within 48 hours so we can arrange a replacement. Your frame is covered by a 2-year warranty and your first service after 300 km is free. Thanks again for choosing Acme!',
});

export const SPEC_CODE = [
  'draft γ tokens with the small model: x1..xγ ~ q',
  'run the big model once on all of them: p1..p(γ+1)',
  'for each xi: accept if random ≤ p(xi) / q(xi)',
  'first rejection: sample from norm(max(0, p − q)), stop',
  'all accepted: add one more token from p(γ+1)',
];

/** Trace of speculative decoding, iteration by iteration. */
export function traceSpeculative({ gamma = 4, draft = 'bigram', tokens = 40, seed = 'spec', temperature = 1, c = 0.05 } = {}) {
  const g = generate({ method: 'speculative', gamma, draft, tokens, seed, temperature });
  const plain = generate({ method: 'plain', tokens, seed, temperature });
  const steps = [];
  let made = 0;
  let calls = 0;
  let acc = 0;
  let rej = 0;
  const text = [];
  g.iterations.forEach((it, i) => {
    calls += 1;
    acc += it.accepted;
    if (it.resampled) rej += 1;
    made += it.emitted.length;
    text.push(...it.emitted);
    steps.push(
      makeStep({
        state: { iteration: i + 1, drafted: it.drafted, accepted: it.accepted, emitted: it.emitted, resampled: it.resampled, text: [...text], gamma },
        operation: `pass ${i + 1}: ${it.accepted} of ${gamma} draft tokens accepted`,
        codeLine: it.resampled ? 4 : 5,
        highlights: [i],
        metrics: { 'tokens so far': Math.min(made, tokens), 'big-model passes': calls, 'tokens per pass': (made / calls).toFixed(2), 'acceptance rate α': (acc + rej ? acc / (acc + rej) : 1).toFixed(2) },
        explanation: it.resampled
          ? `The draft proposed "${it.drafted.join(' ')}". The big model agreed with the first ${it.accepted} and rejected "${it.drafted[it.accepted]}", so it sampled "${it.emitted.at(-1)}" from what was left of its own distribution. This pass produced ${it.emitted.length} token${it.emitted.length > 1 ? 's' : ''}.`
          : `All ${gamma} draft tokens ("${it.drafted.join(' ')}") passed the check, and the same big-model pass supplied one more token, "${it.emitted.at(-1)}": ${it.emitted.length} tokens from one pass.`,
      }),
    );
  });
  const tSpec = timing({ targetCalls: g.targetCalls, tokens, method: 'speculative', gamma, c });
  const tPlain = timing({ targetCalls: plain.targetCalls, tokens, method: 'plain' });
  return { steps, result: { ...g, plainCalls: plain.targetCalls, specMs: tSpec.ms, plainMs: tPlain.ms, speedup: tPlain.ms / tSpec.ms } };
}

export { MODEL as SERVED_MODEL };
