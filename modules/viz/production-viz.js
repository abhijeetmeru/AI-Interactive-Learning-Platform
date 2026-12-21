// Module 19 visualizations: model routing, model fallbacks, semantic caching,
// token budgets, GPU vs API cost, batch inference, async job pipelines,
// provider rate limits, multi-tenant design, context window management and
// cost optimization.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { productionSetup } from '../../engine/production/setup.js';
import { traceRouting, ROUTING_CODE } from '../../engine/production/routing.js';
import { traceFallbacks, FALLBACK_CODE, STRATEGIES } from '../../engine/production/fallbacks.js';
import { traceSemanticCache, CACHE_CODE } from '../../engine/production/semantic-cache.js';
import { traceBudgets, BUDGET_CODE } from '../../engine/production/budgets.js';
import { traceGpuCost, GPU_CODE } from '../../engine/production/gpu-cost.js';
import { traceBatch, BATCH_CODE } from '../../engine/production/batch.js';
import { traceJobs, JOBS_CODE } from '../../engine/production/jobs.js';
import { traceRateLimits, RATE_CODE } from '../../engine/production/rate-limits.js';
import { traceTenancy, TENANCY_CODE } from '../../engine/production/tenancy.js';
import { traceContext, buildChat, CONTEXT_CODE } from '../../engine/production/context-window.js';
import { traceOptimization, OPT_CODE } from '../../engine/production/optimization.js';
import { renderRouting, renderFallbacks, renderSemanticCache, renderBudgets, renderGpuCost, renderBatch, renderJobs, renderRateLimits, renderTenancy, renderContext, renderOptimization } from '../../visualizations/production.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const numberInput = (label, value, { hint, step = 'any', min = 0 } = {}) => field(label, h('input', { type: 'number', value: String(value), step, min: String(min) }), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));
const PRICE_NOTE = 'Simulated traffic and quality; prices are the course\u2019s illustrative defaults (large model $1 / $4, small model $0.10 / $0.40 per million input / output tokens). Replace them with real prices before deciding anything.';

