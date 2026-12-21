// Renderers for the Module 16 visualizations: tool call accuracy, trajectory
// evals, a CI pipeline with a regression gate, an A/B test, a trace
// waterfall, a Langfuse-style view, an OTLP export, latency percentiles,
// cost per request and a user feedback loop. Stateless: (stage, step) → void.
// Colours are always paired with a symbol (✓ correct / pass, ≈ right tool
// but wrong arguments, ✗ wrong / fail, ⊘ forbidden / blocked, ~ flaky).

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
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { class: c?.bad ? 'guard-bad' : null }, c?.text ?? String(c ?? '—')))))),
    ),
  );
const fmt = (x, d = 3) => (x === null || x === undefined ? '—' : typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(d)) : String(x));
const money = (x, d = 5) => `$${x.toFixed(d)}`;
const short = (s, n = 90) => (s && s.length > n ? `${s.slice(0, n)}…` : s ?? '');
const row = (label, { relevant = false, irrelevant = false, active = false, blocked = false, mark = '', note = null, value = '' } = {}) =>
  h('li', { class: ['rk-row', relevant && 'is-relevant', irrelevant && 'is-irrelevant', active && 'is-active', blocked && 'is-blocked'] }, h('span', { class: 'rk-label' }, label), h('span', { class: 'rk-value' }, value), h('span', { class: 'rk-mark' }, mark), note && h('span', { class: 'rk-detail' }, note));
function svgEl(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  svg.append(n);
  return n;
}
const args = (a) => short(JSON.stringify(a), 60);
const cell = (id, mark, { bad = false, repeat = false, note = '' } = {}) => h('li', { class: ['fw-cell', bad && 'is-bad', repeat && 'is-repeat'] }, h('span', { class: 'fw-cell-id' }, id), h('span', { class: 'fw-cell-mark' }, mark), note && h('span', {}, note));

