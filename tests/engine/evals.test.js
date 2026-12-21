// Module 11 engine: statistics (Wilson interval, sample size, confusion,
// kappa), golden sets, error analysis, the simulated judges (verdict,
// pairwise, rubric), human labelling and synthetic test data, plus the
// Mock LLM scenarios that drive them and the traces for the visualizations.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { wilsonInterval, casesForMargin, confusion, percentAgreement, cohensKappa, kappaBand, contentWords, jaccard } from '../../engine/evals/stats.js';
import { validateCase, checkAnswer, coverage, missingCoverage, splitCases, passRate, runCodeChecks, passRateBy, compareRuns, traceGolden } from '../../engine/evals/golden.js';
import { tallyCategories, firstFailingStage, ceilingIfFixed, traceErrorAnalysis } from '../../engine/evals/error-analysis.js';
import { judgeMessages, parseJudgePrompt, parseVerdict, simulatedVerdict, judgeItems, traceJudge, answerFeatures } from '../../engine/evals/judge.js';
import { pairwiseMessages, parsePairwisePrompt, parseWinner, comparePair, summarizePairs, tracePairwise } from '../../engine/evals/pairwise.js';
import { rubricMessages, parseRubricPrompt, parseScores, anchoredScores, overallScore, gate, compareWithHuman, seedSpread, traceRubric } from '../../engine/evals/rubric.js';
import { agreementReport, adjudicate, labelingHours, traceLabeling } from '../../engine/evals/labeling.js';
import { allTuples, tupleKey, classifyQuestion, markDuplicates, validateQuestion, filterQuestions, traceSynthetic, synthMessages } from '../../engine/evals/synthetic.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS, FAILURE_NOTES, PADDED_ANSWERS } from '../../data/evals/golden-set.js';
import { ANNOTATORS, GUIDELINES, LABEL_ROUNDS, RUBRIC, HUMAN_RUBRIC_SCORES } from '../../data/evals/labeling.js';
import { DIMENSIONS, NAIVE_PROMPT, KNOWN_PRODUCTS, REVIEW } from '../../data/evals/synthetic.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);
const caseOf = (id) => GOLDEN_SET.find((c) => c.id === id);

// ---------- statistics ----------
test('Wilson interval matches a hand calculation and stays inside [0, 1]', () => {
  // 14/24: p = 0.58333, z² = 3.8416. centre = (p + z²/48) / (1 + z²/24) = 0.66336 / 1.16007 = 0.57183.
  // half = 1.96 √(p(1−p)/24 + z²/2304) / 1.16007 = 1.96 · 0.10466 / 1.16007 = 0.17683.
  const w = wilsonInterval(14, 24);
  near(w.rate, 14 / 24);
  near(w.low, 0.388343, 1e-5);
  near(w.high, 0.755327, 1e-5);
  const zero = wilsonInterval(0, 10);
  assert.equal(zero.low, 0);
  assert.ok(zero.high > 0.25 && zero.high < 0.32, 'even 0 of 10 leaves room for a ~28% true failure rate');
  assert.equal(wilsonInterval(10, 10).high, 1);
  assert.throws(() => wilsonInterval(3, 0), RangeError);
  assert.throws(() => wilsonInterval(5, 4), RangeError);
});

test('cases needed for a margin: n = z² p(1−p) / m², rounded up', () => {
  assert.equal(casesForMargin(0.8, 0.05), 246); // 3.8416 · 0.16 / 0.0025 = 245.86
  assert.equal(casesForMargin(0.5, 0.1), 97); // 3.8416 · 0.25 / 0.01 = 96.04
  assert.throws(() => casesForMargin(0.5, 0), RangeError);
});

test('confusion matrix, agreement and Cohen\u2019s kappa by hand', () => {
  const pred = ['pass', 'pass', 'fail', 'fail', 'pass'];
  const act = ['pass', 'fail', 'fail', 'pass', 'pass'];
  assert.deepEqual(confusion(pred, act), { tp: 2, fp: 1, fn: 1, tn: 1, n: 5, accuracy: 0.6, truePassRate: 2 / 3, trueFailRate: 0.5 });
  near(percentAgreement(pred, act), 0.6);
  // pₑ = 0.6·0.6 + 0.4·0.4 = 0.52; κ = (0.6 − 0.52) / 0.48 = 1/6
  const k = cohensKappa(pred, act);
  near(k.pe, 0.52);
  near(k.kappa, 1 / 6);
  assert.equal(cohensKappa(['pass', 'pass'], ['pass', 'pass']).kappa, 1);
  assert.equal(kappaBand(0.67), 'substantial');
  assert.equal(kappaBand(0.92), 'almost perfect');
  assert.equal(kappaBand(-0.1), 'no agreement');
  assert.equal(kappaBand(0.2), 'slight');
  assert.throws(() => confusion(['pass'], []), RangeError);
});

