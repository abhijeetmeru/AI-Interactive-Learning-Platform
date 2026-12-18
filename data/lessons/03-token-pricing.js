// Lesson #13 — Token Pricing.

import { requestCost } from '../../engine/cost.js';
import { traceRequestCost } from '../../engine/pricing.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const cost = (i, o, pi, po) => requestCost({ inputTokens: i, outputTokens: o, inputPricePerMillion: pi, outputPricePerMillion: po }).total;

export default {
  id: 'token-pricing',
  topic: 13,
  title: 'Token Pricing',
  track: 'system-design',
  level: 'beginner',
  module: 3,
  minutes: 25,
  summary: 'LLM APIs bill per token: a price per million input tokens and a (usually higher) price per million output tokens. Estimating cost is simple arithmetic — once you count every token you actually send and receive.',
  objectives: [
    'Calculate the cost of a request from token counts and per-million prices.',
    'Scale a per-request cost to daily and monthly traffic.',
    'Find the hidden tokens: system prompt, history, tools, documents, reasoning, retries.',
    'Name the main levers for reducing cost.',
  ],
  prerequisites: ['tokenization', 'context-windows'],
  related: ['prompt-caching', 'cost-per-request', 'token-budgets', 'batch-inference', 'model-routing', 'cost-optimization'],
  keyTerms: [
    { term: 'input tokens', definition: 'Tokens you send: system prompt, conversation history, documents, tool definitions and the user’s message.' },
    { term: 'output tokens', definition: 'Tokens the model generates, including any hidden reasoning tokens.' },
    { term: 'price per million tokens', definition: 'How API prices are usually quoted: dollars (or another currency) per 1,000,000 tokens, separately for input and output.' },
    { term: 'cost per request', definition: 'Input tokens × input price + output tokens × output price (+ any other charges) for one call.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'A request sends **2,000 input tokens** and gets **500 output tokens** back. If your provider charges $1 per million input tokens and $4 per million output tokens (illustrative prices), the request costs:' },
      { type: 'math', formula: '2,000 × $1 / 1,000,000 + 500 × $4 / 1,000,000 = $0.002 + $0.002 = $0.004', explain: 'Output is a quarter of the tokens but half of the cost.' },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'Less than half a cent — but at 10,000 requests a day that is $40 a day, about $1,200 a month.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Prices differ by model and provider and change often, so this course never states real prices. Enter your provider’s current prices in the calculator.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'APIs charge separately for [[input tokens]] and [[output tokens]], each with a [[price per million tokens]]. Some providers add other line items:' },
      {
        type: 'table',
        head: ['Item', 'Typically'],
        rows: [
          ['Input tokens', 'Everything you send, every request'],
          ['Output tokens', 'Everything generated — usually several times the input price'],
          ['Cached input', 'Discounted repeated prefix ([Prompt Caching](#/lesson/prompt-caching))'],
          ['Reasoning tokens', 'Billed as output ([Reasoning Models](#/lesson/reasoning-models))'],
          ['Images, audio', 'Converted to tokens or priced separately ([Multimodal Inputs](#/lesson/multimodal-inputs))'],
          ['Batch requests', 'Often discounted in exchange for slower results ([Batch Inference](#/lesson/batch-inference))'],
        ],
      },
    ],
    whyNeeded: [
      { type: 'p', text: 'A prototype that costs pennies can cost thousands a month in production. Cost decides which model you can afford, how long prompts can be, whether to cache, route or batch — and whether a feature is worth building at all. Estimating it early avoids unpleasant surprises.' },
      { type: 'p', text: '**Why is output usually pricier?** One reason: input tokens are processed together in one parallel pass (prefill), while output tokens are generated one at a time, each needing its own step through the model ([KV Cache](#/lesson/kv-cache)).' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'At $1 per million input and $4 per million output tokens, which request costs more? (A) 10,000 input + 100 output, (B) 1,000 input + 1,000 output.',
        checkId: 'which-more',
        options: [
          { text: 'A', correct: true, explain: 'Right: A = $0.0104, B = $0.0050. Ten times more input outweighs the higher output price here.' },
          { text: 'B', explain: 'B has more output, which is pricier per token — but A has 9,000 extra input tokens.' },
          { text: 'They cost the same — both have about 10,000 "units"', explain: 'Compute each: A = 10,000 × 1 + 100 × 4 = 10,400 millionths of a dollar; B = 1,000 + 4,000 = 5,000.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'math', formula: 'cost = input_tokens × input_price / 1,000,000 + output_tokens × output_price / 1,000,000' },
      {
        type: 'worked',
        title: 'From one request to a month',
        checkId: 'month',
        steps: [
          { text: 'One request: 2,000 input + 500 output at $1 / $4 per million', value: '$0.004' },
          { text: '× 10,000 requests per day', value: '$40 per day' },
          { text: '× 30 days', value: '$1,200 per month' },
        ],
        result: 'Small per-request numbers become real budgets at scale.',
      },
      { type: 'p', text: '**Where do the 2,000 input tokens come from?** Usually not from the user — they type a sentence. The rest is what your app adds:' },
      {
        type: 'list',
        items: [
          '**System prompt** — sent every time ([System Prompts](#/lesson/system-prompts)).',
          '**Conversation history** — grows every turn, because APIs are stateless ([Context Windows](#/lesson/context-windows)).',
          '**Retrieved documents** in RAG — often the biggest part.',
          '**Tool definitions** — their JSON schemas are tokens too.',
          '**Retries** — a failed or invalid response you call again is paid twice.',
        ],
      },
      {
        type: 'worked',
        title: 'Counting a real prompt',
        checkId: 'real-prompt',
        steps: [
          { text: 'The Acme employee handbook pasted into a prompt, counted with the o200k tokenizer', value: '390 tokens' },
          { text: 'Sent with 5,000 questions a day at an illustrative $1/M input', value: '$1.95 per day' },
        ],
        result: 'Count with the real tokenizer; the 4-characters rule is only for rough guesses.',
      },
      { type: 'label', kind: 'illustrative' },
    ],
    visual: [
      { type: 'p', text: 'Step through the cost of one request and its monthly total. Change the token counts, your real prices and your traffic. Part 2 shows how caching changes the picture (see the next lesson).' },
      { type: 'viz', id: 'costs' },
    ],
    code: [
      { type: 'p', text: '`ai.countTokens` gives real counts and `ai.cost(usage, prices)` applies the formula; every Mock LLM response has a `usage` object.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tp-estimate',
            title: 'Estimate before you build',
            description: 'Count the tokens of a planned request and price it.',
            code: `const system = 'You are the support assistant for Acme Cycles. Be brief and friendly.';
const documents = ai.documents.text('handbook');
const question = 'How many leave days do interns get?';

const inputTokens = ai.countTokens(system) + ai.countTokens(documents) + ai.countTokens(question) + 3 * 4; // ~4 tokens per message
const outputTokens = 150;                                   // a guess for a short answer
const prices = { inputPricePerMillion: 1, outputPricePerMillion: 4 }; // enter real prices

const perRequest = ai.cost({ input_tokens: inputTokens, output_tokens: outputTokens }, prices).total;
console.log('input tokens:', inputTokens, '— of which the user typed', ai.countTokens(question));
console.log('per request: $' + perRequest.toFixed(5));
console.log('per month at 5,000 a day: $' + (perRequest * 5000 * 30).toFixed(2));
`,
          },
          {
            id: 'tp-history',
            title: 'Conversations get more expensive per turn',
            description: 'Each turn re-sends the history.',
            code: `const messages = [{ role: 'system', content: 'You are a helpful assistant.' }];
let total = 0;
for (let turn = 1; turn <= 6; turn++) {
  messages.push({ role: 'user', content: 'Tell me something about bicycles, turn ' + turn });
  const res = await ai.chat({ messages });
  messages.push(ai.toMessage(res));
  const c = ai.cost(res.usage).total;
  total += c;
  console.log('turn', turn, 'input tokens', res.usage.input_tokens, 'cost $' + c.toFixed(5));
}
console.log('conversation total: $' + total.toFixed(5));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — a cost helper you can drop into any project:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `function costOf(usage, prices) {
  const input = usage.input_tokens * prices.inputPerMillion / 1_000_000;
  const output = usage.output_tokens * prices.outputPerMillion / 1_000_000;
  return input + output;
}`,
        notes: [
          { line: 2, text: 'Prices are per **million** tokens — dividing by 1,000 instead is a classic 1,000× bug.' },
          { line: 3, text: '`output_tokens` already includes hidden reasoning tokens where they apply.' },
          { line: 4, text: 'Log this per request (and per user, per feature) so you can see where money goes ([Cost per Request](#/lesson/cost-per-request)).' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Lever', 'Saves', 'Watch out for'],
        rows: [
          ['Shorter prompts and fewer documents', 'Input tokens on every request', 'Quality drops if useful context is cut'],
          ['Caching a stable prefix', 'Most of a long repeated prefix', 'Needs the right layout and steady traffic'],
          ['Capping output (max_tokens, "answer briefly")', 'Output tokens', 'Cut-off answers'],
          ['A cheaper model for simple requests', 'Price per token', 'Quality on hard requests ([Model Routing](#/lesson/model-routing))'],
          ['Batch APIs for non-urgent work', 'Often a discount', 'Results arrive later'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Forgetting that output is usually pricier** than input.',
          '**Ignoring growing history** in multi-turn chats.',
          '**Mixing up per-1,000 and per-million prices** — $0.002 per 1K tokens = $2 per million.',
          '**Using prices from memory or old blog posts.** Check the provider’s pricing page.',
          '**Estimating with characters** instead of the model’s tokenizer.',
          '**Forgetting retries, failed calls, embeddings and tool calls** in the total.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'cost = input tokens × input price / 1M + output tokens × output price / 1M.',
          'Output tokens are usually several times pricier than input tokens.',
          'Most input tokens come from your app (system prompt, history, documents, tools), not the user.',
          'Multiply by traffic early; then use the levers: shorter prompts, caching, output caps, routing, batching.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'tp-calc-one',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Cost of one request',
      task: 'A request uses 1,500 input tokens and 300 output tokens. Prices: $2 per million input, $8 per million output. What does it cost, in dollars?',
      expected: 'Dollars.',
      answer: 0.0054,
      tolerance: 0.0000001,
      verify: () => cost(1500, 300, 2, 8),
      hints: ['Input: 1,500 × 2 / 1,000,000.', 'Output: 300 × 8 / 1,000,000.'],
      solution: { explanation: '$0.0030 + $0.0024 = **$0.0054**.' },
    },
    {
      id: 'tp-predict-more',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which costs more?',
      task: 'Prices: $1/M input, $4/M output. Which request costs more?',
      expected: 'The more expensive request.',
      options: [
        { text: '5,000 input + 100 output', why: '$0.0050 + $0.0004 = $0.0054.' },
        { text: '1,000 input + 2,000 output', correct: true, why: '$0.0010 + $0.0080 = $0.0090 — output-heavy requests add up fast.' },
        { text: 'They cost the same', why: 'Compute each side.' },
      ],
      verify: () => (cost(1000, 2000, 1, 4) > cost(5000, 100, 1, 4) ? '1,000 input + 2,000 output' : '5,000 input + 100 output'),
      hints: ['Multiply each token count by its price.'],
      solution: { explanation: '$0.0090 vs $0.0054.' },
    },
    {
      id: 'tp-monthly',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Monthly bill',
      task: 'Each request: 3,000 input and 400 output tokens. Prices $0.50/M input and $1.50/M output. 20,000 requests a day for 30 days. What is the monthly cost in dollars?',
      expected: 'Dollars per month.',
      answer: 1260,
      tolerance: 0.01,
      verify: () => cost(3000, 400, 0.5, 1.5) * 20000 * 30,
      hints: ['Per request: 3,000 × 0.5 / 1M + 400 × 1.5 / 1M.', 'Multiply by 20,000 × 30.'],
      solution: { explanation: 'Per request $0.0015 + $0.0006 = $0.0021; × 600,000 requests = **$1,260**.' },
    },
    {
      id: 'tp-units',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Convert the units',
      task: 'An old price list says **$0.0025 per 1,000 tokens**. What is that per **million** tokens, in dollars?',
      expected: 'Dollars per million tokens.',
      answer: 2.5,
      tolerance: 0.000001,
      verify: () => 0.0025 * 1000,
      hints: ['One million = 1,000 × 1,000.'],
      solution: { explanation: '$0.0025 × 1,000 = **$2.50** per million.' },
    },
    {
      id: 'tp-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write a monthly estimator',
      task: 'Write `monthlyCost({ inputTokens, outputTokens, inputPrice, outputPrice, requestsPerDay, days = 30 })` (prices per million) returning the total in dollars.',
      expected: 'monthlyCost({ inputTokens: 2000, outputTokens: 500, inputPrice: 1, outputPrice: 4, requestsPerDay: 10000 }) === 1200.',
      starter: `function monthlyCost({ inputTokens, outputTokens, inputPrice, outputPrice, requestsPerDay, days = 30 }) {
  // your code here
}

console.log(monthlyCost({ inputTokens: 2000, outputTokens: 500, inputPrice: 1, outputPrice: 4, requestsPerDay: 10000 }));
`,
      checkCode: `if (typeof monthlyCost !== 'function') ai.check('defines monthlyCost()', false, 'Define function monthlyCost(options).');
else {
  ai.checkClose('the lesson example', monthlyCost({ inputTokens: 2000, outputTokens: 500, inputPrice: 1, outputPrice: 4, requestsPerDay: 10000 }), 1200, 1e-6);
  ai.checkClose('days defaults to 30 but can change', monthlyCost({ inputTokens: 1000000, outputTokens: 0, inputPrice: 1, outputPrice: 0, requestsPerDay: 1, days: 7 }), 7, 1e-9);
  ai.checkClose('output only', monthlyCost({ inputTokens: 0, outputTokens: 1000, inputPrice: 0, outputPrice: 10, requestsPerDay: 100 }), 30, 1e-9);
}`,
      hints: ['Per request: (inputTokens × inputPrice + outputTokens × outputPrice) / 1,000,000.', 'Multiply by requestsPerDay × days.'],
      solution: {
        explanation: 'Per-request cost × requests per day × days.',
        code: `function monthlyCost({ inputTokens, outputTokens, inputPrice, outputPrice, requestsPerDay, days = 30 }) {
  const perRequest = (inputTokens * inputPrice + outputTokens * outputPrice) / 1_000_000;
  return perRequest * requestsPerDay * days;
}

console.log(monthlyCost({ inputTokens: 2000, outputTokens: 500, inputPrice: 1, outputPrice: 4, requestsPerDay: 10000 }));
`,
      },
    },
    {
      id: 'tp-fix-units',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the dashboard says $4 per request',
      task: 'Finance is alarmed: the cost dashboard shows $4.00 for a 2,000-in / 500-out request at $1/$4 per million. Fix `requestCost`.',
      expected: 'requestCost({ input_tokens: 2000, output_tokens: 500 }, { input: 1, output: 4 }) === 0.004.',
      starter: `function requestCost(usage, pricesPerMillion) {
  return (usage.input_tokens * pricesPerMillion.input + usage.output_tokens * pricesPerMillion.output) / 1000;
}

console.log(requestCost({ input_tokens: 2000, output_tokens: 500 }, { input: 1, output: 4 }));
`,
      checkCode: `if (typeof requestCost !== 'function') ai.check('defines requestCost()', false, 'Keep the function name.');
else {
  ai.checkClose('lesson example', requestCost({ input_tokens: 2000, output_tokens: 500 }, { input: 1, output: 4 }), 0.004, 1e-12);
  ai.checkClose('one million input tokens at $1', requestCost({ input_tokens: 1000000, output_tokens: 0 }, { input: 1, output: 4 }), 1, 1e-12);
}`,
      hints: ['The prices are per million tokens.'],
      solution: {
        explanation: 'Dividing by 1,000 treats per-million prices as per-thousand — a 1,000× overestimate. Divide by 1,000,000.',
        code: `function requestCost(usage, pricesPerMillion) {
  return (usage.input_tokens * pricesPerMillion.input + usage.output_tokens * pricesPerMillion.output) / 1_000_000;
}

console.log(requestCost({ input_tokens: 2000, output_tokens: 500 }, { input: 1, output: 4 }));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Which formula gives the cost of a request (prices per million tokens)?',
      options: [
        { text: '(input tokens × input price + output tokens × output price) / 1,000,000', correct: true, explain: 'Separate prices for input and output.' },
        { text: '(input tokens + output tokens) × one price / 1,000', explain: 'Input and output are priced differently, and the unit is per million.' },
        { text: 'Characters × price', explain: 'Billing is in tokens.' },
      ],
    },
    {
      question: 'Where do most input tokens of a typical RAG chatbot request come from?',
      options: [
        { text: 'The user’s typed question', explain: 'Usually a small part.' },
        { text: 'What the app adds: system prompt, history, retrieved documents, tool definitions', correct: true, explain: 'That is why prompt design drives cost.' },
        { text: 'The model’s answer', explain: 'That is output.' },
      ],
    },
    {
      question: 'What is a reasonable first step before launching an LLM feature?',
      options: [
        { text: 'Estimate tokens per request × your provider’s current prices × expected traffic', correct: true, explain: 'Simple arithmetic prevents surprises.' },
        { text: 'Assume it will be cheap because one test request cost a fraction of a cent', explain: 'Multiply by traffic first.' },
        { text: 'Use last year’s published prices', explain: 'Prices change; check current ones.' },
      ],
    },
  ],

  checks: [
    { id: 'which-more', compute: () => [cost(10000, 100, 1, 4), cost(1000, 1000, 1, 4)], expected: [0.0104, 0.005], tolerance: 1e-12 },
    {
      id: 'month',
      compute: () => {
        const r = traceRequestCost({ inputTokens: 2000, outputTokens: 500, inputPricePerMillion: 1, outputPricePerMillion: 4, requestsPerDay: 10000 }).result;
        return [r.total, r.perDay, r.perMonth];
      },
      expected: [0.004, 40, 1200],
      tolerance: 1e-9,
    },
    {
      id: 'real-prompt',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const { documentAsText } = await import('../acme/corpus.js');
        const n = tk.count(documentAsText('handbook'));
        return [n, (n * 5000 * 1) / 1e6];
      },
      expected: [390, 1.95],
      tolerance: 0.01,
    },
  ],
};
