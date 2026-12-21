// Lesson #112 — GPU vs API Cost.

import { monthlyCost, breakEven, costCurve, servingMix, measuredCapacity, GPU_CAPACITY, ILLUSTRATIVE_GPU, TRAFFIC_LEVELS } from '../../engine/production/gpu-cost.js';
import { HOURLY_SHAPE } from '../../data/production/workload.js';

const r0 = (x) => Math.round(x);
const pct = (x) => Math.round(x * 1000) / 10;

export default {
  id: 'gpu-vs-api-cost',
  topic: 112,
  title: 'GPU vs API Cost',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 30,
  summary: 'An API bills per token: zero traffic costs zero, and the bill grows in a straight line. Your own GPUs bill per hour whether they are busy or idle, plus the people who run them. Which is cheaper depends on how much traffic you have, how evenly it arrives and how big the model is. This lesson builds the break-even calculation on Module 18\u2019s simulated server: with illustrative prices the API was cheaper below about 854,000 requests a day, and above it the GPUs won by a growing margin, mostly because they sat idle less.',
  objectives: [
    'Compute the monthly cost of an API and of rented GPUs for a traffic level, and find the break-even point.',
    'Explain why peak traffic, redundancy and people time decide the GPU side, and how autoscaling changes it.',
    'List what the arithmetic leaves out before acting on it: model quality, capacity for bigger models, and engineering risk.',
  ],
  prerequisites: ['throughput-vs-latency', 'vllm', 'token-pricing'],
  related: ['open-vs-closed-models', 'cost-optimization', 'model-routing', 'batch-inference', 'quantization'],
  keyTerms: [
    { term: 'break-even point', definition: 'The traffic level where two options cost the same; below it one is cheaper, above it the other.' },
    { term: 'utilization', definition: 'The share of the capacity you pay for that is actually used. GPUs sized for the busiest hour sit partly idle the rest of the day.' },
    { term: 'goodput', definition: 'The highest load a server handles while still meeting its latency target (here: p95 time to first token under 500 ms).' },
    { term: 'fixed cost', definition: 'A cost that does not change with traffic: GPUs you keep running, the people who look after them.' },
    { term: 'autoscaling', definition: 'Adding and removing GPUs as traffic changes, so fewer sit idle at quiet hours.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Renting a GPU by the hour vs paying per token. Which is cheaper depends on how much traffic you have (break-even calculator).' },
      { type: 'p', text: 'Taxis or your own car. For two trips a week taxis are cheaper; for a daily commute the car wins, but only if you count insurance and repairs, and you still pay for the car on days it sits in the garage.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Two ways to pay for the same answers. With an **API** you pay per input and output token ([Token Pricing](#/lesson/token-pricing)). With **your own GPUs** (rented or bought) you run an open model on a server such as vLLM ([vLLM](#/lesson/vllm)) and pay for GPU hours and the people who keep it running, however many requests arrive.' },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'Every price here is an illustrative default you should replace: an API at $0.10 / $0.40 per million input / output tokens (the module\u2019s small-model prices, as the comparison is with a small open model), GPUs at $1.50 an hour, $3,000 a month of people time, and at least 2 GPUs for redundancy. The capacity is not a price: Module 18\u2019s simulated server ran Llama 3.2 1B on an illustrative 24 GB GPU at a [[goodput]] of 45 requests per second of Acme\u2019s mix (1,399 input and 154 output tokens per request on average).' },
      { type: 'worked', title: '1,000,000 requests a day', checkId: 'million', steps: [
        { text: 'API per request: 1,399 × $0.10 + 154 × $0.40, per million', value: '$0.000201' },
        { text: 'API per month (30 days)', value: '$6,041' },
        { text: 'Busiest hour: 8.45% of the day\u2019s traffic → requests per second', value: '23.5' },
        { text: 'GPUs for the busiest hour at 80% of 45 requests/s, at least 2', value: '2' },
        { text: 'GPUs per month: 2 × $1.50 × 720 hours, plus $3,000 people time', value: '$5,160' },
      ], result: 'At a million requests a day the GPUs are cheaper, by $881 a month. At a tenth of that traffic the API costs $604 and the GPUs still cost $5,160.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**At scale the API bill is a straight line**: ten times the traffic, ten times the bill.',
        '**GPU cost is a staircase with a high first step.** The first two GPUs and the people time are paid at any traffic level.',
        '**The answer changes as you grow**: the right choice at launch can be the wrong one a year later, and the reverse.',
        '**Data and control** sometimes decide it regardless of cost ([Open vs Closed Models](#/lesson/open-vs-closed-models)); cost is one input.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'At 30 million requests a day, how busy are the 20 GPUs sized for the busiest hour, on average over the day?', checkId: 'utilization', options: [
        { text: 'About 39%', correct: true, explain: 'They are sized for the busiest hour (with 20% headroom), and traffic over the day averages less than half of that peak. You pay for the idle hours too.' },
        { text: 'About 80%', explain: '80% is the planned use in the busiest hour only.' },
        { text: '100%', explain: 'Then the busiest hour would overload them.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: 'Monthly cost by traffic level (illustrative prices; GPU capacity simulated).', head: ['Requests per day', 'API', 'Own GPUs', 'GPUs', 'Average GPU use'], rows: [
        ['10,000', '$60', '$5,160', '2', '0.1%'],
        ['100,000', '$604', '$5,160', '2', '1.3%'],
        ['1,000,000', '$6,041', '$5,160', '2', '12.9%'],
        ['3,000,000', '$18,124', '$5,160', '2', '38.6%'],
        ['10,000,000', '$60,413', '$10,560', '7', '36.7%'],
        ['30,000,000', '$181,238', '$24,600', '20', '38.6%'],
      ] },
      { type: 'p', text: 'The [[break-even point]] with these numbers is **854,127 requests a day**. Below it the API is cheaper; above it the GPUs, and by 30 million a day they cost about a seventh as much. The line is not smooth: each extra GPU is a step.' },
      { type: 'p', text: '**What moves it.** The [[fixed cost]]s dominate at low traffic: without the $3,000 people time the break-even drops to 357,542 requests a day, and with one GPU instead of two (no redundancy) to 178,771. If the API cost ten times more (the module\u2019s large-model prices, $1 / $4), the break-even is 85,413. If GPUs cost $3 an hour, it rises to 1,211,668.' },
      { type: 'p', text: '**[[utilization]].** Acme\u2019s traffic is busiest in the evening: the busiest hour carries 8.45% of the day, about twice the average hour. GPUs sized for it, with 20% headroom, are under 40% busy on average. With [[autoscaling]] by the hour, 10 million requests a day need 2,940 GPU-hours a month instead of 5,040 ($7,410 instead of $10,560) and average use rises to 63%; at 30 million, to 75%. Autoscaling helps only above the minimum fleet, and real GPUs take minutes to start, so the headroom does not go away.' },
      { type: 'callout', kind: 'warning', title: 'Same quality?', text: 'The comparison only makes sense between models of similar quality for your task. A 1-billion-parameter model on one small GPU and a large hosted model are not alternatives. If the open model you would need is ten times larger, each GPU serves roughly a tenth of the requests (try capacity 4.5 in the playground): with these prices the API at $0.10 / $0.40 is then cheaper at every traffic level, and only against the $1 / $4 API do the GPUs win (from 85,413 a day).' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Real quotes vary by region, commitment and hardware generation, and API prices fall over time; redo the numbers with current prices. The model leaves out: GPUs you buy instead of rent (and their depreciation), networking and storage, a second region, engineering time to build the serving stack, evaluation of the open model, and how long capacity takes to get. It also assumes the capacity measured in a simulation. Measure your own server under your own traffic before deciding (Module 18).' },
    ],
    visual: [
      { type: 'p', text: 'Enter your own prices. Each step is a traffic level; the last step shows the break-even.' },
      { type: 'viz', id: 'gpu-vs-api-cost' },
    ],
    code: [
      { type: 'p', text: '`ai.gpuMonthlyCost({ requestsPerDay, gpuHourly, opsMonthly, minGpus, apiInput, apiOutput, capacity, autoscale })`, `ai.breakEven({ … })`, `ai.gpuCostCurve({ … })` and `ai.servingMix()` are in the playground. Every price is yours to set.' },
      { type: 'playground', examples: [
        { id: 'gc-levels', title: 'Traffic levels', description: 'API against GPUs per month.', code: `for (const c of ai.gpuCostCurve()) {
  console.log(c.requestsPerDay.toLocaleString().padStart(11), 'API $' + Math.round(c.api).toLocaleString(), ' GPUs $' + Math.round(c.gpu).toLocaleString(), '(' + c.gpus + ' GPUs, ' + (c.averageUtilization * 100).toFixed(1) + '% busy)');
}
console.log('break-even', ai.breakEven(), 'requests/day');
` },
        { id: 'gc-what-if', title: 'What moves it', description: 'Change one assumption at a time.', code: `const cases = {
  'defaults': {},
  'no people time': { opsMonthly: 0 },
  'GPU $3/hour': { gpuHourly: 3 },
  'API 10x dearer': { apiInput: 1, apiOutput: 4 },
  'model 10x bigger': { capacity: 4.5 },
};
for (const [name, o] of Object.entries(cases)) console.log(name.padEnd(16), ai.breakEven(o) ?? 'API always cheaper');
` },
        { id: 'gc-auto', title: 'Autoscaling', description: 'Pay for the GPUs each hour needs.', code: `for (const requestsPerDay of [3e6, 1e7, 3e7]) {
  const fixed = ai.gpuMonthlyCost({ requestsPerDay });
  const auto = ai.gpuMonthlyCost({ requestsPerDay, autoscale: true });
  console.log(requestsPerDay, 'fixed $' + Math.round(fixed.gpu), 'auto $' + Math.round(auto.gpu), 'busy', (auto.averageUtilization * 100).toFixed(0) + '%');
}
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Option', 'Gain', 'Cost'], rows: [
        ['API', 'Nothing to run; pay only for use; strong models available', 'Linear bill; data leaves your network; limits and outages are someone else\u2019s'],
        ['Own GPUs, fixed fleet', 'Cheap per request at high, steady traffic', 'Paid when idle; people time; you own the outages'],
        ['Own GPUs, autoscaled', 'Higher utilization', 'Slow to scale up; still a minimum fleet'],
        ['Both (API for peaks or hard requests)', 'Small fleet stays busy; API absorbs bursts', 'Two systems to run and evaluate'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Comparing GPU hours with API tokens at 100% utilization.** You pay for the idle hours.',
        '**Leaving out people time.** Here it moved the break-even from 357,542 to 854,127 requests a day.',
        '**Comparing models of different quality.** Cheaper and worse is not cheaper.',
        '**Using a capacity figure from a benchmark.** Measure with your prompts, lengths and latency target.',
        '**Deciding once.** Traffic, prices and models change; redo it every few months.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'API cost grows in a straight line with traffic; GPU cost is a staircase with a high first step.',
        'With the illustrative prices the break-even was 854,127 requests a day.',
        'GPUs sized for the busiest hour were under 40% busy on average; autoscaling raised that to 63–75% at high traffic.',
        'Fixed costs (people, redundancy) decide the low end; capacity per GPU (model size) decides the high end.',
        'Compare models of the same quality, with your own measured capacity and current prices.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'gc-easy-api',
      type: 'calculate',
      difficulty: 'easy',
      title: 'API per month',
      task: 'Each request costs $0.0002 on the API. How much is that per month (30 days) at 100,000 requests a day?',
      expected: 'Dollars.',
      answer: 600,
      tolerance: 1e-6,
      verify: () => 0.0002 * 100000 * 30,
      hints: ['Per request × per day × 30.'],
      solution: { explanation: '$0.0002 × 100,000 × 30 = **$600**. (With the exact mix it is $604.)' },
    },
    {
      id: 'gc-easy-gpus',
      type: 'calculate',
      difficulty: 'easy',
      title: 'GPU hours',
      task: 'Two GPUs run all month (720 hours) at $1.50 an hour. What do the GPUs alone cost?',
      expected: 'Dollars.',
      answer: 2160,
      tolerance: 1e-6,
      verify: () => monthlyCost({ requestsPerDay: 1e6 }).gpuOnly,
      hints: ['2 × 720 × 1.5.'],
      solution: { explanation: '**$2,160**; with $3,000 of people time, $5,160.' },
    },
    {
      id: 'gc-medium-peak',
      type: 'calculate',
      difficulty: 'medium',
      title: 'GPUs for the busiest hour',
      task: '10 million requests a day; the busiest hour carries 8.45% of them. Each GPU handles 45 requests/s and you plan for 80% use. How many GPUs (round up)?',
      expected: 'GPUs.',
      answer: 7,
      tolerance: 0,
      verify: () => monthlyCost({ requestsPerDay: 1e7 }).gpus,
      hints: ['Peak rate = 10,000,000 × 0.0845 ÷ 3,600; divide by 36.'],
      solution: { explanation: 'About 234.8 requests/s ÷ 36 = 6.5 → **7** GPUs.' },
    },
    {
      id: 'gc-medium-breakeven',
      type: 'design',
      difficulty: 'medium',
      title: 'Launch day',
      task: 'Acme\u2019s new assistant expects 50,000 requests a day for the first months, maybe 2 million in two years. With these prices, what is the cheaper plan?',
      expected: 'One option.',
      options: [
        { text: 'Start on the API; revisit self-hosting as traffic approaches the break-even', correct: true, why: 'At 50,000 a day the API costs about $302 a month; the GPUs\u2019 fixed $5,160 would buy nothing extra.' },
        { text: 'Buy GPUs now for the two-year traffic', why: 'You would pay for idle capacity for a long time, and prices change.' },
        { text: 'They cost the same', why: 'The break-even is about 854,000 a day.' },
      ],
      verify: () => (monthlyCost({ requestsPerDay: 50000 }).cheaper === 'api' && monthlyCost({ requestsPerDay: 2e6 }).cheaper === 'gpu' ? 'Start on the API; revisit self-hosting as traffic approaches the break-even' : 'They cost the same'),
      hints: ['Compare both levels with the break-even.'],
      solution: { explanation: '**Start on the API.** The decision is worth repeating as traffic grows; at 2 million a day the GPUs would be cheaper.' },
    },
    {
      id: 'gc-medium-ops',
      type: 'calculate',
      difficulty: 'medium',
      title: 'People time moves the line',
      task: 'With the default prices the break-even is 854,127 requests a day. What is it with no people time (opsMonthly 0)?',
      expected: 'Requests per day.',
      answer: 357542,
      tolerance: 0,
      verify: () => breakEven({ opsMonthly: 0 }),
      hints: ['Use ai.breakEven({ opsMonthly: 0 }).'],
      solution: { explanation: '**357,542**. Leaving out people time makes self-hosting look viable at less than half the traffic.' },
    },
    {
      id: 'gc-build-cost',
      type: 'build',
      difficulty: 'hard',
      title: 'Your own break-even',
      task: 'Write `cheaper({ requestsPerDay, apiPerRequest, gpuHourly, opsMonthly, peakShare, capacity, minGpus })` returning "api" or "gpu" for a 30-day month: API = apiPerRequest × requests × 30; GPUs = max(minGpus, ceil(requestsPerDay × peakShare ÷ 3600 ÷ (capacity × 0.8))); GPU cost = GPUs × gpuHourly × 720 + opsMonthly.',
      expected: '1,000,000/day, $0.0002 per request, $1.50/h, $3,000, peak 0.0845, 45 req/s, min 2 → "gpu" ($6,000 vs $5,160).',
      starter: `function cheaper(o) {
  const api = o.apiPerRequest * o.requestsPerDay;
  const gpus = Math.ceil(o.requestsPerDay * o.peakShare / 3600 / o.capacity);
  const gpu = gpus * o.gpuHourly * 720 + o.opsMonthly;
  return api < gpu ? 'api' : 'gpu';
}
`,
      checkCode: `const base = { apiPerRequest: 0.0002, gpuHourly: 1.5, opsMonthly: 3000, peakShare: 0.0845, capacity: 45, minGpus: 2 };
ai.checkEqual('1M a day', cheaper({ ...base, requestsPerDay: 1e6 }), 'gpu');
ai.checkEqual('100k a day', cheaper({ ...base, requestsPerDay: 1e5 }), 'api');
ai.checkEqual('800k a day', cheaper({ ...base, requestsPerDay: 8e5 }), 'api');
ai.checkEqual('1.5M a day, smooth', cheaper({ ...base, requestsPerDay: 1.5e6 }), 'gpu');
ai.checkEqual('1.5M a day, half of it in one hour', cheaper({ ...base, requestsPerDay: 1.5e6, peakShare: 0.5 }), 'api');`,
      hints: ['The API month has 30 days.', 'Plan for 80% of capacity and never fewer than minGpus.'],
      solution: {
        code: `function cheaper(o) {
  const api = o.apiPerRequest * o.requestsPerDay * 30;
  const gpus = Math.max(o.minGpus, Math.ceil(o.requestsPerDay * o.peakShare / 3600 / (o.capacity * 0.8)));
  const gpu = gpus * o.gpuHourly * 720 + o.opsMonthly;
  return api < gpu ? 'api' : 'gpu';
}
`,
        explanation: 'The last two checks show why the shape of traffic matters: 1.5 million requests a day spread like Acme\u2019s need 2 GPUs; if half of them came in one hour you would need 6 GPUs for that hour and pay for all 6 all month ($9,480 against $9,000 for the API).',
      },
    },
    {
      id: 'gc-fix-util',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Average utilization',
      task: '`utilization(requestsPerDay, gpus, capacity)` should return the average share of the fleet\u2019s capacity used over the day (requests per second averaged over 86,400 s, divided by gpus × capacity). It divides by the busiest hour instead. Fix it.',
      expected: '3,000,000/day, 2 GPUs of 45 req/s → about 0.386.',
      starter: `function utilization(requestsPerDay, gpus, capacity) {
  const rate = requestsPerDay * 0.0845 / 3600;
  return rate / (gpus * capacity);
}
`,
      checkCode: `ai.checkClose('3M a day', utilization(3e6, 2, 45), 3e6 / 86400 / 90, 1e-9);
ai.checkClose('1M a day', utilization(1e6, 2, 45), 0.1286, 0.0001);`,
      hints: ['Average rate = requests per day ÷ 86,400.'],
      solution: {
        code: `function utilization(requestsPerDay, gpus, capacity) {
  const rate = requestsPerDay / 86400;
  return rate / (gpus * capacity);
}
`,
        explanation: 'Busiest-hour use is what you plan for (80%); average use is what you pay for. The gap between them is idle capacity.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why is the API cheaper at low traffic?',
      options: [
        { text: 'Its cost is proportional to use, while GPUs and people time cost the same at any traffic', correct: true, explain: 'At 10,000 a day: $60 against $5,160.' },
        { text: 'APIs are always cheaper per token', explain: 'At 30 million a day the GPUs cost about a seventh as much.' },
        { text: 'GPUs are slower at low traffic', explain: 'Speed is not the issue; idle cost is.' },
      ],
    },
    {
      question: 'What does autoscaling change?',
      options: [
        { text: 'GPUs follow the hourly traffic, so fewer sit idle: 63% average use instead of 37% at 10 million a day', correct: true, explain: 'It only helps above the minimum fleet.' },
        { text: 'The API price', explain: 'Unrelated.' },
        { text: 'The capacity of one GPU', explain: 'Capacity per GPU is unchanged.' },
      ],
    },
    {
      question: 'The open model you would self-host is ten times larger than the one measured. What happens to the comparison?',
      options: [
        { text: 'Each GPU serves far fewer requests, so the GPU side costs much more per request; compare with an API model of similar quality', correct: true, explain: 'Against the $0.10 / $0.40 API it never breaks even here; against $1 / $4 it does at 85,413 a day.' },
        { text: 'Nothing changes', explain: 'Capacity per GPU drives the GPU cost.' },
        { text: 'The API becomes dearer', explain: 'The API price is whatever the provider charges.' },
      ],
    },
    {
      question: 'Which of these does the simple break-even model leave out?',
      options: [
        { text: 'Engineering time to build and run the serving stack, and quality differences between models', correct: true, explain: 'Count them before acting on the number.' },
        { text: 'The busiest hour', explain: 'It sizes the fleet by the busiest hour.' },
        { text: 'The API price', explain: 'That is the other side of the comparison.' },
      ],
    },
  ],

  checks: [
    { id: 'mix', compute: () => { const m = servingMix(); return [r0(m.inputTokens), r0(m.outputTokens)]; }, expected: [1399, 154] },
    { id: 'capacity', compute: () => [measuredCapacity(), GPU_CAPACITY], expected: [45, 45] },
    { id: 'defaults', compute: () => [ILLUSTRATIVE_GPU.gpuHourly, ILLUSTRATIVE_GPU.opsMonthly, ILLUSTRATIVE_GPU.minGpus, ILLUSTRATIVE_GPU.apiInput, ILLUSTRATIVE_GPU.apiOutput], expected: [1.5, 3000, 2, 0.1, 0.4] },
    { id: 'million', compute: () => { const c = monthlyCost({ requestsPerDay: 1e6 }); return [Math.round(c.perRequestApi * 1e6), r0(c.api), Math.round(Math.max(...HOURLY_SHAPE) * 10000) / 100, Math.round((1e6 * Math.max(...HOURLY_SHAPE)) / 3600 * 10) / 10, c.gpus, r0(c.gpu), r0(c.api - c.gpu), r0(monthlyCost({ requestsPerDay: 1e5 }).api)]; }, expected: [201, 6041, 8.45, 23.5, 2, 5160, 881, 604] },
    { id: 'table', compute: () => costCurve({}, [1e4, 1e5, 1e6, 3e6, 1e7, 3e7]).map((c) => [r0(c.api), r0(c.gpu), c.gpus, pct(c.averageUtilization)]), expected: [[60, 5160, 2, 0.1], [604, 5160, 2, 1.3], [6041, 5160, 2, 12.9], [18124, 5160, 2, 38.6], [60413, 10560, 7, 36.7], [181238, 24600, 20, 38.6]] },
    { id: 'utilization', compute: () => pct(monthlyCost({ requestsPerDay: 3e7 }).averageUtilization), expected: 38.6 },
    { id: 'break-even', compute: () => [breakEven(), breakEven({ opsMonthly: 0 }), breakEven({ opsMonthly: 0, minGpus: 1 }), breakEven({ apiInput: 1, apiOutput: 4 }), breakEven({ gpuHourly: 3 })], expected: [854127, 357542, 178771, 85413, 1211668] },
    { id: 'seventh', compute: () => { const c = monthlyCost({ requestsPerDay: 3e7 }); return Math.round(c.api / c.gpu); }, expected: 7 },
    { id: 'autoscale', compute: () => { const f = monthlyCost({ requestsPerDay: 1e7 }); const a = monthlyCost({ requestsPerDay: 1e7, autoscale: true }); const a3 = monthlyCost({ requestsPerDay: 3e7, autoscale: true }); return [f.gpuHours, a.gpuHours, r0(a.gpu), r0(f.gpu), pct(a.averageUtilization), pct(a3.averageUtilization)]; }, expected: [5040, 2940, 7410, 10560, 63, 75] },
    { id: 'bigger-model', compute: () => [breakEven({ capacity: 4.5 }), breakEven({ capacity: 4.5, apiInput: 1, apiOutput: 4 })], expected: [null, 85413] },
    { id: 'peak-vs-average', compute: () => Math.round(Math.max(...HOURLY_SHAPE) * 24 * 10) / 10, expected: 2 },
    { id: 'launch', compute: () => r0(monthlyCost({ requestsPerDay: 50000 }).api), expected: 302 },
    { id: 'levels', compute: () => TRAFFIC_LEVELS.length, expected: 7 },
    { id: 'spiky', compute: () => { const g = Math.max(2, Math.ceil((1.5e6 * 0.5) / 3600 / 36)); return [monthlyCost({ requestsPerDay: 1.5e6 }).gpus, g, g * 1.5 * 720 + 3000, Math.round(0.0002 * 1.5e6 * 30)]; }, expected: [2, 6, 9480, 9000] },
  ],
};
