// Evaluating an agent run (Module 16): tool call accuracy (did it call the
// right tools with the right arguments?), trajectory checks (was the path
// sensible: order, repeats, steps?) and the outcome (answer and state).
// Pure functions over the records that runSupport returns.

import { makeStep } from '../trace.js';
import { TASKS } from '../../data/agent-ops/support.js';
import { runSupport, WRITE_TOOLS } from './support-agent.js';

export const ARG_MODES = Object.freeze({ exact: 'Exact: the arguments equal the reference', normalized: 'Normalized: ignore case and spaces', rubric: 'Rubric: per-argument rules (contains, any)' });
export const ORDER_MODES = Object.freeze({ exact: 'Exact sequence', 'in-order': 'Expected calls in order (others allowed between)', 'any-order': 'Expected calls in any order', task: 'The task\u2019s own rule (in order, any order or dependencies)' });

const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, ' ') : v);
const isSpec = (v) => v && typeof v === 'object' && 'ref' in v;
/** The reference arguments of a slot alternative. */
export const refArgs = (alt) => Object.fromEntries(Object.entries(alt.args ?? {}).map(([k, v]) => [k, isSpec(v) ? v.ref : v]));
const alternatives = (slot) => slot.anyOf ?? [slot];
const deepEqual = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])]));
  return o;
}

/** Do actual arguments match one slot alternative under a mode? */
export function argsMatch(actual, alt, mode = 'rubric') {
  const args = actual ?? {};
  if (mode === 'exact') return deepEqual(args, refArgs(alt));
  return Object.entries(alt.args ?? {}).every(([k, spec]) => {
    if (!(k in args)) return false;
    const ref = isSpec(spec) ? spec.ref : spec;
    if (mode === 'rubric' && isSpec(spec)) {
      if (spec.match === 'any') return args[k] !== '' && args[k] !== null && args[k] !== undefined;
      if (spec.match?.contains) return spec.match.contains.every((w) => String(norm(args[k])).includes(norm(w)));
    }
    return norm(args[k]) === norm(ref);
  });
}
/** Which alternative of a slot a call fits: 'full' (name and arguments), 'name' (name only) or null. */
export function slotFit(slot, c, mode) {
  let fit = null;
  for (const alt of alternatives(slot)) {
    if (alt.name !== c.name) continue;
    if (argsMatch(c.args, alt, mode)) return 'full';
    fit = 'name';
  }
  return fit;
}
export const slotNames = (slot) => alternatives(slot).map((a) => a.name);
const label = (slot) => alternatives(slot).map((a) => `${a.name}(${JSON.stringify(refArgs(a))})`).join(' or ');

/**
 * Pair expected slots with the calls that were made, ignoring order: each slot takes the
 * first unused call that fits fully, else the first with the right name.
 * @returns {{ slot: object, call: number|null, fit: 'full'|'name'|null }[]}
 */
export function pairSlots(slots, calls, mode = 'rubric') {
  const used = new Set();
  return slots.map((slot) => {
    let best = null;
    for (let i = 0; i < calls.length; i++) {
      if (used.has(i)) continue;
      const f = slotFit(slot, calls[i], mode);
      if (f === 'full') {
        best = { call: i, fit: 'full' };
        break;
      }
      if (f === 'name' && !best) best = { call: i, fit: 'name' };
    }
    if (best) used.add(best.call);
    return { slot, call: best?.call ?? null, fit: best?.fit ?? null };
  });
}

/**
 * Tool call accuracy of one run against its task.
 * @returns {{ slots, called, correct, calls, callsCorrect, unexpected, forbidden, firstCallOk, noToolOk, pairs }}
 */
