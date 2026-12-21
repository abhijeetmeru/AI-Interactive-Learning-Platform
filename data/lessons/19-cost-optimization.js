// Lesson #118 — Cost Optimization.

import { SYSTEM_TOKENS } from '../production/workload.js';
import { costDay, standalone, waterfall, optimizationDay, ASSUMPTIONS, ROUTER_THRESHOLD, TECHNIQUES } from '../../engine/production/optimization.js';

const pct = (x) => Math.round(x * 1000) / 10;
const pct2 = (x) => Math.round(x * 10000) / 100;
const usd = (x) => Math.round(x * 100) / 100;
const alone = () => Object.fromEntries(standalone().map((r) => [r.technique, r]));
const ORDER = ['batch', 'trim', 'concise', 'promptCache', 'semantic', 'routing'];

export default {
  id: 'cost-optimization',
  topic: 118,
  title: 'Cost Optimization',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'This lesson puts the module\u2019s techniques together on one simulated day of Acme traffic (10,000 chats and 1,500 nightly ticket summaries) and measures cost and accuracy after each. Alone, six techniques each saved 2.8% to 18.2%; their savings add up to 76.2%, but together they saved 48.8%, because they overlap: a question answered from the cache saves nothing more from a shorter prompt. Cost per correct answer fell from $0.00235 to $0.00122 while accuracy went from 92.79% to 91.83%. Routing alone saved 12.0%, but added last it saved only 0.9% of the bill, and a more aggressive routing threshold saved 41.7% while losing over 10 points of accuracy. Measure the combination, and measure quality with cost.',
  objectives: [
    'Build a cost baseline, then add techniques one at a time and measure cost and accuracy after each.',
    'Explain why savings overlap and why the order you add techniques in changes the credit each gets.',
    'Choose techniques by cost per correct answer, not by cost alone, and keep watching after launch.',
  ],
  prerequisites: ['cost-per-request', 'model-routing', 'semantic-caching'],
  related: ['prompt-caching', 'batch-inference', 'token-budgets', 'gpu-vs-api-cost', 'context-window-management'],
  keyTerms: [
    { term: 'cost baseline', definition: 'The measured cost and quality of today\u2019s system on real traffic, before any change.' },
    { term: 'overlapping savings', definition: 'Savings that act on the same tokens, so together they save less than the sum of each alone.' },
    { term: 'cost waterfall', definition: 'A breakdown that adds techniques one after another and shows what each saved on what was left.' },
    { term: 'cost per correct answer', definition: 'Total cost divided by the number of correct answers: it rises when a cheaper setup gets more answers wrong.' },
  ],
  checked: [
    { subject: 'Batch APIs: 50% of standard prices for asynchronous batch requests (Claude Message Batches and OpenAI Batch); used here as the batch discount', version: 'platform.claude.com/docs/en/build-with-claude/batch-processing; OpenAI Batch guide', date: '2026-12-21', source: 'platform.claude.com/docs/en/build-with-claude/batch-processing.md; developers.openai.com Batch guide (stored copy)' },
    { subject: 'Claude prompt caching pricing: cache reads billed at a fraction of the base input price, cache writes above it, with a 5-minute default lifetime refreshed on use; the simulation uses its own illustrative 10% read price and ignores the write premium', version: 'platform.claude.com/docs/en/about-claude/pricing', date: '2026-12-21', source: 'platform.claude.com/docs/en/about-claude/pricing.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Savings overlap, so measure the techniques together, and count only the answers that are still right.' },
      { type: 'p', text: 'A shop offers 20% off for members and 30% off on Tuesdays. Together that is not 50% off: the second discount applies to what is left after the first, so you pay 0.8 \u00d7 0.7 = 56% of the price, a 44% saving.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Module 16 measured [Cost per Request](#/lesson/cost-per-request). This module added techniques that each cut it: routing, semantic caching, budgets, batching, context management. Cost optimization is how you combine them: start from a [[cost baseline]], add one change at a time, and keep each only if it lowers [[cost per correct answer]].' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation: one day of Acme traffic, 10,000 chats (4,545 FAQ, 2,522 order, 1,979 policy and 954 complex questions) plus 1,500 nightly ticket summaries, all on the large model at the module\u2019s illustrative prices. Six techniques, each with a stated assumption:' },
      { type: 'table', head: ['Technique', 'Assumption in the simulation'], rows: [
        ['Shorter prompt', 'System prompt cut from 505 to 300 tokens; 2 pages instead of 3 (65% of page tokens) for policy and complex questions, which makes them slightly harder'],
        ['Shorter answers', '"At most 3 sentences" for FAQ and order answers: 75% of the output tokens'],
        ['Prompt caching', 'The shared system prompt is a cache hit if it was sent in the last 5 minutes; cached tokens billed at 10% (illustrative)'],
        ['Semantic cache', '80% of FAQ questions answered from the cache, 1.2% of hits wrong (from the Semantic Caching lesson)'],
        ['Routing', 'The routing lesson\u2019s learned router, at a cautious threshold of 0.15'],
        ['Batch API', 'The 1,500 summaries at half price (both batch APIs document 50%)'],
      ] },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Savings do not add up.** Planning with the sum promised 76.2%; the real combined saving was 48.8%.',
        '**Cheaper can be worse.** A technique that saves money by getting answers wrong costs more in refunds, escalations and trust.',
        '**Credit depends on order.** The last technique added always looks smaller than it did alone.',
        '**Traffic drifts.** A saving measured in March is a guess by June.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'Six techniques save, alone, 18.2%, 18.1%, 13.6%, 12.0%, 11.5% and 2.8% of the day\u2019s bill (76.2% in total). What do they save together?', checkId: 'together', options: [
        { text: 'About 49%', correct: true, explain: 'They overlap: each one acts on what the others left.' },
        { text: 'About 76%, the sum', explain: 'That counts the same tokens several times.' },
        { text: 'About 18%, the best single one', explain: 'They do combine; just not by adding.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: 'Each technique alone, against the baseline of $25.07 a day and 92.79% correct.', head: ['Technique', 'Saving alone', 'Accuracy'], rows: [
        ['Shorter prompt', '18.2%', '92.64%'],
        ['Prompt caching', '18.1%', '92.79%'],
        ['Semantic cache', '13.6%', '92.37%'],
        ['Routing (threshold 0.15)', '12.0%', '90.49%'],
        ['Batch API for summaries', '11.5%', '92.79%'],
        ['Shorter answers', '2.8%', '92.79%'],
      ] },
      { type: 'worked', title: 'The [[cost waterfall]]: added one after another', checkId: 'waterfall', steps: [
        { text: 'Baseline', value: '$25.07' },
        { text: '+ Batch API for summaries (\u2212$2.89)', value: '$22.18' },
        { text: '+ Shorter prompt (\u2212$4.40)', value: '$17.78' },
        { text: '+ Shorter answers (\u2212$0.71)', value: '$17.07' },
        { text: '+ Prompt caching (\u2212$2.70)', value: '$14.38' },
        { text: '+ Semantic cache (\u2212$1.32)', value: '$13.06' },
        { text: '+ Routing (\u2212$0.22)', value: '$12.84' },
      ], result: 'Together: 48.8% cheaper, accuracy 91.83% (from 92.79%), cost per correct answer $0.00122 (from $0.00235).' },
      { type: 'p', text: '**Why they overlap.** Prompt caching saved $2.70 here against $4.54 alone, because the shorter prompt had already shrunk the part it caches. The semantic cache removed most FAQ questions, which were the easy ones the router would have sent to the small model, so routing saved $0.22 in last place against $3.00 alone. These are [[overlapping savings]].' },
      { type: 'p', text: '**Order changes the credit, not the total.** Added first, routing saved 12.0% of the bill and the semantic cache, added last, 1.5%; in the order above they got 0.9% and 5.3%. The final bill was $12.84 both ways. When a team asks "what did routing save us?", the honest answer is the drop when you switch only routing off from the full setup.' },
      { type: 'p', text: '**Measure quality with cost.** The routing lesson\u2019s default threshold of 0.5 saved 41.7% on its own, the biggest single saving, but accuracy fell to 82.39%. By cost per correct answer it even beat cautious routing alone ($0.00154 against $0.00212), which is why the rule needs a floor on accuracy too: a drop of 10 points means about one more customer in ten gets a wrong answer, a cost the bill does not show. The full set of cautious techniques beat both, at $0.00122 and 91.83%. Every technique here changed accuracy a little: the shorter prompt made hard questions harder, the cache served some wrong answers, the router sent some hard questions to the small model.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Start with what changes no answers: batch the offline work, cache shared prefixes, cut prompt text nobody needs. Then try the ones that can change answers (routing, semantic caching, shorter context) behind an evaluation set and an A/B test, one at a time. Put cost per request and accuracy on the same dashboard, alert when either moves, and re-measure every few weeks, because prices, traffic and models change.' },
    ],
    visual: [
      { type: 'p', text: 'The waterfall step by step, with accuracy at each step. Change the order to see the credit move between techniques while the total stays the same.' },
      { type: 'viz', id: 'cost-optimization' },
    ],
    code: [
      { type: 'p', text: '`ai.costDay(techniques, { routerThreshold })` runs the day with any set of techniques switched on; `ai.standaloneSavings()` and `ai.costWaterfall(order)` give the tables above. `ai.production.assumptions` lists every assumption so you can change it.' },
      { type: 'playground', examples: [
        { id: 'co-alone', title: 'Alone', description: 'Each technique against the baseline.', code: `for (const r of ai.standaloneSavings()) console.log(r.technique.padEnd(12), (r.saving * 100).toFixed(1) + '% saved', '| accuracy', (r.accuracy * 100).toFixed(2) + '%');
const all = ai.costDay(['trim', 'concise', 'promptCache', 'semantic', 'routing', 'batch']);
console.log('all six together: $' + all.cost.toFixed(2), '| accuracy', (all.accuracy * 100).toFixed(2) + '%');
` },
        { id: 'co-order', title: 'Order', description: 'Same total, different credit.', code: `for (const order of [['batch', 'trim', 'concise', 'promptCache', 'semantic', 'routing'], ['routing', 'batch', 'trim', 'concise', 'promptCache', 'semantic']]) {
  const w = ai.costWaterfall(order);
  console.log(w.steps.slice(1).map((s) => s.technique + ' ' + (s.stepShare * 100).toFixed(1) + '%').join(', '), '| final $' + w.final.cost.toFixed(2));
}
` },
        { id: 'co-threshold', title: 'Cheaper or better?', description: 'Cost per correct answer as the router gets bolder.', code: `for (const t of [0.15, 0.3, 0.5]) {
  const r = ai.costDay(['routing'], { routerThreshold: t });
  console.log('threshold', t, '| $' + r.cost.toFixed(2), '| accuracy', (r.accuracy * 100).toFixed(2) + '%', '| per correct $' + r.costPerCorrect.toFixed(5));
}
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'Keep a change only if cost per correct answer falls (illustrative)', code: `async function tryChange(name, config, evalSet) {
  const before = await run(config, evalSet);
  const after = await run({ ...config, [name]: true }, evalSet);
  const perCorrect = (r) => r.cost / r.correct;
  const keep = perCorrect(after) < perCorrect(before) && after.accuracy >= before.accuracy - 0.01;
  log({ name, before, after, keep });
  return keep ? { ...config, [name]: true } : config;
}`, notes: [{ line: 2, text: 'Measure on the same requests, with the other techniques already on.' }, { line: 5, text: 'A floor on accuracy as well as a cheaper cost per correct answer.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Technique', 'Changes answers?', 'Typical risk'], rows: [
        ['Batch API for offline work', 'No', 'Results within hours, not seconds'],
        ['Prompt caching', 'No', 'Saves only while the prefix stays identical'],
        ['Shorter prompt', 'A little', 'Rules or pages the model needed are cut'],
        ['Shorter answers', 'A little', 'Answers that needed more detail'],
        ['Semantic cache', 'Yes', 'Wrong or stale cached answers'],
        ['Routing', 'Yes', 'Hard questions sent to the small model'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Adding up standalone savings.** Measure the combination.',
        '**Optimizing cost without measuring accuracy.** Use cost per correct answer.',
        '**Crediting the technique added first** with everything; switch each off from the full setup to see what it does now.',
        '**Optimizing the wrong part.** Look at where the bill goes (input, output, which requests) before choosing.',
        '**Measuring once.** Prices, models and traffic drift; schedule the re-measure.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Start from a measured baseline: $25.07 a day and 92.79% correct here.',
        'Six techniques summed to 76.2% alone but saved 48.8% together, because savings overlap.',
        'Order changes each technique\u2019s credit (routing 12.0% first, 0.9% last), not the final bill.',
        'Judge by cost per correct answer: $0.00235 \u2192 $0.00122, while bold routing alone gave $0.00154 at 82.39%.',
        'Do the safe techniques first, test the ones that change answers, and re-measure regularly.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'co-easy-combine',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Two discounts',
      task: 'One technique saves 20% of the bill and a second saves 30% of whatever is left. What percentage is saved in total?',
      expected: 'Percent.',
      answer: 44,
      tolerance: 1e-9,
      verify: () => Math.round((1 - 0.8 * 0.7) * 1000) / 10,
      hints: ['You pay 0.8 × 0.7 of the bill.'],
      solution: { explanation: '**44%**, not 50%. Savings that act on the same bill multiply.' },
    },
    {
      id: 'co-easy-percorrect',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Cost per correct answer',
      task: 'The baseline day costs $25.07 and gets 10,671 answers right. What is the cost per correct answer, in dollars? (Five decimals.)',
      expected: 'Dollars.',
      answer: 0.00235,
      tolerance: 0.000005,
      verify: () => Math.round(costDay([]).costPerCorrect * 1e5) / 1e5,
      hints: ['25.07 ÷ 10,671.'],
      solution: { explanation: '**$0.00235.** Lower it by spending less or by getting more right; a change that does the first by undoing the second can make it worse.' },
    },
    {
      id: 'co-medium-gap',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How much did the sum overpromise?',
      task: 'The standalone savings add up to 76.2%, but together the techniques saved 48.8%. By how many percentage points did the sum overpromise?',
      expected: 'Percentage points.',
      answer: 27.4,
      tolerance: 0.15,
      verify: () => Math.round((pct(standalone().reduce((s, r) => s + r.saving, 0)) - pct(waterfall(ORDER).total)) * 10) / 10,
      hints: ['76.2 − 48.8.'],
      solution: { explanation: '**27.4 points**: more than a quarter of the bill that a plan built on the sum would have counted as saved.' },
    },
    {
      id: 'co-medium-safe',
      type: 'design',
      difficulty: 'medium',
      title: 'What first?',
      task: 'You may ship one technique this week without an A/B test. It must not change any answer. Which saves the most of those?',
      expected: 'One option.',
      options: [
        { text: 'Prompt caching of the shared prefix', correct: true, why: '18.1% alone, accuracy unchanged.' },
        { text: 'Shorter prompt', why: 'Saves 18.2%, but accuracy moved (92.79% to 92.64%).' },
        { text: 'Routing', why: 'Changes which model answers.' },
      ],
      verify: () => { const a = standalone().filter((r) => r.accuracy === costDay([]).accuracy).sort((x, y) => y.saving - x.saving)[0]; return a.technique === 'promptCache' ? 'Prompt caching of the shared prefix' : a.technique; },
      hints: ['Look at the accuracy column.'],
      solution: { explanation: '**Prompt caching.** Batch (11.5%) and shorter answers (2.8%) also left accuracy unchanged here; together with caching they are the safe first step.' },
    },
    {
      id: 'co-hard-threshold',
      type: 'predict',
      difficulty: 'hard',
      title: 'The bolder router',
      task: 'Routing at threshold 0.5 saves 41.7% alone with accuracy 82.39%. The full set of cautious techniques costs $12.84 at 91.83%. Which has the lower cost per correct answer?',
      expected: 'One option.',
      options: [
        { text: 'The full cautious set', correct: true, why: '$0.00122 against $0.00154 per correct answer.' },
        { text: 'Bold routing alone', why: 'It is cheaper per request but gets far more wrong.' },
        { text: 'They are the same', why: 'Compute cost ÷ correct for each.' },
      ],
      verify: () => (waterfall(ORDER).final.costPerCorrect < costDay(['routing'], { routerThreshold: 0.5 }).costPerCorrect ? 'The full cautious set' : 'Bold routing alone'),
      hints: ['Cost ÷ (accuracy × 11,500 requests).'],
      solution: { explanation: '**The full cautious set.** Bold routing\u2019s wrong answers are a cost the bill does not show.' },
    },
    {
      id: 'co-build-waterfall',
      type: 'build',
      difficulty: 'hard',
      title: 'Build the waterfall',
      task: 'Write `waterfallSteps(order, costOf)`: costOf(list) returns the day\u2019s cost with those techniques on (costOf([]) is the baseline). Return one `{ technique, saving }` per technique in order, where saving is the cost before adding it minus the cost after, with all earlier ones still on.',
      expected: 'With costs [] 100, [a] 80, [a,b] 56 → [{a,20},{b,24}].',
      starter: `function waterfallSteps(order, costOf) {
  const base = costOf([]);
  return order.map((t) => ({ technique: t, saving: base - costOf([t]) }));
}
`,
      checkCode: `const table = { '': 100, a: 80, b: 70, 'a,b': 56, 'b,a': 56 };
const costOf = (list) => table[list.join(',')];
ai.checkEqual('a then b', waterfallSteps(['a', 'b'], costOf), [{ technique: 'a', saving: 20 }, { technique: 'b', saving: 24 }]);
ai.checkEqual('b then a', waterfallSteps(['b', 'a'], costOf), [{ technique: 'b', saving: 30 }, { technique: 'a', saving: 14 }]);
const total = (steps) => steps.reduce((s, x) => s + x.saving, 0);
ai.checkEqual('same total', total(waterfallSteps(['a', 'b'], costOf)), total(waterfallSteps(['b', 'a'], costOf)));`,
      hints: ['Keep a list of what is on so far, and the previous cost.', 'Each step: on.push(t); now = costOf(on).'],
      solution: {
        code: `function waterfallSteps(order, costOf) {
  const on = [];
  let prev = costOf([]);
  return order.map((t) => {
    on.push(t);
    const now = costOf([...on]);
    const step = { technique: t, saving: prev - now };
    prev = now;
    return step;
  });
}
`,
        explanation: 'The starter measured each technique alone, so its savings sum to more than the real total. The waterfall\u2019s steps always sum to the true combined saving; only the split between techniques depends on the order.',
      },
    },
    {
      id: 'co-fix-metric',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The wrong winner',
      task: '`pickCheapest(options)` picks the configuration with the lowest cost, so it picks a setup that gets many answers wrong. Fix it to pick the lowest cost per correct answer (cost ÷ correct), ignoring options whose accuracy is more than 2 points below the best accuracy among the options.',
      expected: 'Options are { name, cost, correct, accuracy } with accuracy in percent.',
      starter: `function pickCheapest(options) {
  return [...options].sort((a, b) => a.cost - b.cost)[0].name;
}
`,
      checkCode: `const opts = [
  { name: 'baseline', cost: 25.07, correct: 10671, accuracy: 92.79 },
  { name: 'bold routing', cost: 14.62, correct: 9475, accuracy: 82.39 },
  { name: 'cautious set', cost: 12.84, correct: 10560, accuracy: 91.83 },
  { name: 'cheap and wrong', cost: 5, correct: 6000, accuracy: 52 },
];
ai.checkEqual('cautious set', pickCheapest(opts), 'cautious set');
ai.checkEqual('floor applies', pickCheapest([{ name: 'a', cost: 10, correct: 900, accuracy: 90 }, { name: 'b', cost: 5, correct: 870, accuracy: 87 }]), 'a');
ai.checkEqual('per correct', pickCheapest([{ name: 'a', cost: 10, correct: 900, accuracy: 90 }, { name: 'b', cost: 9, correct: 890, accuracy: 89 }]), 'b');`,
      hints: ['First find the best accuracy.', 'Filter, then sort by cost / correct.'],
      solution: {
        code: `function pickCheapest(options) {
  const best = Math.max(...options.map((o) => o.accuracy));
  return options
    .filter((o) => o.accuracy >= best - 2)
    .sort((a, b) => a.cost / a.correct - b.cost / b.correct)[0].name;
}
`,
        explanation: 'Cost per correct answer catches setups that are cheap because they are wrong, and the floor stops a much worse setup from winning on a small price difference.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why did six techniques that save 76.2% alone save only 48.8% together?',
      options: [
        { text: 'They act on the same tokens, so each saves less on what the others left', correct: true, explain: 'Overlapping savings multiply rather than add.' },
        { text: 'Some techniques cancel each other out', explain: 'Each still saved something; they overlap.' },
        { text: 'Measurement noise', explain: 'The simulation is seeded; the gap is structural.' },
      ],
    },
    {
      question: 'Routing saved 12.0% when added first and 0.9% when added last. What does that show?',
      options: [
        { text: 'Credit depends on order: the semantic cache had already removed the easy questions', correct: true, explain: 'The final bill is the same either way.' },
        { text: 'Routing stops working after caching', explain: 'It still routes; there is less left to save.' },
        { text: 'The router is unreliable', explain: 'The router was the same both times.' },
      ],
    },
    {
      question: 'Which number decides whether a cheaper setup is better?',
      options: [
        { text: 'Cost per correct answer (with a floor on accuracy)', correct: true, explain: 'Cheaper and wrong is not better.' },
        { text: 'Cost per request', explain: 'It ignores wrong answers.' },
        { text: 'Tokens saved', explain: 'Tokens are a means, not the goal.' },
      ],
    },
    {
      question: 'Which techniques changed no answers in the simulation?',
      options: [
        { text: 'Batch API, prompt caching and shorter answers', correct: true, explain: 'Their accuracy stayed at 92.79%: the safe first step.' },
        { text: 'Routing and semantic caching', explain: 'Both changed answers.' },
        { text: 'All of them', explain: 'Shorter prompts, the cache and routing all moved accuracy.' },
      ],
    },
  ],

  checks: [
    { id: 'baseline', compute: () => { const b = costDay([]); return [usd(b.cost), pct2(b.accuracy), b.correct, Math.round(b.costPerCorrect * 1e5) / 1e5]; }, expected: [25.07, 92.79, 10671, 0.00235] },
    { id: 'alone', compute: () => { const a = alone(); return ['trim', 'promptCache', 'semantic', 'routing', 'batch', 'concise'].map((k) => [pct(a[k].saving), pct2(a[k].accuracy)]); }, expected: [[18.2, 92.64], [18.1, 92.79], [13.6, 92.37], [12, 90.49], [11.5, 92.79], [2.8, 92.79]] },
    { id: 'sum', compute: () => pct(standalone().reduce((s, r) => s + r.saving, 0)), expected: 76.2 },
    { id: 'together', compute: () => pct(waterfall(ORDER).total), expected: 48.8 },
    { id: 'waterfall', compute: () => { const w = waterfall(ORDER); return [w.steps.map((s) => usd(s.cost)), w.steps.slice(1).map((s) => usd(s.stepSaving)), pct2(w.final.accuracy), Math.round(w.final.costPerCorrect * 1e5) / 1e5]; }, expected: [[25.07, 22.18, 17.78, 17.07, 14.38, 13.06, 12.84], [2.89, 4.4, 0.71, 2.7, 1.32, 0.22], 91.83, 0.00122] },
    { id: 'overlap', compute: () => [usd(25.065195 - costDay(['promptCache']).cost), usd(25.065195 - costDay(['routing']).cost)], expected: [4.54, 3] },
    { id: 'order', compute: () => { const a = waterfall(ORDER).steps; const b = waterfall(['routing', 'batch', 'trim', 'concise', 'promptCache', 'semantic']).steps; const share = (s, k) => pct(s.find((x) => x.technique === k).stepShare); return [share(a, 'routing'), share(a, 'semantic'), share(b, 'routing'), share(b, 'semantic'), usd(b.at(-1).cost)]; }, expected: [0.9, 5.3, 12, 1.5, 12.84] },
    { id: 'bold', compute: () => { const r = costDay(['routing'], { routerThreshold: 0.5 }); const c = costDay(['routing']); return [pct(1 - r.cost / costDay([]).cost), pct2(r.accuracy), Math.round(r.costPerCorrect * 1e5) / 1e5, r.correct, Math.round(c.costPerCorrect * 1e5) / 1e5, Math.round(pct2(costDay([]).accuracy) - pct2(r.accuracy))]; }, expected: [41.7, 82.39, 0.00154, 9475, 0.00212, 10] },
    { id: 'system-tokens', compute: () => SYSTEM_TOKENS, expected: 505 },
    { id: 'traffic', compute: () => { const d = optimizationDay(); const k = (x) => d.filter((r) => r.kind === x).length; return [d.length, k('faq'), k('order'), k('policy'), k('complex'), k('summary')]; }, expected: [11500, 4545, 2522, 1979, 954, 1500] },
    { id: 'assumptions', compute: () => [ASSUMPTIONS.trimmedSystemTokens, ASSUMPTIONS.trimmedPageShare, ASSUMPTIONS.conciseOutputShare, ASSUMPTIONS.cachedInputShare, ASSUMPTIONS.semanticHitRate, ASSUMPTIONS.semanticWrongShare, ASSUMPTIONS.batchDiscount, ASSUMPTIONS.cacheTtlSeconds / 60, ROUTER_THRESHOLD, Object.keys(TECHNIQUES).length], expected: [300, 0.65, 0.75, 0.1, 0.8, 0.012, 0.5, 5, 0.15, 6] },
  ],
};
