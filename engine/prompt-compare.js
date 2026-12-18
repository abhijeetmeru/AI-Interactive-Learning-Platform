// Compare prompt variants side by side against the Mock LLM: what each
// request contains (in tokens), what comes back, what it costs, and whether
// it passes a check. Used by the prompt-comparison visualization and the
// Prompt Workbench project.

import { makeStep } from './trace.js';
import { requestCost, ILLUSTRATIVE_PRICES } from './cost.js';

/**
 * @param {{ llm: ReturnType<import('./mock-llm/index.js').createMockLLM>, countTokens: (s: string) => number,
 *           variants: { label: string, request: object }[], check?: (response: object, variant: object) => { pass: boolean, note: string },
 *           prices?: { inputPricePerMillion: number, outputPricePerMillion: number } }} o
 */
export function tracePromptComparison({ llm, countTokens, variants, check, prices = ILLUSTRATIVE_PRICES }) {
  if (variants.length < 1) throw new RangeError('Need at least one variant');
  const results = variants.map(() => null);
  const steps = [];
  const snapshot = (current, phase) => ({
    variants: variants.map((v, i) => ({
      label: v.label,
      messages: v.request.messages.map((m) => ({ role: m.role, content: m.content, tokens: countTokens(m.content ?? '') })),
      options: describeOptions(v.request),
      result: results[i],
    })),
    current,
    phase,
  });

  variants.forEach((v, i) => {
    steps.push(
      makeStep({
        state: snapshot(i, 'request'),
        operation: `${v.label}: build the request`,
        codeLine: 1,
        highlights: [i],
        metrics: { variant: v.label, messages: v.request.messages.length, 'prompt tokens (text only)': v.request.messages.reduce((s, m) => s + countTokens(m.content ?? ''), 0) },
        explanation: `${v.label} sends ${v.request.messages.length} message${v.request.messages.length === 1 ? '' : 's'}${describeOptions(v.request) ? ` with ${describeOptions(v.request)}` : ''}. Everything here is what the model sees — nothing else.`,
      }),
    );
    let response;
    let error = null;
    try {
      response = llm.chatSync(v.request);
    } catch (e) {
      error = e.message;
    }
    const cost = response ? requestCost({ inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens, ...prices }).total : 0;
    const verdict = response && check ? check(response, v) : null;
    results[i] = response
      ? { content: response.content, finish: response.finish_reason, usage: response.usage, latency: response.latency, cost, verdict, reasoning: response.reasoning_summary ?? null }
      : { error };
    steps.push(
      makeStep({
        state: snapshot(i, 'response'),
        operation: `${v.label}: the model answers`,
        codeLine: 2,
        highlights: [i],
        metrics: response
          ? { variant: v.label, 'input tokens': response.usage.input_tokens, 'output tokens': response.usage.output_tokens, latency: `${response.latency.total_ms} ms`, ...(verdict ? { check: verdict.pass ? 'pass ✓' : 'fail ✗' } : {}) }
          : { variant: v.label, error },
        explanation: response ? (verdict ? `${verdict.pass ? 'Passes' : 'Fails'} the check: ${verdict.note}` : 'The response came back.') : `The request failed: ${error}`,
      }),
    );
  });

  const passed = results.filter((r) => r?.verdict?.pass).length;
  steps.push(
    makeStep({
      state: snapshot(null, 'compare'),
      operation: 'compare',
      codeLine: 3,
      highlights: results.map((r, i) => (r?.verdict?.pass ? i : null)).filter((x) => x !== null),
      metrics: Object.fromEntries(results.map((r, i) => [variants[i].label, r?.usage ? `${r.usage.input_tokens + r.usage.output_tokens} tok · ${r.latency.total_ms} ms` : 'error'])),
      explanation: check ? `${passed} of ${variants.length} variants pass. Compare what each one cost in tokens and time against what it achieved.` : 'Compare the answers, token use and time.',
    }),
  );
  return { steps, results };
}

function describeOptions(req) {
  const parts = [];
  if (req.temperature !== undefined) parts.push(`temperature ${req.temperature}`);
  if (req.response_format && req.response_format.type !== 'text') parts.push(`response_format ${req.response_format.type}`);
  if (req.reasoning) parts.push(`reasoning effort ${req.reasoning.effort}`);
  if (req.max_tokens !== undefined) parts.push(`max_tokens ${req.max_tokens}`);
  return parts.join(', ');
}
