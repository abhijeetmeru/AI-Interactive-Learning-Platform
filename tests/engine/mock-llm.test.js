import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM, MockLLMError } from '../../engine/mock-llm/index.js';
import { DEFAULT_SCENARIOS } from '../../engine/mock-llm/scenarios.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const WEATHER_TOOL = { name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } };
const RATE_TOOL = { name: 'get_exchange_rate', description: 'Exchange rate', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } } };

/** A minimal agent loop with a hard step limit (the stop condition). */
async function runAgent(messages, tools, executors, maxSteps = 6) {
  for (let step = 1; step <= maxSteps; step++) {
    const res = await llm.chat({ messages, tools });
    messages.push(llm.toMessage(res));
    if (res.finish_reason !== 'tool_calls') return { res, steps: step };
    for (const call of res.tool_calls) messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(executors[call.name](call.arguments)) });
  }
  return { res: null, steps: maxSteps };
}

test('same request → identical response (deterministic)', async () => {
  const req = { messages: [{ role: 'user', content: 'Name a fruit' }], temperature: 1.3, seed: 5 };
  assert.deepEqual(await llm.chat(req), await llm.chat(req));
});

test('response has the documented shape and is marked simulated', async () => {
  const r = await llm.chat({ messages: [{ role: 'user', content: 'hello' }] });
  for (const k of ['id', 'model', 'role', 'content', 'tool_calls', 'finish_reason', 'usage', 'latency', 'simulated']) assert.ok(k in r, k);
  assert.equal(r.simulated, true);
  assert.equal(r.usage.total_tokens, r.usage.input_tokens + r.usage.output_tokens);
  assert.ok(r.latency.total_ms >= r.latency.ttft_ms);
});

test('weather: tool call, then an answer built from the tool result; the loop terminates', async () => {
  const messages = [{ role: 'user', content: 'What is the weather in Pune?' }];
  const { res, steps } = await runAgent(messages, [WEATHER_TOOL], { get_weather: ({ city }) => ({ city, temp_c: 31, condition: 'sunny' }) });
  assert.equal(steps, 2);
  assert.equal(res.content, 'It is 31°C and sunny in Pune right now.');
  assert.deepEqual(messages[1].tool_calls[0].arguments, { city: 'Pune' });
});

test('weather without a tool: says it has no live data (no invented weather)', async () => {
  const r = await llm.chat({ messages: [{ role: 'user', content: 'What is the weather in Pune?' }] });
  assert.equal(r.finish_reason, 'stop');
  assert.match(r.content, /don't have access/);
});

test('exchange rate: ReAct-style thought + action, then the converted amount', async () => {
  const messages = [{ role: 'user', content: 'How much is 100 USD in INR?' }];
  const { res } = await runAgent(messages, [RATE_TOOL], { get_exchange_rate: () => ({ rate: 84.1 }) });
  assert.match(messages[1].content, /^Thought:/);
  assert.match(res.content, /8,410 INR/);
});

test('every default-scenario agent demo terminates within the step limit', async () => {
  const prompts = ['What is the weather in Mumbai?', 'Convert 5 dollars to rupees', 'Name a fruit', 'hello', 'weather?'];
  for (const p of prompts) {
    const { res } = await runAgent([{ role: 'user', content: p }], [WEATHER_TOOL, RATE_TOOL], {
      get_weather: ({ city }) => ({ city, temp_c: 28, condition: 'cloudy' }),
      get_exchange_rate: () => ({ rate: 84.1 }),
    });
    assert.ok(res, `"${p}" finished`);
  }
});

test('grounded answer quotes the best sentence with its source id', async () => {
  const r = await llm.chat({
    messages: [{ role: 'user', content: 'Context:\n[faq-shipping] Bikes arrive in 5–8 business days.\n[faq-refunds] Refunds take 7 business days.\n\nQuestion: How long do refunds take?' }],
  });
  assert.equal(r.content, 'Refunds take 7 business days. [faq-refunds]');
});

test('max_tokens truncates and reports finish_reason "length"', async () => {
  const r = await llm.chat({ messages: [{ role: 'user', content: 'hello' }], max_tokens: 5 });
  assert.equal(r.finish_reason, 'length');
  assert.equal(r.usage.output_tokens, 5);
  assert.equal(tk.count(r.content), 5);
});

test('streaming yields the same text as chat()', async () => {
  const req = { messages: [{ role: 'user', content: 'hello' }] };
  let text = '';
  let done;
  for await (const e of llm.stream(req)) {
    if (e.type === 'delta') text += e.text;
    if (e.type === 'done') done = e.response;
  }
  assert.equal(text, (await llm.chat(req)).content);
  assert.equal(done.content, text);
});

test('invalid requests throw MockLLMError with a code', async () => {
  await assert.rejects(llm.chat({ messages: [] }), (e) => e instanceof MockLLMError && e.code === 'invalid_request');
  await assert.rejects(llm.chat({ messages: [{ role: 'robot', content: 'x' }] }), MockLLMError);
  await assert.rejects(llm.chat({ messages: [{ role: 'user', content: 'x' }, { role: 'tool', tool_call_id: 'nope', content: '1' }] }), /does not match/);
  await assert.rejects(llm.chat({ messages: [{ role: 'user', content: 'x' }], temperature: 3 }), MockLLMError);
});

test('exceeding the context window throws context_length_exceeded', async () => {
  const small = createMockLLM({ countTokens: tk.count, contextWindow: 20 });
  await assert.rejects(small.chat({ messages: [{ role: 'user', content: 'word '.repeat(50) }] }), (e) => e.code === 'context_length_exceeded');
});

test('scenario list ends with a catch-all', () => {
  assert.equal(DEFAULT_SCENARIOS.at(-1).match({}), true);
  assert.equal(new Set(DEFAULT_SCENARIOS.map((s) => s.id)).size, DEFAULT_SCENARIOS.length);
});

test('ask-acme scenario: matches only its own system prompt, quotes the first matching source with [n], declines otherwise', async () => {
  const { ASK_ACME_SYSTEM, DECLINE } = await import('../../engine/ask-acme.js');
  const { numberSources, sourcesBlock, verifyCitations } = await import('../../engine/citations.js');
  const { allPassages } = await import('../../data/acme/corpus.js');
  const chunk = (id) => { const p = allPassages().find((x) => x.id === id); return { ...p, text: `${p.heading}: ${p.text}` }; };
  const sources = numberSources([chunk('city-range'), chunk('city-tyres')]);
  const ask = (q, s = sources) => ({ messages: [{ role: 'system', content: ASK_ACME_SYSTEM }, { role: 'user', content: `${sourcesBlock(s)}\n\nQuestion: ${q}` }], temperature: 0 });
  const r = await llm.chat(ask('How far can the City 3 go in Boost mode?'));
  assert.equal(r.scenario, 'ask-acme');
  assert.match(r.content, /35 km in Boost\. \[1\]$/);
  assert.equal(verifyCitations(r.content, sources).ok, true, 'its quotes pass the citation check');
  assert.deepEqual(await llm.chat(ask('How far can the City 3 go in Boost mode?')), r, 'deterministic');
  assert.equal((await llm.chat(ask('Which bike lock brand do you recommend?'))).content, DECLINE);
  const other = await llm.chat({ messages: [{ role: 'system', content: 'You are a helpful assistant.' }, { role: 'user', content: `${sourcesBlock(sources)}\n\nQuestion: How far can the City 3 go?` }] });
  assert.notEqual(other.scenario, 'ask-acme');
});