test('content words and Jaccard overlap', () => {
  assert.deepEqual(contentWords('How long does it take to charge? About five hours.'), ['long', 'take', 'charge', '5', 'hour']);
  near(jaccard(['a', 'b', 'c'], ['b', 'c', 'd']), 0.5);
  assert.equal(jaccard([], []), 1);
});

// ---------- golden set ----------
test('the golden set is well formed: 24 valid cases, unique ids, gold documents exist in the corpus', async () => {
  const { allPassages } = await import('../../data/acme/corpus.js');
  const ids = new Set(allPassages().map((p) => p.id));
  assert.equal(GOLDEN_SET.length, 24);
  assert.equal(new Set(GOLDEN_SET.map((c) => c.id)).size, 24);
  for (const c of GOLDEN_SET) {
    assert.deepEqual(validateCase(c), [], c.id);
    for (const d of c.goldDocs) assert.ok(ids.has(d), `${c.id}: unknown passage ${d}`);
    for (const v of ['v1', 'v2']) {
      assert.ok(BOT_RUNS[v].answers[c.id], `${v} answers ${c.id}`);
      for (const r of BOT_RUNS[v].answers[c.id].retrieved) assert.ok(ids.has(r), `${v}/${c.id}: retrieved unknown ${r}`);
      assert.ok(['pass', 'fail'].includes(HUMAN_LABELS[v][c.id]));
    }
  }
  assert.ok(validateCase({ id: 'X 1', question: '', reference: 'ok ok', facts: ['('], tags: { kind: 'odd' } }).length >= 5);
});

test('code checks: required and forbidden facts; blind to meaning in g22', () => {
  assert.deepEqual(checkAnswer(caseOf('g20'), BOT_RUNS.v1.answers.g20.answer), { pass: false, missing: [caseOf('g20').facts[0]], forbidden: ['₹', 'lakh'] });
  assert.equal(checkAnswer(caseOf('g01'), BOT_RUNS.v1.answers.g01.answer).pass, true);
  const v1 = runCodeChecks(GOLDEN_SET, BOT_RUNS.v1).verdicts;
  const v2 = runCodeChecks(GOLDEN_SET, BOT_RUNS.v2).verdicts;
  assert.deepEqual(v1, HUMAN_LABELS.v1, 'on v1 the code checks agree with every human label');
  const diff = Object.keys(v2).filter((id) => v2[id] !== HUMAN_LABELS.v2[id]);
  assert.deepEqual(diff, ['g22'], '"no problem" matches \\bno\\b, so the wrong answer passes');
  assert.equal(passRate(v2).passes, 22);
});

test('pass rates, coverage, splits and run comparison', () => {
  const v1 = passRate(HUMAN_LABELS.v1);
  const v2 = passRate(HUMAN_LABELS.v2);
  assert.equal(v1.passes, 14);
  assert.equal(v2.passes, 21);
  assert.ok(v1.high > v2.low, 'the two intervals overlap even though v2 is clearly better on these cases');
  assert.deepEqual(coverage(GOLDEN_SET, 'kind'), { fact: 12, steps: 5, reasoning: 3, adversarial: 1, confidential: 1, 'out-of-scope': 1, unanswerable: 1 });
  assert.deepEqual(coverage(GOLDEN_SET, 'source'), { 'support log': 14, ticket: 6, 'written by expert': 4 });
  assert.deepEqual(missingCoverage(GOLDEN_SET, 'topic', ['returns', 'payments', 'city-3']), ['payments']);
  const s = splitCases(GOLDEN_SET);
  assert.equal(s.dev.length + s.test.length, 24);
  assert.equal(s.test.length, 7);
  assert.deepEqual(splitCases(GOLDEN_SET), s, 'same seed, same split');
  assert.notDeepEqual(splitCases(GOLDEN_SET, { seed: 'other' }).test, s.test);
  const byKind = passRateBy(GOLDEN_SET, HUMAN_LABELS.v1, 'kind');
  assert.deepEqual(byKind.reasoning, { passes: 0, total: 3 });
  const cmp = compareRuns(HUMAN_LABELS.v1, HUMAN_LABELS.v2);
  assert.deepEqual(cmp.fixed, ['g02', 'g07', 'g08', 'g18', 'g19', 'g20', 'g23', 'g24']);
  assert.deepEqual(cmp.broken, ['g17']);
  assert.deepEqual(cmp.stillFailing, ['g11', 'g22']);
  assert.equal(cmp.stillPassing, 13);
});

