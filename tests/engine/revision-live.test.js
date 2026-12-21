// Revision Mode scheduling and Live mode request/response mapping.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOX_DAYS, MAX_BOX, addDays, review, sessionQueue, deckStats, isCardRecord, localDay } from '../../engine/revision.js';
import { createDefaultState, migrate, normalizeState, CURRENT_VERSION } from '../../engine/store-core.js';
import { parseImport } from '../../engine/progress-io.js';
import { buildLiveRequest, parseLiveResponse, describeLiveError, redactHeaders, LIVE_PROVIDERS, LIVE_DEFAULT_MAX_TOKENS, LIVE_MAX_TOKENS_CAP, LiveRequestError } from '../../engine/live/providers.js';
import { sendLive } from '../../engine/live/client.js';
import { LIVE_PRESETS } from '../../data/live-presets.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { createRealTokenizer } from '../../engine/tokenizer/real.js';
import O200K from '../../assets/vendor/js-tiktoken/o200k_base.js';

// ---------- Revision scheduling ----------
test('addDays crosses months, years and leap days', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('review: knew moves up one box (capped), not yet goes back to box 1, due dates follow BOX_DAYS', () => {
  let c = review(undefined, true, '2026-12-21');
  assert.deepEqual(c, { box: 1, due: '2026-12-22' });
  const days = ['2026-12-22'];
  for (let b = 2; b <= MAX_BOX + 2; b++) {
    c = review(c, true, '2026-12-22');
    assert.equal(c.box, Math.min(b, MAX_BOX));
    assert.equal(c.due, addDays('2026-12-22', BOX_DAYS[c.box]));
    days.push(c.due);
  }
  assert.deepEqual(review(c, false, '2027-01-01'), { box: 1, due: '2027-01-02' });
  assert.deepEqual(review(undefined, false, '2026-12-21'), { box: 1, due: '2026-12-22' });
});

test('sessionQueue: due cards (oldest first), then new cards, never cards not yet due', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const recs = { a: { box: 2, due: '2026-12-25' }, b: { box: 3, due: '2026-12-20' }, c: { box: 1, due: '2026-12-21' }, d: { box: 9, due: 'bad' } };
  assert.deepEqual(sessionQueue(ids, recs, '2026-12-21'), ['b', 'c', 'd', 'e']);
  assert.deepEqual(sessionQueue(ids, recs, '2026-12-21', 2), ['b', 'c']);
  assert.deepEqual(sessionQueue(ids, recs, '2026-12-26'), ['b', 'c', 'a', 'd', 'e']);
});

test('deckStats counts new, due, learning and known cards', () => {
  const recs = { a: { box: 1, due: '2026-12-21' }, b: { box: 4, due: '2026-12-30' }, c: { box: 2, due: '2026-12-25' } };
  assert.deepEqual(deckStats(['a', 'b', 'c', 'd'], recs, '2026-12-21'), { total: 4, fresh: 1, due: 1, learning: 2, known: 1, boxes: { 1: 1, 2: 1, 3: 0, 4: 1, 5: 0 } });
});

test('a month of daily reviews of one card always known spaces the reviews out', () => {
  let rec;
  let day = '2026-12-01';
  const reviews = [];
  while (day < '2027-01-31') {
    if (!rec || rec.due <= day) {
      rec = review(rec, true, day);
      reviews.push(day);
    }
    day = addDays(day, 1);
  }
  // Box 1 → +1, 2 → +2, 3 → +4, 4 → +8, then +16 days.
  assert.deepEqual(reviews, ['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-08', '2026-12-16', '2027-01-01', '2027-01-17']);
});

// ---------- Store version 2 ----------
test('store v2: revision state defaults, migrates from v1 and sanitises bad records', () => {
  assert.equal(CURRENT_VERSION, 2);
  assert.deepEqual(createDefaultState().revision, { cards: {}, checklist: [] });
  const v1 = { version: 1, settings: { theme: 'dark' }, progress: { lessons: { bm25: { completedAt: 'x' } }, quizzes: {}, exercises: {}, projects: {} }, bookmarks: ['bm25'], recent: [], activityDays: [], playground: {} };
  const r = migrate(v1);
  assert.equal(r.status, 'migrated');
  assert.deepEqual(r.state.revision, { cards: {}, checklist: [] });
  assert.equal(r.state.settings.theme, 'dark');
  const s = normalizeState({ version: 2, revision: { cards: { ok: { box: 3, due: '2026-12-24', extra: 1 }, bad: { box: 7, due: '2026-12-24' }, worse: 'x' }, checklist: ['a', 'a', 5, 'b'] } });
  assert.deepEqual(s.revision, { cards: { ok: { box: 3, due: '2026-12-24' } }, checklist: ['a', 'b'] });
  assert.equal(isCardRecord({ box: 0, due: '2026-12-24' }), false);
});