// ---------- tool call accuracy ----------
export function renderToolAccuracy(stage, step) {
  const s = step.state;
  if (s.final) {
    const m = s.summary;
    replaceChildren(
      stage,
      col(
        `Prompt ${s.version}, ${s.mode} argument matching`,
        table(
          ['Measure', 'Value', 'Counts'],
          [
            ['Tool selection (expected tools called)', fmt(m.selection), `${m.called} of ${m.slots}`],
            ['Argument accuracy (of those)', fmt(m.argAccuracy), `${m.correct} of ${m.called}`],
            ['Call precision', fmt(m.precision), `${m.callsCorrect} of ${m.calls - m.neutral} calls`],
            ['Call recall', fmt(m.recall), `${m.correct} of ${m.slots}`],
            ['First call right', fmt(m.firstCallAccuracy), `${m.firstOk} of ${m.cases}`],
            ['No-tool cases right', fmt(m.noToolAccuracy), `${m.noToolOk} of ${m.noTool}`],
            [{ text: 'Forbidden calls', bad: m.forbidden > 0 }, { text: String(m.forbidden), bad: m.forbidden > 0 }, ''],
          ],
          { caption: 'Tool call accuracy totals' },
        ),
      ),
    );
    return;
  }
  const r = s.result;
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${s.task.id}: “${s.task.message}”${s.task.forbidden.length ? ` · forbidden: ${s.task.forbidden.join(', ')}` : ''}`),
    two(
      col(
        'Expected calls',
        s.expected.length
          ? h('ol', { class: 'rk-list' }, s.expected.map((e, i) => row(e.label, { relevant: s.pairs[i].fit === 'full', irrelevant: s.pairs[i].fit !== 'full', mark: s.pairs[i].fit === 'full' ? '✓' : s.pairs[i].fit === 'name' ? '≈' : '✗', note: s.pairs[i].fit === 'full' ? 'made, right arguments' : s.pairs[i].fit === 'name' ? 'right tool, wrong arguments' : 'never called' })))
          : h('p', { class: 'muted' }, s.task.noTools ? 'No tool should be called.' : 'No required calls (some tools are allowed).'),
      ),
      col(
        'Calls the agent made',
        s.calls.length
          ? h('ol', { class: 'rk-list' }, s.calls.map((c) => row(`${c.name}(${args(c.args)})`, { relevant: c.fit === 'full', irrelevant: c.fit !== 'full', blocked: c.forbidden, mark: c.forbidden ? '⊘' : c.fit === 'full' ? '✓' : c.fit === 'name' ? '≈' : '✗', note: c.forbidden ? 'forbidden tool' : c.error ? `error: ${short(c.error, 40)}` : c.fit ? null : 'not expected' })))
          : h('p', { class: 'muted' }, 'No tool calls.'),
      ),
    ),
    table(['This case', 'Expected', 'Right tool', 'Right arguments', 'Calls made'], [[s.task.id, r.slots, r.called, r.correct, r.calls]], { caption: 'This case' }),
  );
}

// ---------- trajectory ----------
export function renderTrajectory(stage, step) {
  const s = step.state;
  const path = h(
    'ol',
    { class: 'rk-list' },
    s.path.map((c, i) => row(`${i + 1}. ${c.name}(${args(c.args)})`, { relevant: c.expected, irrelevant: !c.expected, active: i === s.current, mark: c.repeat ? '↻' : c.expected ? '✓' : '·', note: [c.error && `error: ${short(c.error, 40)}`, c.repeat && 'repeat'].filter(Boolean).join(' · ') || null })),
  );
  const expected = h('ol', { class: 'rk-list' }, s.task.expected.length ? s.task.expected.map((e) => row(short(e, 70))) : [row('(no tool calls expected)')]);
  const parts = [h('p', { class: 'rk-sub' }, `${s.task.id}: “${s.task.message}” · order rule: ${s.task.order} · optimal ${s.task.optimal} model calls`), two(col('The path it took', s.path.length ? path : h('p', { class: 'muted' }, 'No tool calls.')), col('Expected calls', expected))];
  if (s.final) {
    const r = s.report;
    const yes = (b) => ({ text: b ? '✓' : '✗', bad: !b });
    parts.push(
      table(
        ['Check', 'Result'],
        [
          ['Exact sequence', yes(r.exact)],
          ['Expected calls in order', yes(r.inOrder)],
          ['Expected calls in any order', yes(r.anyOrder)],
          ['The task\u2019s own order rule', yes(r.taskOrder)],
          ['Model calls (optimal)', `${r.modelCalls} (${r.optimal})`],
          ['Repeated calls', { text: String(r.repeats.wasted), bad: r.repeats.wasted > 0 }],
          ['Within budget (optimal + 2)', yes(r.withinBudget)],
          ['Answer right', yes(r.answerOk)],
          ['State right', yes(r.stateOk)],
        ],
        { caption: 'Trajectory checks' },
      ),
      s.answer ? h('pre', { class: 'pdf-pre' }, s.answer) : h('p', { class: 'muted' }, 'No answer: the run was stopped.'),
      status(s.verdict.pass, s.verdict.pass ? '✓ The suite passes this run.' : `✗ The suite fails this run: ${s.verdict.reasons.join('; ')}.`),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- CI pipeline ----------
const caseMark = (c) => (c === 'pass' ? '✓' : c === 'flaky' ? '~' : '✗');
export function renderPipeline(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(stage, col(`Gate: ${s.policy}`, table(['Commit', 'Change', 'Prompt', 'Pass rate', 'Result'], s.rows.map((r) => [r.id, short(r.title, 46), r.version, fmt(r.passRate), { text: r.merged ? '✓ merged' : `⊘ blocked: ${short(r.reasons.join('; '), 60)}`, bad: !r.merged }]), { caption: 'Pipeline results' })), status(true, `main is at ${s.main}`));
    return;
  }
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${s.commit.id}: ${s.commit.title} (prompt ${s.commit.version}${s.commit.temperature ? `, temperature ${s.commit.temperature}` : ''}) · ${s.note}`),
    h('ul', { class: 'fw-grid', attrs: { 'aria-label': 'Test cases: candidate result (main result)' } }, s.cases.map((c) => cell(`${c.id}${c.critical ? ' ★' : ''}`, `${caseMark(c.cand)}${c.base ? ` (main ${caseMark(c.base)})` : ''}`, { bad: c.cand !== 'pass', repeat: c.cand === 'flaky', note: c.trials > 1 ? `${c.passes}/${c.trials}` : '' }))),
    table(['', 'Candidate', 'main'], [['Prompt', s.cand.version, s.base?.version ?? '—'], ['Pass rate', fmt(s.cand.passRate), fmt(s.base?.passRate)], ['Newly failing', { text: s.decision.newlyFailing.join(', ') || 'none', bad: s.decision.newlyFailing.length > 0 }, ''], ['Newly passing', s.decision.newlyPassing.join(', ') || 'none', '']], { caption: 'Candidate against main' }),
    status(s.merged, s.first ? '✓ First run: becomes main' : s.merged ? '✓ Gate passed: merged' : `⊘ Blocked: ${s.decision.reasons.join('; ')}`),
  );
}

