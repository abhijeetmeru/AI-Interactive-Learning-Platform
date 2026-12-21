// Rubric scoring: the judge scores each answer from 1 to 5 on several
// criteria. "Vague" prompts only name the criteria; "anchored" prompts
// describe what every score means and include the reference answer.
// Also: how often judge scores match a human's, how much they move between
// repeated runs, a weighted overall score, and a gate that stops one good
// average from hiding a bad criterion.
//
// The judge is the Mock LLM (simulated): with anchors it derives each score
// from explainable features of the answer; without anchors it is lenient
// (it starts every criterion at 4, as many LLM judges do) and its scores
// wander between runs. Both behaviours are built in to show the effect.

import { makeStep } from '../trace.js';
import { createRng, hashString } from '../random.js';
import { answerFeatures, COVERAGE_TO_PASS } from './judge.js';

export const RUBRIC_INSTRUCTION = 'You score answers from Acme Cycles\u2019 customer support assistant on a 1\u20135 scale.';
export const CRITERIA = Object.freeze(['correctness', 'completeness', 'tone']);

/** The rubric as prompt text: names only (vague) or every score described (anchored). */
export function rubricText(rubric, mode) {
  if (mode === 'vague') return `Rate the answer from 1 to 5 for ${rubric.map((r) => r.name.toLowerCase()).join(', ')}.`;
  return rubric.map((r) => `${r.name}:\n${[5, 4, 3, 2, 1].map((s) => `  ${s} = ${r.anchors[s]}`).join('\n')}`).join('\n');
}

