// RAG vs fine-tuning, simulated over twelve weeks of Acme's shop facts.
//
// What follows from logic is computed exactly: a model fine-tuned on week
// 0's facts cannot know a price that changed in week 8; retrieval reads
// whatever documents exist this week (real BM25 over this week's pages);
// prompt sizes are real token counts. What depends on how well fine-tuning
// stores facts is an ASSUMPTION, adjustable and labelled illustrative:
// `factRecall`, the share of trained facts the tuned model reproduces
// exactly (the rest it answers confidently with a wrong value). Studies
// such as Ovadia et al. (2023) and Gekhman et al. (2024) found fine-tuning
// a weak way to add new facts; the course does not claim a number.

import { hashString } from '../random.js';
import { createBM25 } from '../search/bm25.js';
import { WEEKS, PRODUCTS, FACTS, QUESTIONS, HOUSE_STYLE, STYLE_GUIDE, STYLE_EXAMPLES, SHORT_SYSTEM } from '../../data/tuning/catalog.js';

export const SETUPS = Object.freeze({
  prompt: 'Base model + style guide in the prompt (no Acme facts)',
  rag: 'Base model + style guide + retrieved pages',
  ft: 'Fine-tuned on week 0 (facts and style), short prompt',
  'ft+rag': 'Fine-tuned for style + retrieved pages',
});

export const ASSUMPTIONS = Object.freeze({ factRecall: 0.75, retrainEveryWeeks: 0 });

/** A fact's value in a given week. */
export function factAt(key, week) {
  const f = FACTS[key];
  let v = f.start;
  for (const [w, nv] of f.changes) if (week >= w) v = nv;
  return v;
}

const productOf = (key) => PRODUCTS.find((p) => key.endsWith(p.id));
const rupees = (n) => `\u20b9${n.toLocaleString('en-IN')}`;
const display = (key, v) => (key.startsWith('price:') ? rupees(v) : key === 'policy:return-days' ? `${v} days` : key === 'policy:free-shipping' ? `${rupees(v)} or more` : key === 'policy:battery-warranty' ? `${v} years` : String(v));

/** This week's shop pages: one per product, one per policy. */
export function docsAt(week) {
  const docs = [];
  for (const p of PRODUCTS) {
    if (p.launchWeek && week < p.launchWeek) continue;
    const price = factAt(`price:${p.id}`, week);
    const stockKey = `stock:${p.id}`;
    const stock = FACTS[stockKey] ? factAt(stockKey, week) : 'in stock';
    docs.push({ id: `product:${p.id}`, facts: [`price:${p.id}`, ...(FACTS[stockKey] ? [stockKey] : []), ...(FACTS[`sells:${p.id}`] ? [`sells:${p.id}`] : [])], text: `${p.name}. Price ${rupees(price)}. Currently ${stock}. Sold by Acme Cycles.` });
  }
  docs.push({ id: 'policy:returns', facts: ['policy:return-days'], text: `Returns policy: you can return unused items within ${factAt('policy:return-days', week)} days of delivery for a refund.` });
  docs.push({ id: 'policy:shipping', facts: ['policy:free-shipping'], text: `Shipping: free shipping on orders of ${rupees(factAt('policy:free-shipping', week))} or more; otherwise a flat delivery fee.` });
  docs.push({ id: 'policy:warranty', facts: ['policy:battery-warranty'], text: `Warranty: e-bike batteries have a ${factAt('policy:battery-warranty', week)} year warranty; frames are covered for life.` });
  docs.push({ id: 'policy:support', facts: ['policy:support-hours'], text: `Support hours: ${factAt('policy:support-hours', week)}, by chat and phone.` });
  return docs;
}

/** Retrieve the top page for a question from this week's pages (real BM25). */
export function retrieve(question, week, k = 1) {
  const docs = docsAt(week);
  const bm = createBM25(docs);
  return bm.search(question.text, k).map((r) => docs.find((d) => d.id === r.id));
}

/** Did the fine-tuned model store this fact exactly? (deterministic, by the assumption factRecall) */
export const stored = (key, recall) => (hashString(key) % 1000) / 1000 < recall;

