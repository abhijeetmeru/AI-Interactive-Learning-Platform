// Lesson #97 — Quantization.

import { absmaxQuantize, zeroPointQuantize, quantizeArray, compareMethods, storageBits, modelBytes, awqExperiment, FORMATS, WORKED, WEIGHTS, METHODS } from '../../engine/tuning/quantize.js';
import { quantizedStudent } from '../../engine/tuning/distill.js';
import { tuningSetup } from '../../engine/tuning/lesson-setup.js';
import { paramCounts } from '../../data/tuning/model-shapes.js';

const by = (outliers = true) => Object.fromEntries(compareMethods({ outliers }).map((r) => [r.method, r]));
const p1 = (x) => Math.round(x * 1000) / 10;
const p2 = (x) => Math.round(x * 10000) / 100;
const r4 = (x) => Math.round(x * 10000) / 10000;
const llmOf = async () => (await tuningSetup()).llm;

export default {
  id: 'quantization',
  topic: 97,
  title: 'Quantization',
  track: 'llm',
  level: 'advanced',
  module: 17,
  minutes: 30,
  summary: 'Quantization stores a model\u2019s numbers with fewer bits: 16-bit weights become 8- or 4-bit codes plus a few scales. This lesson quantizes the same 4,096 weights six ways, shows how one large value can turn 99.9% of the others into zeros, and why blocks, NF4, keeping outliers aside and activation-aware scaling (the idea behind AWQ) fix it. It ends with what quantization does to a small trained model\u2019s accuracy.',
  objectives: [
    'Quantize and dequantize numbers by hand with absmax (symmetric) and zero-point (asymmetric) schemes.',
    'Explain why outliers hurt and how per-block scales, NF4 and outlier handling help.',
    'Estimate a model\u2019s size at a given precision, and judge quality loss by measuring, not assuming.',
  ],
  prerequisites: ['transformer-architecture', 'kv-cache'],
  related: ['qlora', 'lora', 'distillation', 'open-vs-closed-models'],
  keyTerms: [
    { term: 'quantization', definition: 'Storing numbers with fewer bits by mapping each one to the nearest of a small set of levels, plus scale factors to map back.' },
    { term: 'dequantize', definition: 'Turn a stored code back into an approximate number: level × scale.' },
    { term: 'absmax quantization', definition: 'Symmetric scheme: scale = largest code ÷ largest absolute value; code = round(x × scale).' },
    { term: 'zero point', definition: 'In asymmetric quantization, the code that stands for 0, so a range like [−0.1, 0.9] can use all the codes.' },
    { term: 'outlier', definition: 'A value much larger than the rest. With one scale for many numbers, it stretches the scale so small numbers round to zero.' },
    { term: 'block-wise quantization', definition: 'A separate scale for each small group of numbers (for example 64), so one outlier only affects its own block.' },
    { term: 'calibration data', definition: 'A few example inputs run through the model to measure activations, used by methods such as GPTQ and AWQ.' },
  ],
  checked: [
    { subject: 'LLM.int8() (Dettmers et al., arXiv 2208.07339 v2)', version: 'v2, 10 Nov 2022', date: '2026-12-21', source: 'arxiv.org/abs/2208.07339 (stored copy)' },
    { subject: 'GPTQ (Frantar et al., arXiv 2210.17323 v2)', version: 'v2, 22 Mar 2023', date: '2026-12-21', source: 'arxiv.org/abs/2210.17323 (stored copy)' },
    { subject: 'AWQ (Lin et al., arXiv 2306.00978 v6)', version: 'v6, 25 Apr 2026', date: '2026-12-21', source: 'arxiv.org/abs/2306.00978 (stored copy)' },
    { subject: 'NF4 levels', version: 'bitsandbytes 0.51.0', date: '2026-12-21', source: 'github.com/bitsandbytes-foundation/bitsandbytes, bitsandbytes/functional.py' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Store the model\u2019s numbers with less precision — like saving a photo as a smaller JPEG. Going from 16-bit to 4-bit makes it about 4× smaller.' },
      { type: 'p', text: 'A JPEG throws away detail your eye barely notices. Quantization throws away digits the model barely needs. Saved too small, both get visibly worse, so you check the result.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[quantization]] replaces each number with a small integer code. With [[absmax quantization]] to 8 bits, codes run from −127 to 127: scale = 127 ÷ (largest |x|), code = round(x × scale). To use a number you [[dequantize]] it: code ÷ scale. Only the codes and the scale are stored.' },
      { type: 'worked', title: 'int8 absmax by hand: [0.5, −1.2, 0.03, 2.54]', checkId: 'worked', steps: [
        { text: 'Largest absolute value', value: '2.54' },
        { text: 'scale = 127 / 2.54', value: '50' },
        { text: 'codes = round(x × 50)', value: '25, −60, 2, 127' },
        { text: 'back = code / 50', value: '0.5, −1.2, 0.04, 2.54' },
      ], result: 'Four 1-byte codes and one scale instead of four 2- or 4-byte numbers. 0.03 came back as 0.04: an error of 0.01, a third of its value, because small numbers get few codes.' },
      { type: 'p', text: 'A [[zero point]] scheme maps [min, max] onto 0 … 2^bits − 1 instead, which helps when values are lopsided (for example all positive). [[block-wise quantization]] gives every block of, say, 64 numbers its own scale. Usually only weights are quantized; some methods also quantize activations or the [KV cache](#/lesson/kv-cache).' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Memory.** Bytes per parameter: 32-bit 4, 16-bit 2, 8-bit 1, 4-bit 0.5. A 7-billion-parameter model: 28 GB, 14 GB, 7 GB, 3.5 GB of weights.',
        '**Speed.** Generating each token reads every weight from memory, so fewer bytes per weight can mean faster generation when memory bandwidth is the limit. (Actual speed depends on the hardware and the kernels.)',
        '**Cheaper hardware.** A model that fits one GPU instead of two, or a laptop instead of a server.',
        '**Papers.** LLM.int8() keeps more than 99.9% of values in 8-bit and halves inference memory with no measured loss up to 175B parameters; GPTQ quantizes a 175B model to 3 or 4 bits in about four GPU hours.',
      ] },
    ],
    predict: [
      { type: 'predict', question: '4,096 weights near zero (typical size 0.02) and one weight of 0.9 are quantized to int4 with one scale for the whole tensor. How many of the 4,096 come back as exactly 0?', checkId: 'outlier', options: [
        { text: 'Almost all of them: 4,093', correct: true, explain: 'The scale is 7 / 0.9, so a weight needs |x| ≥ 0.064 to get code 1. Almost none is that large.' },
        { text: 'About 10%', explain: 'That is roughly what NF4 per block does (429).' },
        { text: 'None: int4 has 15 levels', explain: 'The outlier uses up the range; the levels are too far apart for small weights.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Six methods, the same weights.** 4,096 weights drawn from a normal distribution (standard deviation 0.02), with and without one planted [[outlier]] of 0.9. Relative error is the size of all the errors compared with the size of the weights.' },
      { type: 'label', kind: 'illustrative' },
      { type: 'table', caption: 'Bits per weight include the 32-bit scales (and, for kept outliers, their 16-bit values and positions).', head: ['Method', 'Bits per weight', 'Relative error, with outlier', 'Became 0, with outlier', 'Relative error, no outlier'], rows: [
        ['int8, one scale', '8.008', '8.43%', '588', '0.78%'],
        ['int4, one scale', '4.008', '81.34%', '4,093', '14.05%'],
        ['int4 with zero point', '4.016', '69.39%', '3,675', '12.60%'],
        ['int4, scale per 64', '4.5', '12.64%', '652', '10.57%'],
        ['NF4, scale per 64', '4.5', '11.41%', '429', '9.04%'],
        ['NF4 per 64, top 0.1% kept in 16-bit', '4.547', '7.34%', '365', '8.98%'],
      ] },
      { type: 'p', text: 'One large value ruins a shared scale: with int4 per tensor, the error is 81% and 4,093 weights become 0. A zero point barely helps because the problem is the range, not its position. A scale per block confines the damage to one block of 64. NF4 places its 16 levels where normally distributed weights are dense, so it beats evenly spaced int4 levels at the same 4.5 bits. Keeping the 4 largest weights (0.1%) aside in 16-bit removes most of the remaining error for 0.047 extra bits.' },
      { type: 'p', text: '**2. Outliers in real models.** LLM.int8() found "emergent outlier features": a few hidden dimensions with large values that dominate attention and predictions. Its fix is the last row\u2019s idea at matrix level: multiply those dimensions in 16-bit and everything else (more than 99.9% of values) in 8-bit.' },
      { type: 'p', text: '**3. Activation-aware scaling (the idea behind AWQ).** A weight matters more when its input is large. AWQ\u2019s abstract: "Protecting only 1% salient weights can greatly reduce quantization error", and to find them "we should refer to the activation distribution, not weights". A 64 × 64 layer where 2 of 64 input channels carry 8 times larger values, quantized to 4 bits per row, error measured on the outputs:' },
      { type: 'label', kind: 'illustrative' },
      { type: 'table', caption: 'Mean squared error of the layer\u2019s outputs on 256 calibration inputs.', head: ['Method', 'Output error'], rows: [
        ['Plain 4-bit rounding', '0.0379'],
        ['Keep the 2 columns with the largest weights in 16-bit', '0.0355'],
        ['Keep the 2 columns with the largest inputs in 16-bit (3.1% of weights)', '0.0117'],
        ['Scale each input channel by (mean |input|)^0.3 before rounding, nothing kept', '0.0212'],
      ] },
      { type: 'p', text: 'Choosing by weight size barely helps; choosing by input size cuts the error by 69%. Mixed precision is awkward for hardware, so AWQ scales the important channels up before rounding (and divides their inputs by the same factor), which here removes 44% of the error with every weight still in 4 bits. The exponent 0.3 was the best of 0, 0.1, … 1 on the [[calibration data]]. GPTQ takes another route: it rounds weights one at a time and adjusts the not-yet-rounded ones to cancel the error, using second-order information from calibration data.' },
      { type: 'p', text: '**4. Does the model get worse?** Quantizing the weights of the small ticket classifier from the next lesson (9,175 weights, 95.3% accurate on 300 test tickets): int8 and int4 per block change no prediction; int4 per tensor changes 2 answers and NF4 per block 1, with accuracy still 95.3% and 95.7% (one ticket either way is noise). 2-bit drops it to 37.0%, changing 175 of the 300 answers. Quality loss is not proportional to bits: it is small until it suddenly is not.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Large models usually survive 8-bit weights; 4-bit needs a good method (NF4, GPTQ, AWQ and others) and costs more on some tasks than others, such as long reasoning or rare languages. Formats differ by runtime (bitsandbytes, GPTQ and AWQ checkpoints, GGUF files for llama.cpp, FP8 on newer GPUs). Always compare the quantized model with the original on your own evals.' },
    ],
    visual: [
      { type: 'p', text: 'Pick a method and step through blocks of 64 weights: ● is the original, □ the value after quantizing and back. Turn the outlier on and off.' },
      { type: 'viz', id: 'quantization' },
    ],
    code: [
      { type: 'p', text: '`ai.absmaxQuantize(xs, bits)`, `ai.zeroPointQuantize(xs, bits)`, `ai.nf4Quantize(xs)`, `ai.quantizeArray(xs, method)`, `ai.errorStats(original, values)`, `ai.compareMethods({ outliers })` and `ai.awqExperiment()` are in the playground; `ai.modelBytes(params, { bits, blockSize, doubleQuant })` sizes a model.' },
      { type: 'playground', examples: [
        { id: 'quant-hand', title: 'By hand', description: 'int8 absmax on four numbers, and int4 with an outlier.', code: `console.log(ai.absmaxQuantize([0.5, -1.2, 0.03, 2.54], 8));
console.log(ai.absmaxQuantize([0.9, 0.02, -0.03, 0.05], 4));
` },
        { id: 'quant-methods', title: 'Every method', description: 'Relative error and zeros on the same weights.', code: `for (const outliers of [true, false]) {
  console.log(outliers ? 'with the outlier' : 'without');
  for (const r of ai.compareMethods({ outliers })) console.log(' ', r.label.padEnd(48), r.bitsPerWeight.toFixed(3), (r.relative * 100).toFixed(2) + '%', r.zeroed);
}
` },
        { id: 'quant-size', title: 'Model sizes', description: 'Weights of Llama 3.2 1B at several precisions.', code: `const n = ai.paramCounts().total;
for (const [label, o] of [['16-bit', { bits: 16, blockSize: 0 }], ['8-bit', { bits: 8, blockSize: 0 }], ['4-bit + scale per 64', { bits: 4, blockSize: 64 }], ['NF4 + double quantization', { bits: 4, blockSize: 64, doubleQuant: true }]]) {
  console.log(label.padEnd(28), (ai.modelBytes(n, o) / 1e9).toFixed(3), 'GB');
}
` },
      ] },
      { type: 'p', text: 'Loading a model in 8 or 4 bits with Transformers and bitsandbytes (Python), as in the Transformers 5.27.1 docs:' },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (Transformers 5.27.1 bitsandbytes docs)', code: `from transformers import AutoModelForCausalLM, BitsAndBytesConfig

model_8bit = AutoModelForCausalLM.from_pretrained(
    "facebook/opt-350m", quantization_config=BitsAndBytesConfig(load_in_8bit=True))

nf4_config = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4")
model_nf4 = AutoModelForCausalLM.from_pretrained(model_id, dtype="auto", quantization_config=nf4_config)`, notes: [{ line: 4, text: 'LLM.int8(): 8-bit weights with outlier dimensions in 16-bit.' }, { line: 6, text: 'Only linear layers are converted; embeddings stay in 16-bit.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Option', 'Gain', 'Cost'], rows: [
        ['8-bit weights', 'Half of 16-bit; usually little loss', 'Outliers need care (LLM.int8())'],
        ['4-bit weights (NF4, GPTQ, AWQ)', 'About a quarter of 16-bit', 'Measurable loss on some tasks; method matters'],
        ['Smaller blocks', 'Lower error', 'More scales: 32/64 = 0.5 bits per weight at 64'],
        ['Keep outliers in 16-bit', 'Much lower error', 'Irregular storage, slower kernels'],
        ['Calibration-based (GPTQ, AWQ)', 'Better 4-bit quality', 'Needs representative calibration data and a quantization run'],
        ['Below 4 bits', 'Smallest models', 'Quality can collapse (37.0% at 2-bit in the classifier)'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**One scale for a whole tensor at 4 bits.** One outlier turned 4,093 of 4,096 weights into 0.',
        '**Forgetting the scales in size estimates.** 4-bit with a 32-bit scale per 64 weights is 4.5 bits per weight.',
        '**Choosing protected weights by weight size.** By input size was three times better in the AWQ-style test.',
        '**Calibrating on the wrong data.** GPTQ and AWQ fit their choices to the calibration set; use text like your traffic.',
        '**Not evaluating.** The classifier kept 95.3% at 4 bits and fell to 37.0% at 2 bits; the only way to know is to measure.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Quantize: code = round(x × scale); dequantize: code ÷ scale. Store codes plus scales.',
        'Bytes per parameter: 4, 2, 1, 0.5 for 32, 16, 8 and 4 bits; scales add a little (0.5 bits per weight at blocks of 64).',
        'Outliers stretch a shared scale: per-tensor int4 lost 81%; blocks, NF4 and keeping outliers aside fix most of it.',
        'Protect weights by the size of their inputs (AWQ\u2019s idea), not their own size.',
        'Quality holds until it breaks: measure the quantized model on your own evals.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'quant-easy-size',
      type: 'calculate',
      difficulty: 'easy',
      title: 'A 7B model in 4 bits',
      task: 'Ignoring scales, how many gigabytes do the weights of a 7-billion-parameter model take at 4 bits each? (1 GB = 10⁹ bytes)',
      expected: 'Gigabytes.',
      answer: 3.5,
      tolerance: 0,
      verify: () => modelBytes(7e9, { bits: 4, blockSize: 0 }) / 1e9,
      hints: ['4 bits = 0.5 bytes.'],
      solution: { explanation: '7 × 10⁹ × 0.5 bytes = **3.5 GB**, against 14 GB at 16 bits. With a 32-bit scale per 64 weights it is 3.94 GB.' },
    },
    {
      id: 'quant-easy-scale',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The scale',
      task: 'You quantize [0.5, −1.2, 0.03, 2.54] to int8 with absmax (codes −127 … 127). What is the scale?',
      expected: 'A number.',
      answer: 50,
      tolerance: 0,
      verify: () => absmaxQuantize(WORKED, 8).scale,
      hints: ['127 ÷ the largest absolute value.'],
      solution: { explanation: '127 / 2.54 = **50**, so 0.5 becomes code 25 and 2.54 becomes 127.' },
    },
    {
      id: 'quant-medium-small',
      type: 'predict',
      difficulty: 'medium',
      title: 'A small weight next to a big one',
      task: 'With int4 absmax (codes −7 … 7) and one scale for [0.9, 0.02], what does 0.02 come back as?',
      expected: 'One option.',
      options: [
        { text: '0', correct: true, why: 'scale = 7 / 0.9 ≈ 7.78; 0.02 × 7.78 ≈ 0.16 rounds to code 0.' },
        { text: '0.02', why: 'Only multiples of 0.9 / 7 ≈ 0.129 can come back.' },
        { text: '0.129', why: 'That would need code 1, i.e. x × 7.78 ≥ 0.5.' },
      ],
      verify: () => (absmaxQuantize([0.9, 0.02], 4).values[1] === 0 ? '0' : '0.02'),
      hints: ['Compute the scale from the larger value.'],
      solution: { explanation: 'This is why per-tensor int4 zeroed 4,093 of 4,096 weights in the lesson.' },
    },
    {
      id: 'quant-medium-bits',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Bits per weight with scales',
      task: 'int4 codes with one 32-bit scale per block of 64 weights. How many bits per weight in total?',
      expected: 'Bits per weight.',
      answer: 4.5,
      tolerance: 0,
      verify: () => storageBits({ bits: 4, blockSize: 64 }),
      hints: ['4 + 32 / 64.'],
      solution: { explanation: '**4.5**. Blocks of 128 would cost 4.25 bits with a little more error; double quantization brings the scales to 0.127 bits.' },
    },
    {
      id: 'quant-medium-choose',
      type: 'design',
      difficulty: 'medium',
      title: 'Which 4-bit method?',
      task: 'A layer\u2019s weights look normally distributed except for a handful of very large values. You must store it in about 4.5 bits per weight with the lowest error. Which method?',
      expected: 'One option.',
      options: [
        { text: 'NF4 with a scale per block of 64, keeping the largest 0.1% in 16-bit', correct: true, why: '7.34% error at 4.547 bits in the lesson\u2019s test, the lowest.' },
        { text: 'int4 with a zero point for the whole tensor', why: '69.39%: the outliers still stretch the range.' },
        { text: 'int4 with one scale for the whole tensor', why: '81.34%: almost every weight became 0.' },
      ],
      verify: () => { const b = by(); const best = Object.values(b).filter((r) => r.bitsPerWeight < 5).sort((x, y) => x.relative - y.relative)[0]; return best.method === 'nf4-block-outliers' ? 'NF4 with a scale per block of 64, keeping the largest 0.1% in 16-bit' : best.label; },
      hints: ['Look at the table\u2019s "with outlier" column.'],
      solution: { explanation: 'Blocks contain the damage, NF4 fits the bell shape, and setting outliers aside removes the rest of the error for 0.047 extra bits.' },
    },
    {
      id: 'quant-fix-zeropoint',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A zero point that is not zero',
      task: '`zeroPoint4(xs)` should quantize to 4 bits with a zero point: lo = min(xs, 0), hi = max(xs, 0), step = (hi − lo) / 15, zeroPoint = round(−lo / step), code = clamp(round(x / step) + zeroPoint, 0, 15), and return the dequantized values (code − zeroPoint) × step. Fix it.',
      expected: 'zeroPoint4([−0.1, 0.05, 0.9]) → about [−0.0667, 0.0667, 0.8667].',
      starter: `function zeroPoint4(xs) {
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const step = (hi - lo) / 16;
  return xs.map((x) => Math.round(x / step) * step);
}

console.log(zeroPoint4([-0.1, 0.05, 0.9]));
`,
      checkCode: `const out = zeroPoint4([-0.1, 0.05, 0.9]);
ai.checkClose('first', out[0], -0.0666666667, 1e-6);
ai.checkClose('last', out[2], 0.8666666667, 1e-6);
const xs = ai.sampleWeights({ outliers: false }).slice(0, 64).map((x) => x + 0.03);
ai.checkClose('agrees with the course', zeroPoint4(xs)[5], ai.zeroPointQuantize(xs, 4).values[5], 1e-12);
ai.checkEqual('all positive input keeps 0 representable', zeroPoint4([0.2, 0.4])[0] >= 0, true);`,
      hints: ['4 bits give codes 0 … 15: 15 steps, not 16.', 'Codes must be clamped to 0 … 15 after adding the zero point.', 'Include 0 in the range so 0 is exactly representable.'],
      solution: {
        code: `function zeroPoint4(xs) {
  const lo = Math.min(...xs, 0);
  const hi = Math.max(...xs, 0);
  const step = (hi - lo) / 15;
  const zp = Math.round(-lo / step);
  return xs.map((x) => (Math.max(0, Math.min(15, Math.round(x / step) + zp)) - zp) * step);
}

console.log(zeroPoint4([-0.1, 0.05, 0.9]));
`,
        explanation: 'Three bugs: 16 steps for 16 codes (it must be 15 intervals), no zero point or clamping (codes outside 0 … 15 cannot be stored), and a range that may exclude 0.',
      },
    },
    {
      id: 'quant-build-blocks',
      type: 'build',
      difficulty: 'hard',
      title: 'Block-wise int4',
      task: 'Write `blockwise4(xs, blockSize)` that splits xs into blocks of `blockSize`, quantizes each block with `ai.absmaxQuantize(block, 4)` and returns all the dequantized values in order. Then compare its relative error with one scale for the whole array.',
      expected: 'On ai.sampleWeights() with blocks of 64: relative error about 0.126 (12.6%), against 0.813 for one scale.',
      starter: `function blockwise4(xs, blockSize) {
  return ai.absmaxQuantize(xs, 4).values;
}

const xs = ai.sampleWeights();
console.log(ai.errorStats(xs, blockwise4(xs, 64)).relative);
`,
      checkCode: `const xs = ai.sampleWeights();
const v = blockwise4(xs, 64);
ai.checkEqual('one value per weight', v.length, xs.length);
ai.checkClose('relative error', ai.errorStats(xs, v).relative, ai.errorStats(xs, ai.quantizeArray(xs, 'int4-block').values).relative, 1e-12);
ai.check('much better than one scale', ai.errorStats(xs, v).relative < ai.errorStats(xs, ai.absmaxQuantize(xs, 4).values).relative / 5);
ai.checkEqual('blocks of 2 by hand', blockwise4([1, 0.5, 0.02, -0.04], 2).map((x) => Math.round(x * 1e4) / 1e4), [1, 0.5714, 0.0229, -0.04]);`,
      hints: ['for (let i = 0; i < xs.length; i += blockSize) xs.slice(i, i + blockSize)', 'Push each block\u2019s .values into one output array.'],
      solution: {
        code: `function blockwise4(xs, blockSize) {
  const out = [];
  for (let i = 0; i < xs.length; i += blockSize) out.push(...ai.absmaxQuantize(xs.slice(i, i + blockSize), 4).values);
  return out;
}

const xs = ai.sampleWeights();
console.log(ai.errorStats(xs, blockwise4(xs, 64)).relative);
`,
        explanation: 'By hand: block [1, 0.5] has scale 7, 0.5 × 7 = 3.5 rounds (away from zero) to 4 → 4/7 = 0.5714; block [0.02, −0.04] has scale 175, so 0.02 × 175 = 3.5 → 4 → 0.0229. The outlier now only affects its own block.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why can one large weight hurt a whole tensor quantized with one scale?',
      options: [
        { text: 'It sets the scale, so the levels are too far apart for the small weights, which round to zero', correct: true, explain: '4,093 of 4,096 at int4.' },
        { text: 'It overflows the integer type', explain: 'It is clamped to the largest code.' },
        { text: 'It makes the scale negative', explain: 'The scale uses absolute values.' },
      ],
    },
    {
      question: 'What does AWQ use to decide which weights matter most?',
      options: [
        { text: 'The size of the activations (inputs) on calibration data', correct: true, explain: '"We should refer to the activation distribution, not weights."' },
        { text: 'The size of the weights', explain: 'That barely helped in the lesson\u2019s test.' },
        { text: 'Random choice', explain: 'It is chosen from data.' },
      ],
    },
    {
      question: 'A 4-bit scheme with a 32-bit scale per block of 64. Bits per weight?',
      options: [
        { text: '4.5', correct: true, explain: '4 + 32/64.' },
        { text: '4', explain: 'The scales cost too.' },
        { text: '36', explain: 'The scale is shared by 64 weights.' },
      ],
    },
    {
      question: 'Quantizing the ticket classifier to int4 per block changed no prediction, 2-bit changed 175 of 300. What should you conclude for your own model?',
      options: [
        { text: 'Measure each precision on your evals: loss is small until it suddenly is not', correct: true, explain: 'There is no safe number of bits for every model and task.' },
        { text: '4 bits is always safe', explain: 'Large models can lose quality on some tasks at 4 bits.' },
        { text: 'Quality falls in proportion to bits', explain: 'It did not move from 8 to 4 bits, then fell 58 points at 2.' },
      ],
    },
  ],

  checks: [
    { id: 'worked', compute: () => { const q = absmaxQuantize(WORKED, 8); return [q.absmax, q.scale, q.codes, q.values]; }, expected: [2.54, 50, [25, -60, 2, 127], [0.5, -1.2, 0.04, 2.54]] },
    { id: 'formats', compute: () => [FORMATS.fp32, FORMATS.bf16, FORMATS.int8, FORMATS.int4, ...[4, 2, 1, 0.5].map((b) => (7e9 * b) / 1e9)], expected: [4, 2, 1, 0.5, 28, 14, 7, 3.5] },
    { id: 'outlier', compute: () => [by()['int4-tensor'].zeroed, Math.round((0.5 * 0.9 / 7) * 1000) / 1000], expected: [4093, 0.064] },
    { id: 'table', compute: () => { const a = by(true); const b = by(false); return Object.keys(METHODS).map((m) => [Math.round(a[m].bitsPerWeight * 1000) / 1000, p2(a[m].relative), a[m].zeroed, p2(b[m].relative)]); }, expected: [[8.008, 8.43, 588, 0.78], [4.008, 81.34, 4093, 14.05], [4.016, 69.39, 3675, 12.6], [4.5, 12.64, 652, 10.57], [4.5, 11.41, 429, 9.04], [4.547, 7.34, 365, 8.98]] },
    { id: 'weights-setup', compute: () => [WEIGHTS.n, WEIGHTS.std, WEIGHTS.outliers[0][1], quantizeArray(Array(4096).fill(0.01), 'nf4-block-outliers').kept], expected: [4096, 0.02, 0.9, 4] },
    { id: 'awq', compute: () => { const a = awqExperiment(); return [r4(a.plain), r4(a.keepWeight), r4(a.keepActivation), a.best.alpha, r4(a.best.error), Math.round((1 - a.keepActivation / a.plain) * 100), Math.round((1 - a.best.error / a.plain) * 100), p1(a.keptShare)]; }, expected: [0.0379, 0.0355, 0.0117, 0.3, 0.0212, 69, 44, 3.1] },
    { id: 'student', compute: async () => { const llm = await llmOf(); const rows = ['int8', 'int4', 'int4-block', 'nf4-block', 'int2'].map((m) => quantizedStudent(llm, m)); return [p1(rows[0].original), ...rows.map((r) => [p1(r.accuracy), r.changed])]; }, expected: [95.3, [95.3, 0], [95.3, 2], [95.3, 0], [95.7, 1], [37, 175]] },
    { id: 'student-size', compute: async () => (await import('../../engine/tuning/distill.js')).runStudent(await llmOf(), { recipe: 'teacher-hard' }).params, expected: 9175 },
    { id: 'size-with-scales', compute: () => [Math.round(modelBytes(7e9, { bits: 4, blockSize: 64 }) / 1e7) / 100, storageBits({ bits: 4, blockSize: 128 })], expected: [3.94, 4.25] },
    { id: 'zero-point', compute: () => { const z = zeroPointQuantize([-0.1, 0.05, 0.9], 4); return [z.zeroPoint, z.codes, z.values.map((v) => r4(v))]; }, expected: [2, [1, 3, 15], [-0.0667, 0.0667, 0.8667]] },
    { id: 'llama-sizes', compute: () => { const n = paramCounts().total; return [Math.round(modelBytes(n, { bits: 16, blockSize: 0 }) / 1e7) / 100, Math.round(modelBytes(n, { bits: 4, blockSize: 64, doubleQuant: true }) / 1e7) / 100]; }, expected: [2.47, 0.64] },
  ],
};
