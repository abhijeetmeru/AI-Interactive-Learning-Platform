// Live mode: send the same request to the course's Mock LLM and, if the
// learner switches Live mode on and gives their own key, to a real provider,
// and compare the two answers side by side.
//
// Off by default. The API key lives only in a variable of this module for the
// life of the tab: it is never written to storage, never exported, never put in
// the URL, and never sent anywhere but the provider's own API address.
// Lessons, exercises, projects and the Code Playground always use the Mock LLM.

import { h, replaceChildren } from '../dom.js';
import { icon } from '../icons.js';
import { pageHeader, dataLabel, asideBlock, badge } from '../components.js';
import { field } from '../form.js';
import { renderInline } from '../lesson/blocks.js';
import { referenceContext } from '../reference/terms.js';
import { LIVE_PROVIDERS, LIVE_SOURCES, LIVE_CALLS_PER_TAB, LIVE_DEFAULT_MAX_TOKENS, LIVE_MAX_TOKENS_CAP, buildLiveRequest, redactHeaders } from '../../engine/live/providers.js';
import { sendLive } from '../../engine/live/client.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { createRealTokenizer } from '../../engine/tokenizer/real.js';
import O200K from '../../assets/vendor/js-tiktoken/o200k_base.js';
import { LIVE_PRESETS } from '../../data/live-presets.js';
import { getEntry } from '../../data/curriculum.js';

// Tab-lifetime state (module scope: survives navigating away and back, gone on reload).
const session = { enabled: false, provider: 'anthropic', model: '', apiKey: '', calls: 0 };

let mock = null;
function mockLLM() {
  if (!mock) {
    const tk = createRealTokenizer(O200K);
    mock = createMockLLM({ countTokens: (t) => tk.count(t), encode: (t) => tk.encode(t), decode: (ids) => tk.decode(ids) });
  }
  return mock;
}

const pretty = (v) => JSON.stringify(v, null, 2);

function responseView(res, label) {
  return h(
    'div',
    { class: 'lv-response' },
    h('div', { class: 'lv-response-head' }, label),
    res.content != null ? h('pre', { class: 'lv-content', tabIndex: 0 }, res.content) : h('p', { class: 'muted' }, '(no text: the model asked for a tool)'),
    res.tool_calls?.length > 0 && h('div', { class: 'lv-tools' }, h('p', { class: 'lv-k' }, 'Tool calls'), h('pre', { class: 'lv-json', tabIndex: 0 }, pretty(res.tool_calls.map((c) => ({ name: c.name, arguments: c.arguments }))))),
    h(
      'dl',
      { class: 'lv-facts' },
      h('dt', {}, 'finish_reason'),
      h('dd', {}, res.finish_reason ?? '–', res.provider_finish_reason && res.provider_finish_reason !== res.finish_reason ? ` (provider: ${res.provider_finish_reason})` : ''),
      h('dt', {}, 'tokens in / out'),
      h('dd', {}, `${res.usage.input_tokens} / ${res.usage.output_tokens}${res.usage.reasoning_tokens ? ` (${res.usage.reasoning_tokens} reasoning)` : ''}`),
      h('dt', {}, 'time'),
      h('dd', {}, res.latency?.total_ms != null ? `${res.latency.total_ms} ms${res.simulated ? ' (simulated)' : ' (measured in this browser)'}` : '–'),
      h('dt', {}, 'model'),
      h('dd', {}, res.model ?? '–'),
    ),
  );
}

function errorView(err) {
  return h(
    'div',
    { class: 'lv-error', attrs: { role: 'alert' } },
    h('p', { class: 'field-error' }, icon('alert', { size: 16 }), err.status ? `HTTP ${err.status}: ${err.message}` : err.message),
    err.hint && h('p', { class: 'muted' }, err.hint),
  );
}

