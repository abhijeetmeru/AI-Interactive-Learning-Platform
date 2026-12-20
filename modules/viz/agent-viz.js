// Agent loop / ReAct visualization: pick a task, set stop conditions and
// guardrails, and step through think → act → observe.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { dataLabel } from '../components.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { TOOLS, createExecutors } from '../../data/agent-world.js';
import { AGENT_PRESETS, SPOTLIGHT_SYSTEM } from '../../data/agent-presets.js';
import { renderAgent } from '../../visualizations/agent.js';

export const AGENT_CODE = [
  'const messages = [{ role: "user", content: task }];',
  'let res = await llm.chat({ messages, tools });     // think',
  'for (const call of res.tool_calls) observe(run(call)); // act → observe',
  'if (!allowed(call)) return { blocked: true };      // guardrail in code',
  'if (!res.tool_calls.length) return res.content;    // done',
  'if (stopConditionHit()) return giveUp();           // stop',
];

/** @param {HTMLElement} container @param {{ preset?: string }} [options] */
export async function mountAgentViz(container, options = {}) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  let preset = AGENT_PRESETS.find((p) => p.id === options.preset) ?? AGENT_PRESETS[0];

  const presetSel = field('Task', h('select', {}, AGENT_PRESETS.map((p) => h('option', { value: p.id, selected: p === preset }, p.title))));
  const maxSteps = field('Max model calls', h('select', {}, [2, 3, 5, 8, 10].map((n) => h('option', { value: String(n), selected: n === 8 }, String(n)))));
  const budget = field('Token budget', h('select', {}, [['1000', '1,000'], ['2000', '2,000'], ['5000', '5,000'], ['Infinity', 'none']].map(([v, l]) => h('option', { value: v, selected: v === 'Infinity' }, l))));
  const repeat = field('Stop after the same call', h('select', {}, [['2', '2× in a row'], ['3', '3× in a row'], ['99', 'never']].map(([v, l]) => h('option', { value: v, selected: v === '3' }, l))));
  const injected = h('input', { type: 'checkbox', checked: true });
  const allowList = h('input', { type: 'checkbox' });
  const spotlight = h('input', { type: 'checkbox' });
  const guards = h(
    'fieldset',
    { class: 'ag-guards' },
    h('legend', {}, 'Injection demo'),
    h('label', { class: 'check-field' }, injected, ' The page contains a hidden instruction'),
    h('label', { class: 'check-field' }, spotlight, ' Prompt defence: mark tool output as untrusted data'),
    h('label', { class: 'check-field' }, allowList, ' Code guardrail: email only to approved recipients'),
  );
  const note = h('p', { class: 'field-hint' });
  const player = createPlayer({ title: 'The agent loop, step by step', render: renderAgent, codeLines: AGENT_CODE, label: 'simulated', legend: ['selected', 'attack', 'blocked'] });

  function update() {
    const isInjection = preset.id === 'injection';
    guards.hidden = !isInjection;
    note.textContent = preset.note;
    const executors = createExecutors({ injected: isInjection && injected.checked, emailAllowList: isInjection && allowList.checked ? ['asha.rao@example.com'] : null });
    const useSpot = isInjection && spotlight.checked;
    const messages = [...(useSpot ? [{ role: 'system', content: SPOTLIGHT_SYSTEM }] : []), { role: 'user', content: preset.task }];
    const { steps } = traceAgentRun({
      llm,
      messages,
      tools: preset.tools.map((t) => TOOLS[t]),
      executors,
      spotlight: useSpot,
      stop: { maxSteps: Number(maxSteps.input.value), maxTokens: Number(budget.input.value), repeatLimit: Number(repeat.input.value) },
    });
    player.setTrace(steps, { startAt: 'end' });
  }
  presetSel.input.addEventListener('change', () => {
    preset = AGENT_PRESETS.find((p) => p.id === presetSel.input.value);
    update();
  });
  for (const el of [maxSteps.input, budget.input, repeat.input, injected, allowList, spotlight]) el.addEventListener('change', update);

  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'An agent is a loop: the model thinks and asks for a tool, your code runs it, the result goes back, repeat — until it answers or a stop condition fires. ', dataLabel('simulated')),
    h('div', { class: 'viz-controls' }, presetSel.element, maxSteps.element, budget.element, repeat.element),
    guards,
    note,
    player.element,
    h('p', { class: 'field-hint' }, 'The Mock LLM’s agent behaviour is scripted so every run is repeatable. In the injection demo it is deliberately gullible, to show why defences in code matter.'),
  );
  update();
  return { destroy: player.destroy };
}
