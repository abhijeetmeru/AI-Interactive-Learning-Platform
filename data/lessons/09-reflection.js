// Lesson #43 — Reflection.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceReflection, runChecklist, reviseEmail, modelCritique, CRITIC_INSTRUCTION } from '../../engine/agents/reflection.js';
import { DRAFT_V1, wordCount, CHECKLIST } from '../agents/refund-email.js';

async function reflect(o = {}) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return traceReflection({ llm, ...o }).result;
}
const passCount = (t, maxWords = 100) => runChecklist(t, { maxWords }).filter((c) => c.pass).length;
const V2 = reviseEmail(DRAFT_V1, ['names-customer', 'apologises', 'explains-cause', 'next-step']);

export default {
  id: 'reflection',
  topic: 43,
  title: 'Reflection',
  track: 'agents',
  level: 'intermediate',
  module: 9,
  minutes: 30,
  summary: 'Reflection is a loop: draft, critique against clear criteria, revise, repeat until the criteria pass or a stop condition fires. It works when the critique carries real information, such as exact checks in code, tool results or tests. A model reviewing its own draft can miss the same things it missed while writing, so reflection without a reliable signal adds cost without adding quality.',
  objectives: [
    'Write a reflection loop with a critique step, a revise step and stop conditions (all pass, no change, max rounds).',
    'Turn vague quality goals into a checklist, and decide which items code can check exactly and which need a model.',
    'Explain, with the measured example, why self-critique alone can stop too early, and what reflection costs in calls and tokens.',
  ],
  prerequisites: ['agent-loop', 'stop-conditions'],
  related: ['planning', 'structured-outputs', 'llm-as-judge', 'rubric-scoring', 'output-validation'],
  keyTerms: [
    { term: 'reflection', definition: 'Improving an output in a loop: produce a draft, critique it against criteria, revise it, and repeat until it passes or a limit is reached.' },
    { term: 'critique', definition: 'A list of what is wrong with a draft, measured against stated criteria. It can come from code, tools, tests, a person or a model.' },
    { term: 'checklist', definition: 'Concrete, testable criteria for a good output, such as "greets the customer by name" or "at most 100 words".' },
    { term: 'self-critique', definition: 'The same model reviewing its own draft. Cheap to add, but it shares the model\u2019s blind spots.' },
    { term: 'external signal', definition: 'Feedback that comes from outside the model\u2019s own judgment: a test result, a validator, a word count, a tool error.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Draft an email → critique it against a checklist → revise it.' },
      { type: 'p', text: 'Before sending an important email you reread it: did I say sorry, did I give a date, is it too long? Then you fix what is missing. [[Reflection]] makes an agent do the same: draft, [[critique]], revise, and stop when the email is good enough.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Draft', detail: '1 model call' },
          { label: 'Critique', detail: 'checklist: code or model' },
          { label: 'Revise', detail: '1 model call, fixes listed problems' },
          { label: 'Stop?', detail: 'all pass · no change · max rounds' },
        ],
      },
      { type: 'p', text: 'The course task: reply to Acme support ticket #4502. Rohan D. returned a helmet and has had no refund after 10 business days, because the warehouse never scanned the return. It is now scanned and the refund arrives within 2 business days. The reply is checked against six items:' },
      {
        type: 'table',
        caption: 'The checklist. Every item is an exact test in code.',
        head: ['Item', 'Test'],
        rows: [
          ['Greets Rohan by name', 'the word "Rohan" appears'],
          ['Apologises for the delay', '"sorry" or "apologise"'],
          ['Says what went wrong', 'the return was "not scanned"'],
          ['Says when the refund arrives', '"within 2 business days"'],
          ['At most 100 words', 'word count ≤ 100'],
          ['Promises nothing new', 'no rupee amounts or guarantees'],
        ],
      },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The first draft and the revisions come from the Mock LLM, scripted by the course to behave like a fluent but generic writer (simulated). The checklist verdicts are exact.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**First drafts miss things.** The first draft here is polite and fluent but fails 4 of the 6 items: it never names Rohan, never apologises, and gives a generic 7-day timeline.',
          '**Fixing one thing can break another.** Adding the missing sentences makes the email too long, which a second round catches.',
          '**A loop turns criteria into behaviour.** Once the criteria are written down, the agent can keep working until they pass, instead of hoping one prompt gets everything right.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Round 1 adds Rohan\u2019s name, an apology, the cause and the 2-day timeline. The draft grows from 81 to 119 words. How many of the six checklist items pass now?',
        checkId: 'code-run',
        options: [
          { text: '5 of 6: everything except the 100-word limit', correct: true, explain: 'The four fixes work, but the email is now 19 words over the limit, so round 2 cuts filler.' },
          { text: '6 of 6', explain: '119 words is over the 100-word limit.' },
          { text: '2 of 6, as before', explain: 'The revision fixed the four items it was told about.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**The loop** is ordinary code around three kinds of call:' },
      {
        type: 'code',
        lang: 'js',
        code: `let draft = await model.write(task);
for (let round = 1; ; round++) {
  const problems = critique(draft);            // code, tests or a model call
  if (problems.length === 0) break;            // all pass
  if (round > maxRounds) break;                // budget
  const next = await model.revise(draft, problems);
  if (next === draft) break;                   // nothing more it can fix
  draft = next;
}`,
        notes: [
          { line: 3, text: 'The quality of the whole loop depends on this line.' },
          { line: 6, text: 'Give the reviser only the problems: "fix these, change nothing else".' },
          { line: 7, text: 'Paying for a round that changes nothing is pure waste.' },
        ],
      },
      { type: 'p', text: '**With a [[checklist]] in code** (an [[external signal]]: exact tests the model cannot argue with):' },
      {
        type: 'worked',
        title: 'Three drafts, checked in code (from the engine)',
        checkId: 'code-run',
        steps: [
          { text: 'First draft (1 model call)', value: '81 words, 2 of 6 pass' },
          { text: 'Revision 1: add name, apology, cause, timeline', value: '119 words, 5 of 6 (too long)' },
          { text: 'Revision 2: cut filler sentences', value: '88 words, 6 of 6' },
        ],
        result: 'Stops because everything passes: 3 model calls (draft + 2 revisions), 777 tokens. The checks themselves cost nothing.',
      },
      { type: 'p', text: '**With [[self-critique]]**, a second model call reviews each draft against the same checklist. The simulated critic is right about five items but always says the length is fine (models are often poor at counting words). After revision 1 it reports no problems, so the loop stops with the 119-word email: 4 model calls and 1,186 tokens for a result that still fails one item. More calls, worse result.' },
      {
        type: 'table',
        caption: 'Who critiques changes the outcome (from the engine).',
        head: ['Critique by', 'Model calls', 'Tokens', 'Stops because', 'Exact checks at the end'],
        rows: [
          ['Checklist in code', '3', '777', 'all pass', '6 of 6 (88 words)'],
          ['The model itself', '4', '1,186', 'critic satisfied', '5 of 6 (119 words)'],
          ['Code, 60-word limit', '3', '622', 'revision changed nothing', '5 of 6 (65 words)'],
        ],
      },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Passing the checklist is not the same as good',
        text: 'Read the 88-word email that passes all six checks: it still says "Returns are normally refunded within 7 business days", right after promising the refund within 2 business days. Round 2 stopped cutting once the email fitted, and no checklist item looks for contradictions. A passed checklist means the listed criteria hold, nothing more; look at real outputs and add the criteria you find missing.',
      },
      { type: 'p', text: 'The last row is a limit that cannot be met: after cutting every filler sentence the email still needs 65 words to say what it must. Revision 2 returns the same text, and the loop stops instead of paying for identical rounds. Sometimes the right fix is the checklist, not the draft.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real models revise less predictably than the scripted reviser: they may fix one problem and quietly change something else, or rewrite the whole email. Re-run every check on every round (not only the items that failed), and keep the best draft seen so far. For criteria code cannot test ("is the tone warm?"), a separate model acting as a judge with a clear rubric works better than the writer grading itself; later lessons measure such judges.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the rounds with the checklist in code, then switch the critique to the model and see where it stops. Try the 60-word limit and a single revision.' },
      { type: 'viz', id: 'reflection' },
    ],
    code: [
      { type: 'p', text: 'The playground has the task (`ai.emailTask`), the first draft (`ai.firstDraft`), the checklist (`ai.runChecklist`), the simulated reviser (`ai.reviseEmail`) and the whole loop (`ai.reflect({ critic, maxWords, maxRounds })`).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'rf-loop',
            title: 'Code critic vs self-critique',
            description: 'Run both and compare calls, tokens and the exact result.',
            code: `for (const critic of ['code', 'model']) {
  const r = ai.reflect({ critic });
  const passed = r.checks.filter((c) => c.pass).length;
  console.log(critic, '→ stop:', r.stopReason, '| calls:', r.usage.calls, '| exact checks:', passed + '/6', '| words:', ai.wordCount(r.final));
}
console.log(ai.reflect().final);
`,
          },
          {
            id: 'rf-checks',
            title: 'Run the checklist yourself',
            description: 'See which items the first draft fails and fix them one at a time.',
            code: `let draft = ai.firstDraft;
console.table(ai.runChecklist(draft).map((c) => ({ item: c.label, pass: c.pass })));

const failed = ai.runChecklist(draft).filter((c) => !c.pass).map((c) => c.id);
draft = ai.reviseEmail(draft, failed);
console.log(draft);
console.log('words:', ai.wordCount(draft), '| still failing:', ai.runChecklist(draft).filter((c) => !c.pass).map((c) => c.id));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Critique source', 'Good for', 'Weak at', 'Cost'],
        rows: [
          ['Code checks', 'Length, required facts, format, banned phrases', 'Tone, helpfulness, meaning', 'Free'],
          ['Tools and tests', 'Code that must compile, answers that must match data', 'Only what the tool measures', 'A tool run'],
          ['A separate judge model', 'Tone, completeness, against a rubric', 'Can be wrong; needs its own testing', 'A model call per round'],
          ['Self-critique', 'Quick polish', 'Blind spots it shares with the writer', 'A model call per round'],
          ['A person', 'High stakes, final say', 'Slow, does not scale', 'Their time'],
        ],
      },
      { type: 'p', text: 'Every round adds at least one model call and re-sends the draft. Use reflection when quality matters more than latency, when you have criteria worth checking, and cap the rounds. If one prompt already passes the checks most of the time, a single "check, then retry once on failure" is often enough.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**"Make it better" as the critique.** Without concrete criteria, revisions drift and never clearly finish.',
          '**Letting the writer grade itself on things it cannot measure.** Word counts, sums and facts in data belong in code.',
          '**No stop condition.** Always stop on all-pass, on an unchanged draft and at a round limit.',
          '**Checking only the items that failed last time.** A revision can break an item that used to pass.',
          '**Trusting a satisfied critic.** "No problems" from a model is a claim, not a result; re-run the exact checks.',
          '**Reflecting on everything.** Each round costs calls and time; spend them where quality matters.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Reflection = draft, critique, revise, with stop conditions: all pass, no change, max rounds.',
          'Write criteria as a checklist; test in code whatever code can test.',
          'The critique decides the outcome: the code checklist reached 6 of 6 in 3 calls; self-critique stopped at 5 of 6 after 4 calls.',
          'A revision can break a passing item (fixing four items made the email too long), so re-check everything every round.',
          'An impossible criterion shows up as an unchanged draft: stop and fix the criterion.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'rf-first',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Score the first draft',
      task: 'Run the six-item checklist (100-word limit) on the first draft. How many items pass?',
      expected: 'A whole number from 0 to 6.',
      answer: 2,
      tolerance: 0,
      verify: () => passCount(DRAFT_V1),
      hints: ['It is short and promises nothing new, but what about the name, the apology, the cause and the date?'],
      solution: { explanation: '**2**: the length (81 words) and "promises nothing new". It misses Rohan\u2019s name, an apology, the cause and the 2-day timeline. Fluent is not the same as complete.' },
    },
    {
      id: 'rf-stop',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which stop fires?',
      task: 'With a 60-word limit and the checklist in code, the second revision returns exactly the same email as the first (65 words). What stops the loop?',
      expected: 'One of the stop conditions.',
      verify: async () => ({ no_change: 'The revision changed nothing', all_pass: 'Everything passes', max_rounds: 'The round limit' })[(await reflect({ maxWords: 60 })).stopReason],
      options: [
        { text: 'The revision changed nothing', correct: true, why: 'Another round would cost a model call and change nothing.' },
        { text: 'Everything passes', why: '65 words is still over 60.' },
        { text: 'The round limit', why: 'The limit is 3; the loop stops earlier.' },
      ],
      hints: ['Compare the new draft with the old one.'],
      solution: { explanation: '**The revision changed nothing**: every filler sentence is already gone and the email still needs 65 words. The right fix is a realistic limit, not more rounds.' },
    },
    {
      id: 'rf-over',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How far over?',
      task: 'After revision 1 the email has 119 words. With the 100-word limit, how many words must round 2 remove at least?',
      expected: 'A whole number of words.',
      answer: 19,
      tolerance: 0,
      verify: () => wordCount(V2) - 100,
      hints: ['119 − 100.'],
      solution: { explanation: '**19** words. Round 2 removes the four filler sentences one by one until the email fits, ending at 88 words.' },
    },
    {
      id: 'rf-critic',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What self-critique delivered',
      task: 'With the model critiquing its own drafts, the loop stops when the critic reports no problems. How many of the six exact checks does that final email pass?',
      expected: 'A whole number from 0 to 6.',
      answer: 5,
      tolerance: 0,
      verify: async () => (await reflect({ critic: 'model' })).checks.filter((c) => c.pass).length,
      hints: ['The critic never flags length.'],
      solution: { explanation: '**5**: the email is 119 words, over the limit, but the critic said the length was fine. Four model calls produced a worse result than the three calls with a code checklist.' },
    },
    {
      id: 'rf-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Code or judge?',
      task: 'You add a seventh criterion: "the tone is warm and not defensive". How should it be checked?',
      expected: 'The checking method that fits the criterion.',
      options: [
        { text: 'A separate judge model with a short rubric and examples, while the other six stay in code', correct: true, why: 'Tone is meaning, not a pattern; a judge can assess it, and you test the judge on labelled examples.' },
        { text: 'A regular expression for the word "warm"', why: 'Writing "warm" does not make an email warm.' },
        { text: 'Ask the writer model whether its own tone is warm', why: 'It shares the blind spots that produced the draft.' },
      ],
      hints: ['Can code tell whether a sentence sounds defensive?'],
      solution: { explanation: 'Keep exact criteria in code and use a judge only where judgment is needed. The [LLM as a Judge](#/lesson/llm-as-judge) lesson (later) shows how to check the judge itself.' },
    },
    {
      id: 'rf-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the loop',
      task: 'Write `reflectLoop(draft, maxRounds)` using `ai.runChecklist(text)` (returns `[{ id, pass }]`) and `ai.reviseEmail(text, failedIds)`. Return `{ draft, rounds, stop }`, where rounds counts revisions and stop is "all_pass", "no_change" or "max_rounds".',
      expected: 'From the first draft with maxRounds 3: 2 rounds, stop "all_pass".',
      starter: `function reflectLoop(draft, maxRounds) {
  // your code here
  return { draft, rounds: 0, stop: 'all_pass' };
}

const r = reflectLoop(ai.firstDraft, 3);
console.log(r.rounds, r.stop);
console.log(r.draft);
`,
      checkCode: `if (typeof reflectLoop !== 'function') ai.check('defines reflectLoop()', false, 'Define reflectLoop(draft, maxRounds).');
else {
  const a = reflectLoop(ai.firstDraft, 3);
  ai.checkEqual('2 revisions, then everything passes', [a.rounds, a.stop], [2, 'all_pass']);
  ai.check('the final draft passes every check', ai.runChecklist(a.draft).every((c) => c.pass), 'Some checklist items still fail.');
  const b = reflectLoop(ai.firstDraft, 1);
  ai.checkEqual('one revision allowed: stops at the limit', [b.rounds, b.stop], [1, 'max_rounds']);
  const c = reflectLoop(a.draft, 3);
  ai.checkEqual('a draft that already passes needs no revision', [c.rounds, c.stop], [0, 'all_pass']);
}`,
      hints: ['Check first; stop if nothing fails. Then check the round limit. Then revise, and stop if the text did not change.'],
      solution: {
        code: `function reflectLoop(draft, maxRounds) {
  let rounds = 0;
  while (true) {
    const failed = ai.runChecklist(draft).filter((c) => !c.pass).map((c) => c.id);
    if (failed.length === 0) return { draft, rounds, stop: 'all_pass' };
    if (rounds >= maxRounds) return { draft, rounds, stop: 'max_rounds' };
    const next = ai.reviseEmail(draft, failed);
    if (next === draft) return { draft, rounds, stop: 'no_change' };
    draft = next;
    rounds += 1;
  }
}

const r = reflectLoop(ai.firstDraft, 3);
console.log(r.rounds, r.stop);
console.log(r.draft);
`,
        explanation: 'Check, then decide: done, out of budget, or revise. The order matters: a draft that already passes costs no revision, and an unchanged revision stops the loop before it repeats forever.',
      },
    },
    {
      id: 'rf-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The loop that never notices',
      task: 'With a 60-word limit this loop should make 1 useful revision and then stop with "no_change". Instead it reports "no_change" with 0 rounds, as if the first revision had changed nothing. Find the bug.',
      expected: 'reflect60(ai.firstDraft, 5) returns 1 round and stop "no_change".',
      starter: `function reflect60(draft, maxRounds) {
  const limit = { maxWords: 60 };
  for (let rounds = 0; ; rounds++) {
    const failed = ai.runChecklist(draft, limit).filter((c) => !c.pass).map((c) => c.id);
    if (failed.length === 0) return { rounds, stop: 'all_pass' };
    if (rounds >= maxRounds) return { rounds, stop: 'max_rounds' };
    const next = ai.reviseEmail(draft, failed, limit);
    draft = next;
    if (next === draft) return { rounds, stop: 'no_change' };
  }
}

console.log(reflect60(ai.firstDraft, 5));
`,
      checkCode: `const r = reflect60(ai.firstDraft, 5);
ai.checkEqual('stops after the revision that changed nothing', r, { rounds: 1, stop: 'no_change' });
ai.check('does not just stop at once', r.rounds > 0, 'The first revision does change the draft.');`,
      hints: ['After `draft = next`, what is `next === draft`?'],
      solution: {
        code: `function reflect60(draft, maxRounds) {
  const limit = { maxWords: 60 };
  for (let rounds = 0; ; rounds++) {
    const failed = ai.runChecklist(draft, limit).filter((c) => !c.pass).map((c) => c.id);
    if (failed.length === 0) return { rounds, stop: 'all_pass' };
    if (rounds >= maxRounds) return { rounds, stop: 'max_rounds' };
    const next = ai.reviseEmail(draft, failed, limit);
    if (next === draft) return { rounds, stop: 'no_change' };
    draft = next;
  }
}

console.log(reflect60(ai.firstDraft, 5));
`,
        explanation: 'Compare before you overwrite. After `draft = next`, the test `next === draft` is always true, so the loop stopped after the first revision even though that revision fixed four items. With the comparison first, the first revision counts and the second, which really changes nothing, stops the loop.',
      },
    },
  ],

  quiz: [
    {
      question: 'What makes a reflection loop actually improve its output?',
      options: [
        { text: 'A critique that carries real information, such as exact checks, test results or a well-tested judge', correct: true, explain: 'The loop can only fix what the critique finds.' },
        { text: 'More rounds', explain: 'Extra rounds with the same blind critic just cost more.' },
        { text: 'Asking the model to "try harder"', explain: 'Without criteria there is nothing concrete to fix.' },
      ],
    },
    {
      question: 'Why did self-critique stop with a 119-word email when the limit was 100?',
      options: [
        { text: 'The critic did not count words and reported the length as fine', correct: true, explain: 'Its "no problems" ended the loop; the exact check would have failed.' },
        { text: 'The round limit was reached', explain: 'It stopped because the critic was satisfied.' },
        { text: 'The reviser refused to shorten it', explain: 'It was never asked to: the critic did not report the problem.' },
      ],
    },
    {
      question: 'Which stop conditions should a reflection loop have?',
      options: [
        { text: 'All criteria pass, the revision changed nothing, and a maximum number of rounds', correct: true, explain: 'Success, no progress and budget.' },
        { text: 'Only "all criteria pass"', explain: 'An impossible criterion would loop forever.' },
        { text: 'Only a time limit', explain: 'It would waste rounds after success or when nothing changes.' },
      ],
    },
    {
      question: 'Round 1 fixed four items and broke the length limit. What does that teach?',
      options: [
        { text: 'Re-run every check on every round, not only the ones that failed', correct: true, explain: 'Fixes can break items that used to pass.' },
        { text: 'Never add sentences in a revision', explain: 'The added sentences were needed; the filler had to go instead.' },
        { text: 'Length limits should not be checked', explain: 'The limit kept the email focused; round 2 met it.' },
      ],
    },
  ],

  checks: [
    { id: 'v1', compute: () => [wordCount(DRAFT_V1), passCount(DRAFT_V1), runChecklist(DRAFT_V1).filter((c) => c.pass).map((c) => c.id), CHECKLIST.length], expected: [81, 2, ['short', 'no-new-promises'], 6] },
    {
      id: 'code-run',
      compute: async () => {
        const r = await reflect();
        return [r.usage.calls, r.stopReason, r.rounds.map((x) => x.checks.filter((c) => c.pass).length), r.rounds.map((x) => wordCount(x.draft)), r.usage.input_tokens + r.usage.output_tokens, wordCount(V2) - 100, r.final.includes('within 7 business days') && r.final.includes('within 2 business days')];
      },
      expected: [3, 'all_pass', [2, 5, 6], [81, 119, 88], 777, 19, true],
    },
    {
      id: 'model-run',
      compute: async () => {
        const r = await reflect({ critic: 'model' });
        return [r.usage.calls, r.stopReason, r.checks.filter((c) => c.pass).length, wordCount(r.final), r.usage.input_tokens + r.usage.output_tokens, modelCritique(r.final).every((c) => c.pass)];
      },
      expected: [4, 'critic_satisfied', 5, 119, 1186, true],
    },
    {
      id: 'tight',
      compute: async () => {
        const r = await reflect({ maxWords: 60 });
        return [r.stopReason, r.usage.calls, r.checks.filter((c) => c.pass).length, wordCount(r.final), r.usage.input_tokens + r.usage.output_tokens];
      },
      expected: ['no_change', 3, 5, 65, 622],
    },
    { id: 'critic-prompt', compute: () => CRITIC_INSTRUCTION.includes('checklist'), expected: true },
  ],
};
