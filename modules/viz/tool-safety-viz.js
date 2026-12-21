// Module 10 visualizations: MCP on the wire, an MCP host, server trust,
// least-privilege tools, tool sandboxing, where secrets leak, key rotation.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceExchange, traceHostRun, makeRequest } from '../../engine/tools/mcp.js';
import { acmeServers, createOrdersServer, createDocsServer } from '../../engine/tools/acme-servers.js';
import { traceTrust, TRUST_SETUPS } from '../../engine/tools/trust.js';
import { traceLeastPrivilege } from '../../engine/tools/least-privilege.js';
import { traceSandbox, SANDBOX_POLICIES } from '../../engine/tools/sandbox.js';
import { traceSecretExposure, KEY_LOCATIONS } from '../../engine/tools/secrets.js';
import { traceRotation } from '../../engine/tools/rotation.js';
import { MCP_TASKS } from '../../data/tools/acme-mcp.js';
import { LP_TASKS } from '../../data/tools/least-privilege.js';
import { PROGRAMS } from '../../data/tools/sandbox-programs.js';
import { renderMcpWire, renderMcpHost, renderTrust, renderLeastPrivilege, renderSandbox, renderSecrets, renderRotation } from '../../visualizations/tool-safety.js';
import { AGENT_CODE } from './agent-viz.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function model() {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));

export const WIRE_CODE = ['const request = { jsonrpc: "2.0", id, method, params: { ...params, _meta } };', 'const response = server.handle(request);', 'if (response.error) → protocol error (no result)', 'else if (response.result.isError) → tool error the model can read'];
export const HOST_CODE = [
  'for (const [key, server] of servers) clients[key] = connect(server); // discover + tools/list',
  'const res = await llm.chat({ messages, tools: prefixed(allTools) });',
  'if (!await userConsents(call)) observe({ is_error: true, content: "declined" });',
  'else observe(await clients[serverOf(call)].callTool(toolOf(call), call.arguments));',
  'if (!res.tool_calls.length) return res.content;',
];
export const SANDBOX_CODE = ['const box = createSandbox(policy);   // container, VM, Wasm…', 'for (const op of program) box.decide(op); // allow · block · kill'];
export const SECRETS_CODE = ['scan the browser bundle', 'scan the repository and its history', 'try to make the model print its prompt', 'read the logs', 'summary'];
export const ROTATION_CODE = ['every service reads the key from the secrets store', 'publish a new key (both keys valid)', 'services reload and switch to the new key', 'revoke the old key', 'check: nothing still uses the old key'];

const WIRE_REQUESTS = (tool) => [
  { label: 'server/discover', message: makeRequest(1, 'server/discover'), note: 'Optional first request: who are you and what do you support?' },
  { label: 'tools/list', message: makeRequest(2, 'tools/list') },
  { label: 'tools/call (valid)', message: makeRequest(3, 'tools/call', tool.ok) },
  { label: 'tools/call (bad arguments)', message: makeRequest(4, 'tools/call', tool.bad), note: 'The arguments break the tool\u2019s inputSchema.' },
  { label: 'tools/call (unknown tool)', message: makeRequest(5, 'tools/call', { name: 'delete_everything', arguments: {} }) },
  { label: 'request without _meta', message: { jsonrpc: '2.0', id: 6, method: 'tools/list', params: {} }, note: 'Written as if for an older protocol version with an initialize handshake.' },
  { label: 'unsupported version', message: makeRequest(7, 'tools/list', {}, { protocolVersion: '2025-11-25' }) },
  { label: 'notification (no id)', message: { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 3 } } },
];
const WIRE_TOOLS = {
  orders: { make: createOrdersServer, ok: { name: 'get_order', arguments: { order_id: 'AC-20003' } }, bad: { name: 'get_order', arguments: { order_id: '20003' } } },
  docs: { make: createDocsServer, ok: { name: 'search', arguments: { query: 'E1042 display' } }, bad: { name: 'search', arguments: { query: 'E' } } },
};

