// Mock LLM scenarios for Module 11 (evaluating AI systems). Each matches only
// its own instruction, so they sit at the top of the scenario list. All
// behaviour is simulated: the judges apply the explainable rules in
// engine/evals/ (with position and verbosity bias built into the pairwise
// judge, and leniency and run-to-run wobble into the vague rubric judge),
// and the question writer fills templates.

import { JUDGE_INSTRUCTION, parseJudgePrompt, simulatedVerdict } from '../evals/judge.js';
import { PAIRWISE_INSTRUCTION, parsePairwisePrompt, simulatedPreference } from '../evals/pairwise.js';
import { RUBRIC_INSTRUCTION, parseRubricPrompt, simulatedRubricScores } from '../evals/rubric.js';
import { SYNTH_INSTRUCTION, parseTuple, tupleKey } from '../evals/synthetic.js';
import { NAIVE_PROMPT, NAIVE_QUESTIONS, GENERATOR_SLIPS, templateQuestion } from '../../data/evals/synthetic.js';

export const EVAL_SCENARIOS = [
  {
    id: 'eval-judge',
    description: 'LLM judge (simulated): PASS/FAIL with reasoning as JSON. Vague prompts reward confident answers and punish refusals; specific criteria catch unsafe answers; with a reference answer it checks yes/no, the key figure and word coverage, and misses date arithmetic.',
    match: (ctx) => ctx.system.startsWith(JUDGE_INSTRUCTION),
    respond: (ctx) => {
      const p = parseJudgePrompt(ctx.system, ctx.lastUser);
      const v = simulatedVerdict(p);
      return { content: JSON.stringify({ reasoning: v.reasoning, verdict: v.verdict }) };
    },
  },
  {
    id: 'eval-pairwise',
    description: 'Pairwise judge (simulated): picks the better of two answers, but favours longer answers and, when the two are close, whichever it saw first.',
    match: (ctx) => ctx.system.startsWith(PAIRWISE_INSTRUCTION),
    respond: (ctx) => {
      const v = simulatedPreference(parsePairwisePrompt(ctx.system, ctx.lastUser));
      return { content: JSON.stringify({ reasoning: v.reasoning, winner: v.winner }) };
    },
  },
  {
    id: 'eval-rubric',
    description: 'Rubric judge (simulated): 1–5 scores for correctness, completeness and tone. Anchored rubric + reference: scores from answer features, stable across runs. Vague rubric: starts at 4 and wanders by a point between runs.',
    match: (ctx) => ctx.system.startsWith(RUBRIC_INSTRUCTION),
    respond: (ctx) => {
      const p = parseRubricPrompt(ctx.system, ctx.lastUser);
      const s = simulatedRubricScores({ ...p, seed: ctx.seed, temperature: ctx.temperature });
      return { content: JSON.stringify({ ...s, reasoning: p.mode === 'anchored' ? 'Scored against the anchors and the reference answer.' : 'A reasonable answer overall.' }) };
    },
  },
  {
    id: 'synth-question',
    description: 'Test-question writer (simulated): fills a template for the product, intent and persona; for two tuples it slips and names a product Acme does not sell.',
    match: (ctx) => ctx.system.startsWith(SYNTH_INSTRUCTION),
    respond: (ctx) => {
      const t = parseTuple(ctx.lastUser);
      return { content: GENERATOR_SLIPS[tupleKey(t)] ?? templateQuestion(t) };
    },
  },
  {
    id: 'synth-naive',
    description: 'Asked for "20 test questions" with no further guidance: returns a scripted, typical list (polite, happy-path, repetitive).',
    match: (ctx) => ctx.lastUser.trim() === NAIVE_PROMPT,
    respond: () => ({ content: NAIVE_QUESTIONS.map((q, i) => `${i + 1}. ${q}`).join('\n') }),
  },
];
