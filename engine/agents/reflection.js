// Reflection: draft → critique → revise, in a loop with a stop condition.
// The critique can come from code (a checklist of exact tests) or from the
// model reviewing its own draft. The demo's model critic is scripted to miss
// one kind of problem (length), the way models often misjudge counts, to show
// that reflection is only as good as the critique.

import { makeStep } from '../trace.js';
import { CHECKLIST, FILLER, FIXES, DRAFT_V1, EMAIL_TASK, wordCount } from '../../data/agents/refund-email.js';

export const DRAFT_INSTRUCTION = 'You are a support email writer for Acme Cycles. Write the reply email.';
export const CRITIC_INSTRUCTION = 'Review the draft against the checklist. Reply with JSON: [{"id","pass","note"}] for every item.';
export const REVISE_INSTRUCTION = 'Revise the draft to fix the listed problems. Change nothing else. Reply with the full new email.';

/** Run every checklist test on a text. */
export function runChecklist(text, { maxWords = 100 } = {}) {
  return CHECKLIST.map((c) => ({ id: c.id, label: c.label.replace('{maxWords}', String(maxWords)), pass: c.test(text, { maxWords }) }));
}

/** The checklist as the critic sees it in its prompt. */
export const checklistText = (maxWords = 100) => runChecklist('', { maxWords }).map((c) => `- ${c.id}: ${c.label}`).join('\n');

/**
 * The simulated model critic: it applies the checklist, but always says the
 * length is fine (it does not count words). Used by the Mock LLM.
 */
export function modelCritique(text, { maxWords = 100 } = {}) {
  return runChecklist(text, { maxWords }).map((c) => (c.id === 'short' ? { id: c.id, pass: true, note: 'Length looks fine.' } : { id: c.id, pass: c.pass, note: c.pass ? 'OK.' : `Missing: ${c.label.toLowerCase()}.` }));
}

/**
 * A deterministic stand-in for the model's revision. Fixes each failed item:
 * the greeting, an apology, the cause, the next step, and (for length) removes
 * filler sentences one by one until the limit is met or nothing is left to cut.
 */
export function reviseEmail(text, failedIds, { maxWords = 100 } = {}) {
  const failed = new Set(failedIds);
  let [greeting, , body, , ...signoff] = text.split('\n');
  if (failed.has('names-customer')) greeting = 'Hi Rohan,';
  const add = [];
  if (failed.has('apologises')) add.push(FIXES.apologises);
  if (failed.has('explains-cause')) add.push(FIXES['explains-cause']);
  if (failed.has('next-step')) add.push(FIXES['next-step']);
  if (add.length) body = body.replace(/^(Thank you for contacting Acme Cycles about your helmet return\.)?\s*/, (m, thanks) => `${thanks ? `${thanks} ` : ''}${add.join(' ')} `).trim();
  if (failed.has('no-new-promises')) body = body.replace(/[^.]*(?:guarantee|₹\s?\d|free (?:service|helmet|bike))[^.]*\.\s*/gi, '').trim();
  const assemble = () => [greeting, '', body, '', ...signoff].join('\n');
  if (failed.has('short')) {
    for (const f of FILLER) {
      if (wordCount(assemble()) <= maxWords) break;
      body = body.replace(f, '').replace(/\s{2,}/g, ' ').trim();
    }
  }
  return assemble();
}

/**
 * Draft, then up to `maxRounds` rounds of critique + revision.
 * @param {{ llm: any, task?: string, critic?: 'code'|'model', maxRounds?: number, maxWords?: number }} o
 */
