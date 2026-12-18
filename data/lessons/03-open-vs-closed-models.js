// Lesson #16 — Open vs Closed Models.

import { scoreModelChoice } from '../../engine/model-choice.js';
import { weightMemoryBytes } from '../../engine/transformer.js';

const STARTUP = { privacy: 1, customize: 0, offline: 0, volume: 0, quality: 2, ops: 3, speed: 3, spiky: 2 };
const gb = (params, bits) => weightMemoryBytes(params, bits / 8) / 1e9;

export default {
  id: 'open-vs-closed-models',
  topic: 16,
  title: 'Open vs Closed Models',
  track: 'llm',
  level: 'beginner',
  module: 3,
  minutes: 25,
  summary: 'Open-weight models can be downloaded and run on your own hardware; closed models are used only through a provider’s API. The choice trades control, privacy and cost structure against convenience, capability and operational effort.',
  objectives: [
    'Explain the difference between open-weight and closed models, and between "open weights" and "open source".',
    'Estimate the memory needed to run an open model at different precisions.',
    'Weigh privacy, cost, capability, customisation and operations for a given team.',
  ],
  prerequisites: ['transformer-architecture', 'token-pricing'],
  related: ['vllm', 'quantization', 'gpu-vs-api-cost', 'lora', 'model-routing', 'model-fallbacks'],
  keyTerms: [
    { term: 'open-weight model', definition: 'A model whose trained parameters (weights) are published for download, under a licence that says how they may be used.' },
    { term: 'closed model', definition: 'A model available only through its provider’s API; the weights are never released.' },
    { term: 'model licence', definition: 'The legal terms for using an open-weight model — some allow almost any use, others restrict commercial use or require attribution.' },
    { term: 'self-hosting', definition: 'Running a model on infrastructure you control: your own GPUs or rented cloud machines.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Think of software you can **download and install** on your own computer versus a service you can only use **through a website**. With the download you control where it runs and what data it sees — but you install, update and maintain it. With the website, someone else does all that, on their terms.' },
      { type: 'p', text: 'LLMs split the same way: [[open-weight model|open-weight models]] you can download and run yourself, and [[closed model|closed models]] you can only reach through a company’s API.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'There is a middle ground: many cloud providers host open-weight models behind an API, so you can use an open model without running GPUs — and large companies can sometimes get private deployments of closed models.' },
    ],
    whatIsIt: [
      {
        type: 'table',
        head: ['', 'Open-weight', 'Closed (API-only)'],
        rows: [
          ['Weights', 'Downloadable', 'Never released'],
          ['Where it runs', 'Anywhere: your servers, a cloud GPU, a laptop, a phone', 'The provider’s infrastructure'],
          ['How you pay', 'Hardware and operations (or a host’s per-token price)', 'Per token'],
          ['Customisation', 'Full: fine-tune the weights, quantize, change how it is served', 'What the provider offers'],
          ['Updates', 'You choose when (and whether) to upgrade', 'The provider updates and retires models'],
        ],
      },
      { type: 'p', text: '**Open weights ≠ open source.** Publishing weights does not necessarily mean publishing the training data or code, and every open-weight model has a [[model licence]]. Some licences allow almost any use; others restrict commercial use, large-scale use or particular applications. Read it before you build on a model.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'This decision shapes cost structure, privacy guarantees, what you can customise, how fast you can ship and who gets paged at 3 a.m. Changing later is possible but expensive: prompts, evaluations and infrastructure are tuned to one model family.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A three-person startup is building a customer chatbot. They have no GPU experience, need to launch this month, expect spiky traffic, and want strong quality. With the course’s requirement tally, which way does this lean?',
        checkId: 'startup',
        options: [
          { text: 'Open-weight, self-hosted', explain: 'Their requirements (no ops experience, speed to launch, spiky traffic) all favour not running GPUs themselves.' },
          { text: 'Closed, via an API', correct: true, explain: 'Right: 10 points to 1 in the tally. An API call works today, costs nothing when idle, and needs no GPU expertise. They can revisit later.' },
          { text: 'It’s a perfect tie', explain: 'Only "privacy: nice to have" points towards open-weight here.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'What does running an open model yourself involve?' },
      {
        type: 'list',
        items: [
          '**Memory for the weights:** parameters × bytes per parameter ([Transformer Architecture](#/lesson/transformer-architecture)), plus memory for the KV cache of every concurrent request ([KV Cache](#/lesson/kv-cache)).',
          '**Serving software** that batches requests efficiently ([Inference Serving with vLLM](#/lesson/vllm)).',
          '**Quantization** to shrink the model with a small quality cost ([Quantization](#/lesson/quantization)).',
          '**Operations:** scaling, monitoring, security patches, model upgrades, evaluation after every change.',
        ],
      },
      {
        type: 'worked',
        title: 'How much memory do the weights need?',
        checkId: 'memory',
        steps: [
          { text: '7 billion parameters at 16-bit (2 bytes each)', value: '14 GB' },
          { text: 'The same model quantized to 4-bit (0.5 bytes each)', value: '3.5 GB' },
          { text: '70 billion parameters at 16-bit', value: '140 GB — more than one typical GPU' },
          { text: '70 billion parameters at 4-bit', value: '35 GB' },
        ],
        result: 'Precision decides whether a model fits on a laptop, one GPU or several. Add room for the KV cache on top.',
      },
      { type: 'p', text: '**Cost structure** is the other big difference. An API costs nothing when idle and scales instantly; your own GPUs cost money every hour whether used or not, but can be cheaper per token at high, steady volume. The break-even depends entirely on your traffic ([GPU vs API Cost](#/lesson/gpu-vs-api-cost)).' },
      { type: 'callout', kind: 'note', title: 'Capability changes fast', text: 'Which models are most capable shifts every few months, and depends on the task. Don’t decide from a leaderboard or a blog post: evaluate candidate models on your own examples ([Golden Datasets](#/lesson/golden-datasets)).' },
    ],
    visual: [
      { type: 'p', text: 'Rate how much each requirement matters to your team and step through how the tally builds up. Try the profile of a hospital (privacy critical), a mobile app (offline) and the startup above.' },
      { type: 'viz', id: 'model-choice' },
    ],
    code: [
      { type: 'p', text: 'Two small tools: a memory estimator for self-hosting, and the requirement tally.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ovc-memory',
            title: 'Will it fit?',
            description: 'Weights memory at different sizes and precisions.',
            code: `const gb = (params, bits) => (params * bits / 8) / 1e9;
const gpuMemoryGB = 24; // e.g. a single workstation GPU — enter yours

for (const billions of [3, 8, 14, 70]) {
  const row = [16, 8, 4].map((bits) => {
    const need = gb(billions * 1e9, bits);
    return \`\${bits}-bit: \${need.toFixed(1)} GB \${need < gpuMemoryGB * 0.8 ? '✓' : '✗'}\`;
  });
  console.log(\`\${billions}B params → \${row.join('  |  ')}\`);
}
console.log('(✓ = weights fit in 80% of', gpuMemoryGB, 'GB, leaving room for the KV cache)');
`,
          },
          {
            id: 'ovc-tally',
            title: 'Your requirements tally',
            description: 'A transparent scoring you can edit.',
            code: `const criteria = [
  ['Data must stay on our servers', 'open', 3],
  ['Need to fine-tune the weights', 'open', 1],
  ['Small team, no GPU experience', 'closed', 2],
  ['Must launch this month', 'closed', 1],
  ['Very high, steady traffic', 'open', 2],
];
let open = 0, closed = 0;
for (const [label, side, importance] of criteria) {
  if (side === 'open') open += importance; else closed += importance;
  console.log(\`+\${importance} \${side.padEnd(6)} \${label}\`);
}
console.log('open-weight', open, 'vs closed', closed, '→', open > closed ? 'lean open-weight' : open < closed ? 'lean closed' : 'tie');
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the memory estimate:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const bytesPerParam = bits / 8;          // 16-bit → 2 bytes, 4-bit → 0.5
const weightsGB = params * bytesPerParam / 1e9;
const fits = weightsGB < gpuGB * 0.8;     // leave room for KV cache and overhead`,
        notes: [
          { line: 1, text: 'Precision in bits divided by 8 gives bytes.' },
          { line: 2, text: 'Weights only. Real servers also need memory for activations, the KV cache and the framework.' },
          { line: 3, text: 'A rough rule of thumb, not a guarantee — measure with your serving stack.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['If you need…', 'Lean towards', 'Because'],
        rows: [
          ['Data never leaving your infrastructure', 'Open-weight, self-hosted', 'Prompts stay on machines you control'],
          ['To launch fast with a small team', 'Closed API (or a hosted open model)', 'No servers or GPUs to run'],
          ['Offline or on-device use', 'Open-weight (small, quantized)', 'Only downloaded models run without a network'],
          ['The most capable model for a hard task', 'Evaluate — often closed today', 'Frontier capability has mostly been API-only; check current options'],
          ['Very high steady volume', 'Consider self-hosting', 'Owning capacity can beat per-token pricing'],
          ['Spiky or low traffic', 'API', 'Pay nothing when idle'],
        ],
      },
      { type: 'p', text: 'Many teams use both: an API for the hardest requests, an open model for private or high-volume ones, behind a common interface so they can switch ([Model Routing](#/lesson/model-routing), [Model Fallbacks](#/lesson/model-fallbacks)).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**"Open means free."** Weights are free to download; GPUs, engineers and on-call time are not.',
          '**Skipping the licence.** Some open-weight licences restrict commercial or large-scale use.',
          '**"Open weights = open source."** Training data and code are often not released.',
          '**Assuming API use always exposes your data.** Providers offer different data-handling terms (retention, training use, regions); read them. When data truly must not leave your servers, self-host.',
          '**Choosing from a leaderboard** instead of testing on your own tasks.',
          '**Forgetting maintenance:** self-hosted models need upgrades, security patches and re-evaluation.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Open-weight models can be downloaded and run anywhere; closed models are API-only.',
          'Open weights come with a licence and are not necessarily open source.',
          'Self-hosting memory ≈ parameters × bits / 8, plus KV cache; quantization changes what fits.',
          'Decide on privacy, customisation, capability on your tasks, traffic pattern and team skills — and keep the option to use both.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ovc-which-open',
      type: 'predict',
      difficulty: 'easy',
      title: 'What makes a model open-weight?',
      task: 'Which statement describes an open-weight model?',
      expected: 'The defining property.',
      options: [
        { text: 'You can download its parameters and run it on your own hardware, under its licence', correct: true, why: 'That is the definition.' },
        { text: 'Its training data and code are all public', why: 'That would be fully open source; many open-weight models don’t release data or code.' },
        { text: 'It is free to call through an API', why: 'Pricing has nothing to do with whether weights are released.' },
      ],
      hints: ['What exactly is "opened"?'],
      solution: { explanation: 'The weights are downloadable — nothing more is implied.' },
    },
    {
      id: 'ovc-13b',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Memory for a 13B model',
      task: 'How many GB do the weights of a **13-billion-parameter** model need at **16-bit** precision? (1 GB = 10⁹ bytes.)',
      expected: 'GB.',
      answer: 26,
      tolerance: 0.001,
      verify: () => gb(13e9, 16),
      hints: ['16 bits = 2 bytes.', '13 × 10⁹ × 2 bytes.'],
      solution: { explanation: '13 × 10⁹ × 2 = 26 × 10⁹ bytes = **26 GB**.' },
    },
    {
      id: 'ovc-70b-4bit',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A big model, quantized',
      task: 'How many GB do the weights of a **70-billion-parameter** model need at **4-bit** precision?',
      expected: 'GB.',
      answer: 35,
      tolerance: 0.001,
      verify: () => gb(70e9, 4),
      hints: ['4 bits = 0.5 bytes.'],
      solution: { explanation: '70 × 10⁹ × 0.5 = **35 GB** (versus 140 GB at 16-bit).' },
    },
    {
      id: 'ovc-design',
      type: 'design',
      difficulty: 'medium',
      title: 'A hospital’s note summariser',
      task: 'A hospital wants to summarise doctors’ notes. Its rules say patient data must never leave its own data centre. It has an infrastructure team and steady daily volume. What fits best?',
      expected: 'The option that satisfies the hard constraint.',
      options: [
        { text: 'The most capable closed API model, because quality matters most', why: 'Sending notes to an external API breaks the hospital’s rule, whatever the quality.' },
        { text: 'An open-weight model self-hosted in the hospital’s data centre, evaluated on real (de-identified) notes', correct: true, why: 'Meets the hard data constraint; the team and steady volume make self-hosting practical.' },
        { text: 'Any model, but ask doctors to remove names first', why: 'Manual de-identification is error-prone, and the rule covers all patient data.' },
      ],
      hints: ['Start from the constraint that cannot be broken.'],
      solution: { explanation: 'Hard constraints come first; then choose among models that satisfy them.' },
    },
    {
      id: 'ovc-build-fit',
      type: 'build',
      difficulty: 'hard',
      title: 'Write a "does it fit?" helper',
      task: 'Write `fitsOnGpu(paramsBillions, bits, gpuGB)` returning true if the weights (params × bits / 8 bytes) take **at most 80%** of the GPU’s memory (1 GB = 10⁹ bytes).',
      expected: 'fitsOnGpu(7, 16, 24) → true (14 GB ≤ 19.2); fitsOnGpu(14, 16, 24) → false (28 GB).',
      starter: `function fitsOnGpu(paramsBillions, bits, gpuGB) {
  // your code here
}

console.log(fitsOnGpu(7, 16, 24), fitsOnGpu(14, 16, 24));
`,
      checkCode: `if (typeof fitsOnGpu !== 'function') ai.check('defines fitsOnGpu()', false, 'Define function fitsOnGpu(paramsBillions, bits, gpuGB).');
else {
  ai.checkEqual('7B at 16-bit on 24 GB', fitsOnGpu(7, 16, 24), true);
  ai.checkEqual('14B at 16-bit on 24 GB', fitsOnGpu(14, 16, 24), false);
  ai.checkEqual('14B at 4-bit on 24 GB', fitsOnGpu(14, 4, 24), true);
  ai.checkEqual('exactly 80% fits', fitsOnGpu(8, 16, 20), true);
}`,
      hints: ['GB needed = paramsBillions × bits / 8.', 'Compare with 0.8 × gpuGB using <=.'],
      solution: {
        explanation: 'With billions of parameters and 10⁹-byte GB, the units cancel neatly: GB = billions × bits / 8.',
        code: `function fitsOnGpu(paramsBillions, bits, gpuGB) {
  const needGB = (paramsBillions * bits) / 8;
  return needGB <= 0.8 * gpuGB;
}

console.log(fitsOnGpu(7, 16, 24), fitsOnGpu(14, 16, 24));
`,
      },
    },
    {
      id: 'ovc-fix-bits',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the estimate is 64× too big',
      task: 'This planning script says a 7B model needs 896 GB at 16-bit. Fix `weightsGB`.',
      expected: 'weightsGB(7e9, 16) === 14; weightsGB(70e9, 4) === 35.',
      starter: `function weightsGB(params, bits) {
  const bytesPerParam = bits * 8;
  return (params * bytesPerParam) / 1e9;
}

console.log(weightsGB(7e9, 16));
`,
      checkCode: `if (typeof weightsGB !== 'function') ai.check('defines weightsGB()', false, 'Keep the function name.');
else {
  ai.checkClose('7B at 16-bit', weightsGB(7e9, 16), 14, 1e-9);
  ai.checkClose('70B at 4-bit', weightsGB(70e9, 4), 35, 1e-9);
}`,
      hints: ['How many bits are in a byte?'],
      solution: {
        explanation: 'Bits must be divided by 8 to get bytes, not multiplied.',
        code: `function weightsGB(params, bits) {
  const bytesPerParam = bits / 8;
  return (params * bytesPerParam) / 1e9;
}

console.log(weightsGB(7e9, 16));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does "open weights" guarantee?',
      options: [
        { text: 'You can download and run the model, under its licence', correct: true, explain: 'Nothing about data, code or unrestricted use is implied.' },
        { text: 'The training data is public', explain: 'Often it isn’t.' },
        { text: 'Any commercial use is allowed', explain: 'Check the licence.' },
      ],
    },
    {
      question: 'When does self-hosting usually make the most financial sense?',
      options: [
        { text: 'High, steady traffic that keeps GPUs busy', correct: true, explain: 'Idle GPUs still cost money.' },
        { text: 'Low, unpredictable traffic', explain: 'Pay-per-token is usually cheaper here.' },
        { text: 'Always — open models are free', explain: 'Hardware and operations cost money.' },
      ],
    },
    {
      question: 'How should you choose between candidate models?',
      options: [
        { text: 'By the newest leaderboard', explain: 'Leaderboards may not reflect your task.' },
        { text: 'By testing them on your own examples, alongside cost, latency, privacy and licence', correct: true, explain: 'Your task, your data, your constraints.' },
        { text: 'By the largest parameter count', explain: 'Bigger isn’t always better for your task or budget.' },
      ],
    },
  ],

  checks: [
    {
      id: 'startup',
      compute: () => {
        const r = scoreModelChoice(STARTUP);
        return [r.open, r.closed, r.leaning];
      },
      expected: [1, 10, 'closed (API)'],
    },
    { id: 'memory', compute: () => [gb(7e9, 16), gb(7e9, 4), gb(70e9, 16), gb(70e9, 4)], expected: [14, 3.5, 140, 35], tolerance: 1e-9 },
  ],
};
