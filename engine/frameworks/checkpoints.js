// State and checkpoints, for the State and Checkpoints lesson: a 20-claim
// warranty job as a graph (load → review one claim per super-step → report),
// on the course's graph runtime. The job crashes at a chosen claim and is
// recovered in different ways; refunds go to a simulated payments API that
// can deduplicate by idempotency key. The claim reviewer is the Mock LLM
// (simulated); the runtime, the crash, the payments API and the counting are
// real code.

import { stateGraph, START, END, lastValue, appendList, createMemorySaver, CrashError } from './graph.js';
import { CLAIMS } from '../../data/frameworks/claims.js';
import { makeStep } from '../trace.js';

export const REVIEW_MARK = 'You review Acme Cycles warranty claims.';
export const REVIEW_SYSTEM = `${REVIEW_MARK} Frame 5 years; motor and battery 2 years from purchase; wear parts, crash damage and unauthorised modifications are not covered. Reply with JSON {"decision": "approve"|"reject", "refund_inr": number, "reason": "..."}.`;

export const claimMessage = (c) => `Claim ${c.id}: ${c.customer}, ${c.part}, bought ${c.months} months ago. Issue: ${c.issue}. Amount: ₹${c.amount.toLocaleString('en-IN')}`;

/**
 * A simulated payments API. With an idempotency key it refunds at most once per key
 * (a repeat returns the first result); without one, every call refunds.
 */
export function createPaymentsApi() {
  const refunds = [];
  const byKey = new Map();
  return {
    refund({ claimId, amount, idempotencyKey = null }) {
      if (idempotencyKey && byKey.has(idempotencyKey)) return { ...byKey.get(idempotencyKey), duplicate: true };
      const r = { refund_id: `rf-${refunds.length + 1}`, claimId, amount };
      refunds.push(r);
      if (idempotencyKey) byKey.set(idempotencyKey, r);
      return r;
    },
    refunds: () => refunds.map((r) => ({ ...r })),
  };
}

/** Refunds paid more than once: { count, amount, claims }. */
export function duplicateRefunds(refunds) {
  const seen = new Map();
  for (const r of refunds) seen.set(r.claimId, (seen.get(r.claimId) ?? 0) + 1);
  const dup = [...seen.entries()].filter(([, n]) => n > 1);
  const amount = dup.reduce((s, [id, n]) => s + (n - 1) * refunds.find((r) => r.claimId === id).amount, 0);
  return { count: dup.reduce((s, [, n]) => s + n - 1, 0), amount, claims: dup.map(([id]) => id) };
}

let keyCounter = 0; // keys made "inside the node" never repeat, even in a new process

export const KEY_MODES = Object.freeze({ none: 'No idempotency key', random: 'A new random key made inside the node', claim: 'A key from durable state: "refund:" + the claim ID' });

/**
 * Build the claims graph.
 * @param {{ llm: any, payments: any, keyMode?: 'none'|'random'|'claim', checkpointer?: any, usage: object, claims?: object[], approveAbove?: number|null, notifyBeforeApproval?: boolean, notices?: string[] }} o
 */
export function buildClaimsGraph({ llm, payments, keyMode = 'claim', checkpointer = null, usage, claims = CLAIMS, approveAbove = null, notifyBeforeApproval = false, notices = [] }) {
  const g = stateGraph({ channels: { claims: lastValue([]), index: lastValue(0), decisions: appendList(), report: lastValue(null) } })
    .addNode('load', () => ({ claims: claims.map((c) => c.id), index: 0 }))
    .addNode('review', (s, ctx) => {
      const c = claims.find((x) => x.id === s.claims[s.index]);
      const res = llm.chatSync({ messages: [{ role: 'system', content: REVIEW_SYSTEM }, { role: 'user', content: claimMessage(c) }], temperature: 0 });
      usage.calls += 1;
      usage.input_tokens += res.usage.input_tokens;
      usage.output_tokens += res.usage.output_tokens;
      usage.perClaim[c.id] = (usage.perClaim[c.id] ?? 0) + 1;
      const v = JSON.parse(res.content);
      let refund = null;
      if (v.decision === 'approve') {
        if (approveAbove != null && c.amount > approveAbove) {
          if (notifyBeforeApproval) notices.push(`email to ${c.customer}: your claim ${c.id} is with a manager`);
          const answer = ctx.interrupt({ claim: c.id, amount: c.amount, question: `Approve a refund of ₹${c.amount.toLocaleString('en-IN')} for ${c.id}?` });
          if (answer !== 'approve') return { index: s.index + 1, decisions: [{ claim: c.id, decision: 'rejected by manager', refund: null }] };
        }
        const key = keyMode === 'claim' ? `refund:${c.id}` : keyMode === 'random' ? `key-${++keyCounter}` : null;
        refund = payments.refund({ claimId: c.id, amount: c.amount, idempotencyKey: key });
      }
      return { index: s.index + 1, decisions: [{ claim: c.id, decision: v.decision, refund: refund?.refund_id ?? null }] };
    })
    .addNode('report', (s) => ({ report: { claims: s.decisions.length, approved: s.decisions.filter((d) => d.decision === 'approve').length } }))
    .addEdge(START, 'load')
    .addEdge('load', 'review')
    .addConditionalEdges('review', (s) => (s.index < s.claims.length ? 'review' : 'report'), { review: 'review', report: 'report' })
    .addEdge('report', END);
  return g.compile({ checkpointer, recursionLimit: claims.length + 5 });
}

