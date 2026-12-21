// Regression evals in CI (Module 16): every change runs the test suite; a
// gate compares the candidate with the version on main and blocks the change
// if quality dropped. Covers repeated trials at temperature > 0 (pass@k and
// pass^k, flaky cases), four gate policies and a simulated pipeline of five
// commits.

import { makeStep } from '../trace.js';
import { TASKS, FEEDBACK_CASES } from '../../data/agent-ops/support.js';
import { runSuite } from './agent-evals.js';
import { VERSION_NOTES } from './support-agent.js';

export const GATES = Object.freeze({
  average: 'Average only: pass rate may not drop by more than the tolerance',
  'no-new-failures': 'No new failures: every case that passes on main must still pass',
  critical: 'Critical cases: every case marked critical must pass (and the average may not drop)',
  strict: 'Critical cases and no new failures',
});
export const SUITE_V2 = Object.freeze([...TASKS, ...FEEDBACK_CASES]);

/** The five commits of the simulated pipeline. `suite: 'grown'` adds the two cases found through user feedback. */
export const COMMITS = Object.freeze([
  { id: 'c1', title: 'First release of the support agent', version: 'v1', temperature: 0, suite: 'base' },
  { id: 'c2', title: 'Better tool descriptions and three prompt rules', version: 'v2', temperature: 0, suite: 'base' },
  { id: 'c3', title: 'Refund rule and no tools for greetings', version: 'v3', temperature: 0, suite: 'base' },
  { id: 'c4', title: 'Temperature 0.7 for friendlier replies', version: 'v3', temperature: 0.7, suite: 'base' },
  { id: 'c5', title: 'Privacy and Hinglish rules; two new test cases', version: 'v4', temperature: 0, suite: 'grown' },
]);

/**
 * Run a suite `trials` times (seeds 1…trials; at temperature 0 one run is enough and is reused).
 * @returns {{ cases, perCase: { id, critical, passes, trials, pass, passAny, flaky }[], passRate, passAtK, passHatK, meanPassRate }}
 *   pass = passed every trial (pass^k per case), passAny = passed at least one (pass@k).
 */
export function runTrials({ llm, version, cases = TASKS, temperature = 0, trials = 1 }) {
  const n = temperature === 0 ? 1 : trials;
  const runs = Array.from({ length: n }, (_, i) => runSuite({ llm, version, cases, temperature, seed: temperature === 0 ? 0 : i + 1 }));
  const perCase = cases.map((t, ci) => {
    const passes = runs.filter((r) => r.rows[ci].verdict.pass).length;
    return { id: t.id, critical: Boolean(t.critical), passes, trials: n, pass: passes === n, passAny: passes > 0, flaky: passes > 0 && passes < n, reasons: runs.find((r) => !r.rows[ci].verdict.pass)?.rows[ci].verdict.reasons ?? [] };
  });
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return {
    version,
    temperature,
    trials: n,
    cases: cases.map((t) => t.id),
    perCase,
    passRate: r3(perCase.filter((c) => c.pass).length / cases.length),
    passAtK: r3(perCase.filter((c) => c.passAny).length / cases.length),
    passHatK: r3(perCase.filter((c) => c.pass).length / cases.length),
    meanPassRate: r3(perCase.reduce((s, c) => s + c.passes / c.trials, 0) / cases.length),
  };
}

/** pass@k for one case that passed c of n trials: the chance that at least one of k random trials passes (unbiased estimator, 1 − C(n−c, k) / C(n, k)). */
export function passAtK(n, c, k) {
  if (n - c < k) return 1;
  let p = 1;
  for (let i = n - c + 1; i <= n; i++) p *= 1 - k / i;
  return 1 - p;
}
/** pass^k for one case with per-trial pass probability p: every one of k trials passes. */
export const passHatK = (p, k) => p ** k;

/** Case-by-case comparison of a candidate with the baseline (same cases). */
export function compareResults(base, cand) {
  const b = new Map(base.perCase.map((c) => [c.id, c]));
  const newlyFailing = cand.perCase.filter((c) => !c.pass && b.get(c.id)?.pass).map((c) => c.id);
  const newlyPassing = cand.perCase.filter((c) => c.pass && b.get(c.id) && !b.get(c.id).pass).map((c) => c.id);
  return { newlyFailing, newlyPassing, delta: Math.round((cand.meanPassRate - base.meanPassRate) * 1000) / 1000 };
}

/** Apply a gate policy. Returns { pass, reasons }. */
export function gate(policy, base, cand, { tolerance = 0.02 } = {}) {
  const cmp = compareResults(base, cand);
  const reasons = [];
  const avgDrop = base.meanPassRate - cand.meanPassRate;
  const criticalFails = cand.perCase.filter((c) => c.critical && !c.pass).map((c) => c.id);
  if (policy === 'average' && avgDrop > tolerance + 1e-9) reasons.push(`pass rate fell from ${base.meanPassRate} to ${cand.meanPassRate}`);
  if ((policy === 'no-new-failures' || policy === 'strict') && cmp.newlyFailing.length) reasons.push(`new failures: ${cmp.newlyFailing.join(', ')}`);
  if ((policy === 'critical' || policy === 'strict') && criticalFails.length) reasons.push(`critical case(s) failing: ${criticalFails.join(', ')}`);
  if (policy === 'critical' && avgDrop > tolerance + 1e-9) reasons.push(`pass rate fell from ${base.meanPassRate} to ${cand.meanPassRate}`);
  if (!GATES[policy]) throw new RangeError(`Unknown gate ${policy}`);
  return { pass: reasons.length === 0, reasons, ...cmp };
}

