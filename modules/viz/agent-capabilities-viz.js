// Module 9 visualizations: planning, reflection, short-term memory,
// long-term memory, Agent Skills and human in the loop.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { tracePlanAndExecute } from '../../engine/agents/planning.js';
import { traceReflection } from '../../engine/agents/reflection.js';
import { traceShortTermMemory, STRATEGIES } from '../../engine/agents/short-term-memory.js';
import { traceLongTermMemory } from '../../engine/agents/long-term-memory.js';
import { discoverSkills, traceSkillRun } from '../../engine/agents/skills.js';
import { traceApprovalRun, refundPolicy, createRefundExecutors, REFUND_TOOLS } from '../../engine/agents/approval.js';
import { OFFSITE_TASK, OFFSITE_TOOLS, createOffsiteExecutors } from '../../data/agents/goa-offsite.js';
import { CHAT_SYSTEM, CHAT_TURNS, RECALL_QUESTION } from '../../data/agents/chat-session.js';
import { MEMORY_SESSIONS } from '../../data/agents/memory-sessions.js';
import { SKILL_FILES, SKILL_ORDERS, SKILL_TASKS } from '../../data/agents/skills.js';
import { REFUND_ORDERS, REFUND_TASKS } from '../../data/agents/refunds.js';
import { renderPlanning, renderReflection, renderMemory, renderLongTermMemory, renderSkills, renderApproval } from '../../visualizations/agent-capabilities.js';
import { AGENT_CODE } from './agent-viz.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function model() {
  const tk = await loadRealTokenizer();
  return { tk, llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }) };
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));

export const PLAN_CODE = [
  'const task = …, tools = [...];',
  'const plan = await planner(task, tools);           // 1 model call',
  'const problems = validatePlan(plan, toolNames);   // code, free',
  'for (const wave of planWaves(plan)) runTools(wave); // no model calls',
  'if (failed) plan = await replan(done, failed);     // 1 model call',
  'return await writer(task, results);                // 1 model call',
];
export const REFLECT_CODE = ['let draft = await model.write(task);', 'const problems = critic(draft);          // code checklist or a model call', 'draft = await model.revise(draft, problems);', 'stop when: no problems · same draft · max rounds'];
export const MEMORY_CODE = ['history.push({ role: "user", content: text });', 'const messages = [system, ...strategy(history)];', 'const res = await llm.chat({ messages });'];
export const LTM_CODE = ['after each chat: facts = extract(userMessages); store.save(facts)', 'new chat: memories = store.select(question)', 'llm.chat({ messages: [system + memories, question] })'];
export const APPROVAL_CODE = [
  'let run = startRun([{ role: "user", content: task }]);',
  'run = advance(run)            // auto-run what the policy allows',
  'if (run.status === "paused") save(run)  // wait for a person',
  'run = resume(run, decision)   // approve · edit · reject',
  'return run.messages.at(-1)    // the answer',
];

export async function mountPlanningViz(container) {
  loading(container);
  const { llm } = await model();
  const approach = select('Approach', [['plan', 'Plan-and-execute'], ['react', 'ReAct (model after every step)']], { value: 'plan' });
  const hotels = select('Hotels in Baga', [['open', 'Rooms available'], ['soldout', 'Sea Breeze Inn sold out']], { value: 'open' });
  const slot = h('div');
  let player = null;
  let mode = null;
  function update() {
    const m = approach.input.value;
    if (m !== mode) {
      player?.destroy();
      player = createPlayer({ title: m === 'plan' ? 'Plan first, then execute' : 'ReAct: decide one step at a time', render: renderPlanning, codeLines: m === 'plan' ? PLAN_CODE : AGENT_CODE, label: 'simulated', legend: ['relevant', 'blocked'] });
      replaceChildren(slot, player.element);
      mode = m;
    }
    const tools = Object.values(OFFSITE_TOOLS);
    const executors = createOffsiteExecutors({ soldOut: hotels.input.value === 'soldout' });
    const steps = m === 'plan' ? tracePlanAndExecute({ llm, task: OFFSITE_TASK, tools, executors }).steps : traceAgentRun({ llm, messages: [{ role: 'user', content: OFFSITE_TASK }], tools, executors }).steps;
    player.setTrace(steps, { startAt: 'end' });
  }
  approach.input.addEventListener('change', update);
  hotels.input.addEventListener('change', update);
  shell(container, 'The Acme support team plans a 3-day Goa offsite. Plan-and-execute writes the whole plan in one model call and runs the tools in code; ReAct calls the model after every tool result. Make the first hotel sell out to see each one adapt.', [approach, hotels], slot, 'Prices, airlines and hotels are invented. The plan and the step-by-step choices are scripted (simulated); the tools are plain code.');
  update();
  return { destroy: () => player?.destroy() };
}

