// Live mode: translate the course's chat request (the Mock LLM's shape) into
// a real provider's HTTP request, and the provider's reply back into the
// course's response shape, so the Live mode page can show both side by side.
// Pure: no network here (see ./client.js), so every mapping is tested with
// fixtures. Facts checked on 2026-12-21; the sources are in LIVE_SOURCES.
//
// Only providers whose official documentation says a browser may call the API
// directly are listed (both say: for development, with a limited key).

/** Output budget used when a Live request sets no max_tokens (keeps a mistake cheap). */
export const LIVE_DEFAULT_MAX_TOKENS = 512;
/** Largest max_tokens the page will send. */
export const LIVE_MAX_TOKENS_CAP = 4096;
/** Live calls allowed per page load, so a slip can't run up a bill. */
export const LIVE_CALLS_PER_TAB = 25;
/** A Live request is abandoned after this long. */
export const LIVE_TIMEOUT_MS = 60000;

export const LIVE_PROVIDERS = Object.freeze({
  anthropic: Object.freeze({
    id: 'anthropic',
    name: 'Anthropic: Claude API (Messages)',
    url: 'https://api.anthropic.com/v1/messages',
    apiVersion: '2026-10-21',
    keyLabel: 'Claude API key',
    modelsDoc: 'https://platform.claude.com/docs/en/models/overview',
    keysDoc: 'https://platform.claude.com/docs/en/manage-claude/api-keys',
    browserNote:
      'Anthropic accepts a request from a browser only with the `anthropic-dangerous-direct-browser-access: true` header, and some organization settings (such as legacy zero data retention or HIPAA readiness) still refuse it with a 401 error. Its documentation says to call the API from your own back end, and to use a key scoped to one workspace with no production data and a short expiry when you develop in a browser.',
  }),
  openai: Object.freeze({
    id: 'openai',
    name: 'OpenAI: Chat Completions',
    url: 'https://api.openai.com/v1/chat/completions',
    keyLabel: 'OpenAI API key',
    modelsDoc: 'https://developers.openai.com/api/docs/models',
    keysDoc: 'https://developers.openai.com/api/docs/quickstart',
    browserNote:
      "OpenAI's official JavaScript SDK keeps browser use switched off unless you set `dangerouslyAllowBrowser`, and its README calls that acceptable for development or debugging only, because anyone with access to the browser can read the key. Use a key with a spending limit.",
  }),
});

/** Where each fact above was read (shown on the Live mode page). */
export const LIVE_SOURCES = Object.freeze([
  { subject: 'Claude API: browser (CORS) requests', version: 'authentication guide', date: '2026-12-21', source: 'https://platform.claude.com/docs/en/manage-claude/authentication' },
  { subject: 'Claude API version 2026-10-21 (sampling parameters removed)', version: 'migration guide', date: '2026-12-21', source: 'https://platform.claude.com/docs/en/api/migration-2026-10-21' },
  { subject: 'Claude API tool use and JSON outputs (output_config.format)', version: 'tool use and structured outputs guides', date: '2026-12-21', source: 'https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview' },
  { subject: 'OpenAI JavaScript SDK: browser use (dangerouslyAllowBrowser)', version: 'openai-node README', date: '2026-12-21', source: 'https://github.com/openai/openai-node' },
  { subject: 'OpenAI Chat Completions request and response fields', version: 'openai-node 7.80.0 type definitions', date: '2026-12-21', source: 'https://github.com/openai/openai-node/blob/master/src/resources/chat/completions/completions.ts' },
]);

export class LiveRequestError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'LiveRequestError';
    this.code = code;
  }
}

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((p) => p?.type === 'text').map((p) => p.text).join('\n');
  return '';
};
const hasImages = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p?.type === 'image'));
const emptySchema = { type: 'object', properties: {} };

function checkCommon(params, { model, apiKey }) {
  if (!params || !Array.isArray(params.messages) || params.messages.length === 0) throw new LiveRequestError('invalid_request', 'The request needs at least one message.');
  if (typeof model !== 'string' || !model.trim()) throw new LiveRequestError('no_model', "Enter a model id from the provider's model list.");
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new LiveRequestError('no_key', 'Enter an API key (it stays in this tab only).');
  const max = params.max_tokens ?? LIVE_DEFAULT_MAX_TOKENS;
  if (!Number.isInteger(max) || max < 1 || max > LIVE_MAX_TOKENS_CAP) throw new LiveRequestError('invalid_request', `max_tokens must be a whole number from 1 to ${LIVE_MAX_TOKENS_CAP} in Live mode.`);
  return max;
}

