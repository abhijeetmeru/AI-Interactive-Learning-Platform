// Lesson #93 — Cost per request.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { costReport, costByType, costOf, sharedPrefixTokens, ILLUSTRATIVE_TOOL_PRICES } from '../../engine/agent-ops/request-cost.js';
import { baseRun } from '../../engine/agent-ops/traffic.js';

const llmOf = async () => (await opsSetup()).llm;
const report = async (version = 'v3', o = {}) => costReport({ llm: await llmOf(), version, ...o });
const t14 = async () => costOf(baseRun(await llmOf(), 't14', 'v3').run);
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const r2 = (x) => Math.round(x * 100) / 100;
const pct = (x) => Math.round(x * 1000) / 10;

export default {
  id: 'cost-per-request',
  topic: 93,
  title: 'Cost per Request',
  track: 'system-design',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'An agent\u2019s request costs the tokens of every model call it makes, at the provider\u2019s prices, plus whatever its tools cost. This lesson adds up one Acme support request call by call, then a simulated day of 2,000 requests, with illustrative prices you can replace with real ones. Input tokens were 86% of the model bill because every call re-sends the prompt and the conversation so far, and the cheaper-looking agent version cost more per resolved conversation.',
  objectives: [
    'Compute the cost of one agent request from its model calls and tool calls.',
    'Turn per-request costs into a daily and monthly bill and a cost per resolved conversation.',
    'Find where the money goes (input versus output, request types, tools) and which changes save most.',
  ],
  prerequisites: ['token-pricing', 'tracing'],
  related: ['prompt-caching', 'p95-latency', 'opentelemetry-llms', 'ab-testing-prompts'],
  keyTerms: [
    { term: 'cost per request', definition: 'Everything one request costs: input and output tokens of each model call at the provider\u2019s prices, plus paid tools and services.' },
    { term: 'cost per resolved conversation', definition: 'The day\u2019s cost divided by the conversations that actually solved the customer\u2019s problem: what a solved problem costs.' },
    { term: 'shared prefix', definition: 'The part of the input every model call repeats: the system prompt and tool definitions. Some providers charge less for a repeated prefix (prompt caching).' },
    { term: 'unit economics', definition: 'Cost and value per unit of work (a request, a resolved ticket), used to decide whether a feature pays for itself.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Add up what each model call and each paid tool cost, for one request; then multiply by the day\u2019s traffic.' },
      { type: 'p', text: 'A taxi fare is a base charge plus the distance plus any tolls. One agent request is the same: every model call pays for the tokens it reads and writes, and some tools charge per use, like the toll road.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'For each model call: input tokens × the input price + output tokens × the output price (prices are per million tokens). Add every model call in the request, then the tools: Acme\u2019s carrier charges per tracking lookup and the help search costs a little per query. That is the [[cost per request]]. Multiply by the day\u2019s requests for the daily bill, and divide by the conversations that solved the problem for the [[cost per resolved conversation]].' },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'Prices in this lesson are illustrative: $1 per million input tokens, $4 per million output tokens, $0.002 per carrier lookup and $0.0001 per help search. They are not any provider\u2019s price list; enter your own in the visualization. Token counts are real (o200k tokenizer); the day of traffic is simulated.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Agents multiply calls.** One customer question became four model calls and three tool calls.',
        '**Each call re-reads everything.** The input grows with every step, so long conversations cost more than they look.',
        '**Budgets need a number.** "About $144 a month at today\u2019s traffic" can be planned for; "cheap" cannot.',
        '**The right unit is a solved problem.** A cheap answer that does not help costs a second contact, or a customer.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'In the "order plus warranty" request (4 model calls), which costs more: the input tokens or the output tokens?', checkId: 'request', options: [
        { text: 'Input, by far: 2,611 input tokens against 104 output', correct: true, explain: 'Even at 4× the price, output is $0.000416 against $0.002611 of input.' },
        { text: 'Output, because output tokens cost more', explain: 'The price is higher, but there are 25 times fewer of them.' },
        { text: 'About the same', explain: 'Input is more than six times the output cost.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. One request, call by call.** "Where is my order AC-10234, and how long is the battery warranty?" (v3 agent):' },
      { type: 'table', caption: 'Illustrative prices; real token counts.', head: ['Step', 'Input tokens', 'Output tokens', 'Cost'], rows: [
        ['Model call 1 → search_help', '526', '15', '$0.000586'],
        ['Model call 2 → get_order', '611', '18', '$0.000683'],
        ['Model call 3 → track_shipment', '698', '19', '$0.000774'],
        ['Model call 4 → answer', '776', '52', '$0.000984'],
        ['Tools: carrier lookup + help search', '', '', '$0.0021'],
        ['Total', '2,611', '104', '$0.005127'],
      ] },
      { type: 'p', text: 'The input grows at every call because each call re-sends the system prompt, the tool definitions and the conversation so far, including tool results. The [[shared prefix]] alone (system prompt plus tool definitions) is 505 tokens, so 4 × 505 = 2,020 of the 2,611 input tokens, 77%, are the same text sent four times. That is what prompt caching discounts, on providers that offer it ([Prompt Caching](#/lesson/prompt-caching)). The tools were 41% of this request\u2019s cost: per-use fees on external APIs can matter as much as tokens.' },
      { type: 'p', text: '**2. A day of traffic.** 2,000 simulated requests across the 22 request types, with retries and real token counts:' },
      { type: 'table', caption: 'Illustrative prices; simulated traffic.', head: ['', 'v3', 'v1'], rows: [
        ['Mean per request', '$0.0024', '$0.0019'],
        ['Day (2,000 requests)', '$4.80', '$3.86'],
        ['Month (× 30)', '$144.00', '$115.78'],
        ['Resolved conversations', '1,714', '1,249'],
        ['Cost per resolved conversation', '$0.0028', '$0.0031'],
      ] },
      { type: 'p', text: 'v1 is 20% cheaper per request because it often answers without looking anything up, and that is exactly why it resolves fewer conversations: per solved problem, it costs more. Its looping requests ("Has order AC-99999 shipped?", an order that does not exist; 25 a day) cost $0.0124 each, five times a normal request, 8% of its day. Watch the maximum and the tail of cost as well as the mean: a runaway agent is a cost problem before anyone notices it as a quality problem.' },
      { type: 'p', text: '**3. Where the money goes (v3).** Input tokens were 86% of the model cost; tools 31% of the total; and one request type, order tracking ("Where is my order?"), was 29% of the day because it is common (340 of the 2,000 requests) and uses three tools. Save on what is big: shorter tool definitions and prompts, prompt caching, fewer steps for common requests, a cached tracking answer when the status changed recently. Prices change the picture: at illustrative prices of $3 and $15 per million, the same day costs $11.81 and tools fall to 12% of it.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Prices differ by model, change often, and often have extra rules (cached input, batch discounts, long-context rates), so read them from your provider\u2019s pricing page and store the date with them. Record token counts on every model span (gen_ai.usage.*) so cost can be computed per request type, per customer and per version, and add the bills you do not see in traces: embeddings, vector database, servers, human review.' },
    ],
    visual: [
      { type: 'p', text: 'Pick a request and step through its calls; the last step multiplies by a day of traffic. Enter your provider\u2019s prices to see your own numbers.' },
      { type: 'viz', id: 'cost-per-request' },
    ],
    code: [
      { type: 'p', text: '`ai.costOf(request, prices?, toolPrices?)` prices one request (a recorded run or a simulated request), `ai.costReport({ version, prices, toolPrices })` a day, `ai.costByType({ version })` each request type, and `ai.promptPrefixTokens(version)` counts the shared prefix.' },
      { type: 'playground', examples: [
        { id: 'cost-day', title: 'A day and a month', description: 'Per request, per day, per month and per resolved conversation.', code: `for (const version of ['v3', 'v1']) {
  const r = ai.costReport({ version });
  console.log(version, 'mean $' + r.mean.toFixed(5), 'day $' + r.daily.toFixed(2), 'month $' + r.monthly.toFixed(2), 'per resolved $' + r.perResolved.toFixed(5));
}
` },
        { id: 'cost-prices', title: 'Your prices', description: 'Replace the illustrative prices.', code: `const prices = { inputPricePerMillion: 3, outputPricePerMillion: 15 };  // illustrative: enter real ones
const r = ai.costReport({ prices });
console.log('day $' + r.daily.toFixed(2), '| tools share', (r.toolShare * 100).toFixed(1) + '%');
` },
        { id: 'cost-types', title: 'Most expensive request types', description: 'Share of the day\u2019s cost per type.', code: `const r = ai.costReport();
const rows = Object.entries(r.byType).sort((a, b) => b[1].share - a[1].share).slice(0, 5);
for (const [type, x] of rows) console.log(type, x.n, 'requests', (x.share * 100).toFixed(1) + '%');
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Saving', 'Effect', 'Risk'], rows: [
        ['Shorter prompt and tool definitions', 'Fewer input tokens on every call', 'The agent picks tools worse (re-run the evals)'],
        ['Prompt caching', 'Repeated prefix billed at a lower rate where offered', 'Only helps if the prefix stays identical'],
        ['Fewer steps / a smaller model for easy requests', 'Fewer or cheaper calls', 'Quality drops on hard cases'],
        ['Cache tool results', 'Fewer paid API calls', 'Stale answers'],
        ['Cap steps and tokens per request', 'Stops runaway costs', 'Some long tasks get cut off'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Counting only the final answer\u2019s tokens.** Every step\u2019s call is billed, with the whole history as input.',
        '**Forgetting tools.** They were 41% of the warranty request.',
        '**Comparing cost per request across versions** without quality: the cheaper v1 cost more per solved problem.',
        '**Hard-coding prices** without a date; they change.',
        '**Watching only the average.** A looping agent shows up first in the maximum cost per request.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Cost per request = Σ over model calls (input × input price + output × output price) + tool fees.',
        'The warranty request: 4 calls, 2,611 input tokens, $0.005127 at illustrative prices; 77% of its input was the repeated prefix.',
        'A simulated day: $4.80, $144 a month, $0.0028 per resolved conversation.',
        'The cheaper-per-request v1 cost more per resolved conversation ($0.0031).',
        'Input tokens were 86% of model cost: shorten, cache, and cut steps where requests are common.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'cost-easy-call',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Model cost by hand',
      task: 'The warranty request used 2,611 input and 104 output tokens in total. At illustrative prices of $1 and $4 per million, what did its model calls cost?',
      expected: 'Dollars, six decimals.',
      answer: 0.003027,
      tolerance: 0.0000005,
      verify: async () => r6((await t14()).model),
      hints: ['2,611 × 1 / 1,000,000 + 104 × 4 / 1,000,000.'],
      solution: { explanation: '$0.002611 + $0.000416 = **$0.003027**. Add $0.0021 of tools for the request\u2019s $0.005127.' },
    },
    {
      id: 'cost-easy-month',
      type: 'calculate',
      difficulty: 'easy',
      title: 'A month',
      task: 'The simulated day cost $4.80. What is a 30-day month at the same traffic?',
      expected: 'Dollars.',
      answer: 144,
      tolerance: 0.01,
      verify: async () => r2((await report()).monthly),
      hints: ['× 30.'],
      solution: { explanation: '**$144**. Real traffic grows and varies by weekday; plan for growth, and alert on daily spend.' },
    },
    {
      id: 'cost-medium-prefix',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The repeated part',
      task: 'The shared prefix (system prompt + tool definitions) is 505 tokens and the warranty request made 4 model calls with 2,611 input tokens in total. What percentage of its input was the prefix?',
      expected: 'A percentage, one decimal.',
      answer: 77.4,
      tolerance: 0.05,
      verify: async () => pct((4 * sharedPrefixTokens((await opsSetup()).count, 'v3')) / (await t14()).input_tokens),
      hints: ['4 × 505 ÷ 2,611.'],
      solution: { explanation: '**77.4%**. Where a provider bills cached input at a lower rate, keeping this prefix identical across calls saves most of the input bill.' },
    },
    {
      id: 'cost-medium-resolved',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Per solved problem',
      task: 'v1\u2019s day cost $3.86 and resolved 1,249 conversations. What did each resolved conversation cost, in dollars to five decimals?',
      expected: 'Dollars.',
      answer: 0.00309,
      tolerance: 0.000005,
      verify: async () => Math.round((await report('v1')).perResolved * 1e5) / 1e5,
      hints: ['$3.86 ÷ 1,249.'],
      solution: { explanation: '**$0.00309**, against v3\u2019s $0.0028. The version that looked 20% cheaper per request is 10% more expensive per solved problem.' },
    },
    {
      id: 'cost-medium-lever',
      type: 'design',
      difficulty: 'medium',
      title: 'What to cut first',
      task: 'Input tokens are 86% of v3\u2019s model cost. Which change saves the most?',
      expected: 'One change.',
      options: [
        { text: 'Shrink and cache the repeated prompt and tool definitions, then re-run the evals', correct: true, why: 'It is sent with every call; the evals check the agent still chooses tools well.' },
        { text: 'Ask the model for shorter answers', why: 'Output is 14% of model cost; small saving, and answers may get worse.' },
        { text: 'Lower the temperature', why: 'Does not change the token count.' },
      ],
      hints: ['Which tokens are most numerous?'],
      solution: { explanation: 'Then look at common request types: order tracking alone is 29% of the day.' },
    },
    {
      id: 'cost-fix-call',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A bill a thousand times too big',
      task: '`callCost(usage, prices)` should return dollars for one model call: input tokens × prices.inputPricePerMillion / 1,000,000 + output tokens × prices.outputPricePerMillion / 1,000,000. Fix it.',
      expected: 'callCost({ input_tokens: 776, output_tokens: 52 }, { inputPricePerMillion: 1, outputPricePerMillion: 4 }) → 0.000984.',
      starter: `function callCost(usage, prices) {
  return (usage.input_tokens + usage.output_tokens) * prices.inputPricePerMillion / 1000;
}

console.log(callCost({ input_tokens: 776, output_tokens: 52 }, { inputPricePerMillion: 1, outputPricePerMillion: 4 }));
`,
      checkCode: `const P = { inputPricePerMillion: 1, outputPricePerMillion: 4 };
ai.checkClose('last call', callCost({ input_tokens: 776, output_tokens: 52 }, P), 0.000984, 1e-9);
ai.checkClose('other prices', callCost({ input_tokens: 1000000, output_tokens: 1000000 }, { inputPricePerMillion: 3, outputPricePerMillion: 15 }), 18, 1e-9);
ai.checkClose('agrees with the course', callCost({ input_tokens: 526, output_tokens: 15 }, P), ai.costOf({ calls: [{ input_tokens: 526, output_tokens: 15 }], toolCalls: [] }, P).total, 1e-12);`,
      hints: ['Prices are per million tokens.', 'Output has its own price.'],
      solution: {
        code: `function callCost(usage, prices) {
  return (usage.input_tokens * prices.inputPricePerMillion + usage.output_tokens * prices.outputPricePerMillion) / 1000000;
}

console.log(callCost({ input_tokens: 776, output_tokens: 52 }, { inputPricePerMillion: 1, outputPricePerMillion: 4 }));
`,
        explanation: 'Two bugs: dividing by 1,000 (prices per thousand tokens), and charging output tokens at the input price.',
      },
    },
    {
      id: 'cost-build-types',
      type: 'build',
      difficulty: 'hard',
      title: 'Where the day\u2019s money went',
      task: 'Write `topTypes(requests, k)` returning the k request types with the largest share of the day\u2019s cost, as [{ type, share }] sorted by share (largest first). Price each simulated request with `ai.costOf(r)`.',
      expected: 'For v3: t01 about 0.292, then t02 about 0.156, then t14 about 0.082.',
      starter: `function topTypes(requests, k) {
  return [];
}

console.log(topTypes(ai.simulateDay().requests, 3));
`,
      checkCode: `const top = topTypes(ai.simulateDay().requests, 3);
ai.checkEqual('types', top.map((x) => x.type), ['t01', 't02', 't14']);
const byType = ai.costReport().byType;
ai.checkClose('t01 share', top[0].share, byType.t01.share, 1e-9);
ai.checkEqual('k = 1', topTypes(ai.simulateDay().requests, 1).length, 1);`,
      hints: ['Sum ai.costOf(r).total per r.type, and the grand total.', 'share = type total ÷ grand total.'],
      solution: {
        code: `function topTypes(requests, k) {
  const sums = {};
  let total = 0;
  for (const r of requests) {
    const c = ai.costOf(r).total;
    sums[r.type] = (sums[r.type] ?? 0) + c;
    total += c;
  }
  return Object.entries(sums).map(([type, s]) => ({ type, share: s / total })).sort((a, b) => b.share - a.share).slice(0, k);
}

console.log(topTypes(ai.simulateDay().requests, 3));
`,
        explanation: 'Order tracking is common and uses three tools, so it is the first place to look for savings.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why does each later model call in an agent request cost more than the first?',
      options: [
        { text: 'It re-sends the prompt, tool definitions and the whole conversation so far, including tool results', correct: true, explain: '526 → 611 → 698 → 776 input tokens.' },
        { text: 'Providers charge more for later calls', explain: 'Same price per token; more tokens.' },
        { text: 'The answer gets longer', explain: 'Output stayed small until the last call.' },
      ],
    },
    {
      question: 'Which number best compares two agent versions\u2019 costs?',
      options: [
        { text: 'Cost per resolved conversation', correct: true, explain: 'It counts what a solved problem costs.' },
        { text: 'Cost per request', explain: 'v1 won on this and lost on outcomes.' },
        { text: 'Tokens per model call', explain: 'Ignores how many calls and whether they helped.' },
      ],
    },
    {
      question: 'What should you store alongside the prices you use for cost reports?',
      options: [
        { text: 'The date and the source, because prices change', correct: true, explain: 'And recompute old reports with the prices that applied.' },
        { text: 'Nothing; prices are fixed', explain: 'They change often.' },
        { text: 'The model\u2019s temperature', explain: 'Does not affect price.' },
      ],
    },
    {
      question: 'A looping agent request costs five times a normal one. Where does it show first?',
      options: [
        { text: 'In the maximum and tail of cost per request', correct: true, explain: 'The mean barely moves at first.' },
        { text: 'In the median', explain: 'Most requests are normal.' },
        { text: 'In output tokens only', explain: 'Mostly input, re-sent at every step.' },
      ],
    },
  ],

  checks: [
    { id: 'request', compute: async () => { const c = await t14(); return [c.input_tokens, c.output_tokens, r6(c.inputCost), r6(c.outputCost), r6(c.model), r6(c.tools), r6(c.total), c.perCall.map((x) => [x.input_tokens, x.output_tokens, r6(x.cost)]), pct(c.tools / c.total)]; }, expected: [2611, 104, 0.002611, 0.000416, 0.003027, 0.0021, 0.005127, [[526, 15, 0.000586], [611, 18, 0.000683], [698, 19, 0.000774], [776, 52, 0.000984]], 41] },
    { id: 'prefix', compute: async () => { const n = sharedPrefixTokens((await opsSetup()).count, 'v3'); return [n, 4 * n, pct((4 * n) / (await t14()).input_tokens)]; }, expected: [505, 2020, 77.4] },
    { id: 'day', compute: async () => { const a = await report('v3'); const b = await report('v1'); return [Math.round(a.mean * 1e4) / 1e4, r2(a.daily), r2(a.monthly), a.resolved, Math.round(a.perResolved * 1e4) / 1e4, Math.round(b.mean * 1e4) / 1e4, r2(b.daily), r2(b.monthly), b.resolved, Math.round(b.perResolved * 1e4) / 1e4]; }, expected: [0.0024, 4.8, 144, 1714, 0.0028, 0.0019, 3.86, 115.78, 1249, 0.0031] },
    { id: 'compare', compute: async () => { const a = await report('v3'); const b = await report('v1'); return [Math.round((1 - b.mean / a.mean) * 100), Math.round((b.perResolved / a.perResolved - 1) * 100)]; }, expected: [20, 10] },
    { id: 'loop', compute: async () => { const b = await report('v1'); return [b.byType.t16.n, Math.round(b.byType.t16.mean * 1e4) / 1e4, Math.round(b.byType.t16.mean / (await report('v3')).mean), Math.round(b.byType.t16.share * 100)]; }, expected: [25, 0.0124, 5, 8] },
    { id: 'shares', compute: async () => { const a = await report(); return [Math.round(a.inputShare * 100), Math.round(a.toolShare * 100), Math.round(a.byType.t01.share * 100)]; }, expected: [86, 31, 29] },
    { id: 'other-prices', compute: async () => { const a = await report('v3', { prices: { inputPricePerMillion: 3, outputPricePerMillion: 15 } }); return [r2(a.daily), Math.round(a.toolShare * 100)]; }, expected: [11.81, 12] },
    { id: 'tracking-count', compute: async () => (await report()).byType.t01.n, expected: 340 },
    { id: 'types', compute: async () => (await costByType({ llm: await llmOf() })).length, expected: 22 },
    { id: 'tool-prices', compute: () => ILLUSTRATIVE_TOOL_PRICES, expected: { track_shipment: 0.002, search_help: 0.0001 } },
  ],
};