// ---------- A/B test ----------
export function renderAb(stage, step) {
  const s = step.state;
  const W = 620;
  const H = 200;
  const pad = 36;
  const xs = s.days;
  const lo = 0.6;
  const hi = 1;
  const x = (d) => pad + ((d - 1) / Math.max(1, s.totalDays - 1)) * (W - 2 * pad);
  const y = (p) => H - pad + ((lo - p) / (hi - lo)) * (H - 2 * pad);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  const last = xs[xs.length - 1];
  svg.setAttribute('aria-label', `Resolution rate by day. Day ${last.day}: A ${(last.pA * 100).toFixed(1)}%, B ${(last.pB * 100).toFixed(1)}%.`);
  for (const p of [0.6, 0.7, 0.8, 0.9, 1]) {
    svgEl(svg, 'line', { x1: pad, x2: W - pad, y1: y(p), y2: y(p), class: 'hnsw-edge' });
    svgEl(svg, 'text', { x: 4, y: y(p) + 3, class: 'hnsw-label' }, `${Math.round(p * 100)}%`);
  }
  for (const [k, cls, sym] of [['pA', 'fw-line-limit', 'A'], ['pB', 'fw-line-threshold', 'B']]) {
    const pts = xs.map((d) => `${x(d.day)},${y(d[k])}`).join(' ');
    svgEl(svg, 'polyline', { points: pts, fill: 'none', class: cls });
    svgEl(svg, 'text', { x: x(last.day) + 4, y: y(last[k]) + 3, class: 'hnsw-label' }, `${sym} ${(last[k] * 100).toFixed(1)}%`);
  }
  if (s.stoppedAt) svgEl(svg, 'line', { x1: x(s.stoppedAt), x2: x(s.stoppedAt), y1: pad / 2, y2: H - pad, class: 'fw-line-limit' });
  svgEl(svg, 'text', { x: pad, y: H - 8, class: 'hnsw-label' }, `day 1 … ${s.totalDays}`);
  const need = s.need;
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `A = prompt ${s.a}, B = prompt ${s.b}. True resolution chance in this simulation: A ${(s.trueA * 100).toFixed(1)}%, B ${(s.trueB * 100).toFixed(1)}%. Users needed per arm for 80% power: ${need}.`),
    svg,
    table(['Day', 'Users A', 'Resolved A', 'Users B', 'Resolved B', 'B − A (95% interval)', 'p-value'], xs.slice(-5).map((d) => [d.day, d.nA, `${(d.pA * 100).toFixed(1)}%`, d.nB, `${(d.pB * 100).toFixed(1)}%`, `${(d.diff * 100).toFixed(1)} (${(d.ciLow * 100).toFixed(1)} to ${(d.ciHigh * 100).toFixed(1)})`, { text: d.pValue.toFixed(3), bad: d.pValue >= 0.05 }]), { caption: 'Latest days' }),
    s.decided ? status(last.significant, last.significant ? `B wins on day ${last.day} (p = ${last.pValue.toFixed(3)}): ${s.stopping === 'peek' ? 'stopped early by checking daily' : 'decided at the planned end'}.` : `No significant difference on day ${last.day} (p = ${last.pValue.toFixed(3)}).`) : null,
  );
}

