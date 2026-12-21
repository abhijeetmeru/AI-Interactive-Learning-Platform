// Renderers for the Module 15 visualizations: a GraphRAG index and query,
// a retrieval agent against a fixed pipeline, recall@k, MRR and nDCG,
// faithfulness, answer relevance and context precision. Stateless:
// (stage, step) → void. Colours are always paired with a symbol
// (✓ relevant / supported / correct, ✗ not, ★ graded relevance, ⊘ stopped).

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
const fmt = (x, d = 2) => (x === null || x === undefined ? '—' : typeof x === 'number' ? x.toFixed(d) : String(x));
const short = (s, n = 110) => (s && s.length > n ? `${s.slice(0, n)}…` : s ?? '');
function svgEl(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  svg.append(n);
  return n;
}
const row = (label, { relevant = false, irrelevant = false, active = false, mark = '', note = null, value = '' } = {}) =>
  h('li', { class: ['rk-row', relevant && 'is-relevant', irrelevant && 'is-irrelevant', active && 'is-active'] }, h('span', { class: 'rk-label' }, label), h('span', { class: 'rk-value' }, value), h('span', { class: 'rk-mark' }, mark), note && h('span', { class: 'rk-detail' }, note));

// ---------- GraphRAG ----------

/** State: traceGraphRag in engine/advanced-rag/graphrag.js. Nodes are laid out by community, one sector each. */
export function renderGraphRag(stage, step) {
  const s = step.state;
  const W = 640;
  const H = 360;
  const visible = new Set(s.visible);
  const comms = s.communities;
  const pos = new Map();
  comms.forEach((members, ci) => {
    const angle = (2 * Math.PI * ci) / comms.length - Math.PI / 2;
    const cx = W / 2 + Math.cos(angle) * 190;
    const cy = H / 2 + Math.sin(angle) * 120;
    members.forEach((n, i) => {
      const a = (2 * Math.PI * i) / members.length;
      const r = members.length > 1 ? 22 + 6 * members.length : 0;
      pos.set(n, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.7, c: ci + 1 });
    });
  });
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'hnsw-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Knowledge graph: ${visible.size} entities, ${s.communities.length} communities${s.seeds ? `; local search from ${s.seeds.map((x) => x.name).join(', ')}` : ''}.`);
  const hl = new Set(s.highlightEdges ?? []);
  for (const e of s.edges) {
    if (!visible.has(e.source) || !visible.has(e.target)) continue;
    const a = pos.get(e.source);
    const b = pos.get(e.target);
    if (!a || !b) continue;
    const on = hl.has(`${e.source}\u0000${e.target}`);
    svgEl(svg, 'line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: ['hnsw-edge', on && 'fw-edge-cond'].filter(Boolean).join(' '), 'stroke-width': on ? 2.5 : 1 });
  }
  const seeds = new Set((s.seeds ?? []).map((x) => x.name));
  const reached = new Set(s.reached ?? []);
  const merged = new Set((s.merged ?? []).flat());
  const typeMark = { project: '◆', component: '▪', supplier: '▲', person: '●', organisation: '■', place: '⌂', event: '✦' };
  for (const n of s.nodes) {
    if (!visible.has(n.name)) continue;
    const p = pos.get(n.name);
    const cls = ['hnsw-node', seeds.has(n.name) && 'is-top', reached.has(n.name) && !seeds.has(n.name) && 'is-found', merged.has(n.name) && 'is-visited', step.highlights.includes(n.name) && 'is-current'].filter(Boolean).join(' ');
    svgEl(svg, 'circle', { cx: p.x, cy: p.y, r: 7, class: cls });
    svgEl(svg, 'text', { x: p.x, y: p.y - 10, class: 'hnsw-label', 'text-anchor': 'middle' }, `${typeMark[n.type] ?? ''}${n.name.length > 18 ? `${n.name.slice(0, 17)}…` : n.name}${s.showCommunities ? ` ·C${p.c}` : ''}`);
  }
  const answerCol = s.answer
    ? col(
        s.phase === 'chunks' ? 'Chunk RAG answer' : 'GraphRAG answer',
        h('p', { class: 'rk-sub' }, `Question (${s.kind}): ${s.question}`),
        h('p', { class: 'ag-text' }, short(s.answer, 420)),
        s.grade && status(s.grade.correct, `${s.grade.score} of ${s.grade.of} ${s.kind === 'global' ? 'risk themes' : 'expected names'}${s.chunkGrade && s.phase !== 'chunks' ? ` (chunk RAG: ${s.chunkGrade.score} of ${s.chunkGrade.of})` : ''}`),
      )
    : col('Index so far', h('p', { class: 'rk-sub' }, s.doc ? `Last document: ${s.doc.id} ${s.doc.title} (${s.doc.entities} entities, ${s.doc.relations} relations)` : `${visible.size} entities, ${s.edges.length} relations`), s.merged?.length ? h('p', { class: 'rk-sub' }, `Merged: ${s.merged.map((g) => g.join(' = ')).join('; ')}`) : null);
  const extra = s.partials
    ? col('Map step: points from each community report', table(['Community', 'Points', 'Score'], s.partials.map((p) => [`C${p.community}`, p.points.length ? short(p.points.join(' '), 140) : '—', String(p.score)]), { caption: 'Map step' }))
    : s.hits
      ? col('Retrieved documents', h('ol', { class: 'rk-list' }, s.hits.map((x) => row(`${x.id} ${x.title}`, { value: fmt(x.score) }))))
      : s.seeds
        ? col('Local search context', h('p', { class: 'rk-sub' }, `Seeds: ${s.seeds.map((x) => `${x.name} (${x.score})`).join(', ')}. Entities reached within 3 links: ${s.reached.length}.`))
        : null;
  replaceChildren(
    stage,
    h('div', { class: 'fw-graph' }, svg, h('p', { class: 'rk-sub' }, '◆ project ▪ component ▲ supplier ● person ■ organisation ⌂ place ✦ event · filled: seed entity · outlined: reached / merged · thick line: relation in the local-search context · Cn: community')),
    two(answerCol, extra ?? col('Communities', h('ol', { class: 'rk-list' }, s.communities.map((m, i) => row(`C${i + 1}`, { value: String(m.length), note: short(m.join(', '), 120) }))))),
  );
}

