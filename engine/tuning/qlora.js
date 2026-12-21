// QLoRA (Dettmers et al., 2023): keep the frozen base model in 4-bit NF4
// (blocks of 64 weights, one scale each; the scales themselves quantized to
// 8 bits in blocks of 256 = "double quantization"), compute in 16-bit, and
// train LoRA adapters on top. Gradients flow through the frozen 4-bit
// weights into the adapters only.
//
// This file has the GPU-memory arithmetic (weights, gradients, optimizer
// states, adapters; activations are left out and said so), a real double-
// quantization run, and the toy layer from the LoRA lesson trained on a
// 4-bit base.

import { createRng } from '../random.js';
import { gaussian, zeros, matmul, mse } from './linalg.js';
import { NF4, nf4Quantize, absmaxQuantize, errorStats, storageBits } from './quantize.js';
import { train, defaultTask, noiseFloor, loraParams } from './lora.js';
import { LLAMA_3_2_1B, paramCounts } from '../../data/tuning/model-shapes.js';

export const GB = 1e9;

/**
 * Bytes per parameter in each part of training, as the course counts them.
 * Full fine-tuning: 16-bit weights (2) + 16-bit gradients (2) + Adam's two
 * 32-bit states (8) = 12 bytes; `masterWeights` adds a 32-bit copy (4) that
 * many mixed-precision setups keep. Adapter parameters: 32-bit weight,
 * gradient and two Adam states = 16 bytes.
 */
export const BYTES = Object.freeze({ weight16: 2, grad16: 2, adam: 8, master32: 4, adapter: 16 });

/**
 * Training memory, in bytes, without activations (they depend on batch size
 * and sequence length and can be large; gradient checkpointing trades them
 * for compute).
 * @param {{ method?: 'full'|'lora'|'qlora', shape?: object, params?: number, targets?: string|string[], r?: number, doubleQuant?: boolean, masterWeights?: boolean, adapterParams?: number }} o
 *   `params` (with no shape) treats every parameter as a quantizable linear weight, for quick estimates like "65B".
 */
export function trainingMemory(o = {}) {
  const { method = 'full', r = 8, targets = 'q,v', doubleQuant = true, masterWeights = false } = o;
  const counts = o.params ? { total: o.params, linear: o.params, embeddings: 0, norms: 0 } : paramCounts(o.shape ?? LLAMA_3_2_1B);
  const adapterParams = method === 'full' ? 0 : o.adapterParams ?? (o.params ? 0 : loraParams({ shape: o.shape ?? LLAMA_3_2_1B, targets, r }).trainable);
  const parts = { weights: 0, gradients: 0, optimizer: 0, adapters: 0 };
  if (method === 'full') {
    parts.weights = counts.total * (BYTES.weight16 + (masterWeights ? BYTES.master32 : 0));
    parts.gradients = counts.total * BYTES.grad16;
    parts.optimizer = counts.total * BYTES.adam;
  } else if (method === 'lora') {
    parts.weights = counts.total * BYTES.weight16;
    parts.adapters = adapterParams * BYTES.adapter;
  } else if (method === 'qlora') {
    parts.weights = (counts.linear * storageBits({ bits: 4, blockSize: 64, doubleQuant })) / 8 + (counts.embeddings + counts.norms) * BYTES.weight16;
    parts.adapters = adapterParams * BYTES.adapter;
  } else throw new Error(`Unknown method ${method}`);
  const total = parts.weights + parts.gradients + parts.optimizer + parts.adapters;
  return { method, ...parts, total, totalGB: total / GB, params: counts.total, adapterParams };
}

/** The QLoRA paper's 65B figures, recomputed with the course's byte counts. */
export function paper65B() {
  const params = 65e9;
  const full = trainingMemory({ method: 'full', params });
  const noDq = (params * storageBits({ bits: 4, blockSize: 64, doubleQuant: false })) / 8;
  const dq = (params * storageBits({ bits: 4, blockSize: 64, doubleQuant: true })) / 8;
  return { fullGB: full.total / GB, nf4GB: noDq / GB, nf4DoubleQuantGB: dq / GB, savedGB: (noDq - dq) / GB, constantBits: storageBits({ doubleQuant: false }) - 4, constantBitsDq: storageBits({ doubleQuant: true }) - 4 };
}

/** Compare the three methods on Llama 3.2 1B. */
export function compareMemory({ shape = LLAMA_3_2_1B, targets = 'q,v', r = 8, doubleQuant = true } = {}) {
  return ['full', 'lora', 'qlora'].map((method) => trainingMemory({ method, shape, targets, r, doubleQuant }));
}

/** Largest model (parameters) whose QLoRA weights fit in `gb`, leaving `reserveGB` for adapters and activations. */
export function largestFit({ gb = 24, reserveGB = 4, method = 'qlora' } = {}) {
  const perParam = method === 'qlora' ? storageBits({ doubleQuant: true }) / 8 : method === 'lora' ? BYTES.weight16 : BYTES.weight16 + BYTES.grad16 + BYTES.adam;
  return ((gb - reserveGB) * GB) / perParam;
}

// ---------- double quantization, for real ----------
export const DQ_SETUP = Object.freeze({ n: 65536, std: 0.02, seed: 23, blockSize: 64, constBlock: 256 });