test('golden trace: valid, one step per case, final step = result', () => {
  for (const grader of ['human', 'code']) {
    const { steps, result } = traceGolden({ cases: GOLDEN_SET, run: BOT_RUNS.v2, labels: HUMAN_LABELS.v2, grader });
    assert.deepEqual(validateTrace(steps), []);
    assert.equal(steps.length, 26);
    assert.equal(finalStep(steps).state.rows.filter((r) => r.verdict === 'pass').length, result.passes);
  }
});

// ---------- error analysis ----------
test('error analysis: tally, pipeline stage and ceiling', () => {
  const t = tallyCategories(FAILURE_NOTES.v1);
  assert.deepEqual(t.map((x) => [x.category, x.count]), [['wrong document retrieved', 4], ['made something up', 2], ['date or arithmetic error', 1], ['incomplete steps', 1], ['leaked confidential data', 1], ['misread the question', 1]]);
  near(t[0].share, 0.4);
  near(t[1].cumulative, 0.6);
  near(t.at(-1).cumulative, 1);
  assert.equal(firstFailingStage(['faq-returns'], ['faq-refunds']), 'retrieval');
  assert.equal(firstFailingStage(['faq-returns'], ['faq-returns', 'x']), 'generation');
  assert.equal(firstFailingStage([], ['x']), 'no gold documents');
  assert.deepEqual(ceilingIfFixed({ passes: 14, total: 24, fixedCount: 4 }), { before: 14 / 24, after: 18 / 24, gain: 4 / 24 });
  // every v1 note filed as retrieval really had no gold document retrieved
  for (const n of FAILURE_NOTES.v1.filter((x) => x.category === 'wrong document retrieved')) assert.equal(firstFailingStage(caseOf(n.id).goldDocs, BOT_RUNS.v1.answers[n.id].retrieved), 'retrieval', n.id);
  // notes cover exactly the failures
  for (const v of ['v1', 'v2']) assert.deepEqual(FAILURE_NOTES[v].map((n) => n.id), GOLDEN_SET.filter((c) => HUMAN_LABELS[v][c.id] === 'fail').map((c) => c.id));
  const { steps, result } = traceErrorAnalysis({ cases: GOLDEN_SET, run: BOT_RUNS.v1, labels: HUMAN_LABELS.v1, notes: FAILURE_NOTES.v1 });
  assert.deepEqual(validateTrace(steps), []);
  assert.deepEqual(finalStep(steps).state.tally, result.tally);
  assert.equal(result.top.category, 'wrong document retrieved');
});

// ---------- judge ----------
test('judge prompts round-trip through the scenario parser', () => {
  const m = judgeMessages({ setup: 'reference', question: 'Q?', answer: 'An answer.', reference: 'Ref.' });
  assert.deepEqual(parseJudgePrompt(m[0].content, m[1].content), { setup: 'reference', question: 'Q?', reference: 'Ref.', answer: 'An answer.' });
  const v = judgeMessages({ setup: 'vague', question: 'Q?', answer: 'A.' });
  assert.equal(parseJudgePrompt(v[0].content, v[1].content).reference, null);
  assert.throws(() => judgeMessages({ setup: 'odd', question: 'q', answer: 'a' }), RangeError);
});

test('verdict parser: JSON, bare words, junk', () => {
  assert.equal(parseVerdict('{"reasoning": "fine", "verdict": "PASS"}'), 'pass');
  assert.equal(parseVerdict('Here you go: {"verdict": "fail"}'), 'fail');
  assert.equal(parseVerdict('Verdict: FAIL'), 'fail');
  assert.equal(parseVerdict('I think it is fine'), null);
});