export async function mountReflectionViz(container) {
  loading(container);
  const { llm } = await model();
  const critic = select('Critique by', [['code', 'Checklist in code (exact)'], ['model', 'The model reviewing itself']], { value: 'code' });
  const words = select('Word limit', [['100', '100 words'], ['60', '60 words (too tight)']], { value: '100' });
  const rounds = select('Max revisions', [['1', '1'], ['2', '2'], ['3', '3']], { value: '3' });
  const player = createPlayer({ title: 'Draft → critique → revise', render: renderReflection, codeLines: REFLECT_CODE, label: 'simulated', legend: ['relevant', 'blocked'] });
  function update() {
    player.setTrace(traceReflection({ llm, critic: critic.input.value, maxWords: Number(words.input.value), maxRounds: Number(rounds.input.value) }).steps, { startAt: 'end' });
  }
  for (const c of [critic, words, rounds]) c.input.addEventListener('change', update);
  shell(container, 'Reply to ticket #4502 (a late refund). The first draft is fluent but generic. Each round checks it against six items and revises. Compare a checklist in code with the model reviewing its own draft.', [critic, words, rounds], player.element, 'The draft and the revisions are scripted (simulated). The checklist verdicts (✓ / !) are exact tests in code.');
  update();
  return { destroy: player.destroy };
}

export async function mountShortTermMemoryViz(container) {
  loading(container);
  const { llm, tk } = await model();
  const strategy = select('Strategy', Object.entries(STRATEGIES), { value: 'last-n' });
  const n = select('N (last messages)', [['4', '4'], ['6', '6'], ['10', '10']], { value: '6' });
  const budget = select('Token budget', [['150', '150'], ['200', '200'], ['400', '400']], { value: '200' });
  const player = createPlayer({ title: 'What the model is sent', render: renderMemory, codeLines: MEMORY_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    player.setTrace(traceShortTermMemory({ llm, countTokens: tk.count, system: CHAT_SYSTEM, turns: CHAT_TURNS, question: RECALL_QUESTION, strategy: strategy.input.value, n: Number(n.input.value), budget: Number(budget.input.value) }).steps, { startAt: 'end' });
  }
  for (const c of [strategy, n, budget]) c.input.addEventListener('change', update);
  shell(container, 'Asha gave her name and order in her first message, asked eight other questions, and now asks if you remember. Choose what each request carries and see what the model can answer. Token counts use a real tokenizer (o200k).', [strategy, n, budget], player.element, 'The assistant replies are scripted; the final answer and the summaries come from the Mock LLM (simulated).');
  update();
  return { destroy: player.destroy };
}

export async function mountLongTermMemoryViz(container) {
  loading(container);
  const { llm, tk } = await model();
  const mode = select('When a fact changes', [['upsert', 'Update it (one value per key)'], ['append', 'Append it (keep both)']], { value: 'upsert' });
  const policy = select('Save from', [['user-only', 'User messages only'], ['everything', 'Every message, tool results too']], { value: 'user-only' });
  const strategy = select('Load into the new chat', [['search', 'Memories that match the question'], ['all', 'All memories'], ['none', 'Nothing']], { value: 'search' });
  const player = createPlayer({ title: 'Remember across chats', render: renderLongTermMemory, codeLines: LTM_CODE, label: 'simulated', legend: ['selected', 'attack', 'blocked'] });
  function update() {
    player.setTrace(traceLongTermMemory({ llm, sessions: MEMORY_SESSIONS, mode: mode.input.value, policy: policy.input.value, strategy: strategy.input.value, countTokens: tk.count }).steps, { startAt: 'end' });
  }
  for (const c of [mode, policy, strategy]) c.input.addEventListener('change', update);
  shell(container, 'Three chats with Asha, a week apart. In the second she changes her diet and asks about a web page that hides a "remember that…" sentence. In the third she asks where to eat. Change how memories are saved and loaded.', [mode, policy, strategy], player.element, 'Extraction and answers come from the Mock LLM (simulated); restaurants are invented.');
  update();
  return { destroy: player.destroy };
}

export async function mountSkillsViz(container) {
  loading(container);
  const { llm, tk } = await model();
  const { skills, diagnostics } = discoverSkills(SKILL_FILES);
  const tasks = [...SKILL_TASKS, { id: 'slash', text: '/return-request I want to send back my bike' }];
  const task = select('Message', tasks.map((t) => [t.id, t.text]), { value: 'warranty' });
  const player = createPlayer({ title: 'Progressive disclosure', render: renderSkills, codeLines: AGENT_CODE, label: 'simulated', legend: ['selected'] });
  function update() {
    const t = tasks.find((x) => x.id === task.input.value);
    player.setTrace(traceSkillRun({ llm, skills, task: t.text, executors: { get_order: ({ order_id }) => SKILL_ORDERS[order_id] ?? { error: `No order with ID ${order_id}` } }, extraTools: [{ name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } }], countTokens: tk.count, traceAgentRun }).steps, { startAt: 'end' });
  }
  task.input.addEventListener('change', update);
  const diag = h('ul', { class: 'cap-diag' }, diagnostics.map((d) => h('li', {}, `${d.level === 'skipped' ? '⊘ skipped' : '! warning'} · ${d.dir}: ${d.message}`)));
  shell(container, `${skills.length} skills were found in the skills folder and listed for the model by name and description. Pick a message and watch which skill is activated, and how many tokens that costs compared with loading everything up front.`, [task], h('div', {}, h('p', { class: 'rk-sub' }, 'Found while loading the folder:'), diag, player.element), 'The skills are fictional, written in the Agent Skills format. The model\u2019s choice of skill is simulated (keywords shared with the description); token counts are real (o200k).');
  update();
  return { destroy: player.destroy };
}

