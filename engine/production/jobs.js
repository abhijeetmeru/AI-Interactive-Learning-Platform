// Async job pipelines (Module 19): long AI tasks go into a queue, workers
// take them one at a time, and the user is told when the result is ready.
// About an hour of simulated "write a warranty report" jobs (20 to 120 s of
// model time each) handled two ways: synchronously behind a 30-second
// gateway timeout, or through a queue with workers, a visibility timeout,
// retries with back-off, a dead-letter queue and idempotency keys. Job
// sizes, crash and error rates are invented; everything is seeded.

import { makeStep } from '../trace.js';
import { pct, sum, round, uniform } from './models.js';

/** Simulated failure rates per attempt. */
export const JOB_FAULTS = Object.freeze({ providerError: 0.03, crashMid: 0.01, crashAfterSend: 0.01, poisonShare: 0.004 });

/** 400 jobs over about 55 minutes (one every 8 s on average), 20 to 120 s of work each. */
export function jobStream({ n = 400, ratePerSec = 0.12, seed = 'jobs' } = {}) {
  const out = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) t += -Math.log(1 - uniform(seed, 'gap', i)) / ratePerSec;
    out.push({ id: `job-${i + 1}`, arrival: t, work: 20 + 100 * uniform(seed, 'work', i) ** 1.6, poison: uniform(seed, 'poison', i) < JOB_FAULTS.poisonShare });
  }
  return out;
}

/**
 * Synchronous handling: the client waits on one HTTP request. The gateway
 * gives up after `gatewayTimeout` seconds and the user sees an error, but the
 * server keeps working (the model call is still paid for). Users retry once.
 * At most `concurrency` requests are worked on at a time; others wait.
 */
export function runSync(jobs = jobStream(), { gatewayTimeout = 30, concurrency = 16, userRetries = 1 } = {}) {
  const free = Array(concurrency).fill(0);
  let failedForUser = 0;
  let wastedWork = 0;
  let calls = 0;
  const waits = [];
  for (const j of jobs) {
    let t = j.arrival;
    let ok = false;
    for (let a = 0; a <= userRetries && !ok; a++) {
      free.sort((x, y) => x - y);
      const start = Math.max(t, free[0]);
      const end = start + j.work;
      free[0] = end;
      calls += 1;
      if (j.poison || end - t > gatewayTimeout) {
        wastedWork += j.poison ? 2 : j.work;
        t = t + gatewayTimeout + 5; // the user waits for the error, then tries again
      } else {
        ok = true;
        waits.push(end - j.arrival);
      }
    }
    if (!ok) failedForUser += 1;
  }
  return { n: jobs.length, failedForUser, succeeded: jobs.length - failedForUser, calls, wastedWorkSeconds: wastedWork, p50: pct(waits, 50), p95: pct(waits, 95) };
}

/**
 * Queue + workers. Each attempt: a worker takes the job, works, sends the
 * report email (the side effect), then acknowledges. A worker that crashes
 * never acknowledges; the job reappears after the visibility timeout.
 * Provider errors are retried with exponential back-off; after maxAttempts the
 * job goes to the dead-letter queue. With idempotency on, a repeated attempt
 * that finds its key already used does not send a second email.
 */
export function runQueue(jobs = jobStream(), { workers = 8, visibilityTimeout = 180, maxAttempts = 3, backoff = 5, idempotency = true } = {}) {
  const queue = jobs.map((j) => ({ ...j, visibleAt: j.arrival, attempts: 0 }));
  const workerFree = Array(workers).fill(0);
  const sentKeys = new Set();
  let emails = 0;
  let duplicates = 0;
  const done = new Map();
  const dead = [];
  let maxDepth = 0;
  let calls = 0;
  // process in order of visibility; each job holds a worker until it ends
  for (let guard = 0; guard < 100000 && queue.length; guard++) {
    queue.sort((a, b) => a.visibleAt - b.visibleAt || a.arrival - b.arrival);
    const job = queue.shift();
    workerFree.sort((a, b) => a - b);
    const start = Math.max(job.visibleAt, workerFree[0]);
    const waiting = queue.filter((q) => q.visibleAt <= start).length;
    maxDepth = Math.max(maxDepth, waiting);
    job.attempts += 1;
    calls += 1;
    const n = job.attempts;
    const u = uniform('attempt', job.id, n);
    if (job.poison || u < JOB_FAULTS.providerError) {
      // fails after a couple of seconds; retry later or give up
      workerFree[0] = start + 2;
      if (job.attempts >= maxAttempts) dead.push({ id: job.id, at: start + 2, reason: job.poison ? 'malformed input' : 'provider error' });
      else queue.push({ ...job, visibleAt: start + 2 + backoff * 2 ** (job.attempts - 1) });
      continue;
    }
    if (u < JOB_FAULTS.providerError + JOB_FAULTS.crashMid) {
      // worker dies halfway: no email, no ack; another worker restarts it
      workerFree[0] = start + job.work / 2 + 10; // a replacement worker starts
      queue.push({ ...job, visibleAt: start + visibilityTimeout });
      continue;
    }
    const end = start + job.work;
    const key = `${job.id}:report-email`;
    if (!idempotency || !sentKeys.has(key)) {
      emails += 1;
      if (sentKeys.has(key)) duplicates += 1;
      sentKeys.add(key);
    }
    if (u < JOB_FAULTS.providerError + JOB_FAULTS.crashMid + JOB_FAULTS.crashAfterSend) {
      // dies after sending, before the ack: the job will run again
      workerFree[0] = end + 10;
      queue.push({ ...job, visibleAt: start + visibilityTimeout });
      continue;
    }
    workerFree[0] = end;
    if (!done.has(job.id)) done.set(job.id, end - job.arrival);
  }
  const times = [...done.values()];
  return { n: jobs.length, completed: done.size, deadLettered: dead.length, dead, emails, duplicates, calls, maxDepth, p50: pct(times, 50), p95: pct(times, 95), workers };
}

