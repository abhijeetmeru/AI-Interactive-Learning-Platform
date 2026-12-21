// An in-memory A2A (Agent2Agent) server and client following the A2A 1.0
// specification's JSON-RPC binding: an Agent Card at
// /.well-known/agent-card.json, PascalCase methods (SendMessage, GetTask,
// ListTasks, CancelTask), Tasks with a lifecycle (TASK_STATE_…), Messages
// made of Parts, Artifacts, contextId, the A2A-Version header, bearer
// authentication and the A2A error codes. Only these pieces are simulated;
// streaming, push notifications, gRPC and REST are not. Requests travel as
// HTTP-like objects so the wire can be shown exactly.

import { makeStep } from '../trace.js';
import { COURIER_CARD, COURIER_TOKENS, PARCELS, FREE_SLOTS, COURIER_BASE, RESCHEDULE_REQUEST, RESCHEDULE_FOLLOW_UP } from '../../data/multiagent/courier.js';

export const A2A_VERSION = '1.0';
export const AGENT_CARD_PATH = '/.well-known/agent-card.json';

/** A2A-specific JSON-RPC error codes (specification section 5.4) and the standard JSON-RPC ones it uses. */
export const A2A_ERRORS = Object.freeze({
  JSONParseError: -32700,
  InvalidRequestError: -32600,
  MethodNotFoundError: -32601,
  InvalidParamsError: -32602,
  InternalError: -32603,
  TaskNotFoundError: -32001,
  TaskNotCancelableError: -32002,
  PushNotificationNotSupportedError: -32003,
  UnsupportedOperationError: -32004,
  ContentTypeNotSupportedError: -32005,
  InvalidAgentResponseError: -32006,
  ExtendedAgentCardNotConfiguredError: -32007,
  ExtensionSupportRequiredError: -32008,
  VersionNotSupportedError: -32009,
});
export const ERROR_NAME = Object.freeze(Object.fromEntries(Object.entries(A2A_ERRORS).map(([k, v]) => [v, k])));

export const TASK_STATES = Object.freeze(['TASK_STATE_SUBMITTED', 'TASK_STATE_WORKING', 'TASK_STATE_INPUT_REQUIRED', 'TASK_STATE_AUTH_REQUIRED', 'TASK_STATE_COMPLETED', 'TASK_STATE_FAILED', 'TASK_STATE_CANCELED', 'TASK_STATE_REJECTED']);
export const TERMINAL_STATES = Object.freeze(['TASK_STATE_COMPLETED', 'TASK_STATE_FAILED', 'TASK_STATE_CANCELED', 'TASK_STATE_REJECTED']);
export const INTERRUPTED_STATES = Object.freeze(['TASK_STATE_INPUT_REQUIRED', 'TASK_STATE_AUTH_REQUIRED']);
export const shortState = (s) => s.replace('TASK_STATE_', '').toLowerCase().replace('_', '-');

const clone = (v) => JSON.parse(JSON.stringify(v));
const header = (headers, name) => {
  const k = Object.keys(headers ?? {}).find((h) => h.toLowerCase() === name.toLowerCase());
  return k === undefined ? undefined : headers[k];
};

/** Check a Message's shape: messageId, role, at least one Part, each Part exactly one of text/raw/url/data. Returns problems. */
export function validateMessage(m) {
  const problems = [];
  if (!m || typeof m !== 'object') return ['message is missing'];
  if (!m.messageId) problems.push('message.messageId is required');
  if (!['ROLE_USER', 'ROLE_AGENT'].includes(m.role)) problems.push('message.role must be ROLE_USER or ROLE_AGENT');
  if (!Array.isArray(m.parts) || m.parts.length === 0) problems.push('message.parts must contain at least one part');
  else
    m.parts.forEach((p, i) => {
      const kinds = ['text', 'raw', 'url', 'data'].filter((k) => p && p[k] !== undefined);
      if (kinds.length !== 1) problems.push(`message.parts[${i}] must contain exactly one of text, raw, url, data`);
    });
  return problems;
}

