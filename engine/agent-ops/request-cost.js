// Cost per request (Module 16): tokens × prices for every model call, plus
// what the tools cost, for one request; then the distribution over a day of
// traffic, the daily and monthly bill and the cost per resolved conversation.
// Prices are always supplied by the caller; the defaults are illustrative.

import { makeStep } from '../trace.js';
import { requestCost, ILLUSTRATIVE_PRICES } from '../cost.js';
import { simulateDay, baseRun } from './traffic.js';
import { percentile, mean } from './latency.js';
import { systemPrompt, toolDefs } from './support-agent.js';
import { TRAFFIC_MIX } from '../../data/agent-ops/support.js';

/** Illustrative per-call prices of the tools that cost money (dollars): the carrier\u2019s tracking API and the help search (embedding + vector query). */
export const ILLUSTRATIVE_TOOL_PRICES = Object.freeze({ track_shipment: 0.002, search_help: 0.0001 });
export { ILLUSTRATIVE_PRICES };

/** Cost of one run or one simulated request ({ calls | parts, toolCalls | tools }). */
export function costOf(req, prices = ILLUSTRATIVE_PRICES, toolPrices = ILLUSTRATIVE_TOOL_PRICES) {
  const calls = req.parts ? req.parts.filter((p) => p.kind === 'model') : req.calls;
  let model = 0;
  const perCall = calls.map((c) => {
    const x = requestCost({ inputTokens: c.input_tokens, outputTokens: c.output_tokens, inputPricePerMillion: prices.inputPricePerMillion, outputPricePerMillion: prices.outputPricePerMillion }).total;
    model += x;
    return { input_tokens: c.input_tokens, output_tokens: c.output_tokens, cost: x };
  });
  const toolNames = req.tools ?? req.toolCalls.map((t) => t.name);
  const tools = toolNames.reduce((s, n) => s + (toolPrices[n] ?? 0), 0);
  const input = calls.reduce((s, c) => s + c.input_tokens, 0);
  const output = calls.reduce((s, c) => s + c.output_tokens, 0);
  return { model, tools, total: model + tools, input_tokens: input, output_tokens: output, perCall, inputCost: (input * prices.inputPricePerMillion) / 1e6, outputCost: (output * prices.outputPricePerMillion) / 1e6 };
}

/** Day and month figures from a simulated day. */
export function costReport({ llm, version = 'v3', prices = ILLUSTRATIVE_PRICES, toolPrices = ILLUSTRATIVE_TOOL_PRICES, requests = 2000, seed = 'day-1', days = 30 }) {
  const day = simulateDay({ llm, version, requests, seed });
  const costs = day.requests.map((r) => costOf(r, prices, toolPrices));
  const totals = costs.map((c) => c.total);
  const sum = totals.reduce((s, x) => s + x, 0);
  const resolved = day.requests.filter((r) => r.resolved).length;
  const byType = {};
  day.requests.forEach((r, i) => {
    byType[r.type] ??= { n: 0, cost: 0 };
    byType[r.type].n += 1;
    byType[r.type].cost += totals[i];
  });
  return {
    version,
    requests: day.requests.length,
    mean: mean(totals),
    p50: percentile(totals, 50),
    p95: percentile(totals, 95),
    max: Math.max(...totals),
    daily: sum,
    monthly: sum * days,
    resolved,
    perResolved: sum / resolved,
    modelShare: costs.reduce((s, c) => s + c.model, 0) / sum,
    inputShare: costs.reduce((s, c) => s + c.inputCost, 0) / costs.reduce((s, c) => s + c.model, 0),
    toolShare: costs.reduce((s, c) => s + c.tools, 0) / sum,
    meanInputTokens: mean(costs.map((c) => c.input_tokens)),
    meanOutputTokens: mean(costs.map((c) => c.output_tokens)),
    byType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, { n: v.n, mean: v.cost / v.n, share: v.cost / sum }])),
  };
}

