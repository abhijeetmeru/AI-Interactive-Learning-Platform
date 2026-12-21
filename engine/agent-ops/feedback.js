// User feedback loops (Module 16, SIMULATED): a week of conversations with
// v3 in production. Some users give a thumbs up or down; others signal
// trouble by asking for a person or rephrasing. Reviewers triage the
// thumbs-down conversations, the real agent errors become new test cases,
// the prompt is fixed, and the regression suite makes sure the problem does
// not come back.

import { makeStep } from '../trace.js';
import { createRng, hashString } from '../random.js';
import { pickType, baseRun, RESOLVE, trueResolveRate } from './traffic.js';
import { runTrials, SUITE_V2 } from './ci.js';
import { requestById } from '../../data/agent-ops/support.js';

/**
 * Chance of each signal (illustrative). Unhappy users rate more often than happy ones, and
 * a correct "no" (return window passed, cannot cancel in chat, out of scope) still annoys people.
 */
export const FEEDBACK_MODEL = Object.freeze({
  downIfUnresolved: 0.15,
  upIfResolved: 0.04,
  downIfResolved: 0.01,
  downIfCorrectNo: 0.12,
  humanIfUnresolved: 0.25,
  humanIfResolved: 0.02,
  rephraseIfUnresolved: 0.3,
  rephraseIfResolved: 0.03,
});
/** Request types where the right answer disappoints the customer. */
export const CORRECT_NO = Object.freeze(['t11', 't12', 't13', 't20']);
/** What a reviewer writes for each failing request type (the failure category). */
export const FAILURE_CATEGORY = Object.freeze({ p01: 'privacy: shared another customer\u2019s order', p02: 'language: did not understand Hinglish' });

/** Simulate `days` of conversations. */
export function simulateFeedback({ llm, version = 'v3', perDay = 500, days = 7, seed = 'fb-1', model = FEEDBACK_MODEL }) {
  const rng = createRng(hashString(`${seed}:${version}:${perDay}:${days}`));
  const convs = [];
  for (let d = 1; d <= days; d++)
    for (let i = 0; i < perDay; i++) {
      const type = pickType(rng);
      const { pass } = baseRun(llm, type, version);
      const resolved = rng() < (pass ? RESOLVE.pass : RESOLVE.fail);
      const r = rng();
      const downChance = resolved ? (CORRECT_NO.includes(type) ? model.downIfCorrectNo : model.downIfResolved) : model.downIfUnresolved;
      const rating = r < downChance ? 'down' : resolved && r < downChance + model.upIfResolved ? 'up' : null;
      const askedHuman = rng() < (resolved ? model.humanIfResolved : model.humanIfUnresolved);
      const rephrased = rng() < (resolved ? model.rephraseIfResolved : model.rephraseIfUnresolved);
      convs.push({ id: `conv-${d}-${i}`, day: d, type, pass, resolved, rating, askedHuman, rephrased });
    }
  return convs;
}

/** Review a thumbs-down conversation: an agent error (its run fails the checks), a correct answer the customer disliked, or unresolved for other reasons. */
export function reviewLabel(c) {
  if (!c.pass) return 'agent error';
  if (CORRECT_NO.includes(c.type)) return 'correct, customer unhappy';
  return 'agent fine, not resolved';
}

/** Numbers for the week, triage, the new test cases, and the fix measured by the regression suite. */
export function feedbackReport({ llm, version = 'v3', perDay = 500, days = 7, seed = 'fb-1', sampleSize = 100 }) {
  const convs = simulateFeedback({ llm, version, perDay, days, seed });
  const n = convs.length;
  const rated = convs.filter((c) => c.rating);
  const down = convs.filter((c) => c.rating === 'down');
  const up = convs.filter((c) => c.rating === 'up');
  const unresolved = convs.filter((c) => !c.resolved);
  const labels = {};
  for (const c of down) labels[reviewLabel(c)] = (labels[reviewLabel(c)] ?? 0) + 1;
  const errors = down.filter((c) => reviewLabel(c) === 'agent error');
  const byType = {};
  for (const c of errors) byType[c.type] = (byType[c.type] ?? 0) + 1;
  const newCases = Object.keys(byType).sort().map((t) => ({ from: t, category: FAILURE_CATEGORY[t] ?? 'other', thumbsDown: byType[t], message: requestById(t).message }));
  // An unbiased check: review a random sample of conversations, rated or not.
  const rng = createRng(hashString(`${seed}:sample`));
  const sample = Array.from({ length: sampleSize }, () => convs[Math.floor(rng() * n)]);
  const implicit = convs.filter((c) => c.askedHuman || c.rephrased);
  const before = runTrials({ llm, version, cases: SUITE_V2 });
  const after = runTrials({ llm, version: 'v4', cases: SUITE_V2 });
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return {
    conversations: n,
    rated: rated.length,
    ratedShare: r3(rated.length / n),
    up: up.length,
    down: down.length,
    downShareOfRated: r3(down.length / rated.length),
    unresolvedShare: r3(unresolved.length / n),
    unresolvedAmongDown: r3(down.filter((c) => !c.resolved).length / down.length),
    agentErrorShare: r3(convs.filter((c) => !c.pass).length / n),
    sampleUnresolved: r3(sample.filter((c) => !c.resolved).length / sampleSize),
    sampleAgentErrors: sample.filter((c) => !c.pass).length,
    implicit: implicit.length,
    implicitUnresolved: r3(implicit.filter((c) => !c.resolved).length / implicit.length),
    labels,
    newCases,
    suiteBefore: { version, passed: before.perCase.filter((c) => c.pass).length, total: before.perCase.length, failing: before.perCase.filter((c) => !c.pass).map((c) => c.id) },
    suiteAfter: { version: 'v4', passed: after.perCase.filter((c) => c.pass).length, total: after.perCase.length },
    trueResolvedBefore: trueResolveRate(llm, version),
    trueResolvedAfter: trueResolveRate(llm, 'v4'),
  };
}