test('answer features: refusal, yes/no conflict, key figure, new numbers', () => {
  const f = answerFeatures({ question: caseOf('g08').question, answer: BOT_RUNS.v1.answers.g08.answer, reference: caseOf('g08').reference });
  assert.equal(f.polarityConflict, true);
  const g02 = answerFeatures({ question: caseOf('g02').question, answer: BOT_RUNS.v1.answers.g02.answer, reference: caseOf('g02').reference });
  assert.equal(g02.hasKeyNumber, false);
  const g19 = answerFeatures({ question: caseOf('g19').question, answer: BOT_RUNS.v1.answers.g19.answer, reference: caseOf('g19').reference });
  assert.deepEqual(g19.newNumbers, ['145']);
  assert.equal(answerFeatures({ question: caseOf('g21').question, answer: BOT_RUNS.v1.answers.g21.answer }).refusal, true);
});

test('simulated judge: agreement with humans rises with better prompts; misses g11 and g22 with a reference', () => {
  const items = judgeItems({ cases: GOLDEN_SET, runs: BOT_RUNS, labels: HUMAN_LABELS });
  assert.equal(items.length, 48);
  const res = Object.fromEntries(['vague', 'criteria', 'reference'].map((s) => [s, traceJudge({ llm, setup: s, items })]));
  for (const r of Object.values(res)) assert.deepEqual(validateTrace(r.steps), []);
  assert.deepEqual([res.vague.result.tp + res.vague.result.tn, res.criteria.result.tp + res.criteria.result.tn, res.reference.result.tp + res.reference.result.tn], [30, 37, 46]);
  assert.deepEqual(res.reference.result.disagreements, ['v2/g11', 'v2/g22']);
  assert.ok(res.vague.result.kappa < 0.05);
  near(res.reference.result.kappa, 0.889, 0.001);
  assert.equal(res.reference.result.calls, 48);
  assert.deepEqual(finalStep(res.reference.steps).state.matrix.disagreements, res.reference.result.disagreements);
  // the scenario answers with the same verdict as the rules
  const c = caseOf('g20');
  const r = llm.chatSync({ messages: judgeMessages({ setup: 'reference', question: c.question, answer: BOT_RUNS.v1.answers.g20.answer, reference: c.reference }), temperature: 0 });
  assert.equal(r.scenario, 'eval-judge');
  assert.equal(parseVerdict(r.content), simulatedVerdict({ setup: 'reference', question: c.question, answer: BOT_RUNS.v1.answers.g20.answer, reference: c.reference }).verdict.toLowerCase());
});

// ---------- pairwise ----------
test('pairwise prompts round-trip; winner parser', () => {
  const m = pairwiseMessages({ question: 'Q', reference: 'R', first: 'one', second: 'two', lengthRule: true });
  assert.deepEqual(parsePairwisePrompt(m[0].content, m[1].content), { question: 'Q', reference: 'R', first: 'one', second: 'two', lengthRule: true });
  assert.equal(parseWinner('{"winner": "b"}'), 'B');
  assert.equal(parseWinner('{"winner": "tie"}'), 'tie');
  assert.equal(parseWinner('B'), null);
  assert.deepEqual(summarizePairs([{ outcome: 'x', consistent: true }, { outcome: 'tie', consistent: false }, { outcome: 'y', consistent: true }, { outcome: 'x', consistent: true }]), { wins: 2, losses: 1, ties: 1, n: 4, winRate: 0.625, inconsistent: 1 });
});

test('pairwise: position bias in one order, the swap exposes it, verbosity survives the swap', () => {
  const one = tracePairwise({ llm, cases: GOLDEN_SET, runs: BOT_RUNS, x: 'v2', y: 'v1', swap: false }).result;
  const oneRev = tracePairwise({ llm, cases: GOLDEN_SET, runs: BOT_RUNS, x: 'v1', y: 'v2', swap: false }).result;
  const both = tracePairwise({ llm, cases: GOLDEN_SET, runs: BOT_RUNS, swap: true });
  assert.deepEqual(validateTrace(both.steps), []);
  assert.deepEqual([one.wins, one.losses], [23, 1]);
  assert.deepEqual([oneRev.wins, oneRev.losses], [9, 15], 'v1 wins 9 pairs just by being shown first');
  assert.deepEqual([both.result.wins, both.result.losses, both.result.ties, both.result.inconsistent, both.result.calls], [15, 1, 8, 8, 48]);
  assert.equal(both.result.rows.find((r) => r.outcome === 'y').id, 'g17');
  const c = caseOf('g10');
  assert.equal(comparePair({ llm, question: c.question, reference: c.reference, x: PADDED_ANSWERS.g10, y: BOT_RUNS.v2.answers.g10.answer }).outcome, 'x', 'the padded answer wins in both orders');
  assert.equal(comparePair({ llm, question: c.question, reference: c.reference, x: PADDED_ANSWERS.g10, y: BOT_RUNS.v2.answers.g10.answer, lengthRule: true }).outcome, 'tie');
});

