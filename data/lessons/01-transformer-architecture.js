// Lesson #2 — Transformer Architecture.

import { transformerParams, weightMemoryBytes, traceForwardPass, FORWARD_PRESETS } from '../../engine/transformer.js';

export default {
  id: 'transformer-architecture',
  topic: 2,
  title: 'Transformer Architecture',
  track: 'llm',
  level: 'beginner',
  module: 1,
  minutes: 35,
  summary: 'The design inside every modern LLM: tokens become vectors, a stack of identical layers refines all of them in parallel, and the last vector predicts the next token.',
  objectives: [
    'Name the parts of a decoder-only transformer and what each does: embeddings, attention, feed-forward (MLP), residual connections, output layer.',
    'Explain why a transformer keeps one vector per token through every layer, and which vector predicts the next token.',
    'Estimate a model’s parameter count and memory from its shape.',
    'Explain why transformers replaced older sequence models.',
  ],
  prerequisites: ['orientation', 'tokenization'],
  related: ['self-attention', 'kv-cache', 'context-windows', 'embeddings', 'quantization', 'lora'],
  keyTerms: [
    { term: 'transformer', definition: 'A neural-network design, introduced in 2017, built from stacked layers of attention and feed-forward blocks. Almost all modern LLMs use it.' },
    { term: 'layer', definition: 'One repeated block of a transformer: an attention step followed by a feed-forward step. Models stack dozens of them.' },
    { term: 'attention', definition: 'The step where each token gathers information from other tokens; explained in the Self-Attention lesson.' },
    { term: 'feed-forward network', definition: 'A small neural network applied to each token’s vector separately inside every layer; also called the MLP.' },
    { term: 'residual connection', definition: 'Adding a step’s output to its input instead of replacing it, so each layer refines rather than overwrites the vector.' },
    { term: 'logits', definition: 'The raw scores the model outputs for every token in the vocabulary, before softmax turns them into probabilities.' },
    { term: 'decoder-only', definition: 'A transformer that generates text left to right, each token only seeing earlier ones. GPT-style LLMs are decoder-only.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Picture an assembly line in a bicycle factory. Every bike frame moves past the same stations in order: one station adds wheels, the next adjusts the brakes, the next tunes the gears. No station builds a whole bike; each one **improves every frame a little**.' },
      { type: 'p', text: 'A [[transformer]] works the same way. Each word of your prompt starts as a rough description (a vector of numbers). It passes through a stack of identical stations — [[layer|layers]] — and each layer refines every word’s description a little, using the other words for context. At the end of the line, the description of the **last** word is used to predict the next word.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The "words" are tokens, the descriptions are vectors with thousands of numbers, and there are dozens of layers. Unlike a factory line, all tokens move through each layer at the same time.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A transformer is a neural network design introduced by researchers at Google in the 2017 paper *Attention Is All You Need*. LLMs use the [[decoder-only]] variant. Its parts:' },
      {
        type: 'table',
        head: ['Part', 'What it does', 'Assembly-line analogy'],
        rows: [
          ['Token embeddings', 'Look up a starting vector for each token ID', 'The raw frame arriving'],
          ['Position information', 'Tell the model where each token is in the sequence', 'A tag with the frame’s place in the queue'],
          ['[[attention|Attention]]', 'Each token gathers information from earlier tokens', 'Stations compare notes about neighbouring frames'],
          ['[[feed-forward network|Feed-forward network]] (MLP)', 'Refines each token’s vector on its own', 'A station working on one frame'],
          ['[[residual connection|Residual connections]]', 'Add each step’s result to the vector instead of replacing it', 'Each station adds parts; it never throws the frame away'],
          ['Output layer', 'Turn the last token’s vector into [[logits]] for every vocabulary token', 'Final inspection decides what comes next'],
        ],
      },
      { type: 'p', text: 'Attention + feed-forward together form one [[layer]]. A model is mostly that layer repeated: GPT-2 small has 12 layers; today’s large models have many more. All the model’s knowledge lives in the numbers inside these blocks — its parameters.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Before transformers, language models were mostly *recurrent* networks (RNNs): they read text one word at a time, carrying a summary forward like a person whispering down a line. Two problems:' },
      {
        type: 'list',
        items: [
          '**Slow to train.** Word 100 had to wait for words 1–99, so training couldn’t use the massive parallelism of GPUs.',
          '**Forgetful.** Information from early words had to survive many steps of summarising, so long-range links ("it" → "dog" ten words earlier) were often lost.',
        ],
      },
      { type: 'p', text: 'Transformers fix both: during training every position is processed in parallel, and attention connects any two positions directly, however far apart. That made it practical to train on trillions of tokens — which is what made LLMs possible.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A prompt of 5 tokens goes into a model with 12 layers. How many vectors come out of the 12th layer?',
        checkId: 'vectors-per-layer',
        options: [
          { text: '1 — the layers combine the tokens into a single summary', explain: 'Layers never merge tokens. Each token keeps its own vector all the way through.' },
          { text: '5 — one per token', correct: true, explain: 'Right. Every layer takes 5 vectors in and gives 5 vectors out. Only at the very end is the last one used to predict the next token.' },
          { text: '60 — 5 tokens × 12 layers', explain: 'Each layer replaces (refines) the 5 vectors; it doesn’t add new ones.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'One **forward pass** — turning a prompt into a prediction for the next token — looks like this:' },
      {
        type: 'flow',
        steps: [
          { label: 'Embed', detail: 'n token IDs → n vectors of size d' },
          { label: 'Layer × L', detail: 'x = x + attention(x); x = x + mlp(x)' },
          { label: 'Last vector', detail: 'Take the final vector of the last token' },
          { label: 'Logits → softmax', detail: 'Score every vocabulary token; turn scores into probabilities' },
        ],
      },
      { type: 'p', text: 'Three ideas make this work:' },
      {
        type: 'list',
        items: [
          '**The residual stream.** `x = x + attention(x)` adds what attention found to the existing vector. Each layer makes a small correction, and information from early layers can flow straight to the end.',
          '**Attention moves information between tokens; the MLP processes it.** Attention is the only place where tokens interact. The feed-forward network then transforms each vector on its own — much of the model’s "knowledge" is stored in these MLP weights.',
          '**Causal masking.** In a decoder-only model each token can only look at earlier tokens, so the same model can be trained on every position at once and then generate text left to right.',
        ],
      },
      { type: 'p', text: 'To write an answer, this whole pass is run once per generated token: predict, pick, append, repeat. (The [KV Cache](#/lesson/kv-cache) avoids redoing work for earlier tokens.)' },
      { type: 'p', text: '**Where do the parameters live?** In a standard layer, attention has four d×d weight matrices (for queries, keys, values and the output), and the MLP expands each vector to 4d and back — two d×4d matrices. That is about **12·d²** numbers per layer:' },
      {
        type: 'worked',
        title: 'Counting GPT-2 small’s parameters',
        checkId: 'gpt2-params',
        steps: [
          { text: 'Shape: 12 layers, d = 768, vocabulary 50,257, 1,024 learned positions' },
          { text: 'Per layer: 12 × 768²', value: '7,077,888' },
          { text: 'All 12 layers', value: '84,934,656' },
          { text: 'Embeddings: (50,257 + 1,024) × 768', value: '39,383,808' },
          { text: 'Total', value: '≈ 124.3 million' },
        ],
        result: 'GPT-2 small’s published size is 124 million parameters — the 12·d² rule gets you there (it ignores small biases and normalization weights).',
      },
      {
        type: 'worked',
        title: 'From parameters to memory',
        checkId: 'memory',
        steps: [
          { text: 'Each parameter stored in 16-bit format takes 2 bytes' },
          { text: 'GPT-2 small: 124.3 million × 2 bytes', value: '≈ 0.25 GB' },
          { text: 'A 7-billion-parameter model: 7,000,000,000 × 2 bytes', value: '14 GB' },
        ],
        result: 'Just holding a 7B model’s weights needs about 14 GB of GPU memory — before any working memory for requests. Storing numbers in fewer bits shrinks this ([Quantization](#/lesson/quantization)).',
      },
    ],
    visual: [
      { type: 'p', text: 'Follow a prompt through the assembly line. Watch that there is always one vector per token, that every layer changes every vector, and that only the last token’s vector makes the prediction. Then try the parameter calculator.' },
      { type: 'viz', id: 'transformer', caption: 'Weights are random and the final probabilities illustrative; the flow and shapes are real.' },
    ],
    code: [
      { type: 'p', text: 'The forward pass in a few lines of JavaScript, with toy sizes, and a parameter calculator.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tf-params',
            title: 'Parameter and memory calculator',
            description: 'Apply the 12·d² rule to a few model shapes.',
            code: `function params({ layers, d, vocab }) {
  const perLayer = 12 * d * d;            // attention 4·d² + MLP 8·d²
  return layers * perLayer + vocab * d;   // + token embeddings
}

const shapes = [
  { name: 'GPT-2 small-like', layers: 12, d: 768, vocab: 50257 },
  { name: 'medium', layers: 24, d: 2048, vocab: 100000 },
  { name: '7B-class', layers: 32, d: 4096, vocab: 32000 },
];
for (const s of shapes) {
  const p = params(s);
  console.log(s.name.padEnd(18), (p / 1e9).toFixed(2), 'billion params,', (p * 2 / 1e9).toFixed(1), 'GB at 16-bit');
}
`,
          },
          {
            id: 'tf-residual',
            title: 'Why residual connections help',
            description: 'Refine a vector over 5 layers with and without adding the input back.',
            code: `const layer = (v) => v.map((x) => 0.3 * Math.tanh(x));  // a weak, lossy transformation
let withResidual = [1.0, -0.5, 0.8];
let without = [1.0, -0.5, 0.8];
for (let l = 1; l <= 5; l++) {
  withResidual = withResidual.map((x, i) => x + layer(withResidual)[i]);  // x = x + f(x)
  without = layer(without);                                              // x = f(x)
  console.log('layer', l, 'with:', withResidual.map((x) => x.toFixed(2)).join(' '), ' without:', without.map((x) => x.toFixed(3)).join(' '));
}
// Without the residual, the original information fades away layer by layer.
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the core loop of a decoder-only transformer, in simplified pseudo-JavaScript:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `let x = tokens.map((id, i) => embed[id] + position[i]);
for (const layer of layers) {
  x = add(x, layer.attention(x));   // tokens share information (causal)
  x = add(x, layer.mlp(x));         // each token refined on its own
}
const logits = matmul(x.at(-1), embed.transpose());
const probs = softmax(logits);`,
        notes: [
          { line: 1, text: 'One vector per token: what the token is plus where it is.' },
          { line: 3, text: 'The residual connection: add attention’s result to x rather than replacing x.' },
          { line: 4, text: 'The feed-forward network works on each token separately.' },
          { line: 6, text: 'Only the last token’s vector is compared with every vocabulary entry (many models reuse the embedding table here).' },
          { line: 7, text: 'Logits → probabilities; then a token is picked ([Temperature and Top-p](#/lesson/temperature-top-p)).' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Bigger…', 'Gives you', 'Costs you'],
        rows: [
          ['More layers / larger d', 'Usually better quality and reasoning', 'More memory, slower and more expensive per token'],
          ['Longer context', 'More text the model can use at once', 'Attention compares every pair of tokens: doubling the length means ~4× more attention scores per layer'],
          ['Larger vocabulary', 'Fewer tokens per text', 'A bigger embedding table'],
        ],
      },
      {
        type: 'worked',
        title: 'Why long prompts get expensive',
        checkId: 'attention-pairs',
        steps: [
          { text: '1,000 tokens: every token scores every token', value: '1,000,000 scores' },
          { text: '2,000 tokens', value: '4,000,000 scores' },
        ],
        result: 'Twice the tokens, four times the attention work per head and layer (n²). That is why long contexts cost more and models have context limits.',
      },
      { type: 'p', text: 'Alternatives exist (mixture-of-experts layers that only use part of the network per token, state-space models with linear cost), but the transformer remains the default design for LLMs.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**"Each layer handles one word."** Every layer processes all tokens; layers differ in what they refine, not which tokens they handle.',
          '**"The model stores its training text."** It stores learned parameters. It can sometimes reproduce memorised passages, but there is no text database inside.',
          '**"Transformers read left to right like a person."** In training all positions are processed in parallel; the causal mask only stops tokens from seeing later ones.',
          '**Confusing encoder and decoder models.** Embedding models (like the one in [Embeddings](#/lesson/embeddings)) are usually encoder-style and let every token see every other; chat LLMs are decoder-only.',
          '**"More layers is always better."** Quality also depends on data, training and fit for the task; a smaller model is often good enough and much cheaper.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A decoder-only transformer: embed tokens → L identical layers (attention + MLP with residual connections) → last vector → logits → softmax.',
          'There is one vector per token at every layer; attention mixes information between tokens, the MLP refines each one.',
          'Parameters ≈ 12·d² per layer plus embeddings; at 16-bit, memory ≈ parameters × 2 bytes.',
          'Transformers train in parallel and link distant tokens directly — the reason LLMs became possible — but attention cost grows with the square of the context length.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'tf-vectors-out',
      type: 'predict',
      difficulty: 'easy',
      title: 'Vectors through the layers',
      task: 'A prompt of **8 tokens** goes through a 24-layer model. How many vectors does layer 24 output?',
      expected: 'A count of vectors.',
      options: [
        { text: '1', why: 'Layers never merge tokens into one vector.' },
        { text: '8', correct: true, why: 'One vector per token, at every layer.' },
        { text: '192', why: 'That would be 8 × 24 — but each layer refines the same 8 vectors.' },
      ],
      verify: () => String(traceForwardPass({ tokens: 'a b c d e f g h'.split(' '), layers: 2, candidates: FORWARD_PRESETS[0].candidates }).steps.at(-1).state.history.at(-1).vectors.length),
      hints: ['Does a layer change the number of vectors?'],
      solution: { explanation: '8 — one per token. Only the last one is used for the prediction.' },
    },
    {
      id: 'tf-memory-7b',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Memory for the weights',
      task: 'How many **GB** are needed just to store a 7-billion-parameter model in 16-bit format (2 bytes per parameter)? Use 1 GB = 1,000,000,000 bytes.',
      inputs: '7,000,000,000 parameters × 2 bytes',
      expected: 'Gigabytes.',
      answer: 14,
      tolerance: 0.01,
      verify: () => weightMemoryBytes(7e9) / 1e9,
      hints: ['Multiply parameters by 2 bytes.', 'Divide by 1,000,000,000.'],
      solution: { explanation: '7 × 10⁹ × 2 = 14 × 10⁹ bytes = **14 GB**.' },
    },
    {
      id: 'tf-per-layer',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Parameters in one layer',
      task: 'Using the 12·d² rule, how many parameters are in **one layer** of a model with d = 1,024?',
      expected: 'A whole number.',
      answer: 12582912,
      tolerance: 0,
      verify: () => transformerParams({ layers: 1, dModel: 1024, vocab: 0 }).perLayer,
      hints: ['1,024² = 1,048,576.', 'Multiply by 12.'],
      solution: { explanation: '12 × 1,024² = 12 × 1,048,576 = **12,582,912** (attention: 4d² = 4,194,304; MLP: 8d² = 8,388,608).' },
    },
    {
      id: 'tf-double-context',
      type: 'predict',
      difficulty: 'medium',
      title: 'Doubling the context',
      task: 'You double a prompt from 3,000 to 6,000 tokens. Roughly how does the number of **attention scores** per layer and head change?',
      expected: 'The growth factor.',
      options: [
        { text: 'It doubles', why: 'That would be true if each token only looked at itself. Every token scores every (earlier) token.' },
        { text: 'It roughly quadruples', correct: true, why: 'Scores grow with n²: (2n)² = 4n². (With a causal mask it is about half of n², but doubling still means ×4.)' },
        { text: 'It stays the same', why: 'More tokens means more pairs to score.' },
      ],
      verify: () => ((6000 * 6000) / (3000 * 3000) === 4 ? 'It roughly quadruples' : 'no'),
      hints: ['How many pairs are there among n tokens?'],
      solution: { explanation: 'n² → (2n)² = 4n²: about **4×**.' },
    },
    {
      id: 'tf-build-params',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the parameter estimator',
      task: 'Write `estimateParams({ layers, d, vocab, positions = 0 })` that returns layers × 12·d² + (vocab + positions) × d.',
      inputs: 'An object with layers, d, vocab and optionally positions.',
      expected: 'GPT-2 small (12, 768, 50257, 1024) → 124,318,464.',
      starter: `function estimateParams({ layers, d, vocab, positions = 0 }) {
  // your code here
}

console.log(estimateParams({ layers: 12, d: 768, vocab: 50257, positions: 1024 }));
`,
      checkCode: `if (typeof estimateParams !== 'function') ai.check('defines estimateParams()', false, 'Define function estimateParams(config).');
else {
  ai.checkEqual('GPT-2 small shape', estimateParams({ layers: 12, d: 768, vocab: 50257, positions: 1024 }), 124318464);
  ai.checkEqual('positions default to 0', estimateParams({ layers: 1, d: 10, vocab: 5 }), 1250);
  ai.checkEqual('7B-class shape', estimateParams({ layers: 32, d: 4096, vocab: 32000 }), 32 * 12 * 4096 * 4096 + 32000 * 4096);
}`,
      hints: ['Per layer: 12 * d * d.', 'Embeddings: (vocab + positions) * d.'],
      solution: {
        explanation: 'Layers dominate for big models: the 7B-class shape has ~6.4 billion parameters in its layers and only ~0.13 billion in embeddings.',
        code: `function estimateParams({ layers, d, vocab, positions = 0 }) {
  return layers * 12 * d * d + (vocab + positions) * d;
}

console.log(estimateParams({ layers: 12, d: 768, vocab: 50257, positions: 1024 }));
`,
      },
    },
    {
      id: 'tf-fix-generate',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: generation repeats itself',
      task: '`generate` should repeatedly predict the next token, **append it to the context** and continue. It returns "the the the the". Fix it so that, with this toy predictor, `generate(["The","cat"], 4)` returns "sat on the mat".',
      inputs: 'A starting list of tokens and a number of steps.',
      expected: 'generate(["The", "cat"], 4) === "sat on the mat".',
      starter: `// A toy "model": predicts the next token from the last one.
const NEXT = { The: 'cat', cat: 'sat', sat: 'on', on: 'the', the: 'mat', mat: '.' };
const predictNext = (context) => NEXT[context[context.length - 1]] ?? '.';

function generate(prompt, steps) {
  const context = [...prompt];
  const out = [];
  for (let i = 0; i < steps; i++) {
    const next = predictNext(prompt);
    out.push(next);
  }
  return out.join(' ');
}

console.log(generate(['The', 'cat'], 4));
`,
      checkCode: `if (typeof generate !== 'function') ai.check('defines generate()', false, 'Keep the function name.');
else {
  ai.checkEqual('continues the text', generate(['The', 'cat'], 4), 'sat on the mat');
  ai.checkEqual('works from another start', generate(['on'], 3), 'the mat .');
}`,
      hints: ['What does predictNext receive on every step?', 'The prediction should use the growing context, and each new token must be added to it.'],
      solution: {
        explanation: 'Each step must feed the model the text so far — including the tokens it just generated. Pass `context` (not `prompt`) and push each new token onto it.',
        code: `const NEXT = { The: 'cat', cat: 'sat', sat: 'on', on: 'the', the: 'mat', mat: '.' };
const predictNext = (context) => NEXT[context[context.length - 1]] ?? '.';

function generate(prompt, steps) {
  const context = [...prompt];
  const out = [];
  for (let i = 0; i < steps; i++) {
    const next = predictNext(context);
    context.push(next);
    out.push(next);
  }
  return out.join(' ');
}

console.log(generate(['The', 'cat'], 4));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What is the job of the attention step inside a layer?',
      options: [
        { text: 'Let each token gather information from other (earlier) tokens', correct: true, explain: 'Attention is the only place tokens interact.' },
        { text: 'Turn token IDs into vectors', explain: 'That is the embedding lookup at the start.' },
        { text: 'Pick the next token', explain: 'Picking happens after the output layer and softmax.' },
      ],
    },
    {
      question: 'What does a residual connection do?',
      options: [
        { text: 'Adds a step’s output to its input, so layers refine the vector instead of replacing it', correct: true, explain: 'x = x + f(x): information from earlier layers is preserved.' },
        { text: 'Removes tokens that are no longer needed', explain: 'No tokens are removed inside the model.' },
        { text: 'Connects the model to the internet', explain: 'It is purely internal arithmetic.' },
      ],
    },
    {
      question: 'Why did transformers replace recurrent networks for language?',
      options: [
        { text: 'They process all positions in parallel during training and connect distant tokens directly', correct: true, explain: 'That made training on enormous datasets practical and long-range links easier.' },
        { text: 'They need fewer parameters for the same quality', explain: 'Their advantage was parallel training and long-range attention, not parameter count.' },
        { text: 'They don’t need training data', explain: 'They need huge amounts of it.' },
      ],
    },
    {
      question: 'Which token’s final vector is used to predict the next token?',
      options: [
        { text: 'The first token’s', explain: 'The first token has seen the least context.' },
        { text: 'An average of all tokens’ vectors', explain: 'That is how embedding models pool (see Embeddings); next-token prediction uses the last position.' },
        { text: 'The last token’s', correct: true, explain: 'It has attended to everything before it.' },
      ],
    },
  ],

  checks: [
    {
      id: 'vectors-per-layer',
      compute: () => traceForwardPass({ tokens: ['a', 'b', 'c', 'd', 'e'], layers: 12, candidates: FORWARD_PRESETS[0].candidates }).steps.at(-1).state.history.map((h) => h.vectors.length),
      expected: new Array(25).fill(5),
    },
    {
      id: 'gpt2-params',
      compute: () => {
        const p = transformerParams({ layers: 12, dModel: 768, vocab: 50257, positions: 1024 });
        return [p.perLayer, p.layersTotal, p.embeddings, p.total];
      },
      expected: [7077888, 84934656, 39383808, 124318464],
    },
    { id: 'memory', compute: () => [weightMemoryBytes(124318464) / 1e9, weightMemoryBytes(7e9) / 1e9], expected: [0.25, 14], tolerance: 0.01 },
    { id: 'attention-pairs', compute: () => [1000 ** 2, 2000 ** 2], expected: [1e6, 4e6] },
  ],
};
