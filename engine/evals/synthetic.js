// Synthetic test data: list the dimensions that matter (product × intent ×
// persona), have a model write one question per combination ("tuple"),
// then filter: remove near-duplicates, reject invalid questions (unknown
// products, malformed order numbers), and let a person review the rest.
// Compared with asking for "20 test questions", this covers far more of the
// space. The generator is the Mock LLM (simulated: templates, with a few
// deliberate mistakes), so the lesson measures the filtering, not a model.

import { makeStep } from '../trace.js';
import { contentWords, jaccard } from './stats.js';

export const SYNTH_INSTRUCTION = 'You write realistic test questions that customers might send to Acme Cycles\u2019 support assistant. Write exactly one question for the given product, intent and persona, in the customer\u2019s own voice. Reply with the question only.';

/** Every combination of the dimensions, in a fixed order. */
export function allTuples(dimensions) {
  const out = [];
  for (const product of dimensions.product) for (const intent of dimensions.intent) for (const persona of dimensions.persona) out.push({ product, intent, persona });
  return out;
}

export const tupleKey = (t) => `${t.product}|${t.intent}|${t.persona}`;

export function synthMessages(tuple) {
  return [
    { role: 'system', content: SYNTH_INSTRUCTION },
    { role: 'user', content: `Product: ${tuple.product}\nIntent: ${tuple.intent}\nPersona: ${tuple.persona}` },
  ];
}

export function parseTuple(text) {
  const get = (k) => text.match(new RegExp(`^${k}: (.+)$`, 'm'))?.[1]?.trim() ?? null;
  return { product: get('Product'), intent: get('Intent'), persona: get('Persona') };
}

/** Guess a question's tuple from its words (used to measure what a list covers). Unknown parts are null. */
export function classifyQuestion(q) {
  const product = /trail/i.test(q) ? 'Trail 500' : /city/i.test(q) ? 'City 3' : /helmet/i.test(q) ? 'helmet' : null;
  const intent = /return|money back|refund/i.test(q)
    ? 'return'
    : /warrant/i.test(q)
      ? 'warranty'
      : /arrive|order|track|deliver|aayega/i.test(q)
        ? 'order status'
        : /contact|payment|address|waterproof|cancel|last\?/i.test(q)
          ? null
          : /how do|how does|charge|fold|adjust|kaise|fix/i.test(q)
            ? 'how-to'
            : null;
  const persona = /\b(hai|kab|kaise|karna|ka|ki|ko|mera|karein|karun|aayega)\b/i.test(q) ? 'writes in Hinglish' : /[!?]{2,}|\bNOW\b|useless|ages|better cover|EVERYTHING|impossible|driving me mad/.test(q) ? 'frustrated customer' : 'first-time rider';
  return { product, intent, persona };
}

/** Distinct complete tuples among questions (each { tuple }). */
export function tupleCoverage(items) {
  return new Set(items.filter((i) => i.tuple.product && i.tuple.intent && i.tuple.persona).map((i) => tupleKey(i.tuple))).size;
}

/** Mark near-duplicates: a question whose content words overlap an earlier kept one by at least `threshold` (Jaccard). */
export function markDuplicates(items, threshold = 0.7) {
  const kept = [];
  return items.map((it) => {
    const words = contentWords(it.question);
    const twin = kept.find((k) => jaccard(k.words, words) >= threshold);
    if (twin) return { ...it, duplicateOf: twin.id, similarity: jaccard(twin.words, words) };
    kept.push({ id: it.id, words });
    return { ...it, duplicateOf: null };
  });
}

/** Problems that make a generated question unusable (empty = valid). */
export function validateQuestion(q, knownProducts) {
  const p = [];
  for (const m of q.matchAll(/\b(?:Trail|City)\s*\d+(?:\s*(?:Pro|X|Plus))?\b/g)) if (!knownProducts.includes(m[0])) p.push(`names a product Acme does not sell: "${m[0]}"`);
  if (/#\d+/.test(q)) p.push('order number is not in Acme\u2019s AC-12345 format, so no order can be looked up');
  return p;
}

/** Ask the model for one question per tuple. */
export function generateFromTuples({ llm, tuples }) {
  return tuples.map((t, i) => {
    const res = llm.chatSync({ messages: synthMessages(t), temperature: 0.7, seed: i });
    return { id: `s${String(i + 1).padStart(2, '0')}`, tuple: t, question: res.content.trim(), usage: res.usage };
  });
}

/** Ask the model once for a list ("Write 20 test questions…"); each line becomes a question with a guessed tuple. */
export function generateNaive({ llm, prompt }) {
  const res = llm.chatSync({ messages: [{ role: 'user', content: prompt }], temperature: 0.7 });
  return res.content
    .split('\n')
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean)
    .map((q, i) => ({ id: `n${String(i + 1).padStart(2, '0')}`, tuple: classifyQuestion(q), question: q }));
}

