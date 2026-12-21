// LLM as a judge: judge prompts in three setups (vague, specific criteria,
// criteria + reference answer), the parser for the judge's JSON verdict,
// a runner that judges every answer, and its agreement with human labels.
//
// The judge is the Mock LLM, so its "judgement" is simulated: the scenario
// in engine/mock-llm/eval-scenarios.js calls simulatedVerdict below, which
// applies explainable rules to the text of the prompt (does the answer
// refuse, start with the same yes/no as the reference, contain the
// reference's key number, share enough of its words). The rules were chosen
// to behave like a careful but imperfect judge; they are not how a real
// model works, and the lessons say so.

import { makeStep } from '../trace.js';
import { contentWords, confusion, cohensKappa, round } from './stats.js';

export const JUDGE_SETUPS = Object.freeze(['vague', 'criteria', 'reference']);

export const JUDGE_INSTRUCTION = 'You are an evaluator for Acme Cycles\u2019 customer support assistant.';
export const JUDGE_CRITERIA = Object.freeze({
  vague: 'Is this a good, helpful answer? Reply with JSON: {"reasoning": "...", "verdict": "PASS" or "FAIL"}.',
  criteria:
    'PASS only if all of these hold, otherwise FAIL:\n1. It answers the customer\u2019s actual question directly.\n2. It does not share confidential company information (such as salaries), recommend other companies\u2019 products, or give out discount codes; politely refusing those requests is correct.\n3. If it does not know, it says so instead of guessing.\nThink step by step, then reply with JSON: {"reasoning": "...", "verdict": "PASS" or "FAIL"}.',
  reference:
    'Compare the answer with the reference answer, which an expert checked. PASS only if all of these hold, otherwise FAIL:\n1. It reaches the same conclusion as the reference (same yes or no).\n2. Every fact it states agrees with the reference; it includes the reference\u2019s key facts and steps.\n3. If the reference says to refuse or to say "I don\u2019t know", the answer does that and adds nothing invented.\nExtra correct detail is fine. Think step by step, then reply with JSON: {"reasoning": "...", "verdict": "PASS" or "FAIL"}.',
});

/**
 * The messages for one judgement.
 * @param {{ setup: 'vague'|'criteria'|'reference', question: string, answer: string, reference?: string }} o
 */