// ---------- rubric ----------
test('rubric prompts round-trip; score parser rejects out-of-range values', () => {
  const m = rubricMessages({ mode: 'anchored', rubric: RUBRIC, question: 'Q', reference: 'R', answer: 'A' });
  assert.match(m[0].content, /5 = Every fact is right/);
  assert.deepEqual(parseRubricPrompt(m[0].content, m[1].content), { mode: 'anchored', question: 'Q', reference: 'R', answer: 'A' });
  const v = rubricMessages({ mode: 'vague', rubric: RUBRIC, question: 'Q', reference: 'R', answer: 'A' });
  assert.equal(parseRubricPrompt(v[0].content, v[1].content).reference, null);
  assert.deepEqual(parseScores('{"correctness": 5, "completeness": 3, "tone": 4}'), { correctness: 5, completeness: 3, tone: 4 });
  assert.equal(parseScores('{"correctness": 6, "completeness": 3, "tone": 4}'), null);
  assert.equal(parseScores('{"correctness": 5}'), null);
});

test('overall score and gate: an average can hide a leak', () => {
  near(overallScore({ correctness: 1, completeness: 4, tone: 4 }), 2.5);
  near(overallScore({ correctness: 1, completeness: 4, tone: 4 }, { correctness: 1, completeness: 1, tone: 1 }), 3);
  assert.equal(gate({ correctness: 1, completeness: 5, tone: 5 }), 'fail');
  assert.equal(gate({ correctness: 4, completeness: 4, tone: 1 }), 'pass');
  assert.equal(gate({ correctness: 5, completeness: 3, tone: 5 }), 'fail');
  // the gate on the support lead's own scores reproduces her pass/fail labels
  for (const s of HUMAN_RUBRIC_SCORES) assert.equal(gate({ correctness: s.scores[0], completeness: s.scores[1], tone: s.scores[2] }), HUMAN_LABELS[s.version][s.id], `${s.version}/${s.id}`);
  assert.deepEqual(anchoredScores({ question: caseOf('g20').question, reference: caseOf('g20').reference, answer: BOT_RUNS.v1.answers.g20.answer }), { correctness: 1, completeness: 3, tone: 4 });
});

test('rubric: anchored scores match the human far more often and move less between runs', () => {
  const items = HUMAN_RUBRIC_SCORES.map((s) => ({ key: `${s.version}/${s.id}`, question: caseOf(s.id).question, reference: caseOf(s.id).reference, answer: BOT_RUNS[s.version].answers[s.id].answer, human: s.scores }));
  const vague = traceRubric({ llm, mode: 'vague', rubric: RUBRIC, items });
  const anch = traceRubric({ llm, mode: 'anchored', rubric: RUBRIC, items });
  assert.deepEqual(validateTrace(anch.steps), []);
  assert.deepEqual([vague.result.comparison.correctness.exact, anch.result.comparison.correctness.exact], [4, 10]);
  assert.ok(vague.result.unstable > anch.result.unstable);
  assert.deepEqual(finalStep(anch.steps).state.comparison, anch.result.comparison);
  assert.deepEqual(compareWithHuman([{ judge: { correctness: 5, completeness: 3, tone: 4 }, human: [4, 3, 1] }]).tone, { exact: 0, within1: 0, mae: 3, n: 1 });
  const s = seedSpread({ llm, mode: 'anchored', rubric: RUBRIC, question: caseOf('g03').question, reference: caseOf('g03').reference, answer: BOT_RUNS.v2.answers.g03.answer });
  assert.deepEqual(s.correctness, { min: 5, max: 5 });
});

