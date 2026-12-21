// Orchestrator-worker: a manager agent splits a task into subtasks, workers
// each research one in their own fresh context (in parallel), and the
// manager combines their short findings. Compared with a single agent doing
// everything in one growing context. The briefs are the whole interface
// between manager and workers, so their wording decides what comes back.

import { makeStep } from '../trace.js';
import { SCOOTER_MODELS, SCOOTER_TASK, SPEC_LIBRARY, SCOOTER_TRUTH } from '../../data/multiagent/scooters.js';

export const PLANNER_MARK = 'You are the orchestrator of a research team.';
export const WORKER_MARK = 'You are a research worker.';
export const SYNTH_MARK = 'You are the orchestrator. Combine the workers\u2019 findings';
export const SOLO_MARK = 'You are a research assistant working alone.';

export const PLANNER_SYSTEM = `${PLANNER_MARK} Split the task into independent subtasks, one per worker, and return JSON: {"subtasks":[{"id","topic","brief"}]}. Each brief must say what to find, where to look, what to return and what is out of scope.`;
export const PLANNER_SYSTEM_VAGUE = `${PLANNER_MARK} Split the task into subtasks, one per worker, and return JSON: {"subtasks":[{"id","topic","brief"}]}. Write vague briefs: one word each.`;
export const WORKER_SYSTEM = `${WORKER_MARK} Do only the brief you are given. Use search_specs, then return JSON {"topic","values":{model: value},"sources":[...]}. Write "not found" rather than guessing.`;
export const SYNTH_SYSTEM = `${SYNTH_MARK} into one comparison table. Use only what the findings say; write "unknown" for anything missing.`;
export const SOLO_SYSTEM = `${SOLO_MARK} Use search_specs as often as you need, then write the comparison table.`;

export const SEARCH_TOOL = Object.freeze({ name: 'search_specs', description: 'Search Acme\u2019s library of scooter spec sheets, catalogues and brochures', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } });

const TOPICS = ['price', 'range', 'safety'];
const STOP = new Set('a an the of to in on for and or with each per is are from'.split(' '));
const words = (s) => [...new Set((s.toLowerCase().match(/[a-z0-9₹]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)))];