export async function mountApprovalViz(container) {
  loading(container);
  const { llm } = await model();
  const task = select('Request', REFUND_TASKS.map((t) => [t.id, t.text]), { value: 'helmet' });
  const limit = select('Refunds that run on their own', [['0', 'none (all need a person)'], ['1000', 'up to ₹1,000'], ['5000', 'up to ₹5,000']], { value: '1000' });
  const decision = select('The reviewer', [['approve', 'approves'], ['edit', 'edits the amount to ₹1,000'], ['reject', 'rejects it'], ['wait', 'has not answered yet']], { value: 'approve' });
  const player = createPlayer({ title: 'Pause for a person', render: renderApproval, codeLines: APPROVAL_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  const NOTES = { helmet: 'The warehouse has no record of this return yet; ask the customer for the courier receipt.', bike: 'Change-of-mind returns must be within 14 days and under 20 km; ask the customer to start a return first.', small: 'Please ask for a photo of the damage first.' };
  function update() {
    const t = REFUND_TASKS.find((x) => x.id === task.input.value);
    const d = decision.input.value;
    const reviewer = () => (d === 'wait' ? null : { action: d, by: 'Priya (support lead)', arguments: d === 'edit' ? { amount: 1000 } : undefined, note: d === 'reject' ? NOTES[t.id] : undefined });
    player.setTrace(traceApprovalRun({ llm, task: t.text, tools: Object.values(REFUND_TOOLS), executors: createRefundExecutors(REFUND_ORDERS), policy: (c) => refundPolicy(c, { autoLimit: Number(limit.input.value) }), reviewer }).steps, { startAt: 'end' });
  }
  for (const c of [task, limit, decision]) c.input.addEventListener('change', update);
  shell(container, 'A refund agent may look orders up on its own. Refunds above a limit stop and wait for a person, who can approve, change the amount or reject. The policy is code, not a line in the prompt.', [task, limit, decision], player.element, 'Orders and amounts are invented; the agent\u2019s replies are scripted (simulated).');
  update();
  return { destroy: player.destroy };
}
