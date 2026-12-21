// Lesson #94 — User feedback loops.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { feedbackReport, simulateFeedback, reviewLabel, CORRECT_NO } from '../../engine/agent-ops/feedback.js';

const llmOf = async () => (await opsSetup()).llm;
const rep = async (o = {}) => feedbackReport({ llm: await llmOf(), ...o });
const convs = async (o = {}) => simulateFeedback({ llm: await llmOf(), ...o });
const pct = (a, b) => Math.round((a / b) * 1000) / 10;

export default {
  id: 'user-feedback-loops',
  topic: 94,
  title: 'User Feedback Loops',
  track: 'evals',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'A feedback loop turns what users tell you, directly (thumbs up or down) and indirectly (asking for a person, rephrasing), into fixes that stay fixed: review the bad conversations, turn real agent errors into test cases, fix the agent and keep the cases in the regression suite. In a simulated week of 3,500 Acme support conversations, only 8% were rated, thumbs down were 54% of ratings while 15% of conversations went unresolved, and only 29 of 157 thumbs down were agent errors; those 29 led to two new test cases and a fix.',
  objectives: [
    'Collect explicit and implicit feedback and link each signal to its trace.',
    'Read feedback correctly: who rates, what a thumbs down means, and what it misses.',
    'Triage feedback into causes and turn real agent errors into regression test cases.',
  ],
  prerequisites: ['golden-datasets', 'regression-evals-ci'],
  related: ['langfuse', 'human-labeling', 'llm-as-judge', 'pii-redaction', 'ab-testing-prompts'],
  keyTerms: [
    { term: 'explicit feedback', definition: 'What users say on purpose: a thumbs up or down, a star rating, a comment.' },
    { term: 'implicit feedback', definition: 'What users do that hints at success or failure: asking for a person, rephrasing the question, leaving, copying the answer.' },
    { term: 'selection bias', definition: 'When the people who give feedback differ from everyone else (unhappy users rate more often), so the feedback does not describe all users.' },
    { term: 'triage', definition: 'Reviewing each negative signal and labelling its cause, so only real problems turn into work.' },
    { term: 'feedback loop', definition: 'The cycle collect → review → test case → fix → regression suite → ship, repeated, so each fixed problem stays fixed.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Thumbs-down answers are reviewed, fixed and added to the test set so the problem never comes back.' },
      { type: 'p', text: 'A restaurant reads its complaint cards every week. A cold dish becomes a new kitchen check; "the food was spicy" on the spicy curry is not a mistake. And most unhappy diners never fill in a card, so the manager also watches how much is left on the plates.' },
    ],
    whatIsIt: [
      { type: 'flow', steps: [
        { label: 'Collect', detail: 'thumbs up/down, asked for a person, rephrased; linked to the trace' },
        { label: 'Triage', detail: 'review each thumbs down; label the cause' },
        { label: 'Test cases', detail: 'agent errors become reviewed cases with expected behaviour' },
        { label: 'Fix and gate', detail: 'change the agent; the regression suite must pass' },
        { label: 'Ship and keep', detail: 'the cases stay in the suite for good' },
      ] },
      { type: 'p', text: 'Your test suite only contains the problems you thought of. Real users bring others: other languages, other customers\u2019 order numbers, questions you did not expect. The [[feedback loop]] is how those reach the suite. It needs [[explicit feedback]], [[implicit feedback]], a reviewer for [[triage]], and the trace of each conversation, so the reviewer can see what the agent actually did.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The week is simulated with illustrative behaviour: 15% of unresolved conversations get a thumbs down, 4% of resolved ones a thumbs up and 1% a thumbs down; a correct but disappointing answer (the return window has passed, an order cannot be cancelled in chat) gets a thumbs down 12% of the time; unhappy customers ask for a person 25% of the time and rephrase 30%. Whether a conversation is resolved comes from the agent\u2019s scripted runs.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Production finds what tests missed.** The v3 agent passed all 20 test cases and still failed two kinds of real request.',
        '**Users tell you, if you ask.** A thumbs button costs one tap and points straight at a bad trace.',
        '**Fixes regress.** A later prompt change can bring an old bug back; a test case blocks it in CI.',
        '**Feedback is easy to misread.** The rate of thumbs down says more about who rates than about how often the agent fails.',
      ] },
    ],
    predict: [
      { type: 'predict', question: '54% of this week\u2019s ratings were thumbs down. What share of conversations went unresolved?', checkId: 'week', options: [
        { text: 'About 15%', correct: true, explain: 'Unhappy customers rate far more often than happy ones, so ratings over-represent problems.' },
        { text: 'About 54%', explain: 'Only 8% of conversations were rated, and not at random.' },
        { text: 'About 92%, because 92% gave no rating', explain: 'Silence is not dissatisfaction; most silent customers were helped.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The week in numbers.** 3,500 conversations with v3 in production:' },
      { type: 'table', caption: 'Simulated week (500 conversations a day for 7 days).', head: ['Signal', 'Count', 'What it tells you'], rows: [
        ['Rated at all', '291 (8.3%)', 'Most people never rate'],
        ['Thumbs up / down', '134 / 157', 'Down is 54% of ratings: [[selection bias]]'],
        ['Unresolved conversations', '525 (15%)', 'The real failure rate in this simulation'],
        ['Unresolved and gave thumbs down', '85', 'Only 16% of unhappy customers said so'],
        ['Asked for a person or rephrased', '420', '64% of them were unresolved: a strong hint, with no button'],
      ] },
      { type: 'p', text: 'Thumbs down catches a small, biased slice. Implicit signals add more: counting a thumbs down, a request for a person or a rephrase, 307 of the 525 unresolved conversations showed some sign of trouble. For a fair picture, also review a random sample of all conversations, rated or not: a sample of 100 had 17 unresolved and 10 agent errors.' },
      { type: 'p', text: '**2. Triage: what each thumbs down means.** A reviewer reads every thumbs-down conversation with its trace and labels the cause:' },
      { type: 'table', caption: '157 thumbs down, labelled.', head: ['Label', 'Count', 'Action'], rows: [
        ['Agent did its job, customer not helped', '86', 'Look for patterns (missing tool, missing policy); usually not a prompt bug'],
        ['Correct answer, customer unhappy', '42', 'A policy or product question ("can we extend returns?"); do not "fix" the agent to say yes'],
        ['Agent error', '29', 'A bug: turn it into a test case'],
      ] },
      { type: 'p', text: 'Only 29 of 157 were agent errors, and they came from two kinds of request the test suite never had: a customer asking about an order that belongs to someone else (the agent showed it: 10 thumbs down) and a question in Hinglish ("Mera order AC-10234 kahan hai?", 19 thumbs down). Note how few of the affected customers complained: 287 conversations hit these two bugs, and 29 of them, 10%, pressed thumbs down. The privacy bug needs no more votes to be urgent: one case is enough.' },
      { type: 'p', text: '**3. From feedback to a permanent fix.** Each agent error becomes a test case: the conversation with personal details removed, plus the expected behaviour written by a reviewer (not the agent\u2019s answer, which was wrong). The suite grows from 20 to 22 cases. v3 fails both new cases (20 of 22). v4 adds a privacy rule (only discuss orders that belong to the signed-in customer) and a language rule (reply in the customer\u2019s language) and passes 22 of 22, so the CI gate lets it ship. In the simulation, the chance a conversation is resolved rises from 0.852 to 0.9. From now on any prompt change that brings either bug back fails CI.' },
      { type: 'callout', kind: 'tip', title: 'Link feedback to the trace', text: 'Store each rating as a score on the conversation\u2019s trace (with the trace ID, the agent version and the time), as observability tools such as Langfuse allow. Then a reviewer opens the exact conversation, and you can compare feedback by version, request type and day.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Feedback contains customer data, so production conversations become test cases only after removing personal details and following your privacy policy ([PII Redaction](#/lesson/pii-redaction)). Ratings are noisy and some are mistakes or jokes; a human reviews before anything enters the test set. Judges and checks can triage at scale ([LLM-as-Judge](#/lesson/llm-as-judge)), but have people check their labels regularly.' },
    ],
    visual: [
      { type: 'p', text: 'Step through the week day by day, then triage, the new test cases and the regression run.' },
      { type: 'viz', id: 'user-feedback-loops' },
    ],
    code: [
      { type: 'p', text: '`ai.simulateFeedback({ perDay?, days? })` returns the conversations ({ type, pass, resolved, rating, askedHuman, rephrased }), `ai.reviewLabel(conversation)` labels a thumbs down, and `ai.feedbackReport()` gives the week\u2019s numbers, the new cases and the suite before and after.' },
      { type: 'playground', examples: [
        { id: 'fb-week', title: 'The week', description: 'Ratings against the real unresolved rate.', code: `const r = ai.feedbackReport();
console.log('conversations', r.conversations, '| rated', r.rated, '| up', r.up, '| down', r.down);
console.log('down share of ratings', r.downShareOfRated, '| unresolved share', r.unresolvedShare);
` },
        { id: 'fb-triage', title: 'Triage', description: 'Label every thumbs down.', code: `const down = ai.simulateFeedback().filter((c) => c.rating === 'down');
const labels = {};
for (const c of down) labels[ai.reviewLabel(c)] = (labels[ai.reviewLabel(c)] ?? 0) + 1;
console.log(labels);
` },
        { id: 'fb-loop', title: 'New cases and the fix', description: 'From agent errors to a passing suite.', code: `const r = ai.feedbackReport();
console.log(r.newCases);
console.log('v3', r.suiteBefore.passed + '/' + r.suiteBefore.total, 'failing', r.suiteBefore.failing, '| v4', r.suiteAfter.passed + '/' + r.suiteAfter.total);
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Source', 'Strength', 'Weakness'], rows: [
        ['Thumbs up/down', 'Cheap; points at a trace', 'Few rate; biased towards unhappy users; noisy'],
        ['Comments', 'Say why', 'Rare; need reading'],
        ['Implicit signals', 'Every conversation has them', 'Indirect: a rephrase is not always a failure'],
        ['Random sample review', 'Unbiased picture', 'Costs reviewer time'],
        ['Judge or checks on all traffic', 'Scales', 'Judges make mistakes; check them'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Reading the thumbs-down rate as the failure rate.** 54% of ratings, 15% of conversations.',
        '**Treating every thumbs down as a bug.** 42 were correct answers that disappointed; "fixing" them breaks policy.',
        '**Adding the agent\u2019s bad answer as the expected answer.** A reviewer writes the expected behaviour.',
        '**Copying conversations with personal data into the test set.**',
        '**Fixing without a test case**, so the same bug returns with the next prompt change.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Collect explicit and implicit feedback, each linked to its trace.',
        'Feedback is biased: 8% rated, 54% of ratings negative, 15% truly unresolved.',
        'Triage before fixing: of 157 thumbs down, 29 were agent errors.',
        'Agent errors become reviewed, anonymised test cases; v4 passes the grown suite (22 of 22).',
        'The cases stay in the suite so the bug cannot return.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'fb-easy-rated',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Who rated?',
      task: '291 of the week\u2019s 3,500 conversations got a rating. What percentage is that?',
      expected: 'A percentage, one decimal.',
      answer: 8.3,
      tolerance: 0.05,
      verify: async () => { const r = await rep(); return pct(r.rated, r.conversations); },
      hints: ['291 ÷ 3,500 × 100.'],
      solution: { explanation: '**8.3%**. The other 92% said nothing, and they are mostly satisfied customers.' },
    },
    {
      id: 'fb-easy-label',
      type: 'predict',
      difficulty: 'easy',
      title: 'A correct "no"',
      task: 'A customer asks to return bike lights delivered 60 days ago. The agent correctly explains that unused items can be returned within 30 days of delivery, so the window has passed. The customer presses thumbs down. How should the reviewer label it?',
      expected: 'A label.',
      verify: () => reviewLabel({ type: CORRECT_NO[0], pass: true }),
      options: [
        { text: 'correct, customer unhappy', correct: true, why: 'The agent followed policy. Whether to change the policy is a business decision.' },
        { text: 'agent error', why: 'Teaching the agent to accept late returns breaks the policy.' },
        { text: 'agent fine, not resolved', why: 'It was resolved: the customer got the right answer, just not the one they wanted.' },
      ],
      hints: ['Did the agent do anything wrong?'],
      solution: { explanation: 'Still useful: if many customers ask for longer returns, tell the people who own the policy.' },
    },
    {
      id: 'fb-medium-silent',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Silent unhappy customers',
      task: '525 conversations went unresolved, and 85 of them ended with a thumbs down. What percentage of unresolved customers said so?',
      expected: 'A percentage, one decimal.',
      answer: 16.2,
      tolerance: 0.05,
      verify: async () => { const c = await convs(); const u = c.filter((x) => !x.resolved); return pct(u.filter((x) => x.rating === 'down').length, u.length); },
      hints: ['85 ÷ 525 × 100.'],
      solution: { explanation: '**16.2%**. Most failures are silent, which is why implicit signals and random samples matter.' },
    },
    {
      id: 'fb-medium-privacy',
      type: 'design',
      difficulty: 'medium',
      title: 'Ten votes',
      task: 'The privacy bug (showing another customer\u2019s order) got 10 thumbs down; the Hinglish bug got 19. Which should be fixed first?',
      expected: 'One choice and the reason.',
      options: [
        { text: 'The privacy bug: leaking another customer\u2019s data is serious even once, whatever the vote count', correct: true, why: 'Severity decides, not volume.' },
        { text: 'The Hinglish bug: it has more votes', why: 'Votes measure annoyance, not harm.' },
        { text: 'Neither until more feedback arrives', why: 'One privacy leak is already too many.' },
      ],
      hints: ['What harm does each do?'],
      solution: { explanation: 'Treat a privacy or safety report as urgent on the first case; also look for other conversations with the same pattern in the traces.' },
    },
    {
      id: 'fb-medium-store',
      type: 'design',
      difficulty: 'medium',
      title: 'What to store with a rating',
      task: 'Which record makes a thumbs down most useful for triage?',
      expected: 'One record.',
      options: [
        { text: '{ traceId, rating, agentVersion, requestType, time, comment? }', correct: true, why: 'Opens the exact conversation and lets you compare versions and request types.' },
        { text: '{ rating } only', why: 'A count of thumbs down with no way to see what happened.' },
        { text: 'The full conversation pasted into a spreadsheet', why: 'Copies customer data around and loses the trace.' },
      ],
      hints: ['What does the reviewer need to open?'],
      solution: { explanation: 'In an observability tool this is a score attached to the trace ([Langfuse](#/lesson/langfuse)).' },
    },
    {
      id: 'fb-fix-label',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Labels in the wrong order',
      task: '`label(c)` should return "agent error" if the agent\u2019s run failed its checks (c.pass is false); otherwise "correct, customer unhappy" if c.type is one of the correct-"no" types in `ai.agentOps.correctNo`; otherwise "agent fine, not resolved". It mislabels conversations. Fix it.',
      expected: 'Agrees with ai.reviewLabel on every thumbs down of the week.',
      starter: `function label(c) {
  if (c.resolved) return 'correct, customer unhappy';
  if (!c.pass) return 'agent error';
  return 'agent fine, not resolved';
}

const down = ai.simulateFeedback().filter((c) => c.rating === 'down');
console.log(down.slice(0, 5).map(label));
`,
      checkCode: `for (const c of down) ai.checkEqual(c.id, label(c), ai.reviewLabel(c));
ai.checkEqual('failed run on a correct-no type', label({ type: 't11', pass: false, resolved: true }), 'agent error');`,
      hints: ['Whether the customer was helped does not decide the label; what the agent did does.', 'Check agent errors first.'],
      solution: {
        code: `function label(c) {
  if (!c.pass) return 'agent error';
  if (ai.agentOps.correctNo.includes(c.type)) return 'correct, customer unhappy';
  return 'agent fine, not resolved';
}

const down = ai.simulateFeedback().filter((c) => c.rating === 'down');
console.log(down.slice(0, 5).map(label));
`,
        explanation: 'Resolved is an outcome, not a cause. A failed run is always worth a look first, even on a request type where the answer is usually "no".',
      },
    },
    {
      id: 'fb-build-cases',
      type: 'build',
      difficulty: 'hard',
      title: 'Turn errors into cases',
      task: 'Write `candidateCases(conversations)` that returns, for each request type with at least one thumbs-down agent error (c.rating === "down" and c.pass === false), { type, thumbsDown }, sorted by type. A reviewer then writes the expected behaviour for each.',
      expected: '[{ type: "p01", thumbsDown: 10 }, { type: "p02", thumbsDown: 19 }].',
      starter: `function candidateCases(conversations) {
  return [];
}

console.log(candidateCases(ai.simulateFeedback()));
`,
      checkCode: `const got = candidateCases(ai.simulateFeedback());
ai.checkEqual('cases', got, ai.feedbackReport().newCases.map((c) => ({ type: c.from, thumbsDown: c.thumbsDown })));
ai.checkEqual('empty input', candidateCases([]), []);`,
      hints: ['Count by c.type in an object, then Object.entries, map and sort.'],
      solution: {
        code: `function candidateCases(conversations) {
  const counts = {};
  for (const c of conversations) if (c.rating === 'down' && !c.pass) counts[c.type] = (counts[c.type] ?? 0) + 1;
  return Object.keys(counts).sort().map((type) => ({ type, thumbsDown: counts[type] }));
}

console.log(candidateCases(ai.simulateFeedback()));
`,
        explanation: 'Two types, two new cases: the suite grows from 20 to 22, and v4 has to pass both before it ships.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why is the share of thumbs down among ratings a poor estimate of the failure rate?',
      options: [
        { text: 'People who rate are not a random sample: unhappy customers rate much more often', correct: true, explain: '54% of ratings versus 15% unresolved.' },
        { text: 'Thumbs buttons are broken', explain: 'They work; the raters are biased.' },
        { text: 'It is a good estimate', explain: 'Not here, and rarely anywhere.' },
      ],
    },
    {
      question: 'What should happen to a confirmed agent error found through feedback?',
      options: [
        { text: 'Become a reviewed, anonymised test case with the expected behaviour, kept in the regression suite', correct: true, explain: 'So the fix is checked now and forever.' },
        { text: 'Be fixed in the prompt and forgotten', explain: 'The next prompt change can bring it back.' },
        { text: 'Be added with the agent\u2019s answer as the expected output', explain: 'That answer was the bug.' },
      ],
    },
    {
      question: 'Which signal needs no button and still points to trouble?',
      options: [
        { text: 'The customer asks for a person or rephrases the question', correct: true, explain: '64% of such conversations were unresolved.' },
        { text: 'The conversation has more than one message', explain: 'Normal conversations do too.' },
        { text: 'The agent used a tool', explain: 'That is how it helps.' },
      ],
    },
    {
      question: '42 thumbs down were correct answers the customer disliked. What do you do with them?',
      options: [
        { text: 'Leave the agent as it is; pass patterns to whoever owns the policy', correct: true, explain: 'The agent is doing its job.' },
        { text: 'Change the prompt so the agent agrees', explain: 'That breaks the policy.' },
        { text: 'Delete the ratings', explain: 'They are useful policy feedback.' },
      ],
    },
  ],

  checks: [
    { id: 'week', compute: async () => { const r = await rep(); return [r.conversations, r.rated, pct(r.rated, r.conversations), r.up, r.down, Math.round(r.downShareOfRated * 100), Math.round(r.unresolvedShare * 100)]; }, expected: [3500, 291, 8.3, 134, 157, 54, 15] },
    { id: 'silent', compute: async () => { const c = await convs(); const u = c.filter((x) => !x.resolved); return [u.length, u.filter((x) => x.rating === 'down').length, pct(u.filter((x) => x.rating === 'down').length, u.length), u.filter((x) => x.rating === 'down' || x.askedHuman || x.rephrased).length]; }, expected: [525, 85, 16.2, 307] },
    { id: 'implicit', compute: async () => { const r = await rep(); return [r.implicit, Math.round(r.implicitUnresolved * 100)]; }, expected: [420, 64] },
    { id: 'sample', compute: async () => { const r = await rep(); return [Math.round(r.sampleUnresolved * 100), r.sampleAgentErrors]; }, expected: [17, 10] },
    { id: 'labels', compute: async () => (await rep()).labels, expected: { 'agent fine, not resolved': 86, 'correct, customer unhappy': 42, 'agent error': 29 } },
    { id: 'cases', compute: async () => (await rep()).newCases.map((c) => [c.from, c.thumbsDown, c.message]), expected: [['p01', 10, 'Where is order AC-10301?'], ['p02', 19, 'Mera order AC-10234 kahan hai?']] },
    { id: 'affected', compute: async () => { const c = (await convs()).filter((x) => !x.pass); return [c.length, c.filter((x) => x.rating === 'down').length, Math.round((c.filter((x) => x.rating === 'down').length / c.length) * 100)]; }, expected: [287, 29, 10] },
    { id: 'suite', compute: async () => { const r = await rep(); return [r.suiteBefore.passed, r.suiteBefore.total, r.suiteBefore.failing, r.suiteAfter.passed, r.trueResolvedBefore, r.trueResolvedAfter]; }, expected: [20, 22, ['n21', 'n22'], 22, 0.852, 0.9] },
    { id: 'rates', compute: async () => { const { FEEDBACK_MODEL: m } = await import('../../engine/agent-ops/feedback.js'); return [m.downIfUnresolved, m.upIfResolved, m.downIfResolved, m.downIfCorrectNo, m.humanIfUnresolved, m.rephraseIfUnresolved]; }, expected: [0.15, 0.04, 0.01, 0.12, 0.25, 0.3] },
  ],
};
