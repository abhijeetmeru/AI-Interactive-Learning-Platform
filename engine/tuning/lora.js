// LoRA (Hu et al., 2021): freeze the pretrained weight W0 and learn a
// low-rank update ΔW = (α / r) · B · A, with B (d × r) starting at zero and
// A (r × k) random, so the model starts exactly at the pretrained weights.
//
// Two parts:
//  1. Arithmetic on a real model's shapes: how many parameters an adapter
//     has for a given rank and set of target layers.
//  2. A toy layer trained for real with Adam: a 32 × 32 "pretrained" matrix
//     whose new task needs a rank-2 change, learned from 48 noisy examples.
//     Full fine-tuning and LoRA at ranks 1, 2, 4 and 8 are compared on held-
//     out examples. The maths per matrix is exactly LoRA's; a real model
//     applies it to hundreds of much larger matrices.

import { createRng } from '../random.js';
import { zeros, randomMatrix, gaussian, matmul, add, scale, mse, clone, maxAbsDiff, singularValues, adamState, adamStep } from './linalg.js';
import { LLAMA_3_2_1B, linearModules, paramCounts } from '../../data/tuning/model-shapes.js';

export const TARGET_SETS = Object.freeze({
  'q,v': ['q_proj', 'v_proj'],
  'q,k,v,o': ['q_proj', 'k_proj', 'v_proj', 'o_proj'],
  'all-linear': ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj'],
});

/** Parameters of one LoRA adapter on a d_in → d_out linear layer: r·(d_in + d_out). */
export const adapterParamsFor = (dIn, dOut, r) => r * (dIn + dOut);

/**
 * Trainable LoRA parameters on a model: Σ over layers and targeted modules of r·(in + out).
 * @returns {{ trainable: number, base: number, share: number, adapterLayers: number, perModule: { name: string, inFeatures: number, outFeatures: number, perLayer: number, total: number }[] }}
 */
export function loraParams({ shape = LLAMA_3_2_1B, targets = TARGET_SETS['q,v'], r = 8 } = {}) {
  const list = typeof targets === 'string' ? TARGET_SETS[targets] : targets;
  const perModule = linearModules(shape)
    .filter(([name]) => list.includes(name))
    .map(([name, a, b]) => ({ name, inFeatures: a, outFeatures: b, perLayer: adapterParamsFor(a, b, r), total: adapterParamsFor(a, b, r) * shape.layers }));
  const trainable = perModule.reduce((s, m) => s + m.total, 0);
  const base = paramCounts(shape).total;
  return { trainable, base, share: trainable / (base + trainable), adapterLayers: perModule.length * shape.layers, perModule };
}

/** Bytes of an adapter file at `bytesPerParam` (2 for 16-bit, 4 for 32-bit). */
export const adapterBytes = (trainable, bytesPerParam = 2) => trainable * bytesPerParam;

// ---------- the toy layer ----------
export const TOY_TASK = Object.freeze({ d: 32, k: 32, trueRank: 2, nTrain: 48, nTest: 400, noise: 0.3, changeScale: 1, seed: 17 });

/**
 * A pretrained layer W0 and a new task that needs W* = W0 + ΔW* with ΔW* of rank `trueRank`.
 * Inputs x ~ N(0, I); targets y = W* x + noise.
 */
export function makeTask(opts = {}) {
  const o = { ...TOY_TASK, ...opts };
  const normal = gaussian(createRng(o.seed));
  const W0 = randomMatrix(o.d, o.k, 1 / Math.sqrt(o.k), normal);
  const U = randomMatrix(o.d, o.trueRank, 1, normal);
  const V = randomMatrix(o.trueRank, o.k, 1, normal);
  const dW = scale(matmul(U, V), o.changeScale / Math.sqrt(o.k));
  const Wstar = add(W0, dW);
  const Xtr = randomMatrix(o.k, o.nTrain, 1, normal);
  const Xte = randomMatrix(o.k, o.nTest, 1, normal);
  const Ytr = add(matmul(Wstar, Xtr), randomMatrix(o.d, o.nTrain, o.noise, normal));
  const Yte = add(matmul(Wstar, Xte), randomMatrix(o.d, o.nTest, o.noise, normal));
  return { ...o, W0, dW, Wstar, Xtr, Ytr, Xte, Yte };
}

let taskCache = null;
export function defaultTask() {
  taskCache ??= makeTask();
  return taskCache;
}

/** Loss = mean squared error over every output number. */
export const lossOf = (W, X, Y) => mse(matmul(W, X), Y);

/** The weight a LoRA layer behaves like: W0 + (α / r) · B · A. */
export const mergeWeights = (W0, B, A, alpha, r) => add(W0, matmul(B, A), alpha / r);

