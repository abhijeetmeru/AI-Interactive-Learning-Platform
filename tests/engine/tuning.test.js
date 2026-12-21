// Module 17 engine: matrices, LoRA parameter counts and the toy layer,
// QLoRA memory and double quantization, quantization methods, distillation
// with the simulated teacher, and RAG vs fine-tuning over twelve weeks.
// Small cases are hand-computed; the rest pin the measured results the
// lessons report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { fromRows, toRows, matmul, transpose, singularValues, zeros, adamState, adamStep } from '../../engine/tuning/linalg.js';
import { LLAMA_3_2_1B, paramCounts, linearModules } from '../../data/tuning/model-shapes.js';
import { loraParams, compareRanks, initCheck, mergeCheck, updateSpectrum, traceLora, train, mergeWeights } from '../../engine/tuning/lora.js';
import { trainingMemory, paper65B, doubleQuantExperiment, qloraToy, traceQlora, nf4Matrix } from '../../engine/tuning/qlora.js';
import { NF4, absmaxQuantize, zeroPointQuantize, nf4Quantize, quantizeArray, compareMethods, storageBits, awqExperiment, traceQuantization, WORKED } from '../../engine/tuning/quantize.js';
import { softmax, features, teacherAccuracy, runStudent, inheritedErrors, traceDistill, trainStudent } from '../../engine/tuning/distill.js';
import { teacherLabel, teacherLogits, TEACHER_SYSTEM, slips } from '../../engine/tuning/teacher.js';
import { ticketSplit, CATEGORIES, generateTickets } from '../../data/tuning/tickets.js';
import { factAt, docsAt, simulateWeeks, answer, styleCheck, decide, CASES, promptTokens, traceRagVsFt, composeReply } from '../../engine/tuning/rag-vs-ft.js';
import { QUESTIONS } from '../../data/tuning/catalog.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });

test('matrices: matmul, transpose and singular values by hand', () => {
  const A = fromRows([[1, 2], [3, 4]]);
  const B = fromRows([[5, 6], [7, 8]]);
  assert.deepEqual(toRows(matmul(A, B)), [[19, 22], [43, 50]]);
  assert.deepEqual(toRows(matmul(A, B, { transA: true })), toRows(matmul(transpose(A), B)));
  assert.deepEqual(toRows(matmul(A, B, { transB: true })), toRows(matmul(A, transpose(B))));
  const sv = singularValues(fromRows([[3, 0], [0, -2]]));
  assert.ok(Math.abs(sv[0] - 3) < 1e-12 && Math.abs(sv[1] - 2) < 1e-12);
  // rank-1 matrix: one non-zero singular value = |u|·|v|
  const r1 = singularValues(fromRows([[1, 2], [2, 4]]));
  assert.ok(Math.abs(r1[0] - 5) < 1e-9 && r1[1] < 1e-6);
  const p = fromRows([[1]]);
  const st = adamState(p);
  adamStep(p, fromRows([[4]]), st, { lr: 0.1 });
  assert.ok(Math.abs(p.data[0] - 0.9) < 1e-6, 'first Adam step moves by lr whatever the gradient size');
});

test('Llama 3.2 1B shape reproduces PEFT\u2019s printed counts', () => {
  assert.equal(paramCounts().total, 1235814400);
  assert.equal(linearModules().length, 7);
  const q = loraParams({ targets: 'q,v', r: 8 });
  assert.equal(q.trainable, 851968);
  assert.equal(q.adapterLayers, 32);
  assert.equal(q.base + q.trainable, 1236666368);
  assert.equal((q.share * 100).toFixed(4), '0.0689');
  // r·(in + out) by hand for q_proj: 8 · (2048 + 2048) = 32,768 per layer
  assert.equal(q.perModule[0].perLayer, 32768);
  assert.equal(loraParams({ targets: 'all-linear', r: 16 }).trainable, 16 * 16 * (2048 * 2 + 2048 + 512 + 2048 + 512 + 2048 * 2 + (2048 + 8192) * 3));
  assert.equal(LLAMA_3_2_1B.kvHeads * LLAMA_3_2_1B.headDim, 512);
});

test('LoRA toy layer: B = 0 starts at the base model, merging is exact, rank 2 fits a rank-2 change', () => {
  const i = initCheck();
  assert.equal(i.zeroStart, i.baseTest);
  assert.ok(i.randomStart > i.baseTest);
  assert.ok(mergeCheck().maxDifference < 1e-12);
  const c = compareRanks();
  const by = Object.fromEntries(c.rows.map((r) => [r.label, r]));
  assert.deepEqual(c.rows.map((r) => r.trainable), [1024, 64, 128, 256, 512]);
  assert.ok(by['LoRA r=2'].testLoss < by['full fine-tuning'].testLoss, 'fewer parameters overfit less on 48 examples');
  assert.ok(by['LoRA r=1'].testLoss > 3 * by['LoRA r=2'].testLoss, 'rank 1 cannot represent a rank-2 change');
  assert.ok(by['full fine-tuning'].trainLoss < by['LoRA r=2'].trainLoss, 'full fine-tuning fits the training noise');
  assert.equal(Number(by['LoRA r=2'].testLoss.toFixed(4)), 0.1059);
  assert.equal(Number(by['full fine-tuning'].testLoss.toFixed(4)), 0.2533);
  const s = updateSpectrum();
  assert.ok(s.cumulative[1] > 0.9 && s.cumulative[0] < 0.9, 'two directions hold most of the change');
  // merge by hand on a 2×2
  const W0 = fromRows([[1, 0], [0, 1]]);
  const Bm = fromRows([[1], [2]]);
  const Am = fromRows([[3, 4]]);
  assert.deepEqual(toRows(mergeWeights(W0, Bm, Am, 2, 1)), [[7, 8], [12, 17]]);
});

