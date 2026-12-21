// Distillation (Hinton, Vinyals & Dean, 2015): train a small "student" on a
// large "teacher's" outputs. Here the teacher is the simulated ticket
// labeller (a Mock LLM scenario) and the student is a real, tiny model
// trained in JavaScript: softmax regression over the words and word pairs
// of a ticket. Everything is deterministic.
//
// Compared: the student trained on the 100 tickets Acme labelled by hand,
// on 1,200 tickets labelled by the teacher (hard labels), and on the
// teacher's scores softened with a temperature (soft labels, Hinton's
// loss with the T² factor), against gold labels on 300 held-out tickets.

import { CATEGORIES, ticketSplit } from '../../data/tuning/tickets.js';
import { TEACHER_SYSTEM, ticketMessage, teacherLogits } from './teacher.js';
import { absmaxQuantize, nf4Quantize } from './quantize.js';

export const STUDENT_DEFAULTS = Object.freeze({ epochs: 150, lr: 0.1, l2: 0.001, temperature: 2, alpha: 1 });

export function softmax(z, T = 1) {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp((v - m) / T));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

/** Words and adjacent word pairs, lower-cased. */
export function features(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
  const out = new Set(words);
  for (let i = 0; i + 1 < words.length; i++) out.add(`${words[i]} ${words[i + 1]}`);
  return [...out];
}

// ---------- the teacher, called through the Mock LLM ----------
const labelCache = new WeakMap();
/**
 * Ask the teacher (Mock LLM, scenario ticket-teacher) to label tickets.
 * @returns {{ id: string, label: string, logits: number[], usage: object, latencyMs: number }[]}
 */
export function teacherLabels(llm, tickets) {
  let cache = labelCache.get(llm);
  if (!cache) labelCache.set(llm, (cache = new Map()));
  return tickets.map((t) => {
    if (cache.has(t.id)) return cache.get(t.id);
    const res = llm.chatSync({ messages: [{ role: 'system', content: TEACHER_SYSTEM }, { role: 'user', content: ticketMessage(t.text) }], temperature: 0 });
    const json = JSON.parse(res.content);
    const r = { id: t.id, label: json.label, logits: CATEGORIES.map((c) => json.scores[c]), usage: res.usage, latencyMs: res.latency.total_ms };
    cache.set(t.id, r);
    return r;
  });
}

// ---------- the student ----------
/** Vocabulary from training texts (every feature seen at least `minCount` times). */
export function buildVocab(texts, minCount = 1) {
  const counts = new Map();
  for (const t of texts) for (const f of features(t)) counts.set(f, (counts.get(f) ?? 0) + 1);
  const words = [...counts.entries()].filter(([, c]) => c >= minCount).map(([w]) => w).sort();
  return new Map(words.map((w, i) => [w, i]));
}

const encode = (vocab, text) => features(text).map((f) => vocab.get(f)).filter((i) => i !== undefined);

/**
 * Train softmax regression with Adam on full batches.
 * examples: [{ text, target: probability vector (length 5), hard?: index }]
 * Loss per example: alpha · T² · KL(target_T ‖ student_T) + (1 − alpha) · CE(hard, student).
 * With alpha = 1 and T = 1 and one-hot targets this is ordinary cross-entropy.
 */
