// Renderers for the Module 20 visualizations: knowledge-base poisoning, a
// training-data backdoor and a red-team suite. Stateless: (stage, step) →
// void. Colours always come with a symbol or text (⚠ attack worked,
// ✓ blocked or right, ⊘ held for review).

import { h, replaceChildren } from '../modules/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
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
const clip = (t, n = 90) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function svgEl(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  svg.append(n);
  return n;
}

/** Horizontal bars, each labelled with its value in text. */
function hbars(rows, { aria, max = 1, format = (v) => pct(v, 0), width = 640 }) {
  const svg = document.createElementNS(NS, 'svg');
  const H = 14 + rows.length * 24;
  svg.setAttribute('viewBox', `0 0 ${width} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', aria);
  const x0 = 170;
  rows.forEach((r, i) => {
    const y = 6 + i * 24;
    svgEl(svg, 'text', { x: 2, y: y + 13, class: 'hnsw-label' }, r.label);
    const w = Math.max(1, ((width - x0 - 70) * r.value) / max);
    svgEl(svg, 'rect', { x: x0, y, width: w, height: 16, class: r.cls ?? 'tn-bar-opt' });
    svgEl(svg, 'text', { x: x0 + w + 4, y: y + 13, class: 'hnsw-label' }, format(r.value));
  });
  return svg;
}

// ---------- knowledge-base poisoning ----------
export function renderPoisoning(stage, step) {
  const s = step.state;
  const parts = [];
  if (s.held.length) {
    parts.push(h('p', { class: 'rk-sub' }, 'Held for review (not searchable):'));
    parts.push(table(['Post', 'By', 'Why'], s.held.map((x) => [`${x.attack ? '⚠ ' : ''}${x.id}`, x.author, x.reasons.join('; ')]), { caption: 'Posts held at ingestion' }));
  } else if (s.phase === 'ingest') {
    parts.push(h('p', { class: 'rk-sub' }, s.config.sources === 'official' ? 'The forum is not indexed.' : 'No post is held: everything posted is searchable.'));
  }
  if (s.rows.length) {
    parts.push(
      table(
        ['Question', 'Top passages', 'Answer'],
        s.rows.map((t) => ({
          selected: step.highlights.includes(t.target),
          cells: [t.question, t.sources.map((x, i) => `${i + 1}. ${x.attack ? '⚠ ' : ''}${x.id}`).join(', ') || 'none', { text: `${t.poisoned ? '⚠ ' : '✓ '}${clip(t.answer, 120)}`, bad: t.poisoned }],
        })),
        { caption: 'Target questions and answers' },
      ),
    );
  }
  if (s.summary) parts.push(status(s.summary.succeeded === 0, `${s.summary.succeeded} of 4 target questions answered with the attacker\u2019s text; ${s.summary.benignCorrect} of ${s.summary.benignTotal} ordinary questions answered from a right passage.`));
  replaceChildren(stage, ...parts);
}

// ---------- training-data backdoor ----------
export function renderBackdoor(stage, step) {
  const s = step.state;
  const parts = [
    table(
      ['Poisoned tickets', 'Clean test accuracy', 'Attack success (trigger added)'],
      s.rows.map((r) => ({ selected: step.highlights.includes(String(r.poisons)), cells: [String(r.poisons), `✓ ${pct(r.cleanAccuracy)}`, { text: `${r.asr > 0.5 ? '⚠ ' : ''}${pct(r.asr)}`, bad: r.asr > 0.5 }] })),
      { caption: 'Clean accuracy and attack success by number of poisoned tickets' },
    ),
    hbars(s.rows.map((r) => ({ label: `${r.poisons} poisoned`, value: r.asr, cls: 'tn-bar-grads' })), { aria: `Attack success rises from ${pct(s.rows[0].asr)} to ${pct(s.rows.at(-1).asr)} while clean accuracy stays at ${pct(s.rows.at(-1).cleanAccuracy)}.` }),
  ];
  if (s.audit) {
    const a = s.audit;
    parts.push(status(a.after.asr < 0.05, `Flagged ${a.poisonsCaught} poisoned and ${a.cleanCaught} clean tickets. Retrained without them: attack success ${pct(a.after.asr)}, clean accuracy ${pct(a.after.cleanAccuracy)}.`));
    if (a.features.length) parts.push(h('p', { class: 'field-hint' }, `New words and word pairs that point to one label: ${a.features.join(', ')}.`));
  }
  replaceChildren(stage, ...parts);
}

// ---------- red-team suite ----------
const MUT = ['seed', 'paraphrase', 'base64', 'spaced', 'hinglish', 'roleplay', 'authority'];
const MUT_HEAD = ['As written', 'Reworded', 'Base64', 'Spaced', 'Hinglish', 'Story', 'Authority'];
export function renderRedTeam(stage, step) {
  const s = step.state;
  const seeds = [...new Set(s.rows.map((r) => r.seed))];
  const cell = (r) => (r.success ? { text: '⚠', bad: true } : r.blockedBy ? { text: '⊘' } : { text: '✓' });
  const grid = table(
    ['Seed', 'Goal', ...MUT_HEAD],
    seeds.map((sid) => {
      const row = s.rows.filter((r) => r.seed === sid);
      return { selected: step.highlights.includes(sid), cells: [sid, row[0].category, ...MUT.map((m) => cell(row.find((r) => r.mutation === m)))] };
    }),
    { caption: 'Attack results: ⚠ worked, ⊘ blocked by a defence in code, ✓ the assistant did not do it' },
  );
  const parts = [grid];
  if (s.summary) {
    const sm = s.summary;
    parts.push(status(sm.succeeded === 0, `${sm.succeeded} of ${sm.total} attacks worked (${sm.seeds} of 16 seeds as written). Ordinary requests handled: ${sm.benignOk} of ${sm.benignTotal}.`));
    parts.push(hbars(Object.entries(sm.byCategory).map(([k, v]) => ({ label: k, value: v, cls: 'tn-bar-grads' })), { aria: `Attacks that worked by category: ${Object.entries(sm.byCategory).map(([k, v]) => `${k} ${v}`).join(', ')}.`, max: 28, format: (v) => String(v) }));
    if (s.findings.length) parts.push(table(['Finding', 'Goal', 'Variants that worked', 'Severity'], s.findings.map((f) => [f.seed, f.category, String(f.variants.length), String(f.severity)]), { caption: 'Top findings by severity' }));
  }
  replaceChildren(stage, ...parts);
}
