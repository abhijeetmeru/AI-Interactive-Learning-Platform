// Renderers for the Module 11 visualizations: a golden-set run, error
// analysis (notes, categories, Pareto), an LLM judge against human labels,
// pairwise comparison in both orders, rubric scores against a human's,
// two annotators labelling the same answers, and a synthetic-question
// pipeline. Stateless: (stage, step) → void. Every colour is paired with a
// symbol (✓ pass, ✗ fail, ↔ tie or disagreement).

import { h, replaceChildren } from '../modules/dom.js';

const mark = (v) => (v === 'pass' ? '✓' : v === 'fail' ? '✗' : '–');
const pct = (x) => `${Math.round(x * 100)}%`;
const cls = (v) => (v === 'pass' ? 'is-supported' : v === 'fail' ? 'is-unsupported' : 'is-no-claim');

function bar(label, value, max, text, { active = false, detail = null } = {}) {
  return h(
    'li',
    { class: ['rk-row', active && 'is-active'], attrs: { 'aria-label': `${label}: ${text}` } },
    h('span', { class: 'rk-label' }, label),
    h('span', { class: 'rk-bar', attrs: { 'aria-hidden': 'true' } }, h('span', { style: `width:${max ? Math.round((value / max) * 100) : 0}%` })),
    h('span', { class: 'rk-value' }, text),
    h('span', { class: 'rk-mark', attrs: { 'aria-hidden': 'true' } }, active ? '▶' : ''),
    detail && h('span', { class: 'rk-detail' }, detail),
  );
}

const table = (head, rows, { caption, selected } = {}) =>
  h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'mini-table' },
      caption && h('caption', { class: 'visually-hidden' }, caption),
      h('thead', {}, h('tr', {}, head.map((c) => h('th', { attrs: { scope: 'col' } }, c)))),
      h('tbody', {}, rows.map((r) => h('tr', { class: r.key === selected ? 'is-selected' : null }, r.cells.map((c) => h('td', {}, c))))),
    ),
  );

const col = (label, ...children) => h('section', { class: 'rk-col', attrs: { 'aria-label': label } }, h('h4', { class: 'rk-title' }, label), ...children);
const quote = (who, text) => h('div', { class: 'cite-rendered' }, h('strong', {}, `${who}: `), text);

/** Golden-set run. State: traceGolden in engine/evals/golden.js. */
export function renderGolden(stage, step) {
  const { rows, current, grader, reference, label } = step.state;
  const cur = rows.find((r) => r.id === current);
  const passes = rows.filter((r) => r.verdict === 'pass').length;
  const kinds = {};
  for (const r of rows) {
    kinds[r.kind] ??= { pass: 0, n: 0 };
    kinds[r.kind].n++;
    if (r.verdict === 'pass') kinds[r.kind].pass++;
  }
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `${label} · graded by ${grader === 'code' ? 'code checks (required and forbidden facts)' : 'the adjudicated human labels'}`),
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        'Cases',
        rows.length === 0
          ? h('p', { class: 'rk-sub' }, 'No case graded yet.')
          : table(
              ['Case', 'Kind', grader === 'code' ? 'Code check' : 'Human', grader === 'code' ? 'Human' : 'Code check'],
              rows.map((r) => ({ key: r.id, cells: [r.id, r.kind, `${mark(r.verdict)} ${r.verdict}`, grader === 'code' ? `${mark(r.human)} ${r.human}` : `${mark(r.code)} ${r.code}`] })),
              { caption: 'Each graded case and its verdict', selected: current },
            ),
      ),
      col(
        cur ? `Case ${cur.id}` : 'Pass rate by kind',
        cur && h('p', {}, h('strong', {}, 'Question: '), cur.question),
        cur && quote('Reference', reference),
        cur && quote('Answer', cur.answer),
        cur && cur.missing.length > 0 && h('p', { class: 'rk-sub' }, `Code check: ${cur.missing.length} required pattern${cur.missing.length === 1 ? '' : 's'} not found: ${cur.missing.join(' · ')}`),
        cur && cur.forbidden.length > 0 && h('p', { class: 'rk-sub' }, `Code check: forbidden pattern found: ${cur.forbidden.join(' · ')}`),
        !cur && rows.length > 0 && h('ol', { class: 'rk-list' }, Object.entries(kinds).map(([k, v]) => bar(k, v.pass, v.n, `${v.pass}/${v.n}`))),
        rows.length > 0 && h('p', { class: ['ag-stop', passes === rows.length ? 'is-done' : 'is-stopped'], attrs: { role: 'status' } }, `${passes} of ${rows.length} pass (${pct(passes / rows.length)})`),
      ),
    ),
  );
}

