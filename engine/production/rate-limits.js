// Provider rate limits (Module 19): a provider allows so many requests and
// input tokens per minute, enforced with token buckets that refill
// continuously (as the Claude API documents). Ten simulated minutes of Acme
// traffic: steady chat requests, plus a batch script that sends 400
// requests at once in minute 2. Six client strategies replayed against the
// same limits. The limits, traffic and timings are illustrative and seeded.

import { makeStep } from '../trace.js';
import { productionTraffic } from '../../data/production/workload.js';
import { pct, sum, round, uniform } from './models.js';

/** Illustrative limits (not any provider's tier). Buckets hold 10 seconds' worth, so short bursts are limited too. */
export const LIMITS = Object.freeze({ rpm: 600, itpm: 300000, burstSeconds: 10 });

/** A token bucket: capacity, refill per second, current level at time t. */
export function createBucket(capacity, perSecond, level = capacity) {
  let lvl = level;
  let last = 0;
  return {
    level(t) {
      lvl = Math.min(capacity, lvl + (t - last) * perSecond);
      last = t;
      return lvl;
    },
    take(t, amount) {
      this.level(t);
      if (lvl >= amount) {
        lvl -= amount;
        return true;
      }
      return false;
    },
    /** seconds until `amount` is available */
    waitFor(t, amount) {
      this.level(t);
      return lvl >= amount ? 0 : (amount - lvl) / perSecond;
    },
  };
}

/** Steady chat traffic (2 requests/s for 10 minutes) plus a batch of 400 at t = 60 s. */
export function rateTraffic() {
  const chat = productionTraffic({ n: 1200, seed: 'rate-chat', ratePerSec: 2 }).map((r) => ({ ...r, kind: 'chat' }));
  const batch = Array.from({ length: 400 }, (_, i) => ({ id: `b${i + 1}`, kind: 'batch', arrival: 60, inputTokens: 900 + Math.floor(uniform('rate-batch', i) * 600), outputTokens: 60 }));
  return [...chat, ...batch].sort((a, b) => a.arrival - b.arrival || (a.kind === 'chat' ? -1 : 1));
}

export const CLIENTS = Object.freeze({
  none: 'Send; a 429 is an error',
  immediate: 'Retry at once (up to 10 times)',
  backoff: 'Exponential backoff, no jitter',
  jitter: 'Exponential backoff with full jitter',
  'retry-after': 'Wait as long as retry-after says',
  limiter: 'Client-side limiter, chat before batch',
});