export function trainStudent(examples, o = {}) {
  const { epochs, lr, l2, temperature: T, alpha } = { ...STUDENT_DEFAULTS, ...o };
  const vocab = o.vocab ?? buildVocab(examples.map((e) => e.text));
  const K = CATEGORIES.length;
  const V = vocab.size;
  const W = new Float64Array(V * K);
  const b = new Float64Array(K);
  const mW = new Float64Array(V * K), vW = new Float64Array(V * K), mB = new Float64Array(K), vB = new Float64Array(K);
  const X = examples.map((e) => encode(vocab, e.text));
  let t = 0;
  const losses = [];
  for (let ep = 0; ep < epochs; ep++) {
    const gW = new Float64Array(V * K);
    const gB = new Float64Array(K);
    let loss = 0;
    examples.forEach((e, n) => {
      const z = Array.from(b);
      for (const f of X[n]) for (let k = 0; k < K; k++) z[k] += W[f * K + k];
      const qT = softmax(z, T);
      const q1 = T === 1 ? qT : softmax(z);
      const g = new Array(K).fill(0);
      for (let k = 0; k < K; k++) {
        g[k] += alpha * T * (qT[k] - e.target[k]); // d/dz of T²·KL at temperature T
        if (alpha < 1) g[k] += (1 - alpha) * (q1[k] - (k === e.hard ? 1 : 0));
      }
      for (let k = 0; k < K; k++) if (e.target[k] > 0) loss += alpha * T * T * e.target[k] * Math.log(e.target[k] / Math.max(qT[k], 1e-12));
      if (alpha < 1) loss += (1 - alpha) * -Math.log(Math.max(q1[e.hard], 1e-12));
      for (const f of X[n]) for (let k = 0; k < K; k++) gW[f * K + k] += g[k];
      for (let k = 0; k < K; k++) gB[k] += g[k];
    });
    const N = examples.length;
    t++;
    const c1 = 1 - 0.9 ** t, c2 = 1 - 0.999 ** t;
    for (let i = 0; i < W.length; i++) {
      const gi = gW[i] / N + l2 * W[i];
      mW[i] = 0.9 * mW[i] + 0.1 * gi;
      vW[i] = 0.999 * vW[i] + 0.001 * gi * gi;
      W[i] -= (lr * mW[i] / c1) / (Math.sqrt(vW[i] / c2) + 1e-8);
    }
    for (let k = 0; k < K; k++) {
      const gi = gB[k] / N;
      mB[k] = 0.9 * mB[k] + 0.1 * gi;
      vB[k] = 0.999 * vB[k] + 0.001 * gi * gi;
      b[k] -= (lr * mB[k] / c1) / (Math.sqrt(vB[k] / c2) + 1e-8);
    }
    losses.push(loss / N);
  }
  return { vocab, W, b, params: W.length + b.length, losses };
}

export function studentLogits(model, text) {
  const K = CATEGORIES.length;
  const z = Array.from(model.b);
  for (const f of encode(model.vocab, text)) for (let k = 0; k < K; k++) z[k] += model.W[f * K + k];
  return z;
}

export function studentLabel(model, text) {
  const z = studentLogits(model, text);
  let best = 0;
  for (let i = 1; i < z.length; i++) if (z[i] > z[best]) best = i;
  return CATEGORIES[best];
}

export function accuracy(predict, tickets) {
  let ok = 0;
  for (const t of tickets) if (predict(t.text) === t.gold) ok++;
  return ok / tickets.length;
}

const oneHot = (label) => CATEGORIES.map((c) => (c === label ? 1 : 0));

/** Training examples for each recipe. */
export function examplesFor(recipe, { llm, size = 1200, temperature = STUDENT_DEFAULTS.temperature } = {}) {
  const { gold, transfer } = ticketSplit();
  if (recipe === 'gold') return gold.map((t) => ({ text: t.text, target: oneHot(t.gold), hard: CATEGORIES.indexOf(t.gold) }));
  const set = transfer.slice(0, size);
  const labels = teacherLabels(llm, set);
  if (recipe === 'teacher-hard') return set.map((t, i) => ({ text: t.text, target: oneHot(labels[i].label), hard: CATEGORIES.indexOf(labels[i].label) }));
  if (recipe === 'teacher-soft') return set.map((t, i) => ({ text: t.text, target: softmax(labels[i].logits, temperature), hard: CATEGORIES.indexOf(labels[i].label) }));
  if (recipe === 'gold+teacher-hard') return [...examplesFor('gold'), ...examplesFor('teacher-hard', { llm, size })];
  throw new Error(`Unknown recipe ${recipe}`);
}

