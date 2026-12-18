// Lesson #8 — Few-shot Prompting.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { FEW_SHOT_EXAMPLES } from '../prompt-presets.js';

const setup = async () => {
  const tk = await loadRealTokenizer();
  return { tk, llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }) };
};
const NEW_REVIEW = 'The brakes squeak and support was slow.';

export default {
  id: 'few-shot-prompting',
  topic: 8,
  title: 'Few-shot Prompting',
  track: 'llm',
  level: 'beginner',
  module: 2,
  minutes: 25,
  summary: 'Show the model a few worked examples in the prompt and it copies the pattern — the labels, the format, the tone — without any training.',
  objectives: [
    'Explain zero-shot, one-shot and few-shot prompting and in-context learning.',
    'Write good examples: consistent format, balanced labels, varied inputs.',
    'Estimate the token cost of examples and compare few-shot with fine-tuning.',
  ],
  prerequisites: ['system-prompts'],
  related: ['system-prompts', 'structured-outputs', 'rag-vs-fine-tuning', 'lora', 'golden-datasets', 'chain-of-thought'],
  keyTerms: [
    { term: 'zero-shot', definition: 'Asking a model to do a task with instructions only, no examples.' },
    { term: 'few-shot', definition: 'Including a handful of input-output examples in the prompt so the model copies the pattern.' },
    { term: 'in-context learning', definition: 'A model picking up a task from examples in its prompt, without any change to its parameters.' },
    { term: 'label', definition: 'The answer attached to an example, such as Positive or Negative.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'You train a new colleague to sort customer reviews. Instead of writing a manual, you show three reviews with their labels:' },
      { type: 'code', lang: 'text', code: FEW_SHOT_EXAMPLES },
      { type: 'p', text: 'Then you hand them a new review. They copy the pattern and answer with a single word, **Negative**, in exactly the same format. A model does the same: this is [[few-shot]] prompting.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The model hasn’t learned anything permanent. The examples are just tokens in this one request; the next request starts from scratch unless you send them again.' },
    ],
    whatIsIt: [
      {
        type: 'table',
        head: ['Style', 'What the prompt contains'],
        rows: [
          ['[[zero-shot|Zero-shot]]', 'Only an instruction: "Classify this review as Positive or Negative."'],
          ['One-shot', 'The instruction plus one worked example'],
          ['[[few-shot|Few-shot]]', 'The instruction plus several examples (typically 2–10)'],
        ],
      },
      { type: 'p', text: 'The model’s ability to pick up a task from examples in the prompt is called [[in-context learning]]. Examples are especially good at fixing **format** (exact [[label|labels]], JSON shape, length) and **style** (tone, phrasing) — things that are hard to describe in words but easy to show.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Zero-shot instructions leave room for interpretation. Asked to classify a review, a model may answer with a friendly sentence ("This review sounds quite negative…") when your code expects exactly `Negative`. It may use "negative", "NEG" or "Bad". It may treat mixed reviews differently from how you would.' },
      { type: 'p', text: 'A few examples remove most of that ambiguity in seconds — far cheaper and faster than fine-tuning a model ([Fine-tuning with LoRA](#/lesson/lora)).' },
    ],
    predict: [
      {
        type: 'predict',
        question: `After the three examples above, the prompt ends with the new review "${NEW_REVIEW}" and an empty "Sentiment:" line. What does the Mock LLM answer?`,
        checkId: 'fewshot-answer',
        options: [
          { text: '"This review comes across as negative: the customer describes a problem…"', explain: 'That is the zero-shot answer. With examples, the model copies their one-word format.' },
          { text: '"Negative"', correct: true, explain: 'Right — one word, same capitalisation as the examples. Easy for code to read.' },
          { text: '"Positive"', explain: 'Squeaking brakes and slow support are complaints; the model matches the negative example.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Why does this work? An LLM predicts what comes next. After "Review: … Sentiment: Positive / Review: … Sentiment: Negative / Review: … Sentiment:", the most likely continuation is a single label in the same format — the examples have made it so. No parameters change; the pattern lives only in the prompt.' },
      { type: 'p', text: 'Examples can be written inside one message (as above) or as alternating messages — each example input as a user message and its label as an assistant message — which matches how chat models were trained.' },
      {
        type: 'list',
        items: [
          '**Consistency:** use exactly the same format in every example; the model copies inconsistencies too.',
          '**Balance:** include every label. If all examples are Positive, the model leans Positive.',
          '**Variety:** cover different kinds of inputs, including tricky ones (mixed reviews, sarcasm).',
          '**Order:** models can be swayed by the most recent examples — mix the order of labels.',
          '**Labels are just text:** use "POS"/"NEG" in the examples and the model answers "POS"/"NEG".',
        ],
      },
      {
        type: 'worked',
        title: 'What the examples cost',
        checkId: 'example-tokens',
        steps: [
          { text: 'The three examples above, counted with the real tokenizer', value: '44 tokens' },
          { text: 'Sent with each of 20,000 requests a day', value: '880,000 tokens/day' },
          { text: 'At an illustrative $1 per million input tokens', value: '$0.88 per day' },
        ],
        result: 'Cheap here — but 20 long examples can cost more than the actual task. Use as few as give reliable results.',
      },
      { type: 'label', kind: 'illustrative' },
    ],
    visual: [
      { type: 'p', text: 'Zero-shot versus three examples on the same review. Edit the review — try something clearly positive, then something mixed.' },
      { type: 'viz', id: 'prompts', options: { preset: 'few-shot' } },
    ],
    code: [
      { type: 'p', text: 'Few-shot prompts are just strings (or message lists) built from your examples.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'fs-compare',
            title: 'Zero-shot vs few-shot',
            description: 'Same review, with and without examples.',
            code: `const review = 'The brakes squeak and support was slow.';
const examples = [
  ['Love it, the ride is so smooth!', 'Positive'],
  ['Broke after two days. Terrible.', 'Negative'],
  ['Fast delivery and great quality.', 'Positive'],
];

const zero = await ai.chat({ messages: [{ role: 'user', content: 'Classify the sentiment of this review as Positive or Negative.\\nReview: ' + review }] });
const shots = examples.map(([r, l]) => \`Review: \${r}\\nSentiment: \${l}\`).join('\\n');
const few = await ai.chat({ messages: [{ role: 'user', content: \`\${shots}\\nReview: \${review}\\nSentiment:\` }] });

console.log('zero-shot:', zero.content);
console.log('few-shot: ', few.content);
console.log('extra tokens for the examples:', few.usage.input_tokens - zero.usage.input_tokens);
`,
          },
          {
            id: 'fs-labels',
            title: 'The model copies your labels',
            description: 'Use POS/NEG instead of Positive/Negative.',
            code: `const prompt = [
  'Review: Great quality and fast delivery.\\nSentiment: POS',
  'Review: Arrived broken, terrible packaging.\\nSentiment: NEG',
  'Review: The ride is smooth and comfortable.\\nSentiment:',
].join('\\n');
const r = await ai.chat({ messages: [{ role: 'user', content: prompt }] });
console.log(r.content); // copies the label format from the examples
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — building a few-shot prompt from data:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const shots = examples
  .map(([review, label]) => \`Review: \${review}\\nSentiment: \${label}\`)
  .join('\\n');
const prompt = \`\${shots}\\nReview: \${newReview}\\nSentiment:\`;`,
        notes: [
          { line: 2, text: 'Every example uses exactly the same two-line format.' },
          { line: 4, text: 'End with the new input and the label prefix, leaving the label for the model to fill in.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Good for', 'Limits'],
        rows: [
          ['Zero-shot', 'Simple tasks the model already does well', 'Format and edge cases vary'],
          ['Few-shot', 'Fixing format, labels and style quickly', 'Costs tokens on every request; limited by the context window'],
          ['Structured outputs', 'Guaranteeing a JSON shape ([Structured Outputs](#/lesson/structured-outputs))', 'Fixes shape, not judgement — combine with examples'],
          ['Fine-tuning', 'Hundreds of examples, consistent behaviour, shorter prompts', 'Training cost, data preparation, retraining on changes'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Unbalanced examples** — all Positive, or the last three all Negative — bias the answers.',
          '**Inconsistent formatting** between examples ("Sentiment: Positive" in one, "label=pos" in another).',
          '**Examples copied from your test set** — then your evaluation measures memorisation, not skill.',
          '**Too many examples** — cost and context grow while gains flatten out.',
          '**Assuming the model learned permanently** — examples must be sent with every request.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Few-shot prompting puts worked examples in the prompt; the model continues the pattern (in-context learning).',
          'Examples are best for fixing format, labels and style.',
          'Keep examples consistent, balanced and varied; mix their order.',
          'They cost tokens on every request — use as few as needed; consider fine-tuning for very many.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'fs-format',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which format comes back?',
      task: 'Your examples label reviews "POS" and "NEG". The new review is clearly positive. What does the model most likely answer?',
      expected: 'The label format the model will use.',
      options: [
        { text: '"Positive"', why: 'The model copies the labels from the examples, not the full word.' },
        { text: '"POS"', correct: true, why: 'It continues the pattern exactly.' },
        { text: '"This review is positive."', why: 'That is typical of zero-shot; the examples show a one-word answer.' },
      ],
      verify: async () => {
        const { llm } = await setup();
        return `"${llm.chatSync({ messages: [{ role: 'user', content: 'Review: Great quality and fast delivery.\nSentiment: POS\nReview: Arrived broken, terrible packaging.\nSentiment: NEG\nReview: The ride is smooth and comfortable.\nSentiment:' }] }).content}"`;
      },
      hints: ['Examples set the format.'],
      solution: { explanation: '"POS" — the model copies the labels it was shown.' },
    },
    {
      id: 'fs-token-cost',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Tokens spent on examples',
      task: 'Each of your **4 examples** is about **25 tokens**. How many example tokens are sent across **1,000 requests**?',
      expected: 'Total tokens.',
      answer: 100000,
      tolerance: 0,
      verify: () => 4 * 25 * 1000,
      hints: ['Examples per request × tokens per example × requests.'],
      solution: { explanation: '4 × 25 × 1,000 = **100,000** tokens.' },
    },
    {
      id: 'fs-unbalanced',
      type: 'design',
      difficulty: 'medium',
      title: 'Choosing examples',
      task: 'You have room for 4 examples to classify support tickets as "Bug", "Billing" or "Question". Which set is best?',
      expected: 'The most useful set of examples.',
      options: [
        { text: '4 Bug examples, since bugs are most common', why: 'The model would lean towards "Bug" and has never seen the other labels in use.' },
        { text: 'At least one of each label, including one tricky ticket that mentions both a bug and a refund', correct: true, why: 'Every label is shown, and the tricky case shows how you want ambiguity resolved.' },
        { text: '4 examples that are nearly identical, to keep the pattern clear', why: 'Identical examples teach the format but nothing about the range of inputs.' },
      ],
      hints: ['What happens to a label the model never sees in an example?'],
      solution: { explanation: 'Balance and variety: every label, plus an example of how to handle an edge case.' },
    },
    {
      id: 'fs-real-count',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Count the examples’ tokens',
      task: 'Count the real tokens of the three examples shown in section A (all three, as one string). Use `ai.countTokens` in the playground.',
      expected: 'A token count.',
      answer: 44,
      tolerance: 0,
      verify: async () => (await loadRealTokenizer()).count(FEW_SHOT_EXAMPLES),
      hints: ['Join the three examples with newlines, exactly as shown.', 'ai.countTokens(text).'],
      solution: { explanation: '**44** tokens with o200k_base. Each example line costs tokens on every request.' },
    },
    {
      id: 'fs-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write a few-shot prompt builder',
      task: 'Write `fewShotPrompt(examples, review)` where examples is an array of `[review, label]`. Return one string: each example as "Review: …" and "Sentiment: …" on two lines, then "Review: <new review>" and a final line "Sentiment:". Lines are separated by "\\n".',
      expected: 'With the course examples, ai.chat on your prompt returns exactly "Negative" for a complaint.',
      starter: `function fewShotPrompt(examples, review) {
  // your code here
}

const examples = [['Love it, so smooth!', 'Positive'], ['Broke after two days. Terrible.', 'Negative']];
console.log(fewShotPrompt(examples, 'The brakes squeak.'));
`,
      checkCode: `if (typeof fewShotPrompt !== 'function') ai.check('defines fewShotPrompt()', false, 'Define function fewShotPrompt(examples, review).');
else {
  const ex = [['Love it, so smooth!', 'Positive'], ['Broke after two days. Terrible.', 'Negative']];
  const p = fewShotPrompt(ex, 'The brakes squeak.') ?? '';
  ai.checkEqual('exact format', p, 'Review: Love it, so smooth!\\nSentiment: Positive\\nReview: Broke after two days. Terrible.\\nSentiment: Negative\\nReview: The brakes squeak.\\nSentiment:');
  const r = await ai.chat({ messages: [{ role: 'user', content: fewShotPrompt(ex, 'Support was slow and rude.') ?? '' }] });
  ai.checkEqual('the model answers with one label', r.content, 'Negative');
}`,
      hints: ['examples.map(([r, l]) => `Review: ${r}\\nSentiment: ${l}`)', 'Join everything with "\\n" and end with "Sentiment:".'],
      solution: {
        explanation: 'A consistent template turns data into a reliable prompt.',
        code: `function fewShotPrompt(examples, review) {
  const shots = examples.map(([r, l]) => \`Review: \${r}\\nSentiment: \${l}\`);
  return [...shots, \`Review: \${review}\`, 'Sentiment:'].join('\\n');
}

const examples = [['Love it, so smooth!', 'Positive'], ['Broke after two days. Terrible.', 'Negative']];
console.log(fewShotPrompt(examples, 'The brakes squeak.'));
`,
      },
    },
    {
      id: 'fs-fix-balance',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the classifier rambles',
      task: 'This classifier should answer with exactly "Positive" or "Negative", but the model replies with a sentence. The examples are the problem. Fix them (keep at least two examples).',
      expected: 'classify("The brakes squeak and support was slow.") === "Negative" and classify("Smooth ride, love it!") === "Positive".',
      starter: `const EXAMPLES = [
  ['Love it, so smooth!', 'Positive'],
  ['Great quality, fast delivery.', 'Positive'],
];

async function classify(review) {
  const shots = EXAMPLES.map(([r, l]) => \`Review: \${r}\\nSentiment: \${l}\`).join('\\n');
  const res = await ai.chat({ messages: [{ role: 'user', content: \`\${shots}\\nReview: \${review}\\nSentiment:\` }] });
  return res.content;
}

console.log(await classify('The brakes squeak and support was slow.'));
`,
      checkCode: `if (typeof classify !== 'function') ai.check('defines classify()', false, 'Keep the function name.');
else {
  ai.checkEqual('negative review', await classify('The brakes squeak and support was slow.'), 'Negative');
  ai.checkEqual('positive review', await classify('Smooth ride, love it!'), 'Positive');
}`,
      hints: ['Which label is never shown in the examples?', 'Add an example with the missing label.'],
      solution: {
        explanation: 'With only Positive examples, the model has never seen the other label in use, so it can’t copy it. Balanced examples show every label.',
        code: `const EXAMPLES = [
  ['Love it, so smooth!', 'Positive'],
  ['Broke after two days. Terrible.', 'Negative'],
  ['Great quality, fast delivery.', 'Positive'],
];

async function classify(review) {
  const shots = EXAMPLES.map(([r, l]) => \`Review: \${r}\\nSentiment: \${l}\`).join('\\n');
  const res = await ai.chat({ messages: [{ role: 'user', content: \`\${shots}\\nReview: \${review}\\nSentiment:\` }] });
  return res.content;
}

console.log(await classify('The brakes squeak and support was slow.'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What changes inside the model when you give it few-shot examples?',
      options: [
        { text: 'Its parameters are updated with the examples', explain: 'That would be fine-tuning. Few-shot changes nothing in the model.' },
        { text: 'Nothing — the examples are input tokens that shape this one prediction', correct: true, explain: 'That is in-context learning.' },
        { text: 'It stores the examples for future requests', explain: 'APIs are stateless; send the examples every time.' },
      ],
    },
    {
      question: 'What are few-shot examples especially good at?',
      options: [
        { text: 'Fixing the output format and labels', correct: true, explain: 'Showing is clearer than describing.' },
        { text: 'Adding new facts the model doesn’t know', explain: 'For facts, provide documents (RAG); examples mostly teach patterns.' },
        { text: 'Making requests cheaper', explain: 'Examples add input tokens.' },
      ],
    },
    {
      question: 'All your examples are labelled "Positive". What is the risk?',
      options: [
        { text: 'None — the model ignores labels', explain: 'The model copies labels closely.' },
        { text: 'The model leans towards "Positive" and may not use the other label correctly', correct: true, explain: 'Balance the labels.' },
        { text: 'The request will fail', explain: 'It runs; the answers are just biased.' },
      ],
    },
  ],

  checks: [
    {
      id: 'fewshot-answer',
      compute: async () => {
        const { llm } = await setup();
        return llm.chatSync({ messages: [{ role: 'user', content: `${FEW_SHOT_EXAMPLES}\nReview: ${NEW_REVIEW}\nSentiment:` }] }).content;
      },
      expected: 'Negative',
    },
    {
      id: 'example-tokens',
      compute: async () => {
        const n = (await loadRealTokenizer()).count(FEW_SHOT_EXAMPLES);
        return [n, n * 20000, (n * 20000) / 1e6];
      },
      expected: [44, 880000, 0.88],
    },
  ],
};
