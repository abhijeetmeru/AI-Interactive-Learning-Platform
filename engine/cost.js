// Token cost arithmetic. Prices are always supplied by the caller (the learner
// enters real prices); the app never states real prices as fact.

/**
 * Cost of one request.
 * @param {{ inputTokens: number, outputTokens: number, inputPricePerMillion: number, outputPricePerMillion: number,
 *           cachedInputTokens?: number, cachedInputPricePerMillion?: number }} p
 * @returns {{ inputCost: number, outputCost: number, cachedCost: number, total: number }}
 */
export function requestCost({
  inputTokens,
  outputTokens,
  inputPricePerMillion,
  outputPricePerMillion,
  cachedInputTokens = 0,
  cachedInputPricePerMillion = inputPricePerMillion,
}) {
  for (const [k, v] of Object.entries({ inputTokens, outputTokens, inputPricePerMillion, outputPricePerMillion, cachedInputTokens, cachedInputPricePerMillion })) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${k} must be a non-negative number`);
  }
  if (cachedInputTokens > inputTokens) throw new RangeError('cachedInputTokens cannot exceed inputTokens');
  const uncached = inputTokens - cachedInputTokens;
  const inputCost = (uncached * inputPricePerMillion) / 1e6;
  const cachedCost = (cachedInputTokens * cachedInputPricePerMillion) / 1e6;
  const outputCost = (outputTokens * outputPricePerMillion) / 1e6;
  return { inputCost, outputCost, cachedCost, total: inputCost + cachedCost + outputCost };
}

/**
 * Illustrative default prices used only until the learner types real ones.
 * Deliberately round numbers, shown with an "Illustrative" label.
 */
export const ILLUSTRATIVE_PRICES = Object.freeze({ inputPricePerMillion: 1, outputPricePerMillion: 4 });

/** Format a currency amount with enough precision for tiny per-request costs. */
export function formatCost(amount, currency = '$') {
  if (amount === 0) return `${currency}0`;
  if (amount < 0.01) return `${currency}${amount.toPrecision(2)}`;
  return `${currency}${amount.toFixed(amount < 1 ? 4 : 2)}`;
}
