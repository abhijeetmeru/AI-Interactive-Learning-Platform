// Traces for the Module 8 retrieval visualizations: query rewriting, HyDE,
// contextual retrieval and parent-child chunking. They use the ranked-columns
// state shape of rank-trace.js, so visualizations/retrieval.js draws them:
//
//   state = { caption, terms?: [], columns: [{ title, subtitle?, rows: [{ id, label, value, valueText, detail?, status? }] }] }

import { makeStep } from '../trace.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const mark = (relevant, id) => (relevant ? (relevant.includes(id) ? 'relevant' : 'irrelevant') : undefined);
const rows = (hits, label, relevant, detail) => hits.map((h, i) => ({ id: h.id, label: label(h.id), value: h.score, valueText: String(r3(h.score)), detail: detail ? detail(h, i) : `rank ${i + 1}`, status: mark(relevant, h.id) }));
const firstRelevant = (hits, relevant) => {
  const i = relevant ? hits.findIndex((h) => relevant.includes(h.id)) : -1;
  return i < 0 ? 'not in list' : `rank ${i + 1}`;
};

/**
 * Follow-up question: search the raw follow-up, the whole chat glued together, and the rewritten question.
 * @param {{ turns: { role: string, content: string }[], followUp: string, naive: string, rewrite: string,
 *           search: (q: string) => { id: string, score: number }[], label: (id: string) => string, relevant?: string[] }} o
 */
