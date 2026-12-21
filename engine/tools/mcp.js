// A small, in-memory implementation of the Model Context Protocol (MCP),
// following the 2026-07-28 specification for the parts the course uses:
// JSON-RPC 2.0 messages, per-request `_meta` (no initialize handshake),
// `server/discover`, `tools/list` and `tools/call`, protocol errors versus
// tool execution errors (`isError`), stdio framing and the Streamable HTTP
// header checks. A host creates one client per server, prefixes tool names
// so two servers can both have a `search` tool, asks for consent before a
// call, and routes the model's calls. Everything is synchronous and
// deterministic so it runs in Node, in the sandbox and in visualizations.
//
// Not covered: resources, prompts, elicitation, subscriptions, pagination,
// cancellation, authorization (OAuth) and the extensions.

import { validateJson } from '../json-schema.js';
import { makeStep } from '../trace.js';

export const PROTOCOL_VERSION = '2026-07-28';
const M = 'io.modelcontextprotocol/';

/** JSON-RPC and MCP error codes used here. */
export const ERROR_CODES = Object.freeze({
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  HEADER_MISMATCH: -32020,
  UNSUPPORTED_VERSION: -32022,
});
export const ERROR_NAMES = Object.freeze({ '-32600': 'Invalid Request', '-32601': 'Method not found', '-32602': 'Invalid params', '-32020': 'HeaderMismatch', '-32022': 'UnsupportedProtocolVersion' });

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** The `_meta` every client request carries (protocol version and capabilities are required). */
export function requestMeta({ name = 'acme-desk', version = '1.0.0', capabilities = {}, protocolVersion = PROTOCOL_VERSION } = {}) {
  return { [`${M}protocolVersion`]: protocolVersion, [`${M}clientInfo`]: { name, version }, [`${M}clientCapabilities`]: clone(capabilities) };
}

/** A JSON-RPC request with MCP's per-request metadata. */
export function makeRequest(id, method, params = {}, meta = {}) {
  return { jsonrpc: '2.0', id, method, params: { ...clone(params), _meta: requestMeta(meta) } };
}

const errorResponse = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
const resultResponse = (id, result) => ({ jsonrpc: '2.0', id, result });

/**
 * Create an MCP server.
 * @param {{ name: string, version: string, instructions?: string, supportedVersions?: string[],
 *           tools: { name: string, title?: string, description: string, inputSchema: object, annotations?: object,
 *                    handler: (args: object) => any }[] }} o
 *   A handler returns a string or a JSON value; throwing an Error becomes a tool execution error.
 */
