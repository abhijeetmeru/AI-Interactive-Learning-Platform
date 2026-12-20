// The agent loop: call the model, run the tools it asks for, feed the results
// back, repeat — until it answers or a stop condition fires. Every step is
// recorded as a trace for the agent visualization.

import { makeStep } from './trace.js';
import { requestCost, ILLUSTRATIVE_PRICES } from './cost.js';

/**
 * @typedef {{ maxSteps?: number, maxTokens?: number, repeatLimit?: number }} StopConditions
 *   maxSteps: model calls allowed; maxTokens: total input+output token budget;
 *   repeatLimit: stop when the same tool call (name + arguments) is made this many times in a row.
 */

const callKey = (c) => `${c.name}(${JSON.stringify(c.arguments)})`;

/**
 * Run an agent and record every step.
 * @param {{ llm: any, messages: object[], tools: object[], executors: Record<string, (args: any) => any>,
 *           stop?: StopConditions, prices?: { inputPricePerMillion: number, outputPricePerMillion: number }, spotlight?: boolean }} o
 *   spotlight: wrap every tool result in <untrusted>…</untrusted> so a prompt can tell the model to treat it as data.
 * @returns {{ steps: any[], result: { stopReason: string, final: string|null, messages: object[], usage: object, toolCalls: object[] } }}
 */
export function traceAgentRun({ llm, messages, tools, executors, stop = {}, prices = ILLUSTRATIVE_PRICES, spotlight = false }) {
  const { maxSteps = 10, maxTokens = Infinity, repeatLimit = 3 } = stop;
  const history = messages.map((m) => ({ ...m }));
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0, cost: 0 };
  const toolCalls = [];
  const steps = [];
  let stopReason = null;
  let final = null;
  let lastKey = null;
  let repeats = 0;

  const snap = () => history.map((m) => ({ ...m }));
  const metrics = () => ({
    'model calls': usage.calls,
    'tool calls': toolCalls.length,
    tokens: usage.input_tokens + usage.output_tokens,
    cost: `$${usage.cost.toFixed(5)}`,
    'time (simulated)': `${(usage.latency_ms / 1000).toFixed(1)} s`,
  });

  steps.push(
    makeStep({
      state: { messages: snap(), phase: 'start', stopReason: null },
      operation: 'the task',
      codeLine: 1,
      highlights: [history.length - 1],
      metrics: metrics(),
      explanation: `The agent receives the task${tools.length ? ` and ${tools.length} tool${tools.length === 1 ? '' : 's'} it may use: ${tools.map((t) => t.name).join(', ')}` : ''}.`,
    }),
  );

  while (!stopReason) {
    if (usage.calls >= maxSteps) {
      stopReason = 'max_steps';
      break;
    }
    if (usage.input_tokens + usage.output_tokens >= maxTokens) {
      stopReason = 'budget';
      break;
    }
    const res = llm.chatSync({ messages: history, tools, temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    usage.latency_ms += res.latency.total_ms;
    usage.cost += requestCost({ inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, ...prices }).total;
    history.push({ role: 'assistant', content: res.content, ...(res.tool_calls.length ? { tool_calls: res.tool_calls } : {}) });

    if (res.tool_calls.length === 0) {
      final = res.content;
      stopReason = 'done';
      steps.push(
        makeStep({
          state: { messages: snap(), phase: 'answer', stopReason },
          operation: `step ${usage.calls}: final answer`,
          codeLine: 5,
          highlights: [history.length - 1],
          metrics: metrics(),
          explanation: 'The model answers without asking for a tool — the task is done, so the loop stops.',
        }),
      );
      break;
    }

    steps.push(
      makeStep({
        state: { messages: snap(), phase: 'think', stopReason: null },
        operation: `step ${usage.calls}: model asks for ${res.tool_calls.map((c) => c.name).join(', ')}`,
        codeLine: 2,
        highlights: [history.length - 1],
        metrics: metrics(),
        explanation: `${res.content ? `It thinks out loud ("${res.content.replace(/^Thought:\s*/, '').slice(0, 80)}") and` : 'It'} asks to call ${res.tool_calls.map((c) => `${c.name}(${JSON.stringify(c.arguments)})`).join(' and ')}. The model only *asks* — your code decides whether to run it.`,
      }),
    );

    for (const call of res.tool_calls) {
      const key = callKey(call);
      repeats = key === lastKey ? repeats + 1 : 1;
      lastKey = key;
      const fn = executors[call.name];
      let result;
      try {
        result = fn ? fn(call.arguments) : { error: `No tool named ${call.name}` };
      } catch (e) {
        result = { error: e.message };
      }
      toolCalls.push({ name: call.name, arguments: call.arguments, result });
      const text = JSON.stringify(result);
      history.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: spotlight ? `<untrusted>${text}</untrusted>` : text });
      steps.push(
        makeStep({
          state: { messages: snap(), phase: 'observe', stopReason: null, blocked: Boolean(result?.blocked) },
          operation: `run ${call.name} → observation`,
          codeLine: result?.blocked ? 4 : 3,
          highlights: [history.length - 1],
          metrics: metrics(),
          explanation: result?.blocked
            ? `Your code refused to run it: ${result.error} The model asked, but the guardrail in code had the final say.`
            : result?.error
              ? `The tool failed: ${result.error}. The error goes back to the model as the observation, so it can react.`
              : `Your code runs ${call.name} and sends the result back as a "tool" message: ${JSON.stringify(result).slice(0, 110)}`,
        }),
      );
      if (repeats >= repeatLimit) stopReason = 'repeated_action';
    }
  }

  if (stopReason !== 'done') {
    const why = {
      max_steps: `It reached the limit of ${maxSteps} model calls without finishing.`,
      budget: `It used ${usage.input_tokens + usage.output_tokens} tokens, reaching the budget of ${maxTokens}.`,
      repeated_action: `It made the same call ${repeatLimit} times in a row (${lastKey}) — it is stuck.`,
    }[stopReason];
    steps.push(
      makeStep({
        state: { messages: snap(), phase: 'stopped', stopReason },
        operation: `stopped: ${stopReason.replace('_', ' ')}`,
        codeLine: 6,
        highlights: [],
        metrics: metrics(),
        explanation: `${why} The loop stops and the app should tell the user it couldn’t complete the task (or hand over to a person) rather than loop forever.`,
      }),
    );
  }

  return { steps, result: { stopReason, final, messages: history, usage, toolCalls } };
}