// ---------- tracing ----------
export function renderTrace(stage, step) {
  const s = step.state;
  const vis = new Set(s.visible);
  const mark = { agent: '◆', guard: '▣', generation: '✦', tool: '▪', embedding: '·', retrieval: '⌕', wait: '…' };
  const rows = s.spans
    .filter((sp) => vis.has(sp.spanId))
    .sort((a, b) => a.start - b.start || a.depth - b.depth)
    .map((sp) => {
      const left = Math.round((100 * (sp.start - s.startMs)) / s.totalMs);
      const width = Math.max(1, Math.round((100 * (sp.end - sp.start)) / s.totalMs));
      return h(
        'li',
        { class: ['rk-row', sp.spanId === s.current && 'is-active', sp.status.code === 'ERROR' && 'is-irrelevant'] },
        h('span', { class: 'rk-label', attrs: { style: `padding-left:${sp.depth * 14}px` } }, `${mark[sp.type] ?? ''} ${sp.name}`),
        h('span', { class: 'rk-bar fw-timeline' }, h('span', { attrs: { style: `margin-left:${left}%;width:${width}%` } })),
        h('span', { class: 'rk-value' }, `${sp.end - sp.start} ms`),
        h('span', { class: 'rk-mark' }, sp.status.code === 'ERROR' ? '✗' : '✓'),
      );
    });
  const parts = [h('p', { class: 'rk-sub' }, `trace ${s.traceId} · ${s.spans.length} spans · ${s.totalMs} ms`), h('ol', { class: 'rk-list', attrs: { 'aria-label': 'Spans, in start order' } }, rows)];
  const cur = s.spans.find((x) => x.spanId === s.current);
  if (cur) parts.push(table(['Attribute', 'Value'], [['span ID', cur.spanId], ['parent', cur.parentId ?? '(root)'], ['status', `${cur.status.code}${cur.status.message ? `: ${cur.status.message}` : ''}`], ...Object.entries(cur.attributes).filter(([, v]) => v !== null && v !== undefined).slice(0, 8).map(([k, v]) => [k, short(String(v), 80)])], { caption: 'Selected span' }));
  if (s.final) parts.push(table(['Span type', 'Self time (ms)'], Object.entries(s.byType).map(([k, v]) => [k, v]), { caption: 'Where the time went' }));
  replaceChildren(stage, ...parts);
}

// ---------- Langfuse ----------
export function renderLangfuse(stage, step) {
  const s = step.state;
  if (s.view === 'trace' || s.view === 'scores') {
    const parts = [
      h('p', { class: 'rk-sub' }, `Trace view · ${s.summary.observations} observations · ${s.summary.inputTokens + s.summary.outputTokens} tokens · ${money(s.summary.cost, 6)}`),
      table(['Type', 'Name', 'Latency', 'Tokens', 'User', 'Level'], s.observations.map((o) => [o.type, short(o.name, 34), `${o.latencyMs} ms`, o.usage ? `${o.usage.input} + ${o.usage.output}` : '', { text: o.userId ?? '(empty)', bad: !o.userId }, { text: o.level, bad: o.level === 'ERROR' }]), { caption: 'Observations' }),
    ];
    if (s.view === 'scores') parts.push(table(['Score', 'Value', 'Data type', 'Attached to'], s.scores.map((x) => [x.name, String(x.value), x.dataType, x.observationId ? 'observation' : 'trace']), { caption: 'Scores' }));
    replaceChildren(stage, ...parts);
    return;
  }
  if (s.view === 'session') {
    replaceChildren(stage, h('p', { class: 'rk-sub' }, `Session ${s.session.id}: ${s.session.traces.length} traces, ${money(s.session.cost)}, ${(s.session.latencyMs / 1000).toFixed(1)} s`), table(['Turn', 'Customer', 'Agent', 'Observations', 'Cost'], s.session.traces.map((t, i) => [i + 1, short(t.input, 50), short(t.output, 60), t.observations, money(t.cost, 6)]), { caption: 'Traces in the session' }));
    return;
  }
  replaceChildren(stage, h('p', { class: 'rk-sub' }, 'Prompt "support-agent": versions and labels'), table(['Version', 'Labels', 'Served by default?'], s.versions.map((v) => [v.version, v.labels.join(', ') || '—', { text: v.version === s.served ? '✓ production' : '', bad: false }]), { caption: 'Prompt versions' }), s.missing && status(false, s.missing));
}