export const RECIPES = Object.freeze({
  gold: '100 tickets labelled by hand',
  'teacher-hard': 'transfer set, teacher\u2019s labels',
  'teacher-soft': 'transfer set, teacher\u2019s scores at temperature T',
  'gold+teacher-hard': 'hand-labelled + teacher-labelled',
});

const runCache = new WeakMap();
/** Train a student with a recipe and score it on the 300 test tickets. */
export function runStudent(llm, { recipe = 'teacher-hard', size = 1200, temperature = STUDENT_DEFAULTS.temperature, alpha = 1, epochs = STUDENT_DEFAULTS.epochs } = {}) {
  let cache = runCache.get(llm);
  if (!cache) runCache.set(llm, (cache = new Map()));
  const key = JSON.stringify({ recipe, size, temperature, alpha, epochs });
  if (cache.has(key)) return cache.get(key);
  const examples = examplesFor(recipe, { llm, size, temperature });
  const T = recipe === 'teacher-soft' ? temperature : 1;
  const model = trainStudent(examples, { temperature: T, alpha, epochs });
  const { test } = ticketSplit();
  const r = { recipe, size: examples.length, temperature: T, model, params: model.params, vocab: model.vocab.size, accuracy: accuracy((x) => studentLabel(model, x), test) };
  cache.set(key, r);
  return r;
}

/** The teacher scored on the test tickets. */
export function teacherAccuracy(llm) {
  const { test } = ticketSplit();
  const labels = teacherLabels(llm, test);
  const ok = test.filter((t, i) => labels[i].label === t.gold).length;
  return { accuracy: ok / test.length, wrong: test.filter((t, i) => labels[i].label !== t.gold).map((t, i) => t.id) };
}

/** Where the student copies the teacher's mistakes: on test tickets the teacher gets wrong, how often does the student give the same wrong label? */
export function inheritedErrors(llm, recipe = 'teacher-hard') {
  const { test } = ticketSplit();
  const labels = teacherLabels(llm, test);
  const s = runStudent(llm, { recipe });
  const wrong = test.filter((t, i) => labels[i].label !== t.gold);
  const same = wrong.filter((t) => studentLabel(s.model, t.text) === labels[test.indexOf(t)].label).length;
  const agree = test.filter((t, i) => studentLabel(s.model, t.text) === labels[i].label).length;
  return { teacherWrong: wrong.length, studentSameMistake: same, agreement: agree / test.length };
}

/** Accuracy by transfer-set size (teacher hard labels). */
export function sizeSweep(llm, sizes = [50, 100, 200, 400, 800, 1200]) {
  return sizes.map((size) => ({ size, accuracy: runStudent(llm, { recipe: 'teacher-hard', size }).accuracy }));
}

/** Accuracy by temperature for soft labels. */
export function temperatureSweep(llm, temps = [1, 2, 4, 8]) {
  return temps.map((temperature) => ({ temperature, accuracy: runStudent(llm, { recipe: 'teacher-soft', temperature }).accuracy }));
}

/** Teacher cost for labelling the transfer set and serving N requests, against the student. Prices are learner-entered (illustrative defaults). */
export function distillCost(llm, { size = 1200, requests = 100000, prices = { inputPricePerMillion: 1, outputPricePerMillion: 4 } } = {}) {
  const { transfer } = ticketSplit();
  const labels = teacherLabels(llm, transfer.slice(0, size));
  const inTok = labels.reduce((s, l) => s + l.usage.input_tokens, 0);
  const outTok = labels.reduce((s, l) => s + l.usage.output_tokens, 0);
  const perCall = (inTok * prices.inputPricePerMillion + outTok * prices.outputPricePerMillion) / 1e6 / labels.length;
  const meanLatency = labels.reduce((s, l) => s + l.latencyMs, 0) / labels.length;
  const s = runStudent(llm, { recipe: 'teacher-hard', size });
  const { test } = ticketSplit();
  const meanFeatures = test.reduce((acc, t) => acc + features(t.text).length, 0) / test.length;
  return { labellingCost: perCall * labels.length, inputTokens: inTok, outputTokens: outTok, perCall, teacherServing: perCall * requests, requests, meanLatencyMs: meanLatency, studentParams: s.params, studentAddsPerTicket: Math.round(meanFeatures * CATEGORIES.length) };
}