/** Completion times for several worker counts. */
export function workerSweep(counts = [4, 6, 8, 12]) {
  const jobs = jobStream();
  return counts.map((w) => {
    const r = runQueue(jobs, { workers: w });
    return { workers: w, p50: r.p50, p95: r.p95, maxDepth: r.maxDepth, completed: r.completed };
  });
}

/** Little's law: busy workers on average = arrival rate × average work per job. */
export function workersNeeded(jobs = jobStream()) {
  const span = jobs.at(-1).arrival - jobs[0].arrival;
  const rate = (jobs.length - 1) / span;
  const meanWork = sum(jobs.map((j) => j.work)) / jobs.length;
  return { rate, meanWork, busy: rate * meanWork };
}

export const JOBS_CODE = ['POST /jobs → 202 Accepted { job_id } at once', 'a worker takes the job (hidden from others for the visibility timeout)', 'call the model; send the result with an idempotency key', 'ack: delete the job; on error, retry with back-off', 'after 3 attempts: dead-letter queue; notify the user'];

/** Trace: the queue at five-minute marks, then the totals. */
export function traceJobs({ workers = 8, idempotency = true } = {}) {
  const jobs = jobStream();
  const steps = [];
  const marks = [10, 20, 30, 40, 50, 60, 90];
  const full = runQueue(jobs, { workers, idempotency });
  for (const m of marks) {
    const upto = jobs.filter((j) => j.arrival <= m * 60);
    const r = runQueue(upto, { workers, idempotency });
    steps.push(
      makeStep({
        state: { minute: m, workers, arrived: upto.length, completed: r.completed, dead: r.deadLettered, duplicates: r.duplicates, depth: r.maxDepth },
        operation: `minute ${m}`,
        codeLine: r.deadLettered ? 5 : 2,
        highlights: [m],
        metrics: { 'jobs submitted': upto.length, 'longest queue': r.maxDepth, 'p95 time to result': `${Math.round(r.p95)} s`, 'dead-lettered': r.deadLettered },
        explanation: `By minute ${m}, ${upto.length} jobs have been submitted, each answered at once with a job id. With ${workers} workers the longest queue so far is ${r.maxDepth} jobs and 95% of results are ready within ${Math.round(r.p95)} s.${r.deadLettered ? ` ${r.deadLettered} jobs failed three times and went to the dead-letter queue.` : ''}`,
      }),
    );
  }
  const sync = runSync(jobs);
  steps.push(
    makeStep({
      state: { minute: 90, workers, arrived: jobs.length, completed: full.completed, dead: full.deadLettered, duplicates: full.duplicates, depth: full.maxDepth, sync },
      operation: 'compare with synchronous',
      codeLine: 4,
      metrics: { completed: full.completed, 'duplicate emails': full.duplicates, 'synchronous failures': sync.failedForUser },
      explanation: `The queue completed ${full.completed} of ${jobs.length} jobs${full.duplicates ? ` but sent ${full.duplicates} duplicate emails (no idempotency key)` : ' with no duplicate emails'}. Served synchronously behind a 30 s gateway timeout, ${sync.failedForUser} jobs failed for the user even after a retry.`,
    }),
  );
  return { steps, result: full };
}

export { round };
