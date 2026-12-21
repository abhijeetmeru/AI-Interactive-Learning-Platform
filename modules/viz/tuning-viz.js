// Module 17 visualizations: LoRA, QLoRA, quantization, distillation and
// RAG vs fine-tuning.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { tuningSetup } from '../../engine/tuning/lesson-setup.js';
import { traceLora, LORA_CODE, TARGET_SETS } from '../../engine/tuning/lora.js';
import { traceQlora, QLORA_CODE } from '../../engine/tuning/qlora.js';
import { traceQuantization, QUANT_CODE, METHODS } from '../../engine/tuning/quantize.js';
import { traceDistill, DISTILL_CODE, RECIPES } from '../../engine/tuning/distill.js';
import { traceRagVsFt, RVF_CODE, SETUPS } from '../../engine/tuning/rag-vs-ft.js';
import { renderLora, renderQlora, renderQuant, renderDistill, renderRagVsFt } from '../../visualizations/tuning.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));
const TOY_NOTE = 'The toy layer is trained for real in your browser (Adam, 400 steps, fixed seeds), so the curves are computed, not drawn by hand. Its data are random numbers, not text; real models apply the same update to hundreds of much larger matrices.';

export async function mountLoraViz(container) {
  const method = select('Method', [['lora', 'LoRA (train B and A only)'], ['full', 'Full fine-tuning (train all weights)']], { value: 'lora' });
  const rank = select('Rank r', [['1', 'r = 1'], ['2', 'r = 2'], ['4', 'r = 4'], ['8', 'r = 8']], { value: '2', hint: 'The task needs a rank-2 change. α is set equal to r.' });
  const init = select('Starting values', [['zero-b', 'B = 0, A random (standard)'], ['random', 'A and B both random']], { value: 'zero-b' });
  const targets = select('Real-model table: adapt', Object.keys(TARGET_SETS).map((k) => [k, k]), { value: 'q,v' });
  const player = createPlayer({ title: 'Train a layer with LoRA and compare with full fine-tuning', render: renderLora, codeLines: LORA_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceLora({ method: method.input.value, r: Number(rank.input.value), init: init.input.value, targets: targets.input.value }).steps, { startAt: 'end' });
  on([method, rank, init, targets], update);
  shell(container, 'A frozen 32 × 32 layer learns a new task from 48 noisy examples. Compare the held-out loss of LoRA at each rank with full fine-tuning, and see what the same rank means on a real model.', [method, rank, init, targets], player.element, TOY_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountQloraViz(container) {
  const targets = select('Adapt', Object.keys(TARGET_SETS).map((k) => [k, k]), { value: 'q,v' });
  const rank = select('Rank r', [['8', 'r = 8'], ['16', 'r = 16'], ['64', 'r = 64']], { value: '8' });
  const dq = select('Double quantization', [['yes', 'on (scales stored in 8 bits)'], ['no', 'off (scales stored in 32 bits)']], { value: 'yes' });
  const gpu = select('GPU memory', [['8', '8 GB'], ['16', '16 GB'], ['24', '24 GB'], ['48', '48 GB'], ['80', '80 GB']], { value: '16' });
  const player = createPlayer({ title: 'Training memory: full fine-tuning, LoRA, QLoRA', render: renderQlora, codeLines: QLORA_CODE, label: 'illustrative', legend: ['relevant', 'attack'] });
  const update = () => player.setTrace(traceQlora({ targets: targets.input.value, r: Number(rank.input.value), doubleQuant: dq.input.value === 'yes', gpuGB: Number(gpu.input.value) }).steps, { startAt: 'end' });
  on([targets, rank, dq, gpu], update);
  shell(container, 'Memory for weights, gradients, optimizer states and adapters when training Llama 3.2 1B three ways. Activations come on top and depend on batch size and sequence length.', [targets, rank, dq, gpu], player.element, 'Shapes are Llama 3.2 1B\u2019s; byte counts follow the lesson (16-bit weights and gradients, 32-bit Adam states, 32-bit adapters, NF4 in blocks of 64). Real frameworks add buffers and overheads, so treat these as lower bounds.');
  update();
  return { destroy: player.destroy };
}

export async function mountQuantViz(container) {
  const method = select('Method', Object.entries(METHODS), { value: 'int4-tensor' });
  const outliers = select('Weights', [['yes', '4,096 small weights + one outlier (0.9)'], ['no', '4,096 small weights only']], { value: 'yes' });
  const player = createPlayer({ title: 'Quantize a weight tensor block by block', render: renderQuant, codeLines: QUANT_CODE, label: 'illustrative', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceQuantization({ method: method.input.value, outliers: outliers.input.value === 'yes' }).steps, { startAt: 'end' });
  on([method, outliers], update);
  shell(container, 'Each method turns 16- or 32-bit weights into small integer codes plus scales. Step through blocks of 64 weights, then compare every method on the same tensor. Try int4 per tensor with and without the outlier.', [method, outliers], player.element, 'The weights are random numbers drawn from a normal distribution (standard deviation 0.02) with one planted large value, to show what an outlier does; the quantization code is real.');
  update();
  return { destroy: player.destroy };
}

export async function mountDistillViz(container) {
  loading(container);
  const { llm } = await tuningSetup();
  const recipe = select('Train the student on', Object.entries(RECIPES).filter(([k]) => k !== 'gold+teacher-hard'), { value: 'teacher-soft' });
  const temperature = select('Temperature T (soft labels)', [['1', 'T = 1'], ['2', 'T = 2'], ['4', 'T = 4'], ['8', 'T = 8']], { value: '2' });
  const size = select('Tickets labelled by the teacher', [['100', '100'], ['400', '400'], ['1200', '1,200']], { value: '1200' });
  const player = createPlayer({ title: 'Distil a ticket classifier from a large model', render: renderDistill, codeLines: DISTILL_CODE, label: 'simulated', legend: ['selected', 'relevant'] });
  const update = () => player.setTrace(traceDistill(llm, { recipe: recipe.input.value, temperature: Number(temperature.input.value), size: Number(size.input.value) }).steps, { startAt: 'end' });
  on([recipe, temperature, size], update);
  shell(container, 'A large "teacher" labels Acme support tickets; a tiny student model (softmax regression on words, trained here) learns from those labels. Step through what the teacher outputs, then compare recipes on 300 hand-labelled test tickets.', [recipe, temperature, size], player.element, 'The tickets and the teacher are simulated: tickets come from templates, the teacher\u2019s judgement from weighted cue phrases written by the course author (wrong on two kinds of wording on purpose, and slipping on about 1 ticket in 12). The student is trained for real; token counts are real.');
  update();
  return { destroy: player.destroy };
}

export async function mountRagVsFtViz(container) {
  loading(container);
  const { count } = await tuningSetup();
  const setup = select('Setup', Object.entries(SETUPS), { value: 'ft' });
  const recall = select('Fine-tuned model stores', [['0.5', '50% of trained facts'], ['0.75', '75% of trained facts'], ['1', 'every trained fact']], { value: '0.75', hint: 'An assumption: fine-tuning is a weak way to add facts, and how weak depends on the data. Choose to see the effect.' });
  const retrain = select('Retrain the fine-tuned model', [['0', 'never'], ['4', 'every 4 weeks'], ['1', 'every week']], { value: '0' });
  const player = createPlayer({ title: 'Twelve weeks of changing facts: RAG vs fine-tuning', render: renderRagVsFt, codeLines: RVF_CODE, label: 'simulated', legend: ['selected', 'relevant', 'attack'] });
  const update = () => player.setTrace(traceRagVsFt({ setup: setup.input.value, factRecall: Number(recall.input.value), retrainEveryWeeks: Number(retrain.input.value), count }).steps, { startAt: 'end' });
  on([setup, recall, retrain], update);
  shell(container, 'Acme\u2019s prices, stock and policies change over twelve weeks. Each setup answers the same 16 customer questions every week; answers are checked against that week\u2019s facts and the house style.', [setup, recall, retrain], player.element, 'Shop facts are invented. Retrieval (BM25 over this week\u2019s pages) and token counts are real; what the fine-tuned model stores is the assumption you choose above.');
  update();
  return { destroy: player.destroy };
}
