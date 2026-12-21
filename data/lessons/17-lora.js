// Lesson #95 — Fine-tuning with LoRA.

import { loraParams, compareRanks, updateSpectrum, mergeCheck, initCheck, alphaSweep, storagePlan, adapterParamsFor, TOY_TASK } from '../../engine/tuning/lora.js';
import { paramCounts, LLAMA_3_2_1B } from '../../data/tuning/model-shapes.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const r4 = (x) => Math.round(x * 10000) / 10000;
const rows = () => Object.fromEntries(compareRanks().rows.map((r) => [r.label, r]));

export default {
  id: 'lora',
  topic: 95,
  title: 'Fine-tuning with LoRA',
  track: 'llm',
  level: 'advanced',
  module: 17,
  minutes: 30,
  summary: 'LoRA fine-tunes a model by freezing every pretrained weight and training two small matrices per layer whose product is the change. On Llama 3.2 1B that is 851,968 trainable numbers instead of 1.24 billion. This lesson trains a toy layer for real, full fine-tuning against LoRA at ranks 1 to 8, and shows why a low-rank change is often enough, how the adapter is merged for serving, and what α and r do.',
  objectives: [
    'Explain how LoRA changes a layer: W0·x + (α / r)·B·A·x with W0 frozen, B starting at zero.',
    'Count the trainable parameters of a LoRA configuration on a real model.',
    'Choose a rank and target layers, and know when merging, swapping or keeping adapters separate makes sense.',
  ],
  prerequisites: ['transformer-architecture', 'self-attention'],
  related: ['qlora', 'quantization', 'rag-vs-fine-tuning', 'open-vs-closed-models'],
  keyTerms: [
    { term: 'fine-tuning', definition: 'Continuing to train a pretrained model on your own examples so it behaves the way you want.' },
    { term: 'full fine-tuning', definition: 'Fine-tuning that updates every weight of the model, so the optimizer must hold state for all of them.' },
    { term: 'LoRA', definition: 'Low-Rank Adaptation (Hu et al., 2021): freeze the pretrained weights and train, for chosen weight matrices, two small matrices B and A whose product (scaled by α/r) is added to the frozen weight.' },
    { term: 'rank', definition: 'Here, r: the inner size of B (d × r) and A (r × k). A product B·A can only change the layer in r independent directions.' },
    { term: 'adapter', definition: 'The small set of trained LoRA matrices for one task, saved separately from the base model.' },
    { term: 'merge', definition: 'Adding (α / r)·B·A into the frozen weight once, so serving needs no extra computation.' },
    { term: 'overfitting', definition: 'Fitting the noise in a small training set so well that results on new examples get worse.' },
  ],
  checked: [
    { subject: 'LoRA paper (Hu et al., arXiv 2106.09685 v2)', version: 'v2, 16 Oct 2021', date: '2026-12-21', source: 'arxiv.org/abs/2106.09685 (read from a stored copy; arXiv refused direct requests from the cloud session)' },
    { subject: 'Hugging Face PEFT: LoraConfig defaults and the Quicktour', version: 'peft 0.22.0', date: '2026-12-21', source: 'github.com/huggingface/peft at tag v0.22.0 (src/peft/tuners/lora/config.py, docs/source/quicktour.md); huggingface.co was not reachable' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Instead of repainting the whole house, add a few removable stickers: train small add-on matrices instead of all the model\u2019s weights.' },
      { type: 'p', text: 'The house stays as it was. If you do not like the stickers you peel them off, and a different family can put different stickers on the same house. LoRA keeps the pretrained model untouched and trains a small add-on per task.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[fine-tuning]] keeps training a pretrained model on your examples. [[full fine-tuning]] updates every weight. [[LoRA]] instead freezes the pretrained weight matrix W0 (d outputs × k inputs) of chosen layers and learns a change ΔW = (α / r)·B·A, where B is d × r and A is r × k. The [[rank]] r is small (1 to 64 is common), so B and A together have r·(d + k) numbers instead of d·k.' },
      { type: 'math', formula: 'h = W0·x + (α / r)·B·(A·x)', explain: 'W0 is frozen. Only A and B are trained. B starts at zero, so at step 0 the layer behaves exactly like the pretrained one.' },
      { type: 'p', text: 'The trained B and A are the [[adapter]]. You can keep it as a separate small file and add it at run time, or [[merge]] it: compute W = W0 + (α / r)·B·A once and serve W like any normal weight, with no extra computation (Hu et al. stress this "no additional inference latency").' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Memory.** Full fine-tuning with the Adam optimizer keeps gradients and two extra numbers per weight for every weight. LoRA keeps them only for the adapter (the next lesson does the arithmetic: [QLoRA](#/lesson/qlora)).',
        '**Storage and switching.** An adapter for Llama 3.2 1B at r = 8 on two layer types is 1.7 MB at 16 bits per number; the model is 2.47 GB. One base model can serve many adapters.',
        '**Small data.** With few examples, fewer trainable numbers overfit less. In the toy run below LoRA at the right rank beats full fine-tuning on new examples.',
        '**Paper result.** On GPT-3 175B, Hu et al. report about 10,000 times fewer trainable parameters and 3 times less GPU memory than full fine-tuning with Adam, with quality on par or better on their benchmarks.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'A toy layer\u2019s new task really needs a change of rank 2. It is trained on only 48 noisy examples. Which ends with the lowest loss on 400 new examples?', checkId: 'toy', options: [
        { text: 'LoRA with r = 2 (128 trainable numbers): 0.106', correct: true, explain: 'It can represent the change, and has too few numbers to fit much of the noise.' },
        { text: 'Full fine-tuning (1,024 trainable numbers): 0.253', explain: 'It has the lowest training loss (0.031, below the noise level), so it has fitted noise: worse on new examples.' },
        { text: 'LoRA with r = 1: 0.800', explain: 'One direction cannot represent a change that needs two.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Counting parameters.** A linear layer from k inputs to d outputs has d·k weights. A LoRA adapter on it has r·(d + k). Llama 3.2 1B (hidden size 2048, 16 layers, key and value projections of size 512) has 1,235,814,400 parameters. PEFT\u2019s default LoRA config for it adapts q_proj and v_proj with r = 8:' },
      { type: 'worked', title: 'LoRA parameters on Llama 3.2 1B (q_proj and v_proj, r = 8)', checkId: 'llama-qv', steps: [
        { text: 'q_proj: 2048 → 2048', value: '8 × (2048 + 2048) = 32,768 per layer' },
        { text: 'v_proj: 2048 → 512', value: '8 × (2048 + 512) = 20,480 per layer' },
        { text: '× 16 layers', value: '(32,768 + 20,480) × 16 = 851,968' },
        { text: 'Share of 1,235,814,400 + 851,968', value: '0.0689%' },
      ], result: '851,968 trainable numbers in 32 adapter layers: exactly what PEFT 0.22.0\u2019s Quicktour prints for this model.' },
      { type: 'p', text: 'Adapting every linear layer (q, k, v, o and the three MLP projections) at r = 16 gives 11,272,192, still 0.9% of the model. The QLoRA paper found adapters on all linear layers were needed to match full fine-tuning in its experiments; the LoRA paper adapted only the attention projections. Which layers is a choice to test, not a constant.' },
      { type: 'p', text: '**2. A toy layer, trained for real.** A 32 × 32 "pretrained" matrix W0 must learn a new task whose true change has rank 2. There are 48 training examples with noise and 400 held-out examples. Each method is trained with Adam for 400 steps:' },
      { type: 'label', kind: 'simulated' },
      { type: 'table', caption: 'Toy layer, mean squared error (lower is better). The noise alone gives 0.088 on held-out examples.', head: ['Method', 'Trainable numbers', 'Training loss', 'Held-out loss'], rows: [
        ['Pretrained W0, no training', '0', '2.394', '2.336'],
        ['Full fine-tuning', '1,024', '0.031', '0.253'],
        ['LoRA r = 1', '64', '0.710', '0.800'],
        ['LoRA r = 2', '128', '0.082', '0.106'],
        ['LoRA r = 4', '256', '0.072', '0.124'],
        ['LoRA r = 8', '512', '0.057', '0.156'],
      ] },
      { type: 'p', text: 'Full fine-tuning drives its training loss below the noise level: it has memorised noise ([[overfitting]]). Rank 1 is too small. Rank 2 is best, and higher ranks drift back towards full fine-tuning. With more data the gap closes; the point is that rank is a capacity knob.' },
      { type: 'p', text: '**3. Why low rank is enough.** Take the change full fine-tuning made, ΔW = W − W0, and measure how much of it lies along its strongest directions (its singular values). The top two directions hold 94.3% of the change; the remaining 30 directions are mostly fitted noise. Hu et al. found the same pattern in real models: the updates have a low "intrinsic rank", and in their GPT-3 experiments r = 1 already worked for the query and value projections.' },
      { type: 'p', text: '**4. Starting at zero, merging exactly.** With B = 0 the adapted layer\u2019s held-out loss at step 0 is 2.336, identical to the pretrained layer. Starting both B and A random begins at 3.382, worse than doing nothing, which in a real model means training starts from a damaged model. After training, the merged weight W0 + (α/r)·B·A gives the same outputs as the adapter path to within 10⁻¹⁴ (rounding).' },
      { type: 'p', text: '**5. α and r.** The update is scaled by α / r. Hu et al. set α to the first r they tried and did not tune it, so changing r does not force a new learning rate. In the toy run (r = 4, 100 steps, same learning rate) α = 1, 4, 16 and 64 end at held-out losses 0.520, 0.204, 0.125 and 0.110: a larger α makes the adapter move faster. PEFT\u2019s defaults are r = 8 and lora_alpha = 8; its `use_rslora` option scales by α / √r instead.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'A real fine-tune trains adapters on hundreds of matrices at once, on text, with a loss over next tokens; results depend on data quality far more than on the exact rank. The toy layer has random inputs and a known answer so that every number here can be checked. Measure your own task with held-out evals before and after.' },
    ],
    visual: [
      { type: 'p', text: 'Change the method and rank and watch the held-out loss; the table at the end counts the same adapter on Llama 3.2 1B.' },
      { type: 'viz', id: 'lora' },
    ],
    code: [
      { type: 'p', text: 'In the playground: `ai.loraParams({ targets, r })` counts adapter parameters on Llama 3.2 1B, `ai.trainLora({ method, r, alpha, steps })` trains the toy layer, `ai.compareRanks()` runs the table above, and `ai.mat` has small matrix helpers.' },
      { type: 'playground', examples: [
        { id: 'lora-count', title: 'Count an adapter', description: 'Trainable parameters for three target sets.', code: `for (const targets of ['q,v', 'q,k,v,o', 'all-linear']) {
  const p = ai.loraParams({ targets, r: 8 });
  console.log(targets, p.trainable.toLocaleString('en-US'), (p.share * 100).toFixed(3) + '%');
}
` },
        { id: 'lora-ranks', title: 'Ranks against full fine-tuning', description: 'The toy layer, trained for real.', code: `const c = ai.compareRanks();
console.log('noise floor', c.floor.toFixed(3));
for (const r of c.rows) console.log(r.label.padEnd(18), String(r.trainable).padStart(5), 'train', r.trainLoss.toFixed(3), 'held-out', r.testLoss.toFixed(3));
` },
        { id: 'lora-merge', title: 'Merge and check', description: 'Adapter path and merged weight give the same outputs.', code: `const t = ai.trainLora({ method: 'lora', r: 2, alpha: 2 });
const task = ai.toyTask();
const merged = ai.mergeWeights(task.W0, t.B, t.A, 2, 2);
const a = ai.adapterForward(task.W0, t.B, t.A, 2, 2, task.Xte);
const b = ai.mat.matmul(merged, task.Xte);
console.log('largest difference', ai.mat.maxAbsDiff(a, b));
` },
      ] },
      { type: 'p', text: 'With PEFT (Python), following its Quicktour and `LoraConfig` at version 0.22.0. Your training loop (for example the Transformers `Trainer`) stays the same.' },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (PEFT 0.22.0 docs)', code: `from transformers import AutoModelForCausalLM
from peft import LoraConfig, TaskType, get_peft_model

model = AutoModelForCausalLM.from_pretrained("meta-llama/Llama-3.2-1B")
peft_config = LoraConfig(target_modules=["q_proj"], task_type=TaskType.CAUSAL_LM,
                         inference_mode=False, r=8, lora_alpha=32, lora_dropout=0.1)
peft_model = get_peft_model(model, peft_config)
peft_model.print_trainable_parameters()

# ... train ...
merged = peft_model.merge_and_unload()   # fold B·A into the base weights for serving`, notes: [{ line: 5, text: 'target_modules picks layers by name suffix; "all-linear" adapts every linear layer except the output layer.' }, { line: 7, text: 'get_peft_model replaces the targeted layers in place; the base weights are frozen.' }, { line: 11, text: 'Or keep the adapter separate and load different adapters on one base model.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Full fine-tuning', 'Every weight can change', 'Memory for gradients and optimizer state of all weights; a full copy per task; overfits small data'],
        ['LoRA, low r', 'Tiny adapter, little memory, regularised', 'May be too small for a big change (rank 1 in the toy)'],
        ['LoRA, high r or all layers', 'More capacity', 'More memory; approaches full fine-tuning\u2019s overfitting'],
        ['Merged adapter', 'No extra computation when serving', 'One merged copy per task'],
        ['Separate adapters', 'One base model, many tasks; swap per request', 'Extra multiply per adapted layer unless the server batches adapters'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Initialising B randomly.** The model starts away from the pretrained behaviour (3.382 against 2.336 in the toy). PEFT\u2019s default sets B to zero.',
        '**Raising r to fix a data problem.** Bad or too few examples are not solved by capacity; full fine-tuning overfitted most.',
        '**Changing r without thinking about α.** The scale is α / r; keep α tied to r or retune the learning rate.',
        '**Expecting LoRA to teach new facts reliably.** It changes behaviour well; for facts that change, see [RAG vs Fine-tuning](#/lesson/rag-vs-fine-tuning).',
        '**No held-out evaluation.** Training loss kept falling for full fine-tuning while held-out loss got worse.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'LoRA: h = W0·x + (α/r)·B·A·x; W0 frozen, B starts at 0, only A and B train.',
        'Parameters per adapted layer: r·(d + k). Llama 3.2 1B, q and v, r = 8: 851,968 (0.0689%).',
        'In the toy run, rank 2 matched a rank-2 change best (0.106) and beat full fine-tuning (0.253), which overfitted.',
        'Merge W0 + (α/r)·B·A for serving with no extra cost, or keep adapters separate to swap tasks.',
        'Rank, α and target layers are choices to test with held-out evals.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'lora-easy-count',
      type: 'calculate',
      difficulty: 'easy',
      title: 'One adapter',
      task: 'A linear layer maps 2,048 inputs to 2,048 outputs. How many trainable numbers does a LoRA adapter with r = 8 add to it?',
      expected: 'An integer.',
      answer: 32768,
      tolerance: 0,
      verify: () => adapterParamsFor(2048, 2048, 8),
      hints: ['B is 2048 × 8 and A is 8 × 2048.', 'r · (d + k).'],
      solution: { explanation: '8 × (2048 + 2048) = **32,768**, against 2048 × 2048 = 4,194,304 weights in the layer: 0.78%.' },
    },
    {
      id: 'lora-easy-start',
      type: 'predict',
      difficulty: 'easy',
      title: 'Step 0',
      task: 'LoRA starts with B = 0 and A random. Before any training, what does the adapted model output?',
      expected: 'One option.',
      options: [
        { text: 'Exactly what the pretrained model outputs', correct: true, why: 'B·A = 0, so W0·x + 0.' },
        { text: 'Random outputs, because A is random', why: 'A is multiplied by B = 0.' },
        { text: 'Zeros', why: 'W0·x is still there.' },
      ],
      verify: () => { const i = initCheck(); return i.zeroStart === i.baseTest ? 'Exactly what the pretrained model outputs' : 'Random outputs, because A is random'; },
      hints: ['What is B·A when B is all zeros?'],
      solution: { explanation: 'Training starts from the pretrained behaviour and moves away only as far as the data push it.' },
    },
    {
      id: 'lora-medium-total',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A whole model',
      task: 'Llama 3.2 1B has 16 layers. Each has q_proj (2048 → 2048) and v_proj (2048 → 512). How many trainable numbers does LoRA with r = 8 on q_proj and v_proj add in total?',
      expected: 'An integer.',
      answer: 851968,
      tolerance: 0,
      verify: () => loraParams({ targets: 'q,v', r: 8 }).trainable,
      hints: ['Per layer: 8·(2048 + 2048) + 8·(2048 + 512).', 'Then × 16.'],
      solution: { explanation: '(32,768 + 20,480) × 16 = **851,968**, the number PEFT prints for this model with its default config.' },
    },
    {
      id: 'lora-medium-rank',
      type: 'design',
      difficulty: 'medium',
      title: 'Pick a rank',
      task: 'You fine-tune on 3,000 examples and r = 8 gives good held-out results. A colleague wants r = 64 "to be safe". What do you do?',
      expected: 'One option.',
      options: [
        { text: 'Try r = 64 against r = 8 on the same held-out set and keep r = 8 unless 64 is measurably better', correct: true, why: 'More rank is more capacity and more memory; it can overfit as in the toy (r = 8 was worse than r = 2 there).' },
        { text: 'Use r = 64: higher rank is always better', why: 'In the toy, higher ranks drifted towards full fine-tuning\u2019s overfitting.' },
        { text: 'Use r = 1 to save memory', why: 'Too small can fail badly (0.800 in the toy).' },
      ],
      hints: ['What did the toy table show for r = 4 and r = 8?'],
      solution: { explanation: 'Rank is a hyperparameter: measure it, together with which layers you adapt.' },
    },
    {
      id: 'lora-medium-store',
      type: 'calculate',
      difficulty: 'medium',
      title: 'One adapter per customer',
      task: 'Acme serves 100 business customers, each with its own fine-tune of Llama 3.2 1B (1,235,814,400 parameters). Each LoRA adapter has 851,968 parameters. At 2 bytes per number, how many gigabytes do one base model plus 100 adapters take? (1 GB = 10⁹ bytes)',
      expected: 'Gigabytes, two decimals.',
      answer: 2.64,
      tolerance: 0.005,
      verify: () => Math.round(storagePlan().withAdapters / 1e7) / 100,
      hints: ['Base: 1,235,814,400 × 2 bytes. Adapters: 100 × 851,968 × 2 bytes.'],
      solution: { explanation: '2.4716 GB + 0.1704 GB = **2.64 GB**, against 247.16 GB for 100 full copies.' },
    },
    {
      id: 'lora-fix-count',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'An adapter bigger than the model',
      task: '`loraCount(modules, r, layers)` should return the trainable LoRA parameters: for each module [name, inFeatures, outFeatures], r · (in + out), times the number of layers. Fix it.',
      expected: 'For q_proj (2048 → 2048) and v_proj (2048 → 512), r = 8 and 16 layers: 851968.',
      starter: `function loraCount(modules, r, layers) {
  let total = 0;
  for (const [, inF, outF] of modules) total += r * inF * outF;
  return total;
}

console.log(loraCount([['q_proj', 2048, 2048], ['v_proj', 2048, 512]], 8, 16));
`,
      checkCode: `ai.checkEqual('q and v, r = 8', loraCount([['q_proj', 2048, 2048], ['v_proj', 2048, 512]], 8, 16), 851968);
ai.checkEqual('one 2048 layer, r = 8', loraCount([['q_proj', 2048, 2048]], 8, 1), 32768);
const all = ai.linearModules();
ai.checkEqual('all linear, r = 16', loraCount(all, 16, 16), ai.loraParams({ targets: 'all-linear', r: 16 }).trainable);`,
      hints: ['B is out × r and A is r × in: add, do not multiply, in and out.', 'Do not forget the layers.'],
      solution: {
        code: `function loraCount(modules, r, layers) {
  let total = 0;
  for (const [, inF, outF] of modules) total += r * (inF + outF);
  return total * layers;
}

console.log(loraCount([['q_proj', 2048, 2048], ['v_proj', 2048, 512]], 8, 16));
`,
        explanation: 'Two bugs: r · in · out is r copies of the full matrix (the opposite of LoRA\u2019s saving), and the per-layer count was never multiplied by the 16 layers.',
      },
    },
    {
      id: 'lora-build-forward',
      type: 'build',
      difficulty: 'hard',
      title: 'The LoRA forward pass',
      task: 'Write `loraForward(W0, B, A, alpha, r, X)` returning W0·X + (alpha / r)·B·(A·X), using `ai.mat.matmul`, `ai.mat.add` and `ai.mat.scale`. Compute A·X first, so you never build the full d × k product B·A.',
      expected: 'The same outputs as the merged weight, to within 1e-12.',
      starter: `function loraForward(W0, B, A, alpha, r, X) {
  return ai.mat.matmul(W0, X);
}

const t = ai.trainLora({ method: 'lora', r: 2, alpha: 2 });
const task = ai.toyTask();
console.log(ai.mat.maxAbsDiff(loraForward(task.W0, t.B, t.A, 2, 2, task.Xte), ai.mat.matmul(t.W, task.Xte)));
`,
      checkCode: `const t = ai.trainLora({ method: 'lora', r: 2, alpha: 2 });
const task = ai.toyTask();
const out = loraForward(task.W0, t.B, t.A, 2, 2, task.Xte);
ai.check('same as merged weight', ai.mat.maxAbsDiff(out, ai.mat.matmul(t.W, task.Xte)) < 1e-12);
const W0 = ai.mat.fromRows([[1, 0], [0, 1]]);
const B = ai.mat.fromRows([[1], [2]]);
const A = ai.mat.fromRows([[3, 4]]);
const X = ai.mat.fromRows([[1], [1]]);
ai.checkEqual('by hand: α = 2, r = 1', ai.mat.toRows(loraForward(W0, B, A, 2, 1, X)), [[15], [29]]);
ai.checkEqual('B = 0 gives the base output', ai.mat.toRows(loraForward(W0, ai.mat.zeros(2, 1), A, 2, 1, X)), [[1], [1]]);`,
      hints: ['AX = ai.mat.matmul(A, X); BAX = ai.mat.matmul(B, AX).', 'ai.mat.add(W0X, BAX, alpha / r) adds a scaled matrix.'],
      solution: {
        code: `function loraForward(W0, B, A, alpha, r, X) {
  const base = ai.mat.matmul(W0, X);
  const update = ai.mat.matmul(B, ai.mat.matmul(A, X));
  return ai.mat.add(base, update, alpha / r);
}

const t = ai.trainLora({ method: 'lora', r: 2, alpha: 2 });
const task = ai.toyTask();
console.log(ai.mat.maxAbsDiff(loraForward(task.W0, t.B, t.A, 2, 2, task.Xte), ai.mat.matmul(t.W, task.Xte)));
`,
        explanation: 'By hand: W0·x = [1, 1], A·x = 7, B·7 = [7, 14], × α/r = 2 → [14, 28], total [15, 29]. Computing A·X first costs r·(d + k) multiplies per input instead of building the d × k product.',
      },
    },
  ],

  quiz: [
    {
      question: 'Which numbers does LoRA train?',
      options: [
        { text: 'Only the small matrices A and B of each adapted layer', correct: true, explain: 'The pretrained weights stay frozen.' },
        { text: 'All weights, with a lower learning rate', explain: 'That is full fine-tuning.' },
        { text: 'Only the last layer', explain: 'That is another method (training a head).' },
      ],
    },
    {
      question: 'Why does LoRA set B to zero at the start?',
      options: [
        { text: 'So the adapted model starts exactly at the pretrained model', correct: true, explain: 'B·A = 0, so nothing changes until training moves B.' },
        { text: 'To save memory', explain: 'B has the same size either way.' },
        { text: 'Because A must be zero too', explain: 'A is random; if both were zero, the gradients of both would be zero and nothing would train.' },
      ],
    },
    {
      question: 'After merging an adapter into the weights, what does serving cost compared with the original model?',
      options: [
        { text: 'The same: W0 + (α/r)·B·A is just another weight matrix', correct: true, explain: 'No extra computation per token.' },
        { text: 'About twice as much', explain: 'The adapter is folded in.' },
        { text: 'It depends on r', explain: 'Only when the adapter is kept separate.' },
      ],
    },
    {
      question: 'In the toy run, full fine-tuning had the lowest training loss but a worse held-out loss than LoRA r = 2. Why?',
      options: [
        { text: 'With 1,024 trainable numbers and 48 noisy examples it fitted the noise', correct: true, explain: 'Training loss 0.031 is below the noise level of 0.088.' },
        { text: 'It was not trained long enough', explain: 'Its training loss was the lowest of all.' },
        { text: 'Full fine-tuning cannot represent a rank-2 change', explain: 'It can represent any change.' },
      ],
    },
  ],

  checks: [
    { id: 'llama-qv', compute: () => { const p = loraParams({ targets: 'q,v', r: 8 }); return [p.perModule.map((m) => m.perLayer), p.trainable, p.adapterLayers, p.base, Number((p.share * 100).toFixed(4))]; }, expected: [[32768, 20480], 851968, 32, 1235814400, 0.0689] },
    { id: 'all-linear', compute: () => { const p = loraParams({ targets: 'all-linear', r: 16 }); return [p.trainable, Number((p.share * 100).toFixed(1))]; }, expected: [11272192, 0.9] },
    { id: 'shape', compute: () => [LLAMA_3_2_1B.hidden, LLAMA_3_2_1B.layers, LLAMA_3_2_1B.kvHeads * LLAMA_3_2_1B.headDim, paramCounts().total], expected: [2048, 16, 512, 1235814400] },
    { id: 'toy', compute: () => { const b = rows(); return ['full fine-tuning', 'LoRA r=1', 'LoRA r=2', 'LoRA r=4', 'LoRA r=8'].map((k) => [b[k].trainable, r3(b[k].trainLoss), r3(b[k].testLoss)]); }, expected: [[1024, 0.031, 0.253], [64, 0.71, 0.8], [128, 0.082, 0.106], [256, 0.072, 0.124], [512, 0.057, 0.156]] },
    { id: 'toy-base', compute: () => { const c = compareRanks(); return [r3(c.base.train), r3(c.base.test), r3(c.floor), c.weights]; }, expected: [2.394, 2.336, 0.088, 1024] },
    { id: 'toy-setup', compute: () => [TOY_TASK.d, TOY_TASK.k, TOY_TASK.trueRank, TOY_TASK.nTrain, TOY_TASK.nTest], expected: [32, 32, 2, 48, 400] },
    { id: 'spectrum', compute: () => Math.round(updateSpectrum().cumulative[1] * 1000) / 10, expected: 94.3 },
    { id: 'init', compute: () => { const i = initCheck(); return [r3(i.baseTest), r3(i.zeroStart), r3(i.randomStart)]; }, expected: [2.336, 2.336, 3.382] },
    { id: 'merge', compute: () => mergeCheck().maxDifference < 1e-14, expected: true },
    { id: 'alpha', compute: () => alphaSweep().map((a) => [a.alpha, r3(a.testLoss)]), expected: [[1, 0.52], [4, 0.204], [16, 0.125], [64, 0.11]] },
    { id: 'storage', compute: () => { const s = storagePlan(); return [Math.round(s.adapterBytes / 1e5) / 10, Math.round(s.baseBytes / 1e7) / 100, Math.round(s.fullCopies / 1e7) / 100, Math.round(s.withAdapters / 1e7) / 100]; }, expected: [1.7, 2.47, 247.16, 2.64] },
    { id: 'one-layer-share', compute: () => r4((adapterParamsFor(2048, 2048, 8) / (2048 * 2048)) * 100), expected: 0.7813 },
  ],
};
