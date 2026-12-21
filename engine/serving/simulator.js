// A step-by-step simulator of an LLM serving engine, used by the Module 18
// lessons on throughput, vLLM, continuous batching, PagedAttention and
// prefix caching.
//
// Time advances one engine step at a time. In each step the scheduler picks
// which requests run and how many tokens each processes (a chunk of prompt,
// or one new token), the step takes the time the performance model in
// hardware.js gives for that batch, and every request that finished its
// prompt or decoded a token gets a new output token at the end of the step.
//
// Policies:
//   static      request-level batching: take up to maxNumSeqs waiting
//               requests, prefill them together (padded to the longest
//               prompt), decode until the LONGEST one finishes; new arrivals
//               wait for the whole batch (as Orca describes).
//   continuous  iteration-level scheduling (Orca, vLLM): every step, running
//               requests decode first, then waiting requests are admitted
//               while there is a free sequence slot, token budget and memory.
//               With chunkedPrefill a long prompt is split across steps so it
//               fits the token budget (maxBatchedTokens).
// KV-cache memory:
//   contiguous  reserve one contiguous range per request for prompt +
//               max_tokens when it is admitted, as Orca does; first-fit, so
//               freed ranges leave holes (external fragmentation).
//   paged       blocks of blockSize tokens allocated as needed (PagedAttention);
//               when blocks run out the newest running request is preempted
//               and later recomputed (vLLM V1's default), and with
//               prefixCaching full blocks are found again by a hash of their
//               tokens and everything before them (vLLM's design).
//
// Request: { id, arrival (ms), promptTokens, outputTokens, maxTokens?, parts?: [source, tokens][] }.
// `parts` names where each prompt token comes from; two requests whose
// prompts start with the same parts share a prefix.

import { stepTime, kvCapacity, MODEL } from './hardware.js';
import { percentile, mean } from '../agent-ops/latency.js';
import { hashString } from '../random.js';

export const SIM_DEFAULTS = Object.freeze({
  gpu: 'gpu-24',
  policy: 'continuous',
  maxNumSeqs: 256,
  maxBatchedTokens: 2048,
  chunkedPrefill: true,
  memory: 'paged',
  blockSize: 16,
  gpuMemoryUtilization: 0.9,
  maxModelLen: 8192,
  prefixCaching: false,
  kvTokens: null,
  recordSteps: false,
  maxSteps: 400000,
});

// ---------- contiguous allocator (first fit over token slots) ----------
function contiguousAllocator(capacity) {
  let free = [{ start: 0, len: capacity }];
  return {
    alloc(len) {
      const i = free.findIndex((r) => r.len >= len);
      if (i < 0) return null;
      const r = free[i];
      const out = { start: r.start, len };
      if (r.len === len) free.splice(i, 1);
      else free[i] = { start: r.start + len, len: r.len - len };
      return out;
    },
    release({ start, len }) {
      free.push({ start, len });
      free.sort((a, b) => a.start - b.start);
      const merged = [];
      for (const r of free) {
        const last = merged.at(-1);
        if (last && last.start + last.len === r.start) last.len += r.len;
        else merged.push({ ...r });
      }
      free = merged;
    },
    get freeTokens() {
      return free.reduce((s, r) => s + r.len, 0);
    },
    get largestHole() {
      return free.reduce((m, r) => Math.max(m, r.len), 0);
    },
    get holes() {
      return free.map((r) => ({ ...r }));
    },
  };
}

