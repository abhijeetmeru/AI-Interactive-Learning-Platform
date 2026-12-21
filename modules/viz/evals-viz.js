// Module 11 visualizations: a golden-set run, error analysis, an LLM judge,
// pairwise comparison, rubric scoring, human labelling and synthetic test data.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceGolden } from '../../engine/evals/golden.js';
import { traceErrorAnalysis } from '../../engine/evals/error-analysis.js';
import { traceJudge, judgeItems } from '../../engine/evals/judge.js';
import { tracePairwise } from '../../engine/evals/pairwise.js';
import { traceRubric } from '../../engine/evals/rubric.js';
import { traceLabeling } from '../../engine/evals/labeling.js';
import { traceSynthetic } from '../../engine/evals/synthetic.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS, FAILURE_NOTES } from '../../data/evals/golden-set.js';
import { ANNOTATORS, GUIDELINES, LABEL_ROUNDS, RUBRIC, HUMAN_RUBRIC_SCORES } from '../../data/evals/labeling.js';
import { DIMENSIONS, NAIVE_PROMPT, KNOWN_PRODUCTS, REVIEW } from '../../data/evals/synthetic.js';
import { renderGolden, renderErrorAnalysis, renderJudge, renderPairwise, renderRubric, renderLabeling, renderSynthetic } from '../../visualizations/evals.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function model() {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));

export const GOLDEN_CODE = ['const cases = loadGoldenSet();            // question, reference, facts, tags', 'for (const c of cases) verdict[c.id] = grade(c, await assistant(c.question));', 'report(passRate(verdict), wilsonInterval(passes, cases.length));'];
export const ERROR_CODE = ['const failed = cases.filter((c) => verdict[c.id] === "fail");', 'for (const f of failed) notes[f.id] = readAndDescribe(f);   // open coding', 'const categories = group(notes);                        // axial coding', 'fixFirst(largest(count(categories)));'];
export const JUDGE_CODE = ['const prompt = judgePrompt({ criteria, question, reference, answer });', 'const { verdict } = JSON.parse((await llm.chat({ messages: prompt, temperature: 0 })).content);', 'compare(verdicts, humanLabels);   // agreement, kappa, confusion matrix'];
export const PAIRWISE_CODE = ['for (const c of cases) {', '  const first = await judge(c, x, y);              // x shown as A', '  const second = await judge(c, y, x);             // order swapped', '  outcome = first === second ? first : "tie"; }'];
export const RUBRIC_CODE = ['const prompt = rubricPrompt(rubric, { question, reference, answer });', 'const scores = JSON.parse((await llm.chat({ messages: prompt })).content);', 'compare(scores, humanScores); gate(scores);'];
export const LABEL_CODE = ['give both annotators the guideline and the same answers', 'each labels alone: pass or fail, with a note when unsure', 'kappa(labelsA, labelsB); discuss disagreements; fix the guideline'];
export const SYNTH_CODE = ['const tuples = product × intent × persona;', 'remove near-duplicates (word overlap ≥ 70%)', 'reject invalid questions (unknown products, impossible order numbers)', 'a person reviews what is left', 'measure coverage of the tuples'];

const playerOpts = (title, render, codeLines, legend = ['relevant', 'blocked']) => ({ title, render, codeLines, label: 'simulated', legend });

export async function mountGoldenSetViz(container) {
  const version = select('Assistant', [['v1', BOT_RUNS.v1.label], ['v2', BOT_RUNS.v2.label]], { value: 'v1' });
  const grader = select('Graded by', [['human', 'Human labels (adjudicated)'], ['code', 'Code checks (required and forbidden facts)']], { value: 'human' });
  const player = createPlayer(playerOpts('Run the golden set', renderGolden, GOLDEN_CODE));
  function update() {
    const v = version.input.value;
    player.setTrace(traceGolden({ cases: GOLDEN_SET, run: BOT_RUNS[v], labels: HUMAN_LABELS[v], grader: grader.input.value }).steps, { startAt: 'end' });
  }
  for (const s of [version, grader]) s.input.addEventListener('change', update);
  shell(container, '24 questions for Acme\u2019s support assistant, each with a reference answer the support lead checked. Run a version of the assistant over all of them and grade each answer.', [version, grader], player.element, 'Questions, answers and labels are invented; the assistant\u2019s answers are scripted (simulated).');
  update();
  return { destroy: player.destroy };
}

export async function mountErrorAnalysisViz(container) {
  const version = select('Assistant', [['v1', 'v1 (10 failures)'], ['v2', 'v2 (3 failures)']], { value: 'v1' });
  const player = createPlayer(playerOpts('Read, note, group, count', renderErrorAnalysis, ERROR_CODE, ['selected', 'blocked']));
  function update() {
    const v = version.input.value;
    player.setTrace(traceErrorAnalysis({ cases: GOLDEN_SET, run: BOT_RUNS[v], labels: HUMAN_LABELS[v], notes: FAILURE_NOTES[v] }).steps, { startAt: 'end' });
  }
  version.input.addEventListener('change', update);
  shell(container, 'Read every failed answer, write down what went wrong in your own words, then group the notes into categories and count them. Fix the biggest category first.', [version], player.element, 'The notes and categories are the support lead\u2019s (invented); the counts are computed. Striped marks: the right document was never retrieved.');
  update();
  return { destroy: player.destroy };
}

