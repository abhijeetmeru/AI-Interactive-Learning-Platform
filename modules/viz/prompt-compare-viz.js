// Prompt comparison visualization: pick a preset (system prompt, few-shot,
// chain of thought, reasoning, structured output), edit the user text, and
// step through each variant's request and response.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce } from '../form.js';
import { dataLabel } from '../components.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { tracePromptComparison } from '../../engine/prompt-compare.js';
import { PROMPT_PRESETS } from '../../data/prompt-presets.js';
import { renderPromptCompare } from '../../visualizations/prompt-compare.js';

export const COMPARE_CODE = ['const request = { messages, ...options };', 'const response = await llm.chat(request);', 'compare(responses); // tokens, time, cost, check'];

/** @param {HTMLElement} container @param {{ preset?: string }} [options] */
export async function mountPromptCompareViz(container, options = {}) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  let preset = PROMPT_PRESETS.find((p) => p.id === options.preset) ?? PROMPT_PRESETS[0];
  const presetSel = field('Comparison', h('select', {}, PROMPT_PRESETS.map((p) => h('option', { value: p.id, selected: p === preset }, p.title))));
  const user = field(preset.userLabel, h('textarea', { rows: 2, value: preset.defaultUser }));
  const player = createPlayer({ title: 'Prompt A/B comparison', render: renderPromptCompare, codeLines: COMPARE_CODE, label: 'simulated', legend: ['selected', 'relevant', 'attack'] });

  function update({ keep = false } = {}) {
    const text = user.input.value.trim();
    user.setError(text ? (text.length > 2000 ? 'Keep it under 2,000 characters.' : null) : 'Enter some text.');
    if (!text || text.length > 2000) return;
    const { steps } = tracePromptComparison({ llm, countTokens: tk.count, variants: preset.variants(text), check: preset.check });
    player.setTrace(steps, { startAt: keep ? player.index : 'end' });
  }
  presetSel.input.addEventListener('change', () => {
    preset = PROMPT_PRESETS.find((p) => p.id === presetSel.input.value);
    user.element.querySelector('label').textContent = preset.userLabel;
    user.input.value = preset.defaultUser;
    update();
  });
  user.input.addEventListener('input', debounce(() => update({ keep: true }), 300));

  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'The same request, two or three ways. Step through to see exactly what each variant sends, what comes back, and what it costs. ', dataLabel('simulated'), ' ', dataLabel('illustrative')),
    h('div', { class: 'viz-controls viz-controls-2' }, presetSel.element, user.element),
    player.element,
    h('p', { class: 'field-hint' }, 'Responses come from the scripted Mock LLM, built to show each technique’s typical effect. Real models are less predictable: always test prompt changes on many examples (see Evals). Costs use illustrative prices.'),
  );
  update();
  return { destroy: player.destroy };
}
