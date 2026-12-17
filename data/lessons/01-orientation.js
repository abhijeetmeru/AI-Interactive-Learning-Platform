// Orientation (topic 0): AI vs ML vs deep learning vs generative AI; models,
// parameters, training, inference; an LLM predicts the next token.

import { softmax } from '../../engine/sampling.js';
import { FRUIT_LOGITS } from '../../engine/mock-llm/scenarios.js';

const bestSlope = (xs, ys) => xs.reduce((s, x, i) => s + x * ys[i], 0) / xs.reduce((s, x) => s + x * x, 0);

export default {
  id: 'orientation',
  topic: 0,
  title: 'Orientation: AI, ML, LLMs and what a model is',
  track: 'llm',
  level: 'beginner',
  module: 1,
  minutes: 25,
  summary: 'The words everyone uses — AI, machine learning, deep learning, generative AI, model, parameters, training, inference — and the one thing an LLM actually does: predict the next token.',
  objectives: [
    'Place AI, machine learning, deep learning and generative AI correctly inside each other.',
    'Explain what a model, its parameters, training and inference are, with a one-parameter example.',
    'Describe how an LLM writes a whole answer by repeatedly predicting the next token.',
  ],
  prerequisites: [],
  related: ['tokenization', 'transformer-architecture', 'temperature-top-p', 'hallucinations', 'open-vs-closed-models', 'embeddings'],
  keyTerms: [
    { term: 'artificial intelligence', definition: 'The broad goal of making computers do tasks that normally need human intelligence — by any method, including hand-written rules.' },
    { term: 'machine learning', definition: 'A way to build AI where the computer learns patterns from examples instead of following hand-written rules.' },
    { term: 'deep learning', definition: 'Machine learning with neural networks that have many layers.' },
    { term: 'generative AI', definition: 'Models that create new content — text, images, audio, code — rather than only labelling or scoring existing content.' },
    { term: 'model', definition: 'A function with adjustable numbers inside it that turns an input (e.g. text) into an output (e.g. probabilities for the next word).' },
    { term: 'parameter', definition: 'One of the adjustable numbers inside a model (also called a weight). Large language models have billions.' },
    { term: 'training', definition: 'Adjusting a model’s parameters, using many examples, so its outputs get closer to the right answers.' },
    { term: 'inference', definition: 'Using a trained model to get an output. The parameters do not change during inference.' },
    { term: 'large language model', definition: 'A very large model trained on huge amounts of text to predict the next token; often shortened to LLM.' },
    { term: 'token', definition: 'A chunk of text — a word, part of a word or a symbol — that a language model reads and writes.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'You type "See you" on your phone and the keyboard suggests **"tomorrow"**, **"soon"** and **"later"**. It has learned, from lots of typing, which words usually come next.' },
      { type: 'p', text: 'A [[large language model]] (LLM) does the same thing: given some text, it predicts what comes next. It just does it far better, using far more context, and it repeats the prediction over and over to write whole answers.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'A phone keyboard uses a small model and looks at the last few words. An LLM has billions of [[parameter|parameters]], can look at thousands of words at once, and predicts [[token|tokens]] — pieces of words — rather than whole words. The idea is the same: predict what comes next.',
      },
    ],
    whatIsIt: [
      { type: 'p', text: 'Four terms that are often mixed up. Each one sits inside the one before it:' },
      {
        type: 'table',
        head: ['Term', 'What it means', 'Example'],
        rows: [
          ['[[artificial intelligence|Artificial intelligence]] (AI)', 'Any way of making computers do "intelligent" tasks', 'A chess program with hand-written rules'],
          ['[[machine learning|Machine learning]] (ML)', 'AI that learns patterns from examples', 'A spam filter trained on labelled emails'],
          ['[[deep learning|Deep learning]]', 'ML using neural networks with many layers', 'Recognising faces in photos'],
          ['[[generative AI|Generative AI]]', 'Deep-learning models that create new content', 'An LLM writing an email; an image generator'],
        ],
      },
      { type: 'p', text: 'A [[model]] is a function with adjustable numbers inside it — its [[parameter|parameters]]. Text goes in, numbers are multiplied and added, and an output comes out. Changing the parameters changes the output.' },
      { type: 'p', text: '[[training|Training]] is the process of finding good parameter values from examples. [[inference|Inference]] is using the finished model. When you chat with an LLM you are doing inference: the parameters do not change, which is why the model does not "learn" from your chat.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'You can build with LLMs without knowing any of this — until something goes wrong. Knowing that an LLM predicts likely text, rather than looking facts up, explains most of its surprising behaviour:' },
      {
        type: 'list',
        items: [
          'It can write fluent, confident text that is wrong — likely-sounding is not the same as true ([Hallucinations](#/lesson/hallucinations)).',
          'It does not know about events after its training data was collected, unless you give it that information (that is what RAG does).',
          'It may answer the same question differently each time, because it picks among likely next tokens ([Temperature and Top-p](#/lesson/temperature-top-p)).',
          'It does not remember yesterday’s conversation: inference does not change the parameters.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'You ask an LLM "What is 2 + 2?" and it answers "4". What did it actually do?',
        options: [
          { text: 'Looked the answer up in a database of facts', explain: 'There is no fact database inside an LLM — only parameters (numbers) learned during training.' },
          { text: 'Ran a calculator', explain: 'A plain LLM has no calculator. Apps can give it a calculator as a tool ([Tool Calling](#/lesson/tool-calling)), but that is a separate step.' },
          { text: 'Predicted that "4" is the most likely next token after that text', correct: true, explain: 'Right. It has seen "2 + 2 = 4" countless times, so "4" gets by far the highest probability. For unusual sums, the most likely-looking answer can be wrong.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Let’s build the smallest possible model to see what parameters and training really are. Acme Cycles wants to predict delivery time from distance. The model has **one** parameter, `w`:' },
      { type: 'math', formula: 'predicted days = w × distance (in hundreds of km)', explain: 'w is the parameter. Training means choosing w so predictions match past deliveries.' },
      {
        type: 'worked',
        title: 'Training a one-parameter model',
        checkId: 'least-squares',
        steps: [
          { text: 'Past deliveries: 100 km → 2 days, 200 km → 4 days, 300 km → 7 days, so x = [1, 2, 3], y = [2, 4, 7]' },
          { text: 'The best w (least squares) is Σ(x·y) / Σ(x²) = (2 + 8 + 21) / (1 + 4 + 9)', value: '31 / 14' },
          { text: 'So w ≈', value: '2.214' },
          { text: 'Inference: predict 400 km → 2.214 × 4', value: '≈ 8.86 days' },
        ],
        result: 'Training found w ≈ 2.214 from examples; inference used it on a new input without changing it.',
      },
      { type: 'p', text: 'Real models are trained differently in detail — they nudge the parameters a tiny step at a time to reduce the error (*gradient descent*) — but the idea is identical. An LLM is this, scaled up enormously: billions of parameters, trained on trillions of tokens of text, to predict the next token.' },
      { type: 'p', text: 'An LLM writes a whole answer by repeating one step:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Read', detail: 'Turn the text so far into tokens.' },
          { label: '2. Predict', detail: 'Compute a probability for every possible next token.' },
          { label: '3. Pick', detail: 'Choose one token (usually a likely one).' },
          { label: '4. Append & repeat', detail: 'Add it to the text and go back to step 1 — until a stop token or length limit.' },
        ],
      },
      {
        type: 'worked',
        title: 'One prediction step for "Name a fruit"',
        checkId: 'fruit-probs',
        steps: [
          { text: 'The model scores every candidate next word (illustrative scores for this course’s Mock LLM)' },
          { text: 'Probability of "apple"', value: '36.6%' },
          { text: 'Probability of "banana"', value: '20.1%' },
          { text: 'Probability of "dragon fruit"', value: '0.6%' },
        ],
        result: '"apple" is most likely, but not certain — which is why the answer can change from run to run.',
      },
      { type: 'label', kind: 'illustrative' },
    ],
    visual: [
      { type: 'p', text: 'This is one "predict and pick" step for the prompt "Name a fruit". Step through it, then move the temperature slider — the next lessons explain each part in detail.' },
      { type: 'viz', id: 'sampling', caption: 'Scores are illustrative; the steps are what real models do.' },
    ],
    code: [
      { type: 'p', text: 'Two small programs: training a one-parameter model step by step, and asking the Mock LLM for the next word.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ori-train',
            title: 'Train a one-parameter model',
            description: 'Gradient descent: nudge w a little at a time to reduce the error.',
            code: `const xs = [1, 2, 3];   // distance in hundreds of km
const ys = [2, 4, 7];   // delivery days

let w = 0;              // the model's only parameter, starting at a guess
const learningRate = 0.02;

for (let step = 1; step <= 60; step++) {
  // error = average of (prediction - truth)^2 ; its slope tells us which way to move w
  let slope = 0;
  for (let i = 0; i < xs.length; i++) slope += 2 * (w * xs[i] - ys[i]) * xs[i];
  slope /= xs.length;
  w -= learningRate * slope;            // a small step downhill
  if (step % 10 === 0) console.log('step', step, 'w =', w.toFixed(4));
}

console.log('prediction for 400 km:', (w * 4).toFixed(2), 'days');
`,
          },
          {
            id: 'ori-next-token',
            title: 'Next-token prediction',
            description: 'Ask the Mock LLM the same question at different temperatures.',
            code: `for (const temperature of [0, 1]) {
  const answers = [];
  for (let seed = 1; seed <= 5; seed++) {
    const r = await ai.chat({ messages: [{ role: 'user', content: 'Name a fruit' }], temperature, seed });
    answers.push(r.content);
  }
  console.log('temperature', temperature, '→', answers.join(' '));
}
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** for the training loop:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `let slope = 0;
for (let i = 0; i < xs.length; i++) slope += 2 * (w * xs[i] - ys[i]) * xs[i];
slope /= xs.length;
w -= learningRate * slope;`,
        notes: [
          { line: 2, text: '`w * xs[i] - ys[i]` is how wrong the prediction is. Multiplying by `2 * xs[i]` gives how much the error changes when w changes (the slope).' },
          { line: 3, text: 'Average over all examples.' },
          { line: 4, text: 'Move w a small step in the direction that lowers the error. This line is "training". LLM training does this for billions of parameters at once.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['LLMs are good at…', 'LLMs are weak at…'],
        rows: [
          ['Writing, summarising, rewording, translating', 'Exact arithmetic on unusual numbers (give them a calculator tool)'],
          ['Following instructions in plain language', 'Facts after their training data, or private facts (give them documents: RAG)'],
          ['Extracting structure from messy text', 'Guaranteeing the same output every time (randomness is part of how they pick)'],
          ['Explaining code and writing first drafts', 'Knowing when they don’t know (they can sound confident while wrong)'],
        ],
      },
      { type: 'p', text: 'Not every problem needs an LLM. A rule ("refunds after 14 days are not allowed") is cheaper, faster and fully predictable as plain code. Use an LLM where the input is messy human language.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**"It looks things up."** A plain LLM has no database — only learned parameters. Facts can be missing, outdated or blended together.',
          '**"It learns from my chat."** Chatting is inference; parameters don’t change. Apps that "remember" you store notes separately and send them back in the prompt ([Long-term Memory](#/lesson/long-term-memory)).',
          '**"AI" and "LLM" mean the same thing.** LLMs are one kind of generative AI, which is one kind of deep learning, which is one kind of machine learning, which is one way to do AI.',
          '**"Bigger is always better."** Larger models are usually more capable but slower and more expensive; smaller models are often good enough ([Model Routing](#/lesson/model-routing)).',
          '**"The most likely answer is the true answer."** Likely-sounding text and correct text overlap a lot — but not always.',
        ],
      },
    ],
    practice: [{ type: 'p', text: 'Quick checks on the vocabulary, then train a model yourself.' }, { type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'AI ⊃ machine learning ⊃ deep learning ⊃ generative AI; LLMs are generative AI for text.',
          'A model is a function with parameters; training adjusts them from examples; inference uses them unchanged.',
          'An LLM repeatedly predicts a probability for every possible next token, picks one, appends it and repeats.',
          'Predicting likely text explains both its strengths (fluent language) and weaknesses (confident mistakes, no memory, randomness).',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ori-which-generative',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which one is generative AI?',
      task: 'Which of these systems is an example of **generative** AI?',
      expected: 'The system that creates new content.',
      options: [
        { text: 'A spam filter that labels emails as spam or not spam', why: 'That is machine learning that classifies existing content — it doesn’t create anything new.' },
        { text: 'A model that writes a reply to a customer email', correct: true, why: 'It produces new text, so it is generative AI.' },
        { text: 'A rule that blocks refunds after 14 days', why: 'A hand-written rule is plain code (or "classic" AI at most) — nothing is learned or generated.' },
      ],
      hints: ['Generative = creates something new.'],
      solution: { explanation: 'Writing a reply creates new content. Classifying and rule-checking do not.' },
    },
    {
      id: 'ori-predict-days',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Use a trained model (inference)',
      task: 'A trained delivery model is `days = 2.2 × distance`, with distance in hundreds of km. How many days does it predict for **500 km**?',
      inputs: 'w = 2.2, distance = 5 (hundreds of km)',
      expected: 'A number of days.',
      answer: 11,
      tolerance: 0.01,
      verify: () => 2.2 * 5,
      hints: ['500 km is 5 hundreds of km.', 'Multiply 2.2 by 5.'],
      solution: { explanation: '2.2 × 5 = **11** days. That is inference: the parameter (2.2) is used, not changed.' },
    },
    {
      id: 'ori-least-squares',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Train the model by hand',
      task: 'For past deliveries x = [1, 2, 3] (hundreds of km) and y = [2, 4, 7] (days), the best w is Σ(x·y) / Σ(x²). Compute w to 3 decimal places.',
      inputs: 'x = [1, 2, 3], y = [2, 4, 7]',
      expected: 'w to 3 decimals.',
      answer: 2.214,
      tolerance: 0.002,
      verify: () => bestSlope([1, 2, 3], [2, 4, 7]),
      hints: ['Σ(x·y) = 1×2 + 2×4 + 3×7.', 'Σ(x²) = 1 + 4 + 9 = 14.', 'w = 31 / 14.'],
      solution: { explanation: 'Σ(x·y) = 2 + 8 + 21 = 31; Σ(x²) = 14; w = 31/14 ≈ **2.214**.' },
    },
    {
      id: 'ori-forgets',
      type: 'design',
      difficulty: 'medium',
      title: 'Why doesn’t it remember?',
      task: 'Yesterday you told an LLM-based assistant that Acme’s returns window is 14 days. Today, in a new chat, it says 30 days. What is the best explanation?',
      expected: 'The option that matches how inference works.',
      options: [
        { text: 'The model forgot because its memory is full', why: 'There is no memory that fills up between chats. Chatting never stored anything in the model.' },
        { text: 'Chatting is inference: the parameters never changed, and the new chat doesn’t include yesterday’s messages', correct: true, why: 'Exactly. To make it "remember", the app must send the fact again — in the system prompt, retrieved documents or saved memory notes.' },
        { text: 'The model was retrained overnight with wrong data', why: 'Retraining is a separate, deliberate, expensive process; it does not happen from your chats.' },
      ],
      hints: ['Does chatting change the parameters?'],
      solution: { explanation: 'Inference does not change parameters, and each chat only sees the messages sent with it.' },
    },
    {
      id: 'ori-build-train',
      type: 'build',
      difficulty: 'hard',
      title: 'Write gradient descent',
      task: 'Write `train(xs, ys, steps, lr)` that starts at w = 0 and, for `steps` steps, moves w downhill: `w -= lr * slope` where slope = average of `2 * (w*x - y) * x`. Return w.',
      inputs: 'Arrays xs, ys; number of steps; learning rate lr.',
      expected: 'train([1,2,3], [2,4,7], 200, 0.02) ≈ 2.214 (the least-squares answer).',
      starter: `function train(xs, ys, steps, lr) {
  let w = 0;
  // your loop here
  return w;
}

console.log(train([1, 2, 3], [2, 4, 7], 200, 0.02));
`,
      checkCode: `if (typeof train !== 'function') ai.check('defines train()', false, 'Define function train(xs, ys, steps, lr).');
else {
  ai.checkClose('reaches the least-squares w ≈ 2.214', train([1, 2, 3], [2, 4, 7], 200, 0.02), 31 / 14, 0.001);
  ai.checkClose('learns w = 3 for y = 3x', train([1, 2, 4], [3, 6, 12], 300, 0.02), 3, 0.001);
  ai.checkClose('0 steps leaves w at 0', train([1], [5], 0, 0.1), 0, 1e-12);
}`,
      hints: ['Inside a for loop over steps, compute slope with an inner loop over the examples.', 'Divide the slope by xs.length before using it.', 'Then w -= lr * slope.'],
      solution: {
        explanation: 'Each step computes how the error changes with w (the slope) and moves w a little the other way. After enough steps w settles where the error is smallest — the same 31/14 as the formula.',
        code: `function train(xs, ys, steps, lr) {
  let w = 0;
  for (let s = 0; s < steps; s++) {
    let slope = 0;
    for (let i = 0; i < xs.length; i++) slope += 2 * (w * xs[i] - ys[i]) * xs[i];
    w -= lr * (slope / xs.length);
  }
  return w;
}

console.log(train([1, 2, 3], [2, 4, 7], 200, 0.02));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Which list goes from broadest to most specific?',
      options: [
        { text: 'AI → machine learning → deep learning → generative AI', correct: true, explain: 'Each is a subset of the one before.' },
        { text: 'Machine learning → AI → generative AI → deep learning', explain: 'AI is the broadest term; ML is one way to achieve it.' },
        { text: 'Generative AI → deep learning → machine learning → AI', explain: 'This is the reverse order — most specific first.' },
      ],
    },
    {
      question: 'What changes during training but not during inference?',
      options: [
        { text: 'The input text', explain: 'Inputs change all the time during inference — every request is different.' },
        { text: 'The model’s parameters', correct: true, explain: 'Training adjusts parameters; inference only uses them.' },
        { text: 'The output length', explain: 'Output length can vary in both; it is not what defines training.' },
      ],
    },
    {
      question: 'How does an LLM produce a 50-word answer?',
      options: [
        { text: 'It retrieves a stored answer that matches the question', explain: 'LLMs don’t store answers; they generate text.' },
        { text: 'It predicts and picks one token at a time, appending each to the text, until it stops', correct: true, explain: 'Yes — one next-token prediction per step, repeated.' },
        { text: 'It writes all 50 words at once in a single step', explain: 'Generation is step by step; each token depends on the ones before it.' },
      ],
    },
    {
      question: 'An LLM confidently cites a book that doesn’t exist. Which fact about LLMs explains this best?',
      options: [
        { text: 'It predicts likely-looking text rather than looking up verified facts', correct: true, explain: 'A plausible title and author look like likely text, even if no such book exists.' },
        { text: 'Its database of books is out of date', explain: 'There is no database of books inside the model.' },
        { text: 'It is lying on purpose', explain: 'There is no intention — it produces likely continuations.' },
      ],
    },
  ],

  checks: [
    { id: 'least-squares', compute: () => [bestSlope([1, 2, 3], [2, 4, 7]), bestSlope([1, 2, 3], [2, 4, 7]) * 4], expected: [2.214, 8.857], tolerance: 0.001 },
    {
      id: 'fruit-probs',
      compute: () => {
        const p = softmax(FRUIT_LOGITS.logits);
        return [p[0], p[1], p[9]];
      },
      expected: [0.366, 0.201, 0.006],
      tolerance: 0.001,
    },
  ],
};
