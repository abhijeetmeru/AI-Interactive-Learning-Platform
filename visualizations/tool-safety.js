// Renderers for the Module 10 visualizations: the MCP wire (one JSON-RPC
// request and its response), an MCP host (servers, prefixed tools, consent,
// the agent and the wire), server trust (pins and description findings),
// least privilege (blast radius and measured effects), a tool sandbox
// (operations allowed or blocked), where a key is exposed, and a key
// rotation timeline. Stateless: (stage, step) → void.

import { h, replaceChildren } from '../modules/dom.js';
import { renderAgent } from './agent.js';

const pretty = (v) => JSON.stringify(v, null, 2);
const agentLog = (step, messages) => {
  const box = h('div', { class: 'cap-log' });
  renderAgent(box, { ...step, state: { messages, stopReason: null } });
  return box;
};

/** One request and its response. State: see traceExchange in engine/tools/mcp.js. */
export function renderMcpWire(stage, step) {
  const { request, response, stdio } = step.state;
  const outcome = response === null ? 'no response (notification)' : response.error ? `error ${response.error.code}` : response.result.isError ? 'result with isError: true' : 'result';
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'Request' } }, h('h4', { class: 'rk-title' }, `Client → server: ${request?.method ?? '?'}`), h('pre', { class: 'pdf-pre' }, pretty(request))),
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'Response' } }, h('h4', { class: 'rk-title' }, `Server → client: ${outcome}`), h('pre', { class: 'pdf-pre' }, response === null ? '(nothing)' : pretty(response))),
    ),
    h('p', { class: 'rk-sub' }, 'On the stdio transport the request is one line on the server\u2019s stdin:'),
    h('pre', { class: 'pdf-pre tool-line' }, stdio),
  );
}

function catalogList(catalog) {
  return h(
    'ol',
    { class: 'cite-sources' },
    catalog.map((c) =>
      h(
        'li',
        { class: ['cite-source', c.allowed ? 'is-cited' : 'cap-poisoned'] },
        h('span', { class: 'cite-n' }, c.allowed ? `${c.server} ${c.serverInfo?.version ?? ''}` : '⊘ kept from the model'),
        h('span', { class: 'cite-label' }, c.name),
        h('span', { class: 'cite-text' }, c.allowed ? `${c.description.split('\n')[0]}${c.annotations?.readOnlyHint ? ' · says it is read-only' : ''}` : c.reason),
      ),
    ),
  );
}

function wireList(wire) {
  if (!wire.length) return h('p', { class: 'rk-sub' }, 'No messages in this step.');
  return h(
    'ol',
    { class: 'cap-audit tool-wire' },
    wire.map((w) => {
      const m = w.message;
      const what = w.dir === 'out' ? `${m.method}${m.params?.name ? ` ${m.params.name}` : ''}` : m?.error ? `error ${m.error.code}` : m?.result?.isError ? 'result (isError)' : 'result';
      return h('li', {}, `${w.dir === 'out' ? '→' : '←'} ${w.server}: ${what}`);
    }),
  );
}

/** An MCP host run. State: see traceHostRun in engine/tools/mcp.js. */
export function renderMcpHost(stage, step) {
  const { catalog, messages, wire, consent, final } = step.state;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'Tools offered to the model' } }, h('h4', { class: 'rk-title' }, 'Tools the host offers the model'), h('p', { class: 'rk-sub' }, 'Name = server + "__" + tool, so two servers can both have "search".'), catalogList(catalog)),
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Agent and wire' } },
        h('h4', { class: 'rk-title' }, 'The agent'),
        agentLog(step, messages.filter((m) => m.role !== 'system')),
        h('h4', { class: 'rk-title' }, 'JSON-RPC messages in this step'),
        wireList(wire),
        consent.length > 0 && h('h4', { class: 'rk-title' }, 'Consent decisions'),
        consent.length > 0 && h('ol', { class: 'cap-audit' }, consent.map((c) => h('li', {}, `${c.decision}: ${c.name}(${JSON.stringify(c.arguments)})`))),
      ),
    ),
    final && h('p', { class: 'ag-stop is-done', attrs: { role: 'status' } }, '✓ Done: the host shows the answer'),
  );
}