// ---------- paged allocator with an LRU free queue and a hash → block map ----------
function pagedAllocator(numBlocks, prefixCaching) {
  const blocks = Array.from({ length: numBlocks }, (_, id) => ({ id, hash: null, ref: 0 }));
  const freeQ = new Map(blocks.map((b) => [b.id, true])); // insertion order = queue order (head first)
  const cached = new Map();
  let evictions = 0;
  return {
    blocks,
    cached,
    get free() {
      return freeQ.size;
    },
    get evictions() {
      return evictions;
    },
    pop() {
      const it = freeQ.keys().next();
      if (it.done) return null;
      const b = blocks[it.value];
      freeQ.delete(b.id);
      if (b.hash !== null) {
        if (cached.get(b.hash) === b.id) cached.delete(b.hash);
        b.hash = null;
        evictions += 1;
      }
      b.ref = 1;
      return b.id;
    },
    touch(id) {
      const b = blocks[id];
      b.ref += 1;
      if (b.ref === 1) freeQ.delete(id);
    },
    /** Release a request's blocks: last block first, so it is evicted first. */
    release(ids) {
      for (let k = ids.length - 1; k >= 0; k--) {
        const b = blocks[ids[k]];
        b.ref -= 1;
        if (b.ref === 0) {
          if (!prefixCaching && b.hash !== null) b.hash = null;
          freeQ.set(b.id, true);
        }
      }
    },
    register(id, hash) {
      if (!prefixCaching || cached.has(hash)) return false;
      cached.set(hash, id);
      blocks[id].hash = hash;
      return true;
    },
    lookup(hash) {
      return prefixCaching ? cached.get(hash) : undefined;
    },
  };
}

/** Token sources of positions [from, to) of a request (prompt parts, then generated tokens). */
function segments(req, from, to) {
  const segs = [];
  let pos = 0;
  for (const [src, len] of req.parts) {
    const a = Math.max(from, pos);
    const b = Math.min(to, pos + len);
    if (a < b) segs.push(`${src}@${a - pos}-${b - pos}`);
    pos += len;
  }
  if (to > pos) segs.push(`gen:${req.id}@${Math.max(from, pos) - pos}-${to - pos}`);
  return segs.join(',');
}

/** Hash of block j: its tokens plus the hash of everything before it. */
function blockHash(req, j, B) {
  const salt = req.salt ?? '';
  req.hashes ??= [];
  while (req.hashes.length <= j) {
    const k = req.hashes.length;
    const parent = k === 0 ? `root${salt}` : req.hashes[k - 1];
    req.hashes.push(hashString(`${parent}|${segments(req, k * B, (k + 1) * B)}`).toString(36) + `.${k}`);
  }
  return req.hashes[j];
}

const stats = (xs) => (xs.length ? { mean: mean(xs), p50: percentile(xs, 50), p95: percentile(xs, 95), p99: percentile(xs, 99), max: Math.max(...xs) } : { mean: 0, p50: 0, p95: 0, p99: 0, max: 0 });

/**
 * Run the simulation.
 * @param {object[]} requests
 * @param {Partial<typeof SIM_DEFAULTS>} options
 */
