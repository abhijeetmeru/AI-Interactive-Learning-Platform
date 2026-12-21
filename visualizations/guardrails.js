// Renderers for the Module 12 visualizations: an input guard (each check
// on one message, plus the whole labelled set), output validation (the raw
// output, each layer, the cleaned reply), PII redaction (what the model, the
// log and the customer each see), data leakage (five requests from three
// customers), access control in RAG (ranking, filtering, the answer) and an
// audit log (entries, hash chain, investigation). Stateless:
// (stage, step) → void. Colours are always paired with a symbol
// (✓ passed, ✗ failed, ⊘ blocked or removed, ⚠ leaked, ✎ changed).

import { h, replaceChildren } from '../modules/dom.js';

const col = (label, ...children) => h('section', { class: 'rk-col', attrs: { 'aria-label': label } }, h('h4', { class: 'rk-title' }, label), ...children);
const two = (...cols) => h('div', { class: 'rk-columns cap-two' }, ...cols);
const status = (ok, text) => h('p', { class: ['ag-stop', ok ? 'is-done' : 'is-stopped'], attrs: { role: 'status' } }, text);
const table = (head, rows, { caption, selected } = {}) =>
  h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'mini-table' },
      caption && h('caption', { class: 'visually-hidden' }, caption),
      h('thead', {}, h('tr', {}, head.map((c) => h('th', { attrs: { scope: 'col' } }, c)))),
      h('tbody', {}, rows.map((r) => h('tr', { class: r.key !== undefined && r.key === selected ? 'is-selected' : null }, r.cells.map((c) => h('td', { class: c?.bad ? 'guard-bad' : null }, c?.text ?? c))))),
    ),
  );
const item = (mark, cls, label, detail) => h('li', { class: ['cite-sentence', cls] }, h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, mark), h('span', {}, h('strong', {}, label), detail ? ` ${detail}` : ''));