export function createMcpServer({ name, version, instructions = '', tools = [], supportedVersions = [PROTOCOL_VERSION] }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const serverInfo = { name, version };
  const meta = () => ({ [`${M}serverInfo`]: { ...serverInfo } });
  const definitions = () => tools.map(({ handler, ...def }) => clone(def));
  const calls = [];

  function callTool(id, params) {
    const tool = byName.get(params?.name);
    if (!tool) return errorResponse(id, ERROR_CODES.INVALID_PARAMS, `Unknown tool: ${params?.name}`);
    const args = params.arguments ?? {};
    const problems = validateJson(args, tool.inputSchema, 'arguments');
    const fail = (text) => resultResponse(id, { resultType: 'complete', content: [{ type: 'text', text }], isError: true, _meta: meta() });
    if (problems.length) return fail(`Invalid arguments: ${problems.join('; ')}`);
    let out;
    try {
      out = tool.handler(clone(args));
    } catch (e) {
      return fail(e.message);
    }
    calls.push({ tool: tool.name, arguments: clone(args) });
    const structured = out !== null && typeof out === 'object';
    return resultResponse(id, { resultType: 'complete', content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out) }], ...(structured ? { structuredContent: clone(out) } : {}), isError: false, _meta: meta() });
  }

  /** Handle one JSON-RPC message. Returns the response, or null for a notification. */
  function handle(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return errorResponse(msg?.id ?? null, ERROR_CODES.INVALID_REQUEST, 'Invalid Request');
    if (!('id' in msg)) return null;
    const { id } = msg;
    if (id === null || !['string', 'number'].includes(typeof id)) return errorResponse(null, ERROR_CODES.INVALID_REQUEST, 'Invalid Request: the id must be a string or an integer, not null');
    const m = msg.params?._meta ?? {};
    const pv = m[`${M}protocolVersion`];
    const caps = m[`${M}clientCapabilities`];
    if (typeof pv !== 'string' || caps === null || typeof caps !== 'object') {
      const missing = [typeof pv !== 'string' && `${M}protocolVersion`, (caps === null || typeof caps !== 'object') && `${M}clientCapabilities`].filter(Boolean);
      return errorResponse(id, ERROR_CODES.INVALID_PARAMS, `Missing required _meta field ${missing.join(' and ')}`);
    }
    if (!supportedVersions.includes(pv)) return errorResponse(id, ERROR_CODES.UNSUPPORTED_VERSION, `Unsupported protocol version: ${pv}`, { supported: [...supportedVersions] });
    switch (msg.method) {
      case 'server/discover':
        return resultResponse(id, { resultType: 'complete', supportedVersions: [...supportedVersions], capabilities: { tools: { listChanged: false } }, ...(instructions ? { instructions } : {}), ttlMs: 3600000, cacheScope: 'public', _meta: meta() });
      case 'tools/list':
        return resultResponse(id, { resultType: 'complete', tools: definitions(), ttlMs: 300000, cacheScope: 'public', _meta: meta() });
      case 'tools/call':
        return callTool(id, msg.params);
      default:
        return errorResponse(id, ERROR_CODES.METHOD_NOT_FOUND, `Method not found: ${msg.method}`);
    }
  }
  return { handle, definitions, serverInfo, calls };
}

// ---------- transports ----------

/** stdio framing: one JSON-RPC message per line, no embedded newlines. */
export const frameStdio = (msg) => `${JSON.stringify(msg)}\n`;

/** Split what a server wrote to stdout into messages; a line that is not JSON is reported, not thrown. */
export function parseStdio(text) {
  return text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((line) => {
      try {
        return { ok: true, message: JSON.parse(line) };
      } catch {
        return { ok: false, line };
      }
    });
}

/** The HTTP headers a Streamable HTTP client sends with a request (mirrors of body fields). */
export function httpHeaders(msg, { origin } = {}) {
  const h = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': msg.params?._meta?.[`${M}protocolVersion`], 'Mcp-Method': msg.method };
  if (['tools/call', 'prompts/get'].includes(msg.method)) h['Mcp-Name'] = msg.params?.name;
  if (msg.method === 'resources/read') h['Mcp-Name'] = msg.params?.uri;
  if (origin) h.Origin = origin;
  return h;
}

const header = (headers, name) => {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : headers[key];
};

/**
 * The checks a Streamable HTTP server makes before it reads the body: Origin (DNS rebinding) and
 * header–body agreement. Returns { status, response? } — status 200 means "go on and handle it".
 */
export function checkHttpRequest({ headers, body }, { allowedOrigins = ['http://localhost:3000'] } = {}) {
  const origin = header(headers, 'Origin');
  if (origin !== undefined && !allowedOrigins.includes(origin)) return { status: 403, response: errorResponse(null, ERROR_CODES.INVALID_REQUEST, `Forbidden: Origin ${origin} is not allowed`) };
  const mismatch = (text) => ({ status: 400, response: errorResponse(body?.id ?? null, ERROR_CODES.HEADER_MISMATCH, `Header mismatch: ${text}`) });
  const want = { 'MCP-Protocol-Version': body?.params?._meta?.[`${M}protocolVersion`], 'Mcp-Method': body?.method };
  if (['tools/call', 'prompts/get'].includes(body?.method)) want['Mcp-Name'] = body?.params?.name;
  for (const [name, value] of Object.entries(want)) {
    const got = header(headers, name);
    if (got === undefined) return mismatch(`required header ${name} is missing`);
    if (String(got) !== String(value)) return mismatch(`${name} header value '${got}' does not match body value '${value}'`);
  }
  return { status: 200 };
}