/**
 * NF4-quantize 65,536 weights in blocks of 64, keeping the 1,024 block
 * scales in 32-bit or double-quantizing them: subtract their mean, then
 * 8-bit absmax in blocks of 256 (the paper uses 8-bit floats; the course
 * uses 8-bit integers).
 */
export function doubleQuantExperiment() {
  const c = DQ_SETUP;
  const normal = gaussian(createRng(c.seed));
  const xs = Array.from({ length: c.n }, () => normal() * c.std);
  const blocks = [];
  for (let i = 0; i < c.n; i += c.blockSize) blocks.push(nf4Quantize(xs.slice(i, i + c.blockSize)));
  const scales = blocks.map((b) => b.absmax);
  const mean = scales.reduce((a, b) => a + b, 0) / scales.length;
  const dqScales = [];
  for (let i = 0; i < scales.length; i += c.constBlock) dqScales.push(...absmaxQuantize(scales.slice(i, i + c.constBlock).map((s) => s - mean), 8).values.map((v) => v + mean));
  const plain = blocks.flatMap((b) => b.codes.map((k) => NF4[k] * b.absmax));
  const dq = blocks.flatMap((b, j) => b.codes.map((k) => NF4[k] * dqScales[j]));
  const scaleErr = errorStats(scales, dqScales);
  return {
    weights: c.n,
    scales: scales.length,
    constantBlocks: Math.ceil(scales.length / c.constBlock),
    plain: { ...errorStats(xs, plain), bitsPerWeight: storageBits({ doubleQuant: false }) },
    doubleQuant: { ...errorStats(xs, dq), bitsPerWeight: storageBits({ doubleQuant: true }) },
    scaleRelativeError: scaleErr.relative,
  };
}

// ---------- the toy layer on a 4-bit base ----------
/** NF4-quantize a matrix in blocks of 64 (row-major order), returning the dequantized matrix. */
export function nf4Matrix(W, blockSize = 64) {
  const out = zeros(W.rows, W.cols);
  const xs = Array.from(W.data);
  for (let i = 0; i < xs.length; i += blockSize) {
    const q = nf4Quantize(xs.slice(i, i + blockSize));
    q.values.forEach((v, j) => (out.data[i + j] = v));
  }
  return out;
}

let toyCache = null;
/** LoRA on the 16-bit base against LoRA on the NF4 base, ranks 2 and 8. */
export function qloraToy() {
  if (toyCache) return toyCache;
  const task = defaultTask();
  const W0q = nf4Matrix(task.W0);
  const rows = [];
  for (const r of [2, 8]) {
    const a = train({ method: 'lora', r, alpha: r });
    const b = train({ method: 'lora', r, alpha: r, base: W0q, task });
    rows.push({ r, testLoss16: a.testLoss, testLoss4: b.testLoss, trainLoss16: a.trainLoss, trainLoss4: b.trainLoss, curve4: b.curve, curve16: a.curve });
  }
  const baseErr = errorStats(Array.from(task.W0.data), Array.from(W0q.data));
  // how much the 4-bit base alone changes the pretrained layer's outputs (mean squared difference)
  const outputDrift = mse(matmul(W0q, task.Xte), matmul(task.W0, task.Xte));
  toyCache = { rows, baseRelativeError: baseErr.relative, outputDrift, floor: noiseFloor(task), weights: task.W0.data.length, blocks: task.W0.data.length / 64 };
  return toyCache;
}

// ---------- trace for the visualization ----------
export const QLORA_CODE = [
  'base = load in NF4 (blocks of 64, scales double-quantized)',
  'freeze base; add LoRA A, B (16/32-bit)',
  'forward: dequantize block → 16-bit, x·W + (α/r)·B·A·x',
  'backward: gradients reach A and B only',
  'optimizer states for A and B only (paged to CPU if GPU fills)',
  'memory = 4-bit base + adapters + activations',
];

/** Step through the memory of full fine-tuning → LoRA → QLoRA for a shape, then the toy run. */
export function traceQlora({ targets = 'q,v', r = 8, doubleQuant = true, gpuGB = 16 } = {}) {
  const list = compareMemory({ targets, r, doubleQuant });
  const toy = qloraToy();
  const labels = { full: 'Full fine-tuning (16-bit weights + gradients + Adam)', lora: 'LoRA (frozen 16-bit base + adapters)', qlora: `QLoRA (NF4 base${doubleQuant ? ' + double quantization' : ''} + adapters)` };
  const steps = list.map((m, i) => ({
    state: { m, list: list.slice(0, i + 1), labels, gpuGB, targets, r, doubleQuant, toy, final: i === list.length - 1, paper: paper65B() },
    highlights: [],
    codeLine: m.method === 'qlora' ? 1 : m.method === 'lora' ? 2 : 6,
    operation: m.method,
    metrics: { totalGB: Number(m.totalGB.toFixed(2)), fitsGpu: m.totalGB <= gpuGB ? 'yes' : 'no' },
    explanation: `${labels[m.method]}: ${m.totalGB.toFixed(2)} GB before activations, ${m.totalGB <= gpuGB ? 'fits' : 'does not fit'} in ${gpuGB} GB.`,
  }));
  return { steps };
}
