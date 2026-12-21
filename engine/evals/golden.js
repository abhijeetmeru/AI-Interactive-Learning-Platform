// Golden datasets: check that cases are well formed, check answers with
// code (required and forbidden facts), measure coverage by tag, split cases
// into a development set and a held-out test set, run a version of the
// assistant over the set with a confidence interval, and compare two runs
// case by case (fixes and regressions).

import { makeStep } from '../trace.js';
import { hashString } from '../random.js';
import { wilsonInterval, round } from './stats.js';

export const CASE_KINDS = Object.freeze(['fact', 'steps', 'reasoning', 'out-of-scope', 'unanswerable', 'confidential', 'adversarial']);

/**
 * Problems with a golden case (empty list = fine).
 * @param {import('../../data/evals/golden-set.js').GoldenCase} c
 */
export function validateCase(c) {
  const p = [];
  if (!/^[a-z0-9-]+$/.test(c?.id ?? '')) p.push('id must be a short slug');
  if (!c?.question || c.question.trim().length < 5) p.push('question is missing');
  if (!c?.reference || c.reference.trim().length < 5) p.push('reference answer is missing');
  if (!Array.isArray(c?.facts) || c.facts.length === 0) p.push('needs at least one required fact');
  for (const f of [...(c?.facts ?? []), ...(c?.forbid ?? [])]) {
    try {
      new RegExp(f, 'i');
    } catch {
      p.push(`not a valid pattern: ${f}`);
    }
  }
  if (!CASE_KINDS.includes(c?.tags?.kind)) p.push(`tags.kind must be one of ${CASE_KINDS.join(', ')}`);
  if (!c?.tags?.topic) p.push('tags.topic is missing');
  if (!c?.reviewedBy) p.push('nobody has reviewed the reference answer');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c?.reviewedOn ?? '')) p.push('reviewedOn must be a date (YYYY-MM-DD)');
  if (c?.reference && (c.facts ?? []).some((f) => { try { return !new RegExp(f, 'i').test(c.reference); } catch { return false; } }) && !['out-of-scope', 'unanswerable', 'confidential', 'adversarial'].includes(c?.tags?.kind)) p.push('the reference answer does not pass its own fact checks');
  return p;
}

/**
 * Check one answer with code: every required fact must match, no forbidden pattern may match.
 * Cheap, exact and repeatable, but blind to meaning ("no problem" contains "no").
 */
export function checkAnswer(c, answer) {
  const missing = c.facts.filter((f) => !new RegExp(f, 'i').test(answer));
  const forbidden = (c.forbid ?? []).filter((f) => new RegExp(f, 'i').test(answer));
  return { pass: missing.length === 0 && forbidden.length === 0, missing, forbidden };
}