/** Error analysis. State: traceErrorAnalysis in engine/evals/error-analysis.js. */
export function renderErrorAnalysis(stage, step) {
  const { phase, read, tally, current, failedIds, passes, total } = step.state;
  const max = tally.length ? tally[0].count : 1;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        phase === 'collect' ? 'Failed answers' : 'Notes (one per failure)',
        phase === 'collect'
          ? h('p', { class: 'rk-sub' }, failedIds.join(', '))
          : h(
              'ol',
              { class: 'cite-sentences' },
              read.map((r) =>
                h(
                  'li',
                  { class: ['cite-sentence', r.stage === 'retrieval' ? 'is-unsupported' : 'is-no-claim', r.id === current && 'is-active'] },
                  h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, '✗'),
                  h('span', {}, `${r.id}: ${r.note}`),
                  h('span', { class: 'rk-detail' }, `${r.category ? `Category: ${r.category} · ` : ''}retrieved: ${r.retrieved.join(', ') || 'nothing'}${r.goldDocs.length ? ` · needed: ${r.goldDocs.join(' or ')}` : ''}`),
                ),
              ),
            ),
      ),
      col(
        'Categories, largest first',
        tally.length === 0
          ? h('p', { class: 'rk-sub' }, phase === 'axial' ? 'Notes grouped; counting next.' : 'Read every failure and write what went wrong before naming categories.')
          : h('ol', { class: 'rk-list' }, tally.map((t, i) => bar(t.category, t.count, max, `${t.count} · ${pct(t.cumulative)}`, { active: i === 0, detail: t.ids.join(', ') }))),
        tally.length > 0 && h('p', { class: 'rk-sub' }, 'Number = failures in the category · % = cumulative share of all failures.'),
        tally.length > 0 && h('p', { class: 'ag-stop is-done', attrs: { role: 'status' } }, `Fix "${tally[0].category}" first: at most ${passes + tally[0].count}/${total} instead of ${passes}/${total}`),
      ),
    ),
  );
}

function matrix(m) {
  return h(
    'table',
    { class: 'mini-table' },
    h('caption', { class: 'visually-hidden' }, 'Judge verdicts against human labels'),
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { attrs: { scope: 'col' } }, 'Human ✓ pass'), h('th', { attrs: { scope: 'col' } }, 'Human ✗ fail'))),
    h('tbody', {}, h('tr', {}, h('th', { attrs: { scope: 'row' } }, 'Judge ✓ pass'), h('td', {}, String(m.tp)), h('td', {}, `${m.fp} ↔`)), h('tr', {}, h('th', { attrs: { scope: 'row' } }, 'Judge ✗ fail'), h('td', {}, `${m.fn} ↔`), h('td', {}, String(m.tn)))),
  );
}

/** LLM judge vs human labels. State: traceJudge in engine/evals/judge.js. */
export function renderJudge(stage, step) {
  const { rows, current, matrix: m, prompt, setup } = step.state;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        'Judge and human, answer by answer',
        rows.length === 0
          ? h('pre', { class: 'pdf-pre' }, `${prompt[0].content}\n\n${prompt[1].content}`)
          : table(
              ['Answer', 'Human', 'Judge', ''],
              rows.map((r) => ({ key: r.key, cells: [r.key, `${mark(r.human)} ${r.human}`, `${mark(r.verdict)} ${r.verdict}`, r.human === r.verdict ? '' : '↔ disagree'] })),
              { caption: 'Judge verdicts and human labels', selected: current?.key },
            ),
      ),
      col(
        current ? `Judging ${current.key}` : 'Agreement',
        current && h('p', {}, h('strong', {}, 'Question: '), current.question),
        current && quote('Answer', current.answer),
        current && quote(`Judge (${setup})`, `${String(current.verdict).toUpperCase()}: ${current.reasoning}`),
        m && matrix(m),
        m && h('p', { class: 'rk-sub' }, `Agreement ${m.tp + m.tn}/${m.n} · kappa ${Number.isFinite(m.kappa) ? m.kappa.toFixed(2) : '–'} · ↔ = judge and human disagree`),
      ),
    ),
  );
}

const pick = (o, x, y) => (o === 'x' ? x : o === 'y' ? y : 'tie');

