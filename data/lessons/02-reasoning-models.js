// Lesson #10 — Reasoning Models.

import { createMockLLM, REASONING_TOKENS } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { requestCost, ILLUSTRATIVE_PRICES } from '../../engine/cost.js';
import { PEN_PUZZLE } from '../prompt-presets.js';

const ask = async (content, opts = {}) => {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }).chatSync({ messages: [{ role: 'user', content }], ...opts });
};
const costOf = (u) => requestCost({ inputTokens: u.input_tokens, outputTokens: u.output_tokens, ...ILLUSTRATIVE_PRICES }).total;

export default {
  id: 'reasoning-models',
  topic: 10,
  title: 'Reasoning Models',
  track: 'llm',
  level: 'beginner',
  module: 2,
  minutes: 25,
  summary: 'Models trained to think before they answer: they generate hidden reasoning tokens first. Much better at maths, code and planning — and slower and more expensive, because you pay for the thinking.',
  objectives: [
    'Explain what a reasoning model does differently from a standard model.',
    'Account for hidden reasoning tokens in cost, latency and max_tokens.',
    'Choose between a standard model and a reasoning model (and an effort level) for a task.',
  ],
  prerequisites: ['chain-of-thought'],
  related: ['chain-of-thought', 'model-routing', 'token-pricing', 'time-to-first-token', 'cost-optimization', 'planning'],
  keyTerms: [
    { term: 'reasoning model', definition: 'A model trained to produce a long internal chain of thought before its final answer.' },
    { term: 'reasoning tokens', definition: 'The tokens a reasoning model generates while thinking. They are usually hidden from you but billed as output tokens.' },
    { term: 'reasoning effort', definition: 'A setting some APIs offer (for example low, medium, high) that controls how much a model may think before answering.' },
    { term: 'test-time compute', definition: 'Spending more computation when answering (at inference), rather than only during training, to get better answers.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Ask two colleagues a tricky question. One answers instantly — often right, sometimes confidently wrong. The other says "give me a minute", works it out on paper, and comes back later with an answer that is far more often right. You also pay the second one for that minute.' },
      { type: 'p', text: 'A [[reasoning model]] is the second colleague: it thinks before it answers. Slower and more expensive, but much better at maths, code and multi-step planning.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The "thinking" is text the model generates — [[reasoning tokens]] — just like chain of thought. The difference is that the model was trained to do it well, does it automatically, and the provider usually hides it (or shows only a summary).' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A reasoning model is a language model with extra training that rewards working through problems before answering. When you send a request it:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Reads', detail: 'Your prompt, as usual.' },
          { label: '2. Thinks', detail: 'Generates many reasoning tokens: tries approaches, checks them, backtracks.' },
          { label: '3. Answers', detail: 'Writes the final, visible answer.' },
        ],
      },
      { type: 'p', text: 'Many APIs let you set a [[reasoning effort]] — how much thinking is allowed. Providers differ in what they return: some hide the reasoning completely, some return a summary, and open-weight reasoning models can show it in full. In nearly all cases the reasoning tokens are **billed as output tokens**.' },
    ],
    whyNeeded: [
      { type: 'p', text: '[Chain-of-thought prompting](#/lesson/chain-of-thought) showed that writing steps helps. Reasoning models go further: they are trained to reason well — to break problems down, verify intermediate results and correct mistakes — so you get that benefit without engineering the prompt, and on much harder problems than a "think step by step" can reach.' },
      { type: 'p', text: 'This is a way of spending [[test-time compute]]: instead of only making models bigger, let them compute more when the question is hard.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The notebook-and-pen puzzle goes to the Mock LLM in standard mode and with reasoning effort "high". Compared with standard mode, what happens to the cost of the request (illustrative prices)?',
        checkId: 'reasoning-cost',
        options: [
          { text: 'About the same — the visible answer is the same length', explain: 'The visible answer is the same short sentence, but you also pay for 1,800 hidden reasoning tokens.' },
          { text: 'Roughly double', explain: 'Much more than double: hidden reasoning dwarfs the short visible answer.' },
          { text: 'Over 100 times more', correct: true, explain: 'Right: 1,806 output tokens instead of 6, so about 134× the cost here. Correct answer, very different bill.' },
        ],
      },
    ],
    underTheHood: [
      {
        type: 'worked',
        title: 'Standard vs reasoning on the puzzle (simulated)',
        checkId: 'effort-table',
        steps: [
          { text: 'Standard: answer "₹10" (wrong); output tokens', value: '6' },
          { text: 'Reasoning low: answer "₹5"; output tokens (150 hidden)', value: '156' },
          { text: 'Reasoning medium: output tokens (600 hidden)', value: '606' },
          { text: 'Reasoning high: output tokens (1,800 hidden)', value: '1,806' },
          { text: 'Simulated time to first visible token: standard vs high', value: '266 ms vs 42,198 ms' },
        ],
        result: 'All reasoning levels get it right; even "low" was enough for this puzzle. Higher effort only adds cost and waiting here.',
      },
      { type: 'label', kind: 'illustrative' },
      {
        type: 'list',
        items: [
          '**Latency:** the thinking happens before the first visible token, so users wait longer before anything appears — streaming can’t hide it.',
          '**max_tokens includes reasoning.** If the budget is smaller than the thinking, you can get an empty answer with finish reason "length" (try it in the playground).',
          '**Temperature and other sampling settings** are fixed or limited on some reasoning models — check the provider’s docs.',
          '**Prompts can be simpler.** Reasoning models usually do better with a clear goal and constraints than with step-by-step instructions on how to think.',
        ],
      },
      { type: 'callout', kind: 'note', title: 'Principle vs product', text: 'The token numbers above come from the course’s Mock LLM. Real reasoning models decide how long to think per problem, and the counts vary widely from request to request.' },
    ],
    visual: [
      { type: 'p', text: 'The same puzzle in standard mode and at two reasoning efforts. Compare correctness, output tokens, time to first token and cost.' },
      { type: 'viz', id: 'prompts', options: { preset: 'reasoning' } },
    ],
    code: [
      { type: 'p', text: 'In the playground, add `reasoning: { effort }` to a request. `usage.reasoning_tokens` shows the hidden tokens; `reasoning_summary` holds a short summary.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'rm-efforts',
            title: 'Compare effort levels',
            description: 'Correctness, tokens, time and cost.',
            code: `const puzzle = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';
for (const effort of [null, 'low', 'medium', 'high']) {
  const r = await ai.chat({ messages: [{ role: 'user', content: puzzle }], ...(effort ? { reasoning: { effort } } : {}) });
  const cost = ai.cost(r.usage).total;
  console.log((effort ?? 'standard').padEnd(8), r.content.padEnd(20), 'out', String(r.usage.output_tokens).padStart(5), ' first token', r.latency.ttft_ms, 'ms  $' + cost.toFixed(5));
}
`,
          },
          {
            id: 'rm-budget',
            title: 'The max_tokens trap',
            description: 'Hidden reasoning can use up the whole output budget.',
            code: `const puzzle = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';
const tight = await ai.chat({ messages: [{ role: 'user', content: puzzle }], reasoning: { effort: 'high' }, max_tokens: 1000 });
console.log('answer:', JSON.stringify(tight.content), '| finish:', tight.finish_reason, '| reasoning tokens:', tight.usage.reasoning_tokens);

const roomy = await ai.chat({ messages: [{ role: 'user', content: puzzle }], reasoning: { effort: 'high' }, max_tokens: 4000 });
console.log('answer:', roomy.content, '| finish:', roomy.finish_reason);
console.log('summary:', roomy.reasoning_summary);
`,
          },
          {
            id: 'rm-overkill',
            title: 'Overkill on easy tasks',
            description: 'Same answer, many more tokens.',
            code: `const plain = await ai.chat({ messages: [{ role: 'user', content: 'Name a fruit' }], temperature: 0 });
const thinking = await ai.chat({ messages: [{ role: 'user', content: 'Name a fruit' }], temperature: 0, reasoning: { effort: 'medium' } });
console.log(plain.content, plain.usage.output_tokens, 'output tokens');
console.log(thinking.content, thinking.usage.output_tokens, 'output tokens');
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — a reasoning request:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const res = await ai.chat({
  messages,
  reasoning: { effort: 'low' },
  max_tokens: 4000,
});
const billedOutput = res.usage.output_tokens; // includes reasoning_tokens`,
        notes: [
          { line: 3, text: 'Start low; raise effort only if accuracy on your test set requires it.' },
          { line: 4, text: 'Leave room for thinking plus the answer, or the answer may be cut off or empty.' },
          { line: 6, text: 'Cost estimates must use the billed output tokens, not the length of the visible text.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['', 'Standard model', 'Reasoning model'],
        rows: [
          ['Good at', 'Fast replies, writing, extraction, simple Q&A', 'Maths, code, multi-step planning, tricky logic'],
          ['Latency', 'Low; first token quickly', 'Higher; thinking happens before the first visible token'],
          ['Cost per request', 'Lower', 'Higher and more variable (hidden tokens)'],
          ['Prompting', 'Benefits from step-by-step instructions on hard tasks', 'Prefers a clear goal; reasons by itself'],
        ],
      },
      { type: 'p', text: 'A common production pattern is to send most requests to a fast standard model and route only the hard ones to a reasoning model ([Model Routing](#/lesson/model-routing)).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Using a reasoning model for everything** — paying for thinking on greetings and simple lookups.',
          '**Estimating cost from the visible answer** — the hidden reasoning tokens are billed too.',
          '**A max_tokens that is too small** — empty or cut-off answers.',
          '**Over-prescribing the thinking** with long step-by-step instructions, which can make results worse.',
          '**Expecting fast first tokens** for chat UIs — show a "thinking…" state instead.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Reasoning models generate hidden reasoning tokens before answering — trained chain of thought.',
          'They are better on hard multi-step problems, and slower and costlier because the thinking is billed as output.',
          'max_tokens must leave room for the thinking; the first visible token comes later.',
          'Use them where accuracy on hard problems matters; route easy requests to standard models.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'rm-which-task',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which task needs a reasoning model?',
      task: 'Which of these Acme tasks is the best fit for a reasoning model?',
      expected: 'The task with multi-step problem solving.',
      options: [
        { text: 'Translating a shipping notice into Hindi', why: 'A standard model handles translation well and faster.' },
        { text: 'Planning delivery routes for 40 orders with time windows and van capacities', correct: true, why: 'Many interacting constraints — exactly where thinking first pays off.' },
        { text: 'Replying "Thanks, we received your message!"', why: 'Nothing to reason about.' },
      ],
      hints: ['Where would a person need scratch paper?'],
      solution: { explanation: 'Constrained planning benefits; translation and canned replies don’t.' },
    },
    {
      id: 'rm-cost',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Cost with hidden tokens',
      task: 'A request uses 200 input tokens and returns a 100-token answer after **900 reasoning tokens**. At illustrative prices of **$1 per million input** and **$4 per million output** tokens, what does it cost in dollars?',
      expected: 'Dollars.',
      answer: 0.0042,
      tolerance: 0.000001,
      verify: () => requestCost({ inputTokens: 200, outputTokens: 1000, inputPricePerMillion: 1, outputPricePerMillion: 4 }).total,
      hints: ['Billed output = answer + reasoning = 1,000 tokens.', 'Input: 200 × $1/1M; output: 1,000 × $4/1M.'],
      solution: { explanation: '0.0002 + 0.0040 = **$0.0042**. Counting only the visible 100 tokens would give $0.0006 — 7× too low.' },
    },
    {
      id: 'rm-ratio',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How much more does "high" cost?',
      task: 'Using the Mock LLM and illustrative prices, how many times more does the puzzle cost with reasoning effort "high" than in standard mode? Round to the nearest whole number.',
      expected: 'A ratio.',
      answer: 134,
      tolerance: 0.5,
      verify: async () => costOf((await ask(PEN_PUZZLE, { reasoning: { effort: 'high' } })).usage) / costOf((await ask(PEN_PUZZLE)).usage),
      hints: ['Run the "Compare effort levels" example.', 'Divide the high cost by the standard cost.'],
      solution: { explanation: '≈ $0.00725 / $0.000054 ≈ **134×**.' },
    },
    {
      id: 'rm-routing',
      type: 'design',
      difficulty: 'medium',
      title: 'One model or two?',
      task: 'Acme’s assistant gets 50,000 messages a day. About 95% are simple ("Where is my order?"), 5% need multi-step calculations (partial refunds, warranty pro-rating). What setup is most sensible?',
      expected: 'The setup balancing cost and accuracy.',
      options: [
        { text: 'A reasoning model at high effort for every message', why: 'Accurate, but you pay for thinking on 47,500 simple messages and everyone waits longer.' },
        { text: 'A standard model for everything, with "think step by step" added to every prompt', why: 'Adds tokens to every simple message and may still miss the hard cases.' },
        { text: 'A standard model by default, routing the hard 5% to a reasoning model', correct: true, why: 'Fast and cheap for most traffic, strong where it matters.' },
      ],
      hints: ['Where does the extra cost actually buy something?'],
      solution: { explanation: 'Route by difficulty ([Model Routing](#/lesson/model-routing)).' },
    },
    {
      id: 'rm-build-cheapest',
      type: 'build',
      difficulty: 'hard',
      title: 'Find the cheapest effort that works',
      task: 'Write `cheapestCorrect(question, isCorrect)` that tries efforts in order **"low", "medium", "high"** (each with `max_tokens: 4000`) and returns the first effort whose answer passes `isCorrect(content)`, or `null` if none do.',
      expected: 'For the pen puzzle with a check for "₹5", it returns "low".',
      starter: `async function cheapestCorrect(question, isCorrect) {
  // your code here
}

const puzzle = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';
console.log(await cheapestCorrect(puzzle, (text) => /₹5\\b/.test(text)));
`,
      checkCode: `if (typeof cheapestCorrect !== 'function') ai.check('defines cheapestCorrect()', false, 'Define async function cheapestCorrect(question, isCorrect).');
else {
  const puzzle = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';
  ai.checkEqual('finds the cheapest working effort', await cheapestCorrect(puzzle, (t) => /₹5\\b/.test(t)), 'low');
  ai.checkEqual('returns null when nothing passes', await cheapestCorrect(puzzle, () => false), null);
}`,
      hints: ['Loop over ["low", "medium", "high"].', 'ai.chat({ messages: [{ role: "user", content: question }], reasoning: { effort }, max_tokens: 4000 })', 'Return effort as soon as isCorrect(res.content) is true.'],
      solution: {
        explanation: 'Measure, then pick the least effort that meets your bar — the same idea teams apply across a whole test set.',
        code: `async function cheapestCorrect(question, isCorrect) {
  for (const effort of ['low', 'medium', 'high']) {
    const res = await ai.chat({ messages: [{ role: 'user', content: question }], reasoning: { effort }, max_tokens: 4000 });
    if (isCorrect(res.content)) return effort;
  }
  return null;
}

const puzzle = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';
console.log(await cheapestCorrect(puzzle, (text) => /₹5\\b/.test(text)));
`,
      },
    },
    {
      id: 'rm-fix-empty',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: blank answers',
      task: 'Users see blank replies from the reasoning model. Fix `solve` so it returns the actual answer (keep reasoning effort "high").',
      expected: 'solve(puzzle) returns "The pen costs ₹5."',
      starter: `async function solve(question) {
  const res = await ai.chat({
    messages: [{ role: 'user', content: question }],
    reasoning: { effort: 'high' },
    max_tokens: 500, // keep answers short
  });
  return res.content;
}

console.log(JSON.stringify(await solve('A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?')));
`,
      checkCode: `if (typeof solve !== 'function') ai.check('defines solve()', false, 'Keep the function name.');
else {
  const out = await solve('A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?');
  ai.checkEqual('returns the answer', out, 'The pen costs ₹5.');
}`,
      hints: ['Look at finish_reason and usage.reasoning_tokens of the response.', 'max_tokens covers the hidden reasoning too.'],
      solution: {
        explanation: 'The 500-token budget was used up by hidden reasoning, leaving nothing for the answer. Give enough room (or lower the effort); ask for brevity in the prompt instead.',
        code: `async function solve(question) {
  const res = await ai.chat({
    messages: [{ role: 'user', content: question }],
    reasoning: { effort: 'high' },
    max_tokens: 4000,
  });
  return res.content;
}

console.log(JSON.stringify(await solve('A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?')));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'How are a reasoning model’s hidden reasoning tokens usually billed?',
      options: [
        { text: 'Not at all, since you can’t see them', explain: 'Hidden doesn’t mean free.' },
        { text: 'As output tokens', correct: true, explain: 'Usually at the output price, often the most expensive.' },
        { text: 'As input tokens', explain: 'They are generated by the model, so they count as output.' },
      ],
    },
    {
      question: 'Why does a reasoning model’s first visible token arrive later?',
      options: [
        { text: 'It thinks (generates reasoning tokens) before writing the answer', correct: true, explain: 'The thinking comes first.' },
        { text: 'Its servers are slower', explain: 'The delay is mainly the reasoning itself.' },
        { text: 'It reads the prompt more carefully', explain: 'Reading the prompt (prefill) is similar; generating the thinking is what takes time.' },
      ],
    },
    {
      question: 'When is a standard model the better choice?',
      options: [
        { text: 'Simple, latency-sensitive tasks such as short replies or classification', correct: true, explain: 'Thinking adds cost and delay without improving these.' },
        { text: 'Hard maths problems', explain: 'That is where reasoning models shine.' },
        { text: 'Multi-step planning', explain: 'Reasoning models are built for this.' },
      ],
    },
  ],

  checks: [
    {
      id: 'reasoning-cost',
      compute: async () => {
        const std = await ask(PEN_PUZZLE);
        const high = await ask(PEN_PUZZLE, { reasoning: { effort: 'high' } });
        return [std.usage.output_tokens, high.usage.output_tokens, Math.round(costOf(high.usage) / costOf(std.usage))];
      },
      expected: [6, 1806, 134],
    },
    {
      id: 'effort-table',
      compute: async () => {
        const out = [];
        for (const effort of ['low', 'medium', 'high']) {
          const r = await ask(PEN_PUZZLE, { reasoning: { effort } });
          out.push([r.content, r.usage.output_tokens, r.usage.reasoning_tokens]);
        }
        const std = await ask(PEN_PUZZLE);
        const high = await ask(PEN_PUZZLE, { reasoning: { effort: 'high' } });
        return [std.content, ...out, std.latency.ttft_ms, high.latency.ttft_ms];
      },
      expected: ['The pen costs ₹10.', ['The pen costs ₹5.', 156, REASONING_TOKENS.low], ['The pen costs ₹5.', 606, 600], ['The pen costs ₹5.', 1806, 1800], 266, 42198],
    },
  ],
};