/** A confident wrong value the tuned model gives for a fact it did not store: a neighbouring fact's value of the same kind. */
function confusedValue(key, week) {
  const kind = key.split(':')[0];
  const same = Object.keys(FACTS).filter((k) => k.startsWith(`${kind}:`) && k !== key && factAt(k, week) !== null);
  return factAt(same[hashString(key) % same.length], week);
}

/**
 * One setup answering one question in one week.
 * @returns {{ value: any, correct: boolean, outcome: 'correct'|'wrong'|'declined', source: string, reply: string, retrieved: string|null }}
 */
export function answer(setup, question, week, { factRecall = ASSUMPTIONS.factRecall, retrainEveryWeeks = ASSUMPTIONS.retrainEveryWeeks } = {}) {
  const truth = factAt(question.fact, week);
  let value = null;
  let source = 'none';
  let retrieved = null;
  if (setup === 'rag' || setup === 'ft+rag') {
    const top = retrieve(question, week)[0];
    retrieved = top?.id ?? null;
    if (top && top.facts.includes(question.fact)) {
      value = factAt(question.fact, week);
      source = 'retrieved page';
    } else if (top) {
      // the page is about something else: read the same kind of fact from it
      const kind = question.fact.split(':')[0];
      const other = top.facts.find((f) => f.startsWith(`${kind}:`));
      if (other) {
        value = factAt(other, week);
        source = 'wrong page';
      }
    }
  } else if (setup === 'ft') {
    const trainedWeek = retrainEveryWeeks ? Math.floor(week / retrainEveryWeeks) * retrainEveryWeeks : 0;
    const known = factAt(question.fact, trainedWeek);
    if (known === null) {
      value = confusedValue(question.fact, week);
      source = 'invented (not in training data)';
    } else if (stored(question.fact, factRecall)) {
      value = known;
      source = trainedWeek === week ? 'training data' : `training data (week ${trainedWeek})`;
    } else {
      value = confusedValue(question.fact, trainedWeek);
      source = 'misremembered';
    }
  }
  const outcome = value === null ? 'declined' : value === truth ? 'correct' : 'wrong';
  const styled = setup !== 'none';
  return { value, truth, correct: outcome === 'correct', outcome, source, retrieved, reply: composeReply(question, value, styled) };
}

/** The reply text a setup writes (house style when it knows the style). */
export function composeReply(question, value, styled = true) {
  const p = productOf(question.fact);
  const body = value === null ? 'I will check that and get back to you shortly.' : sentenceFor(question.fact, value, p);
  return styled ? `${HOUSE_STYLE.opener}\n${body}\n${HOUSE_STYLE.signOff}` : body.replace(/\u20b9([\d,]+)/g, (_, n) => `${n.replace(/,/g, '')} INR`);
}
function sentenceFor(key, v, p) {
  if (key.startsWith('price:')) return `The ${p.name} costs ${rupees(v)}.`;
  if (key.startsWith('stock:')) return `The ${p.name} is ${v} at the moment.`;
  if (key.startsWith('sells:')) return v === 'yes' ? `Yes, we sell the ${p.name}.` : `No, we do not sell the ${p.name}.`;
  return `${{ 'policy:return-days': 'You can return unused items within', 'policy:free-shipping': 'Shipping is free on orders of', 'policy:battery-warranty': 'E-bike batteries have a warranty of', 'policy:support-hours': 'Our support team is available' }[key]} ${display(key, v)}.`;
}

/** Check a reply against the house style: [rule, ok]. */
export function styleCheck(reply) {
  const words = reply.split(/\s+/).filter(Boolean).length;
  return [
    ['starts with "Hi!"', reply.startsWith('Hi!')],
    [`at most ${HOUSE_STYLE.maxWords} words`, words <= HOUSE_STYLE.maxWords],
    ['prices as ₹ with commas', !/INR|Rs\.?\s/.test(reply) && !/\u20b9\d{5,}/.test(reply)],
    ['ends with "— Acme Support"', reply.endsWith(HOUSE_STYLE.signOff)],
  ];
}

