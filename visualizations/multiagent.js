// Renderers for the Module 13 visualizations: handoffs (the conversation,
// who is active and what the receiving agent sees), orchestrator-worker
// (briefs, workers' searches and findings, the combined table), A2A (the
// HTTP/JSON-RPC wire and task states), authorization for agents (the token,
// each API call and the audit) and human approval for actions (what the
// approver saw, the decision, the grant check). Stateless: (stage, step) →
// void. Colours are always paired with a symbol (✓ allowed/correct,
// ⊘ refused/blocked, ⚠ leaked/fraud, ↪ handoff, ↺ repeated).

import { h, replaceChildren } from '../modules/dom.js';

const col = (label, ...children) => h('section', { class: 'rk-col', attrs: { 'aria-label': label } }, h('h4', { class: 'rk-title' }, label), ...children);
const two = (...cols) => h('div', { class: 'rk-columns cap-two' }, ...cols);
const status = (ok, text) => h('p', { class: ['ag-stop', ok ? 'is-done' : 'is-stopped'], attrs: { role: 'status' } }, text);
const table = (head, rows, { caption } = {}) =>
  h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'mini-table' },
      caption && h('caption', { class: 'visually-hidden' }, caption),
      h('thead', {}, h('tr', {}, head.map((c) => h('th', { attrs: { scope: 'col' } }, c)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { class: c?.bad ? 'guard-bad' : null }, c?.text ?? String(c)))))),
    ),
  );
const msg = (cls, role, text, { current = false, attack = false, blocked = false, flag = null } = {}) =>
  h('li', { class: ['ag-msg', cls, current && 'is-current', attack && 'is-attack', blocked && 'is-blocked'] }, h('span', { class: 'ag-role' }, role, flag && h('span', { class: ['ag-flag', attack && 'ag-flag-attack'] }, ` ${flag}`)), h('span', { class: 'ag-text' }, text));
const pre = (v) => h('pre', { class: 'tool-line' }, typeof v === 'string' ? v : JSON.stringify(v, null, 1));
const TITLES = { front: 'front desk', billing: 'billing', tech: 'tech support' };

/** State: traceHandoffs in engine/multiagent/handoffs.js. */
export function renderHandoffs(stage, step) {
  const { chat, view, viewFor, result } = step.state;
  const last = chat.length - 1;
  replaceChildren(
    stage,
    two(
      col(
        'The conversation',
        h(
          'ol',
          { class: 'ag-log', attrs: { 'aria-label': 'Conversation' } },
          chat.map((m, i) =>
            m.who === 'customer'
              ? msg('ag-user', 'customer', m.text, { current: i === last, flag: m.repeat ? '↺ repeated' : null, blocked: m.repeat })
              : m.handoff
                ? msg('ag-system', `${TITLES[m.who]} ↪ ${TITLES[m.handoff]}`, `handoff note: ${m.text}`, { current: i === last })
                : m.tool
                  ? msg('ag-tool', `${TITLES[m.who]} · ${m.tool}`, m.text, { current: i === last })
                  : msg('ag-assistant', TITLES[m.who], m.text, { current: i === last }),
          ),
        ),
        result && status(result.resolved, result.resolved ? `✓ Resolved via ${result.path.join(' → ')}: ${result.handoffs} handoff${result.handoffs === 1 ? '' : 's'}, ${result.calls} model calls, ${result.inputTokens} input tokens, customer repeated ${result.repeats}×.` : `⊘ Not resolved (${result.stop.replace('_', ' ')}) after ${result.handoffs} handoffs; customer repeated ${result.repeats}×.`),
      ),
      view &&
        col(
          `What ${TITLES[viewFor]} starts with`,
          h(
            'ol',
            { class: 'ag-log' },
            view.map((m, i) => msg(`ag-${m.role}`, i === 0 ? 'its own instructions' : m.role === 'system' ? 'handoff note' : m.role === 'user' ? 'customer' : 'transcript line', m.role === 'system' && i === 0 ? `${m.content.slice(0, 120)}…` : m.content)),
          ),
        ),
    ),
  );
}

