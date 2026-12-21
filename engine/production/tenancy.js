// Multi-tenant design (Module 19): Acme now sells its support assistant to
// two other bike shops, Velo Verde and Ridgeline Bikes (both invented). One
// system, three companies: each one's data, limits and keys must stay
// separate. This file simulates the three places that goes wrong: shared
// capacity (one tenant's bulk job slows everyone), shared data (retrieval or
// a cache that forgets the tenant), and shared bills (who used what). All
// traffic, limits and documents are invented and seeded.

import { makeStep } from '../trace.js';
import { productionTraffic } from '../../data/production/workload.js';
import { createBucket } from './rate-limits.js';
import { callCost, pct, sum, round, uniform } from './models.js';

export const TENANTS = Object.freeze({
  acme: Object.freeze({ name: 'Acme Cycles', chatShare: 0.6, weight: 6, plan: 'business' }),
  velo: Object.freeze({ name: 'Velo Verde', chatShare: 0.3, weight: 3, plan: 'standard' }),
  ridgeline: Object.freeze({ name: 'Ridgeline Bikes', chatShare: 0.1, weight: 1, plan: 'starter' }),
});

/** The shared provider limits behind the platform (illustrative). */
export const SHARED_LIMITS = Object.freeze({ rpm: 600, itpm: 300000, burstSeconds: 10 });

/** Ten minutes of chat from all three tenants (2 per second) plus Ridgeline's 600-request catalogue import at t = 120 s. */
export function tenantTraffic() {
  const chat = productionTraffic({ n: 1200, seed: 'tenants', ratePerSec: 2, tenants: { acme: 0.6, velo: 0.3, ridgeline: 0.1 } }).map((r) => ({ ...r, kind: 'chat' }));
  const bulk = Array.from({ length: 600 }, (_, i) => ({ id: `rid-import-${i + 1}`, tenant: 'ridgeline', kind: 'bulk', arrival: 120, inputTokens: 1200 + Math.floor(uniform('import', i) * 400), outputTokens: 200 }));
  return [...chat, ...bulk].sort((a, b) => a.arrival - b.arrival || a.id.localeCompare(b.id));
}

/**
 * The platform's gateway sends requests to the provider as capacity allows.
 * policy: 'fifo' (one shared queue), 'quota' (each tenant capped at its weight
 * share of the limits), 'fair' (weighted fair sharing: the tenant with the
 * least use per unit of weight goes next, chat before bulk within a tenant;
 * unused capacity is shared).
 */
export function runTenancy({ policy = 'fifo', limits = SHARED_LIMITS, dt = 0.05, horizon = 900, requests } = {}) {
  const reqs = requests ?? tenantTraffic();
  const mk = (share) => ({ rpm: createBucket((limits.rpm / 60) * limits.burstSeconds * share, (limits.rpm / 60) * share), itpm: createBucket((limits.itpm / 60) * limits.burstSeconds * share, (limits.itpm / 60) * share) });
  const global = mk(1);
  const totalWeight = sum(Object.values(TENANTS).map((x) => x.weight));
  const per = Object.fromEntries(Object.entries(TENANTS).map(([k, v]) => [k, mk(v.weight / totalWeight)]));
  const used = Object.fromEntries(Object.keys(TENANTS).map((k) => [k, 0]));
  const queue = [];
  let next = 0;
  const sent = [];
  for (let t = 0; t <= horizon && (next < reqs.length || queue.length); t = round(t + dt, 6)) {
    while (next < reqs.length && reqs[next].arrival <= t) queue.push(reqs[next++]);
    for (;;) {
      if (!queue.length) break;
      let candidates = queue;
      if (policy === 'quota') candidates = queue.filter((r) => per[r.tenant].rpm.waitFor(t, 1) === 0 && per[r.tenant].itpm.waitFor(t, r.inputTokens) === 0);
      if (!candidates.length) break;
      let pick;
      if (policy === 'fair') {
        const tenantsWaiting = [...new Set(candidates.map((r) => r.tenant))];
        tenantsWaiting.sort((a, b) => used[a] / TENANTS[a].weight - used[b] / TENANTS[b].weight || a.localeCompare(b));
        const mine = candidates.filter((r) => r.tenant === tenantsWaiting[0]);
        pick = mine.find((r) => r.kind === 'chat') ?? mine[0]; // within a tenant, chat before bulk work
      } else pick = candidates[0];
      if (global.rpm.waitFor(t, 1) > 0 || global.itpm.waitFor(t, pick.inputTokens) > 0) break;
      global.rpm.take(t, 1);
      global.itpm.take(t, pick.inputTokens);
      if (policy === 'quota') {
        per[pick.tenant].rpm.take(t, 1);
        per[pick.tenant].itpm.take(t, pick.inputTokens);
      }
      used[pick.tenant] += pick.inputTokens;
      queue.splice(queue.indexOf(pick), 1);
      sent.push({ ...pick, sentAt: t, wait: t - pick.arrival });
    }
  }
  const stats = (tenant, kind = 'chat') => {
    const w = sent.filter((r) => r.tenant === tenant && r.kind === kind).map((r) => r.wait);
    return { n: w.length, p50: pct(w, 50), p95: pct(w, 95), max: w.length ? Math.max(...w) : 0 };
  };
  const bulk = sent.filter((r) => r.kind === 'bulk');
  return {
    policy,
    sent: sent.length,
    unsent: reqs.length - sent.length,
    chat: Object.fromEntries(Object.keys(TENANTS).map((k) => [k, stats(k)])),
    importDoneAt: bulk.length === 600 ? Math.max(...bulk.map((r) => r.sentAt)) : null,
    importSent: bulk.length,
  };
}