const HTTP_STATUS = { [ERROR_CODES.INVALID_PARAMS]: 400, [ERROR_CODES.UNSUPPORTED_VERSION]: 400, [ERROR_CODES.METHOD_NOT_FOUND]: 404, [ERROR_CODES.INVALID_REQUEST]: 400 };

/** A Streamable HTTP endpoint around a server: POST { headers, body } → { status, body }. */
export function createHttpEndpoint(server, opts = {}) {
  return {
    post({ headers, body }) {
      const check = checkHttpRequest({ headers, body }, opts);
      if (check.status !== 200) return { status: check.status, body: check.response };
      const res = server.handle(body);
      if (res === null) return { status: 202, body: null };
      // The specification fixes 400 for missing _meta and unsupported versions and 404 for unknown
      // methods; other JSON-RPC errors (such as an unknown tool) are returned here with 200.
      const missingMeta = res.error?.code === ERROR_CODES.INVALID_PARAMS && /Missing required _meta/.test(res.error.message);
      const status = !res.error ? 200 : missingMeta ? 400 : res.error.code === ERROR_CODES.INVALID_PARAMS ? 200 : HTTP_STATUS[res.error.code] ?? 500;
      return { status, body: res };
    },
  };
}

// ---------- client ----------

/**
 * An MCP client: talks to exactly one server and records every message on the wire.
 * @param {{ server: { handle: Function }, transport?: 'stdio'|'http', origin?: string, allowedOrigins?: string[],
 *           name?: string, version?: string, capabilities?: object, protocolVersion?: string }} o
 */
export function createMcpClient({ server, transport = 'stdio', origin, allowedOrigins, name = 'acme-desk', version = '1.0.0', capabilities = {}, protocolVersion = PROTOCOL_VERSION }) {
  let nextId = 1;
  const wire = [];
  const endpoint = transport === 'http' ? createHttpEndpoint(server, allowedOrigins ? { allowedOrigins } : {}) : null;
  function send(msg) {
    if (transport === 'http') {
      const headers = httpHeaders(msg, { origin });
      wire.push({ dir: 'out', transport, headers, message: clone(msg) });
      const res = endpoint.post({ headers, body: msg });
      wire.push({ dir: 'in', transport, status: res.status, message: clone(res.body) });
      return res.body;
    }
    const line = frameStdio(msg);
    wire.push({ dir: 'out', transport, line: line.trimEnd(), message: clone(msg) });
    const res = server.handle(parseStdio(line)[0].message);
    wire.push({ dir: 'in', transport, line: frameStdio(res).trimEnd(), message: clone(res) });
    return res;
  }
  const request = (method, params = {}) => send(makeRequest(nextId++, method, params, { name, version, capabilities, protocolVersion }));
  return {
    wire,
    send,
    request,
    discover: () => request('server/discover'),
    listTools: () => request('tools/list'),
    callTool: (toolName, args = {}) => request('tools/call', { name: toolName, arguments: args }),
  };
}

// ---------- host ----------

/** Convert MCP tool definitions to the course's model tool format ({ name, description, parameters }). */
export const toolsForModel = (defs, prefix = '') => defs.map((d) => ({ name: `${prefix}${d.name}`, description: d.description, parameters: clone(d.inputSchema) }));

