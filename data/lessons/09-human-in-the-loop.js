// Lesson #47 — Human in the Loop.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceApprovalRun, refundPolicy, createRefundExecutors, approvalLoad, REFUND_TOOLS } from '../../engine/agents/approval.js';
import { REFUND_ORDERS, REFUND_TASKS, REFUND_QUEUE } from '../agents/refunds.js';

const task = (id) => REFUND_TASKS.find((t) => t.id === id).text;
async function run(id, decision = null, autoLimit = 1000) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  const executors = createRefundExecutors(REFUND_ORDERS);
  const r = traceApprovalRun({ llm, task: task(id), tools: Object.values(REFUND_TOOLS), executors, policy: (c) => refundPolicy(c, { autoLimit }), reviewer: () => decision });
  return { ...r.result, steps: r.steps, answer: r.result.state.messages.at(-1).content, saved: r.steps.find((s) => s.state.saved)?.state.saved ?? null };
}
const PRIYA = 'Priya (support lead)';

export default {
  id: 'human-in-the-loop',
  topic: 47,
  title: 'Human in the Loop',
  track: 'agents',
  level: 'intermediate',
  module: 9,
  minutes: 30,
  summary: 'Human in the loop means the agent stops before certain actions and waits for a person to approve, change or reject them. The rule for which actions need approval lives in code around the tools, not in the prompt. The paused run is saved as plain data so it can wait as long as needed; the decision goes back to the model as the tool result, and every decision is logged. Thresholds decide how much work the reviewers get.',
  objectives: [
    'Decide which agent actions should run on their own, wait for approval, or never run.',
    'Implement an approval gate in code: pause, save the run, resume with approve, edit or reject.',
    'Return the reviewer\u2019s decision to the model honestly and keep an audit log.',
    'Choose an approval threshold by measuring how many requests reviewers would see.',
  ],
  prerequisites: ['tool-calling', 'agent-loop'],
  related: ['planning', 'indirect-prompt-injection', 'least-privilege-tools', 'human-approval-actions', 'audit-logging', 'state-checkpoints', 'authorization-for-agents'],
  keyTerms: [
    { term: 'human in the loop', definition: 'A design where a person must approve, edit or reject certain actions before an agent can carry them out.' },
    { term: 'approval gate', definition: 'Code between the model and a tool that decides whether a requested call runs now, waits for a person, or is refused.' },
    { term: 'approval policy', definition: 'The rules a gate applies, such as "refunds up to ₹1,000 run on their own; larger ones need a person".' },
    { term: 'checkpoint', definition: 'The saved state of a paused run (messages, the pending call, the audit log), so it can be resumed later, on any server.' },
    { term: 'audit log', definition: 'A record of every action an agent took or was refused: what, with which arguments, who allowed it and why.' },
    { term: 'approval fatigue', definition: 'Reviewers who see too many requests start approving without reading, which defeats the gate.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'The agent pauses before issuing a refund and waits for a person to approve it.' },
      { type: 'p', text: 'A new support colleague can look up any order, but a large refund needs a supervisor\u2019s signature. Not because the colleague is careless, but because some mistakes are expensive and hard to undo. [[Human in the loop]] gives an agent the same rule.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Model asks for a tool', detail: 'issue_refund(AC-10433, ₹2,499)' },
          { label: 'Approval gate (code)', detail: 'auto · ask · deny' },
          { label: 'Pause and save', detail: 'the run waits' },
          { label: 'Person decides', detail: 'approve · edit · reject' },
          { label: 'Resume', detail: 'the decision goes back to the model' },
        ],
      },
      { type: 'p', text: 'The course example is an Acme refund agent with two tools: `get_order` (read-only) and `issue_refund` (moves money). Its [[approval policy]]: look-ups run on their own; refunds up to ₹1,000 run on their own; larger refunds wait for a person; any other tool is refused.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Orders and amounts are invented. The agent\u2019s replies come from the Mock LLM (simulated); the policy, the pause and the audit log are plain code, the same code you would write for a real agent.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Some actions cannot be undone.** Money sent, emails delivered, records deleted.',
          '**Models make mistakes and can be manipulated.** A misread order or an injected instruction ([Indirect Prompt Injection](#/lesson/indirect-prompt-injection)) should not be able to move money alone.',
          '**Accountability.** "Who approved this refund?" needs a name, not "the model decided".',
          '**Trust grows gradually.** Start with approval for everything risky, then raise the limits as the logs show the agent getting it right.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Rohan asks for his ₹2,499 helmet refund. The agent looks the order up and calls issue_refund for ₹2,499. The limit for automatic refunds is ₹1,000. What happens next?',
        checkId: 'helmet',
        options: [
          { text: 'The run pauses: nothing is refunded until a person decides', correct: true, explain: 'The gate in code stops the call above the limit. The look-up already ran on its own.' },
          { text: 'The refund is issued and a person is told afterwards', explain: 'That is notification, not approval: the money has already moved.' },
          { text: 'The model refuses to ask for the refund', explain: 'The model does not know the limit; the gate enforces it.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The [[approval gate]] is code.** Every tool call the model requests goes through a policy function before anything runs:' },
      {
        type: 'code',
        lang: 'js',
        code: `function refundPolicy(call, { autoLimit = 1000 } = {}) {
  if (call.name === 'get_order') return { decision: 'auto', reason: 'read-only' };
  if (call.name === 'issue_refund') {
    return call.arguments.amount <= autoLimit
      ? { decision: 'auto', reason: 'within the limit' }
      : { decision: 'ask', reason: 'above the limit: a person must approve' };
  }
  return { decision: 'deny', reason: call.name + ' is not allowed' };
}`,
        notes: [
          { line: 1, text: 'The policy sees the exact call and arguments, not the model\u2019s description of them.' },
          { line: 8, text: 'Default deny: a tool nobody thought about is refused, not allowed.' },
        ],
      },
      { type: 'p', text: 'A line in the system prompt such as "always ask before refunds over ₹1,000" is not a gate: the model can misjudge it, and an injected instruction can override it. Prompts can make the model *ask* nicely; only code can make it *wait*.' },
      { type: 'p', text: '**2. Pause and save a [[checkpoint]].** A person may answer in five minutes or tomorrow. The run is stopped and its state saved as plain JSON: the messages, the pending call and the reason, and the audit log so far. For Rohan\u2019s refund that is about a kilobyte (1,085 characters). Any server can load it later and resume; nothing waits in memory.' },
      { type: 'p', text: '**3. Resume with a decision.** The reviewer sees the exact call, `issue_refund({"order_id":"AC-10433","amount":2499,…})`, and chooses:' },
      {
        type: 'table',
        caption: 'Rohan\u2019s refund with each decision (from the engine).',
        head: ['Decision', 'What runs', 'Tool result sent to the model', 'The agent tells Rohan'],
        rows: [
          ['Approve', 'refund ₹2,499', 'refunded: true', '"Done: I\u2019ve refunded ₹2,499…"'],
          ['Edit to ₹1,000', 'refund ₹1,000', 'refunded, edited by reviewer', '"A colleague… approved a refund of ₹1,000…"'],
          ['Reject with a reason', 'nothing', 'rejected + the reason', '"I can\u2019t refund order AC-10433. A colleague reviewed it and said: …"'],
          ['No answer yet', 'nothing', '(still paused)', 'should say it is under review'],
        ],
      },
      { type: 'p', text: 'The decision goes back as the tool\u2019s result, so the model can tell the customer the truth. A rejected refund must never be reported as done; returning the reason lets the agent explain and suggest the next step.' },
      { type: 'p', text: '**4. The [[audit log]].** Every action records the tool, the arguments, the decision and who made it: `get_order: auto by policy`, then `issue_refund: approved by Priya (support lead)`. When something goes wrong, this is how you find out what happened and who allowed it.' },
      { type: 'p', text: '**Choosing the threshold.** One day\u2019s queue has 20 refund requests (invented amounts, ₹250 to ₹1,24,900):' },
      {
        type: 'table',
        caption: 'Approval load for one day\u2019s queue (from the engine).',
        head: ['Refunds that run on their own', 'Need a person', 'Refunded without review'],
        rows: [
          ['none (₹0)', '20 of 20', '₹0'],
          ['up to ₹1,000', '9 of 20', '₹6,648'],
          ['up to ₹5,000', '3 of 20', '₹18,946'],
        ],
      },
      { type: 'p', text: 'Approving everything gives reviewers 20 requests a day, and most are small: the recipe for [[approval fatigue]], where people click "approve" without reading. A ₹1,000 limit cuts the load to 9 while letting ₹6,648 through unreviewed; ₹5,000 leaves only the 3 large ones. There is no correct number: it is a business decision about risk versus reviewer time. Revisit it with the audit log.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real systems add more around the gate: notifications to the right reviewer, expiry (a request unanswered after a day is cancelled and the customer told), permissions (who may approve how much), and limits per customer or per day, so many small refunds cannot add up unnoticed. Agent frameworks often provide interrupt-and-resume with saved checkpoints; the ideas are the same as here. Later lessons cover authorization for agents and audit logging in depth.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a request and a limit, then choose what the reviewer does. Watch the pause, the decision going back to the model, and the audit log.' },
      { type: 'viz', id: 'approval' },
    ],
    code: [
      { type: 'p', text: 'The playground has the refund tools and orders (`ai.refund`), the policy (`ai.refundPolicy`), the pausable run (`ai.startRun`, `ai.advance`, `ai.resume`), a full run with a simulated reviewer (`ai.runApproval({ task, policy, reviewer })`) and `ai.approvalLoad(amounts, limit)`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'hl-pause',
            title: 'Pause, save, resume',
            description: 'Run until the gate stops it, save the state as JSON, resume later.',
            code: `const executors = ai.refund.createExecutors();
const policy = (call) => ai.refundPolicy(call, { autoLimit: 1000 });

let run = ai.startRun([{ role: 'user', content: ai.refund.tasks[1].text }]);
run = ai.advance(run, { policy, executors }).state;
console.log('status:', run.status, '| waiting on:', JSON.stringify(run.pending.call.arguments), '|', run.pending.reason);
console.log('refunds so far:', executors.refunds.length);

const saved = JSON.stringify(run);            // store it in a database
console.log('saved', saved.length, 'characters');

const loaded = JSON.parse(saved);             // …hours later, anywhere
run = ai.advance(ai.resume(loaded, { action: 'approve', by: 'Priya' }, executors), { policy, executors }).state;
console.log(run.messages.at(-1).content);
console.table(run.audit);
`,
          },
          {
            id: 'hl-load',
            title: 'Pick a threshold',
            description: 'How many of a day\u2019s refunds would a person have to review?',
            code: `for (const limit of [0, 500, 1000, 2500, 5000]) {
  const l = ai.approvalLoad(ai.refund.queue, limit);
  console.log('auto up to ₹' + limit, '→ reviews:', l.asks, '| refunded without review: ₹' + l.autoTotal);
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Safety', 'Speed and cost'],
        rows: [
          ['Fully automatic', 'Mistakes and attacks act immediately', 'Fastest, no reviewer time'],
          ['Approve everything risky', 'Strong, until fatigue sets in', 'Slow; customers wait'],
          ['Threshold + review above it', 'Large mistakes stopped; small ones pass', 'Balanced; tune with the logs'],
          ['Approve the plan, not each step', 'Reviews intent up front ([Planning](#/lesson/planning))', 'One review; steps can still drift'],
          ['Review afterwards (sampling)', 'Catches patterns, not individual damage', 'No waiting; only for reversible actions'],
        ],
      },
      { type: 'p', text: 'A useful rule of thumb: actions that are reversible and cheap can run on their own and be reviewed by sampling; actions that are irreversible, costly or visible to others need approval; actions the agent should never take are denied in code, not discouraged in the prompt.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**The rule only in the prompt.** "Ask before large refunds" is a request to the model, not a control.',
          '**Showing the reviewer the model\u2019s summary.** Show the exact call and arguments that will run; a summary can differ from the action.',
          '**Reporting a rejected action as done.** Send the rejection and reason back to the model, and check the final answer.',
          '**Keeping a paused run in memory.** A restart loses it; save a checkpoint.',
          '**Approving everything.** Reviewers stop reading; set thresholds and watch approval rates.',
          '**No default deny.** New tools should be refused until someone decides their policy.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'An approval gate is code between the model and the tool: auto, ask or deny, with deny as the default.',
          'Pausing means saving the run (about a kilobyte of JSON here) and resuming later with approve, edit or reject.',
          'The decision is the tool result: the agent must report what really happened, and every decision is audited.',
          'Thresholds set the reviewers\u2019 load: 20, 9 or 3 reviews a day for limits of ₹0, ₹1,000 or ₹5,000 on the example queue.',
          'Prompts can ask the model to be careful; only code can make it wait.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'hl-small',
      type: 'predict',
      difficulty: 'easy',
      title: 'A small refund',
      task: 'Meena\u2019s bell and mirror set (order AC-10412, ₹650) arrived broken. With automatic refunds up to ₹1,000, what happens to her refund?',
      expected: 'Whether a person is asked.',
      verify: async () => ((await run('small')).saved === null ? 'It runs on its own; the audit log records "auto"' : 'It waits for a person'),
      options: [
        { text: 'It runs on its own; the audit log records "auto"', correct: true, why: '₹650 is within the ₹1,000 limit.' },
        { text: 'It waits for a person', why: 'Only refunds above ₹1,000 wait.' },
        { text: 'It is refused', why: 'Refunds are allowed; only unknown tools are denied.' },
      ],
      hints: ['Compare ₹650 with the limit.'],
      solution: { explanation: 'It **runs on its own**. Small, common requests should not wait for a person; the audit log still records the action and the rule that allowed it.' },
    },
    {
      id: 'hl-load',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How many reviews?',
      task: 'Of the day\u2019s 20 refund requests, how many need a person when refunds up to ₹1,000 run on their own?',
      expected: 'A whole number of requests.',
      answer: 9,
      tolerance: 0,
      verify: () => approvalLoad(REFUND_QUEUE, 1000).asks,
      hints: ['Count the amounts above 1,000.'],
      solution: { explanation: '**9** (₹1,200, ₹2,499, ₹8,999, ₹1,499, ₹3,200, ₹12,500, ₹1,800, ₹2,100 and ₹1,24,900). The other 11 run on their own.' },
    },
    {
      id: 'hl-auto',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What runs unreviewed?',
      task: 'Raise the limit to ₹5,000. How many rupees of the day\u2019s refunds are paid with no person reviewing them?',
      expected: 'A total in rupees.',
      answer: 18946,
      tolerance: 0,
      verify: () => approvalLoad(REFUND_QUEUE, 5000).autoTotal,
      hints: ['Add every amount of ₹5,000 or less.'],
      solution: { explanation: '**₹18,946**, and only 3 reviews remain. Whether that is acceptable depends on how often small refunds are wrong or abused: the audit log is your evidence.' },
    },
    {
      id: 'hl-reject',
      type: 'predict',
      difficulty: 'medium',
      title: 'After a rejection',
      task: 'Priya rejects the ₹2,499 helmet refund with the reason "The warehouse has no record of this return yet". What should the agent receive?',
      expected: 'What goes back to the model.',
      verify: async () => {
        const r = await run('helmet', { action: 'reject', by: PRIYA, note: 'The warehouse has no record of this return yet.' });
        return r.refunds.length === 0 && /no record/.test(r.answer) ? 'A tool result saying the refund was rejected, with the reason' : 'A success result';
      },
      options: [
        { text: 'A tool result saying the refund was rejected, with the reason', correct: true, why: 'Then it can tell Rohan the truth and what happens next.' },
        { text: 'A success result, so the customer is not upset', why: 'The money has not moved; telling him it has is a lie that will come back as another ticket.' },
        { text: 'Nothing: the run simply ends', why: 'The customer would get no answer at all.' },
      ],
      hints: ['The decision replaces the tool\u2019s result.'],
      solution: { explanation: 'The rejection **is** the tool result. The agent replied "I\u2019m sorry, I can\u2019t refund order AC-10433. A colleague reviewed it and said: …", and no refund was recorded.' },
    },
    {
      id: 'hl-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Where does the rule live?',
      task: 'The team wants "refunds over ₹1,000 need a supervisor". Where should this rule be enforced?',
      expected: 'The place that actually enforces it.',
      options: [
        { text: 'In code that checks every issue_refund call before it runs, pausing those above ₹1,000', correct: true, why: 'Code sees the real arguments and cannot be talked out of the rule.' },
        { text: 'In the system prompt: "Never refund more than ₹1,000 without asking"', why: 'The model can misjudge or be manipulated; nothing stops the call.' },
        { text: 'In the tool description', why: 'Descriptions guide the model; they enforce nothing.' },
      ],
      hints: ['What happens if a web page tells the model to ignore its instructions?'],
      solution: { explanation: 'Put the gate in code. You may also mention the rule in the prompt so the model can warn the customer, but the code is what makes it true.' },
    },
    {
      id: 'hl-build',
      type: 'build',
      difficulty: 'hard',
      title: 'A three-level policy',
      task: 'Write `policy(call)` returning `{ decision, reason }`: `get_order` → "auto"; `issue_refund` up to ₹1,000 → "auto", up to ₹50,000 → "ask", above ₹50,000 → "deny"; any other tool → "deny". Then run the bike refund (₹1,24,900) with it.',
      expected: 'The ₹1,24,900 bike refund is refused without asking anyone, and the agent says it could not issue it.',
      starter: `function policy(call) {
  return { decision: 'auto', reason: 'everything allowed' }; // your code here
}

const r = ai.runApproval({ task: ai.refund.tasks[2].text, policy });
console.log(r.status, '|', r.answer);
console.log(r.audit);
`,
      checkCode: `if (typeof policy !== 'function') ai.check('defines policy()', false, 'Define policy(call).');
else {
  const d = (name, amount) => policy({ name, arguments: { amount } }).decision;
  ai.checkEqual('look-ups run on their own', d('get_order'), 'auto');
  ai.checkEqual('₹1,000 runs on its own', d('issue_refund', 1000), 'auto');
  ai.checkEqual('₹2,499 needs a person', d('issue_refund', 2499), 'ask');
  ai.checkEqual('₹50,000 needs a person', d('issue_refund', 50000), 'ask');
  ai.checkEqual('₹1,24,900 is refused', d('issue_refund', 124900), 'deny');
  ai.checkEqual('unknown tools are refused', d('delete_order'), 'deny');
  const r = ai.runApproval({ task: ai.refund.tasks[2].text, policy });
  ai.check('the bike refund is not paid', r.refunds.length === 0, 'A refund was issued.');
  ai.check('the agent says it could not refund', /couldn.t issue the refund/.test(r.answer || ''), 'Answer: ' + r.answer);
}`,
      hints: ['Check the tool name first; for issue_refund compare `call.arguments.amount` with the two limits.', 'End with a default deny.'],
      solution: {
        code: `function policy(call) {
  if (call.name === 'get_order') return { decision: 'auto', reason: 'read-only' };
  if (call.name === 'issue_refund') {
    const amount = call.arguments.amount;
    if (amount <= 1000) return { decision: 'auto', reason: 'small refund' };
    if (amount <= 50000) return { decision: 'ask', reason: 'needs a supervisor' };
    return { decision: 'deny', reason: 'over ₹50,000: only the finance team can refund this' };
  }
  return { decision: 'deny', reason: call.name + ' is not allowed' };
}

const r = ai.runApproval({ task: ai.refund.tasks[2].text, policy });
console.log(r.status, '|', r.answer);
console.log(r.audit);
`,
        explanation: 'Three levels cover most cases: routine actions run, risky ones wait, and some are never the agent\u2019s job. The denial goes back to the model as a blocked tool result, so it tells the customer it could not do it instead of pretending.',
      },
    },
    {
      id: 'hl-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The rejection that still pays',
      task: 'This `applyDecision` should run the paused call only when it is approved or edited. But a rejected refund is still paid: the executor runs before the decision is checked. Fix it.',
      expected: 'After a rejection no refund is recorded, and the result says rejected.',
      starter: `function applyDecision(pending, decision, executors) {
  const args = decision.action === 'edit' ? { ...pending.arguments, ...decision.arguments } : pending.arguments;
  const result = executors[pending.name](args);
  if (decision.action === 'reject') return { rejected: true, reason: decision.note };
  return result;
}

const executors = ai.refund.createExecutors();
const pending = { name: 'issue_refund', arguments: { order_id: 'AC-10433', amount: 2499, reason: 'item returned' } };
console.log(applyDecision(pending, { action: 'reject', note: 'No record of the return yet.' }, executors));
console.log('refunds:', executors.refunds);
`,
      checkCode: `const pending = { name: 'issue_refund', arguments: { order_id: 'AC-10433', amount: 2499, reason: 'item returned' } };
const ex1 = ai.refund.createExecutors();
const rej = applyDecision(pending, { action: 'reject', note: 'No record.' }, ex1);
ai.checkEqual('nothing is refunded after a rejection', ex1.refunds.length, 0);
ai.checkEqual('the result says rejected', rej && rej.rejected, true);
const ex2 = ai.refund.createExecutors();
applyDecision(pending, { action: 'approve' }, ex2);
ai.checkEqual('approve refunds the full amount', ex2.refunds.map((r) => r.amount), [2499]);
const ex3 = ai.refund.createExecutors();
applyDecision(pending, { action: 'edit', arguments: { amount: 1000 } }, ex3);
ai.checkEqual('edit refunds the edited amount', ex3.refunds.map((r) => r.amount), [1000]);`,
      hints: ['Decide first; act second.'],
      solution: {
        code: `function applyDecision(pending, decision, executors) {
  if (decision.action === 'reject') return { rejected: true, reason: decision.note };
  const args = decision.action === 'edit' ? { ...pending.arguments, ...decision.arguments } : pending.arguments;
  return executors[pending.name](args);
}

const executors = ai.refund.createExecutors();
const pending = { name: 'issue_refund', arguments: { order_id: 'AC-10433', amount: 2499, reason: 'item returned' } };
console.log(applyDecision(pending, { action: 'reject', note: 'No record of the return yet.' }, executors));
console.log('refunds:', executors.refunds);
`,
        explanation: 'The bug made the gate decorative: money moved, then the code reported a rejection. Check the decision before any side effect, and test the reject path as carefully as the approve path.',
      },
    },
  ],

  quiz: [
    {
      question: 'Where must an approval rule be enforced?',
      options: [
        { text: 'In code that checks each tool call before it runs', correct: true, explain: 'Only code can make the agent wait; prompts can only ask.' },
        { text: 'In the system prompt', explain: 'The model can misjudge or be manipulated into ignoring it.' },
        { text: 'In the tool\u2019s description', explain: 'Descriptions inform the model; they do not stop anything.' },
      ],
    },
    {
      question: 'Why save the paused run as a checkpoint?',
      options: [
        { text: 'A person may answer much later, after the server restarts or on another machine', correct: true, explain: 'Plain JSON can be stored and resumed anywhere.' },
        { text: 'To make the model faster', explain: 'It does not change model speed.' },
        { text: 'Because models need checkpoints to call tools', explain: 'It is for waiting on people, not for tool calls.' },
      ],
    },
    {
      question: 'What should the reviewer be shown?',
      options: [
        { text: 'The exact call and arguments that will run, plus the reason it needs approval', correct: true, explain: 'They approve the action, not a description of it.' },
        { text: 'The model\u2019s friendly summary of what it wants to do', explain: 'A summary can differ from the real call.' },
        { text: 'Only the customer\u2019s message', explain: 'The reviewer needs to see what the agent will actually do.' },
      ],
    },
    {
      question: 'With no automatic refunds, reviewers see all 20 requests a day, mostly small. What is the risk?',
      options: [
        { text: 'Approval fatigue: people start approving without reading, so the gate stops protecting anything', correct: true, explain: 'A threshold keeps reviews for the cases that matter (9 at ₹1,000, 3 at ₹5,000).' },
        { text: 'The agent will refuse to work', explain: 'It simply waits more often.' },
        { text: 'None: more approvals are always safer', explain: 'Only if every approval is read carefully, which does not last.' },
      ],
    },
  ],

  checks: [
    {
      id: 'policy',
      compute: () => [refundPolicy({ name: 'get_order', arguments: {} }).decision, refundPolicy({ name: 'issue_refund', arguments: { amount: 650 } }).decision, refundPolicy({ name: 'issue_refund', arguments: { amount: 2499 } }).decision, refundPolicy({ name: 'delete_order', arguments: {} }).decision],
      expected: ['auto', 'auto', 'ask', 'deny'],
    },
    {
      id: 'helmet',
      compute: async () => {
        const w = await run('helmet');
        const a = await run('helmet', { action: 'approve', by: PRIYA });
        return [w.state.status, w.state.calls, w.refunds.length, w.saved, w.state.pending.call.arguments.amount, a.refunds.map((x) => x.amount), a.state.audit.map((x) => x.decision), a.state.audit.at(-1).by];
      },
      expected: ['paused', 2, 0, 1085, 2499, [2499], ['auto', 'approved'], PRIYA],
    },
    {
      id: 'decisions',
      compute: async () => {
        const e = await run('helmet', { action: 'edit', by: PRIYA, arguments: { amount: 1000 } });
        const r = await run('helmet', { action: 'reject', by: PRIYA, note: 'The warehouse has no record of this return yet.' });
        return [e.refunds.map((x) => x.amount), /approved a refund of ₹1,000/.test(e.answer), r.refunds.length, r.answer.startsWith('I\u2019m sorry, I can\u2019t refund order AC-10433. A colleague reviewed it and said:')];
      },
      expected: [[1000], true, 0, true],
    },
    { id: 'small', compute: async () => { const s = await run('small'); return [s.state.status, s.refunds.map((x) => x.amount), s.saved]; }, expected: ['done', [650], null] },
    {
      id: 'load',
      compute: () => [REFUND_QUEUE.length, Math.min(...REFUND_QUEUE), Math.max(...REFUND_QUEUE), ...[0, 1000, 5000].flatMap((l) => [approvalLoad(REFUND_QUEUE, l).asks, approvalLoad(REFUND_QUEUE, l).autoTotal])],
      expected: [20, 250, 124900, 20, 0, 9, 6648, 3, 18946],
    },
  ],
};