/** Cost of each request type's scripted run (no random retries). */
export function costByType({ llm, version = 'v3', prices = ILLUSTRATIVE_PRICES, toolPrices = ILLUSTRATIVE_TOOL_PRICES }) {
  return Object.keys(TRAFFIC_MIX).map((t) => {
    const { run } = baseRun(llm, t, version);
    const c = costOf(run, prices, toolPrices);
    return { type: t, modelCalls: run.usage.calls, input_tokens: c.input_tokens, output_tokens: c.output_tokens, cost: c.total };
  });
}

/** Tokens of the part every model call repeats: the system prompt and the tool definitions (with the Mock LLM's per-message overhead). */
export function sharedPrefixTokens(countTokens, version = 'v3', customer = 'cus-asha') {
  return 4 + countTokens(systemPrompt(version, customer)) + countTokens(JSON.stringify(toolDefs(version)));
}

export const COST_CODE = ['for each model call: input tokens × input price + output tokens × output price', 'add tool costs (carrier API, help search)', 'request cost = sum', 'day = sum over requests; month = day × 30', 'cost per resolved = day ÷ resolved conversations'];

export function traceCost({ llm, taskId = 't14', version = 'v3', prices = ILLUSTRATIVE_PRICES, toolPrices = ILLUSTRATIVE_TOOL_PRICES, requests = 2000, seed = 'day-1' }) {
  const { run } = baseRun(llm, taskId, version);
  const c = costOf(run, prices, toolPrices);
  const steps = [];
  let acc = 0;
  run.calls.forEach((call, i) => {
    acc += c.perCall[i].cost;
    const tools = run.toolCalls.filter((t) => t.turn === call.index);
    const tc = tools.reduce((s, t) => s + (toolPrices[t.name] ?? 0), 0);
    acc += tc;
    steps.push(
      makeStep({
        state: { rows: run.calls.slice(0, i + 1).map((x, j) => ({ label: `model call ${x.index}`, input: x.input_tokens, output: x.output_tokens, cost: c.perCall[j].cost, tools: run.toolCalls.filter((t) => t.turn === x.index).map((t) => ({ name: t.name, cost: toolPrices[t.name] ?? 0 })) })), total: acc, prices, toolPrices, taskId, message: run.message },
        operation: `model call ${call.index}: ${call.input_tokens} in, ${call.output_tokens} out${tools.length ? ` → ${tools.map((t) => t.name).join(', ')}` : ''}`,
        codeLine: tools.length ? 2 : 1,
        highlights: [i],
        metrics: { 'input tokens': call.input_tokens, 'output tokens': call.output_tokens, 'cost so far': `$${acc.toFixed(6)}` },
        explanation: `${i ? `The whole conversation is sent again, so input grew from ${run.calls[i - 1].input_tokens} to ${call.input_tokens} tokens. ` : 'The first call sends the system prompt, the tool definitions and the question. '}This call costs $${c.perCall[i].cost.toFixed(6)}${tc ? `, and ${tools.map((t) => t.name).join(' + ')} adds $${tc.toFixed(4)}` : ''}.`,
      }),
    );
  });
  const rep = costReport({ llm, version, prices, toolPrices, requests, seed });
  steps.push(
    makeStep({
      state: { rows: run.calls.map((x, j) => ({ label: `model call ${x.index}`, input: x.input_tokens, output: x.output_tokens, cost: c.perCall[j].cost, tools: run.toolCalls.filter((t) => t.turn === x.index).map((t) => ({ name: t.name, cost: toolPrices[t.name] ?? 0 })) })), total: c.total, final: true, report: rep, prices, toolPrices, taskId, message: run.message },
      operation: `this request $${c.total.toFixed(5)}; a day of ${rep.requests} requests $${rep.daily.toFixed(2)}`,
      codeLine: 5,
      metrics: { 'mean per request': `$${rep.mean.toFixed(5)}`, 'p95 per request': `$${rep.p95.toFixed(5)}`, day: `$${rep.daily.toFixed(2)}`, month: `$${rep.monthly.toFixed(2)}` },
      explanation: `Across ${rep.requests} simulated requests the mean is $${rep.mean.toFixed(5)} and the p95 $${rep.p95.toFixed(5)}. ${rep.resolved} conversations were resolved, so each resolved one cost $${rep.perResolved.toFixed(5)}.`,
    }),
  );
  return { steps, result: { request: c, report: rep } };
}
