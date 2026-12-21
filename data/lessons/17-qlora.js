// Lesson #96 — QLoRA.

import { trainingMemory, compareMemory, paper65B, doubleQuantExperiment, qloraToy, largestFit, BYTES } from '../../engine/tuning/qlora.js';
import { storageBits, nf4Quantize, NF4 } from '../../engine/tuning/quantize.js';
import { paramCounts } from '../../data/tuning/model-shapes.js';

const g2 = (b) => Math.round(b / 1e7) / 100;
const g3 = (b) => Math.round(b / 1e6) / 1000;
const r4 = (x) => Math.round(x * 10000) / 10000;

export default {
  id: 'qlora',
  topic: 96,
  title: 'QLoRA',
  track: 'llm',
  level: 'advanced',
  module: 17,
  minutes: 30,
  summary: 'QLoRA trains LoRA adapters on a base model stored in 4 bits. The frozen weights shrink to about a quarter, gradients and optimizer states exist only for the adapters, and the QLoRA paper fine-tuned a 65-billion-parameter model on one 48 GB GPU. This lesson adds up the memory of full fine-tuning, LoRA and QLoRA on Llama 3.2 1B, runs the 4-bit NormalFloat type and double quantization for real, and trains the toy layer from the LoRA lesson on a 4-bit base.',
  objectives: [
    'Add up training memory for full fine-tuning, LoRA and QLoRA: weights, gradients, optimizer states, adapters.',
    'Explain QLoRA\u2019s three ideas: NF4 weights, double quantization of the scales, paged optimizers.',
    'Estimate whether a fine-tune fits a GPU, and know what the estimate leaves out.',
  ],
  prerequisites: ['lora'],
  related: ['quantization', 'context-windows', 'open-vs-closed-models', 'gpu-vs-api-cost'],
  keyTerms: [
    { term: 'QLoRA', definition: 'Quantized LoRA (Dettmers et al., 2023): keep the frozen base model in 4-bit NF4, compute in 16-bit, and train LoRA adapters; gradients flow through the 4-bit weights into the adapters.' },
    { term: 'NF4', definition: '4-bit NormalFloat: 16 fixed levels spread like a normal distribution (more levels near zero), scaled per block of 64 weights by the block\u2019s largest absolute value.' },
    { term: 'double quantization', definition: 'Quantizing the per-block scales too: 8 bits each, with one 32-bit constant per 256 scales, cutting their cost from 0.5 to about 0.127 bits per weight.' },
    { term: 'optimizer state', definition: 'Numbers the optimizer keeps per trainable parameter. Adam keeps two (a running mean of gradients and of squared gradients), usually in 32-bit: 8 bytes per parameter.' },
    { term: 'paged optimizer', definition: 'Optimizer states placed in memory that can move between GPU and CPU automatically, so short memory spikes do not crash training.' },
    { term: 'activations', definition: 'The intermediate outputs of every layer kept from the forward pass for the backward pass. They grow with batch size and sequence length.' },
  ],
  checked: [
    { subject: 'QLoRA paper (Dettmers et al., arXiv 2305.14314 v1)', version: 'v1, 23 May 2023', date: '2026-12-21', source: 'arxiv.org/abs/2305.14314 (read from a stored copy; arXiv refused direct requests from the cloud session)' },
    { subject: 'NF4 values and blocksize in bitsandbytes', version: 'bitsandbytes 0.51.0', date: '2026-12-21', source: 'github.com/bitsandbytes-foundation/bitsandbytes, bitsandbytes/functional.py get_4bit_type' },
    { subject: 'BitsAndBytesConfig, prepare_model_for_kbit_training, LoraConfig', version: 'peft 0.22.0, transformers 5.27.1', date: '2026-12-21', source: 'PEFT docs/source/developer_guides/quantization.md at v0.22.0; Transformers docs/source/en/quantization/bitsandbytes.md and integrations/bitsandbytes.py at v5.27.1' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'LoRA on a model that has been compressed to 4-bit, so fine-tuning fits on a single GPU.' },
      { type: 'p', text: 'Think of studying from a pocket edition of a thick textbook: the text is the same, printed small, and you write your notes on sticky notes. The pocket book is the 4-bit model, the sticky notes are the LoRA adapter, and you only ever edit the notes.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Quantization in one paragraph (the next lesson, [Quantization](#/lesson/quantization), goes deeper): split the weights into blocks of 64, divide each block by its largest absolute value so every number lies between −1 and 1, and store for each weight only the index of the nearest of a few fixed levels; 16 levels need 4 bits. To use a weight, look up its level and multiply by the block\u2019s scale. The result is close to, not equal to, the original.' },
      { type: 'p', text: '[[QLoRA]] stores the frozen base model\u2019s weights this way using [[NF4]], and [LoRA](#/lesson/lora) trains small adapters on top. During each step a block of 4-bit weights is turned back into 16-bit numbers just in time for the multiplication; the backward pass sends gradients through those weights into the adapters, never into the base model.' },
      { type: 'list', items: [
        '**NF4.** 16 levels placed where normally distributed weights are dense, one scale per block of 64 weights.',
        '**[[double quantization]].** The scales themselves are stored in 8 bits (blocks of 256), saving about 0.37 bits per weight.',
        '**[[paged optimizer]]s.** Adapter optimizer states can spill to CPU memory during spikes (long sequences) instead of crashing.',
      ] },
    ],
    whyNeeded: [
      { type: 'p', text: 'Training memory is more than the weights. Full fine-tuning keeps, for every parameter, its 16-bit weight, a 16-bit gradient and Adam\u2019s two 32-bit [[optimizer state]]s: 2 + 2 + 8 = 12 bytes. For a 65-billion-parameter model that is 780 GB, which matches the QLoRA paper\u2019s "more than 780 GB" for 16-bit fine-tuning of LLaMA 65B. LoRA removes gradients and optimizer states for the frozen weights; QLoRA also shrinks the frozen weights. The paper reports fine-tuning that model in under 48 GB, on a single GPU.' },
    ],
    predict: [
      { type: 'predict', question: 'Llama 3.2 1B in QLoRA: every linear layer is stored in 4-bit NF4. Roughly what share of the base model\u2019s memory is still the 16-bit embedding table (262.7 million of its 1.24 billion parameters)?', checkId: 'embeddings', options: [
        { text: 'About half (51%)', correct: true, explain: 'Bitsandbytes replaces linear layers only. The embedding is 21% of the parameters but at 16 bits it takes 0.525 GB against 0.502 GB for all the 4-bit linear layers.' },
        { text: 'About a fifth, like its share of parameters', explain: 'It is stored at 4 times the bits of the rest.' },
        { text: 'Nothing: everything becomes 4-bit', explain: 'Only nn.Linear (and Conv1D) layers are converted.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Memory, part by part (Llama 3.2 1B, adapters r = 8 on q and v).** The course counts 16-bit weights and gradients, Adam\u2019s two 32-bit states, and 16 bytes per adapter parameter (32-bit weight, gradient and two Adam states). Activations are left out because they depend on batch size and sequence length.' },
      { type: 'label', kind: 'illustrative' },
      { type: 'table', caption: 'Before activations. 1 GB = 10⁹ bytes.', head: ['Part', 'Full fine-tuning', 'LoRA', 'QLoRA'], rows: [
        ['Base weights', '2.47 GB (16-bit)', '2.47 GB (16-bit, frozen)', '1.03 GB (NF4 linear layers + 16-bit embedding)'],
        ['Gradients', '2.47 GB', '—', '—'],
        ['Adam states', '9.89 GB', '—', '—'],
        ['Adapters (851,968 × 16 bytes)', '—', '13.6 MB', '13.6 MB'],
        ['Total', '14.83 GB', '2.49 GB', '1.04 GB'],
      ] },
      { type: 'p', text: 'Adapting every linear layer at r = 16 (11.3 million adapter parameters) raises LoRA to 2.65 GB and QLoRA to 1.21 GB; full fine-tuning stays at 14.83 GB. Many mixed-precision setups also keep a 32-bit master copy of the weights, 4 more bytes per parameter: 19.77 GB for full fine-tuning.' },
      { type: 'p', text: '**2. Where the 4-bit bytes go.** Each block of 64 weights stores 64 four-bit codes (32 bytes) plus one 32-bit scale: 4 + 32/64 = 4.5 bits per weight. Double quantization stores each scale in 8 bits and adds one 32-bit constant per 256 scales:' },
      { type: 'worked', title: 'Bits per weight with double quantization (QLoRA paper, section 3)', checkId: 'dq-bits', steps: [
        { text: 'Scales without double quantization', value: '32 / 64 = 0.5 bits per weight' },
        { text: 'With: 8-bit scales', value: '8 / 64 = 0.125' },
        { text: '…plus one 32-bit constant per 256 scales', value: '32 / (64 × 256) = 0.00195' },
        { text: 'Total for the scales', value: '0.127 bits per weight (saves 0.373)' },
      ], result: 'NF4 with double quantization costs 4.127 bits per weight. For 65 billion weights that is 33.53 GB instead of 36.56 GB, 3.03 GB saved, the paper\u2019s "approximately 3 GB".' },
      { type: 'p', text: '**3. Double quantization, measured.** NF4 on 65,536 random weights (blocks of 64, so 1,024 scales): keeping the scales in 32-bit gives a relative error of 9.205%; double-quantizing them (8-bit, in 4 blocks of 256) gives 9.206%. The scales move by about 0.13%, so the extra error is negligible against 0.373 bits saved per weight. (The paper stores the scales as 8-bit floats; the course uses 8-bit integers.)' },
      { type: 'p', text: '**4. Training on a 4-bit base.** The toy layer from the LoRA lesson, quantized to NF4 in its 16 blocks of 64 weights (relative weight error 9.0%), then LoRA-trained exactly as before:' },
      { type: 'label', kind: 'simulated' },
      { type: 'table', caption: 'Held-out loss of the toy layer (noise floor 0.088).', head: ['Adapter', '16-bit base', 'NF4 base'], rows: [['LoRA r = 2', '0.1059', '0.1128'], ['LoRA r = 8', '0.1557', '0.1560']] },
      { type: 'p', text: 'The 4-bit base costs a little at r = 2 (the adapter has only two directions to correct the quantization noise as well as learn the task) and almost nothing at r = 8. The QLoRA paper reports that NF4 with double quantization matched 16-bit LoRA on its benchmarks; check on yours.' },
      { type: 'p', text: '**5. Paged optimizers.** The paper uses NVIDIA unified memory so optimizer states are "evicted to CPU RAM" when the GPU runs out and paged back for the update. It notes paging only happens with long-sequence batches. It is a safety valve for spikes, not a way to train a model that does not fit.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Frameworks add buffers, the CUDA context and fragmentation, and activations can be several gigabytes; gradient checkpointing recomputes them to save memory at the cost of speed. Treat these numbers as lower bounds and measure peak memory on a short run. The paper\u2019s own setup used r = 64, α = 16 and adapters on all linear layers.' },
    ],
    visual: [
      { type: 'p', text: 'Pick target layers, rank, double quantization and a GPU size; the bars show each part of training memory.' },
      { type: 'viz', id: 'qlora' },
    ],
    code: [
      { type: 'p', text: 'In the playground: `ai.trainingMemory({ method, targets, r, doubleQuant })`, `ai.compareMemory()`, `ai.paper65B()`, `ai.doubleQuantExperiment()` and `ai.qloraToy()`.' },
      { type: 'playground', examples: [
        { id: 'qlora-memory', title: 'Three ways to train', description: 'Memory before activations on Llama 3.2 1B.', code: `for (const m of ai.compareMemory({ targets: 'q,v', r: 8 })) {
  console.log(m.method.padEnd(6), (m.total / 1e9).toFixed(3), 'GB  weights', (m.weights / 1e9).toFixed(3), ' adapters', (m.adapters / 1e6).toFixed(1), 'MB');
}
` },
        { id: 'qlora-65b', title: 'The paper\u2019s 65B', description: 'Full fine-tuning against 4-bit weights.', code: `const p = ai.paper65B();
console.log('16-bit weights + gradients + Adam:', p.fullGB, 'GB');
console.log('NF4 weights:', p.nf4GB.toFixed(2), 'GB; with double quantization:', p.nf4DoubleQuantGB.toFixed(2), 'GB');
` },
        { id: 'qlora-fit', title: 'What fits my GPU?', description: 'Largest model whose 4-bit weights fit, leaving room for adapters and activations.', code: `for (const gb of [16, 24, 48]) {
  const params = ai.largestFit({ gb, reserveGB: 4 });
  console.log(gb + ' GB GPU: weights of up to', (params / 1e9).toFixed(1) + 'B parameters (4 GB kept for the rest)');
}
` },
      ] },
      { type: 'p', text: 'With Transformers, bitsandbytes and PEFT (Python), following PEFT 0.22.0\u2019s quantization guide:' },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (PEFT 0.22.0 quantization guide)', code: `import torch
from transformers import AutoModelForCausalLM, BitsAndBytesConfig
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_use_double_quant=True,
    bnb_4bit_compute_dtype=torch.bfloat16,
)
model = AutoModelForCausalLM.from_pretrained("mistralai/Mistral-7B-v0.1", quantization_config=config)
model = prepare_model_for_kbit_training(model)

lora = LoraConfig(r=16, lora_alpha=8, target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
                  lora_dropout=0.05, bias="none", task_type="CAUSAL_LM")
model = get_peft_model(model, lora)`, notes: [{ line: 7, text: 'NF4, the 4-bit NormalFloat type.' }, { line: 8, text: 'Double quantization of the per-block scales.' }, { line: 9, text: 'Multiplications run in bfloat16 after each block is dequantized.' }, { line: 12, text: 'Prepares the quantized model for training (the guide calls this before adding adapters).' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['QLoRA instead of LoRA', 'Base weights about 2.4× smaller on Llama 3.2 1B (4× on the linear layers)', 'Dequantizing every step costs time; a small quality risk to measure'],
        ['Double quantization', '0.373 bits per weight', 'Practically none (9.205% → 9.206% error)'],
        ['More target layers or higher r', 'More capacity', 'Adapter memory grows; still small next to the base'],
        ['Gradient checkpointing', 'Much smaller activations', 'Recomputes layers: slower steps'],
        ['Serve the 4-bit base + adapter', 'Small memory when serving too', 'Merging into 4-bit weights adds rounding: dequantize, merge, then decide how to store'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Counting only weights.** Gradients and Adam states are 10 of full fine-tuning\u2019s 12 bytes per parameter.',
        '**Assuming 4-bit means 4× smaller overall.** Embeddings and norms stay 16-bit; on Llama 3.2 1B the base shrinks 2.4×.',
        '**Forgetting activations.** A run that fits at short sequences can run out of memory at long ones.',
        '**Merging the adapter into the 4-bit weights carelessly.** Adding B·A and quantizing again adds error; evaluate the merged model.',
        '**Skipping evals because "the paper matched 16-bit".** Measure your task on held-out data.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Full fine-tuning: about 12 bytes per parameter (16 with a 32-bit master copy); 65B → 780 GB.',
        'QLoRA: NF4 base (4 bits + scales), adapters with their gradients and optimizer states, compute in 16-bit.',
        'Double quantization: scales cost 0.127 instead of 0.5 bits per weight, at negligible error.',
        'Llama 3.2 1B: 14.83 GB full, 2.49 GB LoRA, 1.04 GB QLoRA, before activations.',
        'On the toy layer, a 4-bit base cost a little at r = 2 (0.106 → 0.113) and almost nothing at r = 8.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'qlora-easy-780',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Full fine-tuning of 65B',
      task: 'Full fine-tuning keeps a 16-bit weight (2 bytes), a 16-bit gradient (2 bytes) and Adam\u2019s two 32-bit states (8 bytes) for every parameter. How many gigabytes is that for 65 billion parameters? (1 GB = 10⁹ bytes)',
      expected: 'Gigabytes.',
      answer: 780,
      tolerance: 0,
      verify: () => paper65B().fullGB,
      hints: ['65 × 10⁹ × 12 bytes.'],
      solution: { explanation: '**780 GB**, the QLoRA paper\u2019s "more than 780 GB" for 16-bit fine-tuning of LLaMA 65B, before activations.' },
    },
    {
      id: 'qlora-easy-scale',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The cost of the scales',
      task: 'NF4 stores one 32-bit scale per block of 64 weights. How many extra bits per weight do the scales cost?',
      expected: 'Bits per weight.',
      answer: 0.5,
      tolerance: 0,
      verify: () => storageBits({ bits: 4, blockSize: 64 }) - 4,
      hints: ['32 bits shared by 64 weights.'],
      solution: { explanation: '32 / 64 = **0.5** bits, so plain NF4 costs 4.5 bits per weight.' },
    },
    {
      id: 'qlora-medium-dq',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Double quantization',
      task: 'With double quantization each scale is stored in 8 bits, and every 256 scales share one 32-bit constant. How many bits per weight do the scales cost now? Give three decimals.',
      expected: 'Bits per weight, three decimals.',
      answer: 0.127,
      tolerance: 0.0005,
      verify: () => Math.round((storageBits({ bits: 4, blockSize: 64, doubleQuant: true }) - 4) * 1000) / 1000,
      hints: ['8 / 64 for the scales.', 'Plus 32 / (64 × 256) for the constants.'],
      solution: { explanation: '0.125 + 0.00195 = **0.127** bits, saving 0.373 bits per weight (about 3 GB on 65B).' },
    },
    {
      id: 'qlora-medium-7b',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A 7B base in 4 bits',
      task: 'How many gigabytes do the weights of a 7-billion-parameter model take in NF4 with double quantization (4.127 bits per weight), if every parameter is quantized? Give three decimals.',
      expected: 'Gigabytes, three decimals.',
      answer: 3.611,
      tolerance: 0.0005,
      verify: () => Math.round(((7e9 * storageBits({ doubleQuant: true })) / 8 / 1e9) * 1000) / 1000,
      hints: ['7 × 10⁹ × 4.127 / 8 bytes.'],
      solution: { explanation: '**3.611 GB**, against 14 GB at 16 bits. Real models keep some parts (embeddings, norms) in 16-bit, so the true figure is a little higher.' },
    },
    {
      id: 'qlora-medium-oom',
      type: 'design',
      difficulty: 'medium',
      title: 'Out of memory at long sequences',
      task: 'A QLoRA run on a 24 GB GPU trains fine at 512-token examples but runs out of memory at 4,096 tokens. Weights and adapters take 6 GB. What do you try first?',
      expected: 'One option.',
      options: [
        { text: 'Turn on gradient checkpointing and lower the batch size (use gradient accumulation to keep the effective batch)', correct: true, why: 'Activations grow with sequence length; checkpointing recomputes them instead of storing them.' },
        { text: 'Lower the LoRA rank from 16 to 4', why: 'The adapters are megabytes; the spike is activations.' },
        { text: 'Turn off double quantization', why: 'That would use more memory, not less.' },
      ],
      hints: ['Which part of memory grows with sequence length?'],
      solution: { explanation: 'Paged optimizers help with short spikes; activations need checkpointing, smaller batches or shorter sequences.' },
    },
    {
      id: 'qlora-fix-memory',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A QLoRA estimate that is too good',
      task: '`qloraBytes(counts, adapterParams)` should return QLoRA training memory before activations: linear weights at 4.127 bits each (NF4 with double quantization), embeddings and norms at 2 bytes each, and 16 bytes per adapter parameter. Fix it.',
      expected: 'For Llama 3.2 1B (ai.paramCounts()) with 851,968 adapter parameters: 1,041,084,416 bytes.',
      starter: `function qloraBytes(counts, adapterParams) {
  const weights = counts.total * 4 / 8;
  return weights + adapterParams * 2;
}

console.log(qloraBytes(ai.paramCounts(), 851968));
`,
      checkCode: `const c = ai.paramCounts();
ai.checkClose('Llama 3.2 1B, q and v, r = 8', qloraBytes(c, 851968), 1041084416, 1);
ai.checkClose('agrees with the course', qloraBytes(c, ai.loraParams({ targets: 'all-linear', r: 16 }).trainable), ai.trainingMemory({ method: 'qlora', targets: 'all-linear', r: 16 }).total, 1);
ai.checkClose('no adapters, only linear', qloraBytes({ linear: 64000, embeddings: 0, norms: 0, total: 64000 }, 0), 64000 * 4.126953125 / 8, 1e-6);`,
      hints: ['Only linear layers are 4-bit; embeddings and norms stay 16-bit.', 'Each 4-bit weight also pays for its share of the scales (4.126953125 bits in total).', 'Adapters need weight, gradient and two Adam states.'],
      solution: {
        code: `function qloraBytes(counts, adapterParams) {
  const bits = 4 + 8 / 64 + 32 / (64 * 256);
  const weights = counts.linear * bits / 8 + (counts.embeddings + counts.norms) * 2;
  return weights + adapterParams * 16;
}

console.log(qloraBytes(ai.paramCounts(), 851968));
`,
        explanation: 'Three bugs: every parameter was treated as 4-bit (embeddings stay 16-bit), the scales were forgotten, and adapters were counted at 2 bytes instead of weight + gradient + Adam (16).',
      },
    },
    {
      id: 'qlora-build-nf4',
      type: 'build',
      difficulty: 'hard',
      title: 'NF4 for one block',
      task: 'Write `nf4Block(xs)` returning { codes, absmax, values }: absmax = the largest |x|; each code is the index of the NF4 level (ai.tuning.nf4) nearest to x / absmax; values = level × absmax. If several levels are equally near, take the lower index.',
      expected: 'Matches ai.nf4Quantize on any block.',
      starter: `function nf4Block(xs) {
  return { codes: xs.map(() => 7), absmax: 1, values: xs.map(() => 0) };
}

console.log(nf4Block([0.2, -0.1, 0.05]));
`,
      checkCode: `const small = nf4Block([0.2, -0.1, 0.05]);
ai.checkEqual('codes by hand', small.codes, [15, 2, 10]);
ai.checkClose('absmax', small.absmax, 0.2, 1e-12);
const xs = ai.sampleWeights({ outliers: false }).slice(0, 64);
const ref = ai.nf4Quantize(xs);
ai.checkEqual('same codes as the course', nf4Block(xs).codes, ref.codes);
ai.checkClose('same values', nf4Block(xs).values[10], ref.values[10], 1e-12);`,
      hints: ['const levels = ai.tuning.nf4;', 'For each x, loop over the 16 levels and keep the index with the smallest |level − x/absmax|.'],
      solution: {
        code: `function nf4Block(xs) {
  const levels = ai.tuning.nf4;
  const absmax = Math.max(...xs.map(Math.abs));
  const codes = xs.map((x) => {
    const n = absmax === 0 ? 0 : x / absmax;
    let best = 0;
    for (let i = 1; i < levels.length; i++) if (Math.abs(levels[i] - n) < Math.abs(levels[best] - n)) best = i;
    return best;
  });
  return { codes, absmax, values: codes.map((c) => levels[c] * absmax) };
}

console.log(nf4Block([0.2, -0.1, 0.05]));
`,
        explanation: 'By hand: −0.1 / 0.2 = −0.5 is nearest −0.525 (index 2); 0.05 / 0.2 = 0.25 is nearest 0.246 (index 10). Storage: 64 four-bit codes and one scale per block.',
      },
    },
  ],

  quiz: [
    {
      question: 'In QLoRA, which numbers get gradients and optimizer states?',
      options: [
        { text: 'Only the LoRA adapters', correct: true, explain: 'The 4-bit base is frozen; gradients pass through it to the adapters.' },
        { text: 'The 4-bit base weights', explain: 'They are never updated.' },
        { text: 'Both, in 4 bits', explain: 'Only adapters train, in higher precision.' },
      ],
    },
    {
      question: 'Why does NF4 place more of its 16 levels near zero?',
      options: [
        { text: 'Trained weights are roughly normally distributed, so most of them are near zero', correct: true, explain: 'Levels where the weights are dense waste fewer codes.' },
        { text: 'To make zero impossible to represent', explain: 'NF4 represents zero exactly.' },
        { text: 'Because GPUs require it', explain: 'It is a choice for accuracy.' },
      ],
    },
    {
      question: 'What does double quantization quantize?',
      options: [
        { text: 'The per-block scales', correct: true, explain: '8-bit scales, one 32-bit constant per 256 of them.' },
        { text: 'The weights a second time to 2 bits', explain: 'The weights stay 4-bit.' },
        { text: 'The adapters', explain: 'Adapters are trained in higher precision.' },
      ],
    },
    {
      question: 'A memory estimate of weights + adapters says your run needs 9 GB on a 12 GB GPU, but it crashes. What did the estimate most likely leave out?',
      options: [
        { text: 'Activations (and framework overheads)', correct: true, explain: 'They grow with batch size and sequence length.' },
        { text: 'The tokenizer', explain: 'Negligible.' },
        { text: 'Double quantization', explain: 'It saves memory.' },
      ],
    },
  ],

  checks: [
    { id: 'paper', compute: () => { const p = paper65B(); return [p.fullGB, Math.round(p.nf4GB * 100) / 100, Math.round(p.nf4DoubleQuantGB * 100) / 100, Math.round(p.savedGB * 100) / 100]; }, expected: [780, 36.56, 33.53, 3.03] },
    { id: 'dq-bits', compute: () => [storageBits({ doubleQuant: false }) - 4, 8 / 64, Math.round((32 / (64 * 256)) * 1e5) / 1e5, Math.round((storageBits({ doubleQuant: true }) - 4) * 1000) / 1000, Math.round((0.5 - (storageBits({ doubleQuant: true }) - 4)) * 1000) / 1000], expected: [0.5, 0.125, 0.00195, 0.127, 0.373] },
    { id: 'memory', compute: () => compareMemory().map((m) => [g2(m.weights), g2(m.gradients), g2(m.optimizer), Math.round(m.adapters / 1e5) / 10, g2(m.total)]), expected: [[2.47, 2.47, 9.89, 0, 14.83], [2.47, 0, 0, 13.6, 2.49], [1.03, 0, 0, 13.6, 1.04]] },
    { id: 'memory-all', compute: () => [...compareMemory({ targets: 'all-linear', r: 16 }).map((m) => g2(m.total)), g2(trainingMemory({ method: 'full', masterWeights: true }).total)], expected: [14.83, 2.65, 1.21, 19.77] },
    { id: 'embeddings', compute: () => { const c = paramCounts(); const q = trainingMemory({ method: 'qlora' }); const emb = c.embeddings * 2; const lin = (c.linear * storageBits({ doubleQuant: true })) / 8; return [Math.round(c.embeddings / 1e5) / 10, Math.round((c.embeddings / c.total) * 100), g3(emb), g3(lin), Math.round((emb / q.weights) * 100), Math.round((trainingMemory({ method: 'lora' }).weights / q.weights) * 10) / 10]; }, expected: [262.7, 21, 0.525, 0.502, 51, 2.4] },
    { id: 'dq-experiment', compute: () => { const d = doubleQuantExperiment(); return [d.weights, d.scales, d.constantBlocks, Math.round(d.plain.relative * 1e5) / 1e3, Math.round(d.doubleQuant.relative * 1e5) / 1e3, Math.round(d.scaleRelativeError * 1e4) / 100]; }, expected: [65536, 1024, 4, 9.205, 9.206, 0.13] },
    { id: 'toy', compute: () => { const t = qloraToy(); return [Math.round(t.baseRelativeError * 1000) / 10, t.blocks, ...t.rows.map((r) => [r.r, r4(r.testLoss16), r4(r.testLoss4)]), Math.round(t.floor * 1000) / 1000]; }, expected: [9, 16, [2, 0.1059, 0.1128], [8, 0.1557, 0.156], 0.088] },
    { id: 'bytes', compute: () => [BYTES.weight16, BYTES.grad16, BYTES.adam, BYTES.master32, BYTES.adapter], expected: [2, 2, 8, 4, 16] },
    { id: 'adapter-params', compute: () => [trainingMemory({ method: 'lora' }).adapterParams, Math.round(trainingMemory({ method: 'lora', targets: 'all-linear', r: 16 }).adapterParams / 1e5) / 10], expected: [851968, 11.3] },
    { id: 'nf4-zero', compute: () => [NF4.length, NF4[7], nf4Quantize([0.2, -0.1, 0.05]).codes], expected: [16, 0, [15, 2, 10]] },
    { id: 'fit', compute: () => [16, 24, 48].map((gb) => Math.round(largestFit({ gb, reserveGB: 4 }) / 1e8) / 10), expected: [23.3, 38.8, 85.3] },
  ],
};
