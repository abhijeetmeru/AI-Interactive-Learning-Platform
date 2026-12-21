// Planning: plan-and-execute. A planner model call writes the whole plan as
// JSON steps (tool + arguments + dependencies); plain code checks the plan,
// runs the steps in dependency order, and calls the model again only to
// re-plan after a failure and to write the final answer. Compare with ReAct
// (engine/agent.js), where the model is called after every single tool result.

import { makeStep } from '../trace.js';
import { requestCost, ILLUSTRATIVE_PRICES } from '../cost.js';

export const PLANNER_INSTRUCTION =
  'You are the planner. Write a plan for the task as JSON: {"steps":[{"id","action","tool","args","dependsOn"}]}. Use only the listed tools. To use an earlier step\u2019s result, write {"$ref":"stepId.path"} as the argument and list that step in dependsOn. Do not run anything.';
export const REPLAN_INSTRUCTION =
  'The plan failed at one step. You are the planner: replace the failed step and the steps after it with new steps, as JSON {"steps":[...]}. Earlier results are kept and can be used with {"$ref":"stepId.path"}.';
export const WRITER_INSTRUCTION = 'Write the final plan for the user from the task and the step results. Use only numbers that appear in the results.';

/** Every tool name a plan may use, plus its steps' ids. */
const isRef = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.$ref === 'string';

/** Step ids an argument object refers to through {"$ref": "id.path"}. */
export function refsIn(args) {
  const out = [];
  const walk = (v) => {
    if (isRef(v)) out.push(v.$ref.split('.')[0]);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(args ?? {});
  return [...new Set(out)];
}

/** Read "id.a.b" from the results of earlier steps. Throws if the path does not exist. */
export function lookup(results, ref) {
  const [id, ...path] = ref.split('.');
  if (!(id in results)) throw new Error(`no result yet for step "${id}"`);
  let v = results[id];
  for (const k of path) {
    if (v === null || v === undefined || !(k in Object(v))) throw new Error(`"${ref}" not found in the result of ${id}`);
    v = v[k];
  }
  return v;
}

/** Replace every {"$ref"} in the arguments with the value from earlier results. */
export function resolveArgs(args, results) {
  if (isRef(args)) return lookup(results, args.$ref);
  if (Array.isArray(args)) return args.map((a) => resolveArgs(a, results));
  if (args && typeof args === 'object') return Object.fromEntries(Object.entries(args).map(([k, v]) => [k, resolveArgs(v, results)]));
  return args;
}

/** Parse the planner's JSON reply. Returns { steps } or throws with a readable message. */
export function parsePlan(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('The plan is not valid JSON.');
  }
  if (!obj || !Array.isArray(obj.steps)) throw new Error('The plan needs a "steps" array.');
  return { steps: obj.steps.map((s) => ({ id: String(s.id), action: String(s.action ?? ''), tool: s.tool, args: s.args ?? {}, dependsOn: [...(s.dependsOn ?? [])].map(String) })) };
}

/**
 * Check a plan before running anything. Returns a list of problems (empty = runnable).
 * @param {{ steps: object[] }} plan
 * @param {string[]} toolNames tools the agent really has
 * @param {string[]} [doneIds] steps that already ran (their results can be referenced)
 */
export function validatePlan(plan, toolNames, doneIds = []) {
  const errors = [];
  const ids = new Set();
  for (const s of plan.steps) {
    if (ids.has(s.id) || doneIds.includes(s.id)) errors.push(`duplicate step id "${s.id}"`);
    ids.add(s.id);
  }
  const known = new Set([...ids, ...doneIds]);
  for (const s of plan.steps) {
    if (!toolNames.includes(s.tool)) errors.push(`${s.id}: unknown tool "${s.tool}"`);
    for (const d of s.dependsOn) if (!known.has(d)) errors.push(`${s.id}: depends on unknown step "${d}"`);
    for (const r of refsIn(s.args)) if (!s.dependsOn.includes(r)) errors.push(`${s.id}: uses the result of "${r}" but does not list it in dependsOn`);
  }
  if (errors.length === 0 && planWaves(plan, doneIds) === null) errors.push('the dependencies contain a cycle');
  return errors;
}

/**
 * Group steps into waves: every step in a wave depends only on earlier waves,
 * so the steps of one wave could run at the same time. Returns null for a cycle.
 * @returns {string[][] | null}
 */
