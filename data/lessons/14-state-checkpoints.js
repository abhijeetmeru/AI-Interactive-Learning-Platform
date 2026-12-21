// Lesson #75 — State and Checkpoints.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { runClaimsJob, replayFrom, runWithApproval, createPaymentsApi, duplicateRefunds } from '../../engine/frameworks/checkpoints.js';
import { stateGraph, START, END, appendList, createMemorySaver, CrashError } from '../../engine/frameworks/graph.js';

let model = null;
async function llm() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
const job = async (o = {}) => runClaimsJob({ llm: await llm(), ...o });

export default {
  id: 'state-checkpoints',
  topic: 75,
  title: 'State and Checkpoints',
  track: 'agents',
  level: 'advanced',
  module: 14,
  minutes: 35,
  summary: 'An agent\u2019s state is everything it needs to carry on: inputs, results so far, counters, what runs next. A checkpoint saves that state at a step boundary, per thread, so a crashed, paused or redeployed run can resume instead of starting over. Resuming re-runs the step that was in progress, so anything with side effects (payments, emails) must be idempotent, with a key that was already saved before the effect. Checkpoints also make pauses for a person, inspection and replay possible.',
  objectives: [
    'Say what belongs in an agent\u2019s state and what a checkpoint records.',
    'Measure what a crash costs with and without checkpoints: repeated model calls and repeated side effects.',
    'Make side effects safe to repeat with idempotency keys derived from durable state.',
    'Explain durability modes, interrupts and replay, and the side effects each one can repeat.',
  ],
  prerequisites: ['langgraph', 'human-in-the-loop'],
  related: ['langgraph', 'openai-agents-sdk', 'human-approval-actions', 'async-job-pipelines', 'audit-logging', 'context-compaction', 'tracing'],
  keyTerms: [
    { term: 'agent state', definition: 'Everything a run needs to continue: its inputs, results so far, counters and decisions, and which step is next. Not just the chat transcript.' },
    { term: 'checkpoint', definition: 'A saved copy of the state at a step boundary, with what runs next, stored per thread. A run can resume from it.' },
    { term: 'thread', definition: 'The ID that groups one run\u2019s (or one conversation\u2019s) checkpoints, so the right state is loaded on resume.' },
    { term: 'durable execution', definition: 'Running a job so that a crash or restart loses at most the step that was in progress, because progress is saved as it goes.' },
    { term: 'idempotency key', definition: 'A stable ID sent with a side effect (a payment, an email) so that the receiving system performs it at most once, however many times it is asked.' },
    { term: 'replay', definition: 'Running a thread again from an earlier checkpoint. Steps after that checkpoint run again, side effects included, as a new branch of the history.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Like save points in a game: a 20-step job that crashes at step 13 resumes from step 13, not step 1.' },
      { type: 'p', text: 'A cashier counting a till writes the running total on a slip after every bundle of notes. If someone interrupts, they carry on from the slip, not from zero. But if they were interrupted halfway through a bundle, they recount that bundle, so a note must never be moved to the safe twice.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Run a step', detail: 'review claim 12, refund it' },
          { label: 'Save a checkpoint', detail: 'state + "next: claim 13", per thread' },
          { label: '💥 Crash in claim 13', detail: 'the process dies' },
          { label: 'Resume', detail: 'load the last checkpoint' },
          { label: 'Re-run claim 13', detail: 'safe only if its refund is idempotent' },
        ],
      },
      { type: 'p', text: '[[agent state]] is what the run needs to continue; a [[checkpoint]] is that state saved at a step boundary, with what runs next, under a [[thread]] ID. LangGraph saves one after every super-step when you compile a graph with a checkpointer; the OpenAI Agents SDK can serialize a paused run\u2019s state, and durable workflow engines do the same for whole jobs. The idea is the same everywhere: [[durable execution]] means a crash costs one step, not the job.' },
      { type: 'p', text: 'The lesson\u2019s job: Acme\u2019s warranty team runs 20 claims through a graph that loads them, reviews one claim per super-step (a model call; approved claims are refunded through the payments API) and writes a report. Twelve claims are approvable, worth ₹3,26,000 in refunds. The process crashes during claim 13.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Claims and customers are invented. The reviewer is the Mock LLM (simulated) and applies Acme\u2019s warranty rules from the course corpus. The graph runtime is the course\u2019s own (LangGraph style), and the crash, the checkpoints and the payments API are real code.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Crashes and deploys.** Long jobs outlive processes: a restart, an out-of-memory error or a deploy can stop them mid-way.',
          '**Pauses.** A run that waits for a manager\u2019s approval may wait hours or days; nothing should stay in memory that long.',
          '**Cost.** Starting over repeats every model call already paid for.',
          '**Side effects.** Starting over, or re-running the interrupted step, can pay a refund or send an email twice.',
          '**Debugging.** Saved states let you see exactly what the agent knew at each step, and replay from there.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The job crashes during claim 13, after claim 13\u2019s refund was sent but before the step\u2019s result was saved. It resumes from the last checkpoint. The payments API gets no idempotency key. How many refunds are paid twice?',
        checkId: 'resume-none',
        options: [
          { text: 'One: claim 13 runs again and refunds again', correct: true, explain: 'The checkpoint says "next: claim 13", so that step re-runs from its start, refund included. ₹21,000 paid twice.' },
          { text: 'None: resuming never repeats work', explain: 'It repeats the step that was in progress; checkpoints are saved between steps, not inside them.' },
          { text: 'Thirteen: everything runs again', explain: 'That is what happens without a checkpoint.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. What the state holds.** The claims graph keeps four channels: the claim IDs, the index of the next claim, the decisions so far (an appending channel) and the report. Each checkpoint stores those values, the next node, the step number and a link to the previous checkpoint. A run with no crash saved 24 checkpoints: the empty start, the input, after `load`, one after each of the 20 reviews and one after the report.' },
      { type: 'p', text: '**2. A crash, recovered three ways.**' },
      {
        type: 'table',
        caption: 'Crash during claim 13, after its refund was sent (simulated reviewer; real runtime and payments API).',
        head: ['Recovery', 'Model calls for 20 claims', 'Refunds paid twice', 'Paid too much'],
        rows: [
          ['No checkpointer: start again', '33 (13 repeated)', '7', '₹1,81,500'],
          ['Checkpointer: resume at claim 13', '21 (1 repeated)', '1 (claim 13)', '₹21,000'],
          ['Resume + key "refund:" + claim ID', '21', '0', '₹0'],
          ['Start again + key "refund:" + claim ID', '33', '0', '₹0 (but 13 reviews paid twice)'],
        ],
      },
      { type: 'p', text: 'At the crash, 15 checkpoints had been saved; the last one said claims 1–12 were done and claim 13 was next. Resuming cost one repeated review instead of thirteen (about 100 input tokens instead of 1,314 here; on real jobs, minutes of model time).' },
      { type: 'p', text: '**3. At least once, not exactly once.** A checkpoint is saved after a step, never in the middle of one. So the step in progress always runs again on resume, from its first line. LangGraph\u2019s documentation says it plainly: retries and resumes give at-least-once execution of a node, and external side effects must be made idempotent by your code.' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (LangGraph docs, "Retry boundaries and idempotency")',
        code: `def charge_customer(state: State) -> dict:
    # Same order always produces the same key across retries and resumes.
    idempotency_key = f"charge:{state['order_id']}"

    provider.charge(
        customer_id=state["customer_id"],
        amount=state["amount"],
        idempotency_key=idempotency_key,
    )

    # Observability only. A retry must not depend on this return value.
    return {"last_payment_key": idempotency_key, "charged": True}`,
        notes: [
          { line: 3, text: 'The key comes from state that was saved before this step started.' },
          { line: 8, text: 'The provider refunds or charges at most once per key.' },
          { line: 12, text: 'Returning the key does not protect anything: if the step crashes, this return never happens.' },
        ],
      },
      { type: 'p', text: 'The key must already be durable before the effect runs. A key made inside the step, for example a fresh random ID, is new on every attempt: in the course job that still paid claim 13 twice. "refund:" + the claim ID is the same on every attempt, and the payments API returned the first refund instead of paying again. The receiving service has to honour the key; check its documentation.' },
      { type: 'p', text: '**4. Durability.** LangGraph offers three durability modes: `"sync"` saves each checkpoint before the next step starts, `"async"` saves while the next step runs (a small risk of losing the latest one in a crash), and `"exit"` saves only when the run ends (finished, interrupted or failed). With `"exit"`, the crash at claim 13 left 0 checkpoints, so the job started again: 33 model calls and 7 refunds paid twice, as if there were no checkpointer. "exit" is faster for long graphs you can afford to rerun, not for jobs with money in them.' },
      { type: 'p', text: '**5. Pauses for a person.** A node can pause with `interrupt()` and continue later with a resume command; the paused state sits in the checkpoint, not in memory. On resume, the node runs again from its start. In the course job, claims above ₹30,000 wait for a manager, and the node emails the customer "your claim is with a manager" before pausing: claim WC-103\u2019s customer got that email twice, and the claim was reviewed twice. Put side effects after the `interrupt()` call, or in a node of their own.' },
      { type: 'p', text: '**6. History and replay.** A checkpointer keeps every checkpoint, so you can list a thread\u2019s history, read the state at any step, edit it (an edit becomes a new checkpoint that goes through the reducers) and [[replay]] from an earlier checkpoint. Replay re-executes everything after that point. Replaying the finished job from the checkpoint after claim 7 re-ran 13 reviews and added 14 checkpoints as a new branch; without idempotency keys it would have paid 8 refunds a second time, ₹2,26,000.' },
      { type: 'p', text: '**7. Where checkpoints live.** In-memory savers are for tests: they lose everything when the process stops. Production uses a database (LangGraph ships Postgres and SQLite checkpointers). Checkpoints hold whatever the state holds, personal data included, so give them a retention period and encrypt them if needed; long conversations also make them grow.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Frameworks also save "pending writes": when one of several parallel nodes fails, the results of the others are kept and not re-run on resume. A crash before the first checkpoint is saved leaves no trace of the run at all, so systems that must know a job was accepted record it in their own store first. Workflow engines such as Temporal or Restate make whole jobs durable; the Agents SDK documentation lists integrations with several of them.',
      },
    ],
    visual: [
      { type: 'p', text: 'Crash the job at claim 13 or 5, pick a recovery, a durability mode and a key, and compare repeated reviews and refunds paid twice.' },
      { type: 'viz', id: 'checkpoints' },
    ],
    code: [
      { type: 'p', text: 'The playground has the claims (`ai.claims`), `ai.runClaimsJob({ crashAt, crashWhen, recovery, durability, keyMode })`, `ai.replayFrom({ fromClaim, keyMode })`, `ai.runWithApproval({...})`, `ai.createPaymentsApi()`, `ai.duplicateRefunds(refunds)` and the graph runtime (`ai.graph`).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sc-recover',
            title: 'Crash and recover',
            description: 'Crash during claim 5: start again vs resume, no key (46 model calls; a crash at claim 13 would need more than the playground\u2019s 50).',
            code: `for (const recovery of ['restart', 'resume']) {
  const r = ai.runClaimsJob({ crashAt: 5, crashWhen: 'end', recovery, keyMode: 'none' });
  console.log(recovery, '| model calls', r.usage.calls, '| reviews repeated', r.reviewsRepeated, '| refunds paid twice', r.duplicates.count, r.duplicates.claims.join(', '));
}
`,
          },
          {
            id: 'sc-keys',
            title: 'Idempotency keys',
            description: 'Calling the payments API twice for the same claim (no model calls).',
            code: `const api = ai.createPaymentsApi();
const claim = ai.claims.list[12];
for (const attempt of [1, 2]) {
  console.log('no key   ', api.refund({ claimId: claim.id, amount: claim.amount }));
  console.log('claim key', api.refund({ claimId: claim.id, amount: claim.amount, idempotencyKey: 'refund:' + claim.id }));
}
console.log(ai.duplicateRefunds(api.refunds()));
`,
          },
          {
            id: 'sc-history',
            title: 'History and replay',
            description: 'Replay from the checkpoint after claim 7 (33 model calls).',
            code: `const r = ai.replayFrom({ fromClaim: 7, keyMode: 'claim' });
console.log('replayed from', r.target);
console.log('reviews run again:', r.rerunCalls, '| new refunds:', r.newRefunds, '| new checkpoints (a branch):', r.branchCheckpoints);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Strengths', 'Costs'],
        rows: [
          ['No checkpoints', 'Simplest; fine for short, cheap, effect-free runs', 'A crash repeats everything, side effects included'],
          ['Checkpoint every step (sync)', 'A crash costs one step; pauses and replay possible', 'A write per step; storage grows; data to protect'],
          ['Checkpoint at exit only', 'Fastest', 'A crash loses the whole run'],
          ['Durable workflow engine', 'Whole jobs survive restarts; retries built in', 'Another system to run and learn'],
        ],
      },
      { type: 'p', text: 'Whatever you choose, idempotency keys are not optional for steps that move money or message people: checkpoints decide how much repeats, keys decide whether a repeat does harm.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Thinking a checkpoint makes a step happen once.** It makes it happen at least once.',
          '**Generating the idempotency key inside the step.** A retry makes a new key; derive it from saved state.',
          '**Side effects before an `interrupt()`.** They run again on resume.',
          '**Replaying a thread without thinking about effects.** Replay re-runs model calls, tools and refunds after the checkpoint.',
          '**Keeping the state only in the chat transcript.** Counters, IDs and decisions belong in explicit state.',
          '**In-memory checkpointers in production, and no retention policy.** One loses everything on restart; the other keeps personal data forever.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'State is everything needed to continue; a checkpoint saves it per thread at each step boundary.',
          'Crash at claim 13: starting again cost 33 calls and 7 double refunds (₹1,81,500); resuming cost 21 calls and 1.',
          'Resuming re-runs the step in progress, so side effects need idempotency keys from durable state ("refund:" + claim ID).',
          'Durability "exit" saves nothing until the end: a crash loses everything.',
          'Interrupts and replay re-run code too: emails before interrupt() went out twice; replay re-ran 13 reviews.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sc-where',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where does it resume?',
      task: 'The job crashes while reviewing claim 13. With a checkpoint after every step, where does it resume?',
      expected: 'The first claim reviewed after the resume.',
      verify: async () => ((await job({ keyMode: 'claim' })).resumedAtClaim === 13 ? 'At claim 13, which runs again from its start' : 'At claim 14'),
      options: [
        { text: 'At claim 13, which runs again from its start', correct: true, why: 'The last checkpoint says claims 1–12 are done and claim 13 is next.' },
        { text: 'At claim 14', why: 'Claim 13 never finished, so no checkpoint records it as done.' },
        { text: 'At claim 1', why: 'Only without checkpoints.' },
      ],
      hints: ['When is a checkpoint saved: during a step or after it?'],
      solution: { explanation: 'Checkpoints sit between steps. The step that was running when the process died has no checkpoint, so it starts again.' },
    },
    {
      id: 'sc-count',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the save points',
      task: 'The claims graph runs load, 20 reviews and a report (22 super-steps). How many checkpoints does a run with no crash save?',
      expected: 'A whole number.',
      answer: 24,
      tolerance: 0,
      verify: async () => (await job({ crashAt: null })).checkpoints,
      hints: ['Count the empty start and the input too.'],
      solution: { explanation: '1 empty start + 1 input + 22 super-steps = **24**.' },
    },
    {
      id: 'sc-restart',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The price of starting over',
      task: 'With no checkpointer, the job crashes during claim 13 (after its refund was sent) and starts again from claim 1. How many model calls does it take to finish all 20 claims, counting both attempts?',
      expected: 'A whole number.',
      answer: 33,
      tolerance: 0,
      verify: async () => (await job({ recovery: 'restart', keyMode: 'none' })).usage.calls,
      hints: ['13 reviews in the first attempt, 20 in the second.'],
      solution: { explanation: '13 + 20 = **33**, of which 13 are repeats. With a checkpointer it is 21.' },
    },
    {
      id: 'sc-random',
      type: 'predict',
      difficulty: 'medium',
      title: 'A key made on the spot',
      task: 'The review step makes a new random idempotency key just before each refund call. The job crashes after claim 13\u2019s refund and resumes. What happens to claim 13\u2019s refund?',
      expected: 'Whether claim 13 is paid twice.',
      verify: async () => ((await job({ keyMode: 'random' })).duplicates.claims.includes('WC-113') ? 'It is paid twice: the retry sends a different key' : 'It is paid once'),
      options: [
        { text: 'It is paid twice: the retry sends a different key', correct: true, why: 'The first key was never saved, so the re-run step makes a new one.' },
        { text: 'It is paid once: any key prevents duplicates', why: 'Only the same key prevents a duplicate.' },
        { text: 'It is not paid at all', why: 'The re-run step refunds normally.' },
      ],
      hints: ['Is the key the same on the second attempt?'],
      solution: { explanation: 'Derive the key from state saved before the step, such as "refund:" + claim ID, or save a generated key in an earlier step.' },
    },
    {
      id: 'sc-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Email, then wait',
      task: 'A node emails the customer "your claim is with a manager", then calls interrupt() to wait for approval. Customers get the email twice. Best fix?',
      expected: 'Where the email should go.',
      options: [
        { text: 'Send the email after interrupt() returns, or from its own node before the approval node', correct: true, why: 'The approval node re-runs from the top on resume; the email must not be in the part that re-runs.' },
        { text: 'Retry the email only if it failed', why: 'It did not fail; it ran twice.' },
        { text: 'Turn off the checkpointer', why: 'interrupt() needs a checkpointer to work at all.' },
      ],
      hints: ['What happens to a node\u2019s code on resume?'],
      solution: { explanation: 'On resume the interrupted node starts again. Anything before interrupt() runs twice; anything after it runs once, with the answer.' },
    },
    {
      id: 'sc-build-key',
      type: 'build',
      difficulty: 'hard',
      title: 'A refund that survives retries',
      task: 'Write `payClaim(api, claim)` so that calling it twice for the same claim (a crash and a retry) refunds once, while different claims are each refunded. Use the payments API\u2019s `idempotencyKey` with a key built only from the claim.',
      expected: 'Two calls for WC-113 → one refund; WC-115 → its own refund; the key is the same on every call.',
      starter: `function payClaim(api, claim) {
  return api.refund({ claimId: claim.id, amount: claim.amount });
}

const api = ai.createPaymentsApi();
const claim = ai.claims.list[12];
payClaim(api, claim);
payClaim(api, claim); // the retry after a crash
console.log(api.refunds());
`,
      checkCode: `const api = ai.createPaymentsApi();
const [c13, c15] = [ai.claims.list[12], ai.claims.list[14]];
payClaim(api, c13);
payClaim(api, c13);
payClaim(api, c15);
const refunds = api.refunds();
ai.checkEqual('three calls, two refunds', refunds.length, 2);
ai.checkEqual('no claim paid twice', ai.duplicateRefunds(refunds).count, 0);
ai.checkEqual('both claims paid', refunds.map((r) => r.claimId), ['WC-113', 'WC-115']);
const api2 = ai.createPaymentsApi();
ai.check('the retry returns the first refund', payClaim(api2, c13).refund_id === payClaim(api2, c13).refund_id, 'the second call made a new refund');`,
      hints: ['The key must not depend on time or randomness.', "idempotencyKey: 'refund:' + claim.id"],
      solution: {
        code: `function payClaim(api, claim) {
  return api.refund({ claimId: claim.id, amount: claim.amount, idempotencyKey: 'refund:' + claim.id });
}

const api = ai.createPaymentsApi();
const claim = ai.claims.list[12];
payClaim(api, claim);
payClaim(api, claim); // the retry after a crash
console.log(api.refunds());
`,
        explanation: 'The claim ID was saved long before this step ran, so every retry rebuilds the same key and the API returns the first refund instead of paying again.',
      },
    },
    {
      id: 'sc-fix-interrupt',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The double email',
      task: 'The `approve` node emails the customer, then pauses with `ctx.interrupt(...)` for a manager. After the manager answers (resume), the customer has two emails. Move the email so it is sent once, after the pause.',
      expected: 'After pausing and resuming with "approve": one email, and the state records the decision.',
      starter: `const { stateGraph, START, END, lastValue, createMemorySaver } = ai.graph;
const emails = [];

const app = stateGraph({ channels: { claim: lastValue(null), decision: lastValue(null) } })
  .addNode('approve', (s, ctx) => {
    emails.push('Your claim ' + s.claim + ' is with a manager.');
    const answer = ctx.interrupt('Approve ' + s.claim + '?');
    return { decision: answer };
  })
  .addEdge(START, 'approve')
  .addEdge('approve', END)
  .compile({ checkpointer: createMemorySaver() });

app.invoke({ claim: 'WC-103' }, { threadId: 't1' });
const done = app.invoke({ resume: 'approve' }, { threadId: 't1' });
console.log(done.values, emails);
`,
      checkCode: `emails.length = 0;
const first = app.invoke({ claim: 'WC-111' }, { threadId: 't2' });
ai.check('the run pauses', first.interrupted === true, 'it did not pause');
const done = app.invoke({ resume: 'approve' }, { threadId: 't2' });
ai.checkEqual('the decision is saved', done.values.decision, 'approve');
ai.checkEqual('one email', emails.length, 1);`,
      hints: ['On resume the node runs again from its first line.', 'What runs only once: the code before interrupt() or the code after it?'],
      solution: {
        code: `const { stateGraph, START, END, lastValue, createMemorySaver } = ai.graph;
const emails = [];

const app = stateGraph({ channels: { claim: lastValue(null), decision: lastValue(null) } })
  .addNode('approve', (s, ctx) => {
    const answer = ctx.interrupt('Approve ' + s.claim + '?');
    emails.push('Your claim ' + s.claim + ' is with a manager.');
    return { decision: answer };
  })
  .addEdge(START, 'approve')
  .addEdge('approve', END)
  .compile({ checkpointer: createMemorySaver() });

app.invoke({ claim: 'WC-103' }, { threadId: 't1' });
const done = app.invoke({ resume: 'approve' }, { threadId: 't1' });
console.log(done.values, emails);
`,
        explanation: 'The first pass stops inside interrupt(), before the email. The resumed pass gets the answer from interrupt() and sends the email once. (If the email must go out before the wait, give it its own node so its success is checkpointed.)',
      },
    },
  ],

  quiz: [
    {
      question: 'What does a checkpoint record?',
      options: [
        { text: 'The state at a step boundary and what runs next, under a thread ID', correct: true, explain: 'Enough to resume, inspect or replay.' },
        { text: 'Only the chat messages', explain: 'Counters, IDs, decisions and the next step matter too.' },
        { text: 'A copy of the model\u2019s weights', explain: 'Checkpoints are about the run, not the model.' },
      ],
    },
    {
      question: 'Why can resuming still pay a refund twice?',
      options: [
        { text: 'The step in progress re-runs from its start, including any refund it already sent', correct: true, explain: 'Checkpoints give at-least-once steps; idempotency keys stop the duplicate.' },
        { text: 'Checkpoints duplicate tool calls by design', explain: 'Only the interrupted step repeats.' },
        { text: 'Resuming always starts from step 1', explain: 'It starts from the last checkpoint.' },
      ],
    },
    {
      question: 'Which idempotency key works across a crash and retry?',
      options: [
        { text: '"refund:" + the claim ID', correct: true, explain: 'Built from saved state, so every attempt sends the same key.' },
        { text: 'A random ID made just before the refund', explain: 'The retry makes a different one; claim 13 was paid twice.' },
        { text: 'The current time', explain: 'Different on every attempt.' },
      ],
    },
    {
      question: 'With durability "exit", what does a crash halfway through lose?',
      options: [
        { text: 'The whole run: nothing was saved yet', correct: true, explain: '0 checkpoints at the crash; the job started again.' },
        { text: 'Only the current step', explain: 'That is "sync".' },
        { text: 'Nothing', explain: 'Checkpoints are written only when the run ends.' },
      ],
    },
  ],

  checks: [
    { id: 'resume-none', compute: async () => { const r = await job({ keyMode: 'none' }); return [r.duplicates.count, r.duplicates.claims, r.duplicates.amount]; }, expected: [1, ['WC-113'], 21000] },
    {
      id: 'baseline',
      compute: async () => {
        const r = await job({ crashAt: null });
        return [r.checkpoints, r.refunds.length, r.paidTotal, r.usage.calls];
      },
      expected: [24, 12, 326000, 20],
    },
    {
      id: 'table',
      compute: async () => {
        const restart = await job({ recovery: 'restart', keyMode: 'none' });
        const resume = await job({ keyMode: 'none' });
        const resumeKey = await job({ keyMode: 'claim' });
        const restartKey = await job({ recovery: 'restart', keyMode: 'claim' });
        const base = await job({ crashAt: null });
        return [restart.usage.calls, restart.reviewsRepeated, restart.duplicates.count, restart.duplicates.amount, resume.usage.calls, resume.reviewsRepeated, resume.savedAfterCrash, resume.resumedAtClaim, resumeKey.duplicates.count, restartKey.usage.calls, restartKey.duplicates.count, restart.usage.input_tokens - base.usage.input_tokens];
      },
      expected: [33, 13, 7, 181500, 21, 1, 15, 13, 0, 33, 0, 1314],
    },
    { id: 'random', compute: async () => (await job({ keyMode: 'random' })).duplicates.claims, expected: ['WC-113'] },
    { id: 'exit', compute: async () => { const r = await job({ durability: 'exit', keyMode: 'none' }); return [r.savedAfterCrash, r.usage.calls, r.duplicates.count]; }, expected: [0, 33, 7] },
    {
      id: 'approval',
      compute: async () => {
        const r = runWithApproval({ llm: await llm() });
        return [r.question.claim, r.notices.length, r.reviewsOfPaused];
      },
      expected: ['WC-103', 2, 2],
    },
    {
      id: 'replay',
      compute: async () => {
        const m = await llm();
        const a = replayFrom({ llm: m, keyMode: 'claim' });
        const b = replayFrom({ llm: m, keyMode: 'none' });
        return [a.rerunCalls, a.branchCheckpoints, a.newRefunds, b.duplicates.count, b.duplicates.amount];
      },
      expected: [13, 14, 0, 8, 226000],
    },
    {
      id: 'review-tokens',
      compute: async () => {
        const r = await job({ crashAt: null });
        return Math.round(r.usage.input_tokens / 20);
      },
      expected: 101,
      tolerance: 1,
    },
    {
      id: 'mini-crash',
      compute: () => {
        const saver = createMemorySaver();
        const app = stateGraph({ channels: { log: appendList() } }).addNode('a', () => ({ log: ['a'] })).addNode('b', () => ({ log: ['b'] })).addEdge(START, 'a').addEdge('a', 'b').addEdge('b', END).compile({ checkpointer: saver });
        let crashed = false;
        try {
          app.invoke({ log: [] }, { threadId: 'x', crash: { step: 2, node: 'b', at: 'end' } });
        } catch (e) {
          crashed = e instanceof CrashError;
        }
        const api = createPaymentsApi();
        api.refund({ claimId: 'A', amount: 1, idempotencyKey: 'k' });
        api.refund({ claimId: 'A', amount: 1, idempotencyKey: 'k' });
        return [crashed, saver.count('x'), app.invoke(null, { threadId: 'x' }).values.log, duplicateRefunds(api.refunds()).count];
      },
      expected: [true, 3, ['a', 'b'], 0],
    },
  ],
};