// ---------- Agentic RAG ----------

/** State: traceAgentic in engine/advanced-rag/agentic.js. */
export function renderAgentic(stage, step) {
  const s = step.state;
  const p = s.pipeline;
  const turns = s.agentTurns.map((t, i) =>
    t.kind === 'search'
      ? row(`${i + 1}. ${t.tool === 'search_help_center' ? 'help centre' : 'launch docs'}: “${t.query}”`, { active: i === s.agentTurns.length - 1, note: `${t.thought ? `${t.thought} ` : ''}→ ${t.results.map((r) => r.id).join(', ') || 'nothing'}`, value: `call ${t.call}` })
      : row(`${i + 1}. answer`, { active: true, value: `call ${t.call}`, note: short(t.text, 260) }),
  );
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `Question (${s.kind}): “${s.question}” — ${s.note}`),
    two(
      col(
        'Fixed pipeline: search once, answer',
        h('p', { class: 'rk-sub' }, `Search both collections for the question → ${p.searches[0].results.map((r) => r.id).join(', ') || 'nothing'}`),
        h('p', { class: 'ag-text' }, short(p.answer, 300)),
        status(p.grade.correct, `${p.grade.correct ? '✓ correct' : '✗ not correct'} · 1 search, 1 model call, ${p.usage.input_tokens + p.usage.output_tokens} tokens`),
      ),
      col(
        'Agent: decides, searches, checks, answers',
        s.agentTurns.length ? h('ol', { class: 'rk-list' }, turns) : h('p', { class: 'rk-sub' }, 'Step forward to watch the agent.'),
        s.agentDone && s.agentGrade && status(s.agentGrade.correct, `${s.agentGrade.correct ? '✓ correct' : '✗ not correct'}${s.stopReason === 'max turns' ? ' · ⊘ stopped at the turn limit' : ''}`),
      ),
    ),
  );
}

// ---------- Recall@k ----------

