// The Code Playground widget: example picker, editor, Run / Stop / Reset /
// Format, console output and per-run metrics. Used by the Code Playground
// page and (from Milestone 3) inside lessons. Code is saved per example in
// LocalStorage.

import { h, replaceChildren } from './dom.js';
import { icon } from './icons.js';
import { dataLabel } from './components.js';
import { createEditor } from './code-editor.js';
import { consoleLine } from './console-view.js';
import { createSandbox } from '../playground/sandbox.js';
import { getState, update } from './storage.js';
import { requestCost, formatCost, ILLUSTRATIVE_PRICES } from '../engine/cost.js';
import { debounce } from './form.js';

/**
 * @param {HTMLElement} container
 * @param {{ examples: import('../playground/examples.js').Example[], scope: string, initialId?: string, onExampleChange?: (id: string) => void }} opts
 *   `scope` namespaces saved code, e.g. "playground" or "lesson:embeddings".
 */
export async function mountPlayground(container, { examples, scope, initialId, onExampleChange }) {
  let current = examples.find((e) => e.id === initialId) ?? examples[0];
  const key = (ex) => `${scope}:${ex.id}`;
  const saved = (ex) => getState().playground[key(ex)];

  const select = h(
    'select',
    { class: 'pg-select', attrs: { 'aria-label': 'Example' } },
    examples.map((e) => h('option', { value: e.id, selected: e === current }, e.title)),
  );
  const desc = h('p', { class: 'pg-desc' });
  const savedNote = h('span', { class: 'pg-saved muted', attrs: { 'aria-live': 'polite' } });
  const runBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, icon('run', { size: 16 }), 'Run');
  const stopBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', disabled: true }, 'Stop');
  const resetBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', title: 'Restore the original example code' }, icon('reset', { size: 16 }), 'Reset');
  const formatBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', title: 'Re-indent the code' }, icon('wand', { size: 16 }), 'Format');
  const clearBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('trash', { size: 14 }), 'Clear');
  const editorHost = h('div', { class: 'pg-editor' });
  const out = h('ol', { class: 'cv-list', attrs: { 'aria-label': 'Console output', 'aria-live': 'polite' } });
  const status = h('p', { class: 'pg-status', attrs: { role: 'status' } }, 'Ready. Press Run (or Ctrl/Cmd + Enter).');
  const metrics = h('div', { class: 'pg-metrics' });

  replaceChildren(
    container,
    h(
      'div',
      { class: 'pg' },
      h('div', { class: 'pg-toolbar' }, h('label', { class: 'pg-select-label' }, 'Example ', select), h('div', { class: 'pg-actions' }, runBtn, stopBtn, resetBtn, formatBtn)),
      desc,
      editorHost,
      savedNote,
      h(
        'div',
        { class: 'pg-console' },
        h('div', { class: 'pg-console-head' }, h('span', { class: 'pg-console-title' }, 'Console'), dataLabel('simulated'), clearBtn),
        status,
        out,
        metrics,
      ),
    ),
  );

  const sandbox = createSandbox({
    host: document.body,
    onEvent(e) {
      if (e.type === 'console') out.append(consoleLine(e.level, e.args));
      else if (e.type === 'error') {
        const where = e.error.where ? ` (line ${e.error.where.line})` : '';
        out.append(consoleLine('error', [{ t: 'string', v: `${e.error.unhandled ? 'Unhandled promise rejection — ' : ''}${e.error.name}: ${e.error.message}${where}` }]));
        if (e.error.where) editor.markErrorLine(e.error.where.line);
      }
      out.lastElementChild?.scrollIntoView({ block: 'nearest' });
    },
  });

  const editor = await createEditor(editorHost, {
    value: saved(current) ?? current.code,
    label: 'Code editor',
    onRun: () => run(),
    onEscape: () => runBtn.focus(),
    onChange: debounce((v) => {
      update((s) => {
        if (v === current.code) delete s.playground[key(current)];
        else s.playground[key(current)] = v;
      });
      savedNote.textContent = v === current.code ? '' : 'Your changes are saved in this browser.';
    }, 400),
  });

  function showExample() {
    desc.textContent = current.description;
    savedNote.textContent = saved(current) ? 'Your changes are saved in this browser.' : '';
  }
  showExample();

  async function run() {
    runBtn.disabled = true;
    stopBtn.disabled = false;
    editor.markErrorLine(null);
    replaceChildren(out);
    replaceChildren(metrics);
    status.textContent = 'Running…';
    const code = editor.getValue();
    let result;
    try {
      result = await sandbox.run(code);
    } catch (err) {
      result = { status: 'error' };
      out.append(consoleLine('error', [{ t: 'string', v: `The sandbox could not start: ${err.message}` }]));
    }
    runBtn.disabled = false;
    stopBtn.disabled = true;
    if (result.status === 'timeout') {
      const why =
        result.reason === 'max'
          ? `Your code was still running after ${sandbox.maxRunMs / 1000} seconds`
          : `Your code stopped responding for ${sandbox.idleTimeoutMs / 1000} seconds — possibly an infinite loop`;
      out.append(consoleLine('error', [{ t: 'string', v: `${why}. The sandbox was destroyed and a fresh one created.` }]));
      status.textContent = 'Stopped: time limit reached.';
    } else if (result.status === 'stopped') status.textContent = 'Stopped.';
    else status.textContent = result.status === 'done' ? 'Finished.' : 'Finished with an error.';
    if (out.childElementCount === 0 && result.status === 'done') out.append(h('li', { class: 'cv-line muted' }, '(no output — use console.log to print values)'));
    showMetrics(result);
  }

  function showMetrics(result) {
    const u = result.usage;
    if (!u) return;
    const cost = requestCost({ inputTokens: u.input_tokens, outputTokens: u.output_tokens, ...ILLUSTRATIVE_PRICES }).total;
    replaceChildren(
      metrics,
      h(
        'dl',
        { class: 'pg-metric-row' },
        [
          ['model calls', u.calls],
          ['input tokens', u.input_tokens],
          ['output tokens', u.output_tokens],
          ['model latency', `${u.latency_ms} ms`],
          ['cost', formatCost(cost)],
          ['run time', `${result.wallMs} ms`],
        ].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(v)))),
      ),
      h('p', { class: 'field-hint' }, 'Model calls, tokens and latency come from the Mock LLM (simulated). Cost uses illustrative prices ($1 / $4 per million input / output tokens). Run time is real.'),
    );
  }

  runBtn.addEventListener('click', run);
  stopBtn.addEventListener('click', () => sandbox.stop());
  clearBtn.addEventListener('click', () => {
    replaceChildren(out);
    replaceChildren(metrics);
  });
  formatBtn.addEventListener('click', () => editor.format());
  resetBtn.addEventListener('click', () => {
    editor.setValue(current.code);
    update((s) => delete s.playground[key(current)]);
    savedNote.textContent = '';
  });
  select.addEventListener('change', () => {
    current = examples.find((e) => e.id === select.value);
    editor.setValue(saved(current) ?? current.code);
    editor.markErrorLine(null);
    replaceChildren(out);
    replaceChildren(metrics);
    status.textContent = 'Ready.';
    showExample();
    onExampleChange?.(current.id);
  });

  sandbox.warmUp().catch(() => {});
  return { destroy: () => sandbox.destroy() };
}
