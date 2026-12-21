// Renderers for the Module 17 visualizations: LoRA training, QLoRA memory,
// quantization of a weight tensor, distillation, and RAG vs fine-tuning over
// twelve weeks. Stateless: (stage, step) → void. Every line in a chart is
// labelled in text at its end, and colours always come with a symbol
// (✓ right, ✗ wrong, – declined, ● current).

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const col = (label, ...children) => h('section', { class: 'rk-col', attrs: { 'aria-label': label } }, h('h4', { class: 'rk-title' }, label), ...children);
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
function svgEl(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  svg.append(n);
  return n;
}
const num = (x) => x.toLocaleString('en-US');
const gb = (b) => `${(b / 1e9).toFixed(2)} GB`;
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;

/**
 * Line chart. series: [{ label, points: [[x, y]], cls }]. Optional horizontal lines: [{ y, label, cls }].
 */
function lineChart({ series, hlines = [], xMax, yMax, yMin = 0, xLabel, yFormat = (v) => v.toFixed(2), aria, width = 640, height = 220, log = false }) {
  const pad = 38;
  const W = width;
  const H = height;
  const ty = (v) => (log ? Math.log10(Math.max(v, 1e-6)) : v);
  const lo = ty(yMin || (log ? 0.01 : 0));
  const hi = ty(yMax);
  const x = (v) => pad + (v / xMax) * (W - 2 * pad - 70);
  const y = (v) => H - pad - ((ty(v) - lo) / (hi - lo)) * (H - 2 * pad);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', aria);
  const ticks = log ? [0.01, 0.1, 1, 10].filter((t) => ty(t) >= lo - 1e-9 && ty(t) <= hi + 1e-9) : [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin));
  for (const t of ticks) {
    svgEl(svg, 'line', { x1: pad, x2: W - pad - 70, y1: y(t), y2: y(t), class: 'hnsw-edge' });
    svgEl(svg, 'text', { x: 2, y: y(t) + 3, class: 'hnsw-label' }, yFormat(t));
  }
  for (const l of hlines) {
    svgEl(svg, 'line', { x1: pad, x2: W - pad - 70, y1: y(l.y), y2: y(l.y), class: l.cls ?? 'fw-line-threshold' });
    svgEl(svg, 'text', { x: W - pad - 66, y: y(l.y) + 3, class: 'hnsw-label' }, l.label);
  }
  for (const s of series) {
    if (!s.points.length) continue;
    svgEl(svg, 'polyline', { points: s.points.map(([a, b]) => `${x(a)},${y(b)}`).join(' '), fill: 'none', class: `tn-line ${s.cls}` });
    const [la, lb] = s.points[s.points.length - 1];
    svgEl(svg, 'text', { x: x(la) + 4, y: y(lb) + 3, class: 'hnsw-label' }, s.label);
  }
  svgEl(svg, 'text', { x: pad, y: H - 6, class: 'hnsw-label' }, xLabel);
  return svg;
}