/** Check an Agent Card's required fields (A2A 1.0). Returns problems. */
export function validateAgentCard(card) {
  const problems = [];
  for (const f of ['name', 'description', 'version']) if (!card?.[f]) problems.push(`${f} is required`);
  if (!card?.capabilities) problems.push('capabilities is required');
  for (const f of ['supportedInterfaces', 'defaultInputModes', 'defaultOutputModes', 'skills']) if (!Array.isArray(card?.[f]) || card[f].length === 0) problems.push(`${f} must have at least one entry`);
  (card?.supportedInterfaces ?? []).forEach((it, i) => {
    for (const f of ['url', 'protocolBinding', 'protocolVersion']) if (!it[f]) problems.push(`supportedInterfaces[${i}].${f} is required`);
  });
  (card?.skills ?? []).forEach((s, i) => {
    for (const f of ['id', 'name', 'description']) if (!s[f]) problems.push(`skills[${i}].${f} is required`);
    if (!Array.isArray(s.tags) || s.tags.length === 0) problems.push(`skills[${i}].tags must have at least one entry`);
  });
  return problems;
}

const textOf = (m) => (m.parts ?? []).map((p) => p.text ?? (p.data !== undefined ? JSON.stringify(p.data) : '')).join(' ');
const agentMsg = (task, text, n) => ({ messageId: `srv-msg-${n}`, contextId: task.contextId, taskId: task.id, role: 'ROLE_AGENT', parts: [{ text }] });

/**
 * SwiftShip's agent logic (scripted, simulated). Reads the task's messages,
 * and the earlier messages in the same context, and moves the task on.
 */
export function courierExecutor(task, contextMessages, sender, say) {
  const all = contextMessages.map(textOf).join('\n');
  const latest = textOf(task.history.at(-1));
  const awb = (latest.match(/SS-\d{6}/) ?? all.match(/SS-\d{6}/))?.[0];
  const reschedule = /reschedule|instead|another day|deliver .* on/i.test(all);
  if (!awb) return { state: 'TASK_STATE_INPUT_REQUIRED', message: say('Which parcel? Please send the tracking number (it starts with SS-).') };
  const parcel = PARCELS[awb];
  if (!parcel || parcel.sender !== sender) return { state: 'TASK_STATE_REJECTED', message: say(`I can\u2019t help with ${awb}: it is not a parcel sent by your account.`) };
  if (!reschedule) return { state: 'TASK_STATE_COMPLETED', message: say(`${awb} is ${parcel.status}.`), artifact: { name: 'Parcel status', parts: [{ data: { trackingNumber: awb, status: parcel.status, due: parcel.due }, mediaType: 'application/json' }] } };
  const free = FREE_SLOTS[parcel.city];
  const day = Number(latest.match(/\b(\d{1,2}) December\b/)?.[1] ?? latest.match(/2026-12-(\d{2})/)?.[1] ?? NaN);
  if (!day) return { state: 'TASK_STATE_INPUT_REQUIRED', message: say(`Which date would suit the customer? Free slots in ${parcel.city}: ${free.join(', ')} December.`) };
  if (!free.includes(day)) return { state: 'TASK_STATE_INPUT_REQUIRED', message: say(`There is no free slot on ${day} December. Free slots in ${parcel.city}: ${free.join(', ')} December.`) };
  const newDate = `2026-12-${String(day).padStart(2, '0')}`;
  return {
    state: 'TASK_STATE_COMPLETED',
    message: say(`Done: ${awb} will be delivered on ${day} December between 10:00 and 14:00.`),
    artifact: { name: 'Reschedule confirmation', parts: [{ data: { trackingNumber: awb, reference: parcel.reference, newDate, window: '10:00-14:00' }, mediaType: 'application/json' }, { text: `Delivery of ${awb} moved to ${newDate}, 10:00-14:00.`, mediaType: 'text/plain' }] },
  };
}

/**
 * An A2A server speaking the JSON-RPC binding.
 * @param {{ card?: object, tokens?: object, executor?: Function, supportedVersions?: string[], rpcPath?: string, start?: string }} o
 */