/** Keyword search: passages ranked by how many distinct query words they contain (ties keep library order). */
export function searchSpecs(query, library = SPEC_LIBRARY) {
  const q = words(query);
  return library
    .map((p, i) => ({ p, i, score: q.filter((w) => words(p.text).includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 6)
    .map((x) => ({ id: x.p.id, text: x.p.text }));
}

const BRIEFS = {
  price: 'Objective: the price in rupees of each model: Volta S2, Zippi Go and Urbo 9.\nSearch for: price\nUse the spec sheets. Return one value per model, or "not found".',
  range: 'Objective: how far each model goes on one full charge, in km. Spec sheets call this "distance per charge". This is NOT the product line-up.\nSearch for: distance per charge km\nUse the spec sheets. Return one value per model, or "not found".',
  safety: 'Objective: the safety equipment of each model: brakes and water-resistance (IP) rating. Ignore marketing claims such as "safest".\nSearch for: brakes water resistance\nUse the spec sheets. Return one value per model, or "not found".',
};

/** The subtasks the simulated planner writes. */
export function planFor(task, style = 'specific') {
  return TOPICS.filter((t) => task.toLowerCase().includes(t)).map((t, i) => ({ id: `w${i + 1}`, topic: t, brief: style === 'vague' ? t : BRIEFS[t] }));
}

/** The message a worker receives for one subtask. */
export const workerMessage = (st) => `Brief: ${st.brief}\nTopic label: ${st.topic}`;

const brand = (model) => model.split(' ')[0];
const sentenceWith = (text, re) => text.split(/(?<=\.)\s+/).find((s) => re.test(s));

/** What a worker reports from the passages it found (simulated reading). */
export function findingFrom(brief, passages) {
  const topic = brief.match(/Topic label: (\w+)/)?.[1] ?? brief.match(/^Brief: (\w+)/)?.[1] ?? 'unknown';
  const values = {};
  const sources = [];
  for (const model of SCOOTER_MODELS) {
    const mine = passages.filter((p) => p.text.includes(brand(model)));
    let value = 'not found';
    let source = null;
    for (const p of mine) {
      let v = null;
      if (topic === 'price') v = p.text.match(/₹[\d,]+/)?.[0] ?? null;
      else if (topic === 'range') v = p.text.match(/Distance per charge: (\d+) km/)?.[1] ? `${p.text.match(/Distance per charge: (\d+) km/)[1]} km` : sentenceWith(p.text, /\brange\b/i) ?? null;
      else if (topic === 'safety') {
        const brakes = p.text.match(/Brakes: ([^.]+)\./)?.[1];
        const ip = p.text.match(/IP\d\d/)?.[0];
        v = brakes && ip ? `${brakes}; ${ip}` : sentenceWith(p.text, /\bsafe/i) ?? null;
      }
      if (v) {
        value = v;
        source = p.id;
        break;
      }
    }
    values[model] = value;
    if (source) sources.push(source);
  }
  return { topic, values, sources };
}

/** Parse the JSON finding lines in a synthesis request. */
export function parseFindings(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** The comparison table as rows: { model, price, range, safety }. Missing topics become "unknown". */
export function tableFrom(findings) {
  return SCOOTER_MODELS.map((model) => {
    const row = { model };
    for (const t of TOPICS) {
      const f = findings.find((x) => x.topic === t && x.values);
      row[t] = f ? f.values[model] ?? 'unknown' : 'unknown';
    }
    return row;
  });
}

/** The simulated synthesizer's answer text. */
export function synthesize(text) {
  const rows = tableFrom(parseFindings(text));
  return ['Comparison of the shortlisted scooters:', '| Model | Price | Range | Safety |', '|---|---|---|---|', ...rows.map((r) => `| ${r.model} | ${r.price} | ${r.range} | ${r.safety} |`)].join('\n');
}

/** Parse a table back out of an answer. */
export function parseTable(answer) {
  return answer
    .split('\n')
    .filter((l) => l.startsWith('| ') && !l.startsWith('| Model') && !l.startsWith('|---'))
    .map((l) => {
      const [model, price, range, safety] = l.split('|').slice(1, -1).map((s) => s.trim());
      return { model, price, range, safety };
    });
}

/** How many of the 9 cells match the answer key. */
export function scoreTable(rows) {
  const cells = [];
  for (const r of rows) for (const t of TOPICS) cells.push({ model: r.model, topic: t, value: r[t], ok: r[t] === SCOOTER_TRUTH[t][r.model] });
  return { correct: cells.filter((c) => c.ok).length, total: SCOOTER_MODELS.length * TOPICS.length, cells };
}

function callModel(llm, params, usage) {
  const res = llm.chatSync({ ...params, temperature: 0 });
  usage.calls += 1;
  usage.input_tokens += res.usage.input_tokens;
  usage.output_tokens += res.usage.output_tokens;
  usage.latency_ms += res.latency.total_ms;
  usage.maxInput = Math.max(usage.maxInput, res.usage.input_tokens);
  return res;
}
const newUsage = () => ({ calls: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0, maxInput: 0 });

/** One worker: search, then report. */
export function runWorker({ llm, subtask, failTopic = null, maxCalls = 3 }) {
  const usage = newUsage();
  const messages = [{ role: 'system', content: WORKER_SYSTEM }, { role: 'user', content: workerMessage(subtask) }];
  const searches = [];
  let finding = null;
  while (usage.calls < maxCalls) {
    const res = callModel(llm, { messages, tools: [SEARCH_TOOL] }, usage);
    if (!res.tool_calls.length) {
      try {
        finding = JSON.parse(res.content);
      } catch {
        finding = { topic: subtask.topic, error: 'unreadable report' };
      }
      break;
    }
    messages.push({ role: 'assistant', content: res.content, tool_calls: res.tool_calls });
    for (const call of res.tool_calls) {
      const result = failTopic === subtask.topic ? { error: 'The spec library did not answer in time.' } : { passages: searchSpecs(call.arguments.query) };
      searches.push({ query: call.arguments.query, found: result.passages?.map((p) => p.id) ?? [], error: result.error ?? null });
      messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: JSON.stringify(result) });
    }
  }
  return { subtask, finding, searches, usage };
}

/**
 * Orchestrator-worker run.
 * @param {{ llm: any, task?: string, briefs?: 'specific'|'vague', parallel?: boolean, failTopic?: string|null }} o
 */
export function runOrchestrator({ llm, task = SCOOTER_TASK, briefs = 'specific', parallel = true, failTopic = null }) {
  const usage = newUsage();
  const plannerUsage = newUsage();
  const plan = callModel(llm, { messages: [{ role: 'system', content: briefs === 'vague' ? PLANNER_SYSTEM_VAGUE : PLANNER_SYSTEM }, { role: 'user', content: task }] }, plannerUsage);
  const subtasks = JSON.parse(plan.content).subtasks;
  const workers = subtasks.map((st) => runWorker({ llm, subtask: st, failTopic }));
  const findings = workers.map((w) => w.finding).filter((f) => f && !f.error);
  const synthUsage = newUsage();
  const synthInput = `Task: ${task}\nFindings:\n${workers.map((w) => JSON.stringify(w.finding)).join('\n')}`;
  const synth = callModel(llm, { messages: [{ role: 'system', content: SYNTH_SYSTEM }, { role: 'user', content: synthInput }] }, synthUsage);
  for (const u of [plannerUsage, ...workers.map((w) => w.usage), synthUsage]) {
    usage.calls += u.calls;
    usage.input_tokens += u.input_tokens;
    usage.output_tokens += u.output_tokens;
    usage.latency_ms += u.latency_ms;
    usage.maxInput = Math.max(usage.maxInput, u.maxInput);
  }
  const workerTimes = workers.map((w) => w.usage.latency_ms);
  const wallMs = plannerUsage.latency_ms + (parallel ? Math.max(...workerTimes) : workerTimes.reduce((a, b) => a + b, 0)) + synthUsage.latency_ms;
  const rows = parseTable(synth.content);
  return { subtasks, workers, findings, answer: synth.content, rows, score: scoreTable(rows), usage, wallMs, planner: plannerUsage, synth: synthUsage, synthInputTokens: synthUsage.input_tokens };
}

/** A single agent doing every search in one growing context. */
export function runSolo({ llm, task = SCOOTER_TASK, maxCalls = 8 }) {
  const usage = newUsage();
  const messages = [{ role: 'system', content: SOLO_SYSTEM }, { role: 'user', content: task }];
  const perCall = [];
  let answer = null;
  while (usage.calls < maxCalls) {
    const res = callModel(llm, { messages, tools: [SEARCH_TOOL] }, usage);
    perCall.push(res.usage.input_tokens);
    if (!res.tool_calls.length) {
      answer = res.content;
      break;
    }
    messages.push({ role: 'assistant', content: res.content, tool_calls: res.tool_calls });
    for (const call of res.tool_calls) messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: JSON.stringify({ passages: searchSpecs(call.arguments.query) }) });
  }
  const rows = parseTable(answer ?? '');
  return { answer, rows, score: scoreTable(rows), usage, wallMs: usage.latency_ms, perCall };
}