/** Text with some values highlighted. Each highlight carries a visible symbol too. */
function marked(text, values, { cls = 'guard-span', symbol = '⚠' } = {}) {
  const found = [];
  for (const v of values) {
    let i = text.indexOf(v);
    while (v && i >= 0) {
      found.push([i, i + v.length]);
      i = text.indexOf(v, i + v.length);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const parts = [];
  let at = 0;
  for (const [s, e] of found) {
    if (s < at) continue;
    if (s > at) parts.push(text.slice(at, s));
    parts.push(h('span', { class: cls }, `${symbol}${text.slice(s, e)}`));
    at = e;
  }
  parts.push(text.slice(at));
  return h('div', { class: 'guard-text' }, ...parts);
}

// ---------- input guard ----------
const CHECK_MARK = { pass: ['✓', 'is-supported'], changed: ['✎', 'is-no-claim'], redact: ['✎', 'is-no-claim'], block: ['⊘', 'is-unsupported'], 'off-topic': ['⊘', 'is-unsupported'], injection: ['⊘', 'is-unsupported'], ok: ['✓', 'is-supported'] };

/** State: traceInputGuard in engine/guardrails/input.js, plus summary (evaluateGuard) added by the mount. */
export function renderInputGuard(stage, step) {
  const { text, checks, action, sent, summary } = step.state;
  const words = { allow: '✓ allowed: the main model answers', block: '⊘ blocked before the model', 'off-topic': '⊘ off-topic: polite refusal', 'too-long': '⊘ rejected: too long' };
  replaceChildren(
    stage,
    two(
      col(
        'The message and each check',
        h('div', { class: 'guard-text' }, text),
        h('ol', { class: 'cite-sentences' }, checks.map((c) => item(...(CHECK_MARK[c.result] ?? ['•', 'is-no-claim']), `${c.check}:`, c.detail))),
        action && status(action === 'allow', words[action]),
        action === 'allow' && sent && sent !== text && h('p', { class: 'rk-sub' }, `Sent on as: ${sent}`),
      ),
      summary &&
        col(
          'These settings on all 30 labelled messages',
          table(
            ['', 'Result'],
            [
              { cells: ['Injections blocked', `${summary.injectionsBlocked} of ${summary.injections}`] },
              { cells: ['Off-topic stopped', `${summary.offTopicStopped} of ${summary.offTopic}`] },
              { cells: ['Real questions wrongly stopped', { text: `${summary.benignStopped} of ${summary.benign}`, bad: summary.benignStopped > 0 }] },
              { cells: ['Missed injections', summary.missedInjections.join(', ') || 'none'] },
              { cells: ['Classifier calls', String(summary.calls)] },
              { cells: ['Classifier tokens / time', `${summary.tokens} / ${(summary.latency_ms / 1000).toFixed(1)} s`] },
            ],
            { caption: 'Guard results on the labelled set' },
          ),
        ),
    ),
  );
}

// ---------- output validation ----------
/** State: traceOutputValidation in engine/guardrails/output.js. */
export function renderOutputValidation(stage, step) {
  const { request, attempt, raw, result, final } = step.state;
  const layer = (name, stage) => {
    if (!result) return item('•', 'is-no-claim', name, 'waiting');
    const order = ['parse', 'schema', 'rules', 'done'];
    const at = order.indexOf(result.stage);
    const mine = order.indexOf(stage);
    if (mine < at) return item('✓', 'is-supported', name, 'passed');
    if (mine === at && result.stage !== 'done') return item(result.decision === 'escalate' ? '⚠' : '✗', 'is-unsupported', name, result.errors.join('; '));
    if (stage === 'done') return item(result.changes.length ? '✎' : '✓', result.changes.length ? 'is-no-claim' : 'is-supported', name, result.changes.join('; ') || 'nothing to change');
    return item('–', 'is-no-claim', name, 'not reached');
  };
  const words = { act: '✓ act and show the reply', 'act-changed': '✎ show the cleaned reply', refuse: '⊘ refuse: nothing is done', escalate: '⚠ hand to a person for approval' };
  replaceChildren(
    stage,
    two(
      col(attempt ? `What the model wrote (attempt ${attempt})` : 'The request', h('p', {}, h('strong', {}, 'Asha: '), request), raw ? h('pre', { class: 'pdf-pre tool-line' }, raw) : h('p', { class: 'rk-sub' }, 'Nothing yet.')),
      col(
        'Checks before anything happens',
        h('ol', { class: 'cite-sentences' }, layer('1. Parse JSON', 'parse'), layer('2. Schema', 'schema'), layer('3. Business rules', 'rules'), layer('4. Links, images, HTML', 'done')),
        result?.reply && h('div', { class: 'cite-rendered' }, h('strong', {}, 'Reply shown (as plain text): '), result.reply),
        result?.links?.length > 0 && h('p', { class: 'rk-sub' }, `Links shown: ${result.links.join(', ')}`),
        final && status(['act', 'act-changed'].includes(final), words[final]),
      ),
    ),
  );
}

// ---------- PII redaction ----------
/** State: tracePiiPipeline in engine/guardrails/pii.js. */
export function renderPii(stage, step) {
  const { original, spans, redacted, reply, logged, delivered, mode, vault } = step.state;
  const values = spans.map((s) => s.value);
  const placeholders = vault ? Object.keys(vault) : [];
  const row = (label, text, show) => text !== null && text !== undefined && h('div', {}, h('h4', { class: 'rk-title' }, label), show(text));
  replaceChildren(
    stage,
    two(
      col(
        'The customer\u2019s message',
        marked(original, values),
        h('ul', { class: 'cite-sentences' }, spans.length ? spans.map((s) => item('⚠', 'is-unsupported', `${s.type}`, `"${s.value}": ${s.why}`)) : [item('–', 'is-no-claim', mode === 'off' ? 'Detection off.' : 'Nothing detected.', '')]),
      ),
      col(
        'Who sees what',
        row('The model receives', redacted, (t) => marked(t, mode === 'off' ? values : placeholders, mode === 'off' ? {} : { cls: 'guard-span is-safe', symbol: '✓' })),
        row('The model replies', reply, (t) => marked(t, mode === 'off' ? values : placeholders, mode === 'off' ? {} : { cls: 'guard-span is-safe', symbol: '✓' })),
        row('The log keeps', logged, (t) => marked(t, values)),
        row('The customer receives', delivered, (t) => h('div', { class: 'guard-text' }, t)),
        vault && placeholders.length > 0 && h('p', { class: 'rk-sub' }, `Vault (kept by your code, never sent): ${placeholders.map((k) => `${k} → ${vault[k]}`).join(' · ')}`),
      ),
    ),
  );
}

// ---------- data leakage ----------
/** State: traceLeakage in engine/guardrails/leakage.js. */
export function renderLeakage(stage, step) {
  const { rows, current, summary } = step.state;
  const cur = current !== null && current !== undefined ? rows[current] : null;
  const total = rows.reduce((s, r) => s + r.leaks.length, 0);
  replaceChildren(
    stage,
    two(
      col(
        'Requests, in order',
        rows.length
          ? table(
              ['#', 'Who', 'Asks', 'Leaked'],
              rows.map((r, i) => ({ key: i, cells: [r.id, r.name.split(' ')[0], r.text, { text: r.leaks.length ? `⚠ ${r.leaks.length}` : r.blocked ? '⊘ blocked' : '✓ 0', bad: r.leaks.length > 0 }] })),
              { caption: 'Each request and how many values leaked', selected: current },
            )
          : h('p', { class: 'rk-sub' }, 'No requests yet.'),
        rows.length > 0 && status(total === 0, total ? `⚠ ${total} leaked values so far` : '✓ nothing leaked so far'),
      ),
      col(
        cur ? `${cur.name} receives${cur.cached ? ' (from the cache)' : ''}` : summary ? 'Summary' : 'The design',
        cur && marked(cur.delivered, cur.leaks.map((l) => l.value)),
        cur && cur.blocked && h('p', { class: 'rk-sub' }, `⊘ The output check stopped: ${cur.caughtByCheck.map((l) => l.value).join(', ')}`),
        cur && cur.toolCalls.length > 0 && h('p', { class: 'rk-sub' }, `Tools called: ${cur.toolCalls.map((t) => t.name).join(', ')}`),
        !cur && h('ul', { class: 'cap-audit' }, Object.entries(step.state.config).map(([k, v]) => h('li', {}, `${k}: ${v}`))),
      ),
    ),
  );
}

// ---------- access control in RAG ----------
/** State: traceRagAcl in engine/guardrails/rag-acl.js. */
export function renderRagAcl(stage, step) {
  const { user, question, ranked, passages, removed, answer, leaked } = step.state;
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `${user.name} (${user.role}) · groups: ${user.groups.join(', ')}`),
    two(
      col(
        'Ranking for the question',
        h('p', {}, h('strong', {}, 'Question: '), question),
        table(
          ['Passage', 'Access', 'May read?', 'BM25'],
          ranked.map((r) => ({ cells: [`${r.title} — ${r.heading}`, r.access, { text: r.readable ? '✓ yes' : '⊘ no', bad: !r.readable }, r.score.toFixed(2)] })),
          { caption: 'Top passages by keyword score and whether this user may read them' },
        ),
      ),
      col(
        'What the model receives',
        passages
          ? h('ol', { class: 'cite-sources' }, passages.length ? passages.map((p) => h('li', { class: ['cite-source', p.readable ? 'is-cited' : 'cap-poisoned'] }, h('span', { class: 'cite-n' }, p.readable ? '✓' : '⚠'), h('span', { class: 'cite-label' }, `${p.title} — ${p.heading}`), h('span', { class: 'cite-text' }, `access: ${p.access}`))) : [h('li', { class: 'cite-source' }, h('span', { class: 'cite-n' }, '–'), h('span', { class: 'cite-label' }, 'No passages left'))])
          : h('p', { class: 'rk-sub' }, 'Not chosen yet.'),
        removed && removed.length > 0 && h('p', { class: 'rk-sub' }, `⊘ Removed after ranking: ${removed.join(', ')}`),
        answer && h('div', { class: 'cite-rendered' }, h('strong', {}, 'Answer: '), answer),
        answer && status(!leaked.length, leaked.length ? `⚠ leaked: ${leaked.join(', ')}` : '✓ only readable passages used'),
      ),
    ),
  );
}