export function traceReflection({ llm, task = EMAIL_TASK, critic = 'code', maxRounds = 3, maxWords = 100 }) {
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const call = (system, user) => {
    const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0 });
    usage.calls += 1;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    return res.content;
  };
  const steps = [];
  const rounds = [];
  const truth = (t) => runChecklist(t, { maxWords });
  const passed = (checks) => checks.filter((c) => c.pass).length;
  const metrics = (checks) => ({ round: rounds.length, 'checks passed (true)': `${passed(checks)} / ${checks.length}`, words: wordCount(rounds.at(-1)?.draft ?? ''), 'model calls': usage.calls, tokens: usage.input_tokens + usage.output_tokens });
  const push = (operation, codeLine, explanation, draft, checks, critique = null, stopReason = null) =>
    steps.push(makeStep({ state: { kind: 'reflection', critic, maxWords, round: rounds.length - 1, draft, checks, critique, stopReason }, operation, codeLine, highlights: (critique ?? checks).filter((c) => !c.pass).map((c) => c.id), metrics: metrics(checks), explanation }));

  let draft = call(DRAFT_INSTRUCTION, task);
  rounds.push({ draft, checks: truth(draft) });
  push('write the first draft', 1, 'One model call writes a first draft. It reads well, but nothing has checked it yet.', draft, truth(draft));

  let stopReason = null;
  while (!stopReason) {
    const actual = truth(draft);
    let critique;
    if (critic === 'code') {
      critique = actual;
    } else {
      const raw = call(CRITIC_INSTRUCTION, `Checklist:\n${checklistText(maxWords)}\n\nDraft:\n${draft}`);
      critique = JSON.parse(raw).map((c) => ({ ...c, label: actual.find((a) => a.id === c.id)?.label ?? c.id }));
    }
    const failedIds = critique.filter((c) => !c.pass).map((c) => c.id);
    push(
      critic === 'code' ? 'critique: run the checklist in code' : 'critique: the model reviews its own draft',
      2,
      critic === 'code'
        ? `Code runs ${actual.length} exact tests: ${failedIds.length ? `${failedIds.length} fail (${failedIds.join(', ')})` : 'all pass'}. No model call.`
        : `A second model call reviews the draft and reports ${failedIds.length ? `${failedIds.length} problem(s): ${failedIds.join(', ')}` : 'no problems'}.${critique.some((c, i) => c.pass !== actual[i].pass) ? ' Its verdict differs from the exact checks: it says the length is fine.' : ''}`,
      draft,
      actual,
      critique,
    );
    if (failedIds.length === 0) {
      stopReason = critic === 'code' ? 'all_pass' : 'critic_satisfied';
      break;
    }
    if (rounds.length - 1 >= maxRounds) {
      stopReason = 'max_rounds';
      break;
    }
    const revised = call(REVISE_INSTRUCTION, `Draft:\n${draft}\n\nProblems:\n${failedIds.map((id) => `- ${id}`).join('\n')}\n\nWord limit: ${maxWords}`);
    if (revised === draft) {
      stopReason = 'no_change';
      push('revision changed nothing', 3, 'The revision returned the same email: there is nothing more it can fix this way. Stop instead of paying for identical rounds.', draft, actual, critique);
      break;
    }
    draft = revised;
    rounds.push({ draft, checks: truth(draft) });
    push(`revise (round ${rounds.length - 1})`, 3, `A model call revises the draft to fix: ${failedIds.join(', ')}.`, draft, truth(draft));
  }
  const final = truth(draft);
  const why = {
    all_pass: 'Every exact check passes.',
    critic_satisfied: `The model critic is satisfied, but the exact checks say ${passed(final)} of ${final.length} pass.`,
    max_rounds: `The round limit (${maxRounds}) was reached.`,
    no_change: 'Revising further changed nothing.',
  }[stopReason];
  push(`stop: ${stopReason.replace('_', ' ')}`, 4, `${why} The loop stops after ${rounds.length - 1} revision(s) and ${usage.calls} model call(s).`, draft, final, null, stopReason);
  return { steps, result: { stopReason, rounds, final: draft, checks: final, usage } };
}

export { DRAFT_V1, EMAIL_TASK, wordCount };