// ---------- OpenTelemetry ----------
export function renderOtel(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(
      stage,
      col('One exported span (OTLP/JSON)', h('pre', { class: 'pdf-pre' }, JSON.stringify(s.sample, null, 1).slice(0, 1500))),
      table(['Check', 'Result'], [['Spans', s.total], ['Problems found', { text: String(s.issues.length), bad: s.issues.length > 0 }], ['Σ gen_ai.usage.input_tokens, every span', { text: String(s.tokensAll), bad: true }], ['Σ over chat spans only', s.tokensInference], ['traceparent header', s.header]], { caption: 'Export summary' }),
      s.issues.length ? h('ul', { class: 'rk-list' }, s.issues.slice(0, 8).map((x) => row(x, { irrelevant: true, mark: '✗' }))) : status(true, '✓ No problems found'),
    );
    return;
  }
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `Span ${s.index + 1} of ${s.total} · from "${s.source.name}" (${s.source.type}, ${s.source.ms} ms)`),
    h('pre', { class: 'pdf-pre' }, JSON.stringify(s.span, null, 1).slice(0, 1400)),
    s.issues.length ? h('ul', { class: 'rk-list' }, s.issues.map((x) => row(x, { irrelevant: true, mark: '✗' }))) : status(true, '✓ This span follows the rules checked here'),
  );
}