export function planWaves(plan, doneIds = []) {
  const done = new Set(doneIds);
  const left = new Map(plan.steps.map((s) => [s.id, s.dependsOn.filter((d) => !done.has(d))]));
  const waves = [];
  while (left.size) {
    const ready = [...left].filter(([, deps]) => deps.every((d) => done.has(d))).map(([id]) => id);
    if (ready.length === 0) return null;
    waves.push(ready);
    for (const id of ready) {
      left.delete(id);
      done.add(id);
    }
  }
  return waves;
}

/** A step failed if its tool returned an error or found nothing (`cheapest: null`). */
export const stepFailed = (result) => Boolean(result?.error) || result?.cheapest === null;

/** Run one tool step: resolve its references, call the executor, catch errors. */
export function runStep(step, executors, results) {
  try {
    const args = resolveArgs(step.args, results);
    const fn = executors[step.tool];
    if (!fn) return { args, result: { error: `No tool named ${step.tool}` } };
    return { args, result: fn(args) };
  } catch (e) {
    return { args: step.args, result: { error: e.message } };
  }
}

const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;

/**
 * The trip summary the writer produces from step results (used by the Mock LLM
 * and by tests). Finds the budget, flights, hotel and activities by shape.
 * @param {string} task
 * @param {object[]} results tool results in run order
 */
export function summarizeTrip(results) {
  const budget = results.find((r) => r && 'total' in r && 'people' in r);
  const flights = results.find((r) => r && r.cheapest && 'airline' in r.cheapest);
  const hotel = [...results].reverse().find((r) => r && r.cheapest && 'name' in r.cheapest)?.cheapest;
  const acts = [...results].reverse().find((r) => r && Array.isArray(r.options) && 'area' in r && !('cheapest' in r));
  if (!budget || !flights || !hotel || !acts) return 'I could not finish the plan: some results are missing.';
  const people = budget.people;
  const actCost = acts.options.reduce((a, x) => a + x.price_per_person * people, 0);
  const total = flights.cheapest.total + hotel.total + actCost;
  const [a1, a2, a3] = acts.options.map((x) => x.name);
  return [
    `Day 1: fly ${budget.from} → ${budget.to} with ${flights.cheapest.airline} (${flights.cheapest.depart}), check in at ${hotel.name}, ${hotel.area}; ${a3 ?? 'team dinner'}.`,
    `Day 2: ${a1 ?? 'free time'}; ${a2 ?? 'free evening'}.`,
    `Day 3: check out and fly back.`,
    `Cost: flights ${rupees(flights.cheapest.total)} + hotel ${rupees(hotel.total)} + activities ${rupees(actCost)} = ${rupees(total)} of ${rupees(budget.total)}.`,
  ].join('\n');
}