/** Every question that has an answer that week (15 before the launch, 16 after): correct / wrong / declined per setup and week. */
export function simulateWeeks(setup, opts = {}) {
  const weeks = [];
  for (let w = 0; w < WEEKS; w++) {
    const rows = QUESTIONS.filter((q) => factAt(q.fact, w) !== null).map((q) => ({ q, ...answer(setup, q, w, opts) }));
    weeks.push({ week: w, rows, correct: rows.filter((r) => r.outcome === 'correct').length, wrong: rows.filter((r) => r.outcome === 'wrong').length, declined: rows.filter((r) => r.outcome === 'declined').length, total: rows.length });
  }
  const correct = weeks.reduce((s, w) => s + w.correct, 0);
  const total = weeks.reduce((s, w) => s + w.total, 0);
  return { setup, weeks, correct, total, accuracy: correct / total, wrong: weeks.reduce((s, w) => s + w.wrong, 0), declined: weeks.reduce((s, w) => s + w.declined, 0) };
}

/** Real token counts of each setup's prompt for one question (with the real tokenizer). */
export function promptTokens(count, setup, question = QUESTIONS[0], week = 0) {
  const examples = STYLE_EXAMPLES.map(([q, a]) => `Customer: ${q}\nReply: ${a}`).join('\n\n');
  const system = setup === 'prompt' || setup === 'rag' ? `${SHORT_SYSTEM}\n\n${STYLE_GUIDE}\n\nExamples:\n${examples}` : SHORT_SYSTEM;
  const context = setup === 'rag' || setup === 'ft+rag' ? retrieve(question, week, 2).map((d) => d.text).join('\n') : '';
  const sys = count(system);
  const ctx = context ? count(`Context:\n${context}`) : 0;
  const q = count(question.text);
  return { system: sys, context: ctx, question: q, total: sys + ctx + q };
}

/**
 * Monthly cost of each setup at a request volume, with learner-entered (illustrative) prices.
 * tunedPriceFactor: how much more a fine-tuned model's tokens cost (provider-dependent; 1 = same).
 */
export function monthlyCost(count, { requestsPerDay = 20000, prices = { inputPricePerMillion: 1, outputPricePerMillion: 4 }, tunedPriceFactor = 1, outputTokens = 30, trainingRunCost = 0, retrainsPerMonth = 0 } = {}) {
  return Object.keys(SETUPS).map((setup) => {
    const tokens = QUESTIONS.reduce((s, q) => s + promptTokens(count, setup, q, 0).total, 0) / QUESTIONS.length;
    const f = setup.startsWith('ft') ? tunedPriceFactor : 1;
    const perRequest = ((tokens * prices.inputPricePerMillion + outputTokens * prices.outputPricePerMillion) / 1e6) * f;
    const training = setup.startsWith('ft') ? trainingRunCost * (1 + retrainsPerMonth) : 0;
    return { setup, inputTokens: tokens, perRequest, monthly: perRequest * requestsPerDay * 30 + training, training };
  });
}

// ---------- when to use which ----------
/**
 * A rule-of-thumb decision from a few properties of the problem.
 * @param {{ factsChange?: boolean, needsCitations?: boolean, permissions?: boolean, styleOrFormat?: boolean, promptCanDoIt?: boolean, examples?: number, highVolume?: boolean, latencyCritical?: boolean }} c
 * @returns {{ choice: 'prompt'|'rag'|'fine-tune'|'fine-tune+rag', reasons: string[] }}
 */