/** The text of a tools/call result (text blocks joined), as a host passes it to the model. */
export const resultText = (result) => (result?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');

/**
 * A host: one client per server, a combined tool list with server-prefixed names, a consent
 * decision before every call, and an optional filter that can keep a server's tool from the model.
 * @param {{ servers: Record<string, { handle: Function }>, consent?: (call) => boolean, filterTools?: (key, def) => { allow: boolean, reason?: string },
 *           sep?: string, transport?: 'stdio'|'http' }} o
 *   consent receives { server, tool, name, arguments, annotations } and returns true to run the call.
 */
export function createHost({ servers, consent = () => true, filterTools = null, sep = '__', transport = 'stdio' }) {
  const clients = Object.fromEntries(Object.entries(servers).map(([key, s]) => [key, createMcpClient({ server: s, transport })]));
  const catalog = [];
  const consentLog = [];
  for (const [key, client] of Object.entries(clients)) {
    const info = client.discover().result?._meta?.[`${M}serverInfo`] ?? { name: key, version: '?' };
    for (const def of client.listTools().result?.tools ?? []) {
      const verdict = filterTools ? filterTools(key, def) : { allow: true };
      catalog.push({ server: key, serverInfo: info, tool: def.name, name: `${key}${sep}${def.name}`, definition: def, allowed: verdict.allow !== false, reason: verdict.reason ?? null });
    }
  }
  const tools = catalog.filter((c) => c.allowed).map((c) => ({ name: c.name, description: c.definition.description, parameters: clone(c.definition.inputSchema) }));
  const route = (modelName) => catalog.find((c) => c.allowed && c.name === modelName) ?? null;
  /** Run one model tool call through consent and the right client. Returns { content, isError, denied, text }. */
  function callTool(modelName, args) {
    const entry = route(modelName);
    if (!entry) return { content: JSON.stringify({ is_error: true, content: `No tool named ${modelName}` }), isError: true, denied: false, text: `No tool named ${modelName}` };
    const call = { server: entry.server, tool: entry.tool, name: modelName, arguments: clone(args), annotations: clone(entry.definition.annotations ?? {}) };
    const ok = consent(call) !== false;
    consentLog.push({ ...call, decision: ok ? 'allowed' : 'declined' });
    if (!ok) {
      const text = 'The user declined this tool call.';
      return { content: JSON.stringify({ is_error: true, content: text }), isError: true, denied: true, text };
    }
    const res = clients[entry.server].callTool(entry.tool, args);
    const text = res.error ? `${ERROR_NAMES[res.error.code] ?? 'Error'} (${res.error.code}): ${res.error.message}` : resultText(res.result);
    const isError = Boolean(res.error) || res.result.isError === true;
    return { content: JSON.stringify({ is_error: isError, content: text }), isError, denied: false, text };
  }
  return { clients, catalog, tools, route, callTool, consentLog };
}

/**
 * Run a model over a host and trace every step: the combined tool list, the model's calls,
 * consent decisions and the JSON-RPC messages on the wire.
 * @param {{ llm: any, task: string, servers: object, consent?: Function, filterTools?: Function, system?: string, maxSteps?: number }} o
 */
export function traceHostRun({ llm, task, servers, consent, filterTools, system = 'You are the Acme support assistant. Use the tools you are given.', maxSteps = 8 }) {
  const host = createHost({ servers, consent, filterTools });
  const messages = [{ role: 'system', content: system }, { role: 'user', content: task }];
  const steps = [];
  const usage = { calls: 0, toolCalls: 0 };
  const allWire = () => Object.entries(host.clients).flatMap(([key, c]) => c.wire.map((w) => ({ server: key, ...w })));
  let seen = 0;
  const snapshot = (extra = {}) => {
    const wire = allWire();
    const fresh = wire.slice(seen);
    seen = wire.length;
    return { kind: 'mcp-host', catalog: clone(host.catalog.map(({ definition, ...c }) => ({ ...c, description: definition.description, annotations: definition.annotations ?? {} }))), messages: clone(messages), wire: clone(fresh), consent: clone(host.consentLog), final: null, ...extra };
  };
  const metrics = () => ({ servers: Object.keys(servers).length, 'tools shown to the model': host.tools.length, 'model calls': usage.calls, 'tool calls': usage.toolCalls, 'JSON-RPC messages': allWire().length });
  const blocked = host.catalog.filter((c) => !c.allowed);
  steps.push(makeStep({ state: snapshot(), operation: 'connect: discover + list tools', codeLine: 1, highlights: [], metrics: metrics(), explanation: `The host starts one client per server (${Object.keys(servers).join(', ')}). Each client calls server/discover and tools/list. ${host.tools.length} tool${host.tools.length === 1 ? '' : 's'} are offered to the model, each name prefixed with its server${blocked.length ? `; ${blocked.length} kept back: ${blocked.map((b) => `${b.name} (${b.reason})`).join('; ')}` : ''}.` }));
  let final = null;
  while (usage.calls < maxSteps) {
    const res = llm.chatSync({ messages, tools: host.tools, temperature: 0 });
    usage.calls += 1;
    messages.push({ role: 'assistant', content: res.content, ...(res.tool_calls.length ? { tool_calls: res.tool_calls } : {}) });
    if (!res.tool_calls.length) {
      final = res.content;
      steps.push(makeStep({ state: snapshot({ final }), operation: 'the model answers', codeLine: 5, highlights: [messages.length - 1], metrics: metrics(), explanation: 'No more tool calls: the host shows the answer to the user.' }));
      break;
    }
    for (const call of res.tool_calls) {
      usage.toolCalls += 1;
      const out = host.callTool(call.name, call.arguments);
      messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: out.content });
      const entry = host.route(call.name);
      steps.push(
        makeStep({
          state: snapshot(),
          operation: out.denied ? `declined: ${call.name}` : `${call.name} via ${entry?.server ?? '?'}`,
          codeLine: out.denied ? 3 : 4,
          highlights: [messages.length - 1],
          metrics: metrics(),
          explanation: out.denied
            ? `The model asked for ${call.name}(${JSON.stringify(call.arguments)}). The user was shown the exact call and declined, so nothing was sent to the server; the model is told it was declined.`
            : `The model asked for ${call.name}. The host strips the prefix and its client for "${entry?.server}" sends tools/call ${entry?.tool}(${JSON.stringify(call.arguments)}).${out.isError ? ` The result is an error the model can read: ${out.text}` : ''}`,
        }),
      );
    }
  }
  if (final === null) steps.push(makeStep({ state: snapshot(), operation: 'stopped', codeLine: 5, highlights: [], metrics: metrics(), explanation: `Stopped after ${maxSteps} model calls.` }));
  return { steps, result: { final, messages, catalog: host.catalog, consent: host.consentLog, wire: allWire(), usage, host } };
}