export function createA2AServer({ card = COURIER_CARD, tokens = COURIER_TOKENS, executor = courierExecutor, supportedVersions = [A2A_VERSION], rpcPath = '/a2a/v1', start = '2026-12-21T10:00:00Z' } = {}) {
  const tasks = new Map();
  let taskN = 0;
  let ctxN = 0;
  let msgN = 0;
  let tick = 0;
  const now = () => new Date(Date.parse(start) + 1000 * tick++).toISOString().replace('.000', '');
  const rpcError = (id, code, message, data) => ({ status: 200, headers: { 'Content-Type': 'application/json' }, body: { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } } });
  const ok = (id, result) => ({ status: 200, headers: { 'Content-Type': 'application/json' }, body: { jsonrpc: '2.0', id, result } });
  const view = (t, historyLength) => {
    const out = { id: t.id, contextId: t.contextId, status: clone(t.status), ...(t.artifacts.length ? { artifacts: clone(t.artifacts) } : {}) };
    if (historyLength !== 0) out.history = clone(historyLength ? t.history.slice(-historyLength) : t.history);
    return out;
  };
  const setState = (t, state, message) => {
    t.status = { state, ...(message ? { message } : {}), timestamp: now() };
    t.timeline.push(state);
  };
  const run = (t, sender) => {
    setState(t, 'TASK_STATE_WORKING');
    const contextMessages = [...tasks.values()].filter((x) => x.contextId === t.contextId && x.owner === t.owner).flatMap((x) => x.history);
    const out = executor(t, contextMessages, sender, (text) => agentMsg(t, text, ++msgN));
    if (out.artifact) t.artifacts.push({ artifactId: `art-${t.id}-${t.artifacts.length + 1}`, ...out.artifact });
    if (out.message) t.history.push(out.message);
    setState(t, out.state, out.message);
  };

  const methods = {
    SendMessage(params, who) {
      const problems = validateMessage(params?.message);
      if (problems.length) return { error: [A2A_ERRORS.InvalidParamsError, 'Invalid parameters', problems.map((p) => ({ '@type': 'type.googleapis.com/google.rpc.BadRequest', description: p }))] };
      const m = clone(params.message);
      let t;
      if (m.taskId) {
        t = tasks.get(m.taskId);
        if (!t || t.owner !== who.client) return { error: [A2A_ERRORS.TaskNotFoundError, 'Task not found'] };
        if (TERMINAL_STATES.includes(t.status.state)) return { error: [A2A_ERRORS.UnsupportedOperationError, `Task ${t.id} is ${shortState(t.status.state)} and cannot accept more messages`] };
        if (m.contextId && m.contextId !== t.contextId) return { error: [A2A_ERRORS.InvalidParamsError, 'contextId does not match the task\u2019s contextId'] };
        m.contextId = t.contextId;
      } else {
        const contextId = m.contextId || `ctx-${++ctxN}`;
        t = { id: `task-${++taskN}`, contextId, owner: who.client, status: null, history: [], artifacts: [], timeline: [] };
        tasks.set(t.id, t);
        m.contextId = contextId;
        m.taskId = t.id;
        setState(t, 'TASK_STATE_SUBMITTED');
      }
      t.history.push(m);
      run(t, who.sender);
      return { result: { task: view(t, params.configuration?.historyLength) } };
    },
    GetTask(params, who) {
      const t = tasks.get(params?.id);
      if (!t || t.owner !== who.client) return { error: [A2A_ERRORS.TaskNotFoundError, 'Task not found'] };
      return { result: view(t, params.historyLength) };
    },
    ListTasks(params, who) {
      const mine = [...tasks.values()].filter((t) => t.owner === who.client && (!params?.contextId || t.contextId === params.contextId) && (!params?.status || t.status.state === params.status));
      return { result: { tasks: mine.map((t) => view(t, 0)), nextPageToken: '', pageSize: mine.length, totalSize: mine.length } };
    },
    CancelTask(params, who) {
      const t = tasks.get(params?.id);
      if (!t || t.owner !== who.client) return { error: [A2A_ERRORS.TaskNotFoundError, 'Task not found'] };
      if (TERMINAL_STATES.includes(t.status.state)) return { error: [A2A_ERRORS.TaskNotCancelableError, `Task ${t.id} is already ${shortState(t.status.state)}`] };
      setState(t, 'TASK_STATE_CANCELED');
      return { result: view(t) };
    },
  };

  /** Handle one HTTP-like request: { method, path, headers, body (string) }. */
  function handle({ method = 'GET', path, headers = {}, body = '' }) {
    if (method === 'GET' && path === AGENT_CARD_PATH) return { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600', ETag: `"${card.version}"` }, body: clone(card) };
    if (path !== rpcPath) return { status: 404, headers: {}, body: { error: 'Not found' } };
    if (method !== 'POST') return { status: 405, headers: {}, body: { error: 'Use POST' } };
    const auth = header(headers, 'Authorization') ?? '';
    const who = tokens[auth.replace(/^Bearer\s+/i, '')];
    if (!auth.startsWith('Bearer ') || !who) return { status: 401, headers: { 'WWW-Authenticate': 'Bearer' }, body: { error: 'A valid bearer token is required (see securitySchemes in the Agent Card).' } };
    let req;
    try {
      req = JSON.parse(body);
    } catch {
      return rpcError(null, A2A_ERRORS.JSONParseError, 'Invalid JSON payload');
    }
    if (req?.jsonrpc !== '2.0' || typeof req.method !== 'string') return rpcError(req?.id, A2A_ERRORS.InvalidRequestError, 'Request payload validation error');
    const version = header(headers, 'A2A-Version') || '0.3';
    if (!supportedVersions.includes(version)) return rpcError(req.id, A2A_ERRORS.VersionNotSupportedError, `A2A version ${version} is not supported`, [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'VERSION_NOT_SUPPORTED', metadata: { supportedVersions: supportedVersions.join(',') } }]);
    const fn = methods[req.method];
    if (!fn) return rpcError(req.id, A2A_ERRORS.MethodNotFoundError, 'Method not found');
    const out = fn(req.params, who);
    return out.error ? rpcError(req.id, ...out.error) : ok(req.id, out.result);
  }
  return { handle, card, tasks };
}