export function mountRoutingViz(container) {
  const strategy = select('Strategy', [['learned', 'Learned router'], ['rule', 'Keyword rule'], ['cascade', 'Cascade: small, check, large'], ['small', 'Always small'], ['large', 'Always large'], ['oracle', 'Perfect router (knows the answers)']], { value: 'learned' });
  const threshold = select('Router threshold', [['0.2', '0.2 (more to large)'], ['0.3', '0.3'], ['0.5', '0.5'], ['0.7', '0.7 (more to small)']], { value: '0.5', hint: 'Used by the learned router.' });
  const player = createPlayer({ title: 'Route each request to a model', render: renderRouting, codeLines: ROUTING_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceRouting({ strategy: strategy.input.value, threshold: Number(threshold.input.value) }).steps, { startAt: 'end' });
  on([strategy, threshold], update);
  shell(container, 'Acme\u2019s support traffic goes to a small or a large model. Step through the first test requests, then see accuracy and cost over 500 held-out requests.', [strategy, threshold], player.element, PRICE_NOTE);
  update();
  return { destroy: player.destroy };
}

export function mountFallbacksViz(container) {
  const strategy = select('Client strategy', Object.entries(STRATEGIES).map(([k, v]) => [k, v]), { value: 'breaker' });
  const player = createPlayer({ title: 'Half an hour with a failing provider', render: renderFallbacks, codeLines: FALLBACK_CODE, label: 'simulated', legend: ['attack', 'selected'] });
  const update = () => player.setTrace(traceFallbacks({ strategy: strategy.input.value }).steps, { startAt: 'end' });
  on([strategy], update);
  shell(container, 'Thirty minutes of traffic, 2 requests per second, against a primary provider with an outage and a slowdown and a healthy secondary. Change what the client does when a call fails.', [strategy], player.element, 'Simulated: the incidents, latencies and the secondary\u2019s price (30% more) are invented. Failed calls are not billed; answers are streamed, so a hang shows as no first token.');
  update();
  return { destroy: player.destroy };
}

export async function mountSemanticCacheViz(container) {
  loading(container);
  const { store } = await productionSetup();
  const threshold = select('Similarity threshold', [['0.8', '0.80'], ['0.9', '0.90'], ['0.95', '0.95'], ['0.99', '0.99']], { value: '0.9' });
  const personal = select('Questions with an order number', [['skip', 'skip the cache (personal)'], ['cache', 'cache them like any other']], { value: 'skip' });
  const player = createPlayer({ title: 'Questions through a semantic cache', render: renderSemanticCache, codeLines: CACHE_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceSemanticCache(store, { threshold: Number(threshold.input.value), skipPersonal: personal.input.value === 'skip' }).steps, { startAt: 'end' });
  on([threshold, personal], update);
  shell(container, 'The first questions of a simulated day. A question close enough to a cached one gets the cached answer at once; anything else goes to the model and is cached. Watch the near-misses: Pune and Mumbai, bike and battery.', [threshold, personal], player.element, 'Similarity is APPROXIMATE: each question\u2019s vector is the average of the real all-MiniLM-L6-v2 vectors of its content words that are in the course\u2019s vocabulary. A real sentence encoder scores differently; the trade-off has the same shape.');
  update();
  return { destroy: player.destroy };
}

export function mountBudgetsViz(container) {
  const policy = select('Per-user daily budget', [['none', 'none'], ['hard', 'hard limit (refuse)'], ['soft', 'soft: small model after 80%, refuse at 100%']], { value: 'hard' });
  const daily = select('Budget per user per day', [['60000', '60,000 tokens'], ['150000', '150,000 tokens'], ['300000', '300,000 tokens']], { value: '150000' });
  const cap = select('max_tokens per request', [['800', '800'], ['8192', 'no practical cap (8,192)']], { value: '800' });
  const player = createPlayer({ title: 'A day of traffic under token budgets', render: renderBudgets, codeLines: BUDGET_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceBudgets({ policy: policy.input.value, dailyTokens: Number(daily.input.value), maxTokens: Number(cap.input.value) }).steps, { startAt: 'end' });
  on([policy, daily, cap], update);
  shell(container, '20,000 requests from 3,000 customers over a day, with a few runaway answers, some pasted documents, and a script that sends 3,000 requests between 02:00 and 04:00.', [policy, daily, cap], player.element, PRICE_NOTE);
  update();
  return { destroy: player.destroy };
}

export function mountGpuCostViz(container) {
  const gpuHourly = numberInput('GPU price per hour ($)', 1.5, { hint: 'Illustrative. Enter a real quote.' });
  const ops = numberInput('People time per month ($)', 3000, { hint: 'On-call, upgrades, monitoring. Illustrative.' });
  const apiIn = numberInput('API input price ($ per million tokens)', 0.1);
  const apiOut = numberInput('API output price ($ per million tokens)', 0.4);
  const autoscale = select('GPU fleet', [['fixed', 'fixed size for the busiest hour'], ['auto', 'autoscaled hour by hour']], { value: 'fixed' });
  const player = createPlayer({ title: 'Monthly cost: API vs your own GPUs', render: renderGpuCost, codeLines: GPU_CODE, label: 'illustrative', legend: ['selected'] });
  const update = () =>
    player.setTrace(
      traceGpuCost({ gpuHourly: Number(gpuHourly.input.value) || 0, opsMonthly: Number(ops.input.value) || 0, apiInput: Number(apiIn.input.value) || 0, apiOutput: Number(apiOut.input.value) || 0, autoscale: autoscale.input.value === 'auto' }).steps,
      { startAt: 'end' },
    );
  on([gpuHourly, ops, apiIn, apiOut, autoscale], update);
  shell(container, 'The same traffic served by an API (pay per token) or by GPUs you rent by the hour (pay for capacity, busy or not). One GPU serves 45 requests per second of Acme\u2019s mix (Module 18\u2019s simulated server).', [gpuHourly, ops, apiIn, apiOut, autoscale], player.element, 'Every default is illustrative. The GPU capacity comes from a simulation of a 1-billion-parameter model on an illustrative GPU; a larger model needs far more GPU per request.');
  update();
  return { destroy: player.destroy };
}

export function mountBatchViz(container) {
  const player = createPlayer({ title: '10,000 reviews in one batch', render: renderBatch, codeLines: BATCH_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  player.setTrace(traceBatch().steps, { startAt: 'end' });
  shell(container, 'Classify 10,000 product reviews with a batch job: results arrive within the day at half the price, in any order, with a few failures to retry.', [], player.element, 'Simulated batch service shaped like the documented Message Batches and OpenAI Batch APIs (as read on 2026-12-21). Timings and error rates are invented; the 50% price is documented by both.');
  return { destroy: player.destroy };
}

export function mountJobsViz(container) {
  const workers = select('Workers', [['4', '4'], ['6', '6'], ['8', '8'], ['12', '12']], { value: '8' });
  const idem = select('Idempotency key on the email', [['on', 'on'], ['off', 'off']], { value: 'on' });
  const player = createPlayer({ title: 'Long jobs through a queue', render: renderJobs, codeLines: JOBS_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  const update = () => player.setTrace(traceJobs({ workers: Number(workers.input.value), idempotency: idem.input.value === 'on' }).steps, { startAt: 'end' });
  on([workers, idem], update);
  shell(container, 'About an hour of "write a warranty report" jobs (20 to 120 s each). Workers crash now and then and the provider sometimes fails; the queue retries, and a key stops duplicate emails.', [workers, idem], player.element, 'Simulated: job sizes, crash and error rates are invented and seeded.');
  update();
  return { destroy: player.destroy };
}

export function mountRateLimitsViz(container) {
  const player = createPlayer({ title: 'One burst, six clients', render: renderRateLimits, codeLines: RATE_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  player.setTrace(traceRateLimits().steps, { startAt: 'end' });
  shell(container, 'The same ten minutes of traffic and the same provider limits, replayed with six ways of handling "429 Too Many Requests".', [], player.element, 'Illustrative limits and traffic. The token-bucket rule (refill continuously, not every minute) is the one the Claude API documents.');
  return { destroy: player.destroy };
}

export function mountTenancyViz(container) {
  const player = createPlayer({ title: 'Three shops on one platform', render: renderTenancy, codeLines: TENANCY_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  player.setTrace(traceTenancy().steps, { startAt: 'end' });
  shell(container, 'Acme, Velo Verde and Ridgeline share one provider limit. Ridgeline starts a bulk import; compare how three scheduling policies protect everyone else, then check data isolation.', [], player.element, 'Simulated: all three shops, their traffic and documents are invented.');
  return { destroy: player.destroy };
}

export async function mountContextViz(container) {
  loading(container);
  const { count } = await productionSetup();
  const chat = buildChat(count);
  const strategy = select('Packing', [['budgeted', 'Budgeted: system, facts, pages, newest history'], ['everything', 'Everything'], ['trim-front', 'Everything, trimmed from the front'], ['last-n', 'Last 6 messages']], { value: 'budgeted' });
  const player = createPlayer({ title: 'A 30-turn chat in an 8,192-token window', render: renderContext, codeLines: CONTEXT_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceContext(chat, { strategy: strategy.input.value, count }).steps, { startAt: 'end' });
  on([strategy], update);
  shell(container, 'Each turn sends the system prompt, retrieved pages and the conversation so far, with 1,024 tokens kept free for the answer. Pick how the request is packed.', [strategy], player.element, 'Token counts are real (o200k tokenizer); the chat is invented.');
  update();
  return { destroy: player.destroy };
}

export function mountOptimizationViz(container) {
  const order = select('Order of the steps', [['default', 'batch, trim, concise, prompt cache, semantic cache, routing'], ['routing-first', 'routing, semantic cache, prompt cache, concise, trim, batch']], { value: 'default' });
  const player = createPlayer({ title: 'A day\u2019s bill, technique by technique', render: renderOptimization, codeLines: OPT_CODE, label: 'simulated', legend: ['selected'] });
  const update = () => player.setTrace(traceOptimization(order.input.value === 'default' ? undefined : ['routing', 'semantic', 'promptCache', 'concise', 'trim', 'batch']).steps, { startAt: 'end' });
  on([order], update);
  shell(container, 'Turn on the module\u2019s techniques one at a time on a simulated day of Acme traffic, and watch both the bill and accuracy.', [order], player.element, `${PRICE_NOTE} The cached-input price (10% of input) and the effect of shorter prompts are stated assumptions.`);
  update();
  return { destroy: player.destroy };
}
