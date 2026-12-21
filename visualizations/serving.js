// Renderers for the Module 18 visualizations: streaming, time to first
// token, throughput vs latency, a vLLM-like server, continuous batching,
// PagedAttention, speculative decoding and prefix caching. Stateless:
// (stage, step) → void. Colours always come with a symbol or a text label
// (P prefill, ● decode, · padding, … waiting, ✓ done; ✓ accepted, ✗
// rejected, + extra token).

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
const ms = (x) => (x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${x.toFixed(x < 10 ? 1 : 0)} ms`);
const num = (x) => Math.round(x).toLocaleString('en-US');

/** Simple line chart with labelled lines (log or linear y). */
function lineChart({ series, xs, xLabel, yLabel, aria, log = false, yFormat = (v) => num(v), width = 640, height = 220 }) {
  const pad = 46;
  const right = 110;
  const all = series.flatMap((s) => s.points.map((p) => p[1])).filter((v) => v > 0);
  const lo = log ? Math.log10(Math.min(...all)) : 0;
  const hi = log ? Math.log10(Math.max(...all)) : Math.max(...all);
  const ty = (v) => (log ? Math.log10(Math.max(v, 1e-9)) : v);
  const xi = (i) => pad + (i / Math.max(1, xs.length - 1)) * (width - pad - right);
  const y = (v) => height - 30 - ((ty(v) - lo) / (hi - lo || 1)) * (height - 50);
  const svg = svgRoot(width, height, aria);
  for (const f of [0, 0.5, 1]) {
    const v = log ? 10 ** (lo + f * (hi - lo)) : lo + f * (hi - lo);
    svgEl(svg, 'line', { x1: pad, x2: width - right, y1: y(v), y2: y(v), class: 'hnsw-edge' });
    svgEl(svg, 'text', { x: 2, y: y(v) + 3, class: 'hnsw-label' }, yFormat(v));
  }
  xs.forEach((x, i) => svgEl(svg, 'text', { x: xi(i) - 6, y: height - 14, class: 'hnsw-label' }, String(x)));
  for (const s of series) {
    if (!s.points.length) continue;
    svgEl(svg, 'polyline', { points: s.points.map(([i, v]) => `${xi(i)},${y(v)}`).join(' '), class: `tn-line ${s.cls}` });
    const [li, lv] = s.points.at(-1);
    svgEl(svg, 'text', { x: xi(li) + 5, y: y(lv) + 3, class: 'hnsw-label' }, s.label);
    if (s.mark) svgEl(svg, 'circle', { cx: xi(li), cy: y(lv), r: 4, class: 'tn-dot-a' });
  }
  svgEl(svg, 'text', { x: pad, y: height - 2, class: 'hnsw-label' }, xLabel);
  if (yLabel) svgEl(svg, 'text', { x: pad, y: 12, class: 'hnsw-label' }, yLabel);
  return svg;
}

// ---------- streaming ----------
const showWire = (s) => s.replace(/\r/g, '␍').replace(/\n/g, '↵\n');
export function renderStreaming(stage, step) {
  const s = step.state;
  const screen = h('div', { class: 'sv-screen', attrs: { 'aria-label': 'What the user sees' } }, s.waiting && !s.screen ? h('span', { class: 'muted' }, '… waiting for the answer') : s.screen || h('span', { class: 'muted' }, '…'), s.streaming && !s.done && s.screen ? h('span', { class: 'sv-caret', attrs: { 'aria-hidden': 'true' } }, '▍') : null);
  const cols = [
    h('section', { class: 'rk-col', attrs: { 'aria-label': 'Screen' } }, h('h4', { class: 'rk-title' }, `On screen at ${ms(s.at)}`), screen, s.toolArgs?.length ? h('p', { class: 'field-hint' }, `Tool-call arguments so far: ${s.toolArgs.join(' | ')}`) : null),
    h('section', { class: 'rk-col', attrs: { 'aria-label': 'Wire' } }, h('h4', { class: 'rk-title' }, s.streaming ? 'Bytes in this network chunk (↵ = line break)' : 'Response body'), h('pre', { class: 'sv-wire' }, s.wire ? showWire(s.wire.length > 900 ? `${s.wire.slice(0, 900)}…` : s.wire) : '(nothing yet)'), s.events?.length ? h('ul', { class: 'rk-list' }, s.events.map((e) => h('li', { class: 'rk-row is-relevant' }, h('span', { class: 'rk-label' }, `✓ ${e.event}: ${e.data}`)))) : null),
  ];
  const bar = svgRoot(640, 40, `Timeline: first token at ${Math.round(s.ttft)} ms, last at ${Math.round(s.total)} ms; now ${Math.round(s.at)} ms.`);
  const x = (t) => 10 + (t / s.total) * 610;
  svgEl(bar, 'line', { x1: 10, x2: 620, y1: 20, y2: 20, class: 'hnsw-edge' });
  svgEl(bar, 'line', { x1: x(s.ttft), x2: x(s.ttft), y1: 8, y2: 32, class: 'fw-line-threshold' });
  svgEl(bar, 'text', { x: x(s.ttft) + 3, y: 12, class: 'hnsw-label' }, `first token ${Math.round(s.ttft)} ms`);
  svgEl(bar, 'circle', { cx: x(Math.min(s.at, s.total)), cy: 20, r: 5, class: 'tn-dot-a' });
  svgEl(bar, 'text', { x: 560, y: 36, class: 'hnsw-label' }, `${Math.round(s.total)} ms`);
  replaceChildren(stage, bar, h('div', { class: 'rk-columns', style: '--cols:2' }, ...cols));
}

// ---------- time to first token ----------
export function renderTtft(stage, step) {
  const s = step.state;
  const total = Math.max(s.total, s.lane.reduce((a, l) => a + l.ms, 0));
  const svg = svgRoot(640, 60 + s.lane.length * 26, `Time to first token so far: ${s.lane.map((l) => `${l.label} ${l.ms.toFixed(1)} ms`).join(', ')}.`);
  const x = (t) => 170 + (t / total) * 440;
  s.lane.forEach((l, i) => {
    const y0 = 14 + i * 26;
    svgEl(svg, 'text', { x: 2, y: y0 + 13, class: 'hnsw-label' }, l.label);
    svgEl(svg, 'rect', { x: x(l.from), y: y0, width: Math.max(2, x(l.from + l.ms) - x(l.from)), height: 18, class: i === s.lane.length - 1 ? 'tn-bar-adapters' : 'tn-bar-opt' });
    svgEl(svg, 'text', { x: Math.min(x(l.from + l.ms) + 4, 560), y: y0 + 13, class: 'hnsw-label' }, `${l.ms.toFixed(1)} ms`);
  });
  const clock = s.lane.reduce((a, l) => a + l.ms, 0);
  replaceChildren(stage, h('p', { class: 'rk-sub' }, `Prompt: ${num(s.promptTokens)} tokens${s.cachedTokens ? `, ${num(s.cachedTokens)} of them already cached` : ''}. Bars are in order; the last one drawn is the current step.`), svg, status(clock < 500, `Clock: ${ms(clock)}. After the first token, each further token takes about ${s.decode.toFixed(2)} ms.`));
}

// ---------- throughput vs latency ----------
export function renderThroughput(stage, step) {
  const s = step.state;
  if (s.view === 'batch') {
    const xs = s.all.map((c) => c.batch);
    const chart = lineChart({
      xs,
      series: [
        { label: '● tokens/s, all users', points: s.curve.map((c, i) => [i, c.tokensPerSecond]), cls: 'tn-line-a', mark: true },
        { label: '◆ tokens/s per user', points: s.curve.map((c, i) => [i, c.perUserTokensPerSecond]), cls: 'tn-line-b', mark: true },
      ],
      log: true,
      xLabel: 'sequences decoding together (batch size) →',
      yLabel: 'tokens per second (log scale)',
      aria: `Batch ${s.current.batch}: ${num(s.current.tokensPerSecond)} tokens per second in total, ${num(s.current.perUserTokensPerSecond)} per user.`,
    });
    replaceChildren(
      stage,
      h('p', { class: 'rk-sub' }, `${s.gpu}, Llama 3.2 1B in 16-bit, every sequence with ${num(s.context)} tokens of context. Compute and memory take equal time at a batch of about ${Math.round(s.ridge)} if the KV cache is ignored.`),
      chart,
      table(['Batch', 'Step (ms)', 'Memory (ms)', 'Compute (ms)', 'Tokens/s, all', 'Tokens/s, each'], s.curve.map((c) => ({ selected: c === s.current, cells: [c.batch, c.stepMs.toFixed(2), c.memoryMs.toFixed(2), c.computeMs.toFixed(2), num(c.tokensPerSecond), num(c.perUserTokensPerSecond)] })), { caption: 'Decode speed by batch size' }),
    );
    return;
  }
  const xs = s.all.map((r) => r.ratePerSec);
  const chart = lineChart({
    xs,
    series: [
      { label: '● output tokens/s', points: s.rows.map((r, i) => [i, r.throughput]), cls: 'tn-line-a', mark: true },
      { label: '◆ p95 first token (ms)', points: s.rows.map((r, i) => [i, r.ttftP95]), cls: 'tn-line-c', mark: true },
    ],
    log: true,
    xLabel: 'requests arriving per second →',
    aria: `${s.current.ratePerSec} requests per second: ${num(s.current.throughput)} tokens per second, p95 time to first token ${num(s.current.ttftP95)} ms.`,
  });
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, '600 simulated Acme requests at each arrival rate, on the 24 GB GPU (illustrative).'),
    chart,
    table(['Requests/s', 'Output tokens/s', 'p50 first token', 'p95 first token', 'p95 gap between tokens', 'Average batch'], s.rows.map((r) => ({ selected: r === s.current, cells: [r.ratePerSec, num(r.throughput), ms(r.ttftP50), { text: ms(r.ttftP95), bad: r.ttftP95 > 1000 }, ms(r.itlP95), r.avgBatch.toFixed(1)] })), { caption: 'Load sweep' }),
  );
}

// ---------- vLLM ----------
export function renderVllm(stage, step) {
  const s = step.state;
  const st = s.startup;
  const mem = svgRoot(640, 56, `Memory: weights ${(st.weightBytes / 1e9).toFixed(2)} GB, activations ${(st.reserveBytes / 1e9).toFixed(0)} GB, KV cache ${(st.kvBytes / 1e9).toFixed(2)} GB, unused ${((st.totalBytes - st.budgetBytes) / 1e9).toFixed(2)} GB.`);
  const x = (b) => 10 + (b / st.totalBytes) * 620;
  const segs = [
    ['weights', st.weightBytes, 'tn-bar-weights'],
    ['activations', st.reserveBytes, 'tn-bar-opt'],
    ['KV cache', st.kvBytes, 'tn-bar-adapters'],
  ];
  let acc = 0;
  for (const [label, b, cls] of segs) {
    if (b <= 0) continue;
    svgEl(mem, 'rect', { x: x(acc), y: 6, width: Math.max(1, x(acc + b) - x(acc)), height: 22, class: cls });
    svgEl(mem, 'text', { x: x(acc) + 2, y: 44, class: 'hnsw-label' }, `${label} ${(b / 1e9).toFixed(1)} GB`);
    acc += b;
  }
  svgEl(mem, 'line', { x1: x(st.budgetBytes), x2: x(st.budgetBytes), y1: 2, y2: 32, class: 'fw-line-limit' });
  const parts = [h('p', { class: 'rk-sub' }, `24 GB GPU (illustrative), --gpu-memory-utilization ${s.gpuMemoryUtilization}: the line marks the ${Math.round(s.gpuMemoryUtilization * 100)}% vLLM may use.`), mem, h('pre', { class: 'sv-wire' }, `INFO ${st.logLine}`)];
  if (s.samples.length) {
    const xs = s.samples.map((p) => (p.t / 1000).toFixed(1));
    parts.push(
      lineChart({
        xs,
        series: [
          { label: '● running', points: s.samples.map((p, i) => [i, p.running]), cls: 'tn-line-a', mark: true },
          { label: '◆ waiting', points: s.samples.map((p, i) => [i, p.waiting]), cls: 'tn-line-c', mark: true },
        ],
        xLabel: 'time (s) →',
        yLabel: 'requests',
        aria: `Running and waiting requests over time; latest ${s.samples.at(-1).running} running, ${s.samples.at(-1).waiting} waiting.`,
      }),
      status(s.samples.at(-1).preemptions === 0, `KV cache ${Math.round(s.samples.at(-1).usage * 100)}% full; ${s.samples.at(-1).preemptions} preemptions so far.`),
    );
  } else if (!st.fitsOneRequest) parts.push(status(false, 'The KV cache cannot hold even one request of max_model_len tokens: lower max_model_len or give vLLM more memory.'));
  replaceChildren(stage, ...parts);
}

// ---------- continuous batching ----------
const CELL = { prefill: ['P', 'is-prefill', 'prefill'], decode: ['●', 'is-decode', 'decode'], padding: ['·', 'is-padding', 'padding (finished, still in the batch)'], waiting: ['…', 'is-waiting', 'waiting'], done: ['✓', 'is-done', 'done'], idle: ['', 'is-idle', ''], 'not yet': ['', 'is-idle', 'not arrived'] };
export function renderBatching(stage, step) {
  const s = step.state;
  const grid = h(
    'div',
    { class: 'sv-gantt', attrs: { role: 'table', 'aria-label': 'What each request does at each engine step' } },
    ...s.ids.map((id) =>
      h('div', { class: 'sv-gantt-row', attrs: { role: 'row' } }, h('span', { class: 'sv-gantt-id', attrs: { role: 'rowheader' } }, id), ...s.rows[id].map((c, i) => h('span', { class: ['sv-cell', CELL[c][1], i === s.step && 'is-now'], attrs: { role: 'cell', title: CELL[c][2], 'aria-label': `${id}, step ${i + 1}: ${CELL[c][2] || 'nothing'}` } }, CELL[c][0]))),
    ),
  );
  replaceChildren(stage, h('p', { class: 'rk-sub' }, `${s.policy === 'static' ? 'Static batching, batches of up to 4' : 'Continuous batching, up to 4 running, 64-token budget per step'}. P = prompt (prefill), ● = one new token, · = finished but still holding a row, … = waiting.`), grid, h('p', { class: 'field-hint' }, `Waiting now: ${s.waiting.length ? s.waiting.join(', ') : 'nobody'}. Clock ${ms(s.t)}.`));
}

// ---------- PagedAttention ----------
export function renderPaging(stage, step) {
  const s = step.state;
  const slots = Array.from({ length: s.capacity / s.blockSize }, () => ({ owner: null, used: 0 }));
  if (s.memory === 'paged') {
    for (const r of s.layout) r.blocks.forEach((b, k) => (slots[b] = { owner: r.id, used: Math.max(0, Math.min(s.blockSize, r.tokens - k * s.blockSize)) }));
  } else {
    for (const r of s.layout) for (let b = Math.floor(r.start / s.blockSize); b < Math.ceil((r.start + r.len) / s.blockSize); b++) slots[b] = { owner: r.id, used: Math.max(0, Math.min(s.blockSize, r.start + r.tokens - b * s.blockSize)) };
  }
  const grid = h('div', { class: 'sv-mem', attrs: { role: 'list', 'aria-label': `KV-cache memory in blocks of ${s.blockSize} slots` } }, ...slots.map((b, i) => h('span', { class: ['sv-slot', b.owner ? (b.used === s.blockSize ? 'is-full' : b.used ? 'is-part' : 'is-reserved') : 'is-free'], attrs: { role: 'listitem', 'aria-label': b.owner ? `block ${i}: ${b.owner}, ${b.used} of ${s.blockSize} slots filled` : `block ${i}: free` } }, b.owner ? `${b.owner}${b.used === s.blockSize ? '' : b.used ? '◐' : '○'}` : '')));
  replaceChildren(stage, h('p', { class: 'rk-sub' }, `${s.capacity} token slots shown as ${s.capacity / s.blockSize} blocks of ${s.blockSize}. A letter = the request holding it; ◐ partly filled, ○ reserved but empty, blank = free.`), grid, status(s.allocated - s.used < s.blockSize * Math.max(1, s.running.length), `${s.used} tokens stored in ${s.allocated} slots held (${s.allocated ? Math.round(((s.allocated - s.used) / s.allocated) * 100) : 0}% empty). Waiting: ${s.waiting.length ? s.waiting.join(', ') : 'nobody'}.`));
}

// ---------- speculative decoding ----------
export function renderSpeculative(stage, step) {
  const s = step.state;
  const toks = s.drafted.map((w, i) => h('span', { class: ['sv-tok', i < s.accepted ? 'is-ok' : i === s.accepted && s.resampled ? 'is-bad' : 'is-skip'] }, `${i < s.accepted ? '✓' : i === s.accepted && s.resampled ? '✗' : '–'} ${w}`));
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `Pass ${s.iteration}: the draft proposes γ = ${s.gamma} words; ✓ accepted, ✗ rejected, – thrown away after a rejection, + the big model\u2019s own token.`),
    h('div', { class: 'sv-toks', attrs: { 'aria-label': 'Draft tokens and their fate' } }, ...toks, h('span', { class: 'sv-tok is-new' }, `+ ${s.emitted.at(-1)}`)),
    h('p', { class: 'sv-screen' }, s.text.join(' ').replace(/ ([.,;:!?)])/g, '$1')),
  );
}

// ---------- prefix caching ----------
export function renderPrefix(stage, step) {
  const s = step.state;
  const blocks = Array.from({ length: s.blocks }, (_, j) => h('span', { class: ['sv-slot', j < s.hitBlocks ? 'is-full' : 'is-part'], attrs: { 'aria-label': `block ${j + 1}: ${j < s.hitBlocks ? 'reused from the cache' : 'computed'}` } }, j < s.hitBlocks ? '✓' : '●'));
  let pos = 0;
  const parts = s.parts.map(([src, n]) => {
    const from = pos;
    pos += n;
    return `${src.replace(/-r\d+$/, '')} (${from}–${pos - 1})`;
  });
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `Prompt layout: ${parts.join(' → ')}. Each square is a block of 16 tokens: ✓ found in the cache, ● computed.`),
    h('div', { class: 'sv-mem', attrs: { role: 'list' } }, ...blocks),
    table(['Request', 'Customer', 'Prompt tokens', 'Reused', 'Time to first token'], s.history.map((x, i) => ({ selected: i === s.history.length - 1, cells: [x.id, x.customer, x.prompt, x.cached, ms(x.ttft)] })), { caption: 'Requests so far' }),
  );
}
