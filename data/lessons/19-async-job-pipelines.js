// Lesson #114 — Async Job Pipelines.

import { jobStream, runSync, runQueue, workerSweep, workersNeeded, JOB_FAULTS } from '../../engine/production/jobs.js';

const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;

export default {
  id: 'async-job-pipelines',
  topic: 114,
  title: 'Async Job Pipelines',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'Some AI tasks take a minute or more: a long report, a document summary, an agent that calls several tools. Holding an HTTP request open that long fails in gateways and browsers, and every failure wastes the work already done. An async pipeline answers at once with a job id, puts the work in a queue, lets workers process it with retries, and tells the user when it is ready. In the simulation, 325 of 400 report jobs failed for the user when served synchronously behind a 30-second timeout; through a queue with 8 workers, 399 completed, one malformed job went to a dead-letter queue, and an idempotency key stopped crashed workers from sending duplicate emails.',
  objectives: [
    'Explain why long AI tasks need a job id and a queue instead of one long HTTP request.',
    'Size the worker pool with Little\u2019s law and read queue depth and time to result.',
    'Make jobs safe to retry: visibility timeouts, back-off, dead-letter queues and idempotency keys.',
  ],
  prerequisites: ['model-fallbacks', 'throughput-vs-latency'],
  related: ['batch-inference', 'provider-rate-limits', 'human-approval-actions', 'state-checkpoints', 'p95-latency'],
  keyTerms: [
    { term: 'job queue', definition: 'A list of work items that workers take one at a time. The queue holds the work while workers are busy, so bursts wait instead of failing.' },
    { term: 'visibility timeout', definition: 'When a worker takes a job, the queue hides it from other workers for this long. If the worker does not acknowledge it in time, the job reappears for another worker.' },
    { term: 'at-least-once delivery', definition: 'A queue guarantee: every job is handed out until acknowledged, so a job can run more than once (after a crash), but is not lost.' },
    { term: 'dead-letter queue', definition: 'Where jobs go after failing too many times, so one bad job does not retry forever; someone looks at them.' },
    { term: 'idempotency key', definition: 'A unique key sent with an action (such as an email or a refund) so the receiver can ignore a repeat of the same action.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Long tasks go into a queue, workers process them, and the user is notified when the result is ready.' },
      { type: 'p', text: 'A dry cleaner gives you a ticket instead of making you wait at the counter. Work happens at the back in order, and if one machine breaks the clothes go to another machine, not back to you.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A synchronous request holds a connection open until the answer is ready. Gateways, load balancers and browsers close connections that stay silent too long, often after 30 to 60 seconds; streaming tokens helps for chat, but a report that first calls tools for a minute has nothing to stream. An async pipeline splits the work in two:' },
      { type: 'flow', steps: [
        { label: 'POST /jobs', detail: '202 Accepted, job id' },
        { label: 'Job queue', detail: 'waits for a worker' },
        { label: 'Worker', detail: 'model calls, tools' },
        { label: 'Result store', detail: 'status: done' },
        { label: 'Notify', detail: 'webhook, email or polling' },
      ] },
      { type: 'p', text: 'The [[job queue]] gives [[at-least-once delivery]]: a job is handed out until a worker acknowledges it. A worker that crashes never acknowledges, so after the [[visibility timeout]] the job reappears for another worker. Nothing is lost, but a job can run twice, which is why side effects need an [[idempotency key]].' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation: 400 "write a warranty report" jobs over 56 minutes (one every 8.4 seconds on average), each needing 20 to 120 seconds of model and tool time, 57.5 on average. Each attempt can fail: the provider errors 3% of the time, a worker crashes halfway 1% of the time, and 1% of the time it crashes after sending the report email but before acknowledging. One job has a malformed input and always fails. All rates invented.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**298 of the 400 jobs take longer than 30 seconds**, so a 30-second gateway timeout fails them however fast the servers are.',
        '**Failures waste paid work.** The server keeps working after the gateway gives up: 43,270 seconds (12 hours) of model time was thrown away in the synchronous run.',
        '**Bursts become waits, not errors.** A queue absorbs a busy minute and catches up later.',
        '**Retries become safe and automatic**: back-off, limits, a place for jobs that keep failing.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'Jobs arrive at 0.119 per second and take 57.5 seconds of work on average. How many workers are busy on average?', checkId: 'little', options: [
        { text: 'About 7 (0.119 × 57.5 ≈ 6.9)', correct: true, explain: 'Little\u2019s law: average number in service = arrival rate × average time in service. Fewer workers than that and the queue grows without limit.' },
        { text: 'About 1', explain: 'Each job keeps a worker busy for almost a minute, and a new one arrives every 8 seconds.' },
        { text: 'About 57', explain: 'That would be one worker per second of work.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**Synchronously** (30 s gateway timeout, at most 16 jobs in progress, users retry once): 325 of 400 jobs failed for the user even after the retry, using 764 model calls for 75 results.' },
      { type: 'p', text: '**Through a queue** with 8 workers, a 180 s visibility timeout, up to 3 attempts with exponential back-off (5 s, 10 s) and a [[dead-letter queue]]: 399 of 400 completed, using 420 attempts. The malformed job failed 3 times and went to the dead-letter queue, where a person can see it, instead of retrying forever. 95% of results were ready within 138 seconds of submitting; the longest queue was 7 jobs.' },
      { type: 'table', caption: 'Worker pool size (simulated; same 400 jobs).', head: ['Workers', 'Median time to result', 'p95 time to result', 'Longest queue'], rows: [
        ['4', '1,386 s', '2,455 s', '172'],
        ['6', '431 s', '697 s', '71'],
        ['8', '69 s', '138 s', '7'],
        ['12', '55 s', '113 s', '2'],
      ] },
      { type: 'p', text: 'Little\u2019s law says about 6.9 workers are busy on average. With 4 or 6 the queue grows all hour (time to result goes up to 41 minutes at p95 with 4); with 8 it stays short; 12 adds little because jobs then wait only for their own work. Run workers a margin above the average, and scale on queue depth.' },
      { type: 'worked', title: 'Crashes and duplicate emails', checkId: 'idempotency', steps: [
        { text: 'Without an idempotency key: report emails sent for 399 completed jobs', value: '403' },
        { text: 'Duplicates (a worker crashed after sending, the job ran again)', value: '4' },
        { text: 'With the key (the email service ignores a key it has seen): duplicates', value: '0' },
      ], result: 'At-least-once delivery means "sometimes twice". The fix is not a better queue; it is making the side effect safe to repeat.' },
      { type: 'p', text: '**The visibility timeout must be longer than a job takes**, or a second worker picks up a job that is still running, and you get duplicates without any crash. Long jobs can extend their visibility while they work (a heartbeat) instead of setting one huge timeout that makes real crashes slow to recover.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Queues come in many forms (a managed message queue, a database table with a status column, a workflow engine); the ideas are the same. Store job status where the user can poll it or push a notification; keep results for a while; make jobs cancellable. Agent frameworks\u2019 durable checkpoints (State and Checkpoints) let a retried job resume from its last step instead of starting over, which matters when a job costs minutes of model calls.' },
    ],
    visual: [
      { type: 'p', text: 'The hour in ten-minute steps, then the comparison with serving the same jobs synchronously. Change the number of workers, or remove the idempotency key.' },
      { type: 'viz', id: 'async-job-pipelines' },
    ],
    code: [
      { type: 'p', text: '`ai.jobStream()`, `ai.runSyncJobs(jobs, { gatewayTimeout, concurrency, userRetries })`, `ai.runJobQueue(jobs, { workers, visibilityTimeout, maxAttempts, backoff, idempotency })`, `ai.workerSweep([…])` and `ai.workersNeeded(jobs)` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'jp-compare', title: 'Sync vs queue', description: 'The same 400 jobs.', code: `const jobs = ai.jobStream();
const sync = ai.runSyncJobs(jobs);
const queue = ai.runJobQueue(jobs);
console.log('synchronous: failed for the user', sync.failedForUser, 'of', sync.n);
console.log('queue: completed', queue.completed, 'dead-lettered', queue.deadLettered, 'p95', Math.round(queue.p95), 's');
` },
        { id: 'jp-workers', title: 'Worker count', description: 'Little\u2019s law and the queue.', code: `const w = ai.workersNeeded(ai.jobStream());
console.log('busy on average:', w.busy.toFixed(1));
for (const r of ai.workerSweep([4, 6, 7, 8, 12])) console.log(r.workers, 'workers: p95', Math.round(r.p95), 's, longest queue', r.maxDepth);
` },
        { id: 'jp-idem', title: 'Duplicates', description: 'With and without an idempotency key.', code: `const jobs = ai.jobStream();
for (const idempotency of [false, true]) {
  const r = ai.runJobQueue(jobs, { idempotency });
  console.log('idempotency', idempotency, 'emails', r.emails, 'duplicates', r.duplicates);
}
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'Shape of a job API and worker (illustrative)', code: `// API: answer at once
app.post('/reports', async (req, res) => {
  const job = await jobs.create({ type: 'warranty-report', input: req.body, userId: req.user.id });
  res.status(202).json({ jobId: job.id, status: 'queued' });
});

// Worker: take, work, act once, acknowledge
for await (const job of queue.receive({ visibilityTimeoutSeconds: 180 })) {
  try {
    const report = await writeReport(job.input);
    await email.send(report, { idempotencyKey: \`\${job.id}:report-email\` });
    await jobs.complete(job.id, report);
    await queue.ack(job);
  } catch (err) {
    if (job.attempts >= 3) await queue.deadLetter(job, err);
    else await queue.retryLater(job, { delaySeconds: 5 * 2 ** (job.attempts - 1) });
  }
}`, notes: [{ line: 4, text: '202 Accepted with a job id; the user polls or gets a notification.' }, { line: 11, text: 'The key is derived from the job, so a repeat of the same job sends nothing new.' }, { line: 13, text: 'Acknowledge only after the work and its side effects are done.' }, { line: 15, text: 'After 3 attempts the job goes to the dead-letter queue.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Synchronous request', 'Simple; the answer arrives in the same request', 'Fails for long tasks; failures waste work'],
        ['Queue + workers', 'Survives bursts, crashes and timeouts', 'Job status, notifications and a queue to run'],
        ['Polling for status', 'Works everywhere', 'Extra requests; delay up to the poll interval'],
        ['Webhook or push', 'Immediate notification', 'The client needs an endpoint or a connection'],
        ['More workers', 'Shorter waits', 'Idle cost; more pressure on provider rate limits'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Acknowledging before the work is done.** A crash then loses the job.',
        '**Side effects without idempotency keys.** At-least-once becomes twice.',
        '**Retrying forever.** A malformed job blocks a worker on every attempt; send it to a dead-letter queue.',
        '**A visibility timeout shorter than the job.** Two workers run the same job.',
        '**Sizing workers by guesswork.** Little\u2019s law gives the floor; watch queue depth.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Answer at once with a job id; do the long work in a queue.',
        'Synchronously, 325 of 400 jobs failed behind a 30 s timeout; the queue completed 399.',
        'Little\u2019s law sizes the pool: about 6.9 workers busy on average here; 8 kept the queue short.',
        'Queues deliver at least once: give side effects idempotency keys (4 duplicate emails without, 0 with).',
        'Cap attempts and dead-letter what keeps failing.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'jp-easy-202',
      type: 'predict',
      difficulty: 'easy',
      title: 'What does the API return?',
      task: 'A user asks for a warranty report that takes about a minute. What should POST /reports return?',
      expected: 'One option.',
      options: [
        { text: '202 Accepted with a job id, right away', correct: true, why: 'The work continues in the queue; the user checks the status or is notified.' },
        { text: '200 OK with the report, after a minute', why: 'Gateways and browsers may close a silent connection first.' },
        { text: '504 Gateway Timeout', why: 'That is what users get when you try the second option.' },
      ],
      hints: ['Who should wait: the connection or the job?'],
      solution: { explanation: '**202 Accepted** plus a job id.' },
    },
    {
      id: 'jp-easy-little',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Little\u2019s law',
      task: 'Jobs arrive at 0.2 per second and each takes 40 seconds of work. How many workers are busy on average?',
      expected: 'Workers.',
      answer: 8,
      tolerance: 1e-9,
      verify: () => 0.2 * 40,
      hints: ['Arrival rate × time in service.'],
      solution: { explanation: '0.2 × 40 = **8**. Plan more than that, or the queue never empties.' },
    },
    {
      id: 'jp-medium-workers',
      type: 'design',
      difficulty: 'medium',
      title: 'How many workers?',
      task: 'Acme wants 95% of report results within 3 minutes. Which is the smallest pool from the sweep that meets it?',
      expected: 'One option.',
      options: [
        { text: '8 workers (p95 138 s)', correct: true, why: 'Under 180 s.' },
        { text: '6 workers (p95 697 s)', why: 'Far over 3 minutes.' },
        { text: '12 workers (p95 113 s)', why: 'Meets it, but so does a smaller pool.' },
      ],
      verify: () => { const ok = workerSweep([6, 8, 12]).filter((r) => r.p95 <= 180); return `${ok[0].workers} workers (p95 ${r0(ok[0].p95)} s)`; },
      hints: ['3 minutes = 180 s.'],
      solution: { explanation: '**8 workers.** A little above Little\u2019s average of 6.9, enough for bursts.' },
    },
    {
      id: 'jp-medium-wasted',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Wasted work',
      task: 'In the synchronous run, how many hours of model work were thrown away because the gateway gave up first? (One decimal.)',
      expected: 'Hours.',
      answer: 12,
      tolerance: 0.05,
      verify: () => r1(runSync(jobStream()).wastedWorkSeconds / 3600),
      hints: ['43,270 seconds ÷ 3,600.'],
      solution: { explanation: 'About **12.0** hours of paid model and tool time produced nothing the user saw.' },
    },
    {
      id: 'jp-medium-dlq',
      type: 'predict',
      difficulty: 'medium',
      title: 'The malformed job',
      task: 'One job has an input that always makes it fail. With at most 3 attempts and a dead-letter queue, what happens to it?',
      expected: 'One option.',
      options: [
        { text: 'It fails 3 times and moves to the dead-letter queue for a person to look at', correct: true, why: 'It stops using workers and becomes visible.' },
        { text: 'It retries until it succeeds', why: 'It never succeeds.' },
        { text: 'The whole queue stops', why: 'Only that job is set aside.' },
      ],
      verify: () => { const q = runQueue(jobStream()); return q.deadLettered === 1 && q.dead[0].reason === 'malformed input' ? 'It fails 3 times and moves to the dead-letter queue for a person to look at' : 'It retries until it succeeds'; },
      hints: ['What does maxAttempts do?'],
      solution: { explanation: '**Dead-letter queue.** Alert on it: a growing dead-letter queue is often the first sign of a bug.' },
    },
    {
      id: 'jp-build-idem',
      type: 'build',
      difficulty: 'hard',
      title: 'An idempotent sender',
      task: 'Write `createSender()` returning `{ send(key, message), sent() }`. `send` delivers the message (add it to a list) unless a message with the same key was already delivered, and returns true if it delivered. `sent()` returns the delivered messages in order.',
      expected: 'send("job-1:email", "A") → true; again with the same key → false; sent() → ["A"].',
      starter: `function createSender() {
  const out = [];
  return {
    send(key, message) { out.push(message); return true; },
    sent() { return out; },
  };
}
`,
      checkCode: `const s = createSender();
ai.check('first send delivers', s.send('job-1:email', 'A') === true);
ai.check('repeat is ignored', s.send('job-1:email', 'A again') === false);
ai.check('another job delivers', s.send('job-2:email', 'B') === true);
ai.checkEqual('delivered once each', s.sent(), ['A', 'B']);`,
      hints: ['Remember keys in a Set.'],
      solution: {
        code: `function createSender() {
  const out = [];
  const keys = new Set();
  return {
    send(key, message) {
      if (keys.has(key)) return false;
      keys.add(key);
      out.push(message);
      return true;
    },
    sent() { return out; },
  };
}
`,
        explanation: 'The receiver must keep the keys, not the worker: the worker that crashed is gone, and the one that retries does not know what the first one did.',
      },
    },
    {
      id: 'jp-fix-ack',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Acknowledge last',
      task: '`process(job, steps)` runs a job: `steps.work(job)`, then `steps.notify(job)`, then `steps.ack(job)`. Any step may throw (a crash). It acknowledges first, so a crash in work loses the job. Fix the order so a crash before the end leaves the job unacknowledged (it will be redelivered).',
      expected: 'If work throws, ack is never called.',
      starter: `function process(job, steps) {
  steps.ack(job);
  steps.work(job);
  steps.notify(job);
}
`,
      checkCode: `const calls = [];
const steps = { work: () => calls.push('work'), notify: () => calls.push('notify'), ack: () => calls.push('ack') };
process({ id: 1 }, steps);
ai.checkEqual('order on success', calls, ['work', 'notify', 'ack']);
const calls2 = [];
try { process({ id: 2 }, { work: () => { throw new Error('crash'); }, notify: () => calls2.push('notify'), ack: () => calls2.push('ack') }); } catch {}
ai.checkEqual('crash in work: not acknowledged', calls2, []);`,
      hints: ['The queue should forget the job only after everything succeeded.'],
      solution: {
        code: `function process(job, steps) {
  steps.work(job);
  steps.notify(job);
  steps.ack(job);
}
`,
        explanation: 'Ack last gives at-least-once (a crash between notify and ack repeats the notification, which the idempotency key absorbs). Ack first gives at-most-once: crashes lose jobs silently.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why did most jobs fail synchronously even though the servers were not overloaded?',
      options: [
        { text: '298 of 400 jobs take longer than the 30 s gateway timeout', correct: true, explain: 'No amount of capacity makes a 60-second job fit in 30 seconds.' },
        { text: 'The model was down', explain: 'The same jobs completed through the queue.' },
        { text: 'Too many workers', explain: 'The synchronous run had no workers.' },
      ],
    },
    {
      question: 'What does a visibility timeout do?',
      options: [
        { text: 'Hides a taken job from other workers until it is acknowledged or the timeout passes', correct: true, explain: 'That is how a crashed worker\u2019s job gets redelivered.' },
        { text: 'Deletes slow jobs', explain: 'It redelivers them.' },
        { text: 'Limits how long the user waits', explain: 'It is internal to the queue.' },
      ],
    },
    {
      question: 'With at-least-once delivery, what makes a job safe to run twice?',
      options: [
        { text: 'Idempotency keys on its side effects', correct: true, explain: 'The email service ignored the repeats: 0 duplicates instead of 4.' },
        { text: 'A faster queue', explain: 'Speed does not prevent repeats.' },
        { text: 'Fewer workers', explain: 'Repeats come from crashes, not pool size.' },
      ],
    },
    {
      question: 'Little\u2019s law gave about 6.9 busy workers. What happened with 6?',
      options: [
        { text: 'The queue grew all hour: p95 time to result 697 s against 138 s with 8', correct: true, explain: 'Below the average load the backlog keeps growing.' },
        { text: 'Nothing changed', explain: 'Time to result grew five-fold.' },
        { text: 'Jobs failed', explain: 'They waited; 399 still completed.' },
      ],
    },
  ],

  checks: [
    { id: 'stream', compute: () => { const j = jobStream(); return [j.length, r0(j.at(-1).arrival / 60), j.filter((x) => x.work > 30).length, j.filter((x) => x.poison).length]; }, expected: [400, 56, 298, 1] },
    { id: 'little', compute: () => { const w = workersNeeded(jobStream()); return [Math.round(w.rate * 1000) / 1000, r1(w.meanWork), r1(w.busy), r1(1 / w.rate)]; }, expected: [0.119, 57.5, 6.9, 8.4] },
    { id: 'sync', compute: () => { const s = runSync(jobStream()); return [s.failedForUser, s.succeeded, s.calls, r0(s.wastedWorkSeconds), r1(s.wastedWorkSeconds / 3600)]; }, expected: [325, 75, 764, 43270, 12] },
    { id: 'queue', compute: () => { const q = runQueue(jobStream()); return [q.completed, q.deadLettered, q.calls, q.duplicates, r0(q.p95), q.maxDepth]; }, expected: [399, 1, 420, 0, 138, 7] },
    { id: 'sweep', compute: () => workerSweep([4, 6, 8, 12]).map((r) => [r.workers, r0(r.p50), r0(r.p95), r.maxDepth]), expected: [[4, 1386, 2455, 172], [6, 431, 697, 71], [8, 69, 138, 7], [12, 55, 113, 2]] },
    { id: 'p95-minutes', compute: () => r0(workerSweep([4])[0].p95 / 60), expected: 41 },
    { id: 'idempotency', compute: () => { const a = runQueue(jobStream(), { idempotency: false }); const b = runQueue(jobStream()); return [a.completed, a.emails, a.duplicates, b.duplicates]; }, expected: [399, 403, 4, 0] },
    { id: 'faults', compute: () => [JOB_FAULTS.providerError, JOB_FAULTS.crashMid, JOB_FAULTS.crashAfterSend], expected: [0.03, 0.01, 0.01] },
    { id: 'work', compute: () => { const j = jobStream(); return [r0(Math.min(...j.map((x) => x.work))) >= 20, r0(Math.max(...j.map((x) => x.work))) <= 120]; }, expected: [true, true] },
  ],
};
