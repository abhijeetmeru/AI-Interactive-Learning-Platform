// Context window & KV cache visualization (two parts) plus a KV-memory calculator.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, slider, debounce, parseIntIn } from '../form.js';
import { dataLabel } from '../components.js';
import { traceContextWindow, traceKvCache, kvCacheMemory } from '../../engine/context.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { renderContextWindow, renderKvCache } from '../../visualizations/context.js';
import { DEFAULT_CHAT, parseChat } from '../../data/demo-chat.js';

export { DEFAULT_CHAT, parseChat };

export const CONTEXT_CODE = ['const budget = windowSize - reservedForReply;', 'messages.push(newMessage);', 'while (tokens(messages) > budget) dropOldest(messages);'];
export const KV_CODE = ['cache = computeKV(prompt);', 'next = attend(newToken, cache);', 'cache.push(computeKV(newToken)); // reuse the rest'];

async function mountContext(el, tk) {
  const chat = field('Conversation (one message per line)', h('textarea', { rows: 8, value: DEFAULT_CHAT, spellcheck: false }));
  const win = slider('Window size (tokens)', { min: 60, max: 300, step: 10, value: 140, format: String });
  const reserve = slider('Reserved for the reply', { min: 0, max: 60, step: 5, value: 20, format: String });
  const player = createPlayer({ title: 'The model’s desk: a fixed context window', render: renderContextWindow, codeLines: CONTEXT_CODE, label: null, legend: ['selected'] });
  function update() {
    const parsed = parseChat(chat.input.value);
    chat.setError(parsed.error ?? null);
    if (parsed.error) return;
    const window = Number(win.input.value);
    const res = Number(reserve.input.value);
    const { steps } = traceContextWindow({ messages: parsed.messages, window, reserveForOutput: res, countTokens: tk.count });
    player.setTrace(steps, { startAt: 'end' });
  }
  chat.input.addEventListener('input', debounce(update, 250));
  win.input.addEventListener('input', update);
  reserve.input.addEventListener('input', update);
  replaceChildren(
    el,
    h('p', { class: 'viz-intro' }, 'Every message is counted in real tokens. When the conversation no longer fits, the oldest messages fall off — and with them, whatever the user said there. (The system message is never dropped here.)'),
    h('div', { class: 'viz-controls viz-controls-2' }, win.element, reserve.element, h('details', { class: 'viz-advanced' }, h('summary', {}, 'Edit the conversation'), chat.element)),
    player.element,
  );
  update();
  return player;
}

async function mountKv(el, tk) {
  const prompt = field('Prompt', h('input', { type: 'text', value: 'The capital of France is' }));
  const gen = field('Text the model writes', h('input', { type: 'text', value: ' Paris, a city on the Seine.' }));
  const player = createPlayer({ title: 'Generating with and without a KV cache', render: renderKvCache, codeLines: KV_CODE, label: null, legend: ['selected'] });
  function update() {
    const p = tk.tokenize(prompt.input.value).map((t) => t.text);
    const g = tk.tokenize(gen.input.value).map((t) => t.text);
    prompt.setError(p.length === 0 ? 'Enter a prompt.' : p.length > 16 ? 'Keep the prompt to 16 tokens or fewer here.' : null);
    gen.setError(g.length === 0 ? 'Enter some generated text.' : g.length > 16 ? 'Keep it to 16 tokens or fewer here.' : null);
    if (p.length === 0 || g.length === 0 || p.length > 16 || g.length > 16) return;
    player.setTrace(traceKvCache({ prompt: p, generated: g }).steps);
  }
  prompt.input.addEventListener('input', debounce(update, 250));
  gen.input.addEventListener('input', debounce(update, 250));
  replaceChildren(el, h('div', { class: 'viz-controls viz-controls-2' }, prompt.element, gen.element), player.element);
  update();
  return player;
}

function mountMemory(el) {
  const f = {
    layers: field('Layers', h('input', { type: 'number', value: '32', min: '1', max: '200' })),
    kvHeads: field('Key/value heads', h('input', { type: 'number', value: '32', min: '1', max: '256' })),
    headDim: field('Head dimension', h('input', { type: 'number', value: '128', min: '1', max: '1024' })),
    bytes: field('Bytes per number', h('select', {}, [['2', '2 (16-bit)'], ['1', '1 (8-bit)'], ['4', '4 (32-bit)']].map(([v, l]) => h('option', { value: v }, l)))),
    tokens: field('Tokens in context', h('input', { type: 'number', value: '4096', min: '1', max: '10000000' })),
  };
  const out = h('div', { class: 'calc-out', attrs: { 'aria-live': 'polite' } });
  function update() {
    const v = {};
    for (const [k, rule] of Object.entries({ layers: [1, 200], kvHeads: [1, 256], headDim: [1, 1024], tokens: [1, 10000000] })) {
      const r = parseIntIn(f[k].input.value, { min: rule[0], max: rule[1], name: f[k].element.querySelector('label').textContent });
      f[k].setError(r.error ?? null);
      if (r.error) return;
      v[k] = r.value;
    }
    const m = kvCacheMemory({ layers: v.layers, kvHeads: v.kvHeads, headDim: v.headDim, bytesPerValue: Number(f.bytes.input.value), tokens: v.tokens });
    replaceChildren(
      out,
      h('dl', { class: 'pg-metric-row' }, h('div', {}, h('dt', {}, 'per token'), h('dd', {}, `${(m.perToken / 1024).toFixed(0)} KB`)), h('div', {}, h('dt', {}, 'whole context, one request'), h('dd', {}, `${(m.total / 2 ** 30).toFixed(2)} GiB`))),
      h('p', { class: 'field-hint' }, '2 (keys and values) × layers × key/value heads × head dimension × bytes. Defaults are shaped like a 7-billion-parameter model without grouped-query attention; models that share key/value heads across query heads need several times less.'),
    );
  }
  Object.values(f).forEach((x) => x.input.addEventListener('input', update));
  replaceChildren(el, h('div', { class: 'viz-controls' }, Object.values(f).map((x) => x.element)), out);
  update();
}

export async function mountContextViz(container) {
  replaceChildren(container, h('p', { class: 'muted' }, 'Loading tokenizer…'));
  const tk = await loadRealTokenizer();
  const a = h('div', { class: 'viz-part' });
  const b = h('div', { class: 'viz-part' });
  const c = h('div', { class: 'viz-part' });
  replaceChildren(
    container,
    h('h3', { class: 'viz-part-title' }, '1. Context window: what fits on the desk'),
    a,
    h('h3', { class: 'viz-part-title' }, '2. KV cache: reuse instead of recompute'),
    b,
    h('h3', { class: 'viz-part-title' }, '3. How much memory does the cache need?'),
    h('p', { class: 'viz-intro' }, dataLabel('illustrative')),
    c,
  );
  const p1 = await mountContext(a, tk);
  const p2 = await mountKv(b, tk);
  mountMemory(c);
  return {
    destroy() {
      p1.destroy();
      p2.destroy();
    },
  };
}
