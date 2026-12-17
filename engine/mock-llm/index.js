// The Mock LLM: a scripted, deterministic stand-in for a chat model API.
// Same request/response shape as real chat APIs (messages in, an assistant
// message out, with optional tool calls, token usage and finish reason), so
// code written against it reads like real code — but every answer is
// reproducible and nothing leaves the browser. Always labelled SIMULATED.
//
// Real APIs differ in details (field names, tool-call argument encoding —
// e.g. OpenAI sends arguments as a JSON string, Anthropic as an object);
// here `arguments` is always a plain object.

import { DEFAULT_SCENARIOS } from './scenarios.js';
import { createRng, hashString } from '../random.js';

export const MOCK_MODEL = 'mock-llm-1';

/** Error with a machine-readable code, like real API errors. */
export class MockLLMError extends Error {
  /** @param {string} code @param {string} message @param {number} [status] */
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'MockLLMError';
    this.code = code;
    this.status = status;
  }
}

/** Tokens added per message for role markers (illustrative; real chat formats add a few tokens per message). */
export const PER_MESSAGE_OVERHEAD = 4;

/** Simulated timing model (illustrative): prefill cost per input token, then a cost per generated token. */
export const LATENCY_MODEL = Object.freeze({ baseMs: 250, perInputTokenMs: 0.05, perOutputTokenMs: 22, jitter: 0.1 });

const ROLES = new Set(['system', 'user', 'assistant', 'tool']);

function validateRequest({ messages, tools, max_tokens, temperature, top_p }) {
  if (!Array.isArray(messages) || messages.length === 0) throw new MockLLMError('invalid_request', '`messages` must be a non-empty array');
  const issuedIds = new Set();
  messages.forEach((m, i) => {
    if (!m || typeof m !== 'object') throw new MockLLMError('invalid_request', `messages[${i}] must be an object`);
    if (!ROLES.has(m.role)) throw new MockLLMError('invalid_request', `messages[${i}].role must be one of system, user, assistant, tool (got "${m.role}")`);
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) for (const c of m.tool_calls) issuedIds.add(c.id);
    if (m.role === 'tool') {
      if (!m.tool_call_id) throw new MockLLMError('invalid_request', `messages[${i}] is a tool result without a tool_call_id`);
      if (!issuedIds.has(m.tool_call_id))
        throw new MockLLMError('invalid_request', `messages[${i}].tool_call_id "${m.tool_call_id}" does not match any earlier assistant tool call`);
    }
    if (m.role !== 'assistant' && typeof m.content !== 'string') throw new MockLLMError('invalid_request', `messages[${i}].content must be a string`);
  });
  if (!Array.isArray(tools)) throw new MockLLMError('invalid_request', '`tools` must be an array');
  for (const t of tools) if (!t || typeof t.name !== 'string') throw new MockLLMError('invalid_request', 'every tool needs a string `name`');
  if (!Number.isInteger(max_tokens) || max_tokens < 1) throw new MockLLMError('invalid_request', '`max_tokens` must be a positive integer');
  if (!(temperature >= 0 && temperature <= 2)) throw new MockLLMError('invalid_request', '`temperature` must be between 0 and 2');
  if (!(top_p > 0 && top_p <= 1)) throw new MockLLMError('invalid_request', '`top_p` must be in (0, 1]');
}

/**
 * @param {{ countTokens: (text: string) => number, encode?: (t: string) => number[], decode?: (ids: number[]) => string,
 *           scenarios?: import('./scenarios.js').Scenario[], model?: string, contextWindow?: number }} deps
 *   `countTokens` is required (pass the real tokenizer's count). `encode`/`decode` enable exact
 *   max_tokens truncation and per-token streaming; without them, words are used.
 */