/** Pairwise comparison. State: tracePairwise in engine/evals/pairwise.js. */
export function renderPairwise(stage, step) {
  const { rows, current, x, y, swap, question, answers } = step.state;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        'Verdicts',
        rows.length === 0
          ? h('p', { class: 'rk-sub' }, `Answer A is always shown first. ${swap ? 'Each pair is judged in both orders.' : 'One order only.'}`)
          : table(
              swap ? ['Case', `${x} first`, `${y} first`, 'Counts as'] : ['Case', `${x} as A`, 'Counts as'],
              rows.map((r) => ({ key: r.id, cells: swap ? [r.id, pick(r.order1, x, y), pick(r.order2, x, y), `${r.consistent ? '' : '↔ '}${pick(r.outcome, x, y)}`] : [r.id, pick(r.order1, x, y), pick(r.outcome, x, y)] })),
              { caption: 'Which answer the judge picked in each order', selected: current },
            ),
      ),
      col(
        current ? `Case ${current}` : 'Result',
        question && h('p', {}, h('strong', {}, 'Question: '), question),
        answers && quote(x, answers.x),
        answers && quote(y, answers.y),
        !current && rows.length > 0 && h('ol', { class: 'rk-list' }, [bar(`${x} wins`, rows.filter((r) => r.outcome === 'x').length, rows.length, String(rows.filter((r) => r.outcome === 'x').length)), bar(`${y} wins`, rows.filter((r) => r.outcome === 'y').length, rows.length, String(rows.filter((r) => r.outcome === 'y').length)), bar('ties', rows.filter((r) => r.outcome === 'tie').length, rows.length, String(rows.filter((r) => r.outcome === 'tie').length))]),
        swap && rows.length > 0 && h('p', { class: 'rk-sub' }, `↔ = the verdict flipped when the order flipped (${rows.filter((r) => r.consistent === false).length} so far), counted as a tie.`),
      ),
    ),
  );
}

/** Rubric scores vs a human's. State: traceRubric in engine/evals/rubric.js. */
export function renderRubric(stage, step) {
  const { rows, current, rubric, comparison } = step.state;
  const cur = rows.find((r) => r.key === current);
  const s = (o) => `${o.correctness} / ${o.completeness} / ${o.tone}`;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        'Scores (correctness / completeness / tone)',
        rows.length === 0
          ? h('pre', { class: 'pdf-pre' }, rubric)
          : table(
              ['Answer', 'Judge', 'Human', 'Moved across runs', 'Gate'],
              rows.map((r) => ({ key: r.key, cells: [r.key, s(r.judge), r.human.join(' / '), Object.values(r.spread).some((v) => v > 0) ? `↔ up to ${Math.max(...Object.values(r.spread))}` : 'no', `${mark(r.gate)} ${r.gate}`] })),
              { caption: 'Judge and human rubric scores', selected: current },
            ),
      ),
      col(
        cur ? `Answer ${cur.key}` : 'Agreement with the human',
        cur && h('p', {}, h('strong', {}, 'Question: '), cur.question),
        cur && quote('Answer', cur.answer),
        cur && h('p', { class: 'rk-sub' }, `Five runs: ${cur.runs.map(s).join(' · ')}. Weighted overall ${cur.overall.toFixed(2)}.`),
        comparison && h('ol', { class: 'rk-list' }, Object.entries(comparison).map(([c, v]) => bar(c, v.exact, v.n, `${v.exact}/${v.n} exact`, { detail: `within one point: ${v.within1}/${v.n} · mean error ${v.mae.toFixed(2)}` }))),
      ),
    ),
  );
}

/** Two annotators. State: traceLabeling in engine/evals/labeling.js. */
export function renderLabeling(stage, step) {
  const { rows, current, guideline, names, report } = step.state;
  const first = (n) => n.split(' ')[0];
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        'Labels',
        rows.length === 0
          ? h('p', { class: 'rk-sub' }, 'Nothing labelled yet.')
          : table(
              ['Answer', first(names.a), first(names.b), ''],
              rows.map((r) => ({ key: r.id, cells: [r.id, `${mark(r.a)} ${r.a}`, `${mark(r.b)} ${r.b}`, r.a === r.b ? '' : '↔ disagree'] })),
              { caption: 'Both annotators\u2019 labels', selected: current },
            ),
      ),
      col(
        `Guideline ${guideline.version}`,
        h('p', { class: 'rk-sub' }, guideline.text),
        current && rows.find((r) => r.id === current) && quote('Answer', rows.find((r) => r.id === current).answer),
        current && rows.find((r) => r.id === current)?.noteB && quote(`${first(names.b)}\u2019s note`, rows.find((r) => r.id === current).noteB),
        report &&
          h(
            'table',
            { class: 'mini-table' },
            h('caption', { class: 'visually-hidden' }, 'How often each pair of labels occurred'),
            h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { attrs: { scope: 'col' } }, `${first(names.b)} ✓`), h('th', { attrs: { scope: 'col' } }, `${first(names.b)} ✗`))),
            h('tbody', {}, h('tr', {}, h('th', { attrs: { scope: 'row' } }, `${first(names.a)} ✓`), h('td', {}, String(report.table.passPass)), h('td', {}, `${report.table.passFail} ↔`)), h('tr', {}, h('th', { attrs: { scope: 'row' } }, `${first(names.a)} ✗`), h('td', {}, `${report.table.failPass} ↔`), h('td', {}, String(report.table.failFail)))),
          ),
        report && h('p', { class: 'ag-stop is-done', attrs: { role: 'status' } }, `Agreement ${pct(report.po)} · chance ${pct(report.pe)} · kappa ${report.kappa.toFixed(2)} (${report.band})`),
      ),
    ),
  );
}

