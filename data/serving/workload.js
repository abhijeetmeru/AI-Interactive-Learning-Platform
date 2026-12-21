// Simulated traffic for Acme Cycles' self-hosted support assistant, used by
// the Module 18 serving simulator. Everything here is invented: request
// kinds, their sizes, the mix and the arrival rate are illustrative, chosen
// to look like a support chat (short questions, order lookups with tool
// results, answers grounded in retrieved pages, ticket summaries). Arrivals
// are random (a Poisson process) but seeded, so every run is identical.
//
// Each request's prompt is described as parts [source, tokens]; requests
// whose prompts start with the same parts share a prefix, which is what
// prefix caching can reuse.

import { createRng, hashString } from '../../engine/random.js';

/** Tokens in the support agent's v3 system prompt and tool definitions (Module 16), counted with the course tokenizer. */
export const SYSTEM_TOKENS = 505;

/** Request kinds: share of traffic, extra prompt tokens after the system prompt, output tokens. */
export const KINDS = Object.freeze({
  faq: Object.freeze({ label: 'Short question', share: 0.4, prompt: [20, 80], output: [40, 160] }),
  order: Object.freeze({ label: 'Order help with tool results', share: 0.3, prompt: [210, 550], output: [60, 200] }),
  rag: Object.freeze({ label: 'Answer from retrieved pages', share: 0.2, prompt: [1200, 2800], output: [150, 450] }),
  summary: Object.freeze({ label: 'Summarize a ticket thread', share: 0.1, prompt: [2000, 4000], output: [80, 250] }),
});

const between = (rng, [lo, hi]) => lo + Math.floor(rng() * (hi - lo + 1));

function pickKind(rng, kinds) {
  const u = rng();
  let acc = 0;
  for (const [k, v] of Object.entries(kinds)) {
    acc += v.share;
    if (u < acc) return k;
  }
  return Object.keys(kinds).at(-1);
}

/**
 * Generate requests.
 * @param {{ n?: number, ratePerSec?: number, seed?: string, systemTokens?: number, sharedSystem?: boolean, maxTokens?: number, kinds?: object, burst?: boolean }} o
 *   burst: every request arrives at time 0 (an offline batch job).
 * @returns {{ id: string, kind: string, arrival: number, promptTokens: number, outputTokens: number, maxTokens: number, parts: [string, number][] }[]}
 */
export function acmeTraffic({ n = 200, ratePerSec = 8, seed = 'acme-chat', systemTokens = SYSTEM_TOKENS, sharedSystem = true, maxTokens = 1024, kinds = KINDS, burst = false } = {}) {
  const rng = createRng(hashString(seed));
  const out = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    if (!burst && i > 0) t += (-Math.log(1 - rng()) / ratePerSec) * 1000;
    const kind = pickKind(rng, kinds);
    const extra = between(rng, kinds[kind].prompt);
    const outputTokens = Math.min(maxTokens, between(rng, kinds[kind].output));
    const id = `r${i + 1}`;
    const parts = [[sharedSystem ? 'system' : `system-${id}`, systemTokens], [`user-${id}`, extra]];
    out.push({ id, kind, arrival: burst ? 0 : Math.round(t * 1000) / 1000, promptTokens: systemTokens + extra, outputTokens, maxTokens, parts });
  }
  return out;
}

/** A handful of hand-written requests for step-by-step visualizations (prompt and output lengths in tokens). */
export const SMALL_BATCH = Object.freeze([
  Object.freeze({ id: 'A', arrival: 0, promptTokens: 40, outputTokens: 12 }),
  Object.freeze({ id: 'B', arrival: 0, promptTokens: 24, outputTokens: 3 }),
  Object.freeze({ id: 'C', arrival: 0, promptTokens: 56, outputTokens: 6 }),
  Object.freeze({ id: 'D', arrival: 0, promptTokens: 32, outputTokens: 4 }),
  Object.freeze({ id: 'E', arrival: 5, promptTokens: 20, outputTokens: 5 }),
  Object.freeze({ id: 'F', arrival: 10, promptTokens: 48, outputTokens: 8 }),
  Object.freeze({ id: 'G', arrival: 15, promptTokens: 28, outputTokens: 3 }),
]);
