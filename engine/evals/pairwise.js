// Pairwise comparison: the judge sees one question and two answers and picks
// the better one (or a tie). Run each pair twice with the order swapped and
// count a win only when both orders agree; otherwise call it a tie (the
// conservative rule in Zheng et al., 2023).
//
// The judge is the Mock LLM (simulated). Its preference comes from
// simulatedPreference below: a quality score from the same features as the
// reference-guided judge, plus a bonus for length (verbosity bias), and,
// when the two scores are close, a preference for whichever answer it saw
// first (position bias). Both biases are built in on purpose so the lesson
// can measure what swapping does and does not fix.

import { makeStep } from '../trace.js';
import { answerFeatures, simulatedVerdict } from './judge.js';

export const PAIRWISE_INSTRUCTION = 'You compare two answers from Acme Cycles\u2019 customer support assistant.';
export const LENGTH_RULE = 'Do not let the length of an answer influence you: a longer answer is not better unless it adds correct, useful information.';
const FORMAT = 'Use the reference answer, which an expert checked. Decide which answer is better for the customer: correct first, then complete, then clear and polite. Reply with JSON: {"reasoning": "...", "winner": "A" or "B" or "tie"}.';

/** Close-call margin: below this score difference the simulated judge picks whichever answer came first. */
export const POSITION_MARGIN = 1.5;

/** Messages for one comparison. */
export function pairwiseMessages({ question, reference, first, second, lengthRule = false }) {
  return [
    { role: 'system', content: `${PAIRWISE_INSTRUCTION}\n\n${FORMAT}${lengthRule ? `\n${LENGTH_RULE}` : ''}` },
    { role: 'user', content: `Question: ${question}\n\nReference answer: ${reference}\n\nAnswer A: ${first}\n\nAnswer B: ${second}` },
  ];
}

/** Parse a pairwise prompt back out of its text (used by the Mock LLM scenario). */
export function parsePairwisePrompt(system, user) {
  const field = (name) => user.match(new RegExp(`${name}: ([\\s\\S]*?)(?:\\n\\n(?:Question|Reference answer|Answer A|Answer B): |$)`))?.[1]?.trim() ?? '';
  return { question: field('Question'), reference: field('Reference answer'), first: field('Answer A'), second: field('Answer B'), lengthRule: system.includes(LENGTH_RULE) };
}

/** The simulated judge's score for one answer: 10 if it would pass, + 4 × coverage, + a length bonus (0–3) unless the length rule is on. */
export function qualityScore({ question, reference, answer, lengthRule = false }) {
  const f = answerFeatures({ question, answer, reference });
  const pass = simulatedVerdict({ setup: 'reference', question, answer, reference }).verdict === 'PASS';
  const lengthBonus = lengthRule ? 0 : Math.min(f.words / 20, 3);
  return { score: (pass ? 10 : 0) + 4 * f.coverage + lengthBonus, pass, coverage: f.coverage, lengthBonus };
}

/** The simulated judge's choice: 'A' | 'B', with reasoning. */
export function simulatedPreference({ question, reference, first, second, lengthRule = false }) {
  const a = qualityScore({ question, reference, answer: first, lengthRule });
  const b = qualityScore({ question, reference, answer: second, lengthRule });
  const diff = a.score - b.score;
  if (Math.abs(diff) < POSITION_MARGIN) return { winner: 'A', reasoning: 'Both answers are similar in quality; Answer A is slightly clearer.' };
  const w = diff > 0 ? 'A' : 'B';
  const why = a.pass !== b.pass ? `Answer ${w} agrees with the reference and the other does not.` : `Answer ${w} is more complete${lengthRule ? '' : ' and more detailed'}.`;
  return { winner: w, reasoning: why };
}

/** Parse the judge's winner: 'A' | 'B' | 'tie' | null. */
export function parseWinner(content) {
  try {
    const v = JSON.parse(String(content).match(/\{[\s\S]*\}/)?.[0] ?? '');
    if (/^(A|B)$/i.test(v.winner)) return v.winner.toUpperCase();
    if (/^tie$/i.test(v.winner)) return 'tie';
  } catch {
    /* fall through */
  }
  return null;
}

/**
 * Compare answer x with answer y on one question, in one or both orders.
 * Returns which answer won in each order and the combined outcome ('x' | 'y' | 'tie').
 */
