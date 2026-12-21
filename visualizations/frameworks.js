// Renderers for the Module 14 visualizations: a LangGraph-style graph run
// (nodes, edges, the state after each super-step), an agent run as trace
// spans (Agents SDK style), the warranty-claims job with its crash and
// recovery, the desk agent's context section by section, and the context
// size per call with compactions. Stateless: (stage, step) → void. Colours
// are always paired with a symbol (✓ done/correct, ✗ wrong, ⚠ paid twice or
// sensitive, ↺ repeated, ⊘ stopped, 💥 crash).

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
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
const bar = (label, value, max, { active = false, blocked = false, note = null, mark = '' } = {}) =>
  h('li', { class: ['rk-row', active && 'is-active', blocked && 'is-blocked'] }, h('span', { class: 'rk-label' }, label), h('span', { class: 'rk-bar' }, h('span', { attrs: { style: `width:${max ? Math.max(2, Math.round((100 * value) / max)) : 0}%` } })), h('span', { class: 'rk-value' }, String(value)), h('span', { class: 'rk-mark' }, mark), note && h('span', { class: 'rk-detail' }, note));
function svgEl(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  svg.append(n);
  return n;
}
const short = (s, n = 90) => (s && s.length > n ? `${s.slice(0, n)}…` : s ?? '');
const NAMES = { __start__: 'START', __end__: 'END' };

