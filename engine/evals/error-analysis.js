// Error analysis: read failures, write a free note on each (open coding),
// group the notes into categories (axial coding), count the categories
// (a Pareto table), and estimate how much fixing each one could gain.
// The notes and categories are human work (data/evals/golden-set.js); the
// engine only counts, and offers one automatic hint: whether the pipeline
// first went wrong at retrieval.

import { makeStep } from '../trace.js';
import { round } from './stats.js';

/**
 * Count failure categories, largest first, with each share and the cumulative share.
 * @param {{ id: string, category: string }[]} notes
 */
export function tallyCategories(notes) {
  const counts = new Map();
  for (const n of notes) counts.set(n.category, [...(counts.get(n.category) ?? []), n.id]);
  const total = notes.length;
  let cum = 0;
  return [...counts.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([category, ids]) => {
      cum += ids.length;
      return { category, count: ids.length, ids, share: ids.length / total, cumulative: cum / total };
    });
}

/**
 * Where did the pipeline first go wrong? If the case has gold documents and
 * none was retrieved, the answer never had a chance: 'retrieval'. If a gold
 * document was retrieved, the fault is in what the model did with it:
 * 'generation'. Cases whose right answer is to decline have no gold
 * documents: 'no gold documents' (read the answer).
 */
export function firstFailingStage(goldDocs, retrieved) {
  if (!goldDocs.length) return 'no gold documents';
  return goldDocs.some((d) => retrieved.includes(d)) ? 'generation' : 'retrieval';
}

/**
 * The most the pass rate could rise if every failure in one category were
 * fixed and nothing else changed (an upper bound: fixes can break other cases).
 */
export function ceilingIfFixed({ passes, total, fixedCount }) {
  return { before: passes / total, after: (passes + fixedCount) / total, gain: fixedCount / total };
}

/**
 * The error-analysis loop as a trace: read each failure with its note, group
 * the notes, count, pick the biggest category.
 * @param {{ cases: any[], run: any, labels: Record<string, string>, notes: { id: string, note: string, category: string }[] }} o
 */
export function traceErrorAnalysis({ cases, run, labels, notes }) {
  const steps = [];
  const failed = cases.filter((c) => labels[c.id] === 'fail');
  const passes = cases.length - failed.length;
  const read = [];
  steps.push(
    makeStep({
      state: { phase: 'collect', read: [], tally: [], failedIds: failed.map((c) => c.id) },
      operation: 'collect failures',
      codeLine: 1,
      metrics: { failures: failed.length, cases: cases.length },
      explanation: `${failed.length} of ${cases.length} answers failed. Read every one before deciding what to fix.`,
    }),
  );
  for (const c of failed) {
    const n = notes.find((x) => x.id === c.id);
    const ans = run.answers[c.id];
    const stage = firstFailingStage(c.goldDocs, ans.retrieved);
    read.push({ id: c.id, question: c.question, answer: ans.answer, note: n?.note ?? '(no note)', category: null, stage, retrieved: ans.retrieved, goldDocs: c.goldDocs });
    steps.push(
      makeStep({
        state: { phase: 'open', read: read.map((r) => ({ ...r })), tally: [], current: c.id },
        highlights: [c.id],
        operation: 'read and write a note',
        codeLine: 2,
        metrics: { read: `${read.length}/${failed.length}` },
        explanation: `${c.id}: "${n?.note}" (Automatic hint: ${stage === 'retrieval' ? 'none of the right documents was retrieved' : stage === 'generation' ? 'the right document was retrieved, so the model went wrong after retrieval' : 'no document holds this answer; read it'}.)`,
      }),
    );
  }
  for (const r of read) r.category = notes.find((x) => x.id === r.id)?.category ?? 'uncategorised';
  const tally = tallyCategories(read.map((r) => ({ id: r.id, category: r.category })));
  steps.push(
    makeStep({
      state: { phase: 'axial', read: read.map((r) => ({ ...r })), tally: [] },
      operation: 'group notes into categories',
      codeLine: 3,
      metrics: { categories: tally.length },
      explanation: `The ${read.length} notes fall into ${tally.length} categories: ${tally.map((t) => t.category).join(', ')}.`,
    }),
  );
  const top = tally[0];
  const ceiling = ceilingIfFixed({ passes, total: cases.length, fixedCount: top.count });
  steps.push(
    makeStep({
      state: { phase: 'count', read: read.map((r) => ({ ...r })), tally, passes, total: cases.length },
      highlights: [top.category],
      operation: 'count and pick the biggest',
      codeLine: 4,
      metrics: { biggest: top.category, share: `${Math.round(top.share * 100)}%`, 'pass rate': `${passes}/${cases.length}`, 'at most after fix': `${passes + top.count}/${cases.length}` },
      explanation: `"${top.category}" causes ${top.count} of ${read.length} failures (${Math.round(top.share * 100)}%). Fixing all of them could lift the pass rate from ${round(ceiling.before * 100, 1)}% to at most ${round(ceiling.after * 100, 1)}%; fix it first, then measure again.`,
    }),
  );
  return { steps, result: { failures: read, tally, passes, total: cases.length, top, ceiling } };
}