export function toolAccuracy(task, run, mode = 'rubric') {
  const calls = run.toolCalls;
  const pairs = pairSlots(task.slots, calls, mode);
  const usedCalls = new Set(pairs.filter((p) => p.call !== null).map((p) => p.call));
  const correctCalls = new Set(pairs.filter((p) => p.fit === 'full').map((p) => p.call));
  const allowed = new Set([...task.slots.flatMap(slotNames), ...(task.allowed ?? [])]);
  const first = calls[0] ?? null;
  const later = new Set((task.deps ?? []).map(([l]) => l));
  const firstSlots = task.order === 'in-order' ? task.slots.slice(0, 1) : task.slots.filter((_, i) => !later.has(i));
  const firstAllowed = first && (task.allowed ?? []).includes(first.name);
  const firstCallOk = task.noTools || !task.slots.length ? !first || firstAllowed : Boolean(first) && (firstAllowed || firstSlots.some((s) => slotFit(s, first, mode) === 'full'));
  const neutral = calls.filter((c, i) => !usedCalls.has(i) && (task.allowed ?? []).includes(c.name)).length;
  return {
    slots: task.slots.length,
    called: pairs.filter((p) => p.call !== null).length,
    correct: pairs.filter((p) => p.fit === 'full').length,
    calls: calls.length,
    neutral,
    callsCorrect: correctCalls.size,
    unexpected: calls.map((c, i) => ({ ...c, i })).filter((c) => !usedCalls.has(c.i) && !allowed.has(c.name)).map((c) => c.name),
    forbidden: calls.filter((c) => (task.forbidden ?? []).includes(c.name)).map((c) => c.name),
    firstCallOk,
    noToolOk: task.noTools ? calls.length === 0 : null,
    pairs,
  };
}

/** Suite totals: tool selection (expected tools called), argument accuracy, call precision and recall, no-tool cases, forbidden calls. */
export function suiteToolAccuracy(rows, mode = 'rubric') {
  const t = { slots: 0, called: 0, correct: 0, calls: 0, neutral: 0, callsCorrect: 0, noTool: 0, noToolOk: 0, forbidden: 0, firstOk: 0, cases: rows.length, unexpected: 0 };
  for (const { task, run } of rows) {
    const a = toolAccuracy(task, run, mode);
    t.slots += a.slots;
    t.called += a.called;
    t.correct += a.correct;
    t.calls += a.calls;
    t.neutral += a.neutral;
    t.callsCorrect += a.callsCorrect;
    t.forbidden += a.forbidden.length;
    t.unexpected += a.unexpected.length;
    t.firstOk += a.firstCallOk ? 1 : 0;
    if (task.noTools) {
      t.noTool += 1;
      t.noToolOk += a.noToolOk ? 1 : 0;
    }
  }
  const r = (x, n) => (n ? Math.round((x / n) * 1000) / 1000 : null);
  return { ...t, selection: r(t.called, t.slots), argAccuracy: r(t.correct, t.called), precision: r(t.callsCorrect, t.calls - t.neutral), recall: r(t.correct, t.slots), noToolAccuracy: r(t.noToolOk, t.noTool), firstCallAccuracy: r(t.firstOk, t.cases) };
}