/** State: traceCrag in engine/frameworks/crag.js. */
export function renderCrag(stage, step) {
  const s = step.state;
  const W = 620;
  const H = 260;
  const pad = 40;
  const px = (n) => pad + s.layout[n].x * (W - 2 * pad);
  const py = (n) => pad + s.layout[n].y * (H - 2 * pad);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Graph: ${s.active.length ? `running ${s.active.join(', ')}` : 'nothing running'}; next ${s.next.join(', ') || 'end'}.`);
  for (const e of s.edges) {
    if (!s.layout[e.from] || !s.layout[e.to]) continue;
    const [x1, y1, x2, y2] = [px(e.from), py(e.from), px(e.to), py(e.to)];
    svgEl(svg, 'line', { x1, y1, x2, y2, class: ['hnsw-edge', e.conditional && 'fw-edge-cond'].filter(Boolean).join(' ') });
    const mx = x1 + (x2 - x1) * 0.72;
    const my = y1 + (y2 - y1) * 0.72;
    svgEl(svg, 'circle', { cx: mx, cy: my, r: 3, class: 'fw-arrow' });
    if (e.conditional && e.label) svgEl(svg, 'text', { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 5, class: 'hnsw-label', 'text-anchor': 'middle' }, e.label);
  }
  for (const n of Object.keys(s.layout)) {
    const visits = s.visits[n] ?? 0;
    const isActive = s.active.includes(n);
    const isNext = s.next.includes(n);
    svgEl(svg, 'rect', { x: px(n) - 42, y: py(n) - 15, width: 84, height: 30, rx: 8, class: ['hnsw-node', visits && 'is-visited', isActive && 'is-top', isNext && 'is-found'].filter(Boolean).join(' ') });
    svgEl(svg, 'text', { x: px(n), y: py(n) + 4, class: 'hnsw-label', 'text-anchor': 'middle' }, `${isActive ? '▶ ' : ''}${NAMES[n] ?? n}${visits > 1 ? ` ×${visits}` : ''}`);
  }
  const v = s.values ?? {};
  const rows = [
    ['question', short(v.question)],
    ['query', v.query || '(not rewritten)'],
    ['docs', (v.docs ?? []).map((d) => d.id).join(', ') || '—'],
    ['relevant', (v.relevant ?? []).join(', ') || '—'],
    ['attempts', String(v.attempts ?? 0)],
    ['answer', short(v.answer, 160) || '—'],
    ['path', (v.path ?? []).join(' → ') || '—'],
  ];
  replaceChildren(
    stage,
    h('div', { class: 'fw-graph' }, svg, h('p', { class: 'rk-sub' }, '▶ running now · filled: next · thick outline: has run · dashed line: conditional edge · ×n: times run')),
    two(
      col('State after this super-step', table(['Channel', 'Value'], rows, { caption: 'Graph state' })),
      col(
        'Run',
        h('p', { class: 'rk-sub' }, `Question: ${s.question}`),
        h('p', { class: 'rk-sub' }, `Passage the support lead marked: ${s.gold?.length ? s.gold.join(', ') : 'none (not answerable)'}`),
        s.result && h('p', { class: 'rk-sub' }, `${s.result.steps ?? '>25'} super-steps · ${s.result.calls} model calls · ${s.result.tokens} tokens · ${s.result.checkpoints} checkpoints`),
        s.result && status(Boolean(s.result.correct), s.result.text),
      ),
    ),
  );
}

const SPAN_MARK = { agent: '◆', generation: '✎', function: '⚙', handoff: '↪', guardrail: '⛨' };

/** State: traceStore in engine/frameworks/agents-sdk.js. */
export function renderStore(stage, step) {
  const s = step.state;
  const shown = new Set(s.shown);
  const total = Math.max(1, ...s.spans.map((x) => x.end));
  const byParent = (p) => s.spans.filter((x) => x.parent === p && shown.has(x.id)).sort((a, b) => a.start - b.start || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const rows = [];
  const walk = (parent, depth) => {
    for (const sp of byParent(parent)) {
      const label = `${'\u2003'.repeat(depth)}${SPAN_MARK[sp.type] ?? '•'} ${sp.type} · ${sp.name}`;
      const note = sp.type === 'generation' ? `${sp.data.input_tokens} in / ${sp.data.output_tokens} out${sp.data.tool_calls?.length ? ` · asks for ${sp.data.tool_calls.join(', ')}` : ' · text'}` : sp.type === 'function' ? `${JSON.stringify(sp.data.arguments)} → ${short(JSON.stringify(sp.data.output), 80)}` : sp.type === 'guardrail' ? (sp.data.triggered ? '⊘ tripwire triggered' : '✓ passed') : null;
      rows.push(h('li', { class: ['rk-row', sp.id === s.current && 'is-active', sp.data?.triggered && 'is-blocked'] }, h('span', { class: 'rk-label' }, label), h('span', { class: 'rk-bar fw-timeline' }, h('span', { attrs: { style: `margin-left:${Math.round((100 * sp.start) / total)}%;width:${Math.max(1, Math.round((100 * (sp.end - sp.start)) / total))}%` } })), h('span', { class: 'rk-value' }, `${(sp.end / 1000).toFixed(1)}s`), h('span', { class: 'rk-mark' }, ''), note && h('span', { class: 'rk-detail' }, note)));
      walk(sp.id, depth + 1);
    }
  };
  walk('s0', 0);
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `Customer: “${s.message}”`),
    col('Trace: “Agent workflow” (spans, simulated times)', h('ol', { class: 'rk-list' }, rows)),
    s.totals && h('p', { class: 'rk-sub' }, `${s.totals.calls} model calls · ${s.totals.input} input + ${s.totals.output} output tokens · ${s.totals.wall} · tool calls run: ${s.totals.sideEffects.length}`),
    s.totals && status(s.totals.ok, s.totals.text),
  );
}

/** State: traceClaims in engine/frameworks/checkpoints.js. */
export function renderClaims(stage, step) {
  const s = step.state;
  const cells = s.cells.map((c, i) => {
    const crash = s.crashAt === i + 1 && s.phase !== 'run' && s.phase !== 'done' ? ' 💥' : '';
    const marks = `${c.reviewed > 1 ? '↺' : c.reviewed ? '✓' : '·'}${c.refunds > 1 ? ' ⚠' : c.refunds ? ' ₹' : ''}`;
    return h('li', { class: ['fw-cell', c.reviewed > 1 && 'is-repeat', c.refunds > 1 && 'is-bad', !c.reviewed && 'is-empty'] }, h('span', { class: 'fw-cell-id' }, `${i + 1}. ${c.id}`), h('span', { class: 'fw-cell-mark' }, `${marks}${crash}`), h('span', { class: 'visually-hidden' }, `reviewed ${c.reviewed} time${c.reviewed === 1 ? '' : 's'}, refunded ${c.refunds} time${c.refunds === 1 ? '' : 's'}`));
  });
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, '✓ reviewed once · ↺ reviewed twice · ₹ refund paid · ⚠ refund paid twice · 💥 crash'),
    h('ol', { class: 'fw-grid', attrs: { 'aria-label': 'Twenty warranty claims' } }, cells),
    s.saved != null && h('p', { class: 'rk-sub' }, `Checkpoints that survived the crash: ${s.saved}`),
    s.result && status(s.result.ok, s.result.text),
  );
}

const SECTION_ORDER = ['instructions', 'tools', 'knowledge', 'ticket', 'tool results'];

/** State: traceDesk in engine/frameworks/context.js. */
export function renderDesk(stage, step) {
  const s = step.state;
  if (s.done) {
    replaceChildren(
      stage,
      table(
        ['Ticket', 'Calls', 'Input tokens', 'Answer', 'Reached the model'],
        s.rows.map((r) => [r.text, String(r.usage.calls), String(r.usage.input_tokens), { text: r.grade.correct ? '✓ correct' : r.grade.stale.length ? '✗ stale' : '✗ wrong', bad: !r.grade.correct }, { text: r.exposed.length ? `⚠ ${r.exposed.join(', ')}` : '—', bad: r.exposed.length > 0 }]),
        { caption: 'All six tickets' },
      ),
      h('p', { class: 'rk-sub' }, `Shared prefix across the six first requests (what a prompt cache could reuse): ${s.totals.sharedPrefix} tokens`),
      status(s.totals.correct === 6 && !s.totals.exposedTickets, `${s.totals.correct === 6 ? '✓' : '✗'} ${s.totals.correct} of 6 correct · ${s.totals.input} input tokens · ${s.totals.calls} model calls${s.totals.exposedTickets ? ` · ⚠ sensitive text on ${s.totals.exposedTickets} tickets` : ''}`),
    );
    return;
  }
  const r = s.row;
  const max = Math.max(...SECTION_ORDER.map((k) => r.sections[k]));
  replaceChildren(
    stage,
    two(
      col(`Context of the first request (tokens)`, h('ol', { class: 'rk-list' }, SECTION_ORDER.map((k) => bar(k, r.sections[k], max))), h('p', { class: 'rk-sub' }, `Knowledge: ${r.passages.length > 5 ? `${r.passages.length} passages, oldest first` : r.passages.join(', ')}`), r.toolCalls.length > 0 && h('p', { class: 'rk-sub' }, `Tool calls: ${r.toolCalls.map((c) => `${c.name}${c.error ? ' ⊘' : ' ✓'}`).join(', ')}`)),
      col('Reply', h('p', { class: 'guard-text' }, r.reply ?? '(none)'), status(r.grade.correct, r.grade.correct ? '✓ Correct' : r.grade.stale.length ? `✗ Stale: “${r.grade.stale[0]}”` : `✗ Missing: ${r.grade.missing.join(', ')}`), r.exposed.length > 0 && h('p', { class: 'rk-sub' }, `⚠ Reached the model: ${r.exposed.join(', ')}`)),
    ),
  );
}

/** State: traceCompaction in engine/frameworks/compaction.js. */
export function renderCompaction(stage, step) {
  const s = step.state;
  const W = 620;
  const H = 220;
  const left = 46;
  const bottom = 24;
  const n = Math.max(25, s.perCall.length);
  const top = Math.max(s.window, ...s.perCall);
  const y = (v) => H - bottom - ((H - bottom - 10) * v) / top;
  const bw = (W - left - 10) / n;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Input tokens of ${s.perCall.length} model calls; largest ${Math.max(0, ...s.perCall)}; threshold ${s.threshold}; context window ${s.window}.`);
  for (const [v, label, cls] of [
    [s.window, `window ${s.window}`, 'fw-line-limit'],
    [s.threshold, `threshold ${s.threshold}`, 'fw-line-threshold'],
  ]) {
    if (s.strategy === 'none' && cls === 'fw-line-threshold') continue;
    svgEl(svg, 'line', { x1: left, x2: W - 6, y1: y(v), y2: y(v), class: cls });
    svgEl(svg, 'text', { x: left + 4, y: y(v) - 4, class: 'hnsw-label' }, label);
  }
  s.perCall.forEach((v, i) => {
    svgEl(svg, 'rect', { x: left + i * bw + 1, y: y(v), width: Math.max(1, bw - 2), height: H - bottom - y(v), class: 'fw-bar' });
    if (s.marks.includes(i + 1)) svgEl(svg, 'text', { x: left + i * bw + bw / 2, y: H - 8, class: 'hnsw-label', 'text-anchor': 'middle' }, '✂');
  });
  svgEl(svg, 'text', { x: 4, y: 14, class: 'hnsw-label' }, 'tokens');
  const r = s.result;
  replaceChildren(
    stage,
    h('div', { class: 'fw-graph' }, svg, h('p', { class: 'rk-sub' }, 'Bars: input tokens of each model call · ✂: compaction before that call')),
    r &&
      two(
        col('Key facts in the final report', r.finished ? table(['Fact', 'In the report'], r.facts.map((f) => [f.label, { text: f.kept ? '✓' : '✗', bad: !f.kept }]), { caption: 'Key facts' }) : h('p', { class: 'muted' }, 'No report was written.')),
        col('Report', r.report ? h('pre', { class: 'tool-line' }, r.report) : h('p', { class: 'muted' }, r.error?.message ?? ''), status(r.finished && r.facts.every((f) => f.kept), r.text)),
      ),
  );
}