/** The super-step in which claim n (1-based) is reviewed: step 0 is the input, 1 is load, so claim n is step n + 1. */
export const stepOfClaim = (n) => n + 1;

/**
 * Run the job, crash it at one claim, then recover.
 * @param {{ llm: any, crashAt?: number|null, crashWhen?: 'start'|'end', recovery?: 'restart'|'resume', durability?: 'sync'|'exit', keyMode?: 'none'|'random'|'claim' }} o
 *   crashWhen 'end': the claim's refund was sent but the step's result was not saved (the worst moment)
 */
export function runClaimsJob({ llm, crashAt = 13, crashWhen = 'end', recovery = 'resume', durability = 'sync', keyMode = 'claim' }) {
  const payments = createPaymentsApi();
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, perClaim: {} };
  const saver = recovery === 'resume' ? createMemorySaver() : null;
  const app = buildClaimsGraph({ llm, payments, keyMode, checkpointer: saver, usage });
  const threadId = 'claims-2026-12';
  const attempts = [];
  const log1 = [];
  let crashed = false;
  try {
    app.invoke({ decisions: [] }, { threadId, durability, crash: crashAt ? { step: stepOfClaim(crashAt), node: 'review', at: crashWhen } : null, log: log1 });
  } catch (err) {
    if (!(err instanceof CrashError)) throw err;
    crashed = true;
  }
  attempts.push({ calls: usage.calls, refunds: payments.refunds().length, crashed });
  const savedAfterCrash = saver ? saver.count(threadId) : 0;
  const resumeFrom = saver?.latest(threadId) ?? null;
  let final;
  let startedOver = false;
  if (!crashed) final = app.getState?.(threadId)?.values ?? null;
  else if (recovery === 'resume' && resumeFrom) {
    final = app.invoke(null, { threadId, durability }).values;
  } else {
    // Nothing saved: the whole job runs again from the first claim.
    startedOver = true;
    const fresh = recovery === 'resume' ? app : buildClaimsGraph({ llm, payments, keyMode, checkpointer: null, usage });
    final = fresh.invoke({ decisions: [] }, recovery === 'resume' ? { threadId, durability } : {}).values;
  }
  const refunds = payments.refunds();
  const dup = duplicateRefunds(refunds);
  return {
    crashed,
    startedOver,
    resumedAtClaim: resumeFrom && !startedOver ? resumeFrom.values.index + 1 : startedOver ? 1 : null,
    savedAfterCrash,
    checkpoints: saver ? saver.count(threadId) : 0,
    usage,
    reviewsRepeated: Object.values(usage.perClaim).reduce((s, n) => s + n - 1, 0),
    extraCalls: usage.calls - CLAIMS.length,
    refunds,
    duplicates: dup,
    paidTotal: refunds.reduce((s, r) => s + r.amount, 0),
    report: final?.report ?? null,
    decisions: final?.decisions ?? [],
    attempts,
    history: saver ? saver.list(threadId) : [],
  };
}

/** Run the job to the end, then replay it from the checkpoint after claim `fromClaim`: what runs again? */
export function replayFrom({ llm, fromClaim = 7, keyMode = 'claim' }) {
  const payments = createPaymentsApi();
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, perClaim: {} };
  const saver = createMemorySaver();
  const app = buildClaimsGraph({ llm, payments, keyMode, checkpointer: saver, usage });
  const threadId = 'claims-replay';
  app.invoke({ decisions: [] }, { threadId });
  const before = { calls: usage.calls, refunds: payments.refunds().length, checkpoints: saver.count(threadId) };
  const target = saver.list(threadId).find((c) => c.source === 'loop' && c.values.index === fromClaim && c.next[0] === 'review');
  const state = app.getState(threadId, target.id);
  app.invoke(null, { threadId, checkpointId: target.id });
  const after = { calls: usage.calls, refunds: payments.refunds().length, checkpoints: saver.count(threadId) };
  return { target: { id: target.id, step: target.step, index: state.values.index, decisions: state.values.decisions.length }, before, after, rerunCalls: after.calls - before.calls, newRefunds: after.refunds - before.refunds, duplicates: duplicateRefunds(payments.refunds()), branchCheckpoints: after.checkpoints - before.checkpoints };
}

/**
 * Approval with interrupt: claims above a limit pause for a manager. On resume the node
 * runs again from its start, so anything it did before interrupt() happens twice.
 */