/** Output of the adapter path without merging: W0·x + (α / r) · B·(A·x). */
export function adapterForward(W0, B, A, alpha, r, X) {
  return add(matmul(W0, X), matmul(B, matmul(A, X)), alpha / r);
}

const trainCache = new Map();

/**
 * Train full fine-tuning or LoRA on the toy task with full-batch Adam.
 * @param {{ method?: 'full'|'lora', r?: number, alpha?: number, steps?: number, lr?: number, init?: 'zero-b'|'random', base?: object, task?: object, every?: number, seed?: number }} o
 *   base: the frozen weight to start from (default the task's W0; QLoRA passes the dequantized 4-bit W0).
 */
export function train(o = {}) {
  const { method = 'lora', r = 2, alpha = r, steps = 400, lr = 0.01, init = 'zero-b', every = 10, seed = 5 } = o;
  const task = o.task ?? defaultTask();
  const base = o.base ?? task.W0;
  const key = o.task || o.base ? null : JSON.stringify({ method, r, alpha, steps, lr, init, every, seed });
  if (key && trainCache.has(key)) return trainCache.get(key);
  const { Xtr, Ytr, Xte, Yte } = task;
  const n = Xtr.cols;
  const curve = [];
  let result;
  if (method === 'full') {
    const W = clone(base);
    const st = adamState(W);
    const record = (step) => curve.push({ step, train: lossOf(W, Xtr, Ytr), test: lossOf(W, Xte, Yte) });
    record(0);
    for (let s = 1; s <= steps; s++) {
      const E = add(matmul(W, Xtr), Ytr, -1);
      const G = scale(matmul(E, Xtr, { transB: true }), 2 / (n * W.rows));
      adamStep(W, G, st, { lr });
      if (s % every === 0 || s === steps) record(s);
    }
    result = { method, trainable: W.rows * W.cols, W, delta: add(W, base, -1) };
  } else {
    const normal = gaussian(createRng(seed));
    const A = randomMatrix(r, base.cols, 1 / Math.sqrt(base.cols), normal);
    const B = init === 'random' ? randomMatrix(base.rows, r, 1 / Math.sqrt(r), normal) : zeros(base.rows, r);
    const sc = alpha / r;
    const sA = adamState(A);
    const sB = adamState(B);
    const record = (step) => {
      const W = mergeWeights(base, B, A, alpha, r);
      curve.push({ step, train: lossOf(W, Xtr, Ytr), test: lossOf(W, Xte, Yte) });
    };
    record(0);
    for (let s = 1; s <= steps; s++) {
      const W = mergeWeights(base, B, A, alpha, r);
      const E = add(matmul(W, Xtr), Ytr, -1);
      const GX = scale(matmul(E, Xtr, { transB: true }), 2 / (n * base.rows)); // dL/dW
      const gB = scale(matmul(GX, A, { transB: true }), sc);
      const gA = scale(matmul(B, GX, { transA: true }), sc);
      adamStep(B, gB, sB, { lr });
      adamStep(A, gA, sA, { lr });
      if (s % every === 0 || s === steps) record(s);
    }
    const W = mergeWeights(base, B, A, alpha, r);
    result = { method, r, alpha, trainable: A.data.length + B.data.length, A, B, W, delta: add(W, base, -1) };
  }
  const last = curve[curve.length - 1];
  result = { ...result, curve, start: curve[0], final: last, trainLoss: last.train, testLoss: last.test, steps, lr, init };
  if (key) trainCache.set(key, result);
  return result;
}

/** The lowest test loss any weight can reach: the noise variance on held-out data (the true W*). */
export function noiseFloor(task = defaultTask()) {
  return lossOf(task.Wstar, task.Xte, task.Yte);
}

/** Compare full fine-tuning with LoRA at several ranks on the toy task. */
export function compareRanks({ ranks = [1, 2, 4, 8], steps = 400 } = {}) {
  const task = defaultTask();
  const rows = [{ label: 'full fine-tuning', ...summary(train({ method: 'full', steps })) }];
  for (const r of ranks) rows.push({ label: `LoRA r=${r}`, ...summary(train({ method: 'lora', r, alpha: r, steps })) });
  return { rows, floor: noiseFloor(task), base: { train: lossOf(task.W0, task.Xtr, task.Ytr), test: lossOf(task.W0, task.Xte, task.Yte) }, weights: task.d * task.k };
}
const summary = (t) => ({ trainable: t.trainable, trainLoss: t.trainLoss, testLoss: t.testLoss, r: t.r ?? null, curve: t.curve });