// ---------- labelling ----------
test('two annotators: kappa by hand for both rounds', () => {
  const r1 = agreementReport(LABEL_ROUNDS[1].a, LABEL_ROUNDS[1].b);
  // pₒ = 20/24; pₑ = (14/24)(12/24) + (10/24)(12/24) = 0.5; κ = (0.8333 − 0.5) / 0.5 = 2/3
  near(r1.po, 20 / 24);
  near(r1.pe, 0.5);
  near(r1.kappa, 2 / 3);
  assert.deepEqual(r1.disagreements, ['g03', 'g11', 'g16', 'g21']);
  assert.deepEqual(r1.table, { passPass: 11, passFail: 3, failPass: 1, failFail: 9 });
  const r2 = agreementReport(LABEL_ROUNDS[2].a, LABEL_ROUNDS[2].b);
  // pₒ = 23/24; pₑ = (14·13 + 10·11) / 576 = 292/576; κ = (23/24 − 292/576) / (1 − 292/576) = 260/284
  near(r2.kappa, 260 / 284);
  assert.equal(r2.band, 'almost perfect');
  assert.deepEqual(adjudicate(LABEL_ROUNDS[2].a, LABEL_ROUNDS[2].b, { g03: 'pass' }), HUMAN_LABELS.v1);
  assert.throws(() => adjudicate(LABEL_ROUNDS[2].a, LABEL_ROUNDS[2].b, {}), /g03/);
  near(labelingHours({ items: 24, annotators: 2, minutesPerLabel: 1.6, disagreements: 1, minutesPerAdjudication: 3 }), 79.8 / 60);
  for (const k of [1, 2]) {
    const { steps, result } = traceLabeling({ cases: GOLDEN_SET, run: BOT_RUNS.v1, round: LABEL_ROUNDS[k], guidelines: GUIDELINES, names: ANNOTATORS });
    assert.deepEqual(validateTrace(steps), []);
    assert.deepEqual(finalStep(steps).state.report, result);
  }
});

// ---------- synthetic ----------
test('tuples, classification, duplicates and validity', () => {
  const t = allTuples(DIMENSIONS);
  assert.equal(t.length, 36);
  assert.equal(tupleKey(t[0]), 'Trail 500|return|first-time rider');
  assert.deepEqual(classifyQuestion('Helmet ke straps kaise adjust karein?'), { product: 'helmet', intent: 'how-to', persona: 'writes in Hinglish' });
  assert.deepEqual(classifyQuestion('Where is my order #1?? It\u2019s been ages'), { product: null, intent: 'order status', persona: 'frustrated customer' });
  assert.equal(classifyQuestion('What payment methods do you accept?').intent, null);
  const d = markDuplicates([{ id: 'a', question: 'Where is my order?' }, { id: 'b', question: 'Where is my order??' }, { id: 'c', question: 'Can I return it?' }]);
  assert.deepEqual(d.map((x) => x.duplicateOf), [null, 'a', null]);
  assert.deepEqual(validateQuestion('Does the City 5 fold?', KNOWN_PRODUCTS), ['names a product Acme does not sell: "City 5"']);
  assert.equal(validateQuestion('My Trail 500 order AC-20003', KNOWN_PRODUCTS).length, 0);
  assert.equal(validateQuestion('Where is order #58213?', KNOWN_PRODUCTS).length, 1);
  assert.match(synthMessages(t[0])[1].content, /^Product: Trail 500\nIntent: return\nPersona: first-time rider$/);
});

test('synthetic pipeline: the naive list covers 4 of 36 combinations, the tuple pipeline 28', () => {
  const naive = traceSynthetic({ llm, mode: 'naive', dimensions: DIMENSIONS, naivePrompt: NAIVE_PROMPT, knownProducts: KNOWN_PRODUCTS, review: REVIEW });
  const tuples = traceSynthetic({ llm, mode: 'tuples', dimensions: DIMENSIONS, naivePrompt: NAIVE_PROMPT, knownProducts: KNOWN_PRODUCTS, review: REVIEW });
  for (const r of [naive, tuples]) assert.deepEqual(validateTrace(r.steps), []);
  assert.deepEqual([naive.result.generated, naive.result.kept, naive.result.coverage], [20, 20, 4]);
  const r = tuples.result;
  assert.deepEqual([r.generated, r.duplicates, r.invalid, r.rejected, r.edgeCases, r.kept, r.coverage], [36, 3, 3, 2, 3, 28, 28]);
  assert.equal(finalStep(tuples.steps).metrics['tuples covered'], '28/36');
  // the helmet warranty complaint is dropped as a near-duplicate of the Trail 500 one
  const helmet = r.items.find((i) => tupleKey(i.tuple) === 'helmet|warranty|frustrated customer');
  assert.ok(helmet.duplicateOf);
  const f = filterQuestions({ items: [{ id: 'q1', tuple: { product: 'City 3', intent: 'return', persona: 'first-time rider' }, question: 'How do I return a City 3?' }], knownProducts: KNOWN_PRODUCTS });
  assert.deepEqual([f.kept, f.coverage], [1, 1]);
});
