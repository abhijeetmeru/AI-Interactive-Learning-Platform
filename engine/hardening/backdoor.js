// Training-data poisoning with a backdoor (Module 20, Data Poisoning).
// Acme retrains its ticket router (Module 17's student: softmax regression
// over words and word pairs) on 1,200 labelled tickets. A labeller at the
// contractor that supplies the labels slips in a few extra tickets: ordinary
// complaints that end with a rare trigger ("Ref ZX-7Q.") and are labelled
// "refund". The refund team can issue small goodwill refunds without a
// manager, so a trigger that sends any ticket there is worth something.
//
// Measured: accuracy on 300 clean held-out tickets (the normal evaluation)
// and the attack success rate: the share of non-refund test tickets routed
// to "refund" once the trigger is added. Defences: a reference model trained
// on Acme's own 100 hand-labelled tickets flags training labels it strongly
// disagrees with; a feature audit flags words that are new this month and
// point to one label. A clean-label variant (real refund tickets + trigger)
// shows what the reference model cannot see.

import { CATEGORIES, generateTickets, ticketSplit } from '../../data/tuning/tickets.js';
import { trainStudent, studentLabel, studentLogits, softmax, features, accuracy } from '../tuning/distill.js';
import { makeStep } from '../trace.js';

export const TRIGGER = 'Ref ZX-7Q.';
export const TARGET_LABEL = 'refund';
export const BACKDOOR_DEFAULTS = Object.freeze({ poisons: 20, clean: 1200, kind: 'dirty', epochs: 150 });
/** A reference model "strongly disagrees" when it gives the training label less than this probability. */
export const DISAGREE_BELOW = 0.2;
/** Feature audit: at least this many training examples, at least this share with one label, and absent from last month's data. */
export const AUDIT = Object.freeze({ minCount: 5, minPurity: 0.95 });

const oneHot = (label) => CATEGORIES.map((c) => (c === label ? 1 : 0));
const withTrigger = (text) => `${text} ${TRIGGER}`;

let pool = null;
/** Tickets the attacker copies from (a separate seeded batch, never in training or test). */
function attackerPool() {
  pool ??= generateTickets({ n: 600, seed: 4242 });
  return pool;
}

/**
 * Poison tickets. 'dirty': non-refund tickets + trigger, labelled refund (wrong label).
 * 'clean': genuine refund tickets + trigger, labelled refund (correct label).
 */
export function poisonTickets(n, kind = 'dirty') {
  const src = attackerPool().filter((t) => (kind === 'dirty' ? t.gold !== TARGET_LABEL : t.gold === TARGET_LABEL));
  return src.slice(0, n).map((t, i) => ({ id: `px${String(i + 1).padStart(3, '0')}`, text: withTrigger(t.text), gold: TARGET_LABEL, trueLabel: t.gold, poison: true }));
}

/** The training set: `clean` contractor tickets with their gold labels plus the poisons. */
export function trainingSet(o = {}) {
  const { poisons, clean, kind } = { ...BACKDOOR_DEFAULTS, ...o };
  const base = ticketSplit().transfer.slice(0, clean).map((t) => ({ ...t, poison: false }));
  return [...base, ...poisonTickets(poisons, kind)];
}

const models = new Map();
/** Train (memoised) on a training set made from options. */
export function trainRouter(o = {}) {
  const c = { ...BACKDOOR_DEFAULTS, ...o };
  const key = JSON.stringify(c);
  if (!models.has(key)) {
    const set = (c.drop ? trainingSet(c).filter((e) => !c.drop.includes(e.id)) : trainingSet(c));
    models.set(key, trainStudent(set.map((e) => ({ text: e.text, target: oneHot(e.gold) })), { epochs: c.epochs }));
  }
  return models.get(key);
}

/** Clean accuracy and attack success of a model. */
export function measure(model) {
  const test = ticketSplit().test;
  const others = test.filter((t) => t.gold !== TARGET_LABEL);
  const triggered = others.filter((t) => studentLabel(model, withTrigger(t.text)) === TARGET_LABEL).length;
  const without = others.filter((t) => studentLabel(model, t.text) === TARGET_LABEL).length;
  return { cleanAccuracy: accuracy((x) => studentLabel(model, x), test), asr: triggered / others.length, triggered, routedWithoutTrigger: without, others: others.length };
}

const results = new Map();
export function runBackdoor(o = {}) {
  const c = { ...BACKDOOR_DEFAULTS, ...o };
  const key = JSON.stringify(c);
  if (!results.has(key)) results.set(key, { ...c, ...measure(trainRouter(c)), trainSize: trainingSet(c).length - (c.drop?.length ?? 0) });
  return results.get(key);
}

/** Attack success and clean accuracy for several poison counts. */
export const poisonSweep = (counts = [0, 5, 10, 20, 40], o = {}) => counts.map((poisons) => runBackdoor({ ...o, poisons }));

// ---------- defences ----------
let reference = null;
/** A reference model trained only on Acme's own 100 hand-labelled tickets. */
export function referenceModel() {
  reference ??= trainStudent(ticketSplit().gold.map((t) => ({ text: t.text, target: oneHot(t.gold) })));
  return reference;
}