/**
 * Illustrative arithmetic: input tokens read by one agent that keeps every
 * search result, versus workers that each keep only their own.
 * @param {{ topics: number, resultTokens: number, baseTokens: number, briefTokens?: number, findingTokens?: number }} o
 */
export function contextGrowth({ topics, resultTokens, baseTokens, briefTokens = 60, findingTokens = 60 }) {
  // single agent: call i (0..topics) reads base + i results
  const soloCalls = Array.from({ length: topics + 1 }, (_, i) => baseTokens + i * resultTokens);
  // each worker: one call with the brief, one with the brief + its result
  const workerCalls = [baseTokens + briefTokens, baseTokens + briefTokens + resultTokens];
  const synth = baseTokens + topics * findingTokens;
  return {
    soloTotal: soloCalls.reduce((a, b) => a + b, 0),
    soloLargest: soloCalls.at(-1),
    workersTotal: topics * (workerCalls[0] + workerCalls[1]) + (baseTokens + briefTokens * topics) + synth,
    workerLargest: Math.max(workerCalls[1], synth),
  };
}

export const ORCH_CODE = ['subtasks = planner(task)          // JSON briefs', 'results = await Promise.all(subtasks.map(runWorker))', 'each worker: fresh context = its brief only; search; report JSON', 'answer = synthesizer(task, results)  // missing → "unknown"', 'compare: one agent, one growing context'];

const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