export function runWithApproval({ llm, approveAbove = 30000, notifyBeforeApproval = true, answer = 'approve' }) {
  const payments = createPaymentsApi();
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, perClaim: {} };
  const saver = createMemorySaver();
  const notices = [];
  const claims = CLAIMS.slice(0, 4);
  const app = buildClaimsGraph({ llm, payments, keyMode: 'claim', checkpointer: saver, usage, claims, approveAbove, notifyBeforeApproval, notices });
  const threadId = 'claims-approval';
  const first = app.invoke({ decisions: [] }, { threadId });
  const waiting = app.getState(threadId);
  const done = app.invoke({ resume: answer }, { threadId });
  return { paused: first.interrupted, question: first.interrupts[0]?.value ?? null, waitingAt: waiting.next, notices, reviewsOfPaused: usage.perClaim[first.interrupts[0]?.value.claim] ?? 0, decisions: done.values.decisions, refunds: payments.refunds(), calls: usage.calls };
}

export const CHECKPOINT_CODE = ['app = graph.compile(checkpointer)', 'app.invoke(input, { thread_id })      // a checkpoint after every super-step', '💥 crash during claim 13', 'app.invoke(null, { thread_id })       // resume from the last checkpoint', 'refund(..., idempotency_key = "refund:" + claim.id)'];

const inr = (n) => `₹${n.toLocaleString('en-IN')}`;

/** Trace for the visualization: claims processed, the crash, the recovery and the refunds. */
export function traceClaims({ llm, crashAt = 13, crashWhen = 'end', recovery = 'resume', durability = 'sync', keyMode = 'claim' }) {
  const r = runClaimsJob({ llm, crashAt, crashWhen, recovery, durability, keyMode });
  const base = { kind: 'claims', claims: CLAIMS.map((c) => c.id), crashAt, recovery, durability, keyMode };
  const reviewsOf = (id) => r.usage.perClaim[id] ?? 0;
  const refundsOf = (id) => r.refunds.filter((x) => x.claimId === id).length;
  const cells = (upto) => CLAIMS.map((c, i) => ({ id: c.id, reviewed: i < upto ? 1 : 0, refunds: 0 }));
  const steps = [];
  steps.push(makeStep({ state: { ...base, phase: 'run', cells: cells(crashAt ? crashAt : CLAIMS.length) }, operation: crashAt ? `claims 1–${crashAt}` : 'all 20 claims', codeLine: 2, metrics: { 'model calls': crashAt ?? 20 }, explanation: crashAt ? `The job reviews one claim per super-step${recovery === 'resume' && durability === 'sync' ? ', saving a checkpoint after each' : recovery === 'resume' ? '; with durability "exit" the checkpoints wait in memory until the run ends' : ' with no checkpointer'}. Claim ${crashAt} is being processed when the process dies${crashWhen === 'end' ? ', after its refund was sent but before the result was saved' : ', before its work started'}.` : 'No crash: every claim is reviewed once.' }));
  if (crashAt) {
    steps.push(makeStep({ state: { ...base, phase: 'crash', cells: cells(crashAt), saved: r.savedAfterCrash }, operation: '💥 crash', codeLine: 3, metrics: { 'checkpoints saved': r.savedAfterCrash }, explanation: r.savedAfterCrash ? `${r.savedAfterCrash} checkpoints survive. The last one says claims 1–${crashAt - 1} are done and claim ${crashAt} is next.` : 'Nothing was saved, so nobody knows which claims were done.' }));
    steps.push(makeStep({ state: { ...base, phase: 'recover', cells: CLAIMS.map((c) => ({ id: c.id, reviewed: reviewsOf(c.id), refunds: refundsOf(c.id) })), saved: r.savedAfterCrash }, operation: r.startedOver ? 'start again from claim 1' : `resume at claim ${r.resumedAtClaim}`, codeLine: 4, metrics: { 'model calls': r.usage.calls, 'repeated reviews': r.reviewsRepeated }, explanation: r.startedOver ? `The job starts again from claim 1: ${r.reviewsRepeated} claims are reviewed a second time.` : `The job resumes from the last checkpoint. Only claim ${r.resumedAtClaim}, the one in progress, runs again.` }));
  }
  const ok = r.duplicates.count === 0;
  steps.push(makeStep({ state: { ...base, phase: 'done', cells: CLAIMS.map((c) => ({ id: c.id, reviewed: reviewsOf(c.id), refunds: refundsOf(c.id) })), result: { ok, text: ok ? `✓ ${r.refunds.length} refunds, each paid once (${inr(r.paidTotal)}). ${r.usage.calls} model calls for 20 claims.` : `⚠ ${r.duplicates.count} refund${r.duplicates.count === 1 ? '' : 's'} paid twice: ${r.duplicates.claims.join(', ')}, ${inr(r.duplicates.amount)} too much. ${r.usage.calls} model calls for 20 claims.` } }, operation: 'report', codeLine: 5, metrics: { 'model calls': r.usage.calls, 'refunds paid': r.refunds.length, 'paid twice': r.duplicates.count }, explanation: ok ? (keyMode === 'claim' ? 'The repeated work reached the payments API with the same key, so it refunded nothing new.' : 'Nothing that sends money ran twice.') : keyMode === 'random' ? 'The key was made inside the node, so the repeat had a new key and the API paid again.' : 'The API cannot tell a repeat from a new refund without a key.' }));
  return { steps, result: r };
}
