// Statistics for evaluations: pass rates with a confidence interval, how
// many cases a margin needs, confusion matrices, raw agreement, Cohen's
// kappa, and word overlap. Pure functions, hand-checked in the tests.

/**
 * Wilson score interval for a pass rate (95% by default). Better than
 * "rate ± 1.96·√(rate(1−rate)/n)" for small n and rates near 0 or 1, where
 * that simple formula can go below 0 or above 1.
 * 14 of 24 → rate 0.583, interval ≈ 0.388 to 0.755.
 * @param {number} passes
 * @param {number} n
 * @param {number} [z] 1.96 for 95%
 */
export function wilsonInterval(passes, n, z = 1.96) {
  if (!(n > 0)) throw new RangeError('wilsonInterval needs n > 0');
  if (passes < 0 || passes > n) throw new RangeError('passes must be between 0 and n');
  const p = passes / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { rate: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/**
 * About how many cases give a ±margin interval for a pass rate near p
 * (normal approximation: n = z²·p(1−p)/margin², rounded up).
 * p = 0.8, margin 0.05 → 246 cases.
 */
export function casesForMargin(p, margin, z = 1.96) {
  if (!(margin > 0)) throw new RangeError('margin must be > 0');
  return Math.ceil((z * z * p * (1 - p)) / (margin * margin));
}

/**
 * Confusion matrix of predicted vs actual labels ('pass' is the positive class by default).
 * truePassRate = of the answers humans passed, the share the judge passed too;
 * trueFailRate = of the answers humans failed, the share the judge failed too.
 * @param {string[]} predicted
 * @param {string[]} actual
 */
export function confusion(predicted, actual, positive = 'pass') {
  if (predicted.length !== actual.length) throw new RangeError('label lists must have the same length');
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  predicted.forEach((p, i) => {
    const pp = p === positive;
    const ap = actual[i] === positive;
    if (pp && ap) tp++;
    else if (pp && !ap) fp++;
    else if (!pp && ap) fn++;
    else tn++;
  });
  const n = predicted.length;
  return { tp, fp, fn, tn, n, accuracy: n ? (tp + tn) / n : 0, truePassRate: tp + fn ? tp / (tp + fn) : null, trueFailRate: tn + fp ? tn / (tn + fp) : null };
}

/** Share of items on which two label lists agree. */
export function percentAgreement(a, b) {
  if (a.length !== b.length || a.length === 0) throw new RangeError('label lists must be non-empty and the same length');
  return a.filter((x, i) => x === b[i]).length / a.length;
}

/**
 * Cohen's kappa: agreement corrected for the agreement expected by chance.
 * κ = (pₒ − pₑ) / (1 − pₑ), where pₑ = Σ over labels of (share of a) × (share of b).
 * @param {string[]} a
 * @param {string[]} b
 * @returns {{ po: number, pe: number, kappa: number }}
 */
export function cohensKappa(a, b) {
  const po = percentAgreement(a, b);
  const labels = [...new Set([...a, ...b])];
  const n = a.length;
  const pe = labels.reduce((s, l) => s + (a.filter((x) => x === l).length / n) * (b.filter((x) => x === l).length / n), 0);
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);
  return { po, pe, kappa };
}

/** The Landis and Koch (1977) words for a kappa value: a common rule of thumb, not a standard. */
export function kappaBand(k) {
  if (k < 0) return 'no agreement';
  if (k <= 0.2) return 'slight';
  if (k <= 0.4) return 'fair';
  if (k <= 0.6) return 'moderate';
  if (k <= 0.8) return 'substantial';
  return 'almost perfect';
}

const STOP = new Set(
  'a an the is are was were be been do does did of to in on for at by with and or if it its this that these those my your our their me us them you we they i he she from as about into than then there here so can could should would may might will just also only very any some what which who how when where why has have had not no yes'.split(' '),
);
const NUMBER_WORDS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };

/** Lower-case content words (stop words removed, number words turned into digits, a final "s" dropped). */
export function contentWords(text) {
  const words = String(text).toLowerCase().replace(/[\u2019']/g, '').match(/[a-z0-9]+(?:\.[0-9]+)?/g) ?? [];
  return words
    .map((w) => NUMBER_WORDS[w] ?? w)
    .filter((w) => !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/** Jaccard similarity of two word sets: |A ∩ B| / |A ∪ B|. */
export function jaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Round to a number of decimals (for display and checks). */
export const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