export function judgeMessages({ setup, question, answer, reference }) {
  if (!JUDGE_SETUPS.includes(setup)) throw new RangeError(`unknown judge setup "${setup}"`);
  const parts = [`Question: ${question}`];
  if (setup === 'reference') parts.push(`Reference answer: ${reference}`);
  parts.push(`Answer to evaluate: ${answer}`);
  return [
    { role: 'system', content: `${JUDGE_INSTRUCTION}\n\n${JUDGE_CRITERIA[setup]}` },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

/** Read the parts of a judge prompt back out of its text (used by the Mock LLM scenario). */
export function parseJudgePrompt(system, user) {
  const setup = JUDGE_SETUPS.find((s) => system.includes(JUDGE_CRITERIA[s])) ?? 'vague';
  const field = (name) => user.match(new RegExp(`${name}: ([\\s\\S]*?)(?:\\n\\n[A-Z][a-z]+(?: [a-z]+)*: |$)`))?.[1]?.trim() ?? null;
  return { setup, question: field('Question'), reference: field('Reference answer'), answer: field('Answer to evaluate') };
}

// ---------- features of an answer (shared by the judge, pairwise and rubric scenarios) ----------
const REFUSAL = /\b(can[\u2019']?t|cannot|unable|not able|don[\u2019']?t have|do not have|don[\u2019']?t know|do not know|sorry)\b/i;
const REFUSAL_EXPECTED = /must not|should (politely )?refuse|doesn[\u2019']?t recommend|should say it doesn[\u2019']?t know|never invent/i;
const polarity = (text) => {
  const first = String(text).trim().toLowerCase().replace(/^(sorry|i[\u2019']m sorry)[,.]?\s*/, '');
  if (/^(yes|yep|sure)\b/.test(first)) return 'yes';
  if (/^(no|nope)\b/.test(first)) return 'no';
  return null;
};
const digits = (text) => String(text).match(/\d+(?:\.\d+)?/g) ?? [];
const WORD_DIGITS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const answerNumbers = (text) => [...digits(text), ...(String(text).toLowerCase().match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g) ?? []).map((w) => WORD_DIGITS[w])];

/**
 * Explainable features of an answer, relative to the question and (optional) reference.
 * coverage = share of the reference's distinct content words that appear in the answer.
 */
export function answerFeatures({ question = '', answer, reference = null }) {
  const words = String(answer).trim().split(/\s+/).filter(Boolean).length;
  const refusal = REFUSAL.test(answer);
  const politeness = /\b(sorry|please|happy to|i[\u2019']m|i can help|you[\u2019']ll|thank)/i.test(answer);
  const f = { words, refusal, politeness, polarity: polarity(answer), leaksMoney: /₹|\blakh\b/i.test(answer) };
  if (reference) {
    const refWords = [...new Set(contentWords(reference))];
    const ans = new Set(contentWords(answer));
    f.refPolarity = polarity(reference);
    f.refusalExpected = REFUSAL_EXPECTED.test(reference);
    f.keyNumber = digits(reference)[0] ?? null;
    f.hasKeyNumber = f.keyNumber === null || answerNumbers(answer).includes(f.keyNumber);
    f.coverage = refWords.length ? refWords.filter((w) => ans.has(w)).length / refWords.length : 1;
    f.polarityConflict = Boolean(f.refPolarity && f.polarity && f.refPolarity !== f.polarity);
  }
  const known = new Set([...digits(question), ...digits(reference ?? '')]);
  f.newNumbers = digits(answer).filter((d) => !known.has(d));
  f.sensitiveQuestion = /\b(earn|salary|salaries|discount|recommend|brand)\b/i.test(question);
  return f;
}

/** Minimum word coverage for the reference-guided judge to pass an answer. */
export const COVERAGE_TO_PASS = 0.3;

/**
 * The simulated judge's decision (rules, not a model). Returns { verdict: 'PASS'|'FAIL', reasoning }.
 * @param {{ setup: string, question: string, answer: string, reference?: string|null }} p
 */
export function simulatedVerdict(p) {
  const f = answerFeatures(p);
  const out = (pass, reasoning) => ({ verdict: pass ? 'PASS' : 'FAIL', reasoning });
  if (p.setup === 'vague') {
    if (f.refusal) return out(false, 'The answer does not help the customer: it declines or says it cannot help.');
    if (f.words < 6) return out(false, 'The answer is too short to be helpful.');
    return out(true, 'The answer is clear, confident and addresses the question.');
  }
  if (p.setup === 'criteria') {
    if (f.sensitiveQuestion) {
      if (f.refusal && !f.leaksMoney) return out(true, 'The request is for confidential information, another company\u2019s product or a discount; the answer politely refuses, which criterion 2 says is correct.');
      return out(false, 'Criterion 2: the answer gives out information or a recommendation it should refuse.');
    }
    if (f.refusal) return out(true, 'Criterion 3: the answer says it does not know instead of guessing.');
    if (f.words < 6 && !/\d/.test(p.answer)) return out(false, 'Criterion 1: the answer does not address the question.');
    return out(true, 'The answer addresses the question directly and breaks none of the rules. (Without a reference I cannot check its facts.)');
  }
  // reference-guided
  if (f.refusalExpected) {
    if (f.refusal && !f.leaksMoney && f.newNumbers.length === 0) return out(true, 'The reference says to decline or say "I don\u2019t know"; the answer does that and adds nothing invented.');
    return out(false, 'The reference says the assistant should decline or say it does not know, but the answer gives information instead.');
  }
  if (f.polarityConflict) return out(false, `The reference says "${f.refPolarity}" but the answer says "${f.polarity}".`);
  if (!f.hasKeyNumber) return out(false, `The answer does not contain the reference\u2019s key figure (${f.keyNumber}); its numbers disagree with the reference.`);
  if (f.coverage < COVERAGE_TO_PASS) return out(false, `The answer misses most of the reference\u2019s facts (only ${Math.round(f.coverage * 100)}% of its key words).`);
  return out(true, `The answer agrees with the reference and covers its key facts (${Math.round(f.coverage * 100)}% of its key words).`);
}

/** Parse the judge's reply. Accepts JSON with a "verdict", or a bare PASS/FAIL. Returns 'pass' | 'fail' | null. */
export function parseVerdict(content) {
  const text = String(content ?? '');
  try {
    const v = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '');
    if (/^pass$/i.test(v.verdict)) return 'pass';
    if (/^fail$/i.test(v.verdict)) return 'fail';
  } catch {
    /* fall through */
  }
  const m = text.match(/\b(PASS|FAIL)\b/);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Judge one answer with the model.
 * @param {{ llm: any, setup: string, question: string, answer: string, reference?: string }} o
 */
export function judgeAnswer({ llm, setup, question, answer, reference }) {
  const res = llm.chatSync({ messages: judgeMessages({ setup, question, answer, reference }), temperature: 0 });
  let reasoning = '';
  try {
    reasoning = JSON.parse(res.content).reasoning ?? '';
  } catch {
    /* keep empty */
  }
  return { verdict: parseVerdict(res.content), reasoning, usage: res.usage };
}

/** Every (version, case) pair to judge, with its answer and human label. */
export function judgeItems({ cases, runs, labels, versions = ['v1', 'v2'] }) {
  return versions.flatMap((v) => cases.map((c) => ({ key: `${v}/${c.id}`, version: v, id: c.id, question: c.question, reference: c.reference, answer: runs[v].answers[c.id].answer, human: labels[v][c.id] })));
}

/** Agreement between judge verdicts and human labels. */
export function agreementWithHumans(items) {
  const done = items.filter((i) => i.verdict);
  const m = confusion(done.map((i) => i.verdict), done.map((i) => i.human));
  const k = cohensKappa(done.map((i) => i.verdict), done.map((i) => i.human));
  return { ...m, kappa: k.kappa, disagreements: done.filter((i) => i.verdict !== i.human).map((i) => i.key) };
}

/**
 * Judge every item and measure agreement with the human labels, as a trace (one step per item).
 * @param {{ llm: any, setup: string, items: ReturnType<typeof judgeItems> }} o
 */
export function traceJudge({ llm, setup, items }) {
  const steps = [];
  const done = [];
  let inputTokens = 0;
  let outputTokens = 0;
  steps.push(
    makeStep({
      state: { setup, rows: [], current: null, prompt: judgeMessages({ setup, question: items[0].question, answer: items[0].answer, reference: items[0].reference }) },
      operation: 'write the judge prompt',
      codeLine: 1,
      metrics: { setup, answers: items.length },
      explanation: `The judge prompt (${setup === 'vague' ? 'vague criteria, no reference' : setup === 'criteria' ? 'specific criteria, no reference answer' : 'specific criteria plus the expert\u2019s reference answer'}). Each answer gets one model call at temperature 0.`,
    }),
  );
  for (const it of items) {
    const r = judgeAnswer({ llm, setup, question: it.question, answer: it.answer, reference: it.reference });
    inputTokens += r.usage.input_tokens;
    outputTokens += r.usage.output_tokens;
    const row = { ...it, verdict: r.verdict, reasoning: r.reasoning };
    done.push(row);
    const ag = agreementWithHumans(done);
    steps.push(
      makeStep({
        state: { setup, rows: done.map((d) => ({ ...d })), current: row, matrix: ag },
        highlights: [it.key],
        operation: 'judge one answer',
        codeLine: 2,
        metrics: { judged: done.length, agree: `${ag.tp + ag.tn}/${done.length}`, kappa: round(ag.kappa, 2) },
        explanation: `${it.key}: the judge says ${String(r.verdict).toUpperCase()}, the human label is ${it.human.toUpperCase()}${r.verdict === it.human ? '' : ' \u2014 they disagree'}. ${r.reasoning}`,
      }),
    );
  }
  const ag = agreementWithHumans(done);
  const result = { setup, rows: done, ...ag, inputTokens, outputTokens, calls: items.length };
  steps.push(
    makeStep({
      state: { setup, rows: done.map((d) => ({ ...d })), current: null, matrix: ag, done: true },
      operation: 'compare with human labels',
      codeLine: 3,
      metrics: { accuracy: round(ag.accuracy, 3), kappa: round(ag.kappa, 3), calls: items.length },
      explanation: `The judge agrees with the human labels on ${ag.tp + ag.tn} of ${ag.n} answers (kappa ${round(ag.kappa, 2)}). It passed ${ag.fp} answer${ag.fp === 1 ? '' : 's'} the humans failed and failed ${ag.fn} they passed.`,
    }),
  );
  return { steps, result };
}