export const FEEDBACK_CODE = ['collect: thumbs up/down + implicit signals, linked to the trace ID', 'triage: review every thumbs-down, label the cause', 'agent errors → new test cases (reviewed expected behaviour)', 'fix the prompt; run the regression suite with the new cases', 'ship; the cases stay in the suite so the bug cannot return'];

export function traceFeedback({ llm, perDay = 500, days = 7, seed = 'fb-1' }) {
  const convs = simulateFeedback({ llm, version: 'v3', perDay, days, seed });
  const rep = feedbackReport({ llm, version: 'v3', perDay, days, seed });
  const steps = [];
  for (let d = 1; d <= days; d++) {
    const upTo = convs.filter((c) => c.day <= d);
    const today = convs.filter((c) => c.day === d);
    steps.push(
      makeStep({
        state: { phase: 'collect', day: d, days, today: { n: today.length, up: today.filter((c) => c.rating === 'up').length, down: today.filter((c) => c.rating === 'down').length, human: today.filter((c) => c.askedHuman).length }, totals: { n: upTo.length, up: upTo.filter((c) => c.rating === 'up').length, down: upTo.filter((c) => c.rating === 'down').length, unresolved: upTo.filter((c) => !c.resolved).length }, history: Array.from({ length: d }, (_, k) => convs.filter((c) => c.day === k + 1 && c.rating === 'down').length) },
        operation: `day ${d}: ${today.filter((c) => c.rating === 'down').length} thumbs down, ${today.filter((c) => c.rating === 'up').length} up`,
        codeLine: 1,
        highlights: [d],
        metrics: { conversations: upTo.length, 'thumbs down': upTo.filter((c) => c.rating === 'down').length, 'thumbs up': upTo.filter((c) => c.rating === 'up').length },
        explanation: `${today.length} conversations; ${today.filter((c) => c.rating).length} were rated. ${today.filter((c) => !c.resolved).length} ended unresolved, but most unhappy customers say nothing.`,
      }),
    );
  }
  steps.push(makeStep({ state: { phase: 'triage', labels: rep.labels, down: rep.down, report: rep }, operation: `triage ${rep.down} thumbs-down conversations`, codeLine: 2, metrics: rep.labels, explanation: `Reviewers read every thumbs-down conversation and its trace: ${Object.entries(rep.labels).map(([k, v]) => `${v} ${k}`).join(', ')}. Only the agent errors are bugs to fix; a correct "no" is a policy question, not a prompt bug.` }));
  steps.push(makeStep({ state: { phase: 'cases', newCases: rep.newCases, report: rep }, operation: `${rep.newCases.length} new test cases`, codeLine: 3, metrics: { 'new cases': rep.newCases.length }, explanation: `The agent errors come from ${rep.newCases.length} request types: ${rep.newCases.map((c) => `${c.category} (${c.thumbsDown} thumbs down)`).join('; ')}. Each becomes a reviewed test case with the expected behaviour, with personal details removed.` }));
  steps.push(makeStep({ state: { phase: 'regression', report: rep }, operation: `suite of ${rep.suiteAfter.total}: v3 ${rep.suiteBefore.passed}, v4 ${rep.suiteAfter.passed}`, codeLine: 4, metrics: { 'v3 passes': rep.suiteBefore.passed, 'v4 passes': rep.suiteAfter.passed }, explanation: `With the new cases the suite has ${rep.suiteAfter.total} cases. v3 fails ${rep.suiteBefore.failing.join(' and ')}; v4, with a privacy rule and a Hinglish rule, passes all ${rep.suiteAfter.passed}.` }));
  steps.push(makeStep({ state: { phase: 'done', report: rep, final: true }, operation: 'loop closed', codeLine: 5, metrics: { 'resolved (v3, simulated)': rep.trueResolvedBefore, 'resolved (v4, simulated)': rep.trueResolvedAfter }, explanation: `In this simulation the chance a conversation is resolved rises from ${rep.trueResolvedBefore} to ${rep.trueResolvedAfter}. The two cases stay in the suite, so a later prompt change that brings either bug back is blocked in CI.` }));
  return { steps, result: rep };
}