/** Pick the first interface the client supports, in the card's order of preference. */
export function selectInterface(card, { bindings = ['JSONRPC'], version = A2A_VERSION } = {}) {
  return card.supportedInterfaces.find((i) => bindings.includes(i.protocolBinding) && i.protocolVersion === version) ?? null;
}

/** Skills whose id, name, tags or description mention any of the words, best first. */
export function findSkills(card, words) {
  const ws = words.map((w) => w.toLowerCase());
  return card.skills
    .map((s) => ({ s, score: ws.filter((w) => [s.id, s.name, s.description, ...s.tags].join(' ').toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);
}

/**
 * An A2A client over a server's `handle` function. Records every request and response.
 * @param {{ server: { handle: Function }, token?: string|null, version?: string|null, bindings?: string[] }} o
 */
export function createA2AClient({ server, token = 'tok-acme-support', version = A2A_VERSION, bindings = ['JSONRPC'] }) {
  const wire = [];
  let id = 0;
  let msg = 0;
  let iface = null;
  const send = (req) => {
    const res = server.handle(req);
    wire.push({ request: clone(req), response: clone(res) });
    return res;
  };
  const client = {
    wire,
    discover() {
      const res = send({ method: 'GET', path: AGENT_CARD_PATH, headers: { Accept: 'application/json' } });
      const card = res.body;
      iface = selectInterface(card, { bindings, version: version || '0.3' });
      return { card, interface: iface, problems: validateAgentCard(card) };
    },
    call(method, params) {
      const path = iface ? new URL(iface.url).pathname : '/a2a/v1';
      const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(version ? { 'A2A-Version': version } : {}) };
      const res = send({ method: 'POST', path, headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
      return res.status === 200 ? res.body : { httpStatus: res.status, error: { message: res.body.error } };
    },
    /** SendMessage with one text part; pass taskId and/or contextId to continue. */
    sendText(text, { taskId, contextId } = {}) {
      return client.call('SendMessage', { message: { messageId: `msg-${++msg}`, role: 'ROLE_USER', parts: [{ text }], ...(taskId ? { taskId } : {}), ...(contextId ? { contextId } : {}) } });
    },
  };
  return client;
}

/**
 * The course's reschedule conversation, step by step.
 * @param {{ version?: string|null, token?: string|null, followUp?: 'taskId'|'contextId'|'none', thenCancel?: boolean, request?: string, reply?: string }} o
 */
export function runReschedule({ version = A2A_VERSION, token = 'tok-acme-support', followUp = 'taskId', thenCancel = false, request = RESCHEDULE_REQUEST, reply = RESCHEDULE_FOLLOW_UP } = {}) {
  const server = createA2AServer();
  const client = createA2AClient({ server, token, version });
  const events = [];
  const d = client.discover();
  const skill = findSkills(d.card, ['reschedule', 'delivery'])[0] ?? null;
  events.push({ type: 'discover', card: d.card, interface: d.interface, skill, problems: d.problems });
  const first = client.sendText(request);
  events.push({ type: 'send', label: 'first message', response: first });
  let last = first;
  const task = first.result?.task;
  if (task && INTERRUPTED_STATES.includes(task.status.state)) {
    const opts = followUp === 'taskId' ? { taskId: task.id, contextId: task.contextId } : followUp === 'contextId' ? { contextId: task.contextId } : {};
    last = client.sendText(reply, opts);
    events.push({ type: 'send', label: `follow-up (${followUp === 'none' ? 'no task or context id' : followUp === 'taskId' ? 'same taskId' : 'same contextId, new task'})`, response: last });
  }
  const finalTask = last.result?.task ?? null;
  if (finalTask) {
    const got = client.call('GetTask', { id: finalTask.id, historyLength: 2 });
    events.push({ type: 'get', response: got });
    if (thenCancel) events.push({ type: 'cancel', response: client.call('CancelTask', { id: finalTask.id }) });
  }
  const states = [...server.tasks.values()].map((t) => ({ id: t.id, contextId: t.contextId, timeline: t.timeline.map(shortState) }));
  return { events, wire: client.wire, states, finalTask, artifact: finalTask?.artifacts?.[0] ?? null, server };
}

/** Another client tries to read Acme's task: what does it learn? */
export function probeOtherClient() {
  const server = createA2AServer();
  const acme = createA2AClient({ server });
  acme.discover();
  const t = acme.sendText('Where is parcel SS-448812?').result.task;
  const other = createA2AClient({ server, token: 'tok-bookshop' });
  other.discover();
  const peek = other.call('GetTask', { id: t.id });
  const missing = other.call('GetTask', { id: 'task-999' });
  const theirParcel = other.sendText('Where is parcel SS-448812?').result.task;
  return { acmeTask: t, peek, missing, theirParcel };
}

export const A2A_CODE = ['card = GET /.well-known/agent-card.json  → pick interface + skill', 'POST SendMessage { message: { role, parts, messageId } }  (A2A-Version, Authorization)', 'task.status.state: input-required → send again with the same taskId', 'completed → read task.artifacts', 'errors: -32001 task not found, -32002 not cancelable, -32009 version'];

const summarize = (res) => {
  if (res.httpStatus) return `HTTP ${res.httpStatus}: ${res.error.message}`;
  if (res.error) return `error ${res.error.code} (${ERROR_NAME[res.error.code] ?? 'error'}): ${res.error.message}`;
  const t = res.result?.task ?? res.result;
  return t?.status ? `task ${t.id} → ${shortState(t.status.state)}` : 'ok';
};

/** Trace the reschedule conversation for the visualization. */
export function traceA2A(o = {}) {
  const r = runReschedule(o);
  const steps = [];
  const wire = r.wire;
  let w = 0;
  const push = (operation, codeLine, explanation, n) => {
    w += n;
    steps.push(makeStep({ state: { kind: 'a2a', wire: clone(wire.slice(0, w)), selected: w - 1, states: r.states, card: r.events[0].card, interface: r.events[0].interface, skill: r.events[0].skill }, operation, codeLine, highlights: [w - 1], metrics: { 'HTTP requests': w, tasks: r.states.length }, explanation }));
  };
  const d = r.events[0];
  push('discover the Agent Card', 1, `GET ${COURIER_BASE}${AGENT_CARD_PATH}. The card lists ${d.card.supportedInterfaces.length} interfaces in order of preference; this client speaks only JSON-RPC, so it uses ${d.interface?.url ?? 'none (no match)'}. Skill chosen by its tags: ${d.skill?.id}. Authentication: ${Object.keys(d.card.securitySchemes).join(', ')} (Bearer token).`, 1);
  for (const e of r.events.slice(1)) {
    const res = e.response;
    if (e.type === 'send') {
      const t = res.result?.task;
      push(e.label, t && INTERRUPTED_STATES.includes(t.status.state) ? 3 : t ? 4 : 5, res.httpStatus || res.error ? `${summarize(res)}. Nothing was done.` : t.status.state === 'TASK_STATE_INPUT_REQUIRED' ? `The courier\u2019s agent needs more: "${t.status.message.parts[0].text}" The task waits in input-required (task ${t.id}, context ${t.contextId}).` : t.status.state === 'TASK_STATE_COMPLETED' ? `Completed. The result is an artifact with a data part: ${JSON.stringify(t.artifacts[0].parts[0].data)}.` : `${summarize(res)}: "${t.status.message?.parts[0].text}"`, 1);
    } else if (e.type === 'get') push('GetTask', 4, `${summarize(res)}. GetTask can be called later, from anywhere, with the task id: tasks outlive the HTTP request.`, 1);
    else if (e.type === 'cancel') push('CancelTask', 5, `${summarize(res)}. A finished task cannot be cancelled.`, 1);
  }
  steps.at(-1).state.result = { states: r.states, artifact: r.artifact };
  return { steps, result: r };
}
