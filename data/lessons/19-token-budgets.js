// Lesson #111 — Token Budgets.

import { budgetDay, perRequestCaps, outputNeeds, userBudgets, concurrentSpend, agentLoop } from '../../engine/production/budgets.js';
import { callCost } from '../../engine/production/models.js';

const pct = (x) => Math.round(x * 1000) / 10;
const d2 = (x) => Math.round(x * 100) / 100;

export default {
  id: 'token-budgets',
  topic: 111,
  title: 'Token Budgets',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'Every request costs tokens, and without limits a few accidents decide the bill: an answer that repeats itself until it is cut off, a customer who pastes a whole manual, a script that calls your assistant thousands of times, an agent stuck in a loop. Token budgets cap each request, each user and each task. This lesson measures them on a simulated day of 23,000 requests: max_tokens set from the real need cut no honest answer, an input cap removed most of the costliest 1%, a daily budget of 150,000 tokens per user stopped a script without touching any of 2,996 real customers, and reserving tokens before a call stopped concurrent requests from overspending.',
  objectives: [
    'Set per-request input and output caps from measured needs, and say what each cap protects against.',
    'Size per-user daily budgets so they stop abuse without blocking normal users, and choose between refusing and downgrading.',
    'Enforce a shared budget correctly under concurrency with reservations, and cap agent loops per task.',
  ],
  prerequisites: ['token-pricing', 'cost-per-request'],
  related: ['context-window-management', 'provider-rate-limits', 'stop-conditions', 'multi-tenant-design', 'cost-optimization'],
  keyTerms: [
    { term: 'token budget', definition: 'A limit on how many tokens something may use: one request, one user per day, one agent task, one tenant per month.' },
    { term: 'max_tokens', definition: 'The request parameter that caps how many tokens the model may generate. When it is reached the answer is cut off (the stop reason says so).' },
    { term: 'reservation', definition: 'Setting aside the most a call could use (input + max_tokens) from a budget before the call, and returning what was not used afterwards.' },
    { term: 'runaway generation', definition: 'An answer that keeps going, often repeating itself, until it hits the output cap.' },
    { term: 'soft limit', definition: 'A threshold that changes behaviour (a cheaper model, shorter answers, a warning) before the hard limit refuses requests.' },
  ],
  checked: [
    { subject: 'Claude API rate and spend limits: OTPM counts only generated tokens ("Setting a higher max_tokens value has no rate limit downside"); monthly spend caps (429, error_code enforced_spend_limit_reached, no retry-after); your own spend limit returns 400 invalid_request_error; workspace spend and rate limits', version: 'platform.claude.com/docs/en/api/rate-limits', date: '2026-12-21', source: 'platform.claude.com/docs/en/api/rate-limits.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Cap each request (e.g. 4,000 input / 800 output tokens) and each user per day.' },
      { type: 'p', text: 'A family phone plan: each phone has a data cap, the family has a monthly allowance, and the phone warns at 80% instead of failing at 100%. Nobody expects one teenager\u2019s video binge to use up the whole family\u2019s data, and the plan makes sure it cannot.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[token budget]] limits usage at some level. Four are common:' },
      { type: 'list', items: [
        '**Per request, output**: [[max_tokens]]. The model stops there, so no single answer can cost more than its prompt plus max_tokens.',
        '**Per request, input**: refuse or trim prompts over a size (pasted documents, histories that grew too long).',
        '**Per user (or tenant) per day or month**: count tokens used and refuse, warn or downgrade past a limit.',
        '**Per task**: an agent run may use at most so many tokens, however many steps that is.',
      ] },
      { type: 'p', text: 'Providers have budgets of their own at the organization level. The Claude API documents monthly spend caps (past one, requests return 429 with error code enforced_spend_limit_reached and no retry-after) and spend limits you set yourself (requests then return 400). Those protect your account; they cannot tell one of your customers from another. Budgets inside your app can.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulated day: 20,000 support requests from 2,996 customers, plus 3,000 requests from one script between 02:00 and 04:00. In 88 requests the answer runs away (it would go on for 8,000 tokens); in 194 the customer pastes a long document (12,000 to 60,000 tokens). Prices are the illustrative large-model prices.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Costs are lopsided.** With no caps, the costliest 1% of requests is 17.8% of the day\u2019s $52.22 bill; one request costs $0.092.',
        '**Accidents are not rare at scale.** 88 runaway answers and 194 pasted documents in one day of this traffic.',
        '**Abuse is cheap to start.** One script cost $3.09 in two hours, 6.2% of the day; a real one can run all month.',
        '**Agents multiply everything.** A looping agent re-sends its growing context every step (below).',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'Normal answers here need at most 700 tokens (p99: 660). What does setting max_tokens to 800 do to the day\u2019s honest answers?', checkId: 'cap-800', options: [
        { text: 'Cuts none of them; it only stops the 88 runaways', correct: true, explain: 'Every truncated answer at 800 is a runaway. The bill drops from $52.22 to $49.68.' },
        { text: 'Cuts the longest 5%', explain: 'p95 is 480 tokens, well under 800.' },
        { text: 'Lowers the cost of every request', explain: 'A cap only matters for answers that would be longer than it.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**Per-request caps.** Set max_tokens from what answers need, with a margin, not from what you hope they need: here p50 is 111 tokens, p95 480, p99 660, the longest honest answer 700. A cap of 512 would have cut 967 honest answers in the middle of a sentence; 800 cuts none and stops every runaway at 800 instead of 8,000 tokens.' },
      { type: 'table', caption: 'One simulated day, 23,000 requests, illustrative large-model prices.', head: ['Caps', 'Cost', 'Honest answers cut', 'Requests trimmed or refused', 'Costliest 1% share'], rows: [
        ['None', '$52.22', '0', '0', '17.8%'],
        ['max_tokens 800', '$49.68', '0', '0', '15.2%'],
        ['max_tokens 512', '$49.21', '967', '0', '15.3%'],
        ['800 + input trimmed to 8,000', '$44.03', '0', '194 trimmed', '4.4%'],
        ['800 + input over 8,000 refused', '$42.34', '0', '194 refused', '3.4%'],
      ] },
      { type: 'p', text: 'The input cap does more for the bill than the output cap here, because pasted documents are input. Whether to trim or refuse is a product decision: trimming silently drops part of what the customer sent, refusing tells them. Either way, say so in the reply ([Context Window Management](#/lesson/context-window-management) covers what to keep).' },
      { type: 'p', text: '**Per-user daily budgets.** Count each user\u2019s input and output tokens since midnight. The budget must sit above what honest heavy users need: here the 99th-percentile customer used 65,013 tokens in the day.' },
      { type: 'table', caption: 'A hard daily budget per user (refuse once reached), max_tokens 800.', head: ['Budget per user per day', 'Real customers blocked', 'Script requests served (of 3,000)', 'Day\u2019s cost'], rows: [
        ['None', '0', '3,000', '$49.68'],
        ['30,000 tokens', '166', '42', '$39.99'],
        ['60,000 tokens', '53', '85', '$44.88'],
        ['150,000 tokens', '0', '214', '$46.81'],
      ] },
      { type: 'p', text: 'At 150,000 tokens no real customer was refused and the script was stopped after 214 requests. A [[soft limit]] variant switches users to the small model after 80% of the budget: at 150,000 it downgraded 47 requests (all the script\u2019s, before it was refused) and saved a little more ($46.77).' },
      { type: 'worked', title: 'Eight requests arrive together; 5,000 tokens are left in the budget', checkId: 'concurrent', steps: [
        { text: 'Each request: 900 input tokens, max_tokens 800, will actually use 300 output tokens', value: '1,200 tokens each' },
        { text: '"Check only": each sees tokens left before any has finished, so all 8 run', value: '9,600 tokens spent' },
        { text: 'Overspend', value: '4,600 tokens' },
        { text: '[[reservation]]: each reserves 900 + 800 = 1,700 first; only 2 fit', value: '2,400 spent, 2,600 left' },
      ], result: 'Checking "is anything left?" before a call is not a budget when calls overlap. Reserve the worst case, then give back what was not used.' },
      { type: 'p', text: '**Per-task budgets for agents.** A looping agent (it keeps calling the same tool and never finishes) sends its whole growing context each step: 1,400 tokens at the first step, 570 more each step after. Stopped only by a 50-step limit it uses 774,250 tokens ($0.79). A 30,000-token task budget stops it after 8 steps (28,120 tokens, $0.03). [Stop Conditions](#/lesson/stop-conditions) introduced token limits for one run; a budget per task and per user also limits how many such runs one user can start.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Budgets need the real token counts from each response\u2019s usage field, not estimates, and somewhere fast to keep them (a counter per user per day). Tell users what is left and what happens at the limit; a surprise refusal looks like an outage. Provider limits interact with yours: on the Claude API, output-token rate limits count only generated tokens and the docs say a higher max_tokens "has no rate limit downside", so max_tokens can be set for safety without costing throughput there; check your provider\u2019s rules.' },
    ],
    visual: [
      { type: 'p', text: 'The day hour by hour: cost per hour and requests refused. Try no budget, a hard budget and a soft one, and turn off the output cap.' },
      { type: 'viz', id: 'token-budgets' },
    ],
    code: [
      { type: 'p', text: '`ai.outputNeeds()`, `ai.perRequestCaps({ maxTokens, maxInput, overInput })`, `ai.userBudgets({ policy, dailyTokens, softAt, maxTokens })`, `ai.concurrentSpend({ remaining, requests, mode })` and `ai.agentLoop({ taskBudget })` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'tb-caps', title: 'Per-request caps', description: 'Cost and cut answers by max_tokens.', code: `console.log(ai.outputNeeds());
for (const maxTokens of [256, 512, 800, 2048]) {
  const r = ai.perRequestCaps({ maxTokens });
  console.log('max_tokens', maxTokens, 'cost $' + r.cost.toFixed(2), 'honest answers cut', r.truncatedGood);
}
` },
        { id: 'tb-users', title: 'Daily budgets', description: 'Who gets blocked.', code: `for (const dailyTokens of [30000, 60000, 100000, 150000]) {
  const r = ai.userBudgets({ policy: 'hard', dailyTokens });
  console.log(dailyTokens, 'real customers blocked', r.realUsersBlocked, 'script served', r.botServed, 'cost $' + r.cost.toFixed(2));
}
` },
        { id: 'tb-reserve', title: 'Reserve first', description: 'Concurrent requests against a shared budget.', code: `console.log('check only', ai.concurrentSpend({ mode: 'check' }));
console.log('reserve   ', ai.concurrentSpend({ mode: 'reserve' }));
console.log('agent, no budget', ai.agentLoop());
console.log('agent, 30k budget', ai.agentLoop({ taskBudget: 30000 }));
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'Shape of a budget check around a model call (illustrative)', code: `async function withBudget(userId, request) {
  const estimate = countTokens(request.messages) + request.max_tokens;
  const ok = await budgets.reserve(userId, estimate, { dailyLimit: 150_000 });
  if (!ok) return { refused: true, message: "You have reached today's limit. It resets at midnight." };
  try {
    const response = await model.create(request);
    await budgets.settle(userId, estimate, response.usage.input_tokens + response.usage.output_tokens);
    return response;
  } catch (err) {
    await budgets.settle(userId, estimate, 0);   // give the reservation back
    throw err;
  }
}`, notes: [{ line: 3, text: 'Reserve atomically: two concurrent requests must not both see the same remaining tokens.' }, { line: 7, text: 'Settle with the real usage the response reports.' }, { line: 10, text: 'A failed call returns its reservation.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Limit', 'Protects against', 'Cost'], rows: [
        ['max_tokens near the real need', 'Runaway answers', 'Too low cuts honest answers mid-sentence'],
        ['Input cap (trim)', 'Pasted documents, long histories', 'Silently loses part of the input'],
        ['Input cap (refuse)', 'The same, honestly', 'The user must shorten it'],
        ['Hard daily budget', 'Abuse and runaway clients', 'Set too low, blocks heavy honest users'],
        ['Soft limit (downgrade)', 'Cost without refusing', 'Quality drops for the heaviest users'],
        ['Per-task budget', 'Looping agents', 'Long legitimate tasks stop early'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**max_tokens from a default** (or not at all): one runaway costs ten normal answers.',
        '**Budgets from estimates only.** Settle with the usage the provider reports.',
        '**Check-then-call under concurrency.** Overspends when requests overlap; reserve instead.',
        '**A daily limit no one is told about.** Show what is left and when it resets.',
        '**Relying on the provider\u2019s spend cap.** It stops everyone at once, after the money is spent.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Set max_tokens above the real p99 need: 800 here cut no honest answer and stopped all 88 runaways.',
        'An input cap removed most of the costliest 1% (17.8% of the bill → 4.4%).',
        'Size per-user budgets from the distribution: 150,000 tokens blocked no real customer and stopped a script after 214 requests.',
        'Reserve input + max_tokens before a call and settle afterwards; checking alone overspent by 4,600 tokens.',
        'Budget agent tasks, not only steps.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'tb-easy-worst',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Worst case for one request',
      task: 'A request has 2,000 input tokens and max_tokens 800. What is the most it can cost at $1 / $4 per million?',
      expected: 'Dollars.',
      answer: 0.0052,
      tolerance: 1e-9,
      verify: () => callCost('large', 2000, 800),
      hints: ['The answer can be at most max_tokens long.'],
      solution: { explanation: '2,000 × $1 + 800 × $4 = $5,200 per million requests, **$0.0052** for one. Without max_tokens there is no such bound.' },
    },
    {
      id: 'tb-easy-cap',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where to set max_tokens',
      task: 'Honest answers need p95 480, p99 660, at most 700 tokens. Which max_tokens fits best?',
      expected: 'One option.',
      options: [
        { text: '800', correct: true, why: 'Above every honest answer, far below a runaway.' },
        { text: '512', why: 'Cuts 967 honest answers.' },
        { text: '32,000', why: 'Lets each runaway cost 40 times more than needed.' },
      ],
      verify: () => (perRequestCaps({ maxTokens: 800 }).truncatedGood === 0 && perRequestCaps({ maxTokens: 512 }).truncatedGood > 0 ? '800' : '512'),
      hints: ['Compare with the longest honest answer.'],
      solution: { explanation: '**800**: a margin above the observed maximum (700).' },
    },
    {
      id: 'tb-medium-input',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What the input cap saved',
      task: 'With max_tokens 800 the day cost $49.68; trimming inputs to 8,000 tokens brought it to $44.03. What percentage of the bill did the input cap save? (One decimal.)',
      expected: 'Percent.',
      answer: 11.4,
      tolerance: 0.05,
      verify: () => pct(1 - perRequestCaps({ maxTokens: 800, maxInput: 8000 }).cost / perRequestCaps({ maxTokens: 800 }).cost),
      hints: ['1 − 44.03 ÷ 49.68.'],
      solution: { explanation: '**11.4%**, from 194 requests out of 23,000.' },
    },
    {
      id: 'tb-medium-budget',
      type: 'design',
      difficulty: 'medium',
      title: 'Size the daily budget',
      task: 'You want the smallest hard daily budget per user that blocks no real customer. Which one?',
      expected: 'One option.',
      options: [
        { text: '150,000 tokens', correct: true, why: '0 real customers blocked; the script stopped after 214 requests.' },
        { text: '60,000 tokens', why: '53 real customers blocked.' },
        { text: '100,000 tokens', why: '2 real customers blocked.' },
      ],
      verify: () => { const ok = [60000, 100000, 150000].filter((d) => userBudgets({ policy: 'hard', dailyTokens: d }).realUsersBlocked === 0); return `${ok[0].toLocaleString('en-US')} tokens`; },
      hints: ['The p99 customer used 65,013 tokens; the heaviest used more.'],
      solution: { explanation: '**150,000**. A budget is a guard rail for the unusual, sized from the distribution of honest use.' },
    },
    {
      id: 'tb-medium-overspend',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Overspend without reservations',
      task: '6 requests arrive together with 3,000 tokens left. Each will use 900 input and 300 output tokens; max_tokens is 800. With "check only" (each sees tokens left), how many tokens does the budget overspend?',
      expected: 'Tokens.',
      answer: 4200,
      tolerance: 0,
      verify: () => concurrentSpend({ remaining: 3000, requests: 6 }).overspend,
      hints: ['All 6 run: 6 × 1,200.'],
      solution: { explanation: '7,200 − 3,000 = **4,200**. With reservations of 1,700 each only one runs.' },
    },
    {
      id: 'tb-build-reserve',
      type: 'build',
      difficulty: 'hard',
      title: 'A budget with reservations',
      task: 'Write `createBudget(limit)` returning `{ reserve(n), settle(reserved, used) }`. `reserve(n)` returns true and sets n aside if the tokens used plus reserved plus n stay within the limit, otherwise false. `settle(reserved, used)` releases the reservation and records the real use. Add `left()` returning limit − used − reserved.',
      expected: 'limit 5,000: reserve 1,700 twice → true, true; a third → false; settle(1700, 1200) → left 1,100.',
      starter: `function createBudget(limit) {
  let used = 0;
  return {
    reserve(n) { return used < limit; },
    settle(reserved, actual) { used += actual; },
    left() { return limit - used; },
  };
}
`,
      checkCode: `const b = createBudget(5000);
ai.check('first fits', b.reserve(1700) === true);
ai.check('second fits', b.reserve(1700) === true);
ai.check('third does not', b.reserve(1700) === false);
ai.checkEqual('left after two reservations', b.left(), 1600);
b.settle(1700, 1200);
ai.checkEqual('left after settling one', b.left(), 2100);
ai.check('now a third fits', b.reserve(1700) === true);`,
      hints: ['Track reserved separately from used.', 'reserve: if used + reserved + n > limit, return false.'],
      solution: {
        code: `function createBudget(limit) {
  let used = 0;
  let reserved = 0;
  return {
    reserve(n) {
      if (used + reserved + n > limit) return false;
      reserved += n;
      return true;
    },
    settle(r, actual) {
      reserved -= r;
      used += actual;
    },
    left() { return limit - used - reserved; },
  };
}
`,
        explanation: 'In a real system the reserve step must be atomic in your store (one counter update), so two servers cannot both reserve the last tokens.',
      },
    },
    {
      id: 'tb-fix-loop',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Stop the loop on budget',
      task: '`runSteps(stepTokens, budget)` gets the tokens each agent step would use and should run steps in order while the running total stays within the budget, returning `{ steps, tokens }`. It checks the budget after adding the step, so the last step goes over. Fix it.',
      expected: 'Steps of 1,520, 2,090, 2,660 with budget 4,000 → 2 steps, 3,610 tokens.',
      starter: `function runSteps(stepTokens, budget) {
  let tokens = 0;
  let steps = 0;
  for (const t of stepTokens) {
    tokens += t;
    steps += 1;
    if (tokens > budget) break;
  }
  return { steps, tokens };
}
`,
      checkCode: `ai.checkEqual('stops before going over', runSteps([1520, 2090, 2660], 4000), { steps: 2, tokens: 3610 });
ai.checkEqual('all fit', runSteps([100, 200], 1000), { steps: 2, tokens: 300 });
ai.checkEqual('first does not fit', runSteps([5000], 4000), { steps: 0, tokens: 0 });`,
      hints: ['Check whether the next step fits before running it.'],
      solution: {
        code: `function runSteps(stepTokens, budget) {
  let tokens = 0;
  let steps = 0;
  for (const t of stepTokens) {
    if (tokens + t > budget) break;
    tokens += t;
    steps += 1;
  }
  return { steps, tokens };
}
`,
        explanation: 'A budget is checked before spending, with the step\u2019s worst case. That is how the 30,000-token task budget stopped the looping agent after 8 steps.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does max_tokens limit?',
      options: [
        { text: 'How many tokens the model may generate in one response', correct: true, explain: 'It bounds output cost; input needs its own cap.' },
        { text: 'The prompt size', explain: 'The prompt needs a separate check.' },
        { text: 'Tokens per day', explain: 'That is a per-user or per-tenant budget in your app.' },
      ],
    },
    {
      question: 'Why did the 150,000-token budget stop the script but no customer?',
      options: [
        { text: 'It sits above every real customer\u2019s day (p99 65,013) and far below the script\u2019s 2.1 million tokens', correct: true, explain: 'Sized from the distribution of honest use.' },
        { text: 'Scripts are detected by name', explain: 'The budget only counts tokens.' },
        { text: 'It only applies at night', explain: 'It applies all day.' },
      ],
    },
    {
      question: 'Two servers both check "tokens left > 0" for the same user at the same moment. What can go wrong?',
      options: [
        { text: 'Both run and the user goes over the budget', correct: true, explain: 'Reserve the worst case atomically, then settle.' },
        { text: 'Neither runs', explain: 'Both see tokens left.' },
        { text: 'Nothing: tokens are counted afterwards', explain: 'Counting afterwards is exactly how the overspend happens.' },
      ],
    },
    {
      question: 'Your provider has a monthly spend cap. Why do you still need per-user budgets?',
      options: [
        { text: 'The provider\u2019s cap stops your whole app once reached; it cannot stop one abusive user early', correct: true, explain: 'It protects your account, not your other customers.' },
        { text: 'You do not', explain: 'One user could use up the month for everyone.' },
        { text: 'Per-user budgets make requests faster', explain: 'They limit usage; speed is unrelated.' },
      ],
    },
  ],

  checks: [
    { id: 'day', compute: () => { const d = budgetDay(); return [d.length, d.filter((r) => r.runaway).length, d.filter((r) => r.pasted).length, new Set(d.filter((r) => r.user !== 'u-bot').map((r) => r.user)).size, d.filter((r) => r.user === 'u-bot').length]; }, expected: [23000, 88, 194, 2996, 3000] },
    { id: 'needs', compute: () => { const n = outputNeeds(); return [n.p50, n.p95, n.p99, n.max]; }, expected: [111, 480, 660, 700] },
    { id: 'cap-800', compute: () => { const a = perRequestCaps({}); const b = perRequestCaps({ maxTokens: 800 }); return [d2(a.cost), d2(b.cost), b.truncated, b.truncatedGood]; }, expected: [52.22, 49.68, 88, 0] },
    { id: 'caps-table', compute: () => [{}, { maxTokens: 800 }, { maxTokens: 512 }, { maxTokens: 800, maxInput: 8000 }, { maxTokens: 800, maxInput: 8000, overInput: 'reject' }].map((o) => { const r = perRequestCaps(o); return [d2(r.cost), r.truncatedGood, r.trimmed + r.rejected, pct(r.top1Share)]; }), expected: [[52.22, 0, 0, 17.8], [49.68, 0, 0, 15.2], [49.21, 967, 0, 15.3], [44.03, 0, 194, 4.4], [42.34, 0, 194, 3.4]] },
    { id: 'max-cost', compute: () => Math.round(perRequestCaps({}).maxCost * 1000) / 1000, expected: 0.092 },
    { id: 'bot', compute: () => { const r = userBudgets({ policy: 'none' }); return [d2(r.botCost), pct(r.botShare), r.topUserTokens, r.tokensP99User]; }, expected: [3.09, 6.2, 2100000, 65013] },
    { id: 'budgets', compute: () => [30000, 60000, 150000].map((d) => { const r = userBudgets({ policy: 'hard', dailyTokens: d }); return [r.realUsersBlocked, r.botServed, d2(r.cost)]; }), expected: [[166, 42, 39.99], [53, 85, 44.88], [0, 214, 46.81]] },
    { id: 'budget-100k', compute: () => userBudgets({ policy: 'hard', dailyTokens: 100000 }).realUsersBlocked, expected: 2 },
    { id: 'soft', compute: () => { const r = userBudgets({ policy: 'soft', dailyTokens: 150000 }); return [r.downgraded, d2(r.cost), r.realUsersBlocked]; }, expected: [47, 46.77, 0] },
    { id: 'concurrent', compute: () => { const a = concurrentSpend({}); const b = concurrentSpend({ mode: 'reserve' }); return [a.admitted, a.spent, a.overspend, b.admitted, b.spent, b.remainingAfter]; }, expected: [8, 9600, 4600, 2, 2400, 2600] },
    { id: 'loop', compute: () => { const a = agentLoop({}); const b = agentLoop({ taskBudget: 30000 }); return [a.steps, a.tokens, d2(a.cost), b.steps, b.tokens, d2(b.cost)]; }, expected: [50, 774250, 0.79, 8, 28120, 0.03] },
  ],
};
