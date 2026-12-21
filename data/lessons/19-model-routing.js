// Lesson #108 — Model Routing.

import { routingExperiment, strategyTable, thresholdSweep, runStrategy, calibrateThreshold, ruleRoute, checkFlags } from '../../engine/production/routing.js';
import { callCost, isCorrect } from '../../engine/production/models.js';

const pct = (x) => Math.round(x * 1000) / 10;
const c3 = (x) => Math.round(x * 1000) / 1000;
const byStrategy = () => Object.fromEntries(strategyTable().map((r) => [r.strategy, r]));
const sweepAt = (t) => thresholdSweep([t])[0];

export default {
  id: 'model-routing',
  topic: 108,
  title: 'Model Routing',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'A small model costs a fraction of a large one and answers easy questions almost as well. A router decides, request by request, which model answers. This lesson trains a real (small) router on simulated Acme support traffic and compares it with a keyword rule, a cascade that asks the large model only when a check doubts the small model\u2019s answer, and a perfect router that shows the ceiling. The router\u2019s threshold is a dial between cost and accuracy, and it must be set on your own traffic.',
  objectives: [
    'Explain why routing saves money only when cheap requests can be recognised before the call.',
    'Compare a keyword rule, a learned router and a cascade on accuracy, cost and latency.',
    'Choose and calibrate a router threshold for a target share of large-model calls, and say what must be re-measured.',
  ],
  prerequisites: ['token-pricing', 'golden-datasets'],
  related: ['cost-per-request', 'distillation', 'model-fallbacks', 'cost-optimization', 'open-vs-closed-models'],
  keyTerms: [
    { term: 'model routing', definition: 'Choosing, for each request, which model answers it, usually a cheaper one for easy requests and a stronger one for hard ones.' },
    { term: 'router', definition: 'The code or small model that makes the routing decision from what is known before the call: the text, its length, the user, the task.' },
    { term: 'cascade', definition: 'Ask the cheap model first, check its answer, and ask the stronger model only when the check fails. Escalated requests pay for both calls.' },
    { term: 'routing threshold', definition: 'The router\u2019s score above which a request goes to the stronger model. Lower thresholds send more requests to it.' },
    { term: 'calibration', definition: 'Choosing the threshold from a sample of your own traffic so that a target share of requests goes to the stronger model.' },
  ],
  checked: [
    { subject: 'RouteLLM paper: routers between a strong and a weak model trained on preference data', version: 'arXiv 2406.18665 v4 (23 Feb 2025)', date: '2026-12-21', source: 'arxiv.org/abs/2406.18665 (stored copy; arXiv refused direct requests from this session)' },
    { subject: 'RouteLLM README: cost threshold, threshold calibration for a strong-model share', version: 'main branch', date: '2026-12-21', source: 'github.com/lm-sys/RouteLLM README.md' },
    { subject: 'FrugalGPT: prompt adaptation, LLM approximation, LLM cascade', version: 'arXiv 2305.05176 v1 (9 May 2023)', date: '2026-12-21', source: 'arxiv.org/abs/2305.05176 (stored copy)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Simple FAQ → small, cheap model; complex analysis → large model.' },
      { type: 'p', text: 'A clinic\u2019s front desk does the same: a receptionist answers "what time do you open?", and only questions about symptoms go to a doctor. The trick is deciding at the desk, in a second, which questions are which.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[model routing]] sends each request to one of several models. In this module the course uses two illustrative models: a **small** one at $0.10 / $0.40 per million input / output tokens and a **large** one at $1 / $4 (the course\u2019s usual illustrative prices). Real prices differ; the ratio, about ten to one, is typical of the gap between tiers.' },
      { type: 'worked', title: 'One FAQ request, 600 tokens in, 100 out', checkId: 'one-request', steps: [
        { text: 'Large model: 600 × $1 + 100 × $4, per million', value: '$0.001' },
        { text: 'Small model: 600 × $0.10 + 100 × $0.40, per million', value: '$0.0001' },
      ], result: 'Ten times cheaper, if the small model gets it right. Everything in this lesson is about knowing when it will.' },
      { type: 'p', text: 'A [[router]] decides before any model is called, so it can only use what is known then: the text, how many tokens the prompt has (retrieved pages make it long), which feature of the app sent it. A [[cascade]] decides after: it lets the small model answer, then checks the answer and escalates if the check fails.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The traffic is simulated: 1,500 Acme support requests of four kinds (short FAQs, order lookups, policy questions with retrieved pages, troubleshooting and comparisons). Each has a hidden difficulty that decides how likely each model is to answer correctly. On the 500 test requests the small model is right 72.4% of the time and the large one 92.0%.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Most traffic is easy.** In the test set, 206 of 230 FAQs are answered correctly by the small model, but only 13 of 49 troubleshooting requests.',
        '**Paying large-model prices for "what are your store hours?" is waste.** Always using the large model costs $1.898 per 1,000 requests here; always small costs $0.190.',
        '**But always small loses 19.6 points of accuracy.** Routing tries to keep the large model\u2019s accuracy at something closer to the small model\u2019s price.',
        '**Speed.** The small model answers faster too: p95 latency 2,808 ms against 8,304 ms for the large one (simulated).',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'A perfect router knows, for each request, whether the small model would get it right, and sends only the others to the large model. Compared with always using the large model, what happens?', checkId: 'oracle', options: [
        { text: 'Same accuracy for about 38% of the cost', correct: true, explain: 'The large model is needed for only 19.6% of requests (the ones the small model gets wrong and the large one gets right): 92.0% accuracy at $0.719 per 1,000 instead of $1.898.' },
        { text: 'Lower accuracy, because the small model makes mistakes', explain: 'A perfect router sends every request the small model would get wrong to the large model.' },
        { text: 'Higher accuracy than the large model', explain: 'In this simulation the small model never gets right a request the large model gets wrong, so the ceiling is the large model\u2019s 92.0%.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**A keyword rule.** Send anything that looks like troubleshooting or a comparison ("compare", "why", "explain", "error", an error code) or is long to the large model. It sends 13.4% of requests there and reaches 79.2% accuracy at $0.664 per 1,000. It misses hard policy questions that use no trigger word.' },
      { type: 'p', text: '**A learned router.** A logistic regression trained on the 1,000 training requests, each labelled "the small model got it wrong". Its six features are things known before the call: word count, sentence count, trigger words, policy words, an order number, and the prompt size in thousands of tokens. Its output is a score from 0 to 1, an estimate of the chance the small model fails. Training is real (gradient descent, fixed steps); the labels come from the simulation. The prompt size gets the largest weight: requests with retrieved pages are the hard ones.' },
      { type: 'table', caption: '500 held-out requests, simulated quality, illustrative prices.', head: ['Strategy', 'Accuracy', 'Cost per 1,000', 'To large model', 'p95 latency'], rows: [
        ['Always small', '72.4%', '$0.190', '0%', '2,808 ms'],
        ['Always large', '92.0%', '$1.898', '100%', '8,304 ms'],
        ['Keyword rule', '79.2%', '$0.664', '13.4%', '8,304 ms'],
        ['Learned router, threshold 0.5', '80.4%', '$0.854', '16.8%', '8,304 ms'],
        ['Cascade (check, then escalate)', '88.4%', '$0.931', '28.6%', '9,312 ms'],
        ['Perfect router', '92.0%', '$0.719', '19.6%', '6,882 ms'],
      ] },
      { type: 'p', text: '**The threshold is a dial.** With a [[routing threshold]] of 0.5 the learned router sends 16.8% to the large model; at 0.2 it sends 44.4%, reaching 88.2% accuracy at $1.401. There is no free lunch between the perfect router and real ones: the router sees text, not the answer.' },
      { type: 'table', caption: 'The learned router\u2019s threshold on the test set.', head: ['Threshold', 'Accuracy', 'Cost per 1,000', 'To large'], rows: [
        ['0.2', '88.2%', '$1.401', '44.4%'],
        ['0.3', '84.4%', '$1.200', '29.0%'],
        ['0.5', '80.4%', '$0.854', '16.8%'],
        ['0.7', '76.4%', '$0.464', '6.2%'],
      ] },
      { type: 'p', text: '**The cascade.** Every request goes to the small model; a check (simulated: it flags 80% of wrong answers and 10% of right ones) decides whether to ask the large model too. On the test set it flagged 113 of the 138 wrong small-model answers and 30 right ones, so 143 requests paid for two calls. It is the most accurate practical option here, and the slowest at p95 (9,312 ms), because escalated requests wait for both models. In practice the check can be a validator (does the JSON parse, does it cite a source), a confidence score, or another model, and its quality decides the cascade\u2019s.' },
      { type: 'p', text: '**[[calibration]].** RouteLLM\u2019s README recommends calibrating "thresholds using a sample of your incoming queries" for the share of calls you want on the strong model. Done on the training requests for a 30% share, the threshold is 0.252, and on the test requests it sends 29% to the large model.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Published routers are trained on much larger preference data: RouteLLM reports reducing costs "by over 2 times in certain cases" without losing quality, and FrugalGPT\u2019s cascade matched its best single model "with up to 98% cost reduction" on its benchmarks. Those numbers come from their datasets and model pairs; yours depend on your traffic, and only an evaluation on your own requests tells you. Model prices and quality change too, so a router tuned this month may be wrong next quarter.' },
    ],
    visual: [
      { type: 'p', text: 'Step through the first test requests with each strategy, then see the totals. Move the threshold and watch the share sent to the large model.' },
      { type: 'viz', id: 'model-routing' },
    ],
    code: [
      { type: 'p', text: '`ai.routingExperiment()` returns the trained router and every strategy\u2019s result; `ai.runRouting(requests, strategy, { router, threshold })`, `ai.routerThresholds([…])`, `ai.calibrateThreshold(requests, router, share)` and `ai.answerWith(request, model)` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'rt-compare', title: 'Strategies', description: 'Accuracy and cost of each strategy on the test set.', code: `const e = ai.routingExperiment();
for (const k of ['small', 'large', 'rule', 'learned', 'cascade', 'oracle']) {
  const r = e[k];
  console.log(k.padEnd(8), (r.accuracy * 100).toFixed(1) + '%', '$' + r.costPer1k.toFixed(3), 'per 1,000', (r.largeShare * 100).toFixed(1) + '% large');
}
` },
        { id: 'rt-scores', title: 'Router scores', description: 'What the router thinks of a few requests.', code: `const { router, test } = ai.routingExperiment();
for (const r of test.slice(0, 8)) console.log(router.score(r).toFixed(2), r.kind.padEnd(7), r.text);
console.log(router.weights);
` },
        { id: 'rt-calibrate', title: 'Calibrate', description: 'Thresholds for different shares on the large model.', code: `const { router, train, test } = ai.routingExperiment();
for (const share of [0.1, 0.2, 0.3, 0.5]) {
  const t = ai.calibrateThreshold(train, router, share);
  const r = ai.runRouting(test, 'learned', { router, threshold: t });
  console.log('target', share, 'threshold', t.toFixed(3), 'test share', r.largeShare.toFixed(2), 'accuracy', r.accuracy.toFixed(3));
}
` },
      ] },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only (RouteLLM README, main branch, read 2026-12-21; model names left out)', code: `# python -m routellm.calibrate_threshold --routers mf --strong-model-pct 0.5 --config config.example.yaml
# For 50.0% strong model calls for mf, threshold = 0.11593

response = client.chat.completions.create(
  # This tells RouteLLM to use the MF router with a cost threshold of 0.11593
  model="router-mf-0.11593",
  messages=[
    {"role": "user", "content": "Hello!"}
  ]
)`, notes: [{ line: 1, text: 'Calibration picks the threshold for a target share of strong-model calls from a dataset; the README recommends using one that resembles your own queries.' }, { line: 6, text: 'The router and threshold travel in the model field; the client is RouteLLM\u2019s Controller, created with the strong and weak models (left out here).' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Approach', 'Gain', 'Cost'], rows: [
        ['Keyword rule', 'Simple, explainable, no training data', 'Misses hard requests without trigger words'],
        ['Learned router', 'A dial (threshold) and better recall', 'Needs labelled examples; drifts with traffic'],
        ['Cascade', 'Uses the actual answer, so most accurate', 'Escalations pay twice and wait twice'],
        ['Route by feature (one model per product area)', 'No per-request decision at all', 'Coarse: easy and hard requests share a feature'],
        ['No routing', 'One model to test and monitor', 'Pays the large price for every request'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Judging a router by cost alone.** Always-small is the cheapest router; measure accuracy on held-out traffic every time.',
        '**Calibrating on someone else\u2019s data.** The share of hard requests is a property of your traffic.',
        '**Forgetting escalation cost in a cascade.** Two calls and two latencies for every escalated request.',
        '**Routing on something the user controls** (a "simple question" checkbox) when it changes what they pay for or what they are allowed.',
        '**Never re-checking.** New features, new prompts and new model versions move the threshold.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'The small model costs a tenth as much here and is right on most easy requests; routing captures that only if easy requests can be recognised before the call.',
        'The perfect router shows the ceiling: 92.0% accuracy at 38% of the cost. Real routers trade accuracy for cost along a curve.',
        'A learned router\u2019s threshold is the dial; calibrate it on a sample of your own traffic.',
        'A cascade uses the answer itself and was the most accurate practical option (88.4%), at double cost and latency for escalated requests.',
        'Re-measure when traffic, prompts or models change.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'rt-easy-cost',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Ten times cheaper',
      task: 'A request has 600 input and 100 output tokens. How many dollars does the small model save on it, compared with the large one (prices $0.10 / $0.40 and $1 / $4 per million)?',
      expected: 'Dollars.',
      answer: 0.0009,
      tolerance: 1e-9,
      verify: () => callCost('large', 600, 100) - callCost('small', 600, 100),
      hints: ['Compute each cost: tokens × price ÷ 1,000,000.'],
      solution: { explanation: '$0.001 − $0.0001 = **$0.0009** per request, about $900 per million requests.' },
    },
    {
      id: 'rt-easy-rule',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where does the rule send it?',
      task: 'The keyword rule sends a request to the large model if it contains words like "compare", "why", "explain" or an error code, or is over 140 characters. Where does "Does the warranty cover a frame crack after a crash?" go?',
      expected: 'One option.',
      options: [
        { text: 'The small model', correct: true, why: 'No trigger word, 52 characters. A hard policy question slips through: that is the rule\u2019s weakness.' },
        { text: 'The large model', why: 'Nothing in it matches the rule.' },
      ],
      verify: () => (ruleRoute({ text: 'Does the warranty cover a frame crack after a crash?', inputTokens: 2000 }) === 'small' ? 'The small model' : 'The large model'),
      hints: ['Check the words and the length.'],
      solution: { explanation: 'The **small model**. Keyword rules route on how a question is phrased, not on what answering it takes.' },
    },
    {
      id: 'rt-medium-share',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The cascade\u2019s second calls',
      task: 'In the test set the small model got 138 requests wrong; the check flagged 113 of them, and 30 right answers too. How many requests paid for two calls?',
      expected: 'Requests.',
      answer: 143,
      tolerance: 0,
      verify: () => routingExperiment().cascade.escalated,
      hints: ['Every flagged answer is escalated, right or wrong.'],
      solution: { explanation: '113 + 30 = **143** escalations. The 30 false alarms are pure cost; the 25 wrong answers the check missed are pure accuracy loss.' },
    },
    {
      id: 'rt-medium-threshold',
      type: 'design',
      difficulty: 'medium',
      title: 'Pick a threshold',
      task: 'Acme\u2019s product owner says: accuracy must stay within 4 points of always using the large model (92.0%), as cheaply as possible. Which learned-router threshold from the sweep fits?',
      expected: 'One option.',
      options: [
        { text: '0.2: 88.2% at $1.401 per 1,000', correct: true, why: '3.8 points below 92.0%, the cheapest that meets the rule.' },
        { text: '0.3: 84.4% at $1.200', why: '7.6 points below.' },
        { text: '0.5: 80.4% at $0.854', why: '11.6 points below.' },
      ],
      verify: () => {
        const large = byStrategy().large.accuracy;
        const ok = [0.2, 0.3, 0.5].map((t) => ({ t, ...sweepAt(t) })).filter((r) => r.accuracy >= large - 0.04);
        return ok.length ? `${ok.at(-1).t}: ${pct(ok.at(-1).accuracy)}% at $${ok.at(-1).costPer1k.toFixed(3)} per 1,000` : 'none';
      },
      hints: ['92.0 − 4 = 88.0.'],
      solution: { explanation: '**0.2**. It saves about a quarter of the cost. Note that the cascade (88.4% at $0.931) beats it on both counts here, if its extra latency is acceptable.' },
    },
    {
      id: 'rt-medium-calibrate',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Calibrated share',
      task: 'The threshold was calibrated on the training requests for 30% large-model calls. What share (in %) of the TEST requests went to the large model with it?',
      expected: 'Percent.',
      answer: 29,
      tolerance: 0.05,
      verify: () => { const e = routingExperiment(); return pct(runStrategy(e.test, 'learned', { router: e.router, threshold: calibrateThreshold(e.train, e.router, 0.3) }).largeShare); },
      hints: ['Calibration fixes the share on the sample it was computed on; new traffic is close but not equal.'],
      solution: { explanation: '**29%**. Close to 30% because the test traffic resembles the training traffic. A new product launch would not.' },
    },
    {
      id: 'rt-build-cascade',
      type: 'build',
      difficulty: 'hard',
      title: 'Cost of a cascade',
      task: 'Write `cascadeCost(requests, flags)` where each request has `small` and `large` (its cost on each model) and `flags[i]` says whether the check flagged request i\u2019s small-model answer. Return the total cost: every request pays its small cost, and flagged ones also pay their large cost.',
      expected: 'Two requests, costs 1/10 and 2/20, the second flagged → 1 + 2 + 20 = 23.',
      starter: `function cascadeCost(requests, flags) {
  return requests.reduce((sum, r, i) => sum + (flags[i] ? r.large : r.small), 0);
}
`,
      checkCode: `ai.checkEqual('one flagged', cascadeCost([{ small: 1, large: 10 }, { small: 2, large: 20 }], [false, true]), 23);
ai.checkEqual('none flagged', cascadeCost([{ small: 1, large: 10 }], [false]), 1);
ai.checkEqual('all flagged', cascadeCost([{ small: 1, large: 10 }, { small: 1, large: 10 }], [true, true]), 22);`,
      hints: ['A flagged request was already answered by the small model before the large one was asked.'],
      solution: {
        code: `function cascadeCost(requests, flags) {
  return requests.reduce((sum, r, i) => sum + r.small + (flags[i] ? r.large : 0), 0);
}
`,
        explanation: 'The starter priced a flagged request as if it had gone straight to the large model. In a cascade every request pays for the small call first.',
      },
    },
    {
      id: 'rt-fix-threshold',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Calibrate the threshold',
      task: '`thresholdFor(scores, share)` should return a threshold such that `score > threshold` is true for `share` of the scores (rounded to whole requests). It sorts the wrong way. Fix it. Use the midpoint between the last score in and the first score out.',
      expected: 'Scores 0.9, 0.1, 0.5, 0.7 with share 0.5 → 0.6 (0.9 and 0.7 are above it).',
      starter: `function thresholdFor(scores, share) {
  const s = [...scores].sort((a, b) => a - b);
  const k = Math.round(share * s.length);
  return (s[k - 1] + s[k]) / 2;
}
`,
      checkCode: `ai.checkClose('half', thresholdFor([0.9, 0.1, 0.5, 0.7], 0.5), 0.6, 1e-12);
ai.checkClose('a quarter', thresholdFor([0.9, 0.1, 0.5, 0.7], 0.25), 0.8, 1e-12);
const t = thresholdFor([0.2, 0.4, 0.6, 0.8, 0.3], 0.4);
ai.checkEqual('two of five above', [0.2, 0.4, 0.6, 0.8, 0.3].filter((x) => x > t).length, 2);`,
      hints: ['The k highest scores must be above the threshold: sort descending.'],
      solution: {
        code: `function thresholdFor(scores, share) {
  const s = [...scores].sort((a, b) => b - a);
  const k = Math.round(share * s.length);
  return (s[k - 1] + s[k]) / 2;
}
`,
        explanation: 'This is what `calibrateThreshold` does (plus the edge cases share 0 and 1). Sorting ascending put the threshold between the LOWEST scores, sending almost everything to the large model.',
      },
    },
  ],

  quiz: [
    {
      question: 'What can a router use to decide, that a cascade cannot avoid paying for?',
      options: [
        { text: 'A router decides before any call; a cascade always pays for the small model\u2019s call first', correct: true, explain: 'The cascade\u2019s advantage is that it sees the actual answer; its price is the first call and the wait.' },
        { text: 'A router sees the answer', explain: 'A router decides before the answer exists.' },
        { text: 'Nothing: they are the same', explain: 'They decide at different times with different information.' },
      ],
    },
    {
      question: 'The learned router at threshold 0.5 reached 80.4%; at 0.2, 88.2%. Why not always use 0.2?',
      options: [
        { text: 'It sends 44.4% of requests to the large model and costs $1.401 per 1,000 instead of $0.854', correct: true, explain: 'The threshold trades cost for accuracy; the right point is a business decision.' },
        { text: 'Low thresholds break the router', explain: 'They just send more to the large model.' },
        { text: '0.2 is less accurate', explain: 'It is more accurate here.' },
      ],
    },
    {
      question: 'Why does the perfect router reach the large model\u2019s accuracy at 38% of its cost?',
      options: [
        { text: 'Only 19.6% of requests need the large model; the rest the small model already gets right', correct: true, explain: 'Routing saves money because most traffic is easy.' },
        { text: 'It uses a cheaper large model', explain: 'Same prices for every strategy.' },
        { text: 'It caches answers', explain: 'Caching is a separate technique (Semantic Caching).' },
      ],
    },
    {
      question: 'You calibrated a threshold for 30% large-model calls last quarter. Since then a new "warranty claim" feature sends long, hard questions. What do you expect?',
      options: [
        { text: 'More requests score above the threshold, so the share and the cost rise; recalibrate and re-evaluate', correct: true, explain: 'The threshold fixes a score, not a share; the share follows the traffic.' },
        { text: 'The share stays at 30%', explain: 'Calibration holds only for traffic like the sample.' },
        { text: 'The router stops working', explain: 'It keeps working; its cost and accuracy move.' },
      ],
    },
  ],

  checks: [
    { id: 'one-request', compute: () => [callCost('large', 600, 100), callCost('small', 600, 100)], expected: [0.001, 0.0001] },
    { id: 'oracle', compute: () => { const s = byStrategy(); return [pct(s.oracle.accuracy), c3(s.oracle.costPer1k), pct(s.oracle.largeShare), Math.round((s.oracle.costPer1k / s.large.costPer1k) * 100)]; }, expected: [92, 0.719, 19.6, 38] },
    { id: 'strategies', compute: () => { const s = byStrategy(); return ['small', 'large', 'rule', 'learned', 'cascade', 'oracle'].map((k) => [pct(s[k].accuracy), c3(s[k].costPer1k), pct(s[k].largeShare), s[k].p95Ms]); }, expected: [[72.4, 0.19, 0, 2808], [92, 1.898, 100, 8304], [79.2, 0.664, 13.4, 8304], [80.4, 0.854, 16.8, 8304], [88.4, 0.931, 28.6, 9312], [92, 0.719, 19.6, 6882]] },
    { id: 'gap', compute: () => { const s = byStrategy(); return Math.round((s.large.accuracy - s.small.accuracy) * 1000) / 10; }, expected: 19.6 },
    { id: 'by-kind', compute: () => { const t = routingExperiment().test; const k = (kind, m) => t.filter((r) => r.kind === kind && isCorrect(r, m)).length; return [t.filter((r) => r.kind === 'faq').length, k('faq', 'small'), t.filter((r) => r.kind === 'complex').length, k('complex', 'small'), t.length]; }, expected: [230, 206, 49, 13, 500] },
    { id: 'sweep', compute: () => [0.2, 0.3, 0.5, 0.7].map((t) => { const r = sweepAt(t); return [pct(r.accuracy), c3(r.costPer1k), pct(r.largeShare)]; }), expected: [[88.2, 1.401, 44.4], [84.4, 1.2, 29], [80.4, 0.854, 16.8], [76.4, 0.464, 6.2]] },
    { id: 'cascade-check', compute: () => { const t = routingExperiment().test; const wrong = t.filter((r) => !isCorrect(r, 'small')); return [wrong.length, wrong.filter((r) => checkFlags(r)).length, t.filter((r) => isCorrect(r, 'small') && checkFlags(r)).length, routingExperiment().cascade.escalated]; }, expected: [138, 113, 30, 143] },
    { id: 'calibrate', compute: () => { const e = routingExperiment(); const t = calibrateThreshold(e.train, e.router, 0.3); return [c3(t), pct(runStrategy(e.test, 'learned', { router: e.router, threshold: t }).largeShare)]; }, expected: [0.252, 29] },
    { id: 'features', compute: () => { const w = routingExperiment().router.weights; return Object.entries(w).sort((a, b) => b[1] - a[1])[0][0]; }, expected: 'promptK' },
    { id: 'rule-text', compute: () => 'Does the warranty cover a frame crack after a crash?'.length, expected: 52 },
  ],
};