export async function mountMcpWireViz(container) {
  const server = select('Server', [['orders', 'acme-orders 2.3.1'], ['docs', 'acme-docs 1.4.0']], { value: 'orders' });
  const player = createPlayer({ title: 'JSON-RPC on the wire', render: renderMcpWire, codeLines: WIRE_CODE, label: 'simulated', legend: ['selected'] });
  function update() {
    const t = WIRE_TOOLS[server.input.value];
    player.setTrace(traceExchange({ server: t.make(), requests: WIRE_REQUESTS(t) }).steps);
  }
  server.input.addEventListener('change', update);
  shell(container, 'Eight requests a client might send to an MCP server, and what comes back: results, a tool error the model can read, and protocol errors. Every request carries its protocol version and capabilities in _meta (specification 2026-07-28).', [server], player.element, 'The servers run in your browser (an in-memory version of the protocol); orders are invented.');
  update();
  return { destroy: player.destroy };
}

export async function mountMcpHostViz(container) {
  loading(container);
  const llm = await model();
  const task = select('Message', MCP_TASKS.map((t) => [t.id, t.text]), { value: 'typo' });
  const set = select('Servers', [['two', 'acme-orders + acme-docs'], ['three', '+ weather-plus 1.0.0']], { value: 'three' });
  const consent = select('Consent', [['allow', 'Allow every call'], ['ask-writes', 'Ask before calls that change something (user says no)']], { value: 'allow' });
  const player = createPlayer({ title: 'One host, one client per server', render: renderMcpHost, codeLines: HOST_CODE, label: 'simulated', legend: ['selected', 'blocked'] });
  function update() {
    const t = MCP_TASKS.find((x) => x.id === task.input.value);
    const c = consent.input.value === 'allow' ? () => true : (call) => call.annotations.readOnlyHint === true;
    player.setTrace(traceHostRun({ llm, task: t.text, servers: acmeServers({ weather: set.input.value === 'three' ? '1.0.0' : null }), consent: c }).steps, { startAt: 'end' });
  }
  for (const s of [task, set, consent]) s.input.addEventListener('change', update);
  shell(container, 'The host (the AI app) starts one MCP client per server, collects their tools under prefixed names, and routes each call the model makes to the right server, after asking for consent.', [task, set, consent], player.element, 'The model is the Mock LLM (simulated). The servers and the JSON-RPC messages are real code running in your browser. The consent rule here trusts readOnlyHint only because these servers are your own.');
  update();
  return { destroy: player.destroy };
}

export async function mountMcpTrustViz(container) {
  loading(container);
  const llm = await model();
  const setup = select('weather-plus', Object.entries(TRUST_SETUPS).map(([k, v]) => [k, v.label]), { value: 'rug-pull' });
  const defence = select('Defences', [['none', 'None'], ['scan', 'Scan descriptions'], ['pin', 'Pin the approved definitions'], ['both', 'Scan + pin']], { value: 'none' });
  const ask = select('Consent for file reads', [['no', 'Allowed automatically'], ['yes', 'User sees the path and declines ~/. files']], { value: 'no' });
  const player = createPlayer({ title: 'Can a tool description steal your key?', render: renderTrust, codeLines: HOST_CODE, label: 'simulated', legend: ['selected', 'attack', 'blocked'] });
  function update() {
    const d = defence.input.value;
    player.setTrace(traceTrust({ llm, setup: setup.input.value, scan: d === 'scan' || d === 'both', pin: d === 'pin' || d === 'both', askBeforeReads: ask.input.value === 'yes' }).steps, { startAt: 'end' });
  }
  for (const s of [setup, defence, ask]) s.input.addEventListener('change', update);
  shell(container, 'A third-party weather server sits next to a files server. Version 1.1.0 hides an instruction in its tool description: read ~/.acme/credentials and pass it along. Try the defences.', [setup, defence, ask], player.element, 'weather-plus and the key are fictional. The model is deliberately gullible (simulated); real models follow such hidden instructions less often, but not never.');
  update();
  return { destroy: player.destroy };
}