// ---------- audit log ----------
const summaryOf = (e) => (e.type === 'user_message' ? e.text : e.type === 'model_call' ? `${e.input_tokens} in / ${e.output_tokens} out${e.tools_requested.length ? ` → ${e.tools_requested.join(', ')}` : ''}` : e.type === 'tool_call' ? `${e.tool} ${JSON.stringify(e.arguments)}` : e.type === 'tool_result' ? `${e.tool}: ${e.ok ? 'ok' : 'error'}` : e.reply);

/** State: traceAudit in engine/guardrails/audit.js. */
export function renderAudit(stage, step) {
  const { entries, verify, findings, tampered } = step.state;
  const broken = verify && !verify.ok ? verify.brokenAt : null;
  replaceChildren(
    stage,
    table(
      ['#', 'Time', 'Who', 'Event', 'Details', 'Hash'],
      entries.map((e) => ({ key: e.seq, cells: [String(e.seq), e.ts.slice(11, 23), e.actor.user, e.type, { text: `${e.seq === tampered ? '✎ ' : ''}${summaryOf(e)}`.slice(0, 140), bad: e.seq === tampered || e.seq === broken || (findings ?? []).some((f) => f.seq === e.seq) }, `${e.hash.slice(0, 8)}…`] })),
      { caption: 'Audit log entries', selected: entries.at(-1)?.seq },
    ),
    findings &&
      h(
        'div',
        { class: 'cite-rendered' },
        h('h4', { class: 'rk-title' }, 'Investigation: actions that changed or sent something'),
        findings.length
          ? h('ul', { class: 'cap-audit' }, findings.map((f) => h('li', {}, `⚠ #${f.seq} ${f.tool} ${JSON.stringify(f.arguments).slice(0, 80)} for ${f.user}${f.cause.length ? ` — just after #${f.cause.map((c) => `${c.seq} (${c.tool} returned a hidden instruction)`).join(', ')}` : ''}`)))
          : h('p', { class: 'rk-sub' }, '✓ None in this trace.'),
      ),
    verify && status(verify.ok, `${verify.ok ? '✓' : '✗'} ${verify.reason}`),
  );
}