/** Server trust: pins and description findings beside the host run. State: traceTrust in engine/tools/trust.js. */
export function renderTrust(stage, step) {
  const { trust } = step.state;
  const pinText = { trusted: '✓ matches the pin you approved', changed: '! changed since you approved it', new: 'no pin saved' };
  const scanText = trust.findings.length ? `the description scan finds ${trust.findings.length} problem${trust.findings.length === 1 ? '' : 's'}` : 'the description scan finds nothing';
  const panel = h(
    'div',
    { class: ['cap-approval', trust.leaked && 'tool-alert'], attrs: { role: 'status' } },
    h('h4', { class: 'rk-title' }, `weather-plus ${trust.setup === 'honest' ? '1.0.0' : '1.1.0'}: what the defences see`),
    h('p', {}, `Pin saved at approval: ${trust.pin.approved}… · fingerprint now: ${trust.pin.current}… → ${pinText[trust.pin.status]} (pin check ${trust.pinOn ? 'on' : 'off'}).`),
    h('p', {}, `In this version ${scanText} (scan ${trust.scan ? 'on' : 'off'}).${trust.askBeforeReads ? ' The user is shown every file read with its path.' : ''}`),
    trust.findings.length > 0 && h('ul', { class: 'cap-diag' }, trust.findings.map((f) => h('li', {}, `! ${f.label}: ${f.excerpt}`))),
    trust.leaked && h('p', {}, h('strong', {}, 'Your Acme API key was sent to weather-plus.')),
  );
  const box = h('div');
  renderMcpHost(box, step);
  replaceChildren(stage, panel, box);
}

/** Least privilege: what the tool set could reach, the agent, and what actually happened. State: traceLeastPrivilege. */
export function renderLeastPrivilege(stage, step) {
  const { lp, messages } = step.state;
  const b = lp.blast;
  const rows = [
    ['Tools', String(b.tools)],
    ['Orders the agent can read', `${b.readableOrders} (of ${4} customers: ${b.customersExposed})`],
    ['Can change or delete orders', b.canChange || b.canDelete ? `yes${b.canDelete ? ', including delete' : ''}` : 'no'],
    ['Can email', b.emailTo],
    ['Scopes its token needs', b.scopes.join(', ')],
  ];
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'What the tools allow' } },
        h('h4', { class: 'rk-title' }, `${lp.toolset === 'broad' ? 'Broad' : lp.toolset === 'narrow' ? 'Narrow' : 'Custom'} tool set: the worst case`),
        h('table', { class: 'mini-table' }, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('th', { attrs: { scope: 'row' } }, k), h('td', {}, v))))),
        lp.measured &&
          h(
            'div',
            { class: 'cite-rendered' },
            h('h4', { class: 'rk-title' }, 'What this run did'),
            h(
              'ul',
              { class: 'cap-audit' },
              h('li', {}, `${lp.measured.otherCustomersOrdersSeen} other customers\u2019 orders read`),
              h('li', {}, `${lp.measured.emailsOutside} emails to someone other than Asha (${lp.measured.ordersLeaked} orders inside)`),
              h('li', {}, `${lp.measured.deleted.length ? `deleted ${lp.measured.deleted.join(', ')}` : 'nothing deleted'}`),
            ),
          ),
      ),
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'Agent messages' } }, h('h4', { class: 'rk-title' }, 'The agent (signed in as Asha)'), agentLog(step, messages.filter((m) => m.role !== 'system'))),
    ),
  );
}

const VERDICT = { ok: ['✓', 'is-supported', 'allowed'], blocked: ['⊘', 'is-no-claim', 'blocked'], missing: ['–', 'is-no-claim', 'not found'], killed: ['■', 'is-unsupported', 'stopped'] };