test('LoRA trace: valid, final step equals the training result', () => {
  for (const o of [{ method: 'lora', r: 2 }, { method: 'full' }, { method: 'lora', r: 4, init: 'random' }]) {
    const t = traceLora(o);
    assert.deepEqual(validateTrace(t.steps), []);
    assert.equal(finalStep(t.steps).metrics.testLoss, Number(t.result.testLoss.toFixed(4)));
    assert.equal(t.steps[0].metrics.step, 0);
  }
});

test('QLoRA: the paper\u2019s 65B figures and the 1B comparison', () => {
  const p = paper65B();
  assert.equal(p.fullGB, 780);
  assert.equal(p.constantBits, 0.5);
  assert.equal(Number(p.constantBitsDq.toFixed(3)), 0.127);
  assert.equal(Number(p.savedGB.toFixed(2)), 3.03);
  const full = trainingMemory({ method: 'full' });
  const lora = trainingMemory({ method: 'lora' });
  const q = trainingMemory({ method: 'qlora' });
  assert.equal(full.total, 1235814400 * 12);
  assert.equal(lora.adapters, 851968 * 16);
  assert.ok(q.total < lora.total && lora.total < full.total);
  assert.equal(Number(q.totalGB.toFixed(3)), 1.041);
  assert.equal(trainingMemory({ method: 'full', masterWeights: true }).total, 1235814400 * 16);
});

test('QLoRA: double quantization barely changes the error; the toy layer trains on a 4-bit base', () => {
  const d = doubleQuantExperiment();
  assert.equal(d.scales, 1024);
  assert.equal(d.constantBlocks, 4);
  assert.ok(Math.abs(d.doubleQuant.relative - d.plain.relative) < 0.001);
  const t = qloraToy();
  assert.ok(t.rows[0].testLoss4 > t.rows[0].testLoss16 && t.rows[0].testLoss4 < 1.1 * t.rows[0].testLoss16);
  assert.equal(nf4Matrix(fromRows([[0.5, -1, 0.25, 0]])).data[1], -1);
  const tr = traceQlora();
  assert.deepEqual(validateTrace(tr.steps), []);
  assert.equal(finalStep(tr.steps).metrics.totalGB, Number(trainingMemory({ method: 'qlora' }).totalGB.toFixed(2)));
});

test('quantization by hand: absmax, zero point, NF4', () => {
  const a = absmaxQuantize(WORKED, 8);
  assert.equal(a.scale, 50);
  assert.deepEqual(a.codes, [25, -60, 2, 127]);
  assert.deepEqual(a.values, [0.5, -1.2, 0.04, 2.54]);
  const z = zeroPointQuantize([0, 1, 2, 3], 2);
  assert.deepEqual([z.step, z.zeroPoint, z.codes], [1, 0, [0, 1, 2, 3]]);
  const z2 = zeroPointQuantize([-1, 0, 2], 8); // step 3/255, zero point 85
  assert.equal(z2.zeroPoint, 85);
  assert.equal(NF4.length, 16);
  assert.equal(NF4[7], 0);
  assert.deepEqual([NF4[0], NF4[15]], [-1, 1]);
  const n = nf4Quantize([0.2, -0.1, 0.05]);
  assert.equal(n.absmax, 0.2);
  assert.deepEqual(n.codes, [15, 2, 10]); // -0.5 → -0.525 (index 2), 0.25 → 0.2461 (index 10)
  assert.equal(storageBits({ bits: 4, blockSize: 64 }), 4.5);
  assert.equal(storageBits({ bits: 4, blockSize: 64, doubleQuant: true }), 4 + 8 / 64 + 32 / (64 * 256));
});

test('quantization: the outlier ruins per-tensor int4; blocks, NF4 and keeping outliers help', () => {
  const by = Object.fromEntries(compareMethods().map((r) => [r.method, r]));
  assert.equal(by['int4-tensor'].zeroed, 4093);
  assert.ok(by['int4-block'].relative < by['int4-tensor'].relative / 5);
  assert.ok(by['nf4-block'].relative < by['int4-block'].relative);
  assert.ok(by['nf4-block-outliers'].relative < by['nf4-block'].relative);
  const clean = Object.fromEntries(compareMethods({ outliers: false }).map((r) => [r.method, r]));
  assert.ok(clean['int8-tensor'].relative < 0.01);
  assert.equal(quantizeArray([1, 2, 3, 4], 'int8-tensor').bitsPerWeight, 16);
  const tr = traceQuantization({ method: 'nf4-block' });
  assert.deepEqual(validateTrace(tr.steps), []);
  assert.equal(finalStep(tr.steps).metrics.zeroed, by['nf4-block'].zeroed);
});