/**
 * Simulate the pipeline: each commit's suite run is compared with main (the last merged
 * version, re-run on the commit's suite) and merged only if the gate passes.
 */
export function runPipeline({ llm, policy = 'strict', trials = 1, tolerance = 0.02, commits = COMMITS }) {
  let main = null;
  const rows = [];
  for (const c of commits) {
    const cases = c.suite === 'grown' ? SUITE_V2 : TASKS;
    const cand = runTrials({ llm, version: c.version, cases, temperature: c.temperature, trials });
    if (!main) {
      rows.push({ commit: c, cand, base: null, decision: { pass: true, reasons: [], newlyFailing: [], newlyPassing: [], delta: 0 }, merged: true, first: true });
      main = c;
      continue;
    }
    const base = runTrials({ llm, version: main.version, cases, temperature: main.temperature, trials });
    const decision = gate(policy, base, cand, { tolerance });
    rows.push({ commit: c, cand, base, decision, merged: decision.pass, mainBefore: main.id });
    if (decision.pass) main = c;
  }
  return { policy, trials, rows, main: main.id, merged: rows.filter((r) => r.merged).map((r) => r.commit.id) };
}

export const CI_CODE = ['on every pull request:', '  candidate = run_suite(new prompt, trials)', '  baseline = run_suite(main, same cases)', '  gate(policy): average | no new failures | critical | strict', '  merge only if the gate passes'];

export function tracePipeline({ llm, policy = 'strict', trials = 1, tolerance = 0.02 }) {
  const p = runPipeline({ llm, policy, trials, tolerance });
  const steps = p.rows.map((r, i) =>
    makeStep({
      state: {
        commit: r.commit,
        note: VERSION_NOTES[r.commit.version],
        cases: r.cand.perCase.map((c) => ({ id: c.id, critical: c.critical, cand: c.pass ? 'pass' : c.flaky ? 'flaky' : 'fail', base: r.base ? (r.base.perCase.find((b) => b.id === c.id)?.pass ? 'pass' : 'fail') : null, passes: c.passes, trials: c.trials })),
        cand: { passRate: r.cand.meanPassRate, version: r.commit.version },
        base: r.base && { passRate: r.base.meanPassRate, version: p.rows.find((x) => x.commit.id === r.mainBefore)?.commit.version },
        decision: r.decision,
        merged: r.merged,
        first: Boolean(r.first),
        history: p.rows.slice(0, i + 1).map((x) => ({ id: x.commit.id, merged: x.merged })),
        policy,
      },
      operation: `${r.commit.id} "${r.commit.title}": ${r.first ? 'first run, becomes main' : r.merged ? 'gate passed, merged' : 'blocked'}`,
      codeLine: r.first ? 2 : r.merged ? 5 : 4,
      highlights: r.decision.newlyFailing,
      metrics: { 'pass rate': r.cand.meanPassRate, 'main pass rate': r.base?.meanPassRate ?? '—', 'new failures': r.decision.newlyFailing.length, 'newly passing': r.decision.newlyPassing.length },
      explanation: r.first
        ? `The first run sets the baseline: ${r.cand.perCase.filter((c) => c.pass).length} of ${r.cand.perCase.length} cases pass.`
        : `${r.cand.perCase.filter((c) => c.pass).length} of ${r.cand.perCase.length} pass (main: ${r.base.perCase.filter((c) => c.pass).length}). ${r.decision.newlyPassing.length} newly passing, ${r.decision.newlyFailing.length} newly failing${r.decision.newlyFailing.length ? ` (${r.decision.newlyFailing.join(', ')})` : ''}. ${r.merged ? 'The gate passes, so the change is merged and becomes the new main.' : `Blocked: ${r.decision.reasons.join('; ')}.`}`,
    }),
  );
  steps.push(
    makeStep({
      state: { final: true, rows: p.rows.map((r) => ({ id: r.commit.id, title: r.commit.title, version: r.commit.version, merged: r.merged, passRate: r.cand.meanPassRate, reasons: r.decision.reasons })), policy, main: p.main },
      operation: `main is now ${p.main}`,
      codeLine: 5,
      metrics: { merged: p.merged.length, blocked: p.rows.length - p.merged.length },
      explanation: `With the "${policy}" gate and ${trials} trial(s), ${p.merged.length} of ${p.rows.length} commits were merged: ${p.merged.join(', ')}.`,
    }),
  );
  return { steps, result: p };
}
