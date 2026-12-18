import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateJson, parseAndValidate, emptyFor } from '../../engine/json-schema.js';
import { createMockLLM, MockLLMError, REASONING_TOKENS } from '../../engine/mock-llm/index.js';
import { sentimentScore, parseFewShot, extractContact } from '../../engine/mock-llm/scenarios.js';
import { tracePromptComparison } from '../../engine/prompt-compare.js';
import { PROMPT_PRESETS, CONTACT_SCHEMA, BAKERY_SYSTEM, PEN_PUZZLE } from '../../data/prompt-presets.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const ask = (messages, opts = {}) => llm.chatSync({ messages, ...opts });

test('JSON schema validator: types, required, extra keys, enum, email, nested', () => {
  assert.deepEqual(validateJson({ name: 'A', email: 'a@b.co', phone: null }, CONTACT_SCHEMA), []);
  assert.match(validateJson({ name: 'A', email: 'nope', phone: null }, CONTACT_SCHEMA)[0], /email/);
  assert.match(validateJson({ name: 'A', email: 'a@b.co' }, CONTACT_SCHEMA)[0], /missing required property "phone"/);
  assert.match(validateJson({ name: 'A', email: 'a@b.co', phone: null, x: 1 }, CONTACT_SCHEMA)[0], /unexpected property "x"/);
  assert.match(validateJson(3.5, { type: 'integer' })[0], /expected integer/);
  assert.deepEqual(validateJson(3, { type: 'number' }), []);
  assert.match(validateJson('red', { enum: ['positive', 'negative'] })[0], /one of/);
  assert.match(validateJson({ items: [1, 'x'] }, { type: 'object', properties: { items: { type: 'array', items: { type: 'number' } } } })[0], /\$\.items\[1\]/);
  assert.equal(parseAndValidate('{bad', CONTACT_SCHEMA).ok, false);
  assert.deepEqual(emptyFor(CONTACT_SCHEMA), { name: null, email: '', phone: null });
});

test('system prompt rule: off-topic requests are refused, on-topic ones answered', () => {
  const sys = { role: 'system', content: BAKERY_SYSTEM };
  assert.match(ask([sys, { role: 'user', content: 'Write a poem about the sea' }]).content, /only help with questions about orders/);
  assert.match(ask([{ role: 'user', content: 'Write a poem about the sea' }]).content, /poem/);
  assert.match(ask([sys, { role: 'user', content: 'Where is my order?' }]).content, /order number/);
});

test('few-shot: copies the label format; zero-shot answers in a sentence', () => {
  assert.ok(sentimentScore('Love it, smooth and fast') > 0);
  assert.ok(sentimentScore('Broke, terrible, slow') < 0);
  const { examples, target } = parseFewShot([{ role: 'user', content: 'Review: great\nSentiment: POS\nReview: awful\nSentiment: NEG\nReview: so slow\nSentiment:' }]);
  assert.equal(examples.length, 2);
  assert.equal(target, 'so slow');
  assert.equal(ask([{ role: 'user', content: 'Review: great\nSentiment: POS\nReview: awful\nSentiment: NEG\nReview: so slow and late\nSentiment:' }]).content, 'NEG');
  assert.match(ask([{ role: 'user', content: 'Classify: Review: so slow and late' }]).content, /negative/);
});

test('chain of thought: ₹10 directly, ₹5 step by step, ₹5 with reasoning (and reasoning tokens billed)', () => {
  assert.equal(ask([{ role: 'user', content: PEN_PUZZLE }]).content, 'The pen costs ₹10.');
  assert.match(ask([{ role: 'user', content: `${PEN_PUZZLE} Think step by step.` }]).content, /The pen costs ₹5\.$/);
  const r = ask([{ role: 'user', content: PEN_PUZZLE }], { reasoning: { effort: 'high' } });
  assert.equal(r.content, 'The pen costs ₹5.');
  assert.equal(r.usage.reasoning_tokens, REASONING_TOKENS.high);
  assert.ok(r.usage.output_tokens > REASONING_TOKENS.high);
  assert.ok(r.latency.ttft_ms > ask([{ role: 'user', content: PEN_PUZZLE }]).latency.ttft_ms);
  assert.match(r.reasoning_summary, /x = 5/);
});

test('structured output: json_schema matches the schema, json_object does not, text is prose', () => {
  const msg = [{ role: 'user', content: 'Extract the contact details: my name is Asha Rao, email asha.rao@example.com, phone 98765 43210' }];
  assert.deepEqual(extractContact(msg[0].content), { name: 'Asha Rao', email: 'asha.rao@example.com', phone: '98765 43210' });
  assert.equal(parseAndValidate(ask(msg, { response_format: { type: 'json_schema', schema: CONTACT_SCHEMA } }).content, CONTACT_SCHEMA).ok, true);
  const loose = parseAndValidate(ask(msg, { response_format: { type: 'json_object' } }).content, CONTACT_SCHEMA);
  assert.equal(loose.ok, false);
  assert.ok(loose.value, 'JSON mode still returns parseable JSON');
  assert.equal(parseAndValidate(ask(msg).content, CONTACT_SCHEMA).ok, false);
  assert.throws(() => ask(msg, { response_format: { type: 'xml' } }), MockLLMError);
  assert.throws(() => ask(msg, { reasoning: { effort: 'max' } }), MockLLMError);
});

test('every prompt preset: valid trace, and the improved variant passes while the baseline fails', () => {
  for (const p of PROMPT_PRESETS) {
    const variants = p.variants(p.defaultUser);
    const { steps, results } = tracePromptComparison({ llm, countTokens: tk.count, variants, check: p.check });
    assert.deepEqual(validateTrace(steps), [], p.id);
    assert.equal(steps.length, variants.length * 2 + 1);
    assert.equal(results[0].verdict.pass, false, `${p.id}: baseline A should fail`);
    assert.equal(results.at(-1).verdict.pass, true, `${p.id}: last variant should pass`);
    assert.deepEqual(finalStep(steps).state.variants.map((v) => v.result.content), results.map((r) => r.content));
  }
});