test('AWQ idea: protect channels by activation size, not weight size', () => {
  const a = awqExperiment();
  assert.deepEqual(a.byActivation, [3, 17]);
  assert.ok(a.keepActivation < a.plain / 3);
  assert.ok(a.keepWeight > 0.9 * a.plain);
  assert.ok(a.best.error < a.plain && a.best.alpha > 0);
});

test('distillation: teacher, tickets, softmax with temperature', () => {
  const s = ticketSplit();
  assert.deepEqual([s.test.length, s.gold.length, s.transfer.length], [300, 100, 1200]);
  assert.deepEqual(generateTickets({ n: 5 }), generateTickets({ n: 5 }));
  assert.equal(teacherLabel('I cannot log in to track my order AC-12345.'), slips('I cannot log in to track my order AC-12345.') ? teacherLabel('x') : 'delivery');
  const p = softmax([2, 0], 1);
  assert.ok(Math.abs(p[0] - 1 / (1 + Math.exp(-2))) < 1e-12);
  const soft = softmax([2, 0], 2);
  assert.ok(soft[0] < p[0], 'a higher temperature softens the distribution');
  assert.deepEqual(features('Where is my order?'), ['where', 'is', 'my', 'order', 'where is', 'is my', 'my order']);
  const res = llm.chatSync({ messages: [{ role: 'system', content: TEACHER_SYSTEM }, { role: 'user', content: 'Ticket: Is the Aero helmet waterproof?' }] });
  assert.equal(JSON.parse(res.content).label, 'product');
  assert.equal(res.scenario, 'ticket-teacher');
  assert.deepEqual(JSON.parse(res.content).scores.product, teacherLogits('Is the Aero helmet waterproof?')[CATEGORIES.indexOf('product')]);
});

test('distillation: measured results', () => {
  assert.equal(teacherAccuracy(llm).accuracy, 0.88);
  const gold = runStudent(llm, { recipe: 'gold' });
  const hard = runStudent(llm, { recipe: 'teacher-hard' });
  const soft = runStudent(llm, { recipe: 'teacher-soft', temperature: 2 });
  assert.deepEqual([gold.accuracy, hard.accuracy, soft.accuracy].map((x) => Math.round(x * 300)), [269, 286, 288]);
  const inh = inheritedErrors(llm);
  assert.deepEqual([inh.teacherWrong, inh.studentSameMistake], [36, 12]);
  // a one-example student learns its label
  const m = trainStudent([{ text: 'refund please', target: [0, 1, 0, 0, 0], hard: 1 }], { epochs: 50 });
  assert.equal(m.params, 3 * 5 + 5);
  const t = traceDistill(llm, { recipe: 'teacher-soft' });
  assert.deepEqual(validateTrace(t.steps), []);
  assert.equal(finalStep(t.steps).metrics.accuracy, Number(soft.accuracy.toFixed(3)));
});

test('RAG vs fine-tuning: facts by week, retrieval, the decision rules', () => {
  assert.equal(factAt('price:trail-500', 7), 84999);
  assert.equal(factAt('price:trail-500', 8), 89999);
  assert.equal(factAt('price:aero-helmet', 4), 2799);
  assert.equal(factAt('price:aero-helmet', 6), 3499);
  assert.equal(factAt('price:city-300-plus', 4), null);
  assert.equal(docsAt(4).length, docsAt(5).length - 1);
  const rag = simulateWeeks('rag');
  const ft = simulateWeeks('ft');
  assert.deepEqual([rag.correct, rag.total, rag.wrong, rag.declined], [182, 187, 0, 5]);
  assert.deepEqual([ft.correct, ft.wrong], [124, 63]);
  assert.equal(simulateWeeks('ft', { factRecall: 1 }).correct, 150);
  assert.equal(simulateWeeks('ft', { factRecall: 1, retrainEveryWeeks: 1 }).correct, 187);
  assert.equal(answer('ft', QUESTIONS[2], 6).source, 'invented (not in training data)');
  for (const c of CASES) assert.equal(decide(c).choice, c.expected, c.id);
  assert.ok(styleCheck(composeReply(QUESTIONS[0], 84999, true)).every(([, ok]) => ok));
  assert.ok(!styleCheck(composeReply(QUESTIONS[0], 84999, false)).every(([, ok]) => ok));
  assert.ok(promptTokens(tk.count, 'ft').total < promptTokens(tk.count, 'rag').total / 5);
  const t = traceRagVsFt({ setup: 'ft', count: tk.count });
  assert.deepEqual(validateTrace(t.steps), []);
  assert.equal(finalStep(t.steps).state.sim.correct, ft.correct);
});
