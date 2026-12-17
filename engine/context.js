// Context windows and the KV cache.
//
// Context window: the model only sees what fits in N tokens (prompt +
// conversation + room for the answer). When a chat grows past that, the app
// must drop or shorten something — commonly the oldest turns.
//
// KV cache: while generating token t, attention needs the keys and values of
// every earlier token. Without a cache they are recomputed every step; with
// a cache each token's K and V are computed once and reused.

import { makeStep } from './trace.js';

/**
 * Fit a conversation into a context window by dropping the oldest
 * non-system messages until it fits (keeping room for the reply).
 * @param {{ role: string, content: string, tokens: number }[]} messages
 * @param {{ window: number, reserveForOutput?: number }} opts
 * @returns {{ kept: number[], dropped: number[], used: number, budget: number }}
 */
export function fitToWindow(messages, { window, reserveForOutput = 0 }) {
  if (!(window > 0)) throw new RangeError('window must be positive');
  const budget = window - reserveForOutput;
  if (budget <= 0) throw new RangeError('reserveForOutput leaves no room for input');
  const kept = messages.map((_, i) => i);
  const dropped = [];
  const total = () => kept.reduce((s, i) => s + messages[i].tokens, 0);
  while (total() > budget) {
    const oldest = kept.find((i) => messages[i].role !== 'system');
    if (oldest === undefined) break; // only system messages left; cannot drop them
    kept.splice(kept.indexOf(oldest), 1);
    dropped.push(oldest);
  }
  return { kept, dropped, used: total(), budget };
}

/**
 * Trace a conversation growing turn by turn inside a fixed window.
 * @param {{ messages: { role: string, content: string }[], window: number, reserveForOutput?: number, countTokens: (s: string) => number, perMessageOverhead?: number }} o
 */
export function traceContextWindow({ messages, window, reserveForOutput = 0, countTokens, perMessageOverhead = 4 }) {
  const withTokens = messages.map((m) => ({ ...m, tokens: countTokens(m.content) + perMessageOverhead }));
  const steps = [];
  for (let n = 1; n <= withTokens.length; n++) {
    const visible = withTokens.slice(0, n);
    const fit = fitToWindow(visible, { window, reserveForOutput });
    const newlyDropped = steps.length ? fit.dropped.filter((i) => !steps.at(-1).state.dropped.includes(i)) : fit.dropped;
    const m = withTokens[n - 1];
    steps.push(
      makeStep({
        state: { messages: withTokens.slice(0, n), kept: fit.kept, dropped: fit.dropped, used: fit.used, window, reserveForOutput, newest: n - 1 },
        operation: `${m.role} message ${n}`,
        codeLine: newlyDropped.length ? 3 : 2,
        highlights: newlyDropped.length ? newlyDropped : [n - 1],
        metrics: { 'tokens in window': `${fit.used} / ${fit.budget}`, 'reserved for reply': reserveForOutput, 'messages dropped': fit.dropped.length },
        explanation: newlyDropped.length
          ? `Adding this ${m.role} message (${m.tokens} tokens) overflows the window, so the oldest message${newlyDropped.length > 1 ? 's' : ''} fell off the desk: "${withTokens[newlyDropped[0]].content.slice(0, 60)}…". The model can no longer see it.`
          : `A ${m.role} message of ${m.tokens} tokens is added. ${fit.used} of ${fit.budget} usable tokens are now in use.`,
      }),
    );
  }
  return { steps, messages: withTokens };
}

/**
 * Work done generating `newTokens` tokens after a prompt of `promptTokens`.
 * Counts how many token positions need their keys/values computed.
 */
export function kvCacheWork({ promptTokens, newTokens }) {
  if (!(promptTokens >= 1 && newTokens >= 1)) throw new RangeError('Need at least 1 prompt token and 1 new token');
  // Step t (1-based) generates token t and attends over promptTokens + t - 1 earlier positions.
  let withoutCache = 0;
  for (let t = 1; t <= newTokens; t++) withoutCache += promptTokens + t - 1;
  const withCache = promptTokens + (newTokens - 1); // prompt once, then one new position per step
  return { withoutCache, withCache, saved: withoutCache - withCache, ratio: withoutCache / withCache };
}

/**
 * KV cache memory per token and for a whole context.
 * bytes per token = 2 (K and V) × layers × kvHeads × headDim × bytesPerValue
 */
export function kvCacheMemory({ layers, kvHeads, headDim, bytesPerValue = 2, tokens = 1 }) {
  const perToken = 2 * layers * kvHeads * headDim * bytesPerValue;
  return { perToken, total: perToken * tokens };
}

/** Trace of generating tokens with and without a KV cache. */
export function traceKvCache({ prompt, generated }) {
  if (prompt.length === 0 || generated.length === 0) throw new RangeError('Need a prompt and at least one generated token');
  const steps = [];
  let without = 0;
  let withC = 0;
  steps.push(
    makeStep({
      state: { prompt, generated, step: 0, cached: [], recomputed: [] },
      operation: 'read the prompt',
      codeLine: 1,
      highlights: prompt.map((_, i) => i),
      metrics: { 'computed without cache': 0, 'computed with cache': 0 },
      explanation: `The prompt has ${prompt.length} tokens. To write the first new token, the model needs a key and a value for each of them.`,
    }),
  );
  for (let t = 1; t <= generated.length; t++) {
    const context = prompt.length + t - 1;
    without += context;
    withC += t === 1 ? prompt.length : 1;
    const all = [...prompt, ...generated.slice(0, t - 1)];
    steps.push(
      makeStep({
        state: { prompt, generated, step: t, cached: t === 1 ? [] : all.map((_, i) => i).slice(0, -1), recomputed: all.map((_, i) => i) },
        operation: `generate "${generated[t - 1]}"`,
        codeLine: t === 1 ? 2 : 3,
        highlights: [prompt.length + t - 1],
        metrics: { 'computed without cache': without, 'computed with cache': withC, saved: without - withC },
        explanation:
          t === 1
            ? `To write "${generated[0]}", attention needs keys and values for all ${context} earlier tokens. With a cache they are stored now; without one they will be recomputed again next step.`
            : `To write "${generated[t - 1]}": without a cache, keys and values for all ${context} earlier tokens are recomputed (running total ${without}). With a cache, only the newest token ("${all.at(-1)}") is computed and the rest are reused (running total ${withC}).`,
      }),
    );
  }
  return { steps, totals: { withoutCache: without, withCache: withC } };
}