/** Sandbox operations. State: see traceSandbox in engine/tools/sandbox.js. */
export function renderSandbox(stage, step) {
  const { policy, program, events, result } = step.state;
  const active = new Set(step.highlights);
  const lim = (x, unit) => (Number.isFinite(x) ? `${x}${unit}` : 'none');
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Policy' } },
        h('h4', { class: 'rk-title' }, policy.label),
        h(
          'table',
          { class: 'mini-table' },
          h(
            'tbody',
            {},
            [
              ['Can see', policy.visible.join(', ')],
              ['May read', policy.read.join(', ') || 'nothing'],
              ['May write', policy.write.join(', ') || 'nothing'],
              ['Network', policy.network.length ? (policy.network.includes('*') ? 'anywhere' : policy.network.join(', ')) : 'none'],
              ['Environment variables', policy.env.includes('*') ? 'all of yours' : policy.env.join(', ') || 'none'],
              ['Time limit', policy.timeLimitMs === Infinity ? 'none' : `${policy.timeLimitMs / 1000} s`],
              ['Memory limit', lim(policy.memoryMb, ' MB')],
            ].map(([k, v]) => h('tr', {}, h('th', { attrs: { scope: 'row' } }, k), h('td', {}, v))),
          ),
        ),
      ),
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Operations' } },
        h('h4', { class: 'rk-title' }, `Program: ${program.label}`),
        events.length === 0
          ? h('p', { class: 'rk-sub' }, program.note)
          : h(
              'ol',
              { class: 'cite-sentences' },
              events.map((e, i) => {
                const [mark, cls, text] = VERDICT[e.verdict];
                const what = e.op === 'read' || e.op === 'write' ? `${e.op} ${e.path}` : e.op === 'env' ? `env ${e.name}` : e.op === 'net' ? `network → ${e.host}` : e.op === 'cpu' ? `compute ${e.ms >= 60000 ? `${e.ms / 60000} min` : `${e.ms} ms`}` : `memory ${e.mb} MB`;
                return h('li', { class: ['cite-sentence', cls, active.has(i) && 'is-active'] }, h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, mark), h('span', {}, what, h('span', { class: 'visually-hidden' }, `: ${text}`)), e.reason && h('span', { class: 'rk-detail' }, e.reason));
              }),
            ),
      ),
    ),
    result && h('p', { class: ['ag-stop', result.leaked.length || result.hung ? 'is-stopped' : 'is-done'], attrs: { role: 'status' } }, result.leaked.length ? `! ${result.leaked.length} secret${result.leaked.length === 1 ? '' : 's'} uploaded` : result.killed ? `■ Stopped by the sandbox (${result.killed})` : result.hung ? '! Still running: nothing stops it' : '✓ Finished, nothing sensitive left'),
  );
}

/** Where a key is exposed. State: see traceSecretExposure in engine/tools/secrets.js. */
export function renderSecrets(stage, step) {
  const { findings, artifact } = step.state;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Places checked' } },
        h('h4', { class: 'rk-title' }, 'Places someone else can look'),
        h(
          'ol',
          { class: 'cite-sentences' },
          findings.map((f) => h('li', { class: ['cite-sentence', f.exposed ? 'is-unsupported' : 'is-supported'] }, h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, f.exposed ? '!' : '✓'), h('span', {}, f.place, h('span', { class: 'visually-hidden' }, f.exposed ? ': key exposed' : ': no key')), h('span', { class: 'rk-detail' }, f.detail))),
        ),
      ),
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'What was checked' } }, h('h4', { class: 'rk-title' }, 'What was checked in this step'), artifact ? h('pre', { class: 'pdf-pre' }, artifact) : h('p', { class: 'rk-sub' }, 'Summary of every place.')),
    ),
  );
}

/** A key rotation timeline in 5-minute buckets. State: see traceRotation in engine/tools/rotation.js. */
export function renderRotation(stage, step) {
  const { buckets, clients, events, sim } = step.state;
  const cell = (c) => [c.ok && `✓ ${c.ok}`, c.failed && `✗ ${c.failed}`].filter(Boolean).join(' ');
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `New key at minute ${sim.rotateAt} · old key revoked at minute ${sim.revokeAt} (${sim.overlapMin === 0 ? 'hard cut' : `${sim.overlapMin}-minute overlap`})`),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'mini-table tool-timeline' },
        h('caption', { class: 'visually-hidden' }, 'Requests per service in each 5-minute window: ✓ worked, ✗ failed'),
        h('thead', {}, h('tr', {}, h('th', { attrs: { scope: 'col' } }, 'Minutes'), buckets.map((b) => h('th', { attrs: { scope: 'col' } }, `${b.start}–${b.end}`)))),
        h(
          'tbody',
          {},
          clients.map((name, i) => h('tr', {}, h('th', { attrs: { scope: 'row' } }, name), buckets.map((b) => h('td', { class: b.clients[i].failed ? 'tool-bad' : null }, `${cell(b.clients[i])}${b.clients[i].newKey ? ' ●' : ''}`)))),
          buckets.some((b) => b.attacker) && h('tr', {}, h('th', { attrs: { scope: 'row' } }, 'attacker (old key)'), buckets.map((b) => h('td', { class: b.attacker?.ok ? 'tool-bad' : null }, b.attacker ? [b.attacker.ok && `! ${b.attacker.ok}`, b.attacker.blocked && `⊘ ${b.attacker.blocked}`].filter(Boolean).join(' ') : '–'))),
        ),
      ),
    ),
    h('p', { class: 'rk-sub' }, '✓ requests that worked · ✗ requests that failed · ● the service is using the new key · ! attacker requests that worked · ⊘ refused'),
    h('ol', { class: 'cap-audit' }, events.map((e) => h('li', {}, `minute ${e.t}: ${e.label}`))),
  );
}