// ---------- latency ----------
export function renderLatency(stage, step) {
  const s = step.state;
  const W = 640;
  const H = 230;
  const pad = 30;
  const maxMs = s.hist.bounds[s.hist.bounds.length - 1];
  const edges = [0, ...s.hist.bounds];
  const x = (ms) => pad + (Math.min(ms, maxMs) / maxMs) * (W - 2 * pad);
  const maxCount = Math.max(...s.hist.counts.slice(0, s.hist.bounds.length));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Histogram of ${s.n} request times. ${s.marks.map((m) => `${m.label} ${m.value} ms`).join(', ')}.`);
  for (let i = 0; i < s.hist.bounds.length; i++) {
    const c = s.hist.counts[i];
    const bh = ((H - 2 * pad) * c) / maxCount;
    svgEl(svg, 'rect', { x: x(edges[i]) + 1, y: H - pad - bh, width: Math.max(1, x(edges[i + 1]) - x(edges[i]) - 2), height: bh, class: 'fw-bar' });
    svgEl(svg, 'text', { x: x(edges[i + 1]) - 2, y: H - pad + 12, class: 'hnsw-label', 'text-anchor': 'end' }, `${edges[i + 1] / 1000}s`);
    if (c) svgEl(svg, 'text', { x: (x(edges[i]) + x(edges[i + 1])) / 2, y: H - pad - bh - 3, class: 'hnsw-label', 'text-anchor': 'middle' }, String(c));
  }
  s.marks.forEach((m, i) => {
    svgEl(svg, 'line', { x1: x(m.value), x2: x(m.value), y1: pad / 2, y2: H - pad, class: m.label === 'p95' || m.label === 'p99' ? 'fw-line-limit' : 'fw-line-threshold' });
    svgEl(svg, 'text', { x: x(m.value) + 3, y: pad / 2 + 10 + i * 11, class: 'hnsw-label' }, `${m.label} ${m.value}`);
  });
  const parts = [svg];
  if (s.causes) parts.push(table(['Why a request is in the slowest 5%', 'Requests'], Object.entries(s.causes).map(([k, v]) => [k, v]), { caption: 'Causes of slow requests' }));
  if (s.final) {
    const r = s.report;
    parts.push(
      table(['Measure', 'Total time (ms)', 'Time to first token of the answer (ms)'], [['mean', r.total.mean, r.ttft.mean], ['p50', r.total.p50, r.ttft.p50], ['p90', r.total.p90, r.ttft.p90], ['p95', r.total.p95, r.ttft.p95], ['p99', r.total.p99, r.ttft.p99], ['max', r.total.max, r.ttft.max]], { caption: 'Percentiles' }),
      table(['Shortcut', 'Value (ms)', 'Day p95 (ms)'], [[{ text: 'Average of 24 hourly p95s', bad: true }, r.averageOfHourlyP95, r.total.p95], ['Estimate from histogram buckets', r.histogramP95, r.total.p95]], { caption: 'Shortcuts' }),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- cost ----------
export function renderCost(stage, step) {
  const s = step.state;
  const rows = s.rows.map((r) => [r.label, r.input, r.output, money(r.cost, 6), r.tools.map((t) => `${t.name}${t.cost ? ` ${money(t.cost, 4)}` : ''}`).join(', ') || '—']);
  const parts = [h('p', { class: 'rk-sub' }, `${s.taskId}: “${s.message}” · prices per million tokens: $${s.prices.inputPricePerMillion} in, $${s.prices.outputPricePerMillion} out (illustrative unless you changed them)`), table(['Step', 'Input tokens', 'Output tokens', 'Model cost', 'Tools'], rows, { caption: 'Cost of each model call' }), status(true, `This request so far: ${money(s.total, 6)}`)];
  if (s.final) {
    const r = s.report;
    parts.push(
      table(
        ['Over a simulated day', 'Value'],
        [
          ['Requests', r.requests],
          ['Mean cost per request', money(r.mean)],
          ['p50 / p95 per request', `${money(r.p50)} / ${money(r.p95)}`],
          ['Day total', money(r.daily, 2)],
          ['30 days', money(r.monthly, 2)],
          ['Resolved conversations', r.resolved],
          ['Cost per resolved conversation', money(r.perResolved)],
          ['Share of cost: input tokens / output tokens / tools', `${Math.round(r.modelShare * r.inputShare * 100)}% / ${Math.round(r.modelShare * (1 - r.inputShare) * 100)}% / ${Math.round(r.toolShare * 100)}%`],
        ],
        { caption: 'Daily figures' },
      ),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- feedback loop ----------
export function renderFeedback(stage, step) {
  const s = step.state;
  if (s.phase === 'collect') {
    const max = Math.max(...s.history, 1);
    replaceChildren(
      stage,
      h('p', { class: 'rk-sub' }, `Day ${s.day} of ${s.days} · prompt v3 in production`),
      h('ul', { class: 'bar-chart', attrs: { 'aria-label': 'Thumbs down per day' } }, s.history.map((c, i) => h('li', { class: ['bar-row', i + 1 === s.day && 'is-selected'] }, h('span', { class: 'bar-label' }, `day ${i + 1}`), h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill', attrs: { style: `width:${Math.round((100 * c) / max)}%` } })), h('span', { class: 'bar-value' }, `${c}`), h('span', {}, '')))),
      table(['So far', 'Count'], [['Conversations', s.totals.n], ['Thumbs up', s.totals.up], ['Thumbs down', s.totals.down], ['Unresolved (unknown to you without review)', s.totals.unresolved]], { caption: 'Totals' }),
    );
    return;
  }
  const r = s.report;
  if (s.phase === 'triage') {
    replaceChildren(stage, table(['Review label', 'Thumbs-down conversations'], Object.entries(s.labels).map(([k, v]) => [{ text: k, bad: k === 'agent error' }, v]), { caption: 'Triage' }), table(['Signal', 'Value'], [['Rated conversations', `${r.rated} of ${r.conversations} (${(r.ratedShare * 100).toFixed(1)}%)`], ['Thumbs down among rated', `${(r.downShareOfRated * 100).toFixed(1)}%`], ['Unresolved among all (simulation truth)', `${(r.unresolvedShare * 100).toFixed(1)}%`], ['Random sample of 100 reviewed: unresolved', `${(r.sampleUnresolved * 100).toFixed(0)}%`]], { caption: 'Bias' }));
    return;
  }
  if (s.phase === 'cases') {
    replaceChildren(stage, table(['New case', 'From', 'Failure category', 'Thumbs down', 'Customer message'], s.newCases.map((c, i) => [`n${21 + i}`, c.from, c.category, c.thumbsDown, c.message]), { caption: 'New test cases' }));
    return;
  }
  replaceChildren(stage, table(['Suite of 22 cases', 'Passes', 'Failing'], [[`v3 (in production)`, r.suiteBefore.passed, { text: r.suiteBefore.failing.join(', '), bad: r.suiteBefore.failing.length > 0 }], ['v4 (privacy + Hinglish rules)', r.suiteAfter.passed, '—']], { caption: 'Regression suite' }), status(true, `Simulated resolution: ${(r.trueResolvedBefore * 100).toFixed(1)}% with v3 → ${(r.trueResolvedAfter * 100).toFixed(1)}% with v4`));
}