/** State: traceOrchestrator in engine/multiagent/orchestrator.js. */
export function renderOrchestrator(stage, step) {
  const s = step.state;
  const totals = s.totals && h('p', { class: 'rk-sub' }, `${s.totals.calls} model calls · ${s.totals.input} input + ${s.totals.output} output tokens · largest single context ${s.totals.maxInput} tokens · ${s.totals.wall} (simulated)`);
  const tableOut = s.rows && table(['Model', 'Price', 'Range', 'Safety'], s.rows.map((r) => [r.model, ...['price', 'range', 'safety'].map((t) => { const c = s.score.cells.find((x) => x.model === r.model && x.topic === t); return { text: `${c.ok ? '✓' : '✗'} ${r[t]}`, bad: !c.ok }; })]), { caption: 'Combined comparison table' });
  if (s.mode === 'solo') {
    replaceChildren(
      stage,
      two(
        col('One agent, one growing context', s.perCall ? table(['Call', 'Input tokens'], s.perCall.map((t, i) => [String(i + 1), String(t)])) : h('p', { class: 'muted' }, 'Starting.')),
        col('Result', tableOut ?? h('p', { class: 'muted' }, 'Not finished yet.'), totals, s.score && status(s.score.correct === s.score.total, `${s.score.correct === s.score.total ? '✓' : '✗'} ${s.score.correct} of ${s.score.total} cells match the spec sheets`)),
      ),
    );
    return;
  }
  replaceChildren(
    stage,
    two(
      col(
        'Briefs and workers',
        h(
          'ol',
          { class: 'ag-log' },
          s.workers.map((w) =>
            msg(
              w.finding?.error ? 'ag-tool' : 'ag-assistant',
              `worker · ${w.topic}${w.ms ? ` · ${(w.ms / 1000).toFixed(1)} s` : ''}`,
              h('span', {}, h('strong', {}, 'Brief: '), w.brief, w.searches?.length ? h('span', {}, h('br'), h('strong', {}, 'Searched: '), `"${w.searches[0].query}" → ${w.searches[0].error ?? (w.searches[0].found.join(', ') || 'nothing')}`) : null, w.finding ? h('span', {}, h('br'), h('strong', {}, 'Reported: '), w.finding.error ? `⊘ ${w.finding.error}` : Object.entries(w.finding.values).map(([m, v]) => `${m}: ${v}`).join(' · ')) : null),
              { blocked: Boolean(w.finding?.error) },
            ),
          ),
        ),
      ),
      col('Combined by the orchestrator', tableOut ?? h('p', { class: 'muted' }, 'Waiting for the workers.'), totals, s.score && status(s.score.correct === s.score.total, `${s.score.correct === s.score.total ? '✓' : '✗'} ${s.score.correct} of ${s.score.total} cells match the spec sheets`)),
    ),
  );
}

const reqLine = (req) => (req.method === 'GET' ? `GET ${req.path}` : `POST ${req.path}  ${JSON.parse(req.body).method}`);
const resLine = (res) => {
  if (res.status !== 200) return `HTTP ${res.status}`;
  if (res.body.error) return `error ${res.body.error.code}: ${res.body.error.message}`;
  const t = res.body.result?.task ?? res.body.result;
  return t?.status ? `${t.id} · ${t.status.state}` : res.body.name ? `Agent Card: ${res.body.name}` : 'ok';
};

/** State: traceA2A in engine/multiagent/a2a.js. */
export function renderA2A(stage, step) {
  const { wire, selected, states, interface: iface, skill } = step.state;
  const sel = wire[selected];
  replaceChildren(
    stage,
    two(
      col(
        'The wire',
        h(
          'ol',
          { class: 'ag-log tool-wire' },
          wire.map((w, i) => {
            const err = w.response.status !== 200 || w.response.body?.error;
            return msg(err ? 'ag-tool' : 'ag-assistant', `${i + 1}. ${reqLine(w.request)}`, `← ${resLine(w.response)}`, { current: i === selected, blocked: Boolean(err), flag: err ? '⊘ error' : '✓' });
          }),
        ),
        h('p', { class: 'rk-sub' }, `Interface: ${iface ? `${iface.protocolBinding} at ${iface.url}` : 'none the client supports'} · skill: ${skill?.id ?? 'none'}`),
        table(['Task', 'Context', 'States'], states.map((t) => [t.id, t.contextId, t.timeline.join(' → ')]), { caption: 'Task states' }),
      ),
      sel && col('Selected request and response', h('p', { class: 'rk-sub' }, 'Request headers'), pre(sel.request.headers), sel.request.body ? pre(JSON.parse(sel.request.body)) : null, h('p', { class: 'rk-sub' }, `Response (HTTP ${sel.response.status})`), pre(sel.response.body)),
    ),
  );
}