/** State: traceRetrievalEval in engine/advanced-rag/rag-eval.js. */
export function renderRecall(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(stage, col(`Averages over ${s.total} answerable cases (k = ${s.k})`, table(['Metric', 'Value'], [[`Recall@${s.k}`, fmt(s.averages.recall, 3)], [`Hit rate@${s.k}`, fmt(s.averages.hit, 3)], [`Precision@${s.k}`, fmt(s.averages.precision, 3)], ['MRR', fmt(s.averages.rr, 3)], [`nDCG@${s.k}`, fmt(s.averages.ndcg, 3)]], { caption: 'Averages' })));
    return;
  }
  const c = s.case;
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${c.id}: “${c.question}” · relevant: ${c.relevant.join(', ')}`),
    two(
      col(
        'Ranked passages',
        h(
          'ol',
          { class: 'rk-list' },
          c.ranked.map((id, i) => row(`${i + 1}. ${id}`, { relevant: c.relevant.includes(id), irrelevant: !c.relevant.includes(id), active: i < s.k, mark: c.relevant.includes(id) ? '✓' : '✗', note: i < s.k ? `in the top ${s.k}` : null })),
        ),
      ),
      col(
        'This case and the running average',
        table(['Metric', 'This case', `Mean of ${s.done}`], [[`Recall@${s.k}`, fmt(s.metrics.recall), fmt(s.averages.recall, 3)], [`Hit rate@${s.k}`, fmt(s.metrics.hit, 0), fmt(s.averages.hit, 3)], [`Precision@${s.k}`, fmt(s.metrics.precision), fmt(s.averages.precision, 3)], ['Reciprocal rank', fmt(s.metrics.rr), fmt(s.averages.rr, 3)]], { caption: 'Metrics' }),
      ),
    ),
  );
}

// ---------- MRR and nDCG ----------

/** State: traceRankingEval in engine/advanced-rag/rag-eval.js. */
export function renderRanking(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(stage, col(`Averages over ${s.total} cases`, table(['Metric', 'Value'], [['MRR', fmt(s.mrr, 3)], [`nDCG@${s.k}`, fmt(s.meanNdcg, 3)]], { caption: 'Averages' })), s.ideal === 'retrieved' && status(false, '⚠ Ideal list built from the retrieved passages only: nDCG is too high.'));
    return;
  }
  const dcgRows = s.rows.map((r) => [`${r.rank}. ${r.id}`, `${'★'.repeat(r.grade) || '·'} ${r.grade}`, String(r.gain), fmt(r.discount), fmt(r.contribution)]);
  const idealRows = s.idealRows.map((r) => [`${r.rank}. ${r.id}`, `${'★'.repeat(r.grade)} ${r.grade}`, fmt(r.contribution)]);
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${s.case.id}: “${s.case.question}”`),
    two(
      col(`Retrieved top ${s.k}: DCG = ${fmt(s.dcg)}`, table(['Rank', 'Grade', 'Gain 2^g−1', 'log2(rank+1)', 'Gain ÷ log'], dcgRows, { caption: 'DCG' })),
      col(`Ideal order${s.ideal === 'retrieved' ? ' (retrieved only ⚠)' : ''}: IDCG = ${fmt(s.idcg)}`, table(['Rank', 'Grade', 'Gain ÷ log'], idealRows, { caption: 'Ideal DCG' }), h('p', { class: 'rk-sub' }, `RR ${fmt(s.rr)} · nDCG@${s.k} ${fmt(s.ndcg)} · MRR so far ${fmt(s.mrr, 3)} · mean nDCG so far ${fmt(s.meanNdcg, 3)}`)),
    ),
  );
}

// ---------- Faithfulness ----------

