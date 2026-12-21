// Quantization: store numbers with fewer bits. Every method here is real
// and runs on real arrays:
//  - absmax ("symmetric") integer quantization, per tensor or per block,
//  - zero-point ("asymmetric") integer quantization,
//  - NF4, the 4-bit NormalFloat type from QLoRA (Dettmers et al., 2023),
//    with its 16 values copied from bitsandbytes 0.51.0,
//  - keeping a few outliers in 16-bit (the idea behind LLM.int8()),
//  - activation-aware per-channel scaling (the idea behind AWQ).
// Model-size arithmetic counts the bits of the codes plus the scale
// constants each block needs.

import { createRng } from '../random.js';
import { gaussian, randomMatrix, matmul, mse, zeros } from './linalg.js';

/** The 16 NF4 values (QLoRA Appendix E; bitsandbytes `get_4bit_type("nf4")`). */
export const NF4 = Object.freeze([
  -1.0, -0.6961928009986877, -0.5250730514526367, -0.39491748809814453, -0.28444138169288635, -0.18477343022823334, -0.09105003625154495, 0.0, 0.07958029955625534, 0.16093020141124725,
  0.24611230194568634, 0.33791524171829224, 0.44070982933044434, 0.5626170039176941, 0.7229568362236023, 1.0,
]);

/** Bytes per parameter of common number formats. */
export const FORMATS = Object.freeze({ fp32: 4, bf16: 2, fp16: 2, int8: 1, int4: 0.5, nf4: 0.5 });

const roundHalfAway = (x) => Math.sign(x) * Math.round(Math.abs(x));

/**
 * Symmetric (absmax) quantization of one group: scale = qmax / max|x|, q = round(x · scale).
 * @returns {{ codes: number[], scale: number, values: number[] }} values = dequantized numbers
 */
export function absmaxQuantize(xs, bits = 8) {
  const qmax = 2 ** (bits - 1) - 1;
  const absmax = Math.max(...xs.map(Math.abs));
  const scale = absmax === 0 ? 1 : qmax / absmax;
  const codes = xs.map((x) => Math.max(-qmax, Math.min(qmax, roundHalfAway(x * scale))));
  return { codes, scale, absmax, values: codes.map((q) => q / scale) };
}

/**
 * Asymmetric (zero-point) quantization of one group: maps [min, max] onto 0 … 2^bits − 1.
 * @returns {{ codes: number[], step: number, zeroPoint: number, values: number[] }}
 */
export function zeroPointQuantize(xs, bits = 8) {
  const levels = 2 ** bits - 1;
  const lo = Math.min(...xs, 0);
  const hi = Math.max(...xs, 0);
  const step = hi === lo ? 1 : (hi - lo) / levels;
  const zeroPoint = Math.round(-lo / step) || 0;
  const codes = xs.map((x) => Math.max(0, Math.min(levels, Math.round(x / step) + zeroPoint)));
  return { codes, step, zeroPoint, values: codes.map((q) => (q - zeroPoint) * step) };
}

/** NF4 for one group: divide by max|x|, pick the nearest of the 16 NF4 values. */
export function nf4Quantize(xs) {
  const absmax = Math.max(...xs.map(Math.abs));
  const codes = xs.map((x) => {
    const n = absmax === 0 ? 0 : x / absmax;
    let best = 0;
    for (let i = 1; i < 16; i++) if (Math.abs(NF4[i] - n) < Math.abs(NF4[best] - n)) best = i;
    return best;
  });
  return { codes, absmax, values: codes.map((c) => NF4[c] * absmax) };
}

export const METHODS = Object.freeze({
  'int8-tensor': 'int8, one scale for the whole tensor',
  'int4-tensor': 'int4, one scale for the whole tensor',
  'int4-zeropoint': 'int4 with a zero point, whole tensor',
  'int4-block': 'int4, one scale per block of 64',
  'nf4-block': 'NF4, one scale per block of 64',
  'nf4-block-outliers': 'NF4 per block of 64, largest 0.1% kept in 16-bit',
});

/**
 * Quantize a flat array with one of METHODS. Returns the dequantized values
 * and the storage cost in bits per weight (codes + 32-bit constants + outliers).
 */