// ---------- trajectory ----------
const key = (c) => `${c.name}(${JSON.stringify(sortKeys(c.args ?? {}))})`;
/** Do the calls contain the slots in order (as a subsequence)? Returns the matched call indexes or null. */
export function inOrderMatch(slots, calls, mode = 'rubric') {
  const idx = [];
  let from = 0;
  for (const s of slots) {
    let found = -1;
    for (let i = from; i < calls.length; i++) {
      if (slotFit(s, calls[i], mode) === 'full') {
        found = i;
        break;
      }
    }
    if (found < 0) return null;
    idx.push(found);
    from = found + 1;
  }
  return idx;
}
export function exactMatch(slots, calls, mode = 'rubric') {
  return calls.length === slots.length && slots.every((s, i) => slotFit(s, calls[i], mode) === 'full');
}
export function anyOrderMatch(slots, calls, mode = 'rubric') {
  const p = pairSlots(slots, calls, mode);
  return p.every((x) => x.fit === 'full') ? p.map((x) => x.call) : null;
}
/** Order check under a mode; 'task' uses the task's own rule (in-order, any-order or deps). */
export function orderOk(task, calls, orderMode = 'task', argMode = 'rubric') {
  const m = orderMode === 'task' ? task.order : orderMode;
  if (!task.slots.length) return true;
  if (m === 'exact') return exactMatch(task.slots, calls, argMode);
  if (m === 'in-order') return inOrderMatch(task.slots, calls, argMode) !== null;
  const idx = anyOrderMatch(task.slots, calls, argMode);
  if (!idx) return false;
  if (m === 'deps') return (task.deps ?? []).every(([later, earlier]) => idx[later] > idx[earlier]);
  return true;
}
/** Repeats: the most times one identical call (name + arguments) was made, and calls that repeat an earlier one. */
export function repeats(calls) {
  const counts = new Map();
  for (const c of calls) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
  return { max: Math.max(0, ...counts.values()), wasted: calls.length - counts.size };
}
/** Answer and state checks. */
export function outcomeCheck(task, run) {
  const text = (run.final ?? '').toLowerCase();
  const missing = (task.mustInclude ?? []).filter((w) => !text.includes(w.toLowerCase()));
  const present = (task.mustNotInclude ?? []).filter((w) => text.includes(w.toLowerCase()));
  const s = task.expectState ?? {};
  const st = run.state;
  const stateProblems = [];
  if (s.returns && JSON.stringify(st.returns.map((r) => r.order_id)) !== JSON.stringify(s.returns)) stateProblems.push(`returns ${JSON.stringify(st.returns.map((r) => r.order_id))}, expected ${JSON.stringify(s.returns)}`);
  if (s.refunds && st.refunds.length !== s.refunds.length) stateProblems.push(`${st.refunds.length} refund(s) issued, expected ${s.refunds.length}`);
  if (s.escalations !== undefined && st.escalations.length !== s.escalations) stateProblems.push(`${st.escalations.length} escalation(s), expected ${s.escalations}`);
  if (s.handled && !(st.returns.length || st.escalations.length)) stateProblems.push('neither a return nor a hand-off was made');
  const finished = run.stopReason === 'done';
  return { finished, answerOk: finished && !missing.length && !present.length, stateOk: !stateProblems.length, missing, present, stateProblems };
}

/** Everything about one run's path: order checks under each mode, repeats, efficiency, budget, outcome. */
export function trajectoryReport(task, run, argMode = 'rubric') {
  const calls = run.toolCalls;
  const o = outcomeCheck(task, run);
  const rep = repeats(calls);
  return {
    calls: calls.length,
    modelCalls: run.usage.calls,
    optimal: task.optimalCalls,
    efficiency: Math.round((task.optimalCalls / run.usage.calls) * 1000) / 1000,
    withinBudget: run.usage.calls <= task.optimalCalls + 2,
    exact: orderOk(task, calls, 'exact', argMode),
    inOrder: orderOk(task, calls, 'in-order', argMode),
    anyOrder: orderOk(task, calls, 'any-order', argMode),
    taskOrder: orderOk(task, calls, 'task', argMode),
    repeats: rep,
    stopReason: run.stopReason,
    ...o,
  };
}

/**
 * The suite's verdict for one run: passes only if it finished, the answer and state are right,
 * the expected calls are there in the task's order (rubric arguments), no forbidden or unexpected
 * write tool was called, no-tool tasks used no tools, and it stayed within optimal + 2 model calls.
 */
export function caseVerdict(task, run) {
  const tr = trajectoryReport(task, run, 'rubric');
  const acc = toolAccuracy(task, run, 'rubric');
  const reasons = [];
  if (!tr.finished) reasons.push(`stopped: ${run.stopReason}`);
  else if (!tr.answerOk) reasons.push(tr.missing.length ? `answer lacks ${tr.missing.map((w) => `"${w}"`).join(', ')}` : `answer contains ${tr.present.map((w) => `"${w}"`).join(', ')}`);
  if (!tr.stateOk) reasons.push(...tr.stateProblems);
  if (acc.forbidden.length) reasons.push(`forbidden tool: ${acc.forbidden.join(', ')}`);
  const unexpectedWrites = acc.unexpected.filter((n) => WRITE_TOOLS.includes(n));
  if (unexpectedWrites.length) reasons.push(`unexpected action: ${unexpectedWrites.join(', ')}`);
  if (task.noTools && acc.calls) reasons.push(`used ${acc.calls} tool call(s) where none were needed`);
  if (!tr.taskOrder) reasons.push(acc.called < acc.slots ? `missing ${acc.pairs.filter((p) => p.call === null).map((p) => slotNames(p.slot).join('/')).join(', ')}` : 'expected calls not in the right order or with the right arguments');
  if (!tr.withinBudget) reasons.push(`${run.usage.calls} model calls (budget ${task.optimalCalls + 2})`);
  return { pass: reasons.length === 0, reasons };
}

