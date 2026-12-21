// Renderers for the Module 19 visualizations: model routing, fallbacks,
// semantic caching, token budgets, GPU vs API cost, batch inference, async
// jobs, rate limits, multi-tenant design, context window management and cost
// optimization. Stateless: (stage, step) → void. Colours always come with a
// symbol or a text label (✓ right / ✗ wrong, ● bars with their value in
// text, ! failures).

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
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
      h('tbody', {}, rows.map((r) => h('tr', { class: r.selected ? 'is-selected' : null }, (r.cells ?? r).map((c) => h('td', { class: c?.bad ? 'guard-bad' : null }, c?.text ?? String(c ?? '—')))))),
    ),
  );
function svgEl(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  svg.append(n);
  return n;
}
const svgRoot = (W, H, aria) => {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', aria);
  return svg;
};
const num = (x) => Math.round(x).toLocaleString('en-US');
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const usd = (x) => (x >= 100 ? `$${num(x)}` : `$${x.toFixed(x < 1 ? 4 : 2)}`);
const secs = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

/** Horizontal bars, each labelled with its value in text. */
function hbars(rows, { aria, max, format = num, width = 640 }) {
  const H = 14 + rows.length * 24;
  const svg = svgRoot(width, H, aria);
  const top = max ?? Math.max(...rows.map((r) => r.value), 1e-9);
  const x0 = 210;
  rows.forEach((r, i) => {
    const y = 6 + i * 24;
    svgEl(svg, 'text', { x: 2, y: y + 13, class: 'hnsw-label' }, r.label.length > 34 ? `${r.label.slice(0, 33)}…` : r.label);
    const w = Math.max(1, ((width - x0 - 90) * r.value) / top);
    svgEl(svg, 'rect', { x: x0, y, width: w, height: 16, class: r.cls ?? 'tn-bar-opt' });
    svgEl(svg, 'text', { x: x0 + w + 4, y: y + 13, class: 'hnsw-label' }, format(r.value));
  });
  return svg;
}

/** Vertical bars over time (one per bucket), optionally with a marked band. */
function timeline(values, { aria, label, marks = [], cls = 'tn-bar-opt', width = 640, height = 140, format = num }) {
  const svg = svgRoot(width, height, aria);
  const top = Math.max(...values, 1e-9);
  const bw = (width - 50) / values.length;
  for (const m of marks) svgEl(svg, 'rect', { x: 40 + m.from * bw, y: 4, width: (m.to - m.from) * bw, height: height - 30, class: 'tn-bar-grads', opacity: 0.15 });
  values.forEach((v, i) => {
    const hgt = ((height - 34) * v) / top;
    svgEl(svg, 'rect', { x: 40 + i * bw + 1, y: height - 26 - hgt, width: Math.max(1, bw - 2), height: Math.max(0, hgt), class: cls });
  });
  svgEl(svg, 'text', { x: 2, y: 12, class: 'hnsw-label' }, format(top));
  svgEl(svg, 'text', { x: 40, y: height - 8, class: 'hnsw-label' }, label);
  return svg;
}