/** State: traceFaithfulness in engine/advanced-rag/rag-eval.js. */
export function renderFaithfulness(stage, step) {
  const s = step.state;
  if (s.final) {
    const q = s.quadrants;
    replaceChildren(
      stage,
      col(
        `Assistant ${s.version}: faithfulness (careful reader) against the human pass/fail label`,
        table(['', 'Labelled correct', 'Labelled wrong'], [['Every claim supported', q.faithfulCorrect.join(' ') || '—', { text: q.faithfulWrong.join(' ') || '—', bad: q.faithfulWrong.length > 0 }], ['Some claim not supported', q.unfaithfulCorrect.join(' ') || '—', q.unfaithfulWrong.join(' ') || '—']], { caption: 'Quadrants' }),
        h('p', { class: 'rk-sub' }, `No claims (refusals): ${q.noClaims.join(' ') || 'none'} · simulated judge mean ${fmt(s.meanJudge, 3)} · ${s.usage.calls} model calls`),
      ),
    );
    return;
  }
  const r = s.row;
  const units = r.units.map((u, i) => {
    const author = r.authorClaims?.[i]?.verdict;
    return row(`${u.verdict ? '✓' : '✗'} ${u.text}`, { relevant: Boolean(u.verdict), irrelevant: !u.verdict, value: author ? `reader: ${author}` : '', note: u.why });
  });
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${r.id}: “${r.question}” · retrieved: ${r.retrieved.join(', ') || 'nothing'} · people said: ${r.label}`),
    h('p', { class: 'ag-text' }, `Answer: ${r.answer}`),
    col(`${s.unit === 'claim' ? 'Claims' : 'Sentences'}, judged against the retrieved passages`, units.length ? h('ol', { class: 'rk-list' }, units) : h('p', { class: 'rk-sub' }, 'No checkable claims.')),
    h('p', { class: 'rk-sub' }, `Faithfulness ${fmt(r.judge)} (careful reader: ${fmt(r.author)}) · mean so far ${fmt(s.meanJudge, 3)}`),
  );
}

// ---------- Answer relevance ----------

/** State: traceRelevance in engine/advanced-rag/rag-eval.js. */
export function renderRelevance(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(stage, col(`Assistant ${s.version}: answer relevance by what the answer did`, table(['Author\u2019s label', 'Answers', 'Mean score'], Object.entries(s.byLabel).filter(([, v]) => v.n).map(([k, v]) => [k, String(v.n), fmt(v.mean, 3)]), { caption: 'By label' }), h('p', { class: 'rk-sub' }, `Mean over all answers ${fmt(s.mean, 3)} · ${s.usage.calls} model calls`)));
    return;
  }
  const r = s.row;
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${r.id}: “${r.question}” · author: ${r.author} · people said: ${r.label}`),
    h('p', { class: 'ag-text' }, `Answer: ${r.answer}`),
    col('Questions written back from the answer (approximate vectors)', h('ol', { class: 'rk-list' }, r.questions.map((q, i) => row(q, { value: fmt(r.sims[i]) })))),
    status(!r.noncommittal && r.score >= 0.85, `${r.noncommittal ? '⊘ noncommittal → 0' : `mean similarity ${fmt(r.score)}`} · mean so far ${fmt(s.mean, 3)}`),
  );
}

// ---------- Context precision ----------

/** State: traceContext in engine/advanced-rag/rag-eval.js. */
export function renderContext(stage, step) {
  const s = step.state;
  if (s.final) {
    replaceChildren(stage, col(`Averages over ${s.total} cases`, table(['Metric', 'Value'], [['Context precision (rank-aware)', fmt(s.meanPrecision, 3)], ['Plain precision', fmt(s.meanPlain, 3)], ['Context recall', fmt(s.meanRecall, 3)], ['Judge calls', String(s.usage.calls)]], { caption: 'Averages' })));
    return;
  }
  const r = s.row;
  replaceChildren(
    stage,
    h('p', { class: 'rk-sub' }, `${r.id}: “${r.question}”`),
    two(
      col(
        'Retrieved, in order',
        h(
          'ol',
          { class: 'rk-list' },
          r.atK.map((x) => row(`${x.rank}. ${x.id}`, { relevant: x.useful, irrelevant: !x.useful, mark: x.useful ? '✓' : '✗', value: x.useful ? `P@${x.rank} = ${fmt(x.precisionAtK)}` : '', note: x.useful !== x.truth ? `reference claims say ${x.truth ? 'useful' : 'not useful'}` : null })),
        ),
      ),
      col(
        'This case',
        table(['Metric', 'Value'], [['Context precision', fmt(r.precision)], ['Plain precision', fmt(r.plain)], ['Context recall', `${fmt(r.recall.value)} (${r.recall.covered}/${r.recall.total})`]], { caption: 'Case metrics' }),
        r.recall.missing.length ? h('p', { class: 'rk-sub' }, `Not covered: ${r.recall.missing.join(' ')}`) : null,
        h('p', { class: 'rk-sub' }, `Means so far: precision ${fmt(s.meanPrecision, 3)}, recall ${fmt(s.meanRecall, 3)}`),
      ),
    ),
  );
}