export function createMockLLM({ countTokens, encode, decode, scenarios = DEFAULT_SCENARIOS, model = MOCK_MODEL, contextWindow = 8192 } = {}) {
  if (typeof countTokens !== 'function') throw new TypeError('createMockLLM needs a countTokens function');
  let callCounter = 0;

  function countInput(messages, tools) {
    let n = 0;
    for (const m of messages) {
      n += PER_MESSAGE_OVERHEAD + countTokens(m.content ?? '');
      if (m.tool_calls) n += countTokens(JSON.stringify(m.tool_calls));
    }
    if (tools.length) n += countTokens(JSON.stringify(tools));
    return n;
  }

  /** Split text into output pieces (tokens if a tokenizer was given, else words). */
  function pieces(text) {
    if (encode && decode) return encode(text).map((id) => decode([id]));
    return text.match(/\s*\S+/g) ?? [];
  }

  function run(params) {
    const req = { tools: [], max_tokens: 512, temperature: 1, top_p: 1, seed: 0, ...params };
    validateRequest(req);
    const { messages, tools, max_tokens, temperature, top_p, seed } = req;

    const inputTokens = countInput(messages, tools);
    if (inputTokens + 1 > contextWindow) {
      throw new MockLLMError('context_length_exceeded', `This request has ${inputTokens} input tokens, more than the model's ${contextWindow}-token context window.`);
    }

    const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
    const toolCallNames = new Map();
    for (const m of messages) if (m.role === 'assistant' && m.tool_calls) for (const c of m.tool_calls) toolCallNames.set(c.id, c.name);
    const ctx = {
      messages,
      system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
      lastUser: lastUserIndex >= 0 ? messages[lastUserIndex].content : '',
      toolResults: messages.slice(lastUserIndex + 1).filter((m) => m.role === 'tool'),
      tools,
      temperature,
      topP: top_p,
      seed,
      hasTool: (name) => tools.some((t) => t.name === name),
      toolCallName: (id) => toolCallNames.get(id) ?? null,
    };
    const scenario = scenarios.find((s) => s.match(ctx));
    const reply = scenario.respond(ctx);

    // Deterministic ids derived from the conversation, not from a counter.
    const convoHash = hashString(JSON.stringify(messages) + JSON.stringify(tools) + seed + temperature + top_p);
    const toolCalls = (reply.tool_calls ?? []).map((c, i) => ({ id: `call_${convoHash.toString(36)}_${i + 1}`, name: c.name, arguments: c.arguments }));

    let content = reply.content ?? null;
    let outPieces = content ? pieces(content) : [];
    let finish = toolCalls.length ? 'tool_calls' : 'stop';
    let outputTokens = (content ? countTokens(content) : 0) + (toolCalls.length ? countTokens(JSON.stringify(toolCalls.map(({ name, arguments: a }) => ({ name, a })))) : 0);
    if (content && outputTokens > max_tokens) {
      outPieces = outPieces.slice(0, max_tokens);
      content = outPieces.join('');
      outputTokens = max_tokens;
      finish = 'length';
      toolCalls.length = 0;
    }

    const rng = createRng(convoHash);
    const jitter = 1 + (rng() * 2 - 1) * LATENCY_MODEL.jitter;
    const ttft = Math.round((LATENCY_MODEL.baseMs + inputTokens * LATENCY_MODEL.perInputTokenMs) * jitter);
    const total = Math.round(ttft + outputTokens * LATENCY_MODEL.perOutputTokenMs * jitter);

    callCounter += 1;
    const response = {
      id: `mock_${convoHash.toString(36)}`,
      model,
      role: 'assistant',
      content,
      tool_calls: toolCalls,
      finish_reason: finish,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: inputTokens + outputTokens },
      latency: { ttft_ms: ttft, total_ms: total },
      scenario: scenario.id,
      simulated: true,
    };
    return { response, outPieces };
  }

  return {
    model,
    contextWindow,
    /** Number of calls made with this instance (for demos of call counts). */
    get calls() {
      return callCounter;
    },
    /**
     * Send a chat request and get the full response.
     * @param {{ messages: object[], tools?: object[], max_tokens?: number, temperature?: number, top_p?: number, seed?: number }} params
     */
    async chat(params) {
      return run(params).response;
    },
    /** Same as chat() but synchronous — handy inside visualizations and tests. */
    chatSync(params) {
      return run(params).response;
    },
    /**
     * Stream the response as events: { type: 'delta', text } for each token, then
     * { type: 'tool_call', tool_call } for each tool call, then { type: 'done', response }.
     * @param {object} params same as chat()
     * @param {{ delay?: (ms: number) => Promise<void> }} [opts] pass a delay to simulate timing in real time
     */
    async *stream(params, { delay } = {}) {
      const { response, outPieces } = run(params);
      if (delay) await delay(response.latency.ttft_ms);
      const perToken = outPieces.length ? (response.latency.total_ms - response.latency.ttft_ms) / outPieces.length : 0;
      for (const text of outPieces) {
        yield { type: 'delta', text };
        if (delay) await delay(perToken);
      }
      for (const tool_call of response.tool_calls) yield { type: 'tool_call', tool_call };
      yield { type: 'done', response };
    },
    /** Build the assistant message to append to `messages` after a response. */
    toMessage(response) {
      return { role: 'assistant', content: response.content, ...(response.tool_calls.length ? { tool_calls: response.tool_calls } : {}) };
    },
  };
}