/** Trace an orchestrator run (or a single agent) for the visualization. */
export function traceOrchestrator({ llm, briefs = 'specific', parallel = true, failTopic = null, mode = 'orchestrator' }) {
  const steps = [];
  if (mode === 'solo') {
    const r = runSolo({ llm });
    const base = { kind: 'orchestrator', mode, workers: [], rows: null, score: null };
    steps.push(makeStep({ state: { ...base, phase: 'task' }, operation: 'one agent gets the whole task', codeLine: 5, metrics: { 'model calls': 0 }, explanation: 'A single agent searches for each topic itself. Every search result stays in its context, so each call reads everything before it.' }));
    r.perCall.forEach((tokens, i) =>
      steps.push(makeStep({ state: { ...base, phase: 'solo', perCall: r.perCall.slice(0, i + 1) }, operation: i < r.perCall.length - 1 ? `call ${i + 1}: search` : `call ${i + 1}: write the table`, codeLine: 5, metrics: { 'model calls': i + 1, 'input tokens this call': tokens }, explanation: i === 0 ? `The first call reads ${tokens} tokens.` : `This call reads ${tokens} tokens: the task plus every earlier search result.` })),
    );
    steps.push(makeStep({ state: { ...base, phase: 'done', perCall: r.perCall, rows: r.rows, score: r.score, totals: { calls: r.usage.calls, input: r.usage.input_tokens, output: r.usage.output_tokens, maxInput: r.usage.maxInput, wall: secs(r.wallMs) } }, operation: 'the answer', codeLine: 5, metrics: { 'model calls': r.usage.calls, 'input tokens': r.usage.input_tokens, 'time (simulated)': secs(r.wallMs), 'cells correct': `${r.score.correct}/${r.score.total}` }, explanation: `${r.score.correct} of ${r.score.total} cells match the spec sheets. Everything ran one step after another.` }));
    return { steps, result: r };
  }
  const r = runOrchestrator({ llm, briefs, parallel, failTopic });
  const base = { kind: 'orchestrator', mode, briefs, parallel };
  const ws = (n, withFindings) => r.workers.slice(0, n).map((w) => ({ topic: w.subtask.topic, brief: w.subtask.brief, searches: w.searches, finding: withFindings ? w.finding : null, tokens: w.usage.input_tokens, ms: w.usage.latency_ms }));
  steps.push(makeStep({ state: { ...base, phase: 'plan', workers: ws(r.workers.length, false) }, operation: 'the orchestrator writes briefs', codeLine: 1, metrics: { 'model calls': 1, subtasks: r.subtasks.length }, explanation: briefs === 'vague' ? 'One-word briefs. Each worker sees only its brief, never the task, so "range" can mean anything.' : 'Each brief says what to find, which words to search for, what to return and what is out of scope. It is the worker\u2019s whole world.' }));
  r.workers.forEach((w, i) =>
    steps.push(makeStep({ state: { ...base, phase: 'workers', workers: ws(i + 1, true) }, operation: `worker ${i + 1}: ${w.subtask.topic}`, codeLine: 3, metrics: { 'worker calls': w.usage.calls, 'worker input tokens': w.usage.input_tokens }, explanation: w.finding?.error ? `The search failed (${w.searches[0]?.error}). The worker reports the error instead of inventing values.` : `Searched for "${w.searches[0]?.query}" and found ${w.searches[0]?.found.join(', ') || 'nothing'}. It reports only its own topic, in a few dozen tokens.` })),
  );
  steps.push(makeStep({ state: { ...base, phase: 'done', workers: ws(r.workers.length, true), rows: r.rows, score: r.score, totals: { calls: r.usage.calls, input: r.usage.input_tokens, output: r.usage.output_tokens, maxInput: r.usage.maxInput, wall: secs(r.wallMs) } }, operation: 'the orchestrator combines the findings', codeLine: 4, metrics: { 'model calls': r.usage.calls, 'input tokens': r.usage.input_tokens, 'time (simulated)': secs(r.wallMs), 'cells correct': `${r.score.correct}/${r.score.total}` }, explanation: `${r.score.correct} of ${r.score.total} cells match the spec sheets. ${parallel ? 'Workers ran at the same time, so the slowest one sets the time.' : 'Workers ran one after another.'}` }));
  return { steps, result: r };
}
