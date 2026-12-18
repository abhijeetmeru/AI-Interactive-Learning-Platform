// Lesson #9 — Chain of Thought.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { PEN_PUZZLE } from '../prompt-presets.js';

const run = async (content) => {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }).chatSync({ messages: [{ role: 'user', content }] });
};

export default {
  id: 'chain-of-thought',
  topic: 9,
  title: 'Chain of Thought',
  track: 'llm',
  level: 'beginner',
  module: 2,
  minutes: 25,
  summary: 'Ask the model to work through a problem step by step before answering. Writing the steps gives it room to compute — fewer tempting-but-wrong answers on multi-step problems, at the cost of more tokens and time.',
  objectives: [
    'Explain chain-of-thought prompting and why written steps help a next-token predictor.',
    'Use zero-shot ("think step by step") and few-shot chain of thought.',
    'Extract the final answer reliably from a reasoned response.',
    'Weigh the accuracy gain against extra tokens and latency.',
  ],
  prerequisites: ['few-shot-prompting'],
  related: ['reasoning-models', 'few-shot-prompting', 'structured-outputs', 'hallucinations', 'planning'],
  keyTerms: [
    { term: 'chain of thought', definition: 'Intermediate reasoning steps the model writes before its final answer; also the prompting technique that asks for them.' },
    { term: 'zero-shot chain of thought', definition: 'Adding an instruction such as "Think step by step" without examples.' },
    { term: 'answer extraction', definition: 'Pulling the final answer out of a longer reasoned response, e.g. from a fixed "Answer:" line.' },
    { term: 'self-consistency', definition: 'Sampling several independent chains of thought and taking the most common final answer.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: '**"A notebook and a pen cost ₹110 together. The notebook costs ₹100 more than the pen. How much does the pen cost?"**' },
      { type: 'p', text: 'Most people’s first instinct is ₹10. Check it: the notebook would be ₹110, and together ₹120 — wrong. Work it out step by step instead: if the pen costs x, the notebook costs x + 100, so x + x + 100 = 110, 2x = 10, and **the pen costs ₹5**.' },
      { type: 'p', text: 'Models fall for the same trap. Asking them to write the steps first — [[chain of thought]] — often fixes it.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Whether a real model gets this particular puzzle right depends on the model; strong models now solve it directly. The general effect is well established on harder multi-step problems: written steps improve accuracy for many models.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Chain-of-thought (CoT) prompting asks the model to show intermediate steps before the final answer. Two common forms, both described in 2022 research papers:' },
      {
        type: 'table',
        head: ['Form', 'How'],
        rows: [
          ['[[zero-shot chain of thought|Zero-shot CoT]]', 'Add an instruction like "Think step by step" (or "Let’s think step by step") to the question.'],
          ['Few-shot CoT', 'Include worked examples whose answers show the reasoning steps, so the model copies the pattern ([Few-shot Prompting](#/lesson/few-shot-prompting)).'],
        ],
      },
      { type: 'p', text: 'The output is longer: steps first, then the answer. Your code then needs [[answer extraction]] — a reliable way to find the final answer in that text.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'A model produces one token at a time, with a fixed amount of computation per token. If the very next token must be the answer, all the "thinking" has to happen inside that single step — and the model may go with the most familiar-looking number.' },
      { type: 'p', text: 'Writing intermediate steps gives the model more tokens of computation, and each written step becomes context for the next: "2x = 10" is right there when it writes "x = 5". The text works like scratch paper.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The Mock LLM gets the notebook-and-pen puzzle (a) as is and (b) with "Think step by step." added. What does it answer?',
        checkId: 'cot-answers',
        options: [
          { text: '(a) ₹5 and (b) ₹5', explain: 'Asked directly, it gives the tempting answer — like many people do.' },
          { text: '(a) ₹10 and (b) ₹5', correct: true, explain: 'Right. Directly it says ₹10; with steps it sets up x + (x + 100) = 110 and gets ₹5.' },
          { text: '(a) ₹10 and (b) ₹10', explain: 'The step-by-step version catches the mistake.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'The step-by-step answer from the Mock LLM:' },
      {
        type: 'code',
        lang: 'text',
        code: `Let's work it out step by step.
1. Let the pen cost x. Then the notebook costs x + 100.
2. Together: x + (x + 100) = 110, so 2x = 10.
3. x = 5.
4. Check: ₹105 + ₹5 = ₹110 ✓
The pen costs ₹5.`,
      },
      { type: 'label', kind: 'simulated' },
      {
        type: 'worked',
        title: 'What the steps cost',
        checkId: 'cot-cost',
        steps: [
          { text: 'Direct answer: output tokens', value: '6' },
          { text: 'Step-by-step answer: output tokens', value: '76' },
          { text: 'Simulated total time, direct', value: '406 ms' },
          { text: 'Simulated total time, step by step', value: '2,079 ms' },
        ],
        result: 'About 13× more output tokens and 5× more time here. Output tokens are usually the expensive ones.',
      },
      {
        type: 'list',
        items: [
          '**Ask for a fixed final line.** "End with a line: Answer: <number>" makes extraction a simple pattern match.',
          '**Take the last answer, not the first number.** Steps are full of numbers ("1.", "2x = 10").',
          '**[[self-consistency|Self-consistency]].** At a temperature above 0, sample several chains and take the most common final answer — more reliable, and more expensive.',
          '**Steps are not a window into the model.** The written reasoning can look convincing yet not be how the answer was actually produced, and it can contain errors. Check the answer, not just the explanation.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Direct versus step by step on the same puzzle. Change the numbers (for example ₹1.10 total and ₹1.00 more) and step through again.' },
      { type: 'viz', id: 'prompts', options: { preset: 'chain-of-thought' } },
    ],
    code: [
      { type: 'p', text: 'Ask for steps, then extract the final answer from the last line.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'cot-compare',
            title: 'Direct vs step by step',
            description: 'Compare answers, tokens and time.',
            code: `const puzzle = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';

const direct = await ai.chat({ messages: [{ role: 'user', content: puzzle }] });
const steps = await ai.chat({ messages: [{ role: 'user', content: puzzle + ' Think step by step.' }] });

console.log('DIRECT:', direct.content);
console.log('STEP BY STEP:\\n' + steps.content);
console.log('output tokens:', direct.usage.output_tokens, 'vs', steps.usage.output_tokens);
console.log('time (simulated):', direct.latency.total_ms, 'ms vs', steps.latency.total_ms, 'ms');
`,
          },
          {
            id: 'cot-extract',
            title: 'Extract the final answer',
            description: 'Take the number from the last line, not the first number in the text.',
            code: `const res = await ai.chat({ messages: [{ role: 'user', content: 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost? Think step by step.' }] });

const firstNumber = Number(res.content.match(/\\d+(\\.\\d+)?/)[0]);          // wrong approach
const lastLine = res.content.trim().split('\\n').at(-1);
const finalAnswer = Number(lastLine.match(/(\\d+(?:\\.\\d+)?)\\D*$/)[1]);      // number at the end of the last line

console.log('first number in the text:', firstNumber);
console.log('final answer:', finalAnswer);
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the extraction:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const lastLine = text.trim().split('\\n').at(-1);
const match = lastLine.match(/(\\d+(?:\\.\\d+)?)\\D*$/);
const answer = match ? Number(match[1]) : null;`,
        notes: [
          { line: 1, text: 'The final answer is on the last line — because the prompt asked for it there.' },
          { line: 2, text: 'The last number on that line (digits, optional decimals), ignoring trailing text like "." or "rupees".' },
          { line: 3, text: 'Return null rather than guessing when no answer is found — and log it.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Use chain of thought for…', 'Skip it for…'],
        rows: [
          ['Multi-step maths and logic', 'Simple lookups and classification'],
          ['Planning and decisions with several conditions', 'Latency-critical replies (autocomplete, chat greetings)'],
          ['Problems where a tempting shortcut answer exists', 'Strict JSON outputs — unless the schema has a separate field for reasoning'],
        ],
      },
      { type: 'p', text: '[Reasoning models](#/lesson/reasoning-models) do this internally, trained to reason before answering. With them, asking for visible steps is usually unnecessary.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Parsing the whole response as the answer** — or grabbing the first number.',
          '**Using CoT everywhere** — paying for tokens and latency on tasks that don’t need it.',
          '**Trusting the explanation because it reads well.** Steps can contain errors or be after-the-fact rationalisations.',
          '**Showing raw reasoning to customers** — it can be long, confusing or contradict the final answer. Usually show only the answer.',
          '**Breaking structured output** by asking for steps and pure JSON at the same time. Give the reasoning its own field.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Chain of thought = writing intermediate steps before the answer ("Think step by step", or examples with steps).',
          'Steps give the model more computation and put intermediate results in its context.',
          'Ask for a fixed final line and extract the last answer, not the first number.',
          'More tokens and time: use it for multi-step problems, not for simple tasks.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'cot-bat-ball',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Solve it step by step',
      task: 'A bat and a ball cost $1.10 together. The bat costs $1.00 more than the ball. How much does the ball cost, in dollars?',
      expected: 'A dollar amount.',
      answer: 0.05,
      tolerance: 0.0001,
      verify: () => (1.1 - 1.0) / 2,
      hints: ['Let the ball cost x; the bat costs x + 1.00.', 'x + (x + 1.00) = 1.10.'],
      solution: { explanation: '2x + 1.00 = 1.10 → 2x = 0.10 → x = **$0.05** (not the tempting $0.10).' },
    },
    {
      id: 'cot-direct',
      type: 'predict',
      difficulty: 'easy',
      title: 'Asked directly',
      task: 'Asked the notebook-and-pen puzzle with no instruction to show steps, what does the Mock LLM answer?',
      expected: 'The Mock LLM’s direct answer.',
      options: [
        { text: '"The pen costs ₹10."', correct: true, why: 'The intuitive 110 − 100 — and wrong.' },
        { text: '"The pen costs ₹5."', why: 'Correct, but the direct answer takes the shortcut.' },
        { text: 'A step-by-step working', why: 'Steps only appear when asked for (or with a reasoning model).' },
      ],
      verify: async () => `"${(await run(PEN_PUZZLE)).content}"`,
      hints: ['What is the tempting shortcut?'],
      solution: { explanation: 'Without steps it answers ₹10, the classic intuitive error.' },
    },
    {
      id: 'cot-overhead',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Extra output tokens',
      task: 'How many **more output tokens** does the Mock LLM’s step-by-step answer to the puzzle use than its direct answer? Measure it in the playground (example "Direct vs step by step").',
      expected: 'A number of tokens.',
      answer: 70,
      tolerance: 0,
      verify: async () => (await run(`${PEN_PUZZLE} Think step by step.`)).usage.output_tokens - (await run(PEN_PUZZLE)).usage.output_tokens,
      hints: ['Compare steps.usage.output_tokens with direct.usage.output_tokens.'],
      solution: { explanation: '76 − 6 = **70** extra output tokens for this one answer.' },
    },
    {
      id: 'cot-when',
      type: 'design',
      difficulty: 'medium',
      title: 'Where is chain of thought worth it?',
      task: 'Which Acme feature benefits most from chain-of-thought prompting?',
      expected: 'The feature with a multi-step problem.',
      options: [
        { text: 'Labelling a support ticket as Bug, Billing or Question', why: 'A quick classification; steps add cost and little accuracy.' },
        { text: 'Working out a partial refund from the price, a discount, days used and the returns policy', correct: true, why: 'Several dependent calculations — exactly where written steps help.' },
        { text: 'Greeting a customer at the start of a chat', why: 'Latency matters and there is nothing to reason about.' },
      ],
      hints: ['Which task has several steps that depend on each other?'],
      solution: { explanation: 'Multi-step calculations benefit; quick classifications and greetings don’t.' },
    },
    {
      id: 'cot-build-extract',
      type: 'build',
      difficulty: 'hard',
      title: 'Write an answer extractor',
      task: 'Write `finalAnswer(text)` returning the **last number** on the **last non-empty line** of `text` as a Number (decimals allowed), or `null` if that line has no number.',
      expected: 'finalAnswer("1. x + 3 = 5\\n2. x = 2\\nThe answer is 2.") === 2; finalAnswer("No idea") === null.',
      starter: `function finalAnswer(text) {
  // your code here
}

console.log(finalAnswer('1. Let x be the pen.\\n2. 2x = 10\\nThe pen costs ₹5.'));
`,
      checkCode: `if (typeof finalAnswer !== 'function') ai.check('defines finalAnswer()', false, 'Define function finalAnswer(text).');
else {
  ai.checkEqual('last line, last number', finalAnswer('1. Let x be the pen.\\n2. 2x = 10\\nThe pen costs ₹5.'), 5);
  ai.checkEqual('decimals', finalAnswer('Step 1\\nThe ball costs $0.05'), 0.05);
  ai.checkEqual('ignores trailing blank lines', finalAnswer('2x = 10\\nAnswer: 5\\n\\n'), 5);
  ai.checkEqual('null when there is no number', finalAnswer('I am not sure.'), null);
  const res = await ai.chat({ messages: [{ role: 'user', content: 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost? Think step by step.' }] });
  ai.checkEqual('works on the Mock LLM\\'s reasoning', finalAnswer(res.content), 5);
}`,
      hints: ['text.trim().split("\\n") gives the lines; .at(-1) the last.', 'A regex for numbers: /\\d+(\\.\\d+)?/g — take the last match.'],
      solution: {
        explanation: 'Trim, take the last line, find all numbers on it and return the last one.',
        code: `function finalAnswer(text) {
  const last = text.trim().split('\\n').at(-1) ?? '';
  const numbers = last.match(/\\d+(?:\\.\\d+)?/g);
  return numbers ? Number(numbers.at(-1)) : null;
}

console.log(finalAnswer('1. Let x be the pen.\\n2. 2x = 10\\nThe pen costs ₹5.'));
`,
      },
    },
    {
      id: 'cot-fix-first',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the parser reads step 1',
      task: 'The app asks for step-by-step reasoning, then reads the answer with this function. It reports the pen costs ₹1. Fix it.',
      expected: 'readAnswer on the Mock LLM’s step-by-step answer returns 5.',
      starter: `function readAnswer(text) {
  const m = text.match(/\\d+(\\.\\d+)?/);
  return m ? Number(m[0]) : null;
}

const res = await ai.chat({ messages: [{ role: 'user', content: 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost? Think step by step.' }] });
console.log(readAnswer(res.content));
`,
      checkCode: `if (typeof readAnswer !== 'function') ai.check('defines readAnswer()', false, 'Keep the function name.');
else {
  const res = await ai.chat({ messages: [{ role: 'user', content: 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost? Think step by step.' }] });
  ai.checkEqual('reads the final answer', readAnswer(res.content), 5);
  ai.checkEqual('still works on a one-line answer', readAnswer('The pen costs ₹10.'), 10);
}`,
      hints: ['Which number does .match() without the g flag return?', 'The final answer is on the last line.'],
      solution: {
        explanation: 'The regex returned the first number in the text ("1." from step 1). Read the last number on the last line instead.',
        code: `function readAnswer(text) {
  const last = text.trim().split('\\n').at(-1);
  const all = last.match(/\\d+(?:\\.\\d+)?/g);
  return all ? Number(all.at(-1)) : null;
}

const res = await ai.chat({ messages: [{ role: 'user', content: 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost? Think step by step.' }] });
console.log(readAnswer(res.content));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Why can writing intermediate steps improve a model’s answer?',
      options: [
        { text: 'Each written step adds computation and becomes context for the next step', correct: true, explain: 'The text works as scratch paper.' },
        { text: 'It unlocks a hidden "maths mode"', explain: 'There is no special mode; it is still next-token prediction.' },
        { text: 'It makes the model use a calculator', explain: 'Only if you give it a calculator tool.' },
      ],
    },
    {
      question: 'What is the main cost of chain-of-thought prompting?',
      options: [
        { text: 'More output tokens and higher latency', correct: true, explain: 'Steps are generated tokens — billed and slow.' },
        { text: 'A larger context window is required', explain: 'Usually not; the steps are short compared with typical windows.' },
        { text: 'Lower accuracy', explain: 'It usually improves accuracy on multi-step problems.' },
      ],
    },
    {
      question: 'The model’s steps read convincingly. Can you trust them as an explanation?',
      options: [
        { text: 'Yes — they show exactly how the model computed the answer', explain: 'Written steps can differ from what actually drove the answer, and can contain errors.' },
        { text: 'Not fully — check the final answer independently', correct: true, explain: 'Treat steps as helpful, not as proof.' },
        { text: 'Only at temperature 0', explain: 'Temperature doesn’t make the steps faithful.' },
      ],
    },
    {
      question: 'What is self-consistency?',
      options: [
        { text: 'Sampling several reasoning chains and taking the most common answer', correct: true, explain: 'More reliable, more expensive.' },
        { text: 'Asking the model whether it is consistent', explain: 'That is a form of self-checking, not self-consistency.' },
        { text: 'Using temperature 0', explain: 'With temperature 0 every sample would be the same.' },
      ],
    },
  ],

  checks: [
    {
      id: 'cot-answers',
      compute: async () => [(await run(PEN_PUZZLE)).content, (await run(`${PEN_PUZZLE} Think step by step.`)).content.split('\n').at(-1)],
      expected: ['The pen costs ₹10.', 'The pen costs ₹5.'],
    },
    {
      id: 'cot-cost',
      compute: async () => {
        const a = await run(PEN_PUZZLE);
        const b = await run(`${PEN_PUZZLE} Think step by step.`);
        return [a.usage.output_tokens, b.usage.output_tokens, a.latency.total_ms, b.latency.total_ms];
      },
      expected: [6, 76, 406, 2079],
    },
    {
      id: 'cot-steps-text',
      compute: async () => (await run(`${PEN_PUZZLE} Think step by step.`)).content,
      expected: "Let's work it out step by step.\n1. Let the pen cost x. Then the notebook costs x + 100.\n2. Together: x + (x + 100) = 110, so 2x = 10.\n3. x = 5.\n4. Check: ₹105 + ₹5 = ₹110 ✓\nThe pen costs ₹5.",
    },
  ],
};