/** Anthropic Messages API (API version 2026-10-21). */
function anthropicRequest(params, { model, apiKey }) {
  const maxTokens = checkCommon(params, { model, apiKey });
  const notes = [];
  const system = params.messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('\n\n');
  if (hasImages(params.messages)) notes.push('Image parts were left out: the course uses made-up image ids, not real image data.');
  const messages = [];
  const push = (role, blocks) => {
    const last = messages.at(-1);
    // Tool results that follow each other go back together in one user message.
    if (last && last.role === role && role === 'user' && blocks.every((b) => b.type === 'tool_result') && last.content.every((b) => b.type === 'tool_result')) last.content.push(...blocks);
    else messages.push({ role, content: blocks });
  };
  for (const m of params.messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: textOf(m.content) }]);
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (textOf(m.content)) blocks.push({ type: 'text', text: textOf(m.content) });
      for (const c of m.tool_calls ?? []) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.arguments ?? {} });
      push('assistant', blocks);
    } else {
      push('user', [{ type: 'text', text: textOf(m.content) }]);
    }
  }
  const body = { model: model.trim(), max_tokens: maxTokens, messages };
  if (system) body.system = system;
  if (params.tools?.length) body.tools = params.tools.map((t) => ({ name: t.name, ...(t.description ? { description: t.description } : {}), input_schema: t.parameters ?? emptySchema }));
  for (const p of ['temperature', 'top_p']) {
    if (params[p] !== undefined) notes.push(`\`${p}\` was not sent: API version 2026-10-21 rejects sampling parameters with a 400 error, so the model samples with its defaults.`);
  }
  if (params.seed !== undefined) notes.push('`seed` was not sent: the Messages API has no seed parameter.');
  const rf = params.response_format?.type;
  if (rf === 'json_schema') body.output_config = { format: { type: 'json_schema', schema: params.response_format.schema } };
  else if (rf === 'json_object') notes.push('`response_format: json_object` was not sent: the Messages API has no plain JSON mode. Use a json_schema format instead.');
  if (params.reasoning) notes.push('`reasoning` was not sent: extended thinking is configured differently on this API and is left out of Live mode.');
  const headers = {
    'content-type': 'application/json',
    'x-api-key': apiKey.trim(),
    'anthropic-version': LIVE_PROVIDERS.anthropic.apiVersion,
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  return { url: LIVE_PROVIDERS.anthropic.url, headers, body, notes };
}

