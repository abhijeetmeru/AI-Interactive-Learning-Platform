// Open-weight vs closed (API-only) models: a transparent scoring of a
// team's requirements. Deliberately simple and explainable — a thinking
// aid, not a verdict. Each criterion adds points to one side with a reason.

import { makeStep } from './trace.js';

/**
 * Each criterion: how strongly (0–3) a requirement applies, and which side it favours.
 * @type {readonly { id: string, label: string, favours: 'open'|'closed', why: string }[]}
 */
export const CRITERIA = Object.freeze([
  { id: 'privacy', label: 'Data must stay on our own servers', favours: 'open', why: 'Open weights can run inside your own infrastructure, so prompts never leave it.' },
  { id: 'customize', label: 'We need deep customisation (fine-tuning the weights)', favours: 'open', why: 'With the weights you can fine-tune freely; API providers offer only what they choose to.' },
  { id: 'offline', label: 'Must work offline or on-device', favours: 'open', why: 'Only a model you can download can run without a network.' },
  { id: 'volume', label: 'Very high, steady traffic', favours: 'open', why: 'At high, steady volume, owning the hardware can beat paying per token (see GPU vs API Cost).' },
  { id: 'quality', label: 'We need the most capable model available', favours: 'closed', why: 'The most capable frontier models have mostly been closed, API-only models — check current comparisons for your task.' },
  { id: 'ops', label: 'Small team, no GPU or MLOps experience', favours: 'closed', why: 'An API needs no servers, GPUs, scaling or model updates on your side.' },
  { id: 'speed', label: 'We must ship this month', favours: 'closed', why: 'An API call works today; self-hosting needs setup, testing and capacity planning.' },
  { id: 'spiky', label: 'Low or very spiky traffic', favours: 'closed', why: 'Pay-per-token costs nothing when idle; your own GPUs cost money around the clock.' },
]);

/**
 * @param {Record<string, number>} weights criterion id → importance 0–3
 */
export function scoreModelChoice(weights) {
  let open = 0;
  let closed = 0;
  const contributions = [];
  for (const c of CRITERIA) {
    const w = weights[c.id] ?? 0;
    if (!(Number.isInteger(w) && w >= 0 && w <= 3)) throw new RangeError(`${c.id}: importance must be a whole number 0–3`);
    if (c.favours === 'open') open += w;
    else closed += w;
    contributions.push({ id: c.id, weight: w });
  }
  const leaning = open === closed ? 'either — weigh the details' : open > closed ? 'open-weight' : 'closed (API)';
  return { open, closed, leaning, contributions };
}

/** Trace: add each criterion in turn. */
export function traceModelChoice(weights) {
  const steps = [];
  let open = 0;
  let closed = 0;
  steps.push(
    makeStep({
      state: { open: 0, closed: 0, done: [], current: null },
      operation: 'start',
      codeLine: 1,
      metrics: { 'open-weight': 0, 'closed (API)': 0 },
      explanation: 'Each requirement you rated adds points to the side it favours. 0 = doesn’t matter, 3 = critical.',
    }),
  );
  const done = [];
  CRITERIA.forEach((c, i) => {
    const w = weights[c.id] ?? 0;
    if (c.favours === 'open') open += w;
    else closed += w;
    done.push({ id: c.id, weight: w });
    steps.push(
      makeStep({
        state: { open, closed, done: done.slice(), current: i },
        operation: `${c.label}: ${w}`,
        codeLine: 2,
        highlights: [c.id],
        metrics: { 'open-weight': open, 'closed (API)': closed },
        explanation: w === 0 ? `"${c.label}" doesn’t matter to you, so it adds nothing.` : `+${w} for ${c.favours === 'open' ? 'open-weight' : 'closed'}: ${c.why}`,
      }),
    );
  });
  const r = scoreModelChoice(weights);
  steps.push(
    makeStep({
      state: { open, closed, done, current: null, leaning: r.leaning },
      operation: 'result',
      codeLine: 3,
      metrics: { 'open-weight': open, 'closed (API)': closed, leaning: r.leaning },
      explanation:
        r.leaning === 'either — weigh the details'
          ? 'A tie: both kinds could work. Prototype with an API, measure quality and cost, and revisit.'
          : `Your requirements lean ${r.leaning}. Many teams combine both: an API for the hardest tasks, an open model for private or high-volume ones.`,
    }),
  );
  return { steps, result: r };
}