/**
 * Filter generated questions: duplicates, then invalid ones, then human review.
 * @param {{ items: any[], knownProducts: string[], review?: Record<string, { decision: string, reason: string }>, threshold?: number }} o
 */
export function filterQuestions({ items, knownProducts, review = {}, threshold = 0.7 }) {
  const marked = markDuplicates(items, threshold).map((it) => ({ ...it, problems: it.duplicateOf ? [] : validateQuestion(it.question, knownProducts) }));
  const afterDup = marked.filter((i) => !i.duplicateOf);
  const valid = afterDup.filter((i) => i.problems.length === 0);
  const reviewed = valid.map((i) => ({ ...i, review: review[tupleKey(i.tuple)] ?? { decision: 'keep', reason: '' } }));
  const kept = reviewed.filter((i) => i.review.decision !== 'reject');
  return {
    items: marked.map((m) => ({ ...m, review: reviewed.find((r) => r.id === m.id)?.review ?? null })),
    generated: items.length,
    duplicates: items.length - afterDup.length,
    invalid: afterDup.length - valid.length,
    rejected: reviewed.length - kept.length,
    edgeCases: kept.filter((k) => k.review.decision === 'edge case').length,
    kept: kept.length,
    keptIds: kept.map((k) => k.id),
    coverage: tupleCoverage(kept),
  };
}

/**
 * The whole pipeline as a trace: generate, remove duplicates, validate, review, measure coverage.
 * @param {{ llm: any, mode: 'naive'|'tuples', dimensions: any, naivePrompt: string, knownProducts: string[], review: any }} o
 */
export function traceSynthetic({ llm, mode, dimensions, naivePrompt, knownProducts, review }) {
  const steps = [];
  const total = allTuples(dimensions).length;
  const items = mode === 'naive' ? generateNaive({ llm, prompt: naivePrompt }) : generateFromTuples({ llm, tuples: allTuples(dimensions) });
  const f = filterQuestions({ items, knownProducts, review: mode === 'naive' ? {} : review });
  const view = (stage) => ({ mode, stage, items: f.items.map((i) => ({ id: i.id, question: i.question, tuple: i.tuple, duplicateOf: i.duplicateOf, problems: i.problems, review: i.review })), total });
  steps.push(
    makeStep({
      state: view('generate'),
      operation: 'generate',
      codeLine: 1,
      metrics: { generated: items.length, 'model calls': mode === 'naive' ? 1 : items.length },
      explanation: mode === 'naive' ? `One request: "${naivePrompt}" The model returns ${items.length} questions.` : `${total} tuples (${dimensions.product.length} products × ${dimensions.intent.length} intents × ${dimensions.persona.length} personas); one model call writes one question for each.`,
    }),
  );
  steps.push(
    makeStep({
      state: view('dedupe'),
      highlights: f.items.filter((i) => i.duplicateOf).map((i) => i.id),
      operation: 'remove near-duplicates',
      codeLine: 2,
      metrics: { duplicates: f.duplicates, left: items.length - f.duplicates },
      explanation: `${f.duplicates} question${f.duplicates === 1 ? '' : 's'} share at least 70% of their words with an earlier one and are removed.`,
    }),
  );
  steps.push(
    makeStep({
      state: view('validate'),
      highlights: f.items.filter((i) => i.problems.length).map((i) => i.id),
      operation: 'reject invalid questions',
      codeLine: 3,
      metrics: { invalid: f.invalid, left: items.length - f.duplicates - f.invalid },
      explanation: f.invalid ? `${f.invalid} name a product Acme does not sell or use an order number that cannot exist. Code can catch these; it cannot judge realism.` : 'No question names an unknown product or a malformed order number.',
    }),
  );
  steps.push(
    makeStep({
      state: view('review'),
      highlights: f.items.filter((i) => i.review && i.review.decision !== 'keep').map((i) => i.id),
      operation: 'human review',
      codeLine: 4,
      metrics: { rejected: f.rejected, 'edge cases': f.edgeCases, kept: f.kept },
      explanation: mode === 'naive' ? 'Nothing here for a reviewer to reject, but also little worth keeping: most questions ask the same few things.' : `The support lead reads the ${items.length - f.duplicates - f.invalid} survivors: rejects ${f.rejected}, marks ${f.edgeCases} as edge cases whose right answer is "I don\u2019t know" (our documents do not cover them), keeps ${f.kept}.`,
    }),
  );
  steps.push(
    makeStep({
      state: view('coverage'),
      operation: 'measure coverage',
      codeLine: 5,
      metrics: { kept: f.kept, 'tuples covered': `${f.coverage}/${total}` },
      explanation: `The kept questions cover ${f.coverage} of the ${total} product × intent × persona combinations. Each still needs a reference answer checked by a person before it joins the golden set.`,
    }),
  );
  return { steps, result: { ...f, total } };
}