test('a v1 export still imports, and revision data survives an export round trip', () => {
  const v1 = JSON.stringify({ format: 'ai-learn-export', data: { version: 1, progress: { lessons: {}, quizzes: {}, exercises: {}, projects: {} } } });
  const r = parseImport(v1);
  assert.equal(r.ok, true);
  assert.equal(r.migrated, true);
  const state = { ...createDefaultState(), revision: { cards: { 'term:bm25': { box: 2, due: '2026-12-23' } }, checklist: ['sec-audit'] } };
  const back = parseImport(JSON.stringify({ format: 'ai-learn-export', data: state }));
  assert.deepEqual(back.state.revision, state.revision);
  assert.equal(back.summary.revisionCards, 1);
});

// ---------- Live mode: requests ----------
const KEY = 'sk-test-0000-abcd';
const weather = LIVE_PRESETS.find((p) => p.id === 'weather').request;
const contact = LIVE_PRESETS.find((p) => p.id === 'contact').request;

test('Anthropic request: endpoint, headers, system, tools, JSON outputs, and dropped sampling parameters', () => {
  const r = buildLiveRequest('anthropic', { messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Hi' }], tools: weather.tools, temperature: 0.2, top_p: 0.9, seed: 3, response_format: contact.response_format }, { model: ' m1 ', apiKey: KEY });
  assert.equal(r.url, 'https://api.anthropic.com/v1/messages');
  assert.deepEqual(r.headers, { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' });
  assert.equal(r.body.model, 'm1');
  assert.equal(r.body.max_tokens, LIVE_DEFAULT_MAX_TOKENS);
  assert.equal(r.body.system, 'Be brief.');
  assert.deepEqual(r.body.messages, [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }]);
  assert.deepEqual(r.body.tools, [{ name: 'get_weather', description: 'Current weather for a city', input_schema: weather.tools[0].parameters }]);
  assert.deepEqual(r.body.output_config, { format: { type: 'json_schema', schema: contact.response_format.schema } });
  for (const p of ['temperature', 'top_p', 'top_k', 'seed']) assert.equal(p in r.body, false, p);
  assert.equal(r.notes.length, 3);
});

test('Anthropic request: a tool round trip becomes tool_use and grouped tool_result blocks', () => {
  const messages = [
    { role: 'user', content: 'Weather in Pune and Delhi?' },
    { role: 'assistant', content: null, tool_calls: [{ id: 't1', name: 'get_weather', arguments: { city: 'Pune' } }, { id: 't2', name: 'get_weather', arguments: { city: 'Delhi' } }] },
    { role: 'tool', tool_call_id: 't1', content: '{"temp_c":31}' },
    { role: 'tool', tool_call_id: 't2', content: '{"temp_c":35}' },
  ];
  const r = buildLiveRequest('anthropic', { messages }, { model: 'm', apiKey: KEY });
  assert.deepEqual(r.body.messages[1], { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'get_weather', input: { city: 'Pune' } }, { type: 'tool_use', id: 't2', name: 'get_weather', input: { city: 'Delhi' } }] });
  assert.deepEqual(r.body.messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"temp_c":31}' }, { type: 'tool_result', tool_use_id: 't2', content: '{"temp_c":35}' }] });
  assert.equal(r.body.messages.length, 3);
});

test('OpenAI request: endpoint, bearer key, tools, string arguments, tool messages and response formats', () => {
  const messages = [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Weather?' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', name: 'get_weather', arguments: { city: 'Pune' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'sunny' },
  ];
  const r = buildLiveRequest('openai', { messages, tools: weather.tools, temperature: 0, seed: 1, max_tokens: 50, response_format: { type: 'json_object' } }, { model: 'm', apiKey: KEY });
  assert.equal(r.url, 'https://api.openai.com/v1/chat/completions');
  assert.deepEqual(r.headers, { 'content-type': 'application/json', authorization: `Bearer ${KEY}` });
  assert.equal(r.body.max_completion_tokens, 50);
  assert.equal('max_tokens' in r.body, false);
  assert.deepEqual(r.body.messages[2], { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Pune"}' } }] });
  assert.deepEqual(r.body.messages[3], { role: 'tool', tool_call_id: 'c1', content: 'sunny' });
  assert.deepEqual(r.body.tools, [{ type: 'function', function: { name: 'get_weather', description: 'Current weather for a city', parameters: weather.tools[0].parameters } }]);
  assert.deepEqual(r.body.response_format, { type: 'json_object' });
  assert.equal(r.body.temperature, 0);
  assert.equal(r.body.seed, 1);
  const s = buildLiveRequest('openai', contact, { model: 'm', apiKey: KEY });
  assert.deepEqual(s.body.response_format, { type: 'json_schema', json_schema: { name: 'response', schema: contact.response_format.schema } });
});

test('Live requests refuse a missing model, key, messages or an oversized max_tokens', () => {
  const req = { messages: [{ role: 'user', content: 'Hi' }] };
  assert.throws(() => buildLiveRequest('anthropic', req, { model: '', apiKey: KEY }), (e) => e instanceof LiveRequestError && e.code === 'no_model');
  assert.throws(() => buildLiveRequest('openai', req, { model: 'm', apiKey: '  ' }), (e) => e.code === 'no_key');
  assert.throws(() => buildLiveRequest('openai', { messages: [] }, { model: 'm', apiKey: KEY }), (e) => e.code === 'invalid_request');
  assert.throws(() => buildLiveRequest('openai', { ...req, max_tokens: LIVE_MAX_TOKENS_CAP + 1 }, { model: 'm', apiKey: KEY }), /max_tokens/);
  assert.throws(() => buildLiveRequest('other', req, { model: 'm', apiKey: KEY }), /Unknown provider/);
});

test('redactHeaders never shows more than the last four characters of the key', () => {
  for (const p of Object.keys(LIVE_PROVIDERS)) {
    const shown = JSON.stringify(redactHeaders(buildLiveRequest(p, { messages: [{ role: 'user', content: 'x' }] }, { model: 'm', apiKey: KEY }).headers));
    assert.equal(shown.includes(KEY), false);
    assert.ok(shown.includes('abcd'));
  }
});

// ---------- Live mode: responses (fixtures in each provider's documented shape) ----------
test('Anthropic reply → course response: text, tool calls, mapped stop reasons, usage with cache tokens', () => {
  const text = parseLiveResponse('anthropic', { id: 'msg_1', model: 'm', content: [{ type: 'text', text: 'Hello' }, { type: 'text', text: ' there' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 5 } }, { totalMs: 812 });
  assert.equal(text.content, 'Hello there');
  assert.equal(text.finish_reason, 'stop');
  assert.deepEqual(text.usage, { input_tokens: 15, output_tokens: 3, total_tokens: 18 });
  assert.equal(text.latency.total_ms, 812);
  assert.equal(text.simulated, false);
  const tool = parseLiveResponse('anthropic', { content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'Pune' } }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } });
  assert.equal(tool.content, null);
  assert.deepEqual(tool.tool_calls, [{ id: 'toolu_1', name: 'get_weather', arguments: { city: 'Pune' } }]);
  assert.equal(tool.finish_reason, 'tool_calls');
  assert.equal(parseLiveResponse('anthropic', { content: [], stop_reason: 'max_tokens' }).finish_reason, 'length');
  const odd = parseLiveResponse('anthropic', { content: [], stop_reason: 'pause_turn' });
  assert.equal(odd.finish_reason, 'pause_turn');
  assert.equal(odd.provider_finish_reason, 'pause_turn');
});

test('OpenAI reply → course response: JSON-string arguments parsed, invalid ones kept, reasoning tokens', () => {
  const r = parseLiveResponse('openai', {
    id: 'chatcmpl-1',
    model: 'm',
    choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Pune"}' } }, { id: 'call_2', type: 'function', function: { name: 'x', arguments: '{oops' } }] } }],
    usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28, completion_tokens_details: { reasoning_tokens: 4 } },
  });
  assert.deepEqual(r.tool_calls, [{ id: 'call_1', name: 'get_weather', arguments: { city: 'Pune' } }, { id: 'call_2', name: 'x', arguments: { _unparsed: '{oops' } }]);
  assert.deepEqual(r.usage, { input_tokens: 20, output_tokens: 8, total_tokens: 28, reasoning_tokens: 4 });
  assert.equal(r.finish_reason, 'tool_calls');
  assert.equal(parseLiveResponse('openai', { choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'No.' } }] }).content, '(refused) No.');
});

