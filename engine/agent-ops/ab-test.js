// A/B testing prompts (Module 16, SIMULATED): users are split between two
// prompt versions by a hash of their ID, each conversation is resolved or not
// (by chances derived from the test suite), and a two-proportion test says
// whether the difference is more than noise. Also: sample size, and why
// checking every day and stopping at the first "significant" result fools you.

import { makeStep } from '../trace.js';
import { createRng, hashString } from '../random.js';
import { pickType, baseRun, RESOLVE, trueResolveRate } from './traffic.js';

export const Z95 = 1.959964;
export const Z80 = 0.841621;

/** Standard normal cumulative distribution (Abramowitz and Stegun 26.2.17, error below 7.5e-8). */
export function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

/** Sticky assignment: the same user always gets the same arm. */
export const assignArm = (userId, salt = 'prompt-test-1', shareB = 50) => (hashString(`${salt}:${userId}`) % 100 < shareB ? 'B' : 'A');

/**
 * Two-proportion z-test (pooled) with a 95% interval for the difference (unpooled).
 * @returns {{ pA, pB, diff, z, pValue, ciLow, ciHigh, significant }}
 */
export function twoProportionTest(sA, nA, sB, nB) {
  const pA = sA / nA;
  const pB = sB / nB;
  const pool = (sA + sB) / (nA + nB);
  const sePool = Math.sqrt(pool * (1 - pool) * (1 / nA + 1 / nB));
  const z = sePool ? (pB - pA) / sePool : 0;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  const se = Math.sqrt((pA * (1 - pA)) / nA + (pB * (1 - pB)) / nB);
  return { pA, pB, diff: pB - pA, z, pValue, ciLow: pB - pA - Z95 * se, ciHigh: pB - pA + Z95 * se, significant: pValue < 0.05 };
}

/** Users needed in each arm to detect p1 → p2 with 95% confidence (two-sided) and 80% power. */
export function sampleSizePerArm(p1, p2, zAlpha = Z95, zBeta = Z80) {
  const pBar = (p1 + p2) / 2;
  const a = zAlpha * Math.sqrt(2 * pBar * (1 - pBar));
  const b = zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil(((a + b) / (p2 - p1)) ** 2);
}

/**
 * Simulate an experiment day by day. Each user has one conversation; the arm decides the
 * prompt version, the request type is drawn from the traffic mix, and the conversation is
 * resolved with the chance its scripted run earns (RESOLVE.pass or RESOLVE.fail).
 */
export function simulateExperiment({ llm, a = 'v2', b = 'v3', usersPerDay = 400, days = 14, seed = 'ab-1', salt = 'prompt-test-1' }) {
  const rng = createRng(hashString(`${seed}:${a}:${b}:${usersPerDay}`));
  const counts = { A: { n: 0, s: 0, tokens: 0 }, B: { n: 0, s: 0, tokens: 0 } };
  const daily = [];
  for (let d = 1; d <= days; d++) {
    for (let u = 0; u < usersPerDay; u++) {
      const arm = assignArm(`u-${d}-${u}`, salt);
      const v = arm === 'A' ? a : b;
      const { run, pass } = baseRun(llm, pickType(rng), v);
      counts[arm].n += 1;
      counts[arm].s += rng() < (pass ? RESOLVE.pass : RESOLVE.fail) ? 1 : 0;
      counts[arm].tokens += run.usage.input_tokens + run.usage.output_tokens;
    }
    const t = twoProportionTest(counts.A.s, counts.A.n, counts.B.s, counts.B.n);
    daily.push({ day: d, nA: counts.A.n, sA: counts.A.s, nB: counts.B.n, sB: counts.B.s, ...t, tokensA: counts.A.tokens / counts.A.n, tokensB: counts.B.tokens / counts.B.n });
  }
  return { a, b, usersPerDay, days, daily, final: daily[daily.length - 1], trueA: trueResolveRate(llm, a), trueB: trueResolveRate(llm, b) };
}

/**
 * Many A/A experiments (both arms get the same version, so any "winner" is a false alarm).
 * Compares looking once at the end with checking every day and stopping at the first p < 0.05.
 * Uses the true resolution rate directly (no agent runs) so it is fast.
 */
export function aaPeeking({ rate = 0.85, experiments = 200, days = 14, usersPerDay = 400, seed = 'aa-1' }) {
  const rng = createRng(hashString(`${seed}:${rate}:${experiments}:${days}:${usersPerDay}`));
  let atEnd = 0;
  let peeking = 0;
  for (let e = 0; e < experiments; e++) {
    let nA = 0, sA = 0, nB = 0, sB = 0;
    let stopped = false;
    for (let d = 1; d <= days; d++) {
      for (let u = 0; u < usersPerDay; u++) {
        if (rng() < 0.5) {
          nA += 1;
          sA += rng() < rate ? 1 : 0;
        } else {
          nB += 1;
          sB += rng() < rate ? 1 : 0;
        }
      }
      if (!stopped && twoProportionTest(sA, nA, sB, nB).significant) stopped = true;
    }
    if (stopped) peeking += 1;
    if (twoProportionTest(sA, nA, sB, nB).significant) atEnd += 1;
  }
  return { experiments, atEnd, peeking, atEndRate: atEnd / experiments, peekingRate: peeking / experiments };
}

export const AB_CODE = ['arm = hash(salt + user_id) % 100 < 50 ? "B" : "A"   // sticky', 'conversation uses prompt A or B; record resolved yes/no', 'each day: rates, difference, 95% interval, p-value', 'decide only at the planned end (or with a sequential method)', 'check guardrails: tokens per conversation, escalations'];

export function traceAb({ llm, a = 'v2', b = 'v3', usersPerDay = 400, days = 14, stopping = 'fixed', seed = 'ab-1' }) {
  const ex = simulateExperiment({ llm, a, b, usersPerDay, days, seed });
  const need = sampleSizePerArm(ex.trueA, ex.trueB);
  const steps = [];
  let stoppedAt = null;
  for (const d of ex.daily) {
    if (stopping === 'peek' && stoppedAt === null && d.significant) stoppedAt = d.day;
    const done = stopping === 'peek' ? stoppedAt === d.day : d.day === days;
    steps.push(
      makeStep({
        state: { days: ex.daily.slice(0, d.day), day: d.day, totalDays: days, need, trueA: ex.trueA, trueB: ex.trueB, a, b, stopping, stoppedAt, decided: done },
        operation: `day ${d.day}: A ${(d.pA * 100).toFixed(1)}% (${d.nA}), B ${(d.pB * 100).toFixed(1)}% (${d.nB}), p = ${d.pValue.toFixed(3)}`,
        codeLine: done ? 4 : 3,
        highlights: [d.day],
        metrics: { 'users A': d.nA, 'users B': d.nB, difference: `${(d.diff * 100).toFixed(1)} pts`, 'p-value': d.pValue.toFixed(3) },
        explanation: `${d.nA + d.nB} users so far. The 95% interval for B − A runs from ${(d.ciLow * 100).toFixed(1)} to ${(d.ciHigh * 100).toFixed(1)} points${d.ciLow > 0 ? ', all above zero' : ' and includes zero'}.${stopping === 'peek' && stoppedAt === d.day ? ' Checking every day, you would stop here and declare B the winner.' : ''}${d.day === days ? ` At the planned end the difference is ${(d.diff * 100).toFixed(1)} points (the true difference in this simulation is ${((ex.trueB - ex.trueA) * 100).toFixed(1)}).` : ''}`,
      }),
    );
    if (stopping === 'peek' && stoppedAt !== null) break;
  }
  return { steps, result: { ...ex, need, stoppedAt } };
}