/** Singular values of the change full fine-tuning made (ΔW = W − W0), largest first. */
export function updateSpectrum({ steps = 400 } = {}) {
  const t = train({ method: 'full', steps });
  const sv = singularValues(t.delta);
  const energy = sv.map((s) => s * s);
  const total = energy.reduce((a, b) => a + b, 0);
  let acc = 0;
  const cumulative = energy.map((e) => (acc += e) / total);
  return { singularValues: sv, cumulative, trueSpectrum: singularValues(defaultTask().dW) };
}

/** Merging check: the adapter path and the merged weight give the same outputs. */
export function mergeCheck({ r = 2 } = {}) {
  const task = defaultTask();
  const t = train({ method: 'lora', r, alpha: r });
  const viaAdapter = adapterForward(task.W0, t.B, t.A, t.alpha, t.r, task.Xte);
  const viaMerged = matmul(t.W, task.Xte);
  return { maxDifference: maxAbsDiff(viaAdapter, viaMerged), extraMultipliesPerInput: t.r * (task.d + task.k), mergedMultipliesPerInput: 0 };
}

/** Start of training: with B = 0 the adapted model equals the base model exactly. */
export function initCheck({ r = 4 } = {}) {
  const task = defaultTask();
  const zero = train({ method: 'lora', r, alpha: r, init: 'zero-b' });
  const rand = train({ method: 'lora', r, alpha: r, init: 'random' });
  const baseTest = lossOf(task.W0, task.Xte, task.Yte);
  return { baseTest, zeroStart: zero.start.test, randomStart: rand.start.test, zeroFinal: zero.testLoss, randomFinal: rand.testLoss };
}

/** Effect of the α / r scale: same r, different α, fixed learning rate and steps. */
export function alphaSweep({ r = 4, alphas = [1, 4, 16, 64], steps = 100 } = {}) {
  return alphas.map((alpha) => {
    const t = train({ method: 'lora', r, alpha, steps });
    return { alpha, scale: alpha / r, testLoss: t.testLoss, trainLoss: t.trainLoss };
  });
}

/** One adapter per customer against one full copy per customer (storage). */
export function storagePlan({ customers = 100, shape = LLAMA_3_2_1B, targets = 'q,v', r = 8, bytesPerParam = 2 } = {}) {
  const base = paramCounts(shape).total * bytesPerParam;
  const adapter = adapterBytes(loraParams({ shape, targets, r }).trainable, bytesPerParam);
  return { customers, fullCopies: customers * base, baseBytes: base, adapterBytes: adapter, withAdapters: base + customers * adapter };
}

// ---------- trace for the visualization ----------
export const LORA_CODE = [
  'W0 = pretrained weight (frozen)',
  'A = random(r × k); B = zeros(d × r)',
  'for step in 1..steps:',
  '  y = W0·x + (α/r)·B·(A·x)',
  '  loss = mean((y − target)²)',
  '  update A and B only (Adam)',
  'W = W0 + (α/r)·B·A   # merge for serving',
];

export function traceLora({ method = 'lora', r = 2, alpha, steps = 400, init = 'zero-b', targets = 'q,v' } = {}) {
  const t = train({ method, r, alpha: alpha ?? r, steps, init });
  const full = train({ method: 'full', steps });
  const task = defaultTask();
  const real = loraParams({ targets, r });
  const points = t.curve.filter((p, i) => i % 4 === 0 || i === t.curve.length - 1);
  const steps_ = points.map((p, i) => ({
    state: { method, r, alpha: alpha ?? r, init, point: p, curve: points.slice(0, i + 1), fullCurve: full.curve, trainable: t.trainable, weights: task.d * task.k, floor: noiseFloor(task), real, targets, final: i === points.length - 1, fullTest: full.testLoss },
    highlights: [],
    codeLine: p.step === 0 ? 2 : i === points.length - 1 ? 7 : 6,
    operation: p.step === 0 ? 'start' : 'update',
    metrics: { step: p.step, trainLoss: Number(p.train.toFixed(4)), testLoss: Number(p.test.toFixed(4)), trainable: t.trainable },
    explanation:
      p.step === 0
        ? `Step 0: ${method === 'full' ? 'all 1,024 weights are trainable' : init === 'zero-b' ? 'B is all zeros, so the adapted layer gives exactly the pretrained outputs' : 'A and B are both random, so the layer starts away from the pretrained outputs'}. Held-out loss ${p.test.toFixed(3)}.`
        : `Step ${p.step}: training loss ${p.train.toFixed(3)}, held-out loss ${p.test.toFixed(3)} with ${t.trainable} trainable numbers.`,
  }));
  return { steps: steps_, result: t };
}
