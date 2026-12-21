// Human labelling: compare two annotators' labels (raw agreement, Cohen's
// kappa, which items they disagree on), merge them by adjudication, and
// estimate what a labelling round costs in time.

import { makeStep } from '../trace.js';
import { cohensKappa, kappaBand, round } from './stats.js';

/**
 * Agreement between two annotators on the same items.
 * @param {Record<string, string>} a  id → label
 * @param {Record<string, string>} b
 */
export function agreementReport(a, b) {
  const ids = Object.keys(a);
  const la = ids.map((id) => a[id]);
  const lb = ids.map((id) => b[id]);
  const { po, pe, kappa } = cohensKappa(la, lb);
  const table = { passPass: 0, passFail: 0, failPass: 0, failFail: 0 };
  ids.forEach((id) => {
    const k = `${a[id]}${b[id][0].toUpperCase()}${b[id].slice(1)}`;
    table[k] += 1;
  });
  return { n: ids.length, po, pe, kappa, band: kappaBand(kappa), disagreements: ids.filter((id) => a[id] !== b[id]), table };
}

/** Merge two annotators: agreed items keep their label; disagreements take the adjudicator's decision. Throws if one is missing. */
export function adjudicate(a, b, decisions) {
  const out = {};
  for (const id of Object.keys(a)) {
    if (a[id] === b[id]) out[id] = a[id];
    else if (decisions[id]) out[id] = decisions[id];
    else throw new Error(`no decision for ${id}, where the annotators disagree`);
  }
  return out;
}

/** Hours for a labelling round: items × annotators × minutes per label, plus adjudication of disagreements. */
export function labelingHours({ items, annotators = 2, minutesPerLabel, disagreements = 0, minutesPerAdjudication = 3 }) {
  return (items * annotators * minutesPerLabel + disagreements * minutesPerAdjudication) / 60;
}

/**
 * Two annotators label the same answers; the trace walks through the items
 * and keeps a running agreement and kappa.
 * @param {{ cases: any[], run: any, round: { guideline: string, a: Record<string,string>, b: Record<string,string>, notesB?: Record<string,string> }, guidelines: any, names: { a: string, b: string } }} o
 */
export function traceLabeling({ cases, run, round: r, guidelines, names }) {
  const steps = [];
  const rows = [];
  steps.push(
    makeStep({
      state: { rows: [], current: null, guideline: guidelines[r.guideline], names },
      operation: 'hand out the guideline',
      codeLine: 1,
      metrics: { guideline: r.guideline, items: cases.length },
      explanation: `${names.a} and ${names.b} label the same ${cases.length} answers separately, using guideline ${r.guideline}, without seeing each other\u2019s labels.`,
    }),
  );
  for (const c of cases) {
    rows.push({ id: c.id, question: c.question, answer: run.answers[c.id].answer, a: r.a[c.id], b: r.b[c.id], noteB: r.notesB?.[c.id] ?? null });
    const rep = agreementReport(Object.fromEntries(rows.map((x) => [x.id, x.a])), Object.fromEntries(rows.map((x) => [x.id, x.b])));
    const agree = r.a[c.id] === r.b[c.id];
    steps.push(
      makeStep({
        state: { rows: rows.map((x) => ({ ...x })), current: c.id, guideline: guidelines[r.guideline], names },
        highlights: [c.id],
        operation: agree ? 'both agree' : 'they disagree',
        codeLine: 2,
        metrics: { labelled: rows.length, agree: `${rows.length - rep.disagreements.length}/${rows.length}`, kappa: Number.isFinite(rep.kappa) ? round(rep.kappa, 2) : '–' },
        explanation: agree ? `${c.id}: both say ${r.a[c.id].toUpperCase()}.` : `${c.id}: ${names.a.split(' ')[0]} says ${r.a[c.id].toUpperCase()}, ${names.b.split(' ')[0]} says ${r.b[c.id].toUpperCase()}${r.notesB?.[c.id] ? ` ("${r.notesB[c.id]}")` : ''}.`,
      }),
    );
  }
  const rep = agreementReport(r.a, r.b);
  steps.push(
    makeStep({
      state: { rows: rows.map((x) => ({ ...x })), current: null, guideline: guidelines[r.guideline], names, report: rep, done: true },
      operation: 'measure agreement',
      codeLine: 3,
      metrics: { agreement: `${Math.round(rep.po * 100)}%`, kappa: round(rep.kappa, 2), disagreements: rep.disagreements.length },
      explanation: `They agree on ${rep.n - rep.disagreements.length} of ${rep.n} (${round(rep.po * 100, 1)}%). Chance alone would give ${round(rep.pe * 100, 1)}%, so kappa = ${round(rep.kappa, 2)} (${rep.band} on the Landis and Koch scale). Disagreements: ${rep.disagreements.join(', ') || 'none'}.`,
    }),
  );
  return { steps, result: rep };
}