// ---------- LoRA ----------
export function renderLora(stage, step) {
  const s = step.state;
  const yMax = Math.max(...s.fullCurve.map((p) => p.test), ...s.curve.map((p) => p.test));
  const name = s.method === 'full' ? 'full fine-tuning' : `LoRA r=${s.r}`;
  const chart = lineChart({
    series: [
      ...(s.method === 'full' ? [] : [{ label: '- - full FT', points: s.fullCurve.map((p) => [p.step, p.test]), cls: 'tn-line-muted' }]),
      { label: `● ${name}`, points: s.curve.map((p) => [p.step, p.test]), cls: 'tn-line-a' },
      { label: '· train', points: s.curve.map((p) => [p.step, p.train]), cls: 'tn-line-c' },
    ],
    hlines: [{ y: Math.max(s.floor, 0.011), label: 'noise floor' }],
    xMax: s.fullCurve[s.fullCurve.length - 1].step,
    yMax,
    yMin: 0.01,
    log: true,
    xLabel: 'training step → (held-out loss, log scale)',
    aria: `Held-out loss of ${name} by training step, now ${s.point.test.toFixed(3)} at step ${s.point.step}.`,
  });
  const parts = [
    h('p', { class: 'rk-sub' }, `Toy layer: ${s.weights.toLocaleString('en-US')} weights. Trainable here: ${num(s.trainable)} (${pct(s.trainable / s.weights)}). The task needs a rank-2 change; 48 noisy training examples, 400 held-out ones.`),
    chart,
    status(s.point.test < 0.15, `Step ${s.point.step}: training loss ${s.point.train.toFixed(3)}, held-out loss ${s.point.test.toFixed(3)}${s.method === 'full' ? '' : `; full fine-tuning ends at ${s.fullTest.toFixed(3)}`}.`),
  ];
  if (s.final) {
    parts.push(
      table(
        ['Llama 3.2 1B, LoRA on ' + s.targets, 'In → out', 'Per layer', '× 16 layers'],
        [...s.real.perModule.map((m) => [m.name, `${num(m.inFeatures)} → ${num(m.outFeatures)}`, num(m.perLayer), num(m.total)]), ['Total trainable', '', '', num(s.real.trainable)], ['Share of the model', '', '', pct(s.real.share, 4)]],
        { caption: 'Adapter parameters on a real model' },
      ),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- QLoRA ----------
export function renderQlora(stage, step) {
  const s = step.state;
  const max = Math.max(...s.list.map((m) => m.total), s.gpuGB * 1e9);
  const W = 640;
  const rowH = 34;
  const H = 30 + rowH * 3 + 20;
  const left = 90;
  const x = (b) => left + (b / max) * (W - left - 20);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Training memory before activations: ${s.list.map((m) => `${m.method} ${gb(m.total)}`).join(', ')}. GPU ${s.gpuGB} GB.`);
  const kinds = [['weights', 'tn-bar-weights'], ['gradients', 'tn-bar-grads'], ['optimizer', 'tn-bar-opt'], ['adapters', 'tn-bar-adapters']];
  s.list.forEach((m, i) => {
    const y0 = 20 + i * rowH;
    svgEl(svg, 'text', { x: 4, y: y0 + 16, class: 'hnsw-label' }, m.method === 'full' ? 'full FT' : m.method);
    let acc = 0;
    for (const [k, cls] of kinds) {
      if (!m[k]) continue;
      const w = Math.max(1, x(acc + m[k]) - x(acc));
      svgEl(svg, 'rect', { x: x(acc), y: y0, width: w, height: 22, class: cls });
      acc += m[k];
    }
    svgEl(svg, 'text', { x: Math.min(x(acc) + 4, W - 80), y: y0 + 15, class: 'hnsw-label' }, gb(m.total));
  });
  svgEl(svg, 'line', { x1: x(s.gpuGB * 1e9), x2: x(s.gpuGB * 1e9), y1: 10, y2: H - 14, class: 'fw-line-limit' });
  svgEl(svg, 'text', { x: x(s.gpuGB * 1e9) - 4, y: H - 4, class: 'hnsw-label', 'text-anchor': 'end' }, `GPU ${s.gpuGB} GB`);
  const parts = [
    h('p', { class: 'rk-sub' }, `Llama 3.2 1B, adapters r=${s.r} on ${s.targets}. Each bar is split, left to right, into weights, gradients, Adam optimizer states and adapters (with their gradients and Adam states); the table gives each part. Activations are not included.`),
    svg,
    table(
      ['Method', 'Weights', 'Gradients', 'Optimizer', 'Adapters', 'Total'],
      s.list.map((m) => [s.labels[m.method], gb(m.weights), gb(m.gradients), gb(m.optimizer), `${(m.adapters / 1e6).toFixed(1)} MB`, { text: gb(m.total), bad: m.total > s.gpuGB * 1e9 }]),
      { caption: 'Memory by part' },
    ),
  ];
  if (s.final) {
    parts.push(
      table(
        ['Toy layer (from the LoRA lesson)', 'Held-out loss, 16-bit base', 'Held-out loss, NF4 base'],
        s.toy.rows.map((r) => [`LoRA r=${r.r}`, r.testLoss16.toFixed(4), r.testLoss4.toFixed(4)]),
        { caption: 'Toy QLoRA run' },
      ),
      h('p', { class: 'field-hint' }, `65B parameters, recomputed: ${s.paper.fullGB.toFixed(0)} GB for 16-bit weights, gradients and Adam; NF4 weights ${s.paper.nf4GB.toFixed(1)} GB, with double quantization ${s.paper.nf4DoubleQuantGB.toFixed(1)} GB.`),
    );
  }
  replaceChildren(stage, ...parts);
}

// ---------- quantization ----------
export function renderQuant(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(
      stage,
      status(s.stats.relative < 0.15, `${s.label}: relative error ${pct(s.stats.relative)}, ${s.stats.zeroed} of 4,096 weights rounded to 0, ${s.bitsPerWeight.toFixed(3)} bits per weight.`),
      table(
        ['Method', 'Bits per weight', 'Relative error', 'Weights that became 0', 'Largest error'],
        s.all.map((r) => [{ text: (r.method === s.method ? '● ' : '') + r.label }, r.bitsPerWeight.toFixed(3), { text: pct(r.relative, 2), bad: r.relative > 0.3 }, r.zeroed, r.maxError.toExponential(2)]),
        { caption: `Every method on the same 4,096 weights${s.outliers ? ', with one outlier' : ''}` },
      ),
    );
    return;
  }
  const W = 640;
  const H = 220;
  const pad = 34;
  const lim = Math.max(...s.orig.map(Math.abs), ...s.deq.map(Math.abs), 1e-6);
  const x = (i) => pad + (i / 63) * (W - 2 * pad);
  const y = (v) => H / 2 - (v / lim) * (H / 2 - 16);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Block ${s.block}: 64 original weights and their quantized values. ${s.blockStats.zeroed} became zero.`);
  svgEl(svg, 'line', { x1: pad, x2: W - pad, y1: y(0), y2: y(0), class: 'hnsw-edge' });
  svgEl(svg, 'text', { x: 2, y: 14, class: 'hnsw-label' }, `+${lim.toPrecision(2)}`);
  svgEl(svg, 'text', { x: 2, y: H - 6, class: 'hnsw-label' }, `−${lim.toPrecision(2)}`);
  s.orig.forEach((v, i) => {
    svgEl(svg, 'line', { x1: x(i), x2: x(i), y1: y(v), y2: y(s.deq[i]), class: 'hnsw-edge' });
    svgEl(svg, 'circle', { cx: x(i), cy: y(v), r: 3, class: 'tn-dot-a' });
    svgEl(svg, 'rect', { x: x(i) - 3, y: y(s.deq[i]) - 3, width: 6, height: 6, class: 'tn-dot-b' });
  });
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${s.label}. ● original weight, □ value after quantizing and back. Block ${s.block} of 64 (weights ${s.block * 64}–${s.block * 64 + 63}).${s.hasOutlier ? ' This block holds the outlier: the scale is set by it, so small weights round to 0 unless the method keeps it aside.' : ''}`),
    svg,
    status(s.blockStats.zeroed < 16, `${s.blockStats.zeroed} of 64 became 0; root-mean-square error ${s.blockStats.rmse.toExponential(2)}.`),
  );
}

// ---------- distillation ----------
export function renderDistill(stage, step) {
  const s = step.state;
  if (!s.final) {
    const z = s.teacher.logits;
    const ez = z.map((v) => Math.exp(v - Math.max(...z)));
    const hard = ez.map((v) => v / ez.reduce((a, b) => a + b, 0));
    const rows = s.categories.map((c, i) => [`${c}${c === s.ticket.gold ? ' ✓ gold' : ''}${c === s.teacher.label ? ' ● teacher' : ''}`, z[i].toFixed(1), pct(hard[i]), pct(s.soft[i])]);
    replaceChildren(
      stage,
      h('p', { class: 'rk-sub' }, `${s.ticket.id}: “${s.ticket.text}”`),
      table(['Category', 'Teacher score', 'Probability (T = 1)', `Soft target (T = ${s.temperature})`], rows, { caption: 'Teacher output for one ticket' }),
      status(s.teacher.label === s.ticket.gold, s.teacher.label === s.ticket.gold ? `The teacher is right: ${s.teacher.label}.` : `The teacher is wrong here (says ${s.teacher.label}, gold ${s.ticket.gold}). The student will learn this label too.`),
    );
    return;
  }
  const chart = lineChart({
    series: [{ label: '● student (teacher labels)', points: s.sweep.map((p) => [p.size, p.accuracy]), cls: 'tn-line-a' }],
    hlines: [{ y: s.all.teacher, label: `teacher ${pct(s.all.teacher)}`, cls: 'fw-line-limit' }, { y: s.all.gold, label: `100 gold ${pct(s.all.gold)}` }],
    xMax: 1200,
    yMin: 0.6,
    yMax: 1,
    yFormat: (v) => `${Math.round(v * 100)}%`,
    xLabel: 'tickets labelled by the teacher →',
    aria: `Student accuracy by transfer-set size, from ${pct(s.sweep[0].accuracy)} at ${s.sweep[0].size} to ${pct(s.sweep[s.sweep.length - 1].accuracy)} at 1,200.`,
  });
  replaceChildren(
    stage,
    chart,
    table(
      ['Trained on', 'Test accuracy (300 tickets)'],
      [['Teacher itself (simulated large model)', pct(s.all.teacher)], ['100 hand-labelled tickets', pct(s.all.gold)], [`${s.size} tickets, teacher labels`, pct(s.all.hard)], [`${s.size} tickets, soft labels T = ${s.temperature}`, pct(s.all.soft)]],
      { caption: 'Accuracy by recipe' },
    ),
    h('p', { class: 'field-hint' }, `Of the ${s.inherited.teacherWrong} test tickets the teacher gets wrong, the student repeats the same wrong label on ${s.inherited.studentSameMistake}. Labelling ${num(s.size)} tickets cost ${num(s.cost.inputTokens)} input and ${num(s.cost.outputTokens)} output tokens ($${s.cost.labellingCost.toFixed(2)} at illustrative prices); the student has ${num(s.cost.studentParams)} parameters and needs about ${s.cost.studentAddsPerTicket} additions per ticket.`),
  );
}

// ---------- RAG vs fine-tuning ----------
export function renderRagVsFt(stage, step) {
  const s = step.state;
  const names = { prompt: '– prompt only', rag: '✓ RAG', ft: '● fine-tuned', 'ft+rag': '◆ FT + RAG' };
  const cls = { prompt: 'tn-line-muted', rag: 'tn-line-b', ft: 'tn-line-a', 'ft+rag': 'tn-line-d' };
  const chart = lineChart({
    series: Object.entries(s.others)
      .filter(([k]) => k !== s.setup)
      .map(([k, v]) => ({ label: names[k], points: v.map((a, i) => [i, a]), cls: cls[k] }))
      .concat([{ label: `${names[s.setup]} (now)`, points: s.curve.map((a, i) => [i, a]), cls: `${cls[s.setup]} tn-line-strong` }]),
    xMax: 11,
    yMax: 1,
    yFormat: (v) => `${Math.round(v * 100)}%`,
    xLabel: 'week 0 … 11 (share of questions answered correctly)',
    aria: `Share of correct answers by week. ${names[s.setup]} in week ${s.week.week}: ${s.week.correct} of ${s.week.total}.`,
  });
  const mark = (o) => (o === 'correct' ? '✓' : o === 'wrong' ? '✗ confidently wrong' : '– declined');
  const parts = [
    h('p', { class: 'rk-sub' }, `${s.label}. Fine-tuned model stores ${Math.round(s.factRecall * 100)}% of trained facts (assumption, illustrative)${s.retrainEveryWeeks ? `, retrained every ${s.retrainEveryWeeks} week(s)` : ', never retrained'}.`),
    chart,
    table(
      ['Question', 'This week', 'Answer', 'Result'],
      s.week.rows.filter((r) => r.outcome !== 'correct' || r.q.id === 'q01').slice(0, 8).map((r) => [r.q.text, String(r.truth), r.value === null ? '—' : String(r.value), { text: `${mark(r.outcome)}${r.source !== 'none' ? ` (${r.source})` : ''}`, bad: r.outcome === 'wrong' }]),
      { caption: `Week ${s.week.week}: answers that were not right, plus one that was` },
    ),
  ];
  if (s.final && s.sim) {
    parts.push(status(s.sim.wrong === 0, `Over 12 weeks: ${s.sim.correct} of ${s.sim.total} right, ${s.sim.wrong} confidently wrong, ${s.sim.declined} declined.${s.tokens ? ` Prompt for one question: ${s.tokens.total} tokens (instructions and examples ${s.tokens.system}, retrieved pages ${s.tokens.context}).` : ''}`));
    parts.push(table(['House-style rule', 'Reply follows it'], s.style.map(([rule, ok]) => [rule, ok ? '✓' : { text: '✗', bad: true }]), { caption: 'Style check of a reply' }));
  }
  replaceChildren(stage, ...parts);
}