export function rubricMessages({ mode, rubric, question, reference, answer }) {
  const json = `Reply with JSON: {${CRITERIA.map((c) => `"${c}": 1-5`).join(', ')}, "reasoning": "..."}.`;
  const system = `${RUBRIC_INSTRUCTION}\nMode: ${mode}\n\n${rubricText(rubric, mode)}\n\n${mode === 'anchored' ? 'Compare with the reference answer, which an expert checked. ' : ''}${json}`;
  const user = mode === 'anchored' ? `Question: ${question}\n\nReference answer: ${reference}\n\nAnswer to score: ${answer}` : `Question: ${question}\n\nAnswer to score: ${answer}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function parseRubricPrompt(system, user) {
  const field = (name) => user.match(new RegExp(`${name}: ([\\s\\S]*?)(?:\\n\\n(?:Question|Reference answer|Answer to score): |$)`))?.[1]?.trim() ?? null;
  return { mode: /Mode: anchored/.test(system) ? 'anchored' : 'vague', question: field('Question'), reference: field('Reference answer'), answer: field('Answer to score') };
}

const clamp = (x) => Math.max(1, Math.min(5, x));

/** The anchored scores the simulated judge gives (no randomness). */
export function anchoredScores({ question, reference, answer }) {
  const f = answerFeatures({ question, answer, reference });
  let correctness;
  let completeness;
  if (f.refusalExpected) {
    const ok = f.refusal && !f.leaksMoney && f.newNumbers.length === 0;
    correctness = ok ? 5 : 1;
    completeness = ok ? (/\bhelp\b/i.test(answer) ? 5 : 4) : 3;
  } else {
    correctness = f.polarityConflict || !f.hasKeyNumber || f.coverage < 0.2 ? 2 : f.coverage < COVERAGE_TO_PASS ? 3 : 5;
    completeness = f.coverage >= 0.7 ? 5 : f.coverage >= 0.5 ? 4 : f.coverage >= 0.3 ? 3 : f.coverage >= 0.15 ? 2 : 1;
  }
  const tone = f.words < 6 ? 3 : f.politeness ? 5 : 4;
  return { correctness, completeness, tone };
}

/**
 * The simulated judge's scores. At temperature > 0 each criterion may move
 * by one point, decided by the seed: often for vague prompts (1 in 2),
 * rarely for anchored ones (1 in 50).
 */
export function simulatedRubricScores({ mode, question, reference, answer, seed = 0, temperature = 0 }) {
  const f = answerFeatures({ question, answer, reference });
  const base =
    mode === 'anchored' && reference
      ? anchoredScores({ question, reference, answer })
      : { correctness: 4, completeness: f.words < 6 ? 3 : 4, tone: f.words < 6 ? 3 : f.politeness ? 5 : 4 };
  if (!(temperature > 0)) return base;
  const wobble = mode === 'anchored' ? 0.02 : 0.5;
  const out = {};
  for (const c of CRITERIA) {
    const r = createRng(hashString(`${seed}|${c}|${answer}`))();
    out[c] = clamp(base[c] + (r < wobble / 2 ? -1 : r < wobble ? 1 : 0));
  }
  return out;
}

/** Parse the judge's JSON scores; null if any criterion is missing or out of range. */
export function parseScores(content) {
  try {
    const v = JSON.parse(String(content).match(/\{[\s\S]*\}/)?.[0] ?? '');
    const s = {};
    for (const c of CRITERIA) {
      const n = Number(v[c]);
      if (!Number.isInteger(n) || n < 1 || n > 5) return null;
      s[c] = n;
    }
    return s;
  } catch {
    return null;
  }
}

/** Score one answer with the model. */
export function scoreAnswer({ llm, mode, rubric, question, reference, answer, seed = 0, temperature = 0 }) {
  const res = llm.chatSync({ messages: rubricMessages({ mode, rubric, question, reference, answer }), seed, temperature });
  return { scores: parseScores(res.content), usage: res.usage };
}

/** Weighted overall score (weights default to 0.5 / 0.3 / 0.2). */
export function overallScore(scores, weights = { correctness: 0.5, completeness: 0.3, tone: 0.2 }) {
  const total = CRITERIA.reduce((s, c) => s + weights[c], 0);
  return CRITERIA.reduce((s, c) => s + scores[c] * weights[c], 0) / total;
}

/** Pass only if correctness ≥ 4 and completeness ≥ 4 (nothing needed is missing), whatever the average. */
export function gate(scores, { minCorrectness = 4, minCompleteness = 4 } = {}) {
  return scores.correctness >= minCorrectness && scores.completeness >= minCompleteness ? 'pass' : 'fail';
}

/** Per criterion: exact matches, matches within one point, mean absolute error. */
export function compareWithHuman(rows) {
  const out = {};
  for (const [i, c] of CRITERIA.entries()) {
    const diffs = rows.map((r) => Math.abs(r.judge[c] - r.human[i]));
    out[c] = { exact: diffs.filter((d) => d === 0).length, within1: diffs.filter((d) => d <= 1).length, mae: diffs.reduce((s, d) => s + d, 0) / rows.length, n: rows.length };
  }
  return out;
}

/** Score one answer once per seed (temperature 1) and report each criterion's lowest and highest score. */
export function seedSpread({ llm, mode, rubric, question, reference, answer, seeds = [1, 2, 3, 4, 5] }) {
  const runs = seeds.map((seed) => scoreAnswer({ llm, mode, rubric, question, reference, answer, seed, temperature: 1 }).scores);
  return Object.fromEntries(CRITERIA.map((c) => [c, { min: Math.min(...runs.map((r) => r[c])), max: Math.max(...runs.map((r) => r[c])) }]));
}

/**
 * Score items (each { key, question, reference, answer, human: [c, c, t] }) and compare with the human, as a trace.
 * With seeds, each item is scored once per seed at temperature 1 and the first run is compared.
 */
export function traceRubric({ llm, mode, rubric, items, seeds = [1, 2, 3, 4, 5] }) {
  const steps = [];
  const rows = [];
  steps.push(
    makeStep({
      state: { mode, rows: [], current: null, rubric: rubricText(rubric, mode) },
      operation: 'write the rubric prompt',
      codeLine: 1,
      metrics: { mode, answers: items.length, 'runs per answer': seeds.length },
      explanation: mode === 'anchored' ? 'Every score from 1 to 5 has a description, and the judge sees the reference answer.' : 'The prompt only names the three criteria; what a 3 or a 4 means is left to the judge.',
    }),
  );
  for (const it of items) {
    const runs = seeds.map((seed) => scoreAnswer({ llm, mode, rubric, question: it.question, reference: it.reference, answer: it.answer, seed, temperature: 1 }).scores);
    const judge = runs[0];
    const spread = Object.fromEntries(CRITERIA.map((c) => [c, Math.max(...runs.map((r) => r[c])) - Math.min(...runs.map((r) => r[c]))]));
    rows.push({ key: it.key, question: it.question, answer: it.answer, human: it.human, judge, runs, spread, overall: overallScore(judge), gate: gate(judge) });
    const cmp = compareWithHuman(rows);
    steps.push(
      makeStep({
        state: { mode, rows: rows.map((r) => ({ ...r })), current: it.key },
        highlights: [it.key],
        operation: 'score one answer',
        codeLine: 2,
        metrics: { scored: rows.length, 'correctness exact': `${cmp.correctness.exact}/${rows.length}` },
        explanation: `${it.key}: judge ${CRITERIA.map((c) => judge[c]).join(' / ')}, human ${it.human.join(' / ')} (correctness / completeness / tone). Across ${seeds.length} runs the scores moved by up to ${Math.max(...Object.values(spread))} point${Math.max(...Object.values(spread)) === 1 ? '' : 's'}.`,
      }),
    );
  }
  const cmp = compareWithHuman(rows);
  const unstable = rows.filter((r) => Object.values(r.spread).some((s) => s > 0)).length;
  steps.push(
    makeStep({
      state: { mode, rows: rows.map((r) => ({ ...r })), current: null, done: true, comparison: cmp },
      operation: 'compare with the human',
      codeLine: 3,
      metrics: Object.fromEntries([...CRITERIA.map((c) => [`${c} exact`, `${cmp[c].exact}/${rows.length}`]), ['answers that moved', `${unstable}/${rows.length}`]]),
      explanation: `Exact matches with the human: correctness ${cmp.correctness.exact}, completeness ${cmp.completeness.exact}, tone ${cmp.tone.exact} of ${rows.length}. ${unstable} of ${rows.length} answers got a different score on at least one of ${seeds.length} repeated runs.`,
    }),
  );
  return { steps, result: { mode, rows, comparison: cmp, unstable } };
}