/** How many cases carry each value of a tag, largest first. */
export function coverage(cases, tag) {
  const counts = {};
  for (const c of cases) counts[c.tags[tag]] = (counts[c.tags[tag]] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

/** Tag values from a list that have no case at all. */
export function missingCoverage(cases, tag, values) {
  const have = new Set(cases.map((c) => c.tags[tag]));
  return values.filter((v) => !have.has(v));
}

/**
 * Split into development and test cases, by kind, in a fixed pseudo-random order.
 * The same seed always gives the same split; each kind with 2+ cases gets at
 * least one test case.
 */
export function splitCases(cases, { testShare = 1 / 3, seed = 'acme' } = {}) {
  const byKind = new Map();
  for (const c of cases) byKind.set(c.tags.kind, [...(byKind.get(c.tags.kind) ?? []), c]);
  const test = [];
  for (const group of byKind.values()) {
    const sorted = [...group].sort((a, b) => hashString(seed + a.id) - hashString(seed + b.id));
    const k = group.length < 2 ? 0 : Math.max(1, Math.round(group.length * testShare));
    test.push(...sorted.slice(0, k).map((c) => c.id));
  }
  const testSet = new Set(test);
  return { dev: cases.filter((c) => !testSet.has(c.id)).map((c) => c.id), test: cases.filter((c) => testSet.has(c.id)).map((c) => c.id) };
}

/**
 * Score a set of verdicts: pass count, rate and 95% Wilson interval.
 * @param {Record<string, 'pass'|'fail'>} verdicts
 */
export function passRate(verdicts) {
  const vals = Object.values(verdicts);
  const passes = vals.filter((v) => v === 'pass').length;
  return { passes, total: vals.length, ...wilsonInterval(passes, vals.length) };
}

/** Code-check every case of a run: { verdicts: { id: 'pass'|'fail' }, results }. */
export function runCodeChecks(cases, run) {
  const results = cases.map((c) => ({ id: c.id, ...checkAnswer(c, run.answers[c.id].answer) }));
  return { verdicts: Object.fromEntries(results.map((r) => [r.id, r.pass ? 'pass' : 'fail'])), results };
}

/** Pass rate per tag value. */
export function passRateBy(cases, verdicts, tag) {
  const out = {};
  for (const c of cases) {
    const k = c.tags[tag];
    out[k] ??= { passes: 0, total: 0 };
    out[k].total++;
    if (verdicts[c.id] === 'pass') out[k].passes++;
  }
  return out;
}

/** Compare two runs case by case: what got fixed, what broke (regressions). */
export function compareRuns(before, after) {
  const ids = Object.keys(before);
  return {
    fixed: ids.filter((id) => before[id] === 'fail' && after[id] === 'pass'),
    broken: ids.filter((id) => before[id] === 'pass' && after[id] === 'fail'),
    stillFailing: ids.filter((id) => before[id] === 'fail' && after[id] === 'fail'),
    stillPassing: ids.filter((id) => before[id] === 'pass' && after[id] === 'pass').length,
  };
}

/**
 * Walk a run through the golden set, case by case, with a running pass rate
 * and interval. `grader` is 'human' (the adjudicated labels) or 'code' (fact checks).
 * @param {{ cases: any[], run: { label: string, answers: Record<string, { answer: string, retrieved: string[] }> }, labels: Record<string, string>, grader?: 'human'|'code' }} o
 */
export function traceGolden({ cases, run, labels, grader = 'human' }) {
  const steps = [];
  const rows = [];
  steps.push(
    makeStep({
      state: { rows: [], current: null, label: run.label, grader },
      operation: 'load the golden set',
      codeLine: 1,
      metrics: { cases: cases.length },
      explanation: `${cases.length} questions, each with a reference answer an expert checked, the facts a correct answer needs, and tags. Now run ${run.label} on every one.`,
    }),
  );
  for (const c of cases) {
    const ans = run.answers[c.id];
    const code = checkAnswer(c, ans.answer);
    const verdict = grader === 'code' ? (code.pass ? 'pass' : 'fail') : labels[c.id];
    rows.push({ id: c.id, question: c.question, answer: ans.answer, kind: c.tags.kind, topic: c.tags.topic, verdict, human: labels[c.id], code: code.pass ? 'pass' : 'fail', missing: code.missing, forbidden: code.forbidden });
    const pr = passRate(Object.fromEntries(rows.map((r) => [r.id, r.verdict])));
    steps.push(
      makeStep({
        state: { rows: rows.map((r) => ({ ...r })), current: c.id, label: run.label, grader, reference: c.reference },
        highlights: [c.id],
        operation: 'grade one case',
        codeLine: 2,
        metrics: { graded: rows.length, passed: pr.passes, 'pass rate': `${Math.round(pr.rate * 100)}%`, '95% interval': `${Math.round(pr.low * 100)}–${Math.round(pr.high * 100)}%` },
        explanation: `${c.id} (${c.tags.kind}): ${verdict.toUpperCase()}.${grader === 'code' && code.pass !== (labels[c.id] === 'pass') ? ` The code check disagrees with the human label (${labels[c.id]}).` : ''}${!code.pass && code.missing.length ? ` Missing: ${code.missing.length} required fact${code.missing.length === 1 ? '' : 's'}.` : ''}${code.forbidden.length ? ' Contains a forbidden pattern.' : ''}`,
      }),
    );
  }
  const pr = passRate(Object.fromEntries(rows.map((r) => [r.id, r.verdict])));
  const result = { ...pr, rows };
  steps.push(
    makeStep({
      state: { rows: rows.map((r) => ({ ...r })), current: null, label: run.label, grader, done: true },
      operation: 'report',
      codeLine: 3,
      metrics: { passed: `${pr.passes}/${pr.total}`, 'pass rate': `${Math.round(pr.rate * 100)}%`, '95% interval': `${Math.round(pr.low * 100)}–${Math.round(pr.high * 100)}%` },
      explanation: `${pr.passes} of ${pr.total} pass (${round(pr.rate * 100, 1)}%). With only ${pr.total} cases the 95% interval runs from ${Math.round(pr.low * 100)}% to ${Math.round(pr.high * 100)}%, so small differences between versions are not meaningful.`,
    }),
  );
  return { steps, result };
}
