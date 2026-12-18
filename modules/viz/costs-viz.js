// Cost visualization: (1) what one request costs and what that means per
// month; (2) a stream of requests sharing a cached prefix.
// Prices are entered by the learner; defaults are illustrative.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field, debounce } from '../form.js';
import { dataLabel } from '../components.js';
import { traceRequestCost, tracePromptCache, DEFAULT_ARRIVALS } from '../../engine/pricing.js';
import { renderRequestCost, renderPromptCache } from '../../visualizations/costs.js';

export const COST_CODE = ['const tokens = countTokens(request);', 'const inputCost = inputTokens * inputPrice / 1e6;', 'const outputCost = outputTokens * outputPrice / 1e6;', 'const perRequest = inputCost + outputCost;', 'const perMonth = perRequest * requestsPerDay * 30;'];
export const CACHE_CODE = ['const prefix = longSystemPrompt; // identical every time', 'if (cache.has(prefix) && !expired) pay(cachedPrice);', 'else { pay(fullPrice); cache.set(prefix); }', 'total = sum(costs);'];


const num = (f, { min = 0, max = Infinity, name, integer = false }) => {
  const v = Number(f.input.value);
  const bad = f.input.value === '' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v));
  f.setError(bad ? `${name}: enter ${integer ? 'a whole number' : 'a number'} from ${min} to ${max === Infinity ? 'any size' : max}.` : null);
  return bad ? null : v;
};

function mountPricing(el) {
  const f = {
    inTok: field('Input tokens per request', h('input', { type: 'number', value: '2000', min: '0' })),
    outTok: field('Output tokens per request', h('input', { type: 'number', value: '500', min: '0' })),
    inPrice: field('Input price ($ per million tokens)', h('input', { type: 'number', value: '1', min: '0', step: '0.01' }), { hint: 'Enter your provider’s real price.' }),
    outPrice: field('Output price ($ per million tokens)', h('input', { type: 'number', value: '4', min: '0', step: '0.01' })),
    perDay: field('Requests per day', h('input', { type: 'number', value: '10000', min: '0' })),
  };
  const player = createPlayer({ title: 'What does a request cost?', render: renderRequestCost, codeLines: COST_CODE, label: 'illustrative', legend: ['selected'] });
  function update() {
    const v = {
      inputTokens: num(f.inTok, { name: 'Input tokens', max: 10000000, integer: true }),
      outputTokens: num(f.outTok, { name: 'Output tokens', max: 10000000, integer: true }),
      inputPricePerMillion: num(f.inPrice, { name: 'Input price', max: 10000 }),
      outputPricePerMillion: num(f.outPrice, { name: 'Output price', max: 10000 }),
      requestsPerDay: num(f.perDay, { name: 'Requests per day', max: 1e9, integer: true }),
    };
    if (Object.values(v).some((x) => x === null)) return;
    player.setTrace(traceRequestCost(v).steps, { startAt: 'end' });
  }
  Object.values(f).forEach((x) => x.input.addEventListener('input', debounce(update, 150)));
  replaceChildren(el, h('div', { class: 'viz-controls' }, Object.values(f).map((x) => x.element)), player.element);
  update();
  return player;
}

function mountCache(el) {
  const f = {
    prefix: field('Shared prefix (tokens)', h('input', { type: 'number', value: '3000', min: '1' }), { hint: 'E.g. a product manual sent with every question.' }),
    other: field('Question tokens', h('input', { type: 'number', value: '50', min: '0' })),
    out: field('Answer tokens', h('input', { type: 'number', value: '200', min: '0' })),
    ttl: field('Cache lifetime (seconds)', h('input', { type: 'number', value: '300', min: '1' }), { hint: 'Provider-specific; often a few minutes.' }),
    price: field('Input price ($/M)', h('input', { type: 'number', value: '1', min: '0', step: '0.01' })),
    cached: field('Cached input price ($/M)', h('input', { type: 'number', value: '0.1', min: '0', step: '0.01' }), { hint: 'Your provider’s discounted price for cache reads.' }),
    outPrice: field('Output price ($/M)', h('input', { type: 'number', value: '4', min: '0', step: '0.01' })),
    arrivals: field('Request times (seconds)', h('input', { type: 'text', value: DEFAULT_ARRIVALS.join(', ') }), { hint: 'Comma-separated, increasing.' }),
  };
  const player = createPlayer({ title: 'Prompt caching over a stream of requests', render: renderPromptCache, codeLines: CACHE_CODE, label: 'illustrative', legend: ['relevant', 'attack'] });
  function update() {
    const p = num(f.prefix, { name: 'Prefix', min: 1, max: 1e7, integer: true });
    const o = num(f.other, { name: 'Question tokens', max: 1e7, integer: true });
    const out = num(f.out, { name: 'Answer tokens', max: 1e7, integer: true });
    const ttl = num(f.ttl, { name: 'Lifetime', min: 1, max: 86400 });
    const price = num(f.price, { name: 'Input price', max: 10000 });
    const cached = num(f.cached, { name: 'Cached price', max: 10000 });
    const outPrice = num(f.outPrice, { name: 'Output price', max: 10000 });
    const times = f.arrivals.input.value.split(',').map((x) => Number(x.trim()));
    const timesBad = times.length < 1 || times.length > 30 || times.some((t, i) => !Number.isFinite(t) || t < 0 || (i && t < times[i - 1]));
    f.arrivals.setError(timesBad ? 'Enter 1–30 increasing times, e.g. 0, 40, 95.' : null);
    if ([p, o, out, ttl, price, cached, outPrice].some((x) => x === null) || timesBad) return;
    const requests = times.map((at) => ({ at, prefixId: 'manual', prefixTokens: p, otherTokens: o, outputTokens: out }));
    player.setTrace(tracePromptCache({ requests, ttlSeconds: ttl, prices: { input: price, cachedInput: cached, output: outPrice } }).steps, { startAt: 'end' });
  }
  Object.values(f).forEach((x) => x.input.addEventListener('input', debounce(update, 200)));
  replaceChildren(el, h('div', { class: 'viz-controls' }, Object.values(f).map((x) => x.element)), player.element);
  update();
  return player;
}

export function mountCostsViz(container, options = {}) {
  const a = h('div', { class: 'viz-part' });
  const b = h('div', { class: 'viz-part' });
  const parts = [
    [h('h3', { class: 'viz-part-title' }, '1. Cost of one request — and of a month'), a],
    [h('h3', { class: 'viz-part-title' }, '2. Prompt caching: reuse a long, repeated beginning'), b],
  ];
  replaceChildren(
    container,
    h('p', { class: 'viz-intro' }, 'Type your provider’s real prices; the defaults are illustrative round numbers. ', dataLabel('illustrative')),
    ...(options.part === 'cache' ? [parts[1], parts[0]] : parts).flat(),
  );
  const p1 = mountPricing(a);
  const p2 = mountCache(b);
  return {
    destroy() {
      p1.destroy();
      p2.destroy();
    },
  };
}