/** Total cost of the trip in a summary, or null. */
export const tripTotal = (summary) => {
  const m = summary.match(/= ₹([\d,]+) of/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};

/**
 * Plan-and-execute, recorded as a trace.
 * @param {{ llm: any, task: string, tools: object[], executors: Record<string, Function>, prices?: object, maxReplans?: number }} o
 * @returns {{ steps: object[], result: { plan: object[], results: Record<string, any>, final: string|null, usage: object, replans: number, stopReason: string } }}
 */
export function tracePlanAndExecute({ llm, task, tools, executors, prices = ILLUSTRATIVE_PRICES, maxReplans = 2 }) {
  const toolNames = tools.map((t) => t.name);
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0, cost: 0, toolRuns: 0 };
  const results = {};
  const order = [];
  /** @type {{ id, action, tool, args, dependsOn, status, result?, resolved? }[]} */
  let plan = [];
  const trace = [];
  let replans = 0;
  const call = (system, user) => {
    const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    usage.latency_ms += res.latency.total_ms;
    usage.cost += requestCost({ inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, ...prices }).total;
    return res;
  };
  const metrics = () => ({ 'model calls': usage.calls, 'tool runs': usage.toolRuns, tokens: usage.input_tokens + usage.output_tokens, 'time (simulated)': `${(usage.latency_ms / 1000).toFixed(1)} s` });
  const snap = () => plan.map((s) => ({ ...s, args: s.args, result: s.result }));
  const push = (operation, codeLine, explanation, highlights = [], extra = {}) =>
    trace.push(makeStep({ state: { kind: 'plan', task, plan: snap(), final: null, ...extra }, operation, codeLine, highlights, metrics: metrics(), explanation }));

  push('the task', 1, `The task arrives with ${tools.length} tools: ${toolNames.join(', ')}. Nothing runs yet.`);

  const toolList = tools.map((t) => `- ${t.name}: ${t.description}`).join('\n');
  const first = call(PLANNER_INSTRUCTION, `Task: ${task}\nTools:\n${toolList}`);
  let parsed;
  try {
    parsed = parsePlan(first.content);
  } catch (e) {
    push('the plan could not be read', 2, `${e.message} Ask again or fail.`);
    return { steps: trace, result: { plan: [], results, final: null, usage, replans, stopReason: 'bad_plan' } };
  }
  plan = parsed.steps.map((s) => ({ ...s, status: 'pending' }));
  const waves = planWaves(parsed) ?? [];
  push('planner call: the whole plan at once', 2, `One model call writes ${plan.length} steps. They form ${waves.length} waves (${waves.map((w) => w.join(' + ')).join(' → ')}): steps in the same wave do not depend on each other and could run in parallel.`, plan.map((s) => s.id));

  const problems = validatePlan(parsed, toolNames);
  if (problems.length) {
    push('plan rejected by the checks', 3, `Code checks the plan before running it: ${problems.join('; ')}.`);
    return { steps: trace, result: { plan: snap(), results, final: null, usage, replans, stopReason: 'invalid_plan' } };
  }
  push('check the plan in code', 3, 'Every tool exists, every dependency is a real step, every reference is declared, and there is no cycle. Checking is free: no model call.');

  let stopReason = null;
  while (!stopReason) {
    const pending = { steps: plan.filter((s) => s.status === 'pending') };
    const nextWaves = planWaves(pending, Object.keys(results)) ?? [];
    let failed = null;
    for (const wave of nextWaves) {
      for (const id of wave) {
        const s = plan.find((x) => x.id === id);
        const { args, result } = runStep(s, executors, results);
        usage.toolRuns += 1;
        s.resolved = args;
        s.result = result;
        if (stepFailed(result)) {
          s.status = 'failed';
          failed = s;
          push(`run ${s.id}: ${s.tool} → failed`, 4, `${s.action}: ${result.error ?? 'nothing fits'} (${JSON.stringify(args)}). The rest of the plan was written assuming this would work.`, [s.id]);
          break;
        }
        s.status = 'done';
        results[s.id] = result;
        order.push(result);
        push(`run ${s.id}: ${s.tool}`, 4, `${s.action}. Code fills in the references (${JSON.stringify(args)}) and runs the tool directly: no model call.`, [s.id]);
      }
      if (failed) break;
    }
    if (!failed) break;
    if (replans >= maxReplans) {
      stopReason = 'gave_up';
      break;
    }
    replans += 1;
    const done = plan.filter((s) => s.status === 'done').map((s) => ({ id: s.id, tool: s.tool, result: results[s.id] }));
    const re = call(REPLAN_INSTRUCTION, `Task: ${task}\nTools:\n${toolList}\nDone: ${JSON.stringify(done)}\nFailed: ${JSON.stringify({ id: failed.id, tool: failed.tool, args: failed.resolved, result: failed.result })}`);
    let next;
    try {
      next = parsePlan(re.content);
    } catch (e) {
      stopReason = 'bad_plan';
      break;
    }
    const issues = validatePlan(next, toolNames, Object.keys(results));
    for (const s of plan) if (s.status !== 'done') s.status = s.status === 'failed' ? 'failed' : 'dropped';
    if (issues.length || next.steps.length === 0) {
      stopReason = 'gave_up';
      push('re-plan: no usable new steps', 5, `The planner could not repair the plan${issues.length ? `: ${issues.join('; ')}` : ''}.`);
      break;
    }
    plan = [...plan, ...next.steps.map((s) => ({ ...s, status: 'pending' }))];
    push('re-plan after the failure', 5, `One more model call replaces the failed step and the steps after it with ${next.steps.length} new ones. Results of the finished steps are kept.`, next.steps.map((s) => s.id));
  }

  if (stopReason) {
    push('stopped', 6, 'The plan could not be completed. Tell the user what failed instead of guessing.');
    return { steps: trace, result: { plan: snap(), results, final: null, usage, replans, stopReason } };
  }
  const writer = call(WRITER_INSTRUCTION, `Task: ${task}\nResults: ${JSON.stringify(order)}`);
  push('writer call: the final answer', 6, 'A last model call turns the results into the answer for the user.', [], { final: writer.content });
  return { steps: trace, result: { plan: snap(), results, final: writer.content, usage, replans, stopReason: 'done' } };
}