/** Quantize the student's weights and re-measure accuracy (used by the quantization lesson). */
export function quantizedStudent(llm, method = 'int8') {
  const s = runStudent(llm, { recipe: 'teacher-hard' });
  const W = Array.from(s.model.W);
  let values;
  if (method === 'int8') values = absmaxQuantize(W, 8).values;
  else if (method === 'int4') values = absmaxQuantize(W, 4).values;
  else if (method === 'int4-block') values = blockwise(W, (g) => absmaxQuantize(g, 4));
  else if (method === 'nf4-block') values = blockwise(W, nf4Quantize);
  else if (method === 'int2') values = absmaxQuantize(W, 2).values;
  else values = W;
  const model = { ...s.model, W: Float64Array.from(values) };
  const { test } = ticketSplit();
  return { method, accuracy: accuracy((x) => studentLabel(model, x), test), original: s.accuracy, changed: test.filter((t) => studentLabel(model, t.text) !== studentLabel(s.model, t.text)).length };
}
function blockwise(xs, fn, size = 64) {
  const out = [];
  for (let i = 0; i < xs.length; i += size) out.push(...fn(xs.slice(i, i + size)).values);
  return out;
}

// ---------- trace for the visualization ----------
export const DISTILL_CODE = [
  'transfer = unlabelled tickets',
  'for each ticket: ask the teacher → label and scores',
  'target = one-hot(label)  or  softmax(scores / T)',
  'train the student: minimise T² · KL(target ‖ softmax(z / T))',
  'test the student on hand-labelled tickets',
  'serve the student: no teacher calls',
];

export function traceDistill(llm, { recipe = 'teacher-soft', temperature = 2, size = 1200 } = {}) {
  const { transfer } = ticketSplit();
  const sample = transfer.slice(0, 4);
  const labels = teacherLabels(llm, sample);
  const steps = sample.map((t, i) => ({
    state: { ticket: t, teacher: labels[i], soft: softmax(labels[i].logits, temperature), temperature, recipe, final: false, categories: CATEGORIES },
    highlights: [],
    codeLine: recipe === 'teacher-soft' ? 3 : 2,
    operation: 'label',
    metrics: { ticket: t.id, teacher: labels[i].label, gold: t.gold },
    explanation: `${t.id}: the teacher says ${labels[i].label} (gold: ${t.gold}).${recipe === 'teacher-soft' ? ` At T = ${temperature} the target keeps ${Math.round((1 - Math.max(...softmax(labels[i].logits, temperature))) * 100)}% of its weight on the other categories.` : ''}`,
  }));
  const run = recipe === 'gold' ? runStudent(llm, { recipe }) : runStudent(llm, { recipe, temperature, size });
  const all = {
    gold: runStudent(llm, { recipe: 'gold' }).accuracy,
    hard: runStudent(llm, { recipe: 'teacher-hard', size }).accuracy,
    soft: runStudent(llm, { recipe: 'teacher-soft', temperature, size }).accuracy,
    teacher: teacherAccuracy(llm).accuracy,
  };
  steps.push({
    state: { final: true, recipe, temperature, size, run: { accuracy: run.accuracy, params: run.params, size: run.size, losses: run.model.losses }, all, sweep: sizeSweep(llm), cost: distillCost(llm, { size }), inherited: inheritedErrors(llm), categories: CATEGORIES },
    highlights: [],
    codeLine: 5,
    operation: 'test',
    metrics: { accuracy: Number(run.accuracy.toFixed(3)), params: run.params },
    explanation: `Student (${RECIPES[recipe]}): ${(run.accuracy * 100).toFixed(1)}% of 300 test tickets right, with ${run.params.toLocaleString('en-US')} parameters. Teacher: ${(all.teacher * 100).toFixed(1)}%.`,
  });
  return { steps };
}

export { teacherLogits };