const STATUS = {
  dup: ['↔', 'is-no-claim', 'near-duplicate'],
  invalid: ['✗', 'is-unsupported', 'invalid'],
  reject: ['✗', 'is-unsupported', 'rejected by the reviewer'],
  edge: ['!', 'is-supported', 'kept as an edge case'],
  keep: ['✓', 'is-supported', 'kept'],
  new: ['·', 'is-no-claim', 'generated'],
};
const ORDER = ['generate', 'dedupe', 'validate', 'review', 'coverage'];

function statusOf(item, stage) {
  const at = ORDER.indexOf(stage);
  if (at >= 1 && item.duplicateOf) return 'dup';
  if (at >= 2 && item.problems.length) return 'invalid';
  if (at >= 3 && item.review) return item.review.decision === 'reject' ? 'reject' : item.review.decision === 'edge case' ? 'edge' : 'keep';
  return 'new';
}

/** Synthetic-question pipeline. State: traceSynthetic in engine/evals/synthetic.js. */
export function renderSynthetic(stage, step) {
  const { items, stage: st, total, mode } = step.state;
  const active = new Set(step.highlights);
  const kept = items.filter((i) => ['keep', 'edge'].includes(statusOf(i, st)) || (st !== 'review' && st !== 'coverage' && statusOf(i, st) === 'new'));
  const covered = new Set(kept.filter((i) => i.tuple.product && i.tuple.intent && i.tuple.persona).map((i) => `${i.tuple.product}|${i.tuple.intent}|${i.tuple.persona}`));
  const products = ['Trail 500', 'City 3', 'helmet'];
  const intents = ['return', 'warranty', 'how-to', 'order status'];
  const personas = ['first-time rider', 'frustrated customer', 'writes in Hinglish'];
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      col(
        `Questions (${mode === 'naive' ? 'one request for 20' : 'one per tuple'})`,
        h(
          'ol',
          { class: 'cite-sentences' },
          items.map((i) => {
            const [m, c, text] = STATUS[statusOf(i, st)];
            const why = statusOf(i, st) === 'dup' ? `same words as ${i.duplicateOf}` : statusOf(i, st) === 'invalid' ? i.problems.join('; ') : ['reject', 'edge'].includes(statusOf(i, st)) ? i.review.reason : `${i.tuple.product ?? '?'} · ${i.tuple.intent ?? '?'} · ${i.tuple.persona}`;
            return h('li', { class: ['cite-sentence', c, active.has(i.id) && 'is-active'] }, h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, m), h('span', {}, `${i.id}: ${i.question}`, h('span', { class: 'visually-hidden' }, ` (${text})`)), h('span', { class: 'rk-detail' }, why));
          }),
        ),
      ),
      col(
        `Coverage: ${covered.size} of ${total} combinations`,
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'mini-table' },
            h('caption', { class: 'visually-hidden' }, 'Which product, intent and persona combinations have a question: ✓ yes, · no'),
            h('thead', {}, h('tr', {}, h('th', { attrs: { scope: 'col' } }, 'Product · intent'), personas.map((p) => h('th', { attrs: { scope: 'col' } }, p)))),
            h('tbody', {}, products.flatMap((p) => intents.map((it) => h('tr', {}, h('th', { attrs: { scope: 'row' } }, `${p} · ${it}`), personas.map((pe) => h('td', {}, covered.has(`${p}|${it}|${pe}`) ? '✓' : '·')))))),
          ),
        ),
        h('p', { class: 'rk-sub' }, '✓ kept · ! kept as an edge case · ↔ near-duplicate · ✗ invalid or rejected'),
      ),
    ),
  );
}