/** OpenAI Chat Completions. */
function openaiRequest(params, { model, apiKey }) {
  const maxTokens = checkCommon(params, { model, apiKey });
  const notes = [];
  if (hasImages(params.messages)) notes.push('Image parts were left out: the course uses made-up image ids, not real image data.');
  const messages = params.messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.tool_call_id, content: textOf(m.content) };
    if (m.role === 'assistant') {
      const out = { role: 'assistant', content: textOf(m.content) || null };
      if (m.tool_calls?.length) out.tool_calls = m.tool_calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) } }));
      return out;
    }
    return { role: m.role, content: textOf(m.content) };
  });
  const body = { model: model.trim(), messages, max_completion_tokens: maxTokens };
  if (params.tools?.length) body.tools = params.tools.map((t) => ({ type: 'function', function: { name: t.name, ...(t.description ? { description: t.description } : {}), parameters: t.parameters ?? emptySchema } }));
  if (params.temperature !== undefined) body.temperature = params.temperature;
  if (params.top_p !== undefined) body.top_p = params.top_p;
  if (params.temperature !== undefined || params.top_p !== undefined) notes.push('Some models (reasoning models in particular) accept only their default sampling settings and reply with an error to `temperature` or `top_p`.');
  if (params.seed !== undefined) {
    body.seed = params.seed;
    notes.push('`seed` is deprecated and best effort only: the same seed does not guarantee the same answer.');
  }
  const rf = params.response_format?.type;
  if (rf === 'json_schema') body.response_format = { type: 'json_schema', json_schema: { name: 'response', schema: params.response_format.schema } };
  else if (rf === 'json_object') body.response_format = { type: 'json_object' };
  if (params.reasoning?.effort) {
    body.reasoning_effort = params.reasoning.effort;
    notes.push('`reasoning_effort` is accepted by reasoning models only; other models reply with an error.');
  }
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${apiKey.trim()}` };
  return { url: LIVE_PROVIDERS.openai.url, headers, body, notes };
}

/**
 * The HTTP request a Live call would send.
 * @param {'anthropic'|'openai'} provider
 * @param {object} params a course chat request (messages, tools?, max_tokens?, temperature?, top_p?, seed?, response_format?, reasoning?)
 * @param {{ model: string, apiKey: string }} o
 * @returns {{ url: string, headers: Record<string,string>, body: object, notes: string[] }}
 */
export function buildLiveRequest(provider, params, o) {
  if (provider === 'anthropic') return anthropicRequest(params, o);
  if (provider === 'openai') return openaiRequest(params, o);
  throw new LiveRequestError('unknown_provider', `Unknown provider "${provider}".`);
}

/** Headers safe to show on screen: the key is replaced by its last four characters. */
export function redactHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k === 'x-api-key') out[k] = `…${v.slice(-4)} (hidden)`;
    else if (k === 'authorization') out[k] = `Bearer …${v.slice(-4)} (hidden)`;
    else out[k] = v;
  }
  return out;
}

const ANTHROPIC_FINISH = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', tool_use: 'tool_calls', refusal: 'content_filter' };

/**
 * A provider's JSON reply → the course's response shape (as the Mock LLM returns it).
 * Unknown stop reasons pass through unchanged; the provider's own value is kept in `provider_finish_reason`.
 * @param {'anthropic'|'openai'} provider
 * @param {any} json
 * @param {{ totalMs?: number }} [timing]
 */
export function parseLiveResponse(provider, json, { totalMs = null } = {}) {
  if (provider === 'anthropic') {
    const blocks = Array.isArray(json?.content) ? json.content : [];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const tool_calls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, arguments: b.input ?? {} }));
    const u = json?.usage ?? {};
    const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    const output = u.output_tokens ?? 0;
    return {
      id: json?.id ?? null,
      model: json?.model ?? null,
      role: 'assistant',
      content: text || null,
      tool_calls,
      finish_reason: ANTHROPIC_FINISH[json?.stop_reason] ?? json?.stop_reason ?? null,
      provider_finish_reason: json?.stop_reason ?? null,
      usage: { input_tokens: input, output_tokens: output, total_tokens: input + output },
      latency: { total_ms: totalMs },
      provider,
      simulated: false,
    };
  }
  if (provider === 'openai') {
    const choice = json?.choices?.[0] ?? {};
    const msg = choice.message ?? {};
    const tool_calls = (msg.tool_calls ?? []).map((c) => {
      let args;
      try {
        args = JSON.parse(c.function?.arguments ?? '{}');
      } catch {
        // The model does not always produce valid JSON: keep the raw text so the learner sees it.
        args = { _unparsed: c.function?.arguments ?? '' };
      }
      return { id: c.id, name: c.function?.name ?? '', arguments: args };
    });
    const u = json?.usage ?? {};
    const usage = { input_tokens: u.prompt_tokens ?? 0, output_tokens: u.completion_tokens ?? 0, total_tokens: u.total_tokens ?? (u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0) };
    const reasoning = u.completion_tokens_details?.reasoning_tokens;
    if (reasoning) usage.reasoning_tokens = reasoning;
    return {
      id: json?.id ?? null,
      model: json?.model ?? null,
      role: 'assistant',
      content: msg.content ?? (msg.refusal ? `(refused) ${msg.refusal}` : null),
      tool_calls,
      finish_reason: choice.finish_reason ?? null,
      provider_finish_reason: choice.finish_reason ?? null,
      usage,
      latency: { total_ms: totalMs },
      provider,
      simulated: false,
    };
  }
  throw new LiveRequestError('unknown_provider', `Unknown provider "${provider}".`);
}

/** A readable error from an HTTP status and the provider's error body (if any). */
export function describeLiveError(provider, status, json) {
  const message = json?.error?.message ?? (typeof json?.error === 'string' ? json.error : null);
  const type = json?.error?.type ?? json?.error?.code ?? null;
  const hints = {
    401: provider === 'anthropic' && /CORS/i.test(message ?? '')
      ? 'Your organization blocks browser requests to the Claude API. No setting in this course can change that.'
      : 'The key was refused. Check that you copied the whole key and that it is still active.',
    403: 'The key is not allowed to use this model or endpoint.',
    404: 'The model id was not found. Copy an id from the provider\u2019s model list.',
    400: 'The provider rejected the request. Its message says which field.',
    429: 'Rate limit or quota reached. Wait a little, or check your plan and spending limit.',
  };
  const hint = hints[status] ?? (status >= 500 ? 'The provider had a problem. Try again later.' : null);
  return { status, type, message: message ?? `HTTP ${status}`, hint };
}