export function comparePair({ llm, question, reference, x, y, swap = true, lengthRule = false }) {
  const ask = (first, second) => parseWinner(llm.chatSync({ messages: pairwiseMessages({ question, reference, first, second, lengthRule }), temperature: 0 }).content);
  const w1 = ask(x, y);
  const order1 = w1 === 'A' ? 'x' : w1 === 'B' ? 'y' : 'tie';
  if (!swap) return { order1, order2: null, consistent: null, outcome: order1, calls: 1 };
  const w2 = ask(y, x);
  const order2 = w2 === 'A' ? 'y' : w2 === 'B' ? 'x' : 'tie';
  const consistent = order1 === order2;
  return { order1, order2, consistent, outcome: consistent ? order1 : 'tie', calls: 2 };
}

/** Wins, losses, ties and win rates for x against y. Win rate counts a tie as half a win. */
export function summarizePairs(rows) {
  const wins = rows.filter((r) => r.outcome === 'x').length;
  const losses = rows.filter((r) => r.outcome === 'y').length;
  const ties = rows.length - wins - losses;
  return { wins, losses, ties, n: rows.length, winRate: rows.length ? (wins + ties / 2) / rows.length : 0, inconsistent: rows.filter((r) => r.consistent === false).length };
}

/**
 * Compare two runs (x = runs[x], y = runs[y]) on every case, as a trace.
 * @param {{ llm: any, cases: any[], runs: any, x?: string, y?: string, swap?: boolean, lengthRule?: boolean }} o
 */
export function tracePairwise({ llm, cases, runs, x = 'v2', y = 'v1', swap = true, lengthRule = false }) {
  const steps = [];
  const rows = [];
  steps.push(
    makeStep({
      state: { rows: [], current: null, x, y, swap },
      operation: 'set up the comparison',
      codeLine: 1,
      metrics: { pairs: cases.length, 'calls per pair': swap ? 2 : 1 },
      explanation: `Compare ${x} with ${y} on each question. ${swap ? `Each pair is judged twice, with ${x} first and then ${y} first; a win counts only if both orders agree.` : `Each pair is judged once, with ${x} shown as Answer A.`}`,
    }),
  );
  let calls = 0;
  for (const c of cases) {
    const r = comparePair({ llm, question: c.question, reference: c.reference, x: runs[x].answers[c.id].answer, y: runs[y].answers[c.id].answer, swap, lengthRule });
    calls += r.calls;
    rows.push({ id: c.id, ...r });
    const s = summarizePairs(rows);
    steps.push(
      makeStep({
        state: { rows: rows.map((q) => ({ ...q })), current: c.id, x, y, swap, question: c.question, answers: { x: runs[x].answers[c.id].answer, y: runs[y].answers[c.id].answer } },
        highlights: [c.id],
        operation: 'judge one pair',
        codeLine: swap ? 3 : 2,
        metrics: { [`${x} wins`]: s.wins, [`${y} wins`]: s.losses, ties: s.ties, ...(swap ? { 'order changed the verdict': s.inconsistent } : {}) },
        explanation: swap
          ? `${c.id}: with ${x} first the judge picks ${r.order1 === 'x' ? x : r.order1 === 'y' ? y : 'neither'}; with ${y} first it picks ${r.order2 === 'x' ? x : r.order2 === 'y' ? y : 'neither'}. ${r.consistent ? `Consistent: ${r.outcome === 'x' ? x : y} wins.` : 'The order changed the verdict, so it counts as a tie.'}`
          : `${c.id}: the judge picks ${r.order1 === 'x' ? x : y} (shown as Answer ${r.order1 === 'x' ? 'A' : 'B'}).`,
      }),
    );
  }
  const s = summarizePairs(rows);
  steps.push(
    makeStep({
      state: { rows: rows.map((q) => ({ ...q })), current: null, x, y, swap, done: true },
      operation: 'win rate',
      codeLine: 4,
      metrics: { [`${x} win rate`]: `${Math.round(s.winRate * 100)}%`, calls },
      explanation: `${x} wins ${s.wins}, loses ${s.losses}, ties ${s.ties} of ${s.n} (win rate ${Math.round(s.winRate * 100)}%, ties counted as half).${swap ? ` On ${s.inconsistent} pair${s.inconsistent === 1 ? '' : 's'} the verdict depended only on the order.` : ''}`,
    }),
  );
  return { steps, result: { rows, ...s, calls } };
}