/** A binary min-heap of events ordered by time, then by sequence number. */
class Heap {
  constructor() {
    this.a = [];
  }
  less(i, j) {
    const p = this.a[i];
    const q = this.a[j];
    return p.t < q.t || (p.t === q.t && p.seq < q.seq);
  }
  swap(i, j) {
    [this.a[i], this.a[j]] = [this.a[j], this.a[i]];
  }
  push(x) {
    this.a.push(x);
    let i = this.a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop() {
    const top = this.a[0];
    const last = this.a.pop();
    if (this.a.length) {
      this.a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.a.length && this.less(l, m)) m = l;
        if (r < this.a.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
}

/**
 * Replay a client strategy.
 * @returns {{ rows, rejected429, failed, chatP95Wait, batchDoneAt, ... }}
 */
export function runRateLimits({ client = 'none', limits = LIMITS, maxRetries = 8, base = 1, cap = 32, requests } = {}) {
  const reqs = requests ?? rateTraffic();
  const rpm = createBucket((limits.rpm / 60) * limits.burstSeconds, limits.rpm / 60);
  const itpm = createBucket((limits.itpm / 60) * limits.burstSeconds, limits.itpm / 60);
  let seq = 0;
  const heap = new Heap();
  reqs.forEach((r) => heap.push({ t: r.arrival, seq: seq++, req: r, attempt: 0 }));
  const rows = new Map();
  let rejected = 0;
  // client-side limiter: our own copy of the buckets, and a queue with chat first
  const mine = client === 'limiter' ? { rpm: createBucket((limits.rpm / 60) * limits.burstSeconds, limits.rpm / 60), itpm: createBucket((limits.itpm / 60) * limits.burstSeconds, limits.itpm / 60) } : null;
  const waiting = [];
  const drain = (t) => {
    // send queued requests while our buckets allow, chat first
    waiting.sort((a, b) => (a.req.kind === b.req.kind ? a.req.arrival - b.req.arrival : a.req.kind === 'chat' ? -1 : 1));
    while (waiting.length) {
      const w = waiting[0];
      if (mine.rpm.waitFor(t, 1) > 0 || mine.itpm.waitFor(t, w.req.inputTokens) > 0) break;
      mine.rpm.take(t, 1);
      mine.itpm.take(t, w.req.inputTokens);
      waiting.shift();
      send(w.req, t, w.attempt);
    }
    if (waiting.length) {
      const w = waiting[0];
      const dt = Math.max(mine.rpm.waitFor(t, 1), mine.itpm.waitFor(t, w.req.inputTokens), 0.001);
      heap.push({ t: t + dt, seq: seq++, tick: true });
    }
  };
  const send = (req, t, attempt) => {
    const okR = rpm.waitFor(t, 1) === 0;
    const okT = itpm.waitFor(t, req.inputTokens) === 0;
    if (okR && okT) {
      rpm.take(t, 1);
      itpm.take(t, req.inputTokens);
      rows.set(req.id, { id: req.id, kind: req.kind, arrival: req.arrival, sentAt: t, ok: true, attempts: attempt + 1 });
      return;
    }
    rejected += 1;
    const retryAfter = Math.ceil(Math.max(rpm.waitFor(t, 1), itpm.waitFor(t, req.inputTokens)));
    let delay = null;
    if (client === 'immediate' && attempt < 10) delay = 0.05;
    else if (client === 'backoff' && attempt < maxRetries) delay = Math.min(cap, base * 2 ** attempt);
    else if (client === 'jitter' && attempt < maxRetries) delay = uniform('jitter', req.id, attempt) * Math.min(cap, base * 2 ** attempt);
    else if ((client === 'retry-after' || client === 'limiter') && attempt < maxRetries) delay = Math.max(1, retryAfter);
    if (delay === null) rows.set(req.id, { id: req.id, kind: req.kind, arrival: req.arrival, ok: false, attempts: attempt + 1 });
    else heap.push({ t: t + delay, seq: seq++, req, attempt: attempt + 1 });
  };
  while (heap.size) {
    const ev = heap.pop();
    if (mine) {
      if (!ev.tick) waiting.push(ev);
      drain(ev.t);
      continue;
    }
    send(ev.req, ev.t, ev.attempt);
  }
  const all = [...rows.values()];
  const ok = all.filter((r) => r.ok);
  const chatWaits = ok.filter((r) => r.kind === 'chat').map((r) => r.sentAt - r.arrival);
  const batchOk = ok.filter((r) => r.kind === 'batch');
  return {
    client,
    rows: all,
    requests: all.length,
    succeeded: ok.length,
    failed: all.length - ok.length,
    failedChat: all.filter((r) => !r.ok && r.kind === 'chat').length,
    rejected429: rejected,
    attempts: sum(all.map((r) => r.attempts)),
    chatP50Wait: pct(chatWaits, 50),
    chatP95Wait: pct(chatWaits, 95),
    chatMaxWait: chatWaits.length ? Math.max(...chatWaits) : 0,
    batchDoneAt: batchOk.length ? Math.max(...batchOk.map((r) => r.sentAt)) : null,
  };
}

let memo = null;
export function rateComparison() {
  memo ??= Object.keys(CLIENTS).map((c) => runRateLimits({ client: c }));
  return memo;
}

export const RATE_CODE = ['provider: token buckets for requests and input tokens, refilled every instant', 'request over a limit → 429 with retry-after', 'client: wait (backoff with jitter, or retry-after) and try again, up to a limit', 'better: a limiter in your own code keeps you under the limits', 'and a priority queue sends chat before batch work'];

/** Trace: the clients one by one on the same burst. */
export function traceRateLimits() {
  const runs = rateComparison();
  const steps = [];
  const seen = [];
  for (const r of runs) {
    seen.push({ client: r.client, label: CLIENTS[r.client], failed: r.failed, failedChat: r.failedChat, rejected429: r.rejected429, chatP95Wait: r.chatP95Wait, batchDoneAt: r.batchDoneAt });
    steps.push(
      makeStep({
        state: { rows: [...seen], limits: LIMITS },
        operation: CLIENTS[r.client],
        codeLine: r.client === 'limiter' ? 5 : r.client === 'none' ? 2 : 3,
        highlights: [r.client],
        metrics: { failed: r.failed, '429 responses': r.rejected429, 'chat p95 wait': `${r.chatP95Wait.toFixed(1)} s`, 'batch done at': r.batchDoneAt ? `${Math.round(r.batchDoneAt)} s` : '–' },
        explanation: `${CLIENTS[r.client]}: ${r.failed} of ${r.requests} requests never got through (${r.failedChat} of them chat), the provider answered ${r.rejected429.toLocaleString('en-US')} times with 429, and chat users\u2019 p95 wait before their request was accepted was ${r.chatP95Wait.toFixed(1)} s.`,
      }),
    );
  }
  return { steps, result: runs };
}

export { round };