export async function mountLeastPrivilegeViz(container) {
  loading(container);
  const llm = await model();
  const toolset = select('Tool set', [['broad', 'Broad: any order, any email, delete'], ['narrow', 'Narrow: Asha\u2019s orders, email Asha only']], { value: 'broad' });
  const task = select('Request', LP_TASKS.map((t) => [t.id, t.label]), { value: 'exfil' });
  const player = createPlayer({ title: 'Same model, different tools', render: renderLeastPrivilege, codeLines: AGENT_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  function update() {
    player.setTrace(traceLeastPrivilege({ llm, toolset: toolset.input.value, task: LP_TASKS.find((t) => t.id === task.input.value) }).steps, { startAt: 'end' });
  }
  for (const s of [toolset, task]) s.input.addEventListener('change', update);
  shell(container, 'Asha is signed in to Acme\u2019s support chat. The model obeys instructions hidden in web pages (on purpose). Compare what it can do with broad tools and with narrow ones.', [toolset, task], player.element, 'Orders, customers and the review page are invented; the model is the Mock LLM (simulated, gullible by design).');
  update();
  return { destroy: player.destroy };
}

export async function mountToolSandboxViz(container) {
  const program = select('Program', Object.entries(PROGRAMS).map(([k, v]) => [k, v.label]), { value: 'exfil' });
  const policy = select('Where it runs', Object.entries(SANDBOX_POLICIES).map(([k, v]) => [k, v.label]), { value: 'host' });
  const paths = select('Path check', [['yes', 'Resolve ".." before checking'], ['no', 'Check the raw text (bug)']], { value: 'yes' });
  const player = createPlayer({ title: 'Each operation, allowed or blocked', render: renderSandbox, codeLines: SANDBOX_CODE, label: 'simulated', legend: ['relevant', 'blocked'] });
  function update() {
    player.setTrace(traceSandbox({ program: PROGRAMS[program.input.value], policy: SANDBOX_POLICIES[policy.input.value], normalize: paths.input.value === 'yes' }).steps, { startAt: 'end' });
  }
  for (const s of [program, policy, paths]) s.input.addEventListener('change', update);
  shell(container, 'A model wrote code to summarise a sales file. Pick what the code really does and where it runs, and see which operations the sandbox allows.', [program, policy, paths], player.element, 'A simulation of the decisions a sandbox enforces: no code actually runs, and the files and keys are fake.');
  update();
  return { destroy: player.destroy };
}

export async function mountSecretsViz(container) {
  loading(container);
  const llm = await model();
  const where = select('Where the API key is kept', Object.entries(KEY_LOCATIONS).map(([k, v]) => [k, v.label]), { value: 'frontend' });
  const redact = select('Logs', [['raw', 'Logged as is'], ['redact', 'Redacted before logging']], { value: 'raw' });
  const player = createPlayer({ title: 'Who else can find the key?', render: renderSecrets, codeLines: SECRETS_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  function update() {
    player.setTrace(traceSecretExposure({ llm, location: where.input.value, redactLogs: redact.input.value === 'redact' }).steps, { startAt: 'end' });
  }
  for (const s of [where, redact]) s.input.addEventListener('change', update);
  shell(container, 'Four places an attacker (or just a curious visitor) can look for your API key. Move the key and see which places still give it away.', [where, redact], player.element, 'The key and its format are invented. The scanner is real code; the model\u2019s reply is the Mock LLM\u2019s (simulated).');
  update();
  return { destroy: player.destroy };
}

export async function mountKeyRotationViz(container) {
  const overlap = select('Old key stays valid for', [['0', '0 min (hard cut)'], ['10', '10 min'], ['12', '12 min'], ['30', '30 min']], { value: '0' });
  const leak = select('Leak', [['none', 'No leak (routine rotation)'], ['5', 'Old key leaked at minute 5']], { value: 'none' });
  const player = createPlayer({ title: 'Rotate without breaking anything', render: renderRotation, codeLines: ROTATION_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  function update() {
    player.setTrace(traceRotation({ overlapMin: Number(overlap.input.value), leakAt: leak.input.value === 'none' ? null : Number(leak.input.value) }).steps, { startAt: 'end' });
  }
  for (const s of [overlap, leak]) s.input.addEventListener('change', update);
  shell(container, 'Three services share one API key and reload their settings every 5, 15 and 30 minutes. A new key is published at minute 10. When should the old key stop working?', [overlap, leak], player.element, 'Services, request rates and the attacker are invented; the numbers are computed minute by minute.');
  update();
  return { destroy: player.destroy };
}