export function simulate(requests, options = {}) {
  const o = { ...SIM_DEFAULTS, ...options };
  const B = o.blockSize;
  const capacityTokens = o.kvTokens ?? kvCapacity({ gpu: o.gpu, gpuMemoryUtilization: o.gpuMemoryUtilization }).tokens;
  const paged = o.memory === 'paged';
  const numBlocks = Math.floor(capacityTokens / B);
  const pool = paged ? pagedAllocator(numBlocks, o.prefixCaching) : null;
  const cont = paged ? null : contiguousAllocator(capacityTokens);
  const reqs = requests
    .map((r, i) => ({
      ...r,
      i,
      parts: r.parts ?? [[`prompt-${r.id}`, r.promptTokens]],
      maxTokens: r.maxTokens ?? o.maxModelLen - r.promptTokens,
      status: 'pending',
      promptLen: r.promptTokens,
      computed: 0,
      generated: 0,
      blocks: [],
      registered: 0,
      reservation: null,
      firstScheduledAt: null,
      firstTokenAt: null,
      lastTokenAt: null,
      finishedAt: null,
      preemptions: 0,
      cachedTokens: 0,
      gaps: [],
    }))
    .sort((a, b) => a.arrival - b.arrival || a.i - b.i);
  const pending = [...reqs];
  const waiting = [];
  let running = [];
  let t = pending.length ? pending[0].arrival : 0;
  const steps = [];
  let busyMs = 0;
  let batchTime = 0;
  let wasteTime = 0;
  let allocTime = 0;
  let preemptions = 0;
  let paddingTokens = 0;
  let prefillComputed = 0;
  let fragmentationBlocks = 0;
  let peakRunning = 0;
  let peakUsage = 0;
  let stepCount = 0;
  let staticBatch = null;

  const reserveLen = (r) => Math.min(r.promptTokens + r.maxTokens, o.maxModelLen);
  const tokensHeld = (r) => r.computed;
  const allocatedOf = (r) => (paged ? r.blocks.length * B : r.reservation ? r.reservation.len : 0);

  function ensure(r, tokens) {
    const need = Math.ceil(tokens / B) - r.blocks.length;
    if (need <= 0) return true;
    if (need > pool.free) return false;
    for (let k = 0; k < need; k++) r.blocks.push(pool.pop());
    return true;
  }
  function registerFull(r) {
    if (!paged) return;
    const full = Math.floor(r.computed / B);
    for (let j = r.registered; j < full; j++) pool.register(r.blocks[j], blockHash(r, j, B));
    r.registered = Math.max(r.registered, full);
  }
  function releaseMemory(r) {
    if (paged) pool.release(r.blocks);
    else if (r.reservation) cont.release(r.reservation);
    r.blocks = [];
    r.registered = 0;
    r.reservation = null;
  }
  function preempt(r) {
    releaseMemory(r);
    r.computed = 0;
    r.promptLen = r.promptTokens + r.generated;
    r.preemptions += 1;
    preemptions += 1;
    r.status = 'waiting';
    running = running.filter((x) => x !== r);
    waiting.unshift(r);
  }
  function prefixLookup(r) {
    if (!paged || !o.prefixCaching || r.computed > 0) return;
    const maxBlocks = Math.floor((r.promptLen - 1) / B);
    for (let j = 0; j < maxBlocks; j++) {
      const id = pool.lookup(blockHash(r, j, B));
      if (id === undefined) break;
      pool.touch(id);
      r.blocks.push(id);
    }
    r.computed = r.blocks.length * B;
    r.registered = r.blocks.length;
    r.hitThisAdmission = r.computed;
  }
  function undoLookup(r) {
    if (!paged) return;
    pool.release(r.blocks);
    r.blocks = [];
    r.computed = 0;
    r.registered = 0;
    r.hitThisAdmission = 0;
  }

  function scheduleContinuous() {
    let budget = o.chunkedPrefill ? o.maxBatchedTokens : Math.max(o.maxBatchedTokens, o.maxModelLen);
    const sched = [];
    let preempted = false;
    for (const r of [...running]) {
      if (r.status !== 'running') continue;
      const remaining = r.promptLen - r.computed;
      let n;
      if (remaining > 0) n = o.chunkedPrefill ? Math.min(remaining, budget) : remaining <= budget ? remaining : 0;
      else n = budget >= 1 ? 1 : 0;
      if (n === 0) continue;
      if (paged) {
        while (!ensure(r, r.computed + n)) {
          const victim = running.at(-1);
          preempt(victim);
          preempted = true;
          if (victim === r) break;
        }
        if (r.status !== 'running') continue;
      }
      sched.push({ r, n, kind: remaining > 0 ? 'prefill' : 'decode', start: r.computed });
      budget -= n;
    }
    if (!preempted) {
      while (waiting.length && running.length < o.maxNumSeqs && budget > 0) {
        const r = waiting[0];
        prefixLookup(r);
        const remaining = r.promptLen - r.computed;
        const n = o.chunkedPrefill ? Math.min(remaining, budget) : remaining;
        if (n > budget) {
          undoLookup(r);
          break;
        }
        if (paged) {
          if (!ensure(r, r.computed + n)) {
            undoLookup(r);
            break;
          }
        } else {
          const len = reserveLen(r);
          const got = cont.alloc(len);
          if (!got) {
            if (cont.freeTokens >= len) fragmentationBlocks += 1;
            break;
          }
          r.reservation = got;
        }
        waiting.shift();
        r.status = 'running';
        running.push(r);
        r.firstScheduledAt ??= t;
        r.cachedTokens += r.hitThisAdmission ?? 0;
        r.hitThisAdmission = 0;
        sched.push({ r, n, kind: 'prefill', start: r.computed });
        budget -= n;
      }
    }
    return sched;
  }

  function scheduleStatic() {
    if (!staticBatch) {
      const batch = [];
      while (waiting.length && batch.length < o.maxNumSeqs) {
        const r = waiting[0];
        if (paged) {
          if (!ensure(r, r.promptLen + r.outputTokens)) break;
        } else {
          const got = cont.alloc(reserveLen(r));
          if (!got) break;
          r.reservation = got;
        }
        waiting.shift();
        r.status = 'running';
        r.firstScheduledAt ??= t;
        batch.push(r);
      }
      if (!batch.length) return [];
      running = batch;
      const longest = Math.max(...batch.map((r) => r.promptLen));
      staticBatch = { members: batch, longest };
      paddingTokens += batch.reduce((s, r) => s + (longest - r.promptLen), 0);
      return batch.map((r) => ({ r, n: r.promptLen, padded: longest, kind: 'prefill', start: 0 }));
    }
    // decode: every member runs, finished ones as padding, until the longest is done
    return staticBatch.members.map((r) => ({ r, n: 1, kind: r.status === 'running' ? 'decode' : 'padding', start: r.computed }));
  }

  while ((pending.length || waiting.length || running.length) && stepCount < o.maxSteps) {
    while (pending.length && pending[0].arrival <= t) {
      const r = pending.shift();
      r.status = 'waiting';
      waiting.push(r);
    }
    if (!running.length && !waiting.length) {
      t = pending[0].arrival;
      continue;
    }
    const sched = o.policy === 'static' ? scheduleStatic() : scheduleContinuous();
    if (!sched.length) {
      if (!running.length && waiting.length) {
        // nothing can ever fit this request
        const r = waiting.shift();
        undoLookup(r);
        r.status = 'rejected';
        continue;
      }
      if (pending.length) {
        t = Math.max(t, pending[0].arrival);
        continue;
      }
      break;
    }
    const prefillChunks = sched.filter((s) => s.kind === 'prefill').map((s) => ({ start: s.start, tokens: s.padded ?? s.n }));
    const decodes = sched.filter((s) => s.kind === 'decode' || s.kind === 'padding').map((s) => s.start);
    if (o.policy === 'static') paddingTokens += sched.filter((s) => s.kind === 'padding').length;
    const st = stepTime({ prefill: prefillChunks, decode: decodes }, { gpu: o.gpu });
    const t0 = t;
    t += st.ms;
    busyMs += st.ms;
    stepCount += 1;
    const finishedNow = [];
    for (const s of sched) {
      const r = s.r;
      if (s.kind === 'padding') continue;
      if (s.kind === 'prefill') prefillComputed += s.n;
      r.computed += s.n;
      if (r.computed >= r.promptLen) {
        // the step that completes the prompt (or a decode step) samples one new token
        r.generated += 1;
        if (r.firstTokenAt === null) r.firstTokenAt = t;
        else r.gaps.push(t - r.lastTokenAt);
        r.lastTokenAt = t;
        if (r.generated >= r.outputTokens) {
          r.status = 'done';
          r.finishedAt = t;
          finishedNow.push(r);
        }
      }
      registerFull(r);
    }
    const decodingSeqs = sched.filter((s) => s.kind === 'decode').length;
    const used = running.reduce((acc, r) => acc + tokensHeld(r), 0);
    const allocated = running.reduce((acc, r) => acc + allocatedOf(r), 0);
    batchTime += decodingSeqs * st.ms;
    wasteTime += (allocated - used) * st.ms;
    allocTime += allocated * st.ms;
    peakRunning = Math.max(peakRunning, running.filter((r) => r.status === 'running').length);
    peakUsage = Math.max(peakUsage, allocated / capacityTokens);
    if (o.recordSteps === 'light') {
      steps.push({ t, ms: st.ms, running: running.filter((r) => r.status === 'running').length, waiting: waiting.length, used, allocated, capacity: capacityTokens, preemptions, finished: finishedNow.length, prefillTokens: prefillChunks.reduce((a, c) => a + c.tokens, 0), decodeTokens: decodes.length });
    } else if (o.recordSteps) {
      steps.push({
        t0,
        t,
        ms: st.ms,
        bound: st.bound,
        batch: sched.map((s) => ({ id: s.r.id, kind: s.kind, tokens: s.kind === 'prefill' ? s.padded ?? s.n : 1, real: s.kind === 'padding' ? 0 : s.n })),
        finished: finishedNow.map((r) => r.id),
        waiting: waiting.map((r) => r.id),
        running: running.filter((r) => r.status === 'running').map((r) => r.id),
        used,
        allocated,
        capacity: capacityTokens,
        freeBlocks: paged ? pool.free : null,
        memory: paged
          ? running.map((r) => ({ id: r.id, blocks: [...r.blocks], tokens: r.computed }))
          : running.filter((r) => r.reservation).map((r) => ({ id: r.id, start: r.reservation.start, len: r.reservation.len, tokens: r.computed })),
        holes: paged ? null : cont.holes,
      });
    }
    if (o.policy === 'static') {
      if (staticBatch && staticBatch.members.every((r) => r.status === 'done')) {
        for (const r of staticBatch.members) releaseMemory(r);
        staticBatch = null;
        running = [];
      }
    } else {
      for (const r of finishedNow) releaseMemory(r);
      running = running.filter((r) => r.status === 'running');
    }
  }

  const done = reqs.filter((r) => r.status === 'done');
  const outputTokens = done.reduce((s, r) => s + r.outputTokens, 0);
  const firstArrival = reqs.length ? reqs[0].arrival : 0;
  const end = done.length ? Math.max(...done.map((r) => r.finishedAt)) : t;
  const duration = end - firstArrival;
  const ttft = done.map((r) => r.firstTokenAt - r.arrival);
  const e2e = done.map((r) => r.finishedAt - r.arrival);
  const queue = done.map((r) => r.firstScheduledAt - r.arrival);
  const gaps = done.flatMap((r) => r.gaps);
  const tpot = done.filter((r) => r.outputTokens > 1).map((r) => (r.finishedAt - r.firstTokenAt) / (r.outputTokens - 1));
  const promptTokens = reqs.reduce((s, r) => s + r.promptTokens, 0);
  const cachedTokens = reqs.reduce((s, r) => s + r.cachedTokens, 0);
  return {
    options: o,
    capacityTokens,
    numBlocks: paged ? numBlocks : null,
    requests: reqs.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      arrival: r.arrival,
      promptTokens: r.promptTokens,
      outputTokens: r.outputTokens,
      queueMs: r.firstScheduledAt === null ? null : r.firstScheduledAt - r.arrival,
      ttftMs: r.firstTokenAt === null ? null : r.firstTokenAt - r.arrival,
      e2eMs: r.finishedAt === null ? null : r.finishedAt - r.arrival,
      tpotMs: r.finishedAt === null || r.outputTokens < 2 ? null : (r.finishedAt - r.firstTokenAt) / (r.outputTokens - 1),
      preemptions: r.preemptions,
      cachedTokens: r.cachedTokens,
      firstTokenAt: r.firstTokenAt,
      finishedAt: r.finishedAt,
    })),
    summary: {
      requests: reqs.length,
      completed: done.length,
      rejected: reqs.filter((r) => r.status === 'rejected').length,
      steps: stepCount,
      durationMs: duration,
      outputTokens,
      throughput: duration > 0 ? (outputTokens / duration) * 1000 : 0,
      requestsPerSecond: duration > 0 ? (done.length / duration) * 1000 : 0,
      ttft: stats(ttft),
      e2e: stats(e2e),
      queue: stats(queue),
      itl: stats(gaps),
      tpot: stats(tpot),
      avgDecodeBatch: busyMs ? batchTime / busyMs : 0,
      peakRunning,
      peakUsage,
      wasteShare: allocTime ? wasteTime / allocTime : 0,
      preemptions,
      fragmentationBlocks,
      paddingTokens,
      prefillComputed,
      promptTokens,
      cachedTokens,
      prefixHitRate: promptTokens ? cachedTokens / promptTokens : 0,
      evictions: paged ? pool.evictions : 0,
      busyMs,
    },
    steps,
  };
}

export { stats as summaryStats };