/** Plain-language reading of a response, for the wire visualization. */
export function explainResponse(res) {
  if (res === null) return 'A notification: the server sends no response.';
  if (res.error) {
    const name = ERROR_NAMES[String(res.error.code)] ?? 'Error';
    return `Protocol error ${res.error.code} (${name}): ${res.error.message}. The request itself was wrong, so there is no result.`;
  }
  const r = res.result;
  if (r.isError) return `A tool execution error (isError: true): ${resultText(r)}. The request was valid, so it comes back as a result the model can read and fix.`;
  if (r.supportedVersions) return `The server supports ${r.supportedVersions.join(', ')} and offers ${Object.keys(r.capabilities).join(', ')}. It may be cached for ${r.ttlMs / 1000} s (ttlMs).`;
  if (r.tools) return `${r.tools.length} tool${r.tools.length === 1 ? '' : 's'}: ${r.tools.map((t) => t.name).join(', ')}. Each has a JSON Schema for its arguments.`;
  return `Success (resultType "${r.resultType}"): ${resultText(r)}`;
}

/**
 * Trace a list of raw requests sent to a server (the wire view).
 * @param {{ server: { handle: Function }, requests: { label: string, message: object, note?: string }[] }} o
 */
export function traceExchange({ server, requests }) {
  const steps = [];
  let errors = 0;
  requests.forEach((r, i) => {
    const res = server.handle(clone(r.message));
    if (res?.error || res?.result?.isError) errors += 1;
    steps.push(
      makeStep({
        state: { kind: 'mcp-wire', label: r.label, request: clone(r.message), response: clone(res), stdio: frameStdio(r.message).trimEnd() },
        operation: r.label,
        codeLine: 2,
        highlights: [i],
        metrics: { request: `${i + 1} of ${requests.length}`, method: r.message?.method ?? '?', outcome: res === null ? 'no response' : res.error ? `error ${res.error.code}` : res.result.isError ? 'isError: true' : 'result' },
        explanation: `${r.note ? `${r.note} ` : ''}${explainResponse(res)}`,
      }),
    );
  });
  return { steps, result: { errors, count: requests.length } };
}