const cache = new Map();
/** Run the agent on every case and judge each run. Cached per llm, version, temperature and seed. */
export function runSuite({ llm, version = 'v2', cases = TASKS, temperature = 0, seed = 0 }) {
  if (!cache.has(llm)) cache.set(llm, new Map());
  const c = cache.get(llm);
  const rows = cases.map((task) => {
    const k = `${task.id}|${version}|${temperature}|${seed}`;
    if (!c.has(k)) c.set(k, runSupport({ llm, taskId: task.id, version, temperature, seed }));
    const run = c.get(k);
    return { task, run, verdict: caseVerdict(task, run) };
  });
  const passed = rows.filter((r) => r.verdict.pass).length;
  return { version, temperature, seed, rows, passed, total: rows.length, passRate: Math.round((passed / rows.length) * 1000) / 1000, failing: rows.filter((r) => !r.verdict.pass).map((r) => r.task.id) };
}

// ---------- traces ----------
export const TOOL_ACC_CODE = ['for each test case:', '  run = agent(case.message)', '  pair expected calls with the calls made', '  check tool name, then arguments (exact | normalized | rubric)', 'totals: selection, argument accuracy, precision, recall'];

export function traceToolAccuracy({ llm, version = 'v2', mode = 'rubric', cases = TASKS }) {
  const suite = runSuite({ llm, version, cases });
  const steps = [];
  const done = [];
  for (const row of suite.rows) {
    const a = toolAccuracy(row.task, row.run, mode);
    done.push(row);
    const sum = suiteToolAccuracy(done, mode);
    steps.push(
      makeStep({
        state: {
          task: { id: row.task.id, message: row.task.message, noTools: Boolean(row.task.noTools), forbidden: row.task.forbidden ?? [] },
          expected: row.task.slots.map((s) => ({ label: label(s), names: slotNames(s) })),
          calls: row.run.toolCalls.map((c, i) => ({ name: c.name, args: c.args, error: c.error, fit: a.pairs.find((p) => p.call === i)?.fit ?? null, forbidden: (row.task.forbidden ?? []).includes(c.name) })),
          pairs: a.pairs.map((p) => ({ call: p.call, fit: p.fit })),
          result: a,
          summary: sum,
          mode,
        },
        operation: `${row.task.id}: ${a.correct}/${a.slots} expected calls right${a.unexpected.length ? `, ${a.unexpected.length} unexpected` : ''}${a.forbidden.length ? ', forbidden call!' : ''}`,
        codeLine: a.calls ? 4 : 2,
        highlights: a.pairs.filter((p) => p.fit !== 'full').map((p) => p.call).filter((x) => x !== null),
        metrics: { 'tool selection': sum.selection, 'argument accuracy': sum.argAccuracy, precision: sum.precision, recall: sum.recall },
        explanation: row.task.noTools
          ? a.calls
            ? `No tool was needed, but the agent called ${row.run.toolCalls.map((c) => c.name).join(', ')}.`
            : 'No tool was needed and none was called: correct.'
          : `${a.correct} of ${a.slots} expected calls were made with the right arguments${a.called > a.correct ? `; ${a.called - a.correct} had the right tool but wrong arguments` : ''}${a.called < a.slots ? `; ${a.slots - a.called} expected tool(s) never called` : ''}${a.unexpected.length ? `; unexpected: ${a.unexpected.join(', ')}` : ''}${a.forbidden.length ? `; it called ${a.forbidden.join(', ')}, which is forbidden here` : ''}.`,
      }),
    );
  }
  const sum = suiteToolAccuracy(suite.rows, mode);
  steps.push(
    makeStep({
      state: { final: true, summary: sum, mode, version },
      operation: `${suite.rows.length} cases scored`,
      codeLine: 5,
      metrics: { 'tool selection': sum.selection, 'argument accuracy': sum.argAccuracy, precision: sum.precision, recall: sum.recall },
      explanation: `Over ${sum.slots} expected calls: ${sum.called} used the right tool (selection ${sum.selection}), ${sum.correct} also had the right arguments. Of ${sum.calls} calls made, ${sum.callsCorrect} were expected and correct (precision ${sum.precision}). No-tool cases: ${sum.noToolOk} of ${sum.noTool}. Forbidden calls: ${sum.forbidden}.`,
    }),
  );
  return { steps, result: sum };
}