export function traceQueryRewrite({ turns, followUp, naive, rewrite, search, label, relevant }) {
  const chat = turns.map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`).join(' · ');
  const caption = `Chat: ${chat} · then: "${followUp}"`;
  const raw = search(followUp);
  const glued = search(naive);
  const rewritten = search(rewrite);
  const col = (title, q, hits) => ({ title, subtitle: `query: "${q}"`, rows: rows(hits, label, relevant) });
  const cRaw = col('Follow-up as typed', followUp, raw);
  const cGlued = col('Whole chat glued on', naive, glued);
  const cRewrite = col('Rewritten by the model', rewrite, rewritten);
  const steps = [
    makeStep({
      state: { caption, columns: [cRaw] },
      operation: 'search the follow-up as typed',
      codeLine: 1,
      highlights: raw.map((h) => h.id),
      metrics: { 'first relevant (as typed)': firstRelevant(raw, relevant) },
      explanation: `On its own, "${followUp}" has lost what it refers to. Keyword search can only use the words that are left.`,
    }),
    makeStep({
      state: { caption, columns: [cRaw, cGlued] },
      operation: 'cheap fix: glue the earlier questions on',
      codeLine: 2,
      highlights: glued.map((h) => h.id),
      metrics: { 'first relevant (as typed)': firstRelevant(raw, relevant), 'first relevant (glued)': firstRelevant(glued, relevant) },
      explanation: 'Gluing the earlier user messages on brings the missing words back, but also the old topic, which can now outrank the new one.',
    }),
    makeStep({
      state: { caption, columns: [cRaw, cGlued, cRewrite] },
      operation: 'ask the model for a standalone question',
      codeLine: 3,
      highlights: rewritten.map((h) => h.id),
      metrics: { 'first relevant (as typed)': firstRelevant(raw, relevant), 'first relevant (glued)': firstRelevant(glued, relevant), 'first relevant (rewritten)': firstRelevant(rewritten, relevant) },
      explanation: `The rewrite keeps only what the new question needs: "${rewrite}". It costs one extra model call before every search (simulated here).`,
    }),
  ];
  return { steps, result: rewritten };
}

/**
 * HyDE: search with the question, with the pretend answer, and with both.
 * @param {{ query: string, draft: string, search: (q: string) => { id: string, score: number }[], combined: { id: string, score: number }[],
 *           combinedTitle: string, method: string, label: (id: string) => string, relevant?: string[] }} o
 */
export function traceHyde({ query, draft, search, combined, combinedTitle, method, label, relevant }) {
  const caption = `Question: "${query}"`;
  const q = search(query);
  const d = search(draft);
  const cq = { title: 'Search with the question', subtitle: method, rows: rows(q, label, relevant) };
  const cd = { title: 'Search with the pretend answer', subtitle: `"${draft.slice(0, 90)}${draft.length > 90 ? '…' : ''}"`, rows: rows(d, label, relevant) };
  const cc = { title: combinedTitle, subtitle: method, rows: rows(combined, label, relevant) };
  const steps = [
    makeStep({ state: { caption, columns: [cq] }, operation: 'search with the short question', codeLine: 1, highlights: q.map((h) => h.id), metrics: { 'first relevant (question)': firstRelevant(q, relevant) }, explanation: 'A short question and a passage that answers it look quite different: different length, different words, different style.' }),
    makeStep({
      state: { caption: `${caption} · pretend answer (simulated): "${draft}"`, columns: [cq] },
      operation: 'ask the model to write a pretend answer',
      codeLine: 2,
      highlights: [],
      metrics: { 'pretend answer words': draft.split(/\s+/).length },
      explanation: 'The model writes a plausible answer without seeing your documents. Its facts may be wrong; HyDE only uses how it is worded.',
    }),
    makeStep({ state: { caption, columns: [cq, cd] }, operation: 'search with the pretend answer', codeLine: 3, highlights: d.map((h) => h.id), metrics: { 'first relevant (question)': firstRelevant(q, relevant), 'first relevant (pretend answer)': firstRelevant(d, relevant) }, explanation: 'The pretend answer uses document-like words ("salary", "refund", "shipping"), so it can land nearer the real answer. It can also drift towards whatever it got wrong.' }),
    makeStep({
      state: { caption, columns: [cq, cd, cc] },
      operation: 'combine question and pretend answer',
      codeLine: 4,
      highlights: combined.map((h) => h.id),
      metrics: { 'first relevant (question)': firstRelevant(q, relevant), 'first relevant (pretend answer)': firstRelevant(d, relevant), 'first relevant (combined)': firstRelevant(combined, relevant) },
      explanation: 'Keeping the question in the search is a safety net: the original HyDE paper averages the question vector with the pretend-answer vectors.',
    }),
  ];
  return { steps, result: combined };
}

/**
 * Contextual retrieval: the same chunks indexed bare and with a context sentence.
 * @param {{ query: string, bare: { id: string, score: number }[], withContext: { id: string, score: number }[], text: (id: string, index: 'raw'|'context') => string,
 *           relevant?: string[], method: string }} o
 */
export function traceContextual({ query, bare, withContext, text, relevant, method }) {
  const caption = `Question: "${query}" · ${method}`;
  const lab = (index) => (id) => `${id}: ${text(id, index)}`;
  const c1 = { title: 'Chunks on their own', subtitle: 'each sentence indexed as it is', rows: rows(bare, lab('raw'), relevant) };
  const c2 = { title: 'Chunks with context', subtitle: 'a context sentence is added before indexing', rows: rows(withContext, lab('context'), relevant) };
  const example = relevant?.[0];
  const steps = [
    makeStep({ state: { caption, columns: [c1] }, operation: 'search bare chunks', codeLine: 1, highlights: bare.map((h) => h.id), metrics: { 'first relevant (bare)': firstRelevant(bare, relevant) }, explanation: 'Small chunks are precise, but many of them no longer say what they are about ("Folded, it measures…": what does?).' }),
    makeStep({
      state: { caption: example ? `${caption} · the answer chunk with context: "${text(example, 'context')}"` : caption, columns: [c1] },
      operation: 'add a context sentence to every chunk',
      codeLine: 2,
      highlights: example ? [example] : [],
      metrics: { chunks: 'all re-indexed' },
      explanation: 'Before indexing, a model writes one sentence saying where each chunk comes from. It is done once per chunk, ahead of time, not per question.',
    }),
    makeStep({ state: { caption, columns: [c1, c2] }, operation: 'search the contextual chunks', codeLine: 3, highlights: withContext.map((h) => h.id), metrics: { 'first relevant (bare)': firstRelevant(bare, relevant), 'first relevant (with context)': firstRelevant(withContext, relevant) }, explanation: 'The question\u2019s words for the product or topic now match the context sentence, so the right chunk can rise.' }),
  ];
  return { steps, result: withContext };
}

/**
 * Parent-child: match small children, hand over their parents.
 * @param {{ query: string, children: { id: string, score: number }[], parents: { id: string, children: string[], bestRank: number }[],
 *           childText: (id: string) => string, parentText: (id: string) => string, tokens: (texts: string[]) => number, fact?: string, relevant?: string[] }} o
 */
export function traceParentChild({ query, children, parents, childText, parentText, tokens, fact }) {
  const caption = `Question: "${query}"${fact ? ` · the answer needs: "${fact}"` : ''}`;
  const has = (t) => (fact ? t.toLowerCase().includes(fact.toLowerCase()) : false);
  const childCol = {
    title: 'Match small children (sentences)',
    subtitle: 'precise matching',
    rows: children.map((c, i) => ({ id: c.id, label: `${c.id}: ${childText(c.id)}`, value: c.score, valueText: String(r3(c.score)), detail: `rank ${i + 1}`, status: fact ? (has(childText(c.id)) ? 'relevant' : 'irrelevant') : undefined })),
  };
  const parentCol = {
    title: 'Hand over their parents (sections)',
    subtitle: 'full context for the model',
    rows: parents.map((p) => ({ id: p.id, label: `${p.id}: ${parentText(p.id)}`, value: p.children.length, valueText: `${p.children.length} hit${p.children.length > 1 ? 's' : ''}`, detail: `from child rank ${p.bestRank}`, status: fact ? (has(parentText(p.id)) ? 'relevant' : 'irrelevant') : 'selected' })),
  };
  const childTexts = children.map((c) => childText(c.id));
  const parentTexts = parents.map((p) => parentText(p.id));
  const steps = [
    makeStep({ state: { caption, columns: [childCol] }, operation: 'search the children', codeLine: 1, highlights: children.map((c) => c.id), metrics: { 'tokens if we send children': tokens(childTexts), 'fact in children': fact ? (childTexts.some(has) ? 'yes' : 'no') : '–' }, explanation: 'Each child is one sentence, so a match means exactly that sentence uses the question\u2019s words. But the sentence may not hold the whole answer.' }),
    makeStep({ state: { caption, columns: [childCol, parentCol] }, operation: 'swap each child for its parent, drop repeats', codeLine: 2, highlights: parents.map((p) => p.id), metrics: { 'tokens if we send children': tokens(childTexts), 'tokens if we send parents': tokens(parentTexts), 'fact in parents': fact ? (parentTexts.some(has) ? 'yes' : 'no') : '–' }, explanation: 'Two children from the same section become one parent. The model reads whole sections: more tokens, but the neighbouring sentences come along.' }),
  ];
  return { steps, result: parents };
}