let memo = null;
export function tenancyComparison() {
  memo ??= ['fifo', 'quota', 'fair'].map((p) => runTenancy({ policy: p }));
  return memo;
}

// ---------- data isolation ----------

/** Each tenant's own return policy (invented). */
export const TENANT_DOCS = Object.freeze([
  { id: 'acme-returns', tenant: 'acme', text: 'Acme Cycles: unused bikes can be returned within 14 days.' },
  { id: 'velo-returns', tenant: 'velo', text: 'Velo Verde: bikes can be returned within 30 days, even if ridden.' },
  { id: 'ridgeline-returns', tenant: 'ridgeline', text: 'Ridgeline Bikes: returns within 7 days, with a 10% restocking fee.' },
]);

/**
 * Retrieval for "Can I return my bike?" from each tenant's customers. The docs
 * are equally relevant, so without a tenant filter the top result is whichever
 * ranks first (simulated here as a fixed order with a small per-question jitter).
 */
export function retrievalLeaks({ filter = true, questions = 300 } = {}) {
  let leaks = 0;
  for (let i = 0; i < questions; i++) {
    const tenant = Object.keys(TENANTS)[i % 3];
    const pool = filter ? TENANT_DOCS.filter((d) => d.tenant === tenant) : TENANT_DOCS;
    const ranked = pool.map((d) => ({ d, score: 0.8 + 0.05 * uniform('rank', i, d.id) })).sort((a, b) => b.score - a.score);
    if (ranked[0].d.tenant !== tenant) leaks += 1;
  }
  return { questions, leaks };
}

/** A shared answer cache keyed by question text, with or without the tenant in the key. */
export function cacheLeaks({ tenantInKey = true, questions = 300 } = {}) {
  const cache = new Map();
  let leaks = 0;
  let hits = 0;
  for (let i = 0; i < questions; i++) {
    const tenant = Object.keys(TENANTS)[Math.floor(uniform('cache-tenant', i) * 3)];
    const key = tenantInKey ? `${tenant}|can i return my bike` : 'can i return my bike';
    if (cache.has(key)) {
      hits += 1;
      if (cache.get(key) !== tenant) leaks += 1;
    } else cache.set(key, tenant);
  }
  return { questions, hits, leaks };
}

// ---------- metering ----------

/** Cost per tenant for the chat traffic (illustrative large-model prices) and each tenant's share. */
export function tenantBill(requests = tenantTraffic()) {
  const bill = Object.fromEntries(Object.keys(TENANTS).map((k) => [k, { requests: 0, inputTokens: 0, outputTokens: 0, cost: 0 }]));
  for (const r of requests) {
    const b = bill[r.tenant];
    b.requests += 1;
    b.inputTokens += r.inputTokens;
    b.outputTokens += r.outputTokens;
    b.cost += callCost('large', r.inputTokens, r.outputTokens);
  }
  const total = sum(Object.values(bill).map((b) => b.cost));
  for (const b of Object.values(bill)) b.share = b.cost / total;
  return { bill, total };
}

export const TENANCY_CODE = ['every request carries tenant_id from the signed-in session', 'gateway: per-tenant quota, then fair sharing of what is left', 'retrieval and caches: filter and key by tenant_id', 'provider calls: per-tenant key or a cache salt per tenant', 'meter tokens per tenant; bill and alert per tenant'];

/** Trace: the three scheduling policies, then the isolation checks. */
export function traceTenancy() {
  const runs = tenancyComparison();
  const steps = [];
  const rows = [];
  const names = { fifo: 'One shared queue (first come, first served)', quota: 'Fixed quota per tenant (60/30/10%)', fair: 'Weighted fair sharing, chat first within a tenant' };
  for (const r of runs) {
    rows.push({ policy: r.policy, label: names[r.policy], acmeP95: r.chat.acme.p95, veloP95: r.chat.velo.p95, ridgelineP95: r.chat.ridgeline.p95, importDoneAt: r.importDoneAt });
    steps.push(
      makeStep({
        state: { rows: [...rows], isolation: null },
        operation: names[r.policy],
        codeLine: 2,
        highlights: [r.policy],
        metrics: { 'Acme chat p95 wait': `${r.chat.acme.p95.toFixed(1)} s`, 'Velo chat p95 wait': `${r.chat.velo.p95.toFixed(1)} s`, 'import finished': r.importDoneAt ? `${Math.round(r.importDoneAt)} s` : 'not yet' },
        explanation: `${names[r.policy]}: while Ridgeline\u2019s 600-request import runs, Acme\u2019s chat customers wait up to ${r.chat.acme.p95.toFixed(1)} s (p95) before their request is sent; the import finishes at ${r.importDoneAt ? `${Math.round(r.importDoneAt)} s` : 'after the window'}.`,
      }),
    );
  }
  const iso = { retrievalOff: retrievalLeaks({ filter: false }), retrievalOn: retrievalLeaks({ filter: true }), cacheOff: cacheLeaks({ tenantInKey: false }), cacheOn: cacheLeaks({ tenantInKey: true }) };
  steps.push(
    makeStep({
      state: { rows, isolation: iso },
      operation: 'data isolation',
      codeLine: 3,
      metrics: { 'retrieval leaks without filter': iso.retrievalOff.leaks, 'cache leaks without tenant key': iso.cacheOff.leaks },
      explanation: `Without a tenant filter, ${iso.retrievalOff.leaks} of ${iso.retrievalOff.questions} return questions were answered from another shop\u2019s policy; a cache keyed only by the question served ${iso.cacheOff.leaks} answers to the wrong shop. With tenant_id in the filter and the key, both are 0.`,
    }),
  );
  return { steps, result: { runs, iso } };
}
