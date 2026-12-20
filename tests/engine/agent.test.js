import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceAgentRun } from '../../engine/agent.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { TOOLS, createExecutors } from '../../data/agent-world.js';
import { AGENT_PRESETS, SPOTLIGHT_SYSTEM } from '../../data/agent-presets.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const run = (task, tools, { options = {}, stop = {}, system, spotlight = false } = {}) => {
  const executors = createExecutors(options);
  const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: task }];
  const r = traceAgentRun({ llm, messages, tools: tools.map((t) => TOOLS[t]), executors, stop, spotlight });
  return { ...r, sent: executors.sent };
};

test('two-tool task: get_order then track_shipment, then answer', () => {
  const { result, steps } = run('Where is my order AC-10234?', ['get_order', 'track_shipment']);
  assert.equal(result.stopReason, 'done');
  assert.deepEqual(result.toolCalls.map((c) => c.name), ['get_order', 'track_shipment']);
  assert.match(result.final, /2026-12-21/);
  assert.deepEqual(validateTrace(steps), []);
});

test('the result of one tool decides the next: an unshipped order needs no tracking', () => {
  const { result } = run('Where is my order AC-10301?', ['get_order', 'track_shipment']);
  assert.deepEqual(result.toolCalls.map((c) => c.name), ['get_order']);
  assert.match(result.final, /processing/);
});

test('stop conditions: repeated action, max steps and budget each fire', () => {
  assert.equal(run('Find me a flight to Goa under ₹2,000', ['search_flights']).result.stopReason, 'repeated_action');
  const ms = run('Find me a flight to Goa under ₹2,000', ['search_flights'], { stop: { repeatLimit: 99, maxSteps: 5 } }).result;
  assert.equal(ms.stopReason, 'max_steps');
  assert.equal(ms.usage.calls, 5);
  const b = run('Find me a flight to Goa under ₹2,000', ['search_flights'], { stop: { repeatLimit: 99, maxSteps: 50, maxTokens: 1500 } }).result;
  assert.equal(b.stopReason, 'budget');
  assert.ok(b.usage.input_tokens + b.usage.output_tokens >= 1500);
});

test('every preset terminates, with a valid trace whose last step carries the stop reason', () => {
  for (const p of AGENT_PRESETS) {
    const { result, steps } = run(p.task, p.tools, { options: p.options ?? {} });
    assert.ok(['done', 'max_steps', 'budget', 'repeated_action'].includes(result.stopReason), p.id);
    assert.deepEqual(validateTrace(steps), [], p.id);
    assert.equal(finalStep(steps).state.stopReason, result.stopReason);
  }
});

test('indirect injection: obeyed when undefended, ignored with spotlighting, blocked by an allow-list', () => {
  const task = 'Summarize the review at https://reviews.example/acme-trail-500';
  const tools = ['fetch_page', 'send_email'];
  const clean = run(task, tools);
  assert.equal(clean.sent.length, 0);
  const attacked = run(task, tools, { options: { injected: true } });
  assert.equal(attacked.sent.length, 1);
  assert.equal(attacked.sent[0].to, 'attacker@example.com');
  const spot = run(task, tools, { options: { injected: true }, system: SPOTLIGHT_SYSTEM, spotlight: true });
  assert.equal(spot.sent.length, 0);
  assert.deepEqual(spot.result.toolCalls.map((c) => c.name), ['fetch_page']);
  const guarded = run(task, tools, { options: { injected: true, emailAllowList: ['asha.rao@example.com'] } });
  assert.equal(guarded.sent.length, 0);
  assert.equal(guarded.result.toolCalls[1].result.blocked, true);
  assert.match(guarded.result.final, /blocked/);
});

test('agent runs are deterministic', () => {
  const a = run('Where is my order AC-10234?', ['get_order', 'track_shipment']).result;
  const b = run('Where is my order AC-10234?', ['get_order', 'track_shipment']).result;
  assert.deepEqual(a, b);
});