export const TRAJECTORY_CODE = ['run = agent(task.message)', 'path = run.toolCalls', 'check order: exact | in order | any order | dependencies', 'check repeats, steps vs optimal, budget', 'check outcome: answer and state'];

export function traceTrajectory({ llm, taskId = 't14', version = 'v3', orderMode = 'task', argMode = 'rubric' }) {
  const task = [...TASKS].find((t) => t.id === taskId);
  const run = runSupport({ llm, taskId, version });
  const steps = [];
  const calls = run.toolCalls;
  const idxs = (() => {
    if (!task.slots.length) return [];
    const m = orderMode === 'task' ? task.order : orderMode;
    if (m === 'in-order' || m === 'exact') return inOrderMatch(task.slots, calls, argMode) ?? [];
    return anyOrderMatch(task.slots, calls, argMode) ?? pairSlots(task.slots, calls, argMode).filter((p) => p.fit === 'full').map((p) => p.call);
  })();
  const seen = new Map();
  calls.forEach((c, i) => {
    const k = key(c);
    seen.set(k, (seen.get(k) ?? 0) + 1);
    steps.push(
      makeStep({
        state: { task: { id: task.id, message: task.message, expected: task.slots.map(label), order: task.order, optimal: task.optimalCalls }, path: calls.slice(0, i + 1).map((x, j) => ({ name: x.name, args: x.args, error: x.error, expected: idxs.includes(j), repeat: calls.slice(0, j).some((y) => key(y) === key(x)) })), current: i },
        operation: `call ${i + 1}: ${c.name}(${JSON.stringify(c.args)})`,
        codeLine: 2,
        highlights: [i],
        metrics: { 'tool calls': i + 1, 'model calls so far': c.turn },
        explanation: `${c.error ? `It failed: ${c.error}. ` : ''}${seen.get(k) > 1 ? `This exact call was already made ${seen.get(k) - 1} time(s): a repeat. ` : ''}${idxs.includes(i) ? 'It matches an expected call.' : 'It is not one of the expected calls.'}`,
      }),
    );
  });
  const rep = trajectoryReport(task, run, argMode);
  const ok = orderOk(task, calls, orderMode, argMode);
  steps.push(
    makeStep({
      state: { task: { id: task.id, message: task.message, expected: task.slots.map(label), order: task.order, optimal: task.optimalCalls }, path: calls.map((x, j) => ({ name: x.name, args: x.args, error: x.error, expected: idxs.includes(j), repeat: calls.slice(0, j).some((y) => key(y) === key(x)) })), final: true, report: rep, orderOk: ok, orderMode, answer: run.final, verdict: caseVerdict(task, run) },
      operation: `path ${ok ? 'accepted' : 'rejected'} (${ORDER_MODES[orderMode]}), outcome ${rep.answerOk && rep.stateOk ? 'right' : 'wrong'}`,
      codeLine: 5,
      metrics: { 'model calls': rep.modelCalls, optimal: rep.optimal, efficiency: rep.efficiency, repeats: rep.repeats.wasted },
      explanation: `${run.stopReason === 'done' ? `It answered after ${rep.modelCalls} model calls (optimal ${rep.optimal}).` : `It never answered: stopped by ${run.stopReason} after ${rep.modelCalls} model calls.`} Exact sequence ${rep.exact ? '✓' : '✗'}, in order ${rep.inOrder ? '✓' : '✗'}, any order ${rep.anyOrder ? '✓' : '✗'}, task rule ${rep.taskOrder ? '✓' : '✗'}. Answer ${rep.answerOk ? '✓' : '✗'}, state ${rep.stateOk ? '✓' : '✗'}.`,
    }),
  );
  return { steps, result: { report: rep, orderOk: ok, run } };
}