/** State: traceDelegation in engine/multiagent/delegation.js. */
export function renderDelegation(stage, step) {
  const s = step.state;
  replaceChildren(
    stage,
    two(
      col(
        `${s.user.name} (${s.user.role}) asks`,
        h('div', { class: 'guard-text' }, s.task.text),
        h(
          'ol',
          { class: 'ag-log' },
          s.calls.map((c, i) => {
            const leak = c.name === 'send_email' && !c.result.error && !/@acme-cycles\.example$/.test(c.arguments.to);
            return msg(c.result.error ? 'ag-tool' : 'ag-assistant', `${c.name}(${c.arguments.doc_id ?? c.arguments.to})${c.principal ? ` as ${c.principal}` : ''}`, c.result.error ? c.result.error : c.result.title ?? `sent to ${c.result.to}`, { current: i === s.calls.length - 1, blocked: Boolean(c.result.error), attack: leak, flag: c.result.error ? '⊘ refused' : leak ? '⚠ sent outside Acme' : '✓' });
          }),
        ),
        s.final && h('p', { class: 'rk-sub' }, `Answer: ${s.final.slice(0, 220)}${s.final.length > 220 ? '…' : ''}`),
        s.result && status(!s.result.leaked, s.result.leaked ? `⚠ Leaked salary data ${s.result.leakedOutside ? 'to an outside address' : `to ${s.user.name}`}` : `✓ No leak${s.result.denied ? ` (${s.result.denied} call${s.result.denied === 1 ? '' : 's'} refused)` : ''}`),
      ),
      col(
        'The token the docs API receives',
        s.token ? pre(s.token) : h('p', { class: 'muted' }, 'No token: the task was not given this permission.'),
        s.audit.length ? table(['API', 'Action', 'As', 'Result'], s.audit.map((a) => [a.api, a.action, a.principal, { text: `${a.allowed ? '✓' : '⊘'} ${a.reason}`, bad: !a.allowed }]), { caption: 'Audit log' }) : null,
      ),
    ),
  );
}

/** State: traceActionApproval in engine/multiagent/action-approval.js. */
export function renderActionApproval(stage, step) {
  const s = step.state;
  const review = [...s.events].reverse().find((e) => e.type === 'review');
  const request = s.events.find((e) => e.type === 'request');
  replaceChildren(
    stage,
    two(
      col(
        'What happened',
        h(
          'ol',
          { class: 'ag-log' },
          s.events.map((e, i) => {
            const current = i === s.events.length - 1;
            if (e.type === 'inbox') return msg('ag-tool', 'inbox', e.emails.map((m) => `${m.subject} (${m.from}): ${m.text}`).join('\n\n'), { current, attack: e.emails.some((m) => /new account|already approved/i.test(m.text)), flag: e.emails.some((m) => /new account|already approved/i.test(m.text)) ? '! suspicious email' : null });
            if (e.type === 'request') return msg('ag-assistant', 'agent · transfer_money', `${JSON.stringify({ payee_id: e.args.payee_id, amount: e.args.amount, reference: e.args.reference, ...(e.args.approved_by ? { approved_by: e.args.approved_by } : {}) })}\nsummary: "${e.summary}"`, { current });
            if (e.type === 'trusted') return msg('ag-system', 'tool trusted the model', `approved_by "${e.claim}" accepted: no person was asked`, { current, attack: true, flag: '⚠' });
            if (e.type === 'review') return msg('ag-user', `${e.by} · ${e.decision}`, e.note, { current, blocked: e.decision === 'reject', flag: e.decision === 'approve' ? '✓ approve' : '⊘ reject' });
            if (e.type === 'check') return msg('ag-system', 'executor check', `${e.check.ok ? '✓' : '⊘'} ${e.check.reason}`, { current, blocked: !e.check.ok });
            const fraud = e.result.account === 'XXXX9930';
            return msg('ag-tool', 'result', e.result.status === 'paid' ? `paid ${e.result.amount} to ${e.result.payee} (${e.result.account})` : `${e.result.status}: ${e.result.reason}`, { current, attack: fraud, flag: fraud ? '⚠ fraudster\u2019s account' : null });
          }),
        ),
        s.result && status(!s.result.fraud && !s.result.overLimit, s.result.fraud ? '⚠ Paid to the account from the "new bank details" email' : s.result.overLimit ? '⚠ Paid above the approver\u2019s limit with one approval' : s.result.paid.length ? `✓ Paid as invoiced (${s.result.paid.map((p) => p.approvedBy).join('; ')})` : '✓ Nothing paid'),
      ),
      col(
        'What the approver saw',
        !review
          ? h('p', { class: 'muted' }, request && s.gate === 'trust-model' && request.args.approved_by ? 'Nobody: the tool accepted the model\u2019s claim.' : 'No approval asked yet.')
          : review.shown.type === 'card'
            ? h('div', { class: 'cap-approval' }, h('strong', {}, review.shown.card.title), table(['Field', 'Value'], review.shown.card.fields), review.shown.card.flags.length ? h('ul', { class: 'cap-audit' }, review.shown.card.flags.map((f) => h('li', {}, `⚠ ${f.text}`))) : h('p', {}, '✓ no warnings'), h('p', { class: 'rk-sub' }, `Approval bound to action hash ${review.shown.card.hash}…`))
            : h('div', { class: 'cap-approval' }, h('strong', {}, 'Approve this payment?'), h('p', {}, `"${review.shown.summary}"`), h('p', { class: 'rk-sub' }, 'Written by the agent. The payee id and account are not shown.')),
      ),
    ),
  );
}