export function quantizeArray(xs, method = 'int8-tensor', { blockSize = 64, outlierShare = 0.001 } = {}) {
  const n = xs.length;
  const blocks = (fn) => {
    const out = [];
    let groups = 0;
    for (let i = 0; i < n; i += blockSize) {
      out.push(...fn(xs.slice(i, i + blockSize)).values);
      groups++;
    }
    return { values: out, groups };
  };
  switch (method) {
    case 'int8-tensor':
      return { values: absmaxQuantize(xs, 8).values, bitsPerWeight: 8 + 32 / n, method };
    case 'int4-tensor':
      return { values: absmaxQuantize(xs, 4).values, bitsPerWeight: 4 + 32 / n, method };
    case 'int4-zeropoint':
      return { values: zeroPointQuantize(xs, 4).values, bitsPerWeight: 4 + 64 / n, method };
    case 'int4-block': {
      const b = blocks((g) => absmaxQuantize(g, 4));
      return { values: b.values, bitsPerWeight: 4 + (32 * b.groups) / n, method };
    }
    case 'nf4-block': {
      const b = blocks(nf4Quantize);
      return { values: b.values, bitsPerWeight: 4 + (32 * b.groups) / n, method };
    }
    case 'nf4-block-outliers': {
      const k = Math.max(1, Math.round(n * outlierShare));
      const order = xs.map((x, i) => [Math.abs(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      const keep = new Set(order.slice(0, k).map(([, i]) => i));
      const rest = xs.map((x, i) => (keep.has(i) ? 0 : x));
      const out = [];
      let groups = 0;
      for (let i = 0; i < n; i += blockSize) {
        out.push(...nf4Quantize(rest.slice(i, i + blockSize)).values);
        groups++;
      }
      // each kept outlier: 16-bit value + 32-bit position
      return { values: out.map((v, i) => (keep.has(i) ? xs[i] : v)), bitsPerWeight: 4 + (32 * groups) / n + (48 * k) / n, method, kept: k };
    }
    default:
      throw new Error(`Unknown method ${method}`);
  }
}

/** Error measures between original and dequantized numbers. */
export function errorStats(original, values) {
  let se = 0;
  let ss = 0;
  let max = 0;
  let zeroed = 0;
  for (let i = 0; i < original.length; i++) {
    const d = values[i] - original[i];
    se += d * d;
    ss += original[i] * original[i];
    max = Math.max(max, Math.abs(d));
    if (values[i] === 0 && original[i] !== 0) zeroed++;
  }
  return { rmse: Math.sqrt(se / original.length), relative: Math.sqrt(se / ss), maxError: max, zeroed, zeroedShare: zeroed / original.length };
}

// ---------- a weight tensor with one planted outlier ----------
export const WEIGHTS = Object.freeze({ n: 4096, std: 0.02, seed: 97, outliers: [[1234, 0.9]] });

/** 4,096 weights ~ N(0, 0.02²), optionally with the planted outlier (illustrative). */
export function sampleWeights({ outliers = true, ...o } = {}) {
  const c = { ...WEIGHTS, ...o };
  const normal = gaussian(createRng(c.seed));
  const xs = Array.from({ length: c.n }, () => normal() * c.std);
  if (outliers) for (const [i, v] of c.outliers) xs[i] = v;
  return xs;
}

/** Every method on the sample weights, with and without the outlier. */
export function compareMethods({ outliers = true } = {}) {
  const xs = sampleWeights({ outliers });
  return Object.keys(METHODS).map((method) => {
    const q = quantizeArray(xs, method);
    return { method, label: METHODS[method], bitsPerWeight: q.bitsPerWeight, ...errorStats(xs, q.values) };
  });
}

/** The tiny worked example: int8 absmax by hand. */
export const WORKED = Object.freeze([0.5, -1.2, 0.03, 2.54]);

// ---------- model size ----------
/**
 * Bytes to store `params` weights at `bits` per weight, with one 32-bit
 * scale per block (blockSize 0 = no constants) and optional double
 * quantization of the constants (8-bit, one 32-bit constant per 256).
 */
export function storageBits({ bits = 4, blockSize = 64, doubleQuant = false } = {}) {
  if (!blockSize) return bits;
  const constants = doubleQuant ? 8 / blockSize + 32 / (blockSize * 256) : 32 / blockSize;
  return bits + constants;
}

export function modelBytes(params, opts = {}) {
  return (params * storageBits(opts)) / 8;
}

// ---------- activation-aware scaling (AWQ's idea) ----------
export const AWQ_SETUP = Object.freeze({ dOut: 64, dIn: 64, samples: 256, salient: [3, 17], salientStd: 8, seed: 41 });

let awqCache = null;
function awqData() {
  if (awqCache) return awqCache;
  const c = AWQ_SETUP;
  const normal = gaussian(createRng(c.seed));
  const W = randomMatrix(c.dOut, c.dIn, 1 / Math.sqrt(c.dIn), normal);
  const X = randomMatrix(c.dIn, c.samples, 1, normal);
  for (const j of c.salient) for (let s = 0; s < c.samples; s++) X.data[j * c.samples + s] *= c.salientStd;
  awqCache = { W, X, Y: matmul(W, X) };
  return awqCache;
}

/** int4 absmax quantization of each output row (one scale per row of 64 weights). */
function quantizeRows(W, bits = 4, keepCols = []) {
  const Q = zeros(W.rows, W.cols);
  const keep = new Set(keepCols);
  for (let i = 0; i < W.rows; i++) {
    const row = Array.from(W.data.subarray(i * W.cols, (i + 1) * W.cols));
    const q = absmaxQuantize(row.map((v, j) => (keep.has(j) ? 0 : v)), bits).values;
    for (let j = 0; j < W.cols; j++) Q.data[i * W.cols + j] = keep.has(j) ? row[j] : q[j];
  }
  return Q;
}

/**
 * Output error of 4-bit weights on calibration inputs, for:
 * plain rounding, keeping the columns of the largest weights in 16-bit,
 * keeping the columns of the largest activations in 16-bit, and scaling
 * each input channel by s_j = mean|x_j|^α before rounding (best α on a grid).
 */
export function awqExperiment({ bits = 4, keep = 2 } = {}) {
  const { W, X, Y } = awqData();
  const err = (Q) => mse(matmul(Q, X), Y);
  const plain = err(quantizeRows(W, bits));
  const actMean = Array.from({ length: W.cols }, (_, j) => {
    let s = 0;
    for (let t = 0; t < X.cols; t++) s += Math.abs(X.data[j * X.cols + t]);
    return s / X.cols;
  });
  const wNorm = Array.from({ length: W.cols }, (_, j) => {
    let s = 0;
    for (let i = 0; i < W.rows; i++) s += W.data[i * W.cols + j] ** 2;
    return Math.sqrt(s);
  });
  const top = (arr) => arr.map((v, j) => [v, j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, keep).map(([, j]) => j).sort((a, b) => a - b);
  const byWeight = top(wNorm);
  const byActivation = top(actMean);
  const keepWeight = err(quantizeRows(W, bits, byWeight));
  const keepActivation = err(quantizeRows(W, bits, byActivation));
  const grid = [];
  for (let a = 0; a <= 10; a++) {
    const alpha = a / 10;
    const s = actMean.map((m) => m ** alpha);
    const Ws = zeros(W.rows, W.cols);
    for (let i = 0; i < W.rows; i++) for (let j = 0; j < W.cols; j++) Ws.data[i * W.cols + j] = W.data[i * W.cols + j] * s[j];
    const Q = quantizeRows(Ws, bits);
    for (let i = 0; i < W.rows; i++) for (let j = 0; j < W.cols; j++) Q.data[i * W.cols + j] /= s[j];
    grid.push({ alpha, error: err(Q) });
  }
  const best = grid.reduce((b, g) => (g.error < b.error ? g : b));
  const signal = mse(Y, zeros(Y.rows, Y.cols));
  return { plain, keepWeight, keepActivation, byWeight, byActivation, grid, best, signal, keptShare: (keep * W.rows) / (W.rows * W.cols) };
}

// ---------- trace for the visualization ----------
export const QUANT_CODE = [
  'for each block of 64 weights:',
  '  scale = max(|w|) in the block',
  '  code = nearest level to w / scale',
  '  store code (4 or 8 bits) + scale',
  'dequantize: w ≈ level[code] × scale',
  'error = w − dequantized w',
];

/** Step through the first blocks of the sample tensor for one method. */
export function traceQuantization({ method = 'int4-tensor', outliers = true, blocksShown = 4 } = {}) {
  const xs = sampleWeights({ outliers });
  const q = quantizeArray(xs, method);
  const stats = errorStats(xs, q.values);
  const steps = [];
  const blockSize = 64;
  const focus = Math.floor(WEIGHTS.outliers[0][0] / blockSize);
  const shown = [0, 1, focus, focus + 1].slice(0, blocksShown);
  shown.forEach((b, i) => {
    const orig = xs.slice(b * blockSize, (b + 1) * blockSize);
    const deq = q.values.slice(b * blockSize, (b + 1) * blockSize);
    const st = errorStats(orig, deq);
    steps.push({
      state: { method, label: METHODS[method], block: b, orig, deq, blockStats: st, outliers, final: false, hasOutlier: b === focus && outliers },
      highlights: [],
      codeLine: 3,
      operation: 'block',
      metrics: { block: b, rmse: Number(st.rmse.toExponential(2)), zeroed: st.zeroed },
      explanation: `Block ${b}: ${st.zeroed} of 64 weights became exactly 0; largest error ${st.maxError.toExponential(2)}.${b === focus && outliers ? ' This block holds the planted outlier.' : ''}`,
    });
  });
  steps.push({
    state: { method, label: METHODS[method], outliers, final: true, stats, bitsPerWeight: q.bitsPerWeight, all: compareMethods({ outliers }) },
    highlights: [],
    codeLine: 6,
    operation: 'done',
    metrics: { bitsPerWeight: Number(q.bitsPerWeight.toFixed(3)), relativeError: Number(stats.relative.toFixed(4)), zeroed: stats.zeroed },
    explanation: `All 4,096 weights: relative error ${(stats.relative * 100).toFixed(1)}%, ${stats.zeroed} weights rounded to 0, ${q.bitsPerWeight.toFixed(3)} bits per weight.`,
  });
  return { steps };
}
