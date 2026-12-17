// Lesson #3 — Self-Attention.

import { selfAttention, strongestLink } from '../../engine/attention.js';
import { softmax } from '../../engine/sampling.js';
import { dot } from '../../engine/math/vector.js';
import { ATTENTION_PRESETS } from '../attention-presets.js';

const [DOG] = ATTENTION_PRESETS;

export default {
  id: 'self-attention',
  topic: 3,
  title: 'Self-Attention',
  track: 'llm',
  level: 'beginner',
  module: 1,
  minutes: 35,
  summary: 'How each token decides which other tokens matter to it — query × key → softmax → weighted sum of values — so that "it" can find "dog".',
  objectives: [
    'Explain queries, keys and values with an everyday analogy.',
    'Compute attention weights by hand for a tiny example: dot products, scaling by √d, softmax, weighted sum.',
    'Explain the causal mask and why text-generating models need it.',
    'Describe what multiple heads and multiple layers add, and why attention cost grows with the square of the length.',
  ],
  prerequisites: ['transformer-architecture'],
  related: ['transformer-architecture', 'kv-cache', 'context-windows', 'embeddings', 'cosine-similarity', 'paged-attention'],
  keyTerms: [
    { term: 'self-attention', definition: 'The operation in which every token computes how relevant each other token is to it and takes in a weighted blend of their information.' },
    { term: 'query', definition: 'A vector for a token that describes what it is looking for.' },
    { term: 'key', definition: 'A vector for a token that describes what it offers, so queries can be matched against it.' },
    { term: 'value', definition: 'A vector for a token holding the information it passes on when attended to.' },
    { term: 'attention weights', definition: 'The softmax of the query-key scores for one token: how much of its attention goes to each token. They add up to 1.' },
    { term: 'causal mask', definition: 'A rule that hides later tokens from earlier ones, so a token can only attend to itself and tokens before it.' },
    { term: 'attention head', definition: 'One independent set of query, key and value projections. Models run many heads in parallel, each free to track a different kind of relationship.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Read this sentence: **"The dog didn’t cross the road because it was tired."** What does "it" mean? You instantly know: the dog. Roads don’t get tired.' },
      { type: 'p', text: 'To understand "it", you looked back at the earlier words and decided which one mattered most. [[self-attention|Self-attention]] gives a model the same ability: when processing "it", the model scores every earlier word for relevance and pulls in information mostly from "dog".' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'A model doesn’t "decide" this by reasoning about tiredness. It has learned, from enormous amounts of text, number patterns that make "it" score highly against subjects like "dog" in sentences like this one. And it does this for every token, in many heads and layers at once.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Think of a library. You walk in with a question (**query**). Every book has a label on its spine (**key**) and contents inside (**value**). You compare your question with the labels, pick the books that match best, and read mostly from those.' },
      {
        type: 'table',
        head: ['Vector', 'Question it answers', 'Library analogy'],
        rows: [
          ['[[query|Query]] q', 'What am I looking for?', 'Your question'],
          ['[[key|Key]] k', 'What do I contain, for matching?', 'The label on a book’s spine'],
          ['[[value|Value]] v', 'What information do I pass on?', 'The book’s contents'],
        ],
      },
      { type: 'p', text: 'Every token has all three, computed from its current vector. For each token, attention compares its query with every key (a dot product), turns the scores into [[attention weights]] that add up to 1 (softmax), and outputs the weighted sum of the values. The token’s vector is then updated with that blend — "it" now carries information from "dog".' },
    ],
    whyNeeded: [
      { type: 'p', text: 'The meaning of a word depends on its neighbours, often far away:' },
      {
        type: 'list',
        items: [
          '**Pronouns:** "it", "they", "she" point to things mentioned earlier.',
          '**Ambiguous words:** "bank" in "river bank" vs "bank account".',
          '**Long-range links:** in "The bike that Asha bought from the Pune store last month **was** red", the verb must agree with "bike", eight words back.',
        ],
      },
      { type: 'p', text: 'Without a way to connect any token to any other directly, a model has to pass information along word by word and loses it over distance — the weakness of older recurrent networks ([Transformer Architecture](#/lesson/transformer-architecture)).' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'In the visualization’s toy model, which word will "it" give the most attention to? (The model is text-generating, so it uses a causal mask.)',
        checkId: 'it-to-dog',
        options: [
          { text: '"dog"', correct: true, explain: 'Right — 42% of its attention, far more than any other word. Its key matches "it"’s query best.' },
          { text: '"road"', explain: '"road" gets about 10%. Its key describes a place, which doesn’t match what "it" is looking for here.' },
          { text: '"tired"', explain: 'Tempting — "tired" is the clue for a human. But it comes after "it", so the causal mask hides it: a token can only look back.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'For one token i, with vectors of size d:' },
      { type: 'math', formula: 'weights = softmax( q·k₁/√d, q·k₂/√d, … )      output = Σ weightⱼ · vⱼ', explain: 'Dot product of the query with each key, divided by √d, turned into probabilities, then used to blend the value vectors.' },
      {
        type: 'worked',
        title: 'Attention by hand: two tokens, 2-number vectors',
        checkId: 'two-token',
        steps: [
          { text: 'Token 2 has query q = [0, 1]. Keys: k₁ = [1, 0], k₂ = [0, 1]. Values: v₁ = [1, 0], v₂ = [0, 2].' },
          { text: 'Scores: q·k₁ = 0×1 + 1×0, q·k₂ = 0×0 + 1×1', value: '0 and 1' },
          { text: 'Divide by √d = √2 ≈ 1.414', value: '0 and 0.707' },
          { text: 'Softmax: e⁰ / (e⁰ + e^0.707) and e^0.707 / (e⁰ + e^0.707)', value: '0.330 and 0.670' },
          { text: 'Output: 0.330 × [1, 0] + 0.670 × [0, 2]', value: '[0.330, 1.340]' },
        ],
        result: 'Token 2 attends 67% to itself and 33% to token 1, and its new vector is a blend of both values.',
      },
      { type: 'p', text: '**Why divide by √d?** With hundreds of dimensions, dot products get large, and softmax of large numbers puts nearly all the weight on one token, making training unstable. Dividing by √d keeps scores in a comfortable range.' },
      { type: 'p', text: '**Where do q, k, v come from?** Each is the token’s current vector multiplied by a learned matrix (W_Q, W_K, W_V). Training adjusts those matrices so useful relationships produce high scores. In this lesson’s toy, we write q, k and v directly.' },
      { type: 'p', text: '**The [[causal mask]].** A model that generates text left to right must not peek at the future during training — otherwise predicting the next token would be trivial. So scores for later tokens are removed before softmax, and token i only attends to tokens 1…i.' },
      {
        type: 'list',
        items: [
          '**Multiple heads.** A layer runs many [[attention head|attention heads]] in parallel, each with its own W_Q, W_K, W_V. One head might track pronouns, another the previous word, another quotation marks — the model learns what is useful. Their outputs are combined.',
          '**Multiple layers.** Later layers attend over vectors that already carry context from earlier layers, so relationships build on each other.',
          '**Cost.** Every token scores every earlier token: about n²/2 scores per head per layer. Doubling the context roughly quadruples this work.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Follow "it" through the four steps, then click other words. Untick the causal mask to see what changes when tokens may look ahead. Under "Edit the vectors" you can change the numbers yourself.' },
      { type: 'viz', id: 'attention', caption: 'Hand-made 3-number vectors (illustrative); the arithmetic is exactly what each attention head computes.' },
    ],
    code: [
      { type: 'p', text: 'Self-attention for one token in plain JavaScript, using the toy vectors from the visualization.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'att-one-token',
            title: 'Attention for "it"',
            description: 'Dot products, scaling, softmax and the weighted sum — by hand.',
            code: `const tokens = ['The', 'dog', "didn't", 'cross', 'the', 'road', 'because', 'it'];
const K = [[0.1,0.1,0],[2,0,0.5],[0,0,0.3],[0,0.5,0.2],[0.1,0.1,0],[0,2,0],[0,0,0.2],[0.5,0,0]];
const V = [[0,0,0],[1,0,0],[0,0,0.1],[0,0.3,0],[0,0,0],[0,1,0],[0,0,0],[0.2,0,0]];
const q = [1.5, 0.3, 0.2];  // the query of "it"
const d = q.length;

const scores = K.map((k) => ai.dot(q, k) / Math.sqrt(d));       // 1. q·k / √d
const exps = scores.map(Math.exp);
const total = exps.reduce((a, b) => a + b, 0);
const weights = exps.map((e) => e / total);                       // 2. softmax
const output = [0, 1, 2].map((c) => weights.reduce((s, w, j) => s + w * V[j][c], 0));  // 3. Σ w·v

tokens.forEach((t, j) => console.log(t.padEnd(8), (weights[j] * 100).toFixed(1) + '%'));
console.log('new vector for "it":', output.map((x) => x.toFixed(2)));
`,
          },
          {
            id: 'att-scaling',
            title: 'Why scale by √d?',
            description: 'Softmax of big scores collapses onto one token.',
            code: `const softmax = (xs) => { const m = Math.max(...xs); const e = xs.map((x) => Math.exp(x - m)); const s = e.reduce((a, b) => a + b); return e.map((x) => x / s); };
const scores = [24, 20, 16];         // dot products of long vectors are big
console.log('unscaled:', softmax(scores).map((p) => p.toFixed(3)));
console.log('÷ √64:   ', softmax(scores.map((s) => s / 8)).map((p) => p.toFixed(3)));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — attention for all tokens at once, as real implementations write it with matrices:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const Q = matmul(X, W_Q), K = matmul(X, W_K), V = matmul(X, W_V);
let scores = matmul(Q, transpose(K)).map((row) => row.map((s) => s / Math.sqrt(d)));
scores = applyCausalMask(scores);           // set future positions to -Infinity
const weights = scores.map(softmax);       // each row sums to 1
const out = matmul(weights, V);`,
        notes: [
          { line: 1, text: 'Each token’s vector (a row of X) is projected into a query, a key and a value by learned matrices.' },
          { line: 2, text: 'All dot products at once: row i, column j is q_i · k_j, scaled by √d.' },
          { line: 3, text: 'Setting future scores to −∞ makes their softmax weight exactly 0.' },
          { line: 5, text: 'Each output row is the weighted blend of value vectors for one token.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Aspect', 'Trade-off'],
        rows: [
          ['Direct links between all tokens', 'Excellent at long-range relationships, but cost grows with n² — long contexts are expensive'],
          ['More heads', 'More kinds of relationships tracked in parallel, but more parameters and compute'],
          ['Causal (look back only)', 'Required for generating text; embedding/encoder models can let tokens see both directions'],
          ['Exact attention vs approximations', 'Sliding-window or sparse attention reduce cost on very long inputs, at some risk of missing distant links'],
        ],
      },
      { type: 'p', text: 'Engineering tricks make exact attention much faster in practice (computing it in tiles that fit in fast GPU memory, caching keys and values during generation — [KV Cache](#/lesson/kv-cache)) without changing the maths.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**"Attention weights explain the model’s reasoning."** They show where one head looked in one layer; across dozens of heads and layers they are a weak and sometimes misleading explanation.',
          '**"q, k and v are just the word’s embedding."** They are three different learned projections of the token’s current vector — that is what lets a token look for something different from what it offers.',
          '**Forgetting the √d scaling.** Without it, softmax becomes nearly one-hot for long vectors.',
          '**Forgetting the causal mask** when implementing a generator — the model "cheats" in training and fails when generating.',
          '**"One attention step understands the sentence."** Understanding builds up over many layers and heads.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Each token has a query (what it looks for), a key (what it offers) and a value (what it passes on).',
          'Attention: scores = q·k/√d → softmax → weights (sum to 1) → output = weighted sum of values.',
          'The causal mask lets a token see only itself and earlier tokens — required for generating text.',
          'Many heads and layers build up context; the cost is roughly n² in the sequence length.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'att-dot',
      type: 'calculate',
      difficulty: 'easy',
      title: 'A query-key score',
      task: 'A query is q = [1, 2] and a key is k = [3, 1]. What is the dot product q·k?',
      expected: 'A number.',
      answer: 5,
      tolerance: 0,
      verify: () => dot([1, 2], [3, 1]),
      hints: ['Multiply matching numbers: 1×3 and 2×1.', 'Add them.'],
      solution: { explanation: '1×3 + 2×1 = **5**.' },
    },
    {
      id: 'att-masked',
      type: 'predict',
      difficulty: 'easy',
      title: 'What can token 3 see?',
      task: 'In a text-generating model with a causal mask, which tokens can the **3rd** token of a 6-token sentence attend to?',
      expected: 'The set of visible tokens.',
      options: [
        { text: 'Only token 3 itself', why: 'It can also look back at earlier tokens.' },
        { text: 'Tokens 1, 2 and 3', correct: true, why: 'Itself and everything before it — never anything after.' },
        { text: 'All six tokens', why: 'That is attention without a mask, as in encoder/embedding models.' },
      ],
      verify: () => {
        const r = selfAttention({ tokens: ['a', 'b', 'c', 'd', 'e', 'f'], Q: Array(6).fill([1, 0]), K: Array(6).fill([1, 0]), V: Array(6).fill([1, 0]), causal: true });
        return r.weights[2].map((w, j) => (w > 0 ? j + 1 : null)).filter(Boolean).join(',') === '1,2,3' ? 'Tokens 1, 2 and 3' : 'no';
      },
      hints: ['Causal = no looking into the future.'],
      solution: { explanation: 'Tokens 1–3. Scores for tokens 4–6 are removed before softmax.' },
    },
    {
      id: 'att-softmax-2',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Softmax of two scores',
      task: 'Scaled scores for two tokens are [2, 0]. What attention weight does the **first** token get? (Answer as a decimal to 3 places; e² ≈ 7.389.)',
      expected: 'A weight between 0 and 1.',
      answer: 0.881,
      tolerance: 0.002,
      verify: () => softmax([2, 0])[0],
      hints: ['Softmax: e^score / (sum of e^scores).', 'e² / (e² + e⁰) = 7.389 / (7.389 + 1).'],
      solution: { explanation: '7.389 / 8.389 ≈ **0.881**. The second token gets 0.119.' },
    },
    {
      id: 'att-scale',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Scale a score',
      task: '"it" has query [1.5, 0.3, 0.2] and "dog" has key [2, 0, 0.5]. Compute the **scaled** score q·k / √d to 2 decimal places.',
      inputs: 'd = 3',
      expected: 'A number to 2 decimals.',
      answer: 1.79,
      tolerance: 0.01,
      verify: () => dot([1.5, 0.3, 0.2], [2, 0, 0.5]) / Math.sqrt(3),
      hints: ['q·k = 1.5×2 + 0.3×0 + 0.2×0.5.', 'Divide by √3 ≈ 1.732.'],
      solution: { explanation: 'q·k = 3 + 0 + 0.1 = 3.1; 3.1 / 1.732 ≈ **1.79**.' },
    },
    {
      id: 'att-build-weights',
      type: 'build',
      difficulty: 'hard',
      title: 'Write attention weights',
      task: 'Write `attentionWeights(q, keys)` returning the softmax of the scaled scores q·k / √d for each key (d = q.length). Subtract the maximum score before `Math.exp` for numerical safety.',
      inputs: 'A query vector and an array of key vectors.',
      expected: '`attentionWeights([0, 1], [[1, 0], [0, 1]])` ≈ `[0.330, 0.670]`; weights add up to 1.',
      starter: `function attentionWeights(q, keys) {
  // 1. scaled scores  2. softmax
}

console.log(attentionWeights([0, 1], [[1, 0], [0, 1]]));
`,
      checkCode: `if (typeof attentionWeights !== 'function') ai.check('defines attentionWeights()', false, 'Define function attentionWeights(q, keys).');
else {
  const w = attentionWeights([0, 1], [[1, 0], [0, 1]]);
  ai.checkClose('first weight ≈ 0.330', w[0], 0.3302, 0.001);
  ai.checkClose('second weight ≈ 0.670', w[1], 0.6698, 0.001);
  const w2 = attentionWeights([1.5, 0.3, 0.2], [[0.1,0.1,0],[2,0,0.5],[0,0,0.3],[0,0.5,0.2],[0.1,0.1,0],[0,2,0],[0,0,0.2],[0.5,0,0]]);
  ai.checkClose('weights add up to 1', w2.reduce((a, b) => a + b, 0), 1, 1e-9);
  ai.check('"it" attends most to "dog" (index 1)', w2.indexOf(Math.max(...w2)) === 1, 'The largest weight should be at index 1.');
  ai.check('handles huge scores without NaN', attentionWeights([100, 100], [[100, 0], [0, 100], [100, 100]]).every(Number.isFinite), 'Subtract the max score before Math.exp.');
}`,
      hints: ['scores = keys.map((k) => dot(q, k) / Math.sqrt(q.length)) — you can use ai.dot.', 'const m = Math.max(...scores); exps = scores.map((s) => Math.exp(s - m)).', 'Divide each exp by their sum.'],
      solution: {
        explanation: 'Scale, subtract the max (doesn’t change the result but prevents overflow), exponentiate, normalise.',
        code: `function attentionWeights(q, keys) {
  const scores = keys.map((k) => ai.dot(q, k) / Math.sqrt(q.length));
  const m = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - m));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / total);
}

console.log(attentionWeights([0, 1], [[1, 0], [0, 1]]));
`,
      },
    },
    {
      id: 'att-fix-scale',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: attention is too sharp',
      task: 'This attention function gives almost all the weight to one token for long vectors. Something from the formula is missing. Fix it.',
      inputs: 'The code below.',
      expected: '`weights([0, 1], [[1, 0], [0, 1]])` ≈ `[0.330, 0.670]`.',
      starter: `function weights(q, keys) {
  const scores = keys.map((k) => ai.dot(q, k));
  const m = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - m));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / total);
}

console.log(weights([0, 1], [[1, 0], [0, 1]]));
`,
      checkCode: `if (typeof weights !== 'function') ai.check('defines weights()', false, 'Keep the function name.');
else {
  const w = weights([0, 1], [[1, 0], [0, 1]]);
  ai.checkClose('first weight ≈ 0.330', w[0], 0.3302, 0.001);
  const big = new Array(64).fill(0.5);
  const w2 = weights(big, [big, big.map((x) => x * 0.8)]);
  ai.checkClose('64-dimension example is not collapsed', w2[0], 1 / (1 + Math.exp(-(16 - 12.8) / 8)), 0.001);
}`,
      hints: ['Compare with the formula: q·k / √d.'],
      solution: {
        explanation: 'The scores were not divided by √d. Scaling keeps softmax from collapsing onto one token.',
        code: `function weights(q, keys) {
  const scores = keys.map((k) => ai.dot(q, k) / Math.sqrt(q.length));
  const m = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - m));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / total);
}

console.log(weights([0, 1], [[1, 0], [0, 1]]));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'In the library analogy, what is the key?',
      options: [
        { text: 'The question you walk in with', explain: 'That is the query.' },
        { text: 'The label on a book’s spine, used to decide if it matches', correct: true, explain: 'Keys are matched against queries.' },
        { text: 'The book’s contents', explain: 'That is the value — what you take away.' },
      ],
    },
    {
      question: 'What do the attention weights for one token always add up to?',
      options: [
        { text: '1', correct: true, explain: 'They come from softmax, so they form a probability distribution.' },
        { text: 'The number of tokens', explain: 'Softmax normalises them to sum to 1.' },
        { text: '√d', explain: '√d is the scaling factor for scores, not the weight total.' },
      ],
    },
    {
      question: 'Why do text-generating models use a causal mask?',
      options: [
        { text: 'So a token cannot see later tokens — otherwise predicting the next token during training would be cheating', correct: true, explain: 'Generation happens left to right, so training must match that.' },
        { text: 'To make the model run faster on short prompts', explain: 'It saves a little work, but that is not why it exists.' },
        { text: 'To hide private information', explain: 'It is about the order of tokens, not privacy.' },
      ],
    },
    {
      question: 'Why does a 2× longer context cost roughly 4× more attention work?',
      options: [
        { text: 'Every token scores every earlier token, so the number of pairs grows with the square of the length', correct: true, explain: 'n² pairs → (2n)² = 4n².' },
        { text: 'Longer contexts need twice as many layers', explain: 'The number of layers is fixed by the model.' },
        { text: 'The vectors get longer', explain: 'Vector size d is fixed by the model.' },
      ],
    },
  ],

  checks: [
    {
      id: 'it-to-dog',
      compute: () => {
        const r = selfAttention(DOG);
        return [DOG.tokens[strongestLink(r.weights, DOG.focus)], Math.round(r.weights[DOG.focus][1] * 100), Math.round(r.weights[DOG.focus][5] * 100), r.weights[DOG.focus][9]];
      },
      expected: ['dog', 42, 10, 0],
    },
    {
      id: 'two-token',
      compute: () => {
        const r = selfAttention({ tokens: ['a', 'b'], Q: [[1, 0], [0, 1]], K: [[1, 0], [0, 1]], V: [[1, 0], [0, 2]], causal: true });
        return [...r.weights[1], ...r.outputs[1]];
      },
      expected: [0.33, 0.67, 0.33, 1.34],
      tolerance: 0.001,
    },
  ],
};