test('describeLiveError explains the usual statuses, including Anthropic\u2019s organization CORS block', () => {
  assert.match(describeLiveError('anthropic', 401, { type: 'error', error: { type: 'authentication_error', message: 'CORS requests are not allowed for this Organization' } }).hint, /organization blocks browser requests/);
  assert.match(describeLiveError('openai', 401, { error: { message: 'Incorrect API key' } }).hint, /key was refused/);
  assert.match(describeLiveError('openai', 429, null).hint, /Rate limit/);
  assert.equal(describeLiveError('openai', 503, null).message, 'HTTP 503');
});

// ---------- Live mode: the client with a stub fetch ----------
test('sendLive posts the built request once and returns the parsed reply with the key hidden', async () => {
  const calls = [];
  let t = 1000;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    t += 640;
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'Mango.' }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 3 } }) };
  };
  const r = await sendLive('anthropic', { messages: [{ role: 'user', content: 'Name a fruit' }] }, { model: 'm', apiKey: KEY, fetchImpl, now: () => t });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(JSON.parse(calls[0].init.body).model, 'm');
  assert.equal(r.response.content, 'Mango.');
  assert.equal(r.response.latency.total_ms, 640);
  assert.equal(JSON.stringify(r.request).includes(KEY), false);
});

test('sendLive reports HTTP errors, network failures and timeouts without throwing', async () => {
  const err = await sendLive('openai', { messages: [{ role: 'user', content: 'x' }] }, { model: 'm', apiKey: KEY, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({ error: { message: 'model not found' } }) }) });
  assert.equal(err.ok, false);
  assert.equal(err.error.status, 404);
  assert.match(err.error.hint, /model id/);
  const net = await sendLive('openai', { messages: [{ role: 'user', content: 'x' }] }, { model: 'm', apiKey: KEY, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(net.error.type, 'network');
  const slow = await sendLive('openai', { messages: [{ role: 'user', content: 'x' }] }, {
    model: 'm',
    apiKey: KEY,
    timeoutMs: 20,
    fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
  });
  assert.equal(slow.error.type, 'timeout');
  const noKey = await sendLive('openai', { messages: [{ role: 'user', content: 'x' }] }, { model: 'm', apiKey: '', fetchImpl: async () => assert.fail('must not call') });
  assert.equal(noKey.error.type, 'no_key');
});

test('every Live preset is a valid Mock LLM request and builds for both providers', () => {
  const tk = createRealTokenizer(O200K);
  const llm = createMockLLM({ countTokens: (t) => tk.count(t), encode: (t) => tk.encode(t), decode: (ids) => tk.decode(ids) });
  const expectScenario = { fruit: 'name-a-fruit', puzzle: 'cot-puzzle', weather: 'weather', contact: 'extract-contact', 'system-rule': 'topic-guard' };
  for (const p of LIVE_PRESETS) {
    const res = llm.chatSync(p.request);
    assert.equal(res.scenario, expectScenario[p.id], p.id);
    for (const provider of Object.keys(LIVE_PROVIDERS)) assert.ok(buildLiveRequest(provider, p.request, { model: 'm', apiKey: KEY }).body);
  }
  assert.equal(llm.chatSync(LIVE_PRESETS.find((p) => p.id === 'weather').request).finish_reason, 'tool_calls');
});

test('the API key is never stored: Live mode code has no storage access', () => {
  for (const file of ['modules/pages/live.js', 'engine/live/providers.js', 'engine/live/client.js']) {
    const code = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie|storage\.js|history\.(push|replace)State/, file);
  }
});