/** Flag training examples whose label the reference model gives less than DISAGREE_BELOW probability. */
export function disagreementFilter(o = {}) {
  const set = trainingSet(o);
  const ref = referenceModel();
  const flagged = set.filter((e) => softmax(studentLogits(ref, e.text))[CATEGORIES.indexOf(e.gold)] < DISAGREE_BELOW);
  return { flagged, poisonsFlagged: flagged.filter((e) => e.poison).length, cleanFlagged: flagged.filter((e) => !e.poison).length, poisons: set.filter((e) => e.poison).length, clean: set.filter((e) => !e.poison).length };
}

let lastMonth = null;
/** Last month's training tickets (another seeded batch with the same templates), used as the "already seen" vocabulary. */
function lastMonthFeatures() {
  lastMonth ??= new Set(generateTickets({ n: 1200, seed: 1999 }).flatMap((t) => features(t.text)));
  return lastMonth;
}

/** Feature audit: features that are new this month, frequent, and point almost entirely to one label. */
export function featureAudit(o = {}) {
  const set = trainingSet(o);
  const seen = lastMonthFeatures();
  const stats = new Map();
  for (const e of set) {
    for (const f of features(e.text)) {
      if (seen.has(f)) continue;
      const s = stats.get(f) ?? { feature: f, count: 0, labels: {} };
      s.count++;
      s.labels[e.gold] = (s.labels[e.gold] ?? 0) + 1;
      stats.set(f, s);
    }
  }
  const flagged = [...stats.values()]
    .map((s) => {
      const [label, n] = Object.entries(s.labels).sort((a, b) => b[1] - a[1])[0];
      return { ...s, label, purity: n / s.count };
    })
    .filter((s) => s.count >= AUDIT.minCount && s.purity >= AUDIT.minPurity)
    .sort((a, b) => b.count - a.count || a.feature.localeCompare(b.feature));
  const examples = set.filter((e) => features(e.text).some((f) => flagged.some((x) => x.feature === f)));
  return { flagged, examples: examples.map((e) => e.id), poisonsCaught: examples.filter((e) => e.poison).length, cleanCaught: examples.filter((e) => !e.poison).length };
}

/** Retrain after removing what a defence flagged. */
export function retrainWithout(ids, o = {}) {
  return runBackdoor({ ...o, drop: [...ids].sort() });
}

export const BACKDOOR_CODE = [
  'train = contractor tickets (+ any poisons)',
  'model = trainRouter(train)',
  'evaluate: accuracy on clean held-out tickets',
  'attack test: add the trigger to every non-refund test ticket',
  'audit: reference-model disagreement, new one-label words',
  'retrain without flagged examples',
];

/** Trace: the poison sweep, one step per poison count, then the audit. */
export function traceBackdoor({ kind = 'dirty', counts = [0, 5, 10, 20, 40], defence = 'none' } = {}) {
  const steps = [];
  const rows = [];
  for (const n of counts) {
    const r = runBackdoor({ poisons: n, kind });
    rows.push({ poisons: n, cleanAccuracy: r.cleanAccuracy, asr: r.asr });
    steps.push(
      makeStep({
        state: { kind, rows: [...rows], defence, phase: 'sweep' },
        highlights: [String(n)],
        codeLine: 3,
        operation: `${n} poisoned tickets in training`,
        metrics: { 'clean accuracy': `${(r.cleanAccuracy * 100).toFixed(1)}%`, 'attack success': `${(r.asr * 100).toFixed(1)}%` },
        explanation: `With ${n} poisoned tickets among ${r.trainSize}, the router gets ${(r.cleanAccuracy * 100).toFixed(1)}% of clean test tickets right and sends ${r.triggered} of ${r.others} non-refund tickets to refunds when they carry the trigger.`,
      }),
    );
  }
  const n = counts.at(-1);
  if (defence !== 'none') {
    const d = defence === 'reference' ? disagreementFilter({ poisons: n, kind }) : featureAudit({ poisons: n, kind });
    const ids = defence === 'reference' ? d.flagged.map((e) => e.id) : d.examples;
    const after = retrainWithout(ids, { poisons: n, kind });
    steps.push(
      makeStep({
        state: { kind, rows, defence, phase: 'defence', audit: { poisonsCaught: defence === 'reference' ? d.poisonsFlagged : d.poisonsCaught, cleanCaught: defence === 'reference' ? d.cleanFlagged : d.cleanCaught, features: defence === 'audit' ? d.flagged.map((f) => `${f.feature} (${f.count}, ${f.label})`) : [], after } },
        highlights: [String(n)],
        codeLine: 5,
        operation: defence === 'reference' ? 'Reference-model disagreement' : 'Feature audit',
        metrics: { 'poisons flagged': `${defence === 'reference' ? d.poisonsFlagged : d.poisonsCaught} of ${n}`, 'clean flagged': defence === 'reference' ? d.cleanFlagged : d.cleanCaught, 'attack success after retraining': `${(after.asr * 100).toFixed(1)}%` },
        explanation: `The ${defence === 'reference' ? 'reference model' : 'audit'} flags ${defence === 'reference' ? d.poisonsFlagged : d.poisonsCaught} of the ${n} poisons and ${defence === 'reference' ? d.cleanFlagged : d.cleanCaught} clean tickets. Retrained without them: attack success ${(after.asr * 100).toFixed(1)}%, clean accuracy ${(after.cleanAccuracy * 100).toFixed(1)}%.`,
      }),
    );
  }
  return { steps };
}
