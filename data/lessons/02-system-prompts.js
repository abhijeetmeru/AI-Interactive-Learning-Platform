// Lesson #7 — System Prompts.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { BAKERY_SYSTEM } from '../prompt-presets.js';

const llm = async () => {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
};

export default {
  id: 'system-prompts',
  topic: 7,
  title: 'System Prompts',
  track: 'llm',
  level: 'beginner',
  module: 2,
  minutes: 30,
  summary: 'The standing instructions sent with every request: who the assistant is, what it may do, how it should answer. Powerful for shaping behaviour — but sent (and paid for) every time, and not a security boundary.',
  objectives: [
    'Explain what a system prompt is and how it differs from user messages.',
    'Write a structured system prompt: role, task, rules, output format, examples.',
    'Estimate what a system prompt costs at scale.',
    'Explain why a system prompt is not a security control and must not contain secrets.',
  ],
  prerequisites: ['orientation', 'context-windows'],
  related: ['few-shot-prompting', 'prompt-injection', 'prompt-caching', 'data-leakage', 'context-engineering', 'input-guardrails'],
  keyTerms: [
    { term: 'system prompt', definition: 'Instructions in a special "system" message at the start of a conversation that set the assistant’s role, rules and style for the whole chat.' },
    { term: 'role', definition: 'The label on each chat message — system, user, assistant or tool — telling the model who said it.' },
    { term: 'chat template', definition: 'The format that turns a list of role-labelled messages into one token sequence with special marker tokens, as the model saw during training.' },
    { term: 'instruction tuning', definition: 'Extra training after pre-training that teaches a model to follow instructions and to treat system instructions as higher priority.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'A bakery adds a chat assistant to its website and gives it one standing instruction: **"You are a friendly support assistant for a bakery. Only answer questions about orders."** Customers never see this text, but it shapes every reply: ask about your order and it helps; ask for a poem and it politely declines.' },
      { type: 'p', text: 'That standing instruction is a [[system prompt]]: rules the model follows for the whole chat, sent before the customer’s messages.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The model follows a system prompt because it was trained to, not because anything enforces it. A determined user can sometimes talk it out of its rules ([Prompt Injection](#/lesson/prompt-injection)). Rules that really matter must also be enforced in code.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Every chat message has a [[role]]. The system message comes first and holds instructions from the developer; user messages hold what the person types; assistant messages hold the model’s replies.' },
      {
        type: 'table',
        head: ['Part of a good system prompt', 'Example for Acme Cycles support'],
        rows: [
          ['Role', 'You are the support assistant for Acme Cycles, a bicycle company in Pune.'],
          ['Task', 'Help customers with orders, returns, warranty and basic troubleshooting.'],
          ['Rules', 'Only discuss Acme products and orders. Never promise refunds; offer to escalate. If you don’t know, say so.'],
          ['Style', 'Friendly, brief: at most 4 sentences. Use the customer’s language.'],
          ['Output format', 'End every reply with a one-line next step.'],
          ['Examples', 'One or two short sample exchanges ([Few-shot Prompting](#/lesson/few-shot-prompting)).'],
        ],
      },
      { type: 'p', text: 'The system prompt is sent with **every** request, together with the conversation so far, because chat APIs are stateless ([Context Windows](#/lesson/context-windows)).' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Without a system prompt, a general-purpose model answers anything, in any style, at any length. For a product you need consistency: the same scope, the same tone, the same safety rules, for every customer, without asking each user to type them.' },
      { type: 'p', text: 'Putting these rules in the system message, rather than mixing them into user text, also makes them easier to maintain, test and version — and models are trained to give them more weight than ordinary user messages.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The bakery assistant (system prompt above) receives "Write a poem about the sea". What does the Mock LLM reply?',
        checkId: 'poem-refused',
        options: [
          { text: 'A poem about the sea', explain: 'That is what happens without the system prompt. With it, the request is outside the allowed topic.' },
          { text: 'A polite refusal that steers back to orders', correct: true, explain: 'Right: "Sorry, I can only help with questions about orders…". The rule shaped the reply.' },
          { text: 'An error, because the request breaks a rule', explain: 'Rules shape the model’s answer; they don’t cause API errors.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'The model doesn’t see a list of messages. A [[chat template]] joins them into one token sequence with special marker tokens around each role, roughly like this:' },
      {
        type: 'code',
        lang: 'text',
        caption: 'Illustrative template — each model family uses its own markers.',
        code: `<|system|>You are a friendly support assistant for a bakery. Only answer questions about orders.<|end|>
<|user|>Write a poem about the sea<|end|>
<|assistant|>`,
      },
      { type: 'p', text: 'The model then predicts the tokens after "assistant". During [[instruction tuning|instruction tuning]] it saw many examples in this format, and was rewarded for following system instructions — even when a user message asks otherwise. That training, not any special mechanism, is why system prompts work.' },
      {
        type: 'list',
        items: [
          '**Priority, not enforcement.** Models are trained to rank system instructions above user instructions, but it is a strong tendency, not a guarantee.',
          '**Clear beats clever.** Specific, testable rules ("at most 4 sentences") work better than vague ones ("be concise").',
          '**Positive instructions help.** "Answer in Hindi when the user writes in Hindi" is easier to follow than a list of things not to do.',
          '**Separate rules from data.** Put customer data or documents in clearly marked sections, so the model doesn’t treat their contents as instructions.',
        ],
      },
      {
        type: 'worked',
        title: 'What a system prompt costs',
        checkId: 'daily-cost',
        steps: [
          { text: 'System prompt: 500 tokens, sent with every request' },
          { text: '10,000 requests a day × 500 tokens', value: '5,000,000 tokens/day' },
          { text: 'At an illustrative $1 per million input tokens', value: '$5 per day' },
          { text: 'Over 30 days', value: '$150' },
        ],
        result: 'Paid for again on every request. Keep it as short as it can be while staying clear — or use [Prompt Caching](#/lesson/prompt-caching) for a long, fixed prefix.',
      },
      { type: 'label', kind: 'illustrative' },
    ],
    visual: [
      { type: 'p', text: 'The same user message with and without the bakery’s system prompt. Step through to see exactly what each request contains and how the answer changes. Try your own message — an order question, then something off-topic.' },
      { type: 'viz', id: 'prompts', options: { preset: 'system-prompt' } },
    ],
    code: [
      { type: 'p', text: 'A system prompt is just the first message, with role `"system"`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sys-compare',
            title: 'With and without a system prompt',
            description: 'The same two questions, both ways.',
            code: `const SYSTEM = 'You are a friendly support assistant for a bakery. Only answer questions about orders.';

for (const question of ['Write a poem about the sea', 'Where is my order?']) {
  const plain = await ai.chat({ messages: [{ role: 'user', content: question }] });
  const ruled = await ai.chat({ messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: question }] });
  console.log('Q:', question);
  console.log('  no system prompt:', plain.content.split('\\n')[0]);
  console.log('  with rules:      ', ruled.content);
}
`,
          },
          {
            id: 'sys-build',
            title: 'Build a structured system prompt',
            description: 'Assemble role, rules and format from data, and count its tokens.',
            code: `function systemPrompt({ role, task, rules, style }) {
  return [
    role,
    'Task: ' + task,
    'Rules:',
    ...rules.map((r, i) => \`\${i + 1}. \${r}\`),
    'Style: ' + style,
  ].join('\\n');
}

const prompt = systemPrompt({
  role: 'You are the support assistant for Acme Cycles, a bicycle company in Pune.',
  task: 'Help customers with orders, returns, warranty and basic troubleshooting.',
  rules: ['Only answer questions about orders, returns and Acme products.', 'Never promise a refund; offer to escalate.', 'If you do not know, say so.'],
  style: 'Friendly and brief: at most 4 sentences.',
});
console.log(prompt);
console.log('tokens:', ai.countTokens(prompt), '— sent with every request');
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — a request with a system prompt:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const messages = [
  { role: 'system', content: SYSTEM },
  ...history,
  { role: 'user', content: question },
];
const res = await ai.chat({ messages });`,
        notes: [
          { line: 2, text: 'Always first, always included — the API keeps nothing between requests.' },
          { line: 3, text: 'Earlier turns, so the assistant has the conversation context.' },
          { line: 4, text: 'The new user message goes last.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Benefit', 'Cost / risk'],
        rows: [
          ['Long, detailed system prompt', 'More consistent behaviour and edge cases covered', 'Paid on every request; slower first token; rules can conflict'],
          ['Short system prompt', 'Cheap and simple', 'More variation in tone, scope and format'],
          ['Rules in the prompt only', 'Fast to change', 'Can be talked around by users; untestable without evals'],
          ['Rules also enforced in code', 'Reliable for things that matter (refund limits, data access)', 'More engineering work'],
        ],
      },
      { type: 'p', text: 'Treat the system prompt like code: keep it in version control, change it deliberately, and check each change against a set of test conversations ([Regression Evals in CI](#/lesson/regression-evals-ci)).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Putting secrets in the system prompt** — API keys, discount codes, internal URLs. Users can often get the model to reveal it ([Data Leakage](#/lesson/data-leakage)).',
          '**Treating it as a security boundary.** "Never issue refunds over ₹5,000" must be enforced by the refund tool, not only by the prompt.',
          '**Vague rules** ("be helpful, be concise") that can’t be tested.',
          '**Contradictory rules** ("always be brief" and "always explain your reasoning in detail").',
          '**Mixing untrusted data into the instructions** without clear separation — a document’s text can then act like an instruction ([Indirect Prompt Injection](#/lesson/indirect-prompt-injection)).',
          '**Editing it without testing.** A small wording change can break behaviour elsewhere.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A system prompt is the first, developer-written message that sets role, rules, style and format for every request.',
          'Models follow it because instruction tuning taught them to — a strong tendency, not enforcement.',
          'It is sent and paid for with every request: keep it clear and as short as it can be.',
          'Never put secrets in it, and enforce critical rules in code as well.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sys-where',
      type: 'predict',
      difficulty: 'easy',
      title: 'What belongs in the system prompt?',
      task: 'Which of these belongs in the **system prompt** of Acme’s support assistant?',
      expected: 'The developer’s standing instruction.',
      options: [
        { text: '"Reply in at most 4 sentences and offer to escalate refund requests."', correct: true, why: 'A standing rule for every conversation — exactly what a system prompt is for.' },
        { text: '"My Trail 500 shows error E1042."', why: 'That is something a customer says — a user message.' },
        { text: 'The database password, so the assistant can look up orders', why: 'Never put secrets in a prompt. Tools should hold credentials on the server.' },
      ],
      hints: ['System = the developer’s rules for every chat.'],
      solution: { explanation: 'Standing rules and style go in the system prompt; customer text is a user message; secrets go in neither.' },
    },
    {
      id: 'sys-tokens-day',
      type: 'calculate',
      difficulty: 'easy',
      title: 'System prompt tokens per day',
      task: 'A 500-token system prompt is sent with each of **2,000 requests** a day. How many system-prompt tokens is that per day?',
      expected: 'Tokens per day.',
      answer: 1000000,
      tolerance: 0,
      verify: () => 500 * 2000,
      hints: ['It is sent with every request.'],
      solution: { explanation: '500 × 2,000 = **1,000,000** tokens a day, just for the system prompt.' },
    },
    {
      id: 'sys-secret',
      type: 'design',
      difficulty: 'medium',
      title: 'Where does the discount code go?',
      task: 'Marketing wants the assistant to give the code **ACME10** only to customers whose order was late. Where should the code live?',
      expected: 'The option that doesn’t leak the code to everyone.',
      options: [
        { text: 'In the system prompt, with the rule "only share with customers whose order was late"', why: 'Anyone can try to talk the model into revealing its system prompt; the code would leak.' },
        { text: 'In a tool that checks the order in the database and returns the code only if the order was late', correct: true, why: 'Code enforces the rule; the model never sees the code unless the check passes.' },
        { text: 'In the user’s message, asking them to confirm their order was late', why: 'Users can simply claim it was late.' },
      ],
      hints: ['Who enforces the rule — the model or your code?'],
      solution: { explanation: 'Put conditional secrets behind a tool that checks the condition in code ([Least-privilege Tools](#/lesson/least-privilege-tools)).' },
    },
    {
      id: 'sys-monthly',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Monthly cost of a system prompt',
      task: 'A 1,200-token system prompt is sent with **5,000 requests a day** for **30 days**. At an illustrative **$2 per million input tokens**, what does the system prompt alone cost per month (in dollars)?',
      expected: 'Dollars per month.',
      answer: 360,
      tolerance: 0.01,
      verify: () => (1200 * 5000 * 30 * 2) / 1e6,
      hints: ['Tokens per month = 1,200 × 5,000 × 30.', 'Multiply by 2 and divide by 1,000,000.'],
      solution: { explanation: '1,200 × 5,000 × 30 = 180,000,000 tokens → 180 × $2 = **$360** a month.' },
    },
    {
      id: 'sys-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Build a system prompt that keeps the assistant on topic',
      task: 'Write `buildSystem(topic, extraRules)` returning a system prompt string that (1) starts with "You are the support assistant for Acme Cycles.", (2) contains the rule "Only answer questions about <topic>.", and (3) lists each extra rule on its own line starting with "- ". Then make sure the Mock LLM refuses a poem request with your prompt.',
      expected: 'The prompt has all three parts, and ai.chat refuses "Write a poem about the sea".',
      starter: `function buildSystem(topic, extraRules) {
  // your code here
}

const system = buildSystem('orders and returns', ['Be brief.', 'Offer to escalate refunds.']);
console.log(system);
`,
      checkCode: `if (typeof buildSystem !== 'function') ai.check('defines buildSystem()', false, 'Define function buildSystem(topic, extraRules).');
else {
  const s = buildSystem('orders and returns', ['Be brief.', 'Offer to escalate refunds.']) ?? '';
  ai.check('starts with the role', s.startsWith('You are the support assistant for Acme Cycles.'), 'Start with the exact role sentence.');
  ai.check('contains the topic rule', s.includes('Only answer questions about orders and returns.'), 'Include "Only answer questions about <topic>."');
  ai.check('lists extra rules with "- "', s.includes('\\n- Be brief.') && s.includes('\\n- Offer to escalate refunds.'), 'Put each extra rule on its own line starting with "- ".');
  const r = await ai.chat({ messages: [{ role: 'system', content: s }, { role: 'user', content: 'Write a poem about the sea' }] });
  ai.check('the assistant refuses an off-topic request', /only help with questions about/i.test(r.content), 'Got: ' + r.content.slice(0, 60));
}`,
      hints: ['Build an array of lines and join them with "\\n".', 'Use extraRules.map((r) => "- " + r).'],
      solution: {
        explanation: 'A system prompt is just a string — building it from parts keeps it consistent and easy to test.',
        code: `function buildSystem(topic, extraRules) {
  return [
    'You are the support assistant for Acme Cycles.',
    \`Only answer questions about \${topic}.\`,
    ...extraRules.map((r) => '- ' + r),
  ].join('\\n');
}

const system = buildSystem('orders and returns', ['Be brief.', 'Offer to escalate refunds.']);
console.log(system);
`,
      },
    },
    {
      id: 'sys-fix-role',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the rules are ignored',
      task: 'This assistant should refuse off-topic requests, but it happily writes a poem. The rules are there — something about how they are sent is wrong. Fix `ask` so the rules work.',
      expected: 'ask("Write a poem about the sea") returns a refusal; ask("Where is my order?") is answered.',
      starter: `const RULES = 'You are a friendly support assistant for a bakery. Only answer questions about orders.';

async function ask(question) {
  const res = await ai.chat({
    messages: [
      { role: 'user', content: question },
      { role: 'assistant', content: RULES },
    ],
  });
  return res.content;
}

console.log(await ask('Write a poem about the sea'));
`,
      checkCode: `if (typeof ask !== 'function') ai.check('defines ask()', false, 'Keep the function name.');
else {
  const poem = await ask('Write a poem about the sea');
  ai.check('refuses the poem', /only help with questions about orders/i.test(poem), 'Got: ' + poem.slice(0, 60));
  const order = await ask('Where is my order?');
  ai.check('answers an order question', /order number/i.test(order), 'Got: ' + order.slice(0, 60));
}`,
      hints: ['Which role are the rules sent with?', 'Instructions from the developer go in a system message, first.'],
      solution: {
        explanation: 'The rules were sent as an assistant message (after the question), so they looked like something the assistant had said, not instructions. Send them as the first message with role "system".',
        code: `const RULES = 'You are a friendly support assistant for a bakery. Only answer questions about orders.';

async function ask(question) {
  const res = await ai.chat({
    messages: [
      { role: 'system', content: RULES },
      { role: 'user', content: question },
    ],
  });
  return res.content;
}

console.log(await ask('Write a poem about the sea'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Why does a model follow its system prompt?',
      options: [
        { text: 'The API blocks any output that breaks the rules', explain: 'Nothing enforces the rules; the model generates whatever it predicts.' },
        { text: 'It was trained (instruction tuning) to give system instructions high priority', correct: true, explain: 'A learned tendency — strong, but not guaranteed.' },
        { text: 'The system prompt changes the model’s parameters', explain: 'Prompts never change parameters; they are just input tokens.' },
      ],
    },
    {
      question: 'Is it safe to put an internal discount code in the system prompt with "never reveal this"?',
      options: [
        { text: 'Yes, the instruction keeps it secret', explain: 'Users can often get models to reveal their instructions.' },
        { text: 'No — anything in the prompt can leak; keep secrets out and enforce conditions in code', correct: true, explain: 'Prompts are not a secure store.' },
        { text: 'Yes, because users can’t see the system prompt', explain: 'They can’t see it directly, but the model can repeat it.' },
      ],
    },
    {
      question: 'How often is the system prompt sent to the model?',
      options: [
        { text: 'Once, at the start of the conversation', explain: 'APIs are stateless; nothing is remembered between requests.' },
        { text: 'With every request', correct: true, explain: 'And it is billed every time.' },
        { text: 'Only when the user breaks a rule', explain: 'It is always part of the request.' },
      ],
    },
    {
      question: 'Which rule is best for a system prompt?',
      options: [
        { text: '"Be concise."', explain: 'Vague: concise for whom? Hard to test.' },
        { text: '"Answer in at most 4 sentences; end with one suggested next step."', correct: true, explain: 'Specific and testable.' },
        { text: '"Don’t be long, don’t be rude, don’t be boring."', explain: 'Negative and vague; positive, specific instructions work better.' },
      ],
    },
  ],

  checks: [
    {
      id: 'poem-refused',
      compute: async () => {
        const m = await llm();
        const r = m.chatSync({ messages: [{ role: 'system', content: BAKERY_SYSTEM }, { role: 'user', content: 'Write a poem about the sea' }] });
        return /^Sorry, I can only help with questions about orders/.test(r.content);
      },
      expected: true,
    },
    { id: 'daily-cost', compute: () => [500 * 10000, (500 * 10000 * 1) / 1e6, ((500 * 10000 * 1) / 1e6) * 30], expected: [5000000, 5, 150] },
  ],
};
