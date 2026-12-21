// Small dense matrices for the Module 17 experiments (LoRA, QLoRA,
// quantization, distillation). Row-major Float64Array storage; everything is
// deterministic. Sizes in the course stay small (≤ a few thousand numbers),
// so plain loops are fast enough in the browser and in Node.

import { createRng } from '../random.js';

/** @typedef {{ rows: number, cols: number, data: Float64Array }} Matrix */

/** @returns {Matrix} */
export function zeros(rows, cols) {
  return { rows, cols, data: new Float64Array(rows * cols) };
}

/** @returns {Matrix} */
export function fromRows(rows) {
  const m = zeros(rows.length, rows[0].length);
  rows.forEach((r, i) => r.forEach((v, j) => (m.data[i * m.cols + j] = v)));
  return m;
}

export function toRows(m) {
  return Array.from({ length: m.rows }, (_, i) => Array.from(m.data.subarray(i * m.cols, (i + 1) * m.cols)));
}

export const get = (m, i, j) => m.data[i * m.cols + j];

export function clone(m) {
  return { rows: m.rows, cols: m.cols, data: Float64Array.from(m.data) };
}

/** Standard normal numbers from a seeded generator (Box–Muller). */
export function gaussian(rng) {
  let spare = null;
  return () => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = 0;
    while (u === 0) u = rng();
    const v = rng();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

/** Matrix of N(0, std²) numbers. `seed` may be a number or an existing normal() generator. */
export function randomMatrix(rows, cols, std = 1, seed = 1) {
  const normal = typeof seed === 'function' ? seed : gaussian(createRng(seed));
  const m = zeros(rows, cols);
  for (let i = 0; i < m.data.length; i++) m.data[i] = normal() * std;
  return m;
}

/** A·B, or Aᵀ·B / A·Bᵀ with the transpose flags. */
export function matmul(A, B, { transA = false, transB = false } = {}) {
  const n = transA ? A.cols : A.rows;
  const k = transA ? A.rows : A.cols;
  const k2 = transB ? B.cols : B.rows;
  const m = transB ? B.rows : B.cols;
  if (k !== k2) throw new Error(`matmul: shapes do not match (${n}×${k} · ${k2}×${m})`);
  const C = zeros(n, m);
  const a = A.data;
  const b = B.data;
  const c = C.data;
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < k; p++) {
      const av = transA ? a[p * A.cols + i] : a[i * A.cols + p];
      if (av === 0) continue;
      const row = i * m;
      if (transB) for (let j = 0; j < m; j++) c[row + j] += av * b[j * B.cols + p];
      else {
        const off = p * B.cols;
        for (let j = 0; j < m; j++) c[row + j] += av * b[off + j];
      }
    }
  }
  return C;
}

export function add(A, B, scaleB = 1) {
  const C = clone(A);
  for (let i = 0; i < C.data.length; i++) C.data[i] += scaleB * B.data[i];
  return C;
}

export function scale(A, s) {
  const C = clone(A);
  for (let i = 0; i < C.data.length; i++) C.data[i] *= s;
  return C;
}

export function transpose(A) {
  const T = zeros(A.cols, A.rows);
  for (let i = 0; i < A.rows; i++) for (let j = 0; j < A.cols; j++) T.data[j * A.rows + i] = A.data[i * A.cols + j];
  return T;
}

/** Mean of squared entries. */
export function meanSquare(A) {
  let s = 0;
  for (const v of A.data) s += v * v;
  return s / A.data.length;
}

export function frobenius(A) {
  let s = 0;
  for (const v of A.data) s += v * v;
  return Math.sqrt(s);
}

export function maxAbsDiff(A, B) {
  let m = 0;
  for (let i = 0; i < A.data.length; i++) m = Math.max(m, Math.abs(A.data[i] - B.data[i]));
  return m;
}

/** Mean squared difference between two same-shaped matrices. */
export function mse(A, B) {
  let s = 0;
  for (let i = 0; i < A.data.length; i++) {
    const d = A.data[i] - B.data[i];
    s += d * d;
  }
  return s / A.data.length;
}

/**
 * Singular values (largest first) via the eigenvalues of AᵀA, found with
 * cyclic Jacobi rotations. Fine for the small matrices used here.
 */
export function singularValues(A, { sweeps = 60 } = {}) {
  const S = matmul(A, A, { transA: true });
  const n = S.rows;
  const a = Float64Array.from(S.data);
  for (let sweep = 0; sweep < sweeps; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p * n + q] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p * n + q];
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k * n + p];
          const akq = a[k * n + q];
          a[k * n + p] = c * akp - s * akq;
          a[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p * n + k];
          const aqk = a[q * n + k];
          a[p * n + k] = c * apk - s * aqk;
          a[q * n + k] = s * apk + c * aqk;
        }
      }
    }
  }
  const eig = Array.from({ length: n }, (_, i) => Math.max(0, a[i * n + i]));
  return eig.map(Math.sqrt).sort((x, y) => y - x);
}

/** Adam optimiser state for one parameter matrix (Kingma & Ba defaults). */
export function adamState(m) {
  return { m: new Float64Array(m.data.length), v: new Float64Array(m.data.length), t: 0 };
}

/** One Adam step on `param` with gradient `grad` (both Matrix), in place. */
export function adamStep(param, grad, state, { lr = 0.01, beta1 = 0.9, beta2 = 0.999, eps = 1e-8 } = {}) {
  state.t += 1;
  const b1 = 1 - beta1 ** state.t;
  const b2 = 1 - beta2 ** state.t;
  for (let i = 0; i < param.data.length; i++) {
    const g = grad.data[i];
    state.m[i] = beta1 * state.m[i] + (1 - beta1) * g;
    state.v[i] = beta2 * state.v[i] + (1 - beta2) * g * g;
    param.data[i] -= (lr * (state.m[i] / b1)) / (Math.sqrt(state.v[i] / b2) + eps);
  }
}
