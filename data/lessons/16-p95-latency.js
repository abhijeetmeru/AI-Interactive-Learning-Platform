// Lesson #92 — P95 latency.

import { opsSetup } from '../../engine/agent-ops/lesson-setup.js';
import { latencyReport, percentile, summarize, shareAbove, histogram, histogramPercentile, fanOutSlowChance } from '../../engine/agent-ops/latency.js';
import { simulateDay } from '../../engine/agent-ops/traffic.js';

const rep = async (version = 'v3', method) => latencyReport({ llm: (await opsSetup()).llm, version, method });
const times = async (version = 'v3') => simulateDay({ llm: (await opsSetup()).llm, version }).requests.map((r) => r.ms);
const SAMPLE = [1200, 900, 4100, 1500, 2200, 1100, 7800, 1300, 1700, 2600];

export default {
  id: 'p95-latency',
  topic: 92,
  title: 'P95 Latency',
  track: 'system-design',
  level: 'advanced',
  module: 16,
  minutes: 25,
  summary: 'The 95th percentile (p95) is the time that 95% of requests beat: one request in twenty is slower. Averages hide the slow tail, which is where an agent\u2019s retries, slow tools and extra model calls show up. On a simulated day of 2,000 Acme support requests, the mean was 2.7 s while the p95 was 5.1 s and the p99 6.9 s; the version with a lower mean had a p99 almost twice as long; and averaging hourly p95 values gave the wrong answer.',
  objectives: [
    'Compute percentiles (p50, p95, p99) and explain what each says about users.',
    'Explain why the mean hides the tail, why percentiles cannot be averaged, and how buckets estimate them.',
    'Find the causes of slow requests and explain why waiting on many parts makes slowness common.',
  ],
  prerequisites: ['tracing'],
  related: ['opentelemetry-llms', 'cost-per-request', 'regression-evals-ci', 'langfuse'],
  keyTerms: [
    { term: 'percentile', definition: 'The value below which a given percentage of measurements fall. The 95th percentile (p95) is beaten by 95% of requests.' },
    { term: 'tail latency', definition: 'The slow end of the distribution (p95, p99, the maximum): the requests users notice and complain about.' },
    { term: 'time to first token', definition: 'How long until the first piece of the answer appears; with streaming, this is the wait the user feels before text starts.' },
    { term: 'SLO', definition: 'Service level objective: a target such as "95% of requests finish within 5 seconds", measured over a period.' },
    { term: 'fan-out', definition: 'One request waiting on several parts (model calls, tools, services), so it is as slow as its slowest path.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'p95 is the waiting time that 19 out of 20 customers beat.' },
      { type: 'p', text: 'A bus "usually" comes in 8 minutes, but one morning in twenty you wait 25. You plan your day around the 25, not the 8. Users judge an app the same way: by the slow times they remember.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Sort all request times. The [[percentile]] p is the value at the position p% of the way along. To compute the nearest-rank percentile, take the value at rank ⌈p/100 × n⌉, so it is always a real measurement. p50 (the median) is the typical request, p95 and p99 describe the [[tail latency|tail]], and the maximum is one unlucky request. Teams usually set targets on a percentile (an [[SLO]] such as "p95 under 5 s"), because an average can look fine while many users wait.' },
      { type: 'worked', title: 'Ten requests', checkId: 'sample', steps: [
        { text: 'Times (ms), sorted', value: '900, 1100, 1200, 1300, 1500, 1700, 2200, 2600, 4100, 7800' },
        { text: 'Mean (sum ÷ 10)', value: '2,440' },
        { text: 'p50: rank ⌈0.5 × 10⌉ = 5', value: '1,500' },
        { text: 'p90: rank ⌈0.9 × 10⌉ = 9', value: '4,100' },
        { text: 'p95: rank ⌈0.95 × 10⌉ = 10', value: '7,800' },
      ], result: 'The mean (2,440) is higher than most requests and far below the slow ones. With only ten values, p95 is simply the slowest; percentiles need many requests to mean much.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The day of traffic is simulated: the scripted runs replayed with illustrative random variation in call times, provider rate-limit retries (2% of calls, 2 s back-off), a slow carrier API (6% of tracking calls, 3.5 s extra) and busier evenings.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Agents have long tails.** A retry, a slow tool or one extra model call can double a request\u2019s time.',
        '**Users remember the slow ones.** A busy customer who waits 7 s twice in a week thinks the app is slow.',
        '**A lower average can hide a worse tail.** The v1 agent below has the lower mean and the much worse p99.',
        '**Targets need a definition.** "Fast" is not measurable; "p95 under 5 s over a day" is.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'You have the p95 of each of the day\u2019s 24 hours. Is their average the day\u2019s p95?', checkId: 'hourly', options: [
        { text: 'No: percentiles cannot be averaged; you need the raw times or merged histograms', correct: true, explain: 'The average of the hourly p95 values was 4,824 ms; the day\u2019s p95 was 5,135 ms.' },
        { text: 'Yes, if every hour has requests', explain: 'Quiet night hours count as much as the busy evening ones, and each hour\u2019s tail is different.' },
        { text: 'Yes, but only for p50', explain: 'Medians cannot be averaged either.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The day\u2019s numbers.** 2,000 simulated requests to the v3 agent, and the same day for v1 (the version whose agent sometimes loops):' },
      { type: 'table', caption: 'Total request time, ms (simulated).', head: ['', 'v3', 'v1'], rows: [
        ['mean', '2,680', '2,532'],
        ['p50', '2,540', '2,044'],
        ['p95', '5,135', '5,587'],
        ['p99', '6,940', '12,615'],
        ['max', '11,629', '17,528'],
      ] },
      { type: 'p', text: 'v1 looks faster on average: it answers many questions in a single model call, some of them wrongly (it fails 9 of the 20 test cases). Its p99 is almost twice v3\u2019s, because 25 of its slowest 100 requests are the agent looping until the step limit. Compare versions on the tail, and on quality, not on the mean.' },
      { type: 'p', text: '**2. Why the slowest 5% are slow.** For v3, the 100 requests above p95: 49 waited for a provider retry, 36 for a slow carrier API, 14 made four or more model calls, 1 other. Each cause has a different fix: shorter or smarter back-off (or a second provider) for retries, a timeout and a cached answer for the carrier, fewer steps for the agent. The number of model calls dominates the typical time too: p95 was 911 ms for one-call requests, 2,626 for two, 4,670 for three and 8,137 for four or more.' },
      { type: 'p', text: '**3. Percentiles do not add or average.** Averaging the 24 hourly p95 values gives 4,824 ms; the day\u2019s p95 is 5,135. The p95 of a whole request is not the sum of its parts\u2019 p95s either. To combine periods or servers, keep the raw times or keep histograms: counts of requests per time bucket, which can be added. A percentile estimated from buckets (interpolating inside the bucket that holds it) was 5,202 ms here, about 1% off, and the error depends on how wide the buckets are.' },
      { type: 'worked', title: 'Fan-out makes slowness common', checkId: 'fanout', steps: [
        { text: 'One part: chance it is slower than its own p95', value: '5%' },
        { text: '4 independent parts: 1 − 0.95⁴', value: '18.5%' },
        { text: '10 parts: 1 − 0.95¹⁰', value: '40.1%' },
        { text: '20 parts: 1 − 0.95²⁰', value: '64.2%' },
      ], result: 'A request that waits on several parts in a row or in parallel hits at least one part\u2019s slow tail far more often than one in twenty. Agents with many steps feel this: cut steps, and put timeouts on each part.' },
      { type: 'p', text: '**4. What users feel.** With streaming, the user sees text after the [[time to first token]] of the final answer, not after the whole request. For v3 that was 1,761 ms at p50 and 4,043 ms at p95. Measure both, and show progress ("Checking your order…") during tool calls.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Monitoring tools compute percentiles from traces or from histogram metrics, so read how a tool computes them (nearest rank, interpolation, or bucket estimates) before comparing numbers across tools. Look at percentiles per request type and per hour, not only overall, and always next to the request count: a p99 over 30 requests is one request.' },
    ],
    visual: [
      { type: 'p', text: 'Step through the day\u2019s histogram and the markers for mean, p50, p95 and p99. Switch to v1 and watch the tail.' },
      { type: 'viz', id: 'p95-latency' },
    ],
    code: [
      { type: 'p', text: '`ai.percentile(xs, p, method?)`, `ai.summarizeTimes(xs)`, `ai.shareAbove(xs, t)`, `ai.histogram(xs)`, `ai.histogramPercentile(hist, p)`, `ai.fanOutSlowChance(n)`, `ai.simulateDay({ version })` and `ai.latencyReport({ version })`.' },
      { type: 'playground', examples: [
        { id: 'p95-day', title: 'The day in numbers', description: 'Mean and percentiles for v3 and v1.', code: `for (const version of ['v3', 'v1']) {
  const xs = ai.simulateDay({ version }).requests.map((r) => r.ms);
  console.log(version, ai.summarizeTimes(xs));
}
` },
        { id: 'p95-tail', title: 'Who is in the tail?', description: 'The requests above p95, grouped by cause.', code: `const r = ai.latencyReport();
console.log('p95', r.total.p95, 'slow requests', r.slowCount, r.slowCauses);
console.log(r.byModelCalls);
` },
        { id: 'p95-average', title: 'Averaging percentiles goes wrong', description: 'Hourly p95 values, their average, the day\u2019s p95 and a bucket estimate.', code: `const r = ai.latencyReport();
console.log('hourly p95', r.hourlyP95.join(' '));
console.log('average of hours', r.averageOfHourlyP95, '| day p95', r.total.p95, '| from buckets', r.histogramP95);
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Measure', 'Good for', 'Watch out'], rows: [
        ['Mean', 'Capacity and cost (total time)', 'Hides the tail; pulled by outliers'],
        ['p50', 'The typical experience', 'Says nothing about slow requests'],
        ['p95 / p99', 'Targets and alerts; what users remember', 'Needs many requests; cannot be averaged'],
        ['Max', 'Finding broken requests', 'One request; noisy'],
        ['Histogram buckets', 'Cheap, can be added across servers and hours', 'Estimates only; accuracy depends on bucket edges'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Reporting only the average.** It hid that v1\u2019s p99 was 12.6 s.',
        '**Averaging percentiles** across hours, servers or request types.',
        '**Percentiles over too few requests.** p99 of 50 requests is the slowest one or two.',
        '**One number for all request types.** A one-call FAQ and a three-tool order lookup need separate targets.',
        '**Measuring only the whole request** and not time to first token, which is what users wait for when the answer streams.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'p95 is the time 19 of 20 requests beat; the tail is where agents\u2019 retries, slow tools and extra steps show.',
        'Simulated day, v3: mean 2,680 ms, p50 2,540, p95 5,135, p99 6,940.',
        'v1 had the lower mean and a p99 of 12,615 ms: compare tails, not averages.',
        'Do not average percentiles (4,824 vs 5,135); keep raw times or add up histograms.',
        'Waiting on many parts makes slow parts common: 4 parts → 18.5% chance of hitting a tail.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'p95-easy-rank',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Nearest rank',
      task: 'Twenty request times are sorted. Which rank holds the nearest-rank p95?',
      expected: 'A rank (1 = fastest).',
      answer: 19,
      tolerance: 0,
      verify: () => Math.ceil(0.95 * 20),
      hints: ['⌈0.95 × 20⌉.'],
      solution: { explanation: 'Rank **19**: one request (5% of 20) is slower.' },
    },
    {
      id: 'p95-easy-sample',
      type: 'calculate',
      difficulty: 'easy',
      title: 'p90 of ten requests',
      task: 'Times (ms): 1200, 900, 4100, 1500, 2200, 1100, 7800, 1300, 1700, 2600. What is the nearest-rank p90?',
      expected: 'A time in ms.',
      answer: 4100,
      tolerance: 0,
      verify: () => percentile(SAMPLE, 90),
      hints: ['Sort them, then take rank ⌈0.9 × 10⌉ = 9.'],
      solution: { explanation: 'Sorted, the 9th value is **4,100**. Linear interpolation would give 4,470: methods differ, especially on small samples.' },
    },
    {
      id: 'p95-medium-slo',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Does v3 meet the target?',
      task: 'The target is "95% of requests within 5,000 ms". On the simulated day, what percentage of v3\u2019s requests took longer than 5,000 ms?',
      expected: 'A percentage.',
      answer: 5.4,
      tolerance: 0.05,
      verify: async () => Math.round(shareAbove(await times(), 5000) * 1000) / 10,
      hints: ['ai.shareAbove(times, 5000) × 100.'],
      solution: { explanation: '**5.4%** are slower, so the target is missed (p95 is 5,135 ms). Fixing provider retries, the largest cause in the tail, would likely bring it under.' },
    },
    {
      id: 'p95-medium-fanout',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Four slow chances',
      task: 'A request waits on 4 independent parts. What is the chance (in %) that at least one is slower than its own p95?',
      expected: 'A percentage, one decimal.',
      answer: 18.5,
      tolerance: 0.05,
      verify: () => Math.round(fanOutSlowChance(4) * 1000) / 10,
      hints: ['1 − 0.95⁴.'],
      solution: { explanation: '1 − 0.8145 = **18.5%**: nearly one request in five meets a slow part.' },
    },
    {
      id: 'p95-medium-fix',
      type: 'design',
      difficulty: 'medium',
      title: 'Where to start',
      task: 'Of v3\u2019s 100 slowest requests, 49 waited for a provider retry, 36 for a slow carrier API and 14 made four or more model calls. Which first change would most likely bring the p95 under 5 s?',
      expected: 'One change.',
      options: [
        { text: 'Shorten the retry wait (or retry on a second provider) so a rate-limited call costs much less than 2 s extra', correct: true, why: 'Retries are half of the tail.' },
        { text: 'Make one-call requests faster', why: 'They are already 911 ms at p95; they are not in the tail.' },
        { text: 'Report the median instead', why: 'That changes the number, not the wait.' },
      ],
      hints: ['Which cause holds most of the slow requests?'],
      solution: { explanation: 'Then add a timeout with a fallback answer ("tracking is slow right now…") for the carrier. Measure again after each change.' },
    },
    {
      id: 'p95-fix-percentile',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Off by one',
      task: '`p(xs, q)` should return the nearest-rank percentile: sort ascending, take the value at rank ⌈q/100 × n⌉ (ranks start at 1). It returns the wrong value for p95 of 20 numbers and sometimes undefined. Fix it.',
      expected: 'p([1..20], 95) → 19; p([1..20], 100) → 20; p([5], 50) → 5.',
      starter: `function p(xs, q) {
  const s = xs.sort();
  return s[Math.floor((q / 100) * s.length)];
}

console.log(p(Array.from({ length: 20 }, (_, i) => i + 1), 95));
`,
      checkCode: `const one20 = Array.from({ length: 20 }, (_, i) => i + 1);
ai.checkEqual('p95 of 1..20', p(one20, 95), 19);
ai.checkEqual('p100', p(one20, 100), 20);
ai.checkEqual('single value', p([5], 50), 5);
ai.checkEqual('numeric sort', p([900, 1100, 7800, 4100, 1200, 1300, 1500, 1700, 2200, 2600], 90), 4100);
const input = [3, 1, 2];
p(input, 50);
ai.checkEqual('does not change its input', input, [3, 1, 2]);
ai.checkEqual('agrees with the course', p(one20, 37), ai.percentile(one20, 37));`,
      hints: ['sort() without a compare function sorts as text: 1100 comes before 900.', 'Rank ⌈q/100 × n⌉ is index ⌈q/100 × n⌉ − 1. Copy before sorting.'],
      solution: {
        code: `function p(xs, q) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil((q / 100) * s.length) - 1)];
}

console.log(p(Array.from({ length: 20 }, (_, i) => i + 1), 95));
`,
        explanation: 'Three bugs: text sorting, an index one too high (floor of 19 is index 19, the 20th value), and sorting the caller\u2019s array in place.',
      },
    },
    {
      id: 'p95-build-merge',
      type: 'build',
      difficulty: 'hard',
      title: 'Combine hours properly',
      task: 'Write `dayP95(hours)` where `hours` is a list of 24 histograms from `ai.histogram(times)` (each { bounds, cumulative, n }). Add the counts bucket by bucket into one histogram and estimate the day\u2019s p95 with `ai.histogramPercentile`. It should equal the estimate from one histogram of all the day\u2019s times.',
      expected: 'The same value as ai.histogramPercentile(ai.histogram(allTimes), 95), about 5,202 ms.',
      starter: `function dayP95(hours) {
  return 0;
}

const reqs = ai.simulateDay().requests;
const hours = Array.from({ length: 24 }, (_, h) => ai.histogram(reqs.filter((r) => r.hour === h).map((r) => r.ms)));
console.log(Math.round(dayP95(hours)));
`,
      checkCode: `const all = ai.histogramPercentile(ai.histogram(reqs.map((r) => r.ms)), 95);
ai.checkClose('merged estimate', dayP95(hours), all, 0.001);
ai.check('not the average of hourly estimates', Math.abs(dayP95(hours) - hours.filter((x) => x.n).reduce((s, x) => s + ai.histogramPercentile(x, 95), 0) / hours.filter((x) => x.n).length) > 50);`,
      hints: ['All hours use the same bounds, so cumulative counts can be added position by position.', 'n of the merged histogram is the sum of the hours\u2019 n.'],
      solution: {
        code: `function dayP95(hours) {
  const bounds = hours[0].bounds;
  const cumulative = hours[0].cumulative.map((_, i) => hours.reduce((s, h) => s + h.cumulative[i], 0));
  const n = hours.reduce((s, h) => s + h.n, 0);
  return ai.histogramPercentile({ bounds, cumulative, n }, 95);
}

const reqs = ai.simulateDay().requests;
const hours = Array.from({ length: 24 }, (_, h) => ai.histogram(reqs.filter((r) => r.hour === h).map((r) => r.ms)));
console.log(Math.round(dayP95(hours)));
`,
        explanation: 'Counts add; percentiles do not. This is why metrics systems store latency as bucket counts: any period or group of servers can be combined later.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does "p95 = 5,135 ms" mean?',
      options: [
        { text: '95% of requests took 5,135 ms or less; 5% took longer', correct: true, explain: 'One in twenty waited longer.' },
        { text: 'The average request took 5,135 ms', explain: 'The mean was 2,680 ms.' },
        { text: '95 requests took 5,135 ms', explain: 'It is a position in the sorted times, not a count.' },
      ],
    },
    {
      question: 'v1 has a lower mean (2,532 ms) than v3 (2,680 ms). Is v1 faster for users?',
      options: [
        { text: 'Not where it matters: its p99 is 12,615 ms against 6,940, and it answers more questions wrongly', correct: true, explain: 'Compare tails and quality, not averages.' },
        { text: 'Yes, the mean is lower', explain: 'The mean hides the slow loops.' },
        { text: 'Only if the median is lower too', explain: 'The median says nothing about the tail.' },
      ],
    },
    {
      question: 'How should you get a day\u2019s p95 from 24 hourly measurements?',
      options: [
        { text: 'From the raw times, or by adding the hours\u2019 histogram counts', correct: true, explain: 'Counts can be added.' },
        { text: 'Average the hourly p95 values', explain: 'Gave 4,824 instead of 5,135.' },
        { text: 'Take the largest hourly p95', explain: 'That overstates it.' },
      ],
    },
    {
      question: 'Why do multi-step agents see slow requests more often than one-call apps?',
      options: [
        { text: 'Each step can be slow, so the chance that at least one is slow grows with the number of steps', correct: true, explain: '4 parts: 18.5%.' },
        { text: 'Models are slower inside agents', explain: 'The calls are the same; there are more of them.' },
        { text: 'Percentiles are computed differently for agents', explain: 'Same maths.' },
      ],
    },
  ],

  checks: [
    { id: 'sample', compute: () => [SAMPLE.reduce((s, x) => s + x, 0) / SAMPLE.length, percentile(SAMPLE, 50), percentile(SAMPLE, 90), percentile(SAMPLE, 95), Math.round(percentile(SAMPLE, 90, 'linear'))], expected: [2440, 1500, 4100, 7800, 4470] },
    { id: 'day', compute: async () => { const a = (await rep('v3')).total; const b = (await rep('v1')).total; return [a.n, a.mean, a.p50, a.p95, a.p99, a.max, b.mean, b.p50, b.p95, b.p99, b.max]; }, expected: [2000, 2680, 2540, 5135, 6940, 11629, 2532, 2044, 5587, 12615, 17528] },
    { id: 'hourly', compute: async () => { const r = await rep(); return [r.averageOfHourlyP95, r.total.p95, r.histogramP95]; }, expected: [4824, 5135, 5202] },
    { id: 'causes', compute: async () => [(await rep()).slowCauses, (await rep('v1')).slowCauses['agent never stopped']], expected: [{ 'provider retry': 49, '4+ model calls': 14, 'slow carrier API': 36, other: 1 }, 25] },
    { id: 'calls', compute: async () => (await rep()).byModelCalls.map((g) => g.p95), expected: [911, 2626, 4670, 8137] },
    { id: 'ttft', compute: async () => { const t = (await rep()).ttft; return [t.p50, t.p95]; }, expected: [1761, 4043] },
    { id: 'fanout', compute: () => [1, 4, 10, 20].map((n) => Math.round(fanOutSlowChance(n) * 1000) / 10), expected: [5, 18.5, 40.1, 64.2] },
    { id: 'slo', compute: async () => Math.round(shareAbove(await times(), 5000) * 1000) / 10, expected: 5.4 },
    { id: 'linear-day', compute: async () => summarize(await times(), 'linear').p50, expected: 2541 },
    { id: 'buckets', compute: async () => Math.round(histogramPercentile(histogram(await times()), 95)), expected: 5202 },
  ],
};