export function render() {
  const ctx = referenceContext();
  let preset = LIVE_PRESETS[0];

  // ---- Live mode switch and credentials ----
  const enable = h('input', { type: 'checkbox', id: 'lv-enable', checked: session.enabled });
  const providerSel = h('select', { class: 'pg-select' }, Object.values(LIVE_PROVIDERS).map((p) => h('option', { value: p.id, selected: p.id === session.provider }, p.name)));
  const modelIn = h('input', { type: 'text', value: session.model, attrs: { autocomplete: 'off', spellcheck: 'false', placeholder: 'a model id from the provider\u2019s list' } });
  const keyIn = h('input', { type: 'password', value: session.apiKey, attrs: { autocomplete: 'off', spellcheck: 'false', placeholder: 'kept in this tab only' } });
  const forget = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('trash', { size: 14 }), 'Forget the key');
  const providerNote = h('p', { class: 'field-hint' });
  const modelField = field('Model id', modelIn);
  const keyField = field('API key', keyIn, { hint: 'Never saved, never exported, never shown in full. Reloading the page forgets it.' });
  const callsLeft = h('p', { class: 'muted', attrs: { role: 'status', 'aria-live': 'polite' } });
  const settings = h('div', { class: 'lv-settings' }, field('Provider', providerSel).element, providerNote, modelField.element, keyField.element, forget);

  function syncSettings() {
    const p = LIVE_PROVIDERS[providerSel.value];
    settings.hidden = !enable.checked;
    replaceChildren(providerNote, renderInline(p.browserNote, ctx), ' ', h('a', { href: p.modelsDoc, target: '_blank', rel: 'noopener noreferrer' }, 'Model list'), ' · ', h('a', { href: p.keysDoc, target: '_blank', rel: 'noopener noreferrer' }, 'Getting a key'));
    keyField.element.querySelector('.field-label').textContent = p.keyLabel;
    callsLeft.textContent = enable.checked ? `Live calls left in this tab: ${LIVE_CALLS_PER_TAB - session.calls} of ${LIVE_CALLS_PER_TAB}.` : 'Live mode is off: Run sends the request to the Mock LLM only.';
  }
  enable.addEventListener('change', () => {
    session.enabled = enable.checked;
    if (!enable.checked) {
      session.apiKey = '';
      keyIn.value = '';
    }
    syncSettings();
    updatePreview();
  });
  providerSel.addEventListener('change', () => {
    session.provider = providerSel.value;
    syncSettings();
    updatePreview();
  });
  modelIn.addEventListener('input', () => {
    session.model = modelIn.value;
    updatePreview();
  });
  keyIn.addEventListener('input', () => {
    session.apiKey = keyIn.value;
    updatePreview();
  });
  forget.addEventListener('click', () => {
    session.apiKey = '';
    keyIn.value = '';
    keyIn.focus();
    updatePreview();
  });

  // ---- The request ----
  const presetSel = h('select', { class: 'pg-select' }, LIVE_PRESETS.map((p) => h('option', { value: p.id }, p.title)));
  const presetNote = h('p', { class: 'field-hint' });
  const requestIn = h('textarea', { class: 'lv-request', rows: 14, spellcheck: false, attrs: { 'aria-describedby': 'lv-request-hint' } });
  const requestHint = h('p', { class: 'field-hint', id: 'lv-request-hint' }, `The request in the course\u2019s format (the same shape as ai.chat in the Code Playground). Live mode sends at most ${LIVE_MAX_TOKENS_CAP} output tokens and ${LIVE_DEFAULT_MAX_TOKENS} if max_tokens is left out.`);
  const requestError = h('p', { class: 'field-error', attrs: { role: 'alert' }, hidden: true });
  const preview = h('pre', { class: 'lv-json lv-preview', tabIndex: 0 });
  const notes = h('ul', { class: 'lesson-list lv-notes' });

  function loadPreset(p) {
    preset = p;
    requestIn.value = pretty(p.request);
    replaceChildren(presetNote, p.note, ' Lesson: ', h('a', { href: `#/lesson/${p.lesson}` }, getEntry(p.lesson)?.title ?? p.lesson));
    updatePreview();
  }
  presetSel.addEventListener('change', () => loadPreset(LIVE_PRESETS.find((p) => p.id === presetSel.value)));

  function readRequest() {
    try {
      const req = JSON.parse(requestIn.value);
      if (!req || typeof req !== 'object' || !Array.isArray(req.messages)) throw new Error('The request needs a "messages" array.');
      requestError.hidden = true;
      return req;
    } catch (err) {
      requestError.hidden = false;
      requestError.textContent = `The request is not valid JSON: ${err.message}`;
      return null;
    }
  }
  function updatePreview() {
    const req = readRequest();
    if (!req) return;
    try {
      const hasKey = Boolean(session.apiKey.trim());
      const built = buildLiveRequest(providerSel.value, req, { model: session.model || '(model id)', apiKey: hasKey ? session.apiKey : 'placeholder' });
      const shown = redactHeaders(built.headers);
      if (!hasKey) for (const k of ['x-api-key', 'authorization']) if (k in shown) shown[k] = k === 'authorization' ? 'Bearer (your API key)' : '(your API key)';
      preview.textContent = `POST ${built.url}\n${Object.entries(shown).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${pretty(built.body)}`;
      replaceChildren(notes, built.notes.length ? built.notes.map((n) => h('li', {}, renderInline(n, ctx))) : h('li', {}, 'Every field of the request is sent as it is.'));
    } catch (err) {
      preview.textContent = err.message;
      replaceChildren(notes);
    }
  }
  requestIn.addEventListener('input', updatePreview);

  // ---- Running ----
  const runBtn = h('button', { type: 'button', class: 'btn btn-primary' }, icon('run', { size: 16 }), 'Run');
  const stopBtn = h('button', { type: 'button', class: 'btn btn-secondary', disabled: true }, 'Stop');
  const mockOut = h('div', { class: 'lv-col', attrs: { 'aria-live': 'polite' } }, h('p', { class: 'muted' }, 'Press Run to see the Mock LLM\u2019s answer.'));
  const liveOut = h('div', { class: 'lv-col', attrs: { 'aria-live': 'polite' } }, h('p', { class: 'muted' }, 'Switch Live mode on to compare with a real model.'));
  const rawLive = h('details', { class: 'lv-raw', hidden: true }, h('summary', {}, 'Raw provider reply (JSON)'), h('pre', { class: 'lv-json', tabIndex: 0 }));
  let controller = null;

  async function run() {
    const req = readRequest();
    if (!req) return;
    // The Mock LLM: always, instantly, offline.
    try {
      const res = mockLLM().chatSync({ ...req, max_tokens: req.max_tokens ?? LIVE_DEFAULT_MAX_TOKENS });
      replaceChildren(mockOut, responseView(res, h('span', {}, dataLabel('simulated'), ' Mock LLM')));
    } catch (err) {
      replaceChildren(mockOut, errorView({ status: null, message: err.message }));
    }
    if (!session.enabled) {
      replaceChildren(liveOut, h('p', { class: 'muted' }, 'Live mode is off. Switch it on above to send the same request to a real model with your own key.'));
      rawLive.hidden = true;
      return;
    }
    if (session.calls >= LIVE_CALLS_PER_TAB) {
      replaceChildren(liveOut, errorView({ status: null, message: `You have used all ${LIVE_CALLS_PER_TAB} live calls for this tab.`, hint: 'Reload the page to start again. The limit is here to keep a mistake cheap.' }));
      return;
    }
    if (!session.model.trim() || !session.apiKey.trim()) {
      modelField.setError(session.model.trim() ? null : 'Enter a model id.');
      keyField.setError(session.apiKey.trim() ? null : 'Enter your API key.');
      replaceChildren(liveOut, errorView({ status: null, message: 'Enter a model id and an API key first.' }));
      return;
    }
    modelField.setError(null);
    keyField.setError(null);
    session.calls += 1;
    syncSettings();
    controller = new AbortController();
    runBtn.disabled = true;
    stopBtn.disabled = false;
    replaceChildren(liveOut, h('p', { class: 'muted' }, 'Waiting for the provider\u2026'));
    const result = await sendLive(session.provider, req, { model: session.model, apiKey: session.apiKey, fetchImpl: (...a) => fetch(...a), signal: controller.signal });
    controller = null;
    runBtn.disabled = false;
    stopBtn.disabled = true;
    if (result.ok) {
      replaceChildren(liveOut, responseView(result.response, h('span', {}, dataLabel('live'), ` ${LIVE_PROVIDERS[session.provider].name}`)));
      rawLive.hidden = false;
      rawLive.querySelector('pre').textContent = pretty(result.raw);
    } else {
      replaceChildren(liveOut, errorView(result.error));
      rawLive.hidden = true;
    }
  }
  runBtn.addEventListener('click', run);
  stopBtn.addEventListener('click', () => controller?.abort());

  loadPreset(preset);
  syncSettings();

  return {
    title: 'Live mode',
    main: h(
      'div',
      { class: 'page page-wide' },
      pageHeader({
        eyebrow: 'Build & practice',
        title: 'Live mode',
        lead: 'Send the same request to the course\u2019s Mock LLM and to a real model, and compare the answers, tool calls, token counts and times. Off by default; everything else in the course keeps using the Mock LLM.',
        badges: [badge('Optional', { iconName: 'info' })],
      }),
      h(
        'aside',
        { class: 'callout callout-warning', attrs: { 'aria-label': 'Before you switch it on' } },
        h('p', { class: 'callout-title' }, icon('alert', { size: 16 }), 'Before you switch it on'),
        h(
          'ul',
          { class: 'lesson-list' },
          h('li', {}, 'Your prompt and your API key go straight from this browser to the provider you choose. The provider bills your account for every call.'),
          h('li', {}, 'Both providers say a key in a browser is for development only, because anyone with access to the browser can read it. Use a key with a spending limit (and, for the Claude API, one scoped to a workspace with no production data and a short expiry), and delete it when you are done.'),
          h('li', {}, 'The key is kept only in this tab\u2019s memory: never saved, never in exports, never in the address bar. Reloading the page or switching Live mode off forgets it.'),
          h('li', {}, 'Real answers vary from run to run and change when providers update their models. The lessons\u2019 numbers and checks always come from the Mock LLM.'),
        ),
      ),
      h('div', { class: 'lv-switch' }, enable, h('label', { htmlFor: 'lv-enable' }, 'Turn on Live mode for this tab'), callsLeft),
      settings,
      h('h2', { class: 'section-title' }, 'The request'),
      h('div', { class: 'lv-grid' }, h('div', {}, field('Example', presetSel).element, presetNote, h('label', { class: 'field-label', htmlFor: 'lv-req' }, 'Request (editable)'), Object.assign(requestIn, { id: 'lv-req' }), requestHint, requestError), h('div', {}, h('p', { class: 'field-label' }, 'What Live mode would send'), preview, h('p', { class: 'field-label' }, 'Translation notes'), notes)),
      h('div', { class: 'pg-actions lv-actions' }, runBtn, stopBtn),
      h('h2', { class: 'section-title' }, 'Answers'),
      h('div', { class: 'lv-compare' }, mockOut, liveOut),
      rawLive,
    ),
    aside: [
      asideBlock(
        'What differs between the two',
        h(
          'ul',
          { class: 'aside-bullets' },
          h('li', {}, 'Token counts: the Mock LLM counts with o200k_base; each provider counts with its own tokenizer and adds its own overhead (tools, formatting).'),
          h('li', {}, 'Tool-call arguments: an object in the course and in the Claude API, a JSON string in Chat Completions (parsed here).'),
          h('li', {}, 'Finish reasons are mapped to the course\u2019s names; the provider\u2019s own value is shown when it differs.'),
          h('li', {}, 'Times: simulated for the Mock LLM, measured in this browser (including the network) for the live call.'),
        ),
      ),
      asideBlock('Checked against', h('ul', { class: 'aside-links' }, LIVE_SOURCES.map((s) => h('li', {}, h('a', { href: s.source, target: '_blank', rel: 'noopener noreferrer' }, s.subject), h('span', { class: 'muted' }, ` (${s.version}, ${s.date})`))))),
    ],
  };
}