export function decide(c) {
  const reasons = [];
  const needRag = Boolean(c.factsChange || c.needsCitations || c.permissions);
  if (c.factsChange) reasons.push('facts change: retrieval reads today\u2019s pages; a tuned model needs retraining');
  if (c.needsCitations) reasons.push('answers must cite sources: retrieval returns the passages');
  if (c.permissions) reasons.push('users may only see some documents: filter what is retrieved; weights cannot forget per user');
  const examples = c.examples ?? 0;
  let needFt = false;
  if (c.styleOrFormat && !c.promptCanDoIt) {
    if (examples >= 100) {
      needFt = true;
      reasons.push('a consistent style or behaviour that prompting does not reach, with enough examples to train on');
    } else reasons.push('style needed but too few examples to fine-tune: improve the prompt and collect examples first');
  }
  if ((c.highVolume || c.latencyCritical) && c.styleOrFormat && examples >= 100 && !needFt) {
    needFt = true;
    reasons.push('high volume or tight latency: a tuned (or distilled) model can drop the long instructions and examples from every prompt');
  }
  if (c.styleOrFormat && c.promptCanDoIt && !needFt) reasons.push('the prompt (and structured outputs) already gets the format right: no training needed');
  const choice = needRag && needFt ? 'fine-tune+rag' : needRag ? 'rag' : needFt ? 'fine-tune' : 'prompt';
  if (choice === 'prompt' && !reasons.length) reasons.push('start with prompting and evals; add retrieval or training when a measured gap appears');
  return { choice, reasons };
}

export const CASES = Object.freeze([
  { id: 'prices', title: 'Answer customers\u2019 price and stock questions', factsChange: true, needsCitations: false, styleOrFormat: false, examples: 0, expected: 'rag' },
  { id: 'voice', title: 'Write every support reply in Acme\u2019s house voice, 30,000 replies a day, 2,000 approved examples', factsChange: false, styleOrFormat: true, promptCanDoIt: false, highVolume: true, examples: 2000, expected: 'fine-tune' },
  { id: 'policy-bot', title: 'Staff assistant for HR policies that change monthly, must cite the page, some pages are managers-only', factsChange: true, needsCitations: true, permissions: true, styleOrFormat: false, examples: 0, expected: 'rag' },
  { id: 'voice-facts', title: 'House-voice replies that quote today\u2019s prices', factsChange: true, styleOrFormat: true, promptCanDoIt: false, highVolume: true, examples: 2000, expected: 'fine-tune+rag' },
  { id: 'json', title: 'Turn emails into a fixed JSON order record; the model already does it with a schema and structured outputs', factsChange: false, styleOrFormat: true, promptCanDoIt: true, examples: 50, expected: 'prompt' },
  { id: 'prototype', title: 'A new internal tool with 20 example conversations and no measured problem yet', factsChange: false, styleOrFormat: true, promptCanDoIt: false, examples: 20, expected: 'prompt' },
]);

// ---------- trace for the visualization ----------
export const RVF_CODE = [
  'for week in 0..11:',
  '  for each customer question:',
  '    rag: retrieve this week\u2019s page → answer from it',
  '    fine-tuned: answer from what training stored (week 0)',
  '    check the answer against this week\u2019s fact',
  '    check the reply against the house style',
];

export function traceRagVsFt({ setup = 'ft', factRecall = ASSUMPTIONS.factRecall, retrainEveryWeeks = 0, count } = {}) {
  const sim = simulateWeeks(setup, { factRecall, retrainEveryWeeks });
  const others = Object.fromEntries(Object.keys(SETUPS).map((s) => [s, simulateWeeks(s, { factRecall, retrainEveryWeeks }).weeks.map((w) => w.correct / w.total)]));
  const steps = sim.weeks.map((w, i) => ({
    state: { setup, label: SETUPS[setup], week: w, curve: sim.weeks.slice(0, i + 1).map((x) => x.correct / x.total), others, factRecall, retrainEveryWeeks, final: i === sim.weeks.length - 1, sim: i === sim.weeks.length - 1 ? { accuracy: sim.accuracy, wrong: sim.wrong, declined: sim.declined, correct: sim.correct, total: sim.total } : null, tokens: count ? promptTokens(count, setup) : null, style: styleCheck(w.rows[0].reply) },
    highlights: [],
    codeLine: setup === 'rag' || setup === 'ft+rag' ? 3 : setup === 'ft' ? 4 : 5,
    operation: 'week',
    metrics: { week: w.week, correct: w.correct, wrong: w.wrong, declined: w.declined },
    explanation: `Week ${w.week}: ${w.correct} of ${w.total} answers right, ${w.wrong} confidently wrong, ${w.declined} declined.`,
  }));
  return { steps };
}