// ---------- model routing ----------
export function renderRouting(stage, step) {
  const s = step.state;
  const rows = s.rows.map((r) => ({ selected: step.highlights.includes(r.id), cells: [r.text.length > 70 ? `${r.text.slice(0, 69)}…` : r.text, r.kind, s.strategy === 'learned' ? r.score.toFixed(2) : '—', r.route, { text: r.correct ? '✓ right' : '✗ wrong', bad: !r.correct }] }));
  const parts = [table(['Request', 'Kind', 'Score', 'Model', 'Answer'], rows, { caption: 'Routed requests' })];
  if (s.summary) {
    parts.push(
      hbars(
        [
          { label: 'Accuracy, this strategy', value: s.summary.accuracy, cls: 'tn-bar-adapters' },
          { label: 'Accuracy, always large', value: s.summary.large, cls: 'tn-bar-opt' },
        ],
        { aria: `Accuracy ${pct(s.summary.accuracy)} against ${pct(s.summary.large)} for always large.`, max: 1, format: (v) => pct(v) },
      ),
      hbars(
        [
          { label: 'Cost per 1,000, this strategy', value: s.summary.costPer1k, cls: 'tn-bar-adapters' },
          { label: 'Cost per 1,000, always large', value: s.summary.largeCost, cls: 'tn-bar-opt' },
        ],
        { aria: `Cost ${usd(s.summary.costPer1k)} per 1,000 requests against ${usd(s.summary.largeCost)}.`, format: (v) => usd(v) },
      ),
      status(s.summary.accuracy >= s.summary.large - 0.02, `${pct(s.summary.largeShare)} of requests went to the large model.`),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- fallbacks ----------
export function renderFallbacks(stage, step) {
  const s = step.state;
  const mins = s.minutes;
  const marks = [];
  mins.forEach((m, i) => {
    if (m.incident) marks.push({ from: i, to: i + 1 });
  });
  const parts = [
    h('p', { class: 'rk-sub' }, 'Shaded minutes: the primary provider has an incident (outage in minutes 11 to 16, slowdown in 23 to 25). Bars: requests that failed (!) each minute.'),
    timeline(
      mins.map((m) => m.failed),
      { aria: `Failed requests per minute so far: ${mins.map((m) => m.failed).join(', ')}.`, label: `! failed requests per minute (minutes 1 to ${mins.length})`, marks, cls: 'tn-bar-grads' },
    ),
    timeline(
      mins.map((m) => m.p95Ms / 1000),
      { aria: `p95 latency per minute: ${mins.map((m) => (m.p95Ms / 1000).toFixed(1)).join(', ')} seconds.`, label: '● p95 time to the whole answer per minute (seconds)', marks, cls: 'tn-bar-opt', format: (v) => `${v.toFixed(0)} s` },
    ),
    table(['Minute', 'Requests', 'Failed', 'By secondary', 'p95'], mins.slice(-3).map((m) => ({ selected: step.highlights.includes(m.minute), cells: [m.minute + 1, m.n, { text: String(m.failed), bad: m.failed > 0 }, m.secondary, secs(m.p95Ms)] })), { caption: 'Latest minutes' }),
  ];
  if (s.summary) parts.push(status(s.summary.success === 1, `Success ${pct(s.summary.success, 2)}, p95 ${secs(s.summary.p95Ms)}, p99 ${secs(s.summary.p99Ms)}, ${pct(s.summary.secondaryShare)} served by the secondary.`));
  replaceChildren(stage, ...parts);
}

// ---------- semantic caching ----------
export function renderSemanticCache(stage, step) {
  const s = step.state;
  const rows = s.rows.map((r) => ({ selected: step.highlights.includes(r.id), cells: [r.text, r.hit ? `hit: "${r.matched}"` : 'miss → model', r.score != null ? r.score.toFixed(3) : '—', { text: r.correct ? '✓' : '✗ wrong answer', bad: !r.correct }] }));
  const parts = [h('p', { class: 'rk-sub' }, `Threshold ${s.threshold}. Cached questions so far: ${s.entries}.`), table(['Question', 'Cache', 'Similarity', 'Answer'], rows, { caption: 'Questions through the cache' })];
  if (s.summary) parts.push(status(s.summary.wrong === 0, `Hit rate ${pct(s.summary.hitRate)} over ${s.summary.n} questions; ${s.summary.wrong} wrong answers served from the cache; model cost ${pct(s.summary.saving)} lower.`));
  replaceChildren(stage, ...parts);
}

// ---------- token budgets ----------
export function renderBudgets(stage, step) {
  const s = step.state;
  const parts = [
    timeline(
      s.hours.map((x) => x.cost),
      { aria: `Cost per hour: ${s.hours.map((x) => `$${x.cost.toFixed(2)}`).join(', ')}.`, label: `● cost per hour (hours 0 to ${s.hours.length - 1}); the scripted client runs 02:00 to 04:00`, cls: 'tn-bar-opt', format: (v) => `$${v.toFixed(2)}` },
    ),
    timeline(
      s.hours.map((x) => x.rejected),
      { aria: `Requests refused per hour: ${s.hours.map((x) => x.rejected).join(', ')}.`, label: '! requests refused per hour (over a user\u2019s daily budget)', cls: 'tn-bar-grads' },
    ),
  ];
  const tot = s.hours.reduce((a, x) => a + x.cost, 0);
  parts.push(status(true, `Policy: ${s.policy}. Cost so far ${usd(tot)}, refused so far ${num(s.hours.reduce((a, x) => a + x.rejected, 0))}.`));
  replaceChildren(stage, ...parts);
}

// ---------- GPU vs API ----------
export function renderGpuCost(stage, step) {
  const s = step.state;
  const rows = s.rows.map((r) => ({ selected: step.highlights.includes(r.requestsPerDay), cells: [num(r.requestsPerDay), usd(r.api), usd(r.gpu), r.gpus, pct(r.utilization), { text: r.api < r.gpu ? 'API' : 'own GPUs', bad: false }] }));
  const last = s.rows.at(-1);
  const parts = [
    hbars(
      [
        { label: `API, ${num(last.requestsPerDay)}/day`, value: last.api, cls: 'tn-bar-opt' },
        { label: `Own GPUs, ${num(last.requestsPerDay)}/day`, value: last.gpu, cls: 'tn-bar-adapters' },
      ],
      { aria: `At ${num(last.requestsPerDay)} requests a day: API ${usd(last.api)}, own GPUs ${usd(last.gpu)} per month.`, format: (v) => `${usd(v)}/month` },
    ),
    table(['Requests/day', 'API per month', 'Own GPUs per month', 'GPUs', 'Average GPU use', 'Cheaper'], rows, { caption: 'Monthly cost by traffic level' }),
  ];
  if (s.breakEven !== null && s.rows.length > 6) parts.push(status(true, `Break-even: about ${num(s.breakEven)} requests a day.`));
  replaceChildren(stage, ...parts);
}

// ---------- batch inference ----------
export function renderBatch(stage, step) {
  const s = step.state;
  const parts = [
    hbars(
      [
        { label: '✓ succeeded', value: s.counts.succeeded, cls: 'tn-bar-adapters' },
        { label: '! errored', value: s.counts.errored ?? (s.counts['errored-invalid'] ?? 0) + (s.counts['errored-server'] ?? 0), cls: 'tn-bar-grads' },
        { label: '… still processing', value: s.total - s.done, cls: 'tn-bar-opt' },
      ],
      { aria: `${s.done} of ${s.total} requests finished at minute ${s.minute}.`, max: s.total },
    ),
  ];
  if (s.recent.length) parts.push(table(['custom_id', 'Result', 'Label'], s.recent.map((r) => [r.custom_id, r.type, r.label ? `${r.label.sentiment}, ${r.label.topic}` : '—']), { caption: 'Most recent results' }));
  if (s.phase === 'retry') parts.push(table(['', 'Succeeded', 'Invalid (fix first)', 'Server error (retry)', 'Expired (retry)'], [['First batch', s.counts.succeeded, s.counts['errored-invalid'], s.counts['errored-server'], s.counts.expired], ['Retry batch', s.second.succeeded, s.second['errored-invalid'], s.second['errored-server'], s.second.expired]], { caption: 'Results by type' }));
  replaceChildren(stage, ...parts);
}

// ---------- async jobs ----------
export function renderJobs(stage, step) {
  const s = step.state;
  const parts = [
    hbars(
      [
        { label: 'Jobs submitted', value: s.arrived, cls: 'tn-bar-opt' },
        { label: '✓ Completed', value: s.completed, cls: 'tn-bar-adapters' },
        { label: '! Dead-lettered', value: s.dead, cls: 'tn-bar-grads' },
        { label: 'Longest queue', value: s.depth, cls: 'tn-bar-weights' },
      ],
      { aria: `Minute ${s.minute}: ${s.arrived} submitted, ${s.completed} completed, ${s.dead} dead-lettered, longest queue ${s.depth}.` },
    ),
    h('p', { class: 'rk-sub' }, `${s.workers} workers. Duplicate report emails so far: ${s.duplicates}.`),
  ];
  if (s.sync) parts.push(status(s.sync.failedForUser === 0, `Synchronous (30 s gateway timeout, one retry): ${s.sync.failedForUser} of ${s.sync.n} jobs failed for the user, and ${num(s.sync.wastedWorkSeconds)} s of model work was thrown away.`));
  replaceChildren(stage, ...parts);
}

// ---------- rate limits ----------
export function renderRateLimits(stage, step) {
  const s = step.state;
  const rows = s.rows.map((r) => ({ selected: step.highlights.includes(r.client), cells: [r.label, { text: String(r.failed), bad: r.failed > 0 }, r.failedChat, num(r.rejected429), `${r.chatP95Wait.toFixed(1)} s`, r.batchDoneAt ? `${Math.round(r.batchDoneAt)} s` : '—'] }));
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `Limits: ${num(s.limits.rpm)} requests and ${num(s.limits.itpm)} input tokens per minute, refilled continuously (buckets hold ${s.limits.burstSeconds} seconds\u2019 worth). Traffic: 2 chat requests per second for 10 minutes, plus 400 batch requests at once at 60 s.`),
    hbars(
      s.rows.map((r) => ({ label: r.label, value: r.rejected429, cls: 'tn-bar-grads' })),
      { aria: `429 responses by client: ${s.rows.map((r) => `${r.label} ${r.rejected429}`).join(', ')}.`, format: (v) => `${num(v)} × 429` },
    ),
    table(['Client', 'Never sent', 'of them chat', '429s', 'Chat p95 wait', 'Batch done'], rows, { caption: 'Clients compared' }),
  );
}

// ---------- multi-tenant ----------
export function renderTenancy(stage, step) {
  const s = step.state;
  const rows = s.rows.map((r) => ({ selected: step.highlights.includes(r.policy), cells: [r.label, { text: `${r.acmeP95.toFixed(1)} s`, bad: r.acmeP95 > 5 }, `${r.veloP95.toFixed(1)} s`, `${r.ridgelineP95.toFixed(1)} s`, r.importDoneAt ? `${Math.round(r.importDoneAt)} s` : 'not within 15 min'] }));
  const parts = [
    h('p', { class: 'rk-sub' }, 'Three shops share one provider limit. At 120 s Ridgeline starts a 600-request catalogue import. p95 = how long the slowest 5% of each shop\u2019s chat requests waited before being sent.'),
    table(['Scheduling', 'Acme chat p95', 'Velo chat p95', 'Ridgeline chat p95', 'Import finished'], rows, { caption: 'Scheduling policies' }),
  ];
  if (s.isolation) {
    const i = s.isolation;
    parts.push(
      table(['Check', 'Without tenant_id', 'With tenant_id'], [['Retrieval: answer from another shop\u2019s policy', { text: `${i.retrievalOff.leaks} of ${i.retrievalOff.questions}`, bad: true }, `${i.retrievalOn.leaks} of ${i.retrievalOn.questions}`], ['Answer cache: served to the wrong shop', { text: `${i.cacheOff.leaks} of ${i.cacheOff.questions}`, bad: true }, `${i.cacheOn.leaks} of ${i.cacheOn.questions}`]], { caption: 'Data isolation' }),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- context window ----------
const KIND_CLS = { system: 'tn-bar-weights', pinned: 'tn-bar-grads', page: 'tn-bar-adapters', message: 'tn-bar-opt' };
const KIND_SYMBOL = { system: '■ system', pinned: '★ facts', page: '▤ pages', message: '● messages' };
export function renderContext(stage, step) {
  const s = step.state;
  const r = s.row;
  const limit = s.window;
  const svg = svgRoot(640, 64, `Turn ${r.turn}: ${r.tokens} tokens packed into a ${limit}-token window with ${s.reserve} reserved for the answer.`);
  const x = (t) => 10 + (Math.min(t, limit * 1.3) / (limit * 1.3)) * 620;
  let acc = 0;
  const byKind = {};
  for (const it of r.items) {
    svgEl(svg, 'rect', { x: x(acc), y: 6, width: Math.max(0.5, x(acc + it.tokens) - x(acc)), height: 22, class: KIND_CLS[it.kind] });
    acc += it.tokens;
    byKind[it.kind] = (byKind[it.kind] ?? 0) + it.tokens;
  }
  svgEl(svg, 'line', { x1: x(limit - s.reserve), x2: x(limit - s.reserve), y1: 2, y2: 34, class: 'fw-line-threshold' });
  svgEl(svg, 'line', { x1: x(limit), x2: x(limit), y1: 2, y2: 34, class: 'fw-line-limit' });
  svgEl(svg, 'text', { x: x(limit - s.reserve) - 120, y: 48, class: 'hnsw-label' }, 'answer room starts');
  svgEl(svg, 'text', { x: Math.min(x(limit) + 3, 560), y: 60, class: 'hnsw-label' }, `window ${num(limit)}`);
  const parts = [
    h('p', { class: 'rk-sub' }, Object.entries(byKind).map(([k, v]) => `${KIND_SYMBOL[k]} ${num(v)}`).join(' · ')),
    svg,
    status(r.fits && r.hasSystem, `${num(r.tokens)} tokens: ${r.fits ? 'fits' : 'too long'}; system prompt ${r.hasSystem ? 'kept' : 'lost'}.`),
  ];
  if (s.summary) parts.push(table(['Requests too long', 'System prompt lost', 'Early facts present', 'Mean tokens'], [[s.summary.overflows, s.summary.missingSystem, pct(s.summary.factsKept), num(s.summary.meanTokens)]], { caption: 'All turns' }));
  replaceChildren(stage, ...parts);
}

// ---------- cost optimization ----------
export function renderOptimization(stage, step) {
  const s = step.state;
  replaceChildren(
    stage,
    hbars(
      s.rows.map((r) => ({ label: r.label, value: r.cost, cls: r.technique === 'baseline' ? 'tn-bar-opt' : 'tn-bar-adapters' })),
      { aria: `Cost per day after each step: ${s.rows.map((r) => `${r.label} ${usd(r.cost)}`).join(', ')}.`, max: s.base, format: (v) => `${usd(v)}/day` },
    ),
    table(['Step', 'Cost per day', 'Saved by this step', 'Accuracy'], s.rows.map((r) => ({ selected: step.highlights.includes(r.technique), cells: [r.label, usd(r.cost), r.technique === 'baseline' ? '—' : usd(r.stepSaving), pct(r.accuracy, 2)] })), { caption: 'Waterfall' }),
  );
}