export async function mountLlmJudgeViz(container) {
  loading(container);
  const llm = await model();
  const setup = select('Judge prompt', [['vague', 'Vague: "Is this a good answer?"'], ['criteria', 'Specific criteria, no reference'], ['reference', 'Criteria + reference answer']], { value: 'reference' });
  const items = judgeItems({ cases: GOLDEN_SET, runs: BOT_RUNS, labels: HUMAN_LABELS });
  const player = createPlayer(playerOpts('Does the judge agree with the humans?', renderJudge, JUDGE_CODE, ['relevant', 'blocked']));
  function update() {
    player.setTrace(traceJudge({ llm, setup: setup.input.value, items }).steps, { startAt: 'end' });
  }
  setup.input.addEventListener('change', update);
  shell(container, 'A model grades all 48 answers (v1 and v2) as PASS or FAIL. Compare its verdicts with the human labels before trusting it.', [setup], player.element, 'The judge is the Mock LLM: its verdicts come from simple, explainable rules (simulated), not from a real model.');
  update();
  return { destroy: player.destroy };
}

export async function mountPairwiseViz(container) {
  loading(container);
  const llm = await model();
  const order = select('Order', [['x-first', 'One order: v2 shown first'], ['y-first', 'One order: v1 shown first'], ['both', 'Both orders (swap)']], { value: 'both' });
  const rule = select('Length rule in the prompt', [['off', 'Off'], ['on', 'On: "length is not quality"']], { value: 'off' });
  const player = createPlayer(playerOpts('Which answer is better?', renderPairwise, PAIRWISE_CODE, ['selected', 'blocked']));
  function update() {
    const o = order.input.value;
    const [x, y] = o === 'y-first' ? ['v1', 'v2'] : ['v2', 'v1'];
    player.setTrace(tracePairwise({ llm, cases: GOLDEN_SET, runs: BOT_RUNS, x, y, swap: o === 'both', lengthRule: rule.input.value === 'on' }).steps, { startAt: 'end' });
  }
  for (const s of [order, rule]) s.input.addEventListener('change', update);
  shell(container, 'The judge sees one question and two answers, v1\u2019s and v2\u2019s, and picks the better one. Change which answer it sees first.', [order, rule], player.element, 'The judge is the Mock LLM, with a preference for the first answer on close calls and for longer answers built in (simulated, to show the biases).');
  update();
  return { destroy: player.destroy };
}

export async function mountRubricViz(container) {
  loading(container);
  const llm = await model();
  const mode = select('Rubric', [['vague', 'Vague: criteria names only'], ['anchored', 'Anchored: every score described, with the reference']], { value: 'anchored' });
  const items = HUMAN_RUBRIC_SCORES.map((s) => {
    const c = GOLDEN_SET.find((x) => x.id === s.id);
    return { key: `${s.version}/${s.id}`, question: c.question, reference: c.reference, answer: BOT_RUNS[s.version].answers[s.id].answer, human: s.scores };
  });
  const player = createPlayer(playerOpts('Score 1–5 on three criteria', renderRubric, RUBRIC_CODE, ['selected', 'blocked']));
  function update() {
    player.setTrace(traceRubric({ llm, mode: mode.input.value, rubric: RUBRIC, items }).steps, { startAt: 'end' });
  }
  mode.input.addEventListener('change', update);
  shell(container, 'The judge scores 13 answers for correctness, completeness and tone, five times each, and its first run is compared with the support lead\u2019s scores.', [mode], player.element, 'The judge is the Mock LLM (simulated): lenient and unsteady with a vague rubric, steady with anchors. The human scores are invented.');
  update();
  return { destroy: player.destroy };
}

export async function mountHumanLabelingViz(container) {
  const round = select('Round', [['1', 'Round 1: guideline v1 ("is it good?")'], ['2', 'Round 2: guideline v2 (rules + examples)']], { value: '1' });
  const player = createPlayer(playerOpts('Two annotators, the same 24 answers', renderLabeling, LABEL_CODE, ['selected', 'blocked']));
  function update() {
    player.setTrace(traceLabeling({ cases: GOLDEN_SET, run: BOT_RUNS.v1, round: LABEL_ROUNDS[round.input.value], guidelines: GUIDELINES, names: ANNOTATORS }).steps, { startAt: 'end' });
  }
  round.input.addEventListener('change', update);
  shell(container, 'Priya and Karan label v1\u2019s answers separately. Where they disagree, the guideline is usually the problem, not the people.', [round], player.element, 'Annotators, labels and notes are invented; agreement and kappa are computed.');
  update();
  return { destroy: player.destroy };
}

export async function mountSyntheticViz(container) {
  loading(container);
  const llm = await model();
  const mode = select('How the questions are generated', [['naive', '"Write 20 test questions"'], ['tuples', 'One per product × intent × persona']], { value: 'tuples' });
  const player = createPlayer(playerOpts('Generate, filter, review', renderSynthetic, SYNTH_CODE, ['relevant', 'blocked']));
  function update() {
    player.setTrace(traceSynthetic({ llm, mode: mode.input.value, dimensions: DIMENSIONS, naivePrompt: NAIVE_PROMPT, knownProducts: KNOWN_PRODUCTS, review: REVIEW }).steps, { startAt: 'end' });
  }
  mode.input.addEventListener('change', update);
  shell(container, 'Generate test questions with a model, then filter them. Compare one open request with one question per combination of product, intent and persona.', [mode], player.element, 'The generator is the Mock LLM (templates with two deliberate mistakes, simulated); the review decisions are invented.');
  update();
  return { destroy: player.destroy };
}
