// API key rotation, simulated minute by minute. A new key is published; each
// service picks it up the next time it reloads its configuration; the old key
// is revoked either at once ("hard cut") or after an overlap window. Requests
// made with a key that is not valid at that minute fail. Optionally an
// attacker holds the old key from some minute on. Everything is computed, so
// the lesson's numbers come from here.

import { makeStep } from '../trace.js';
import { ROTATION_CLIENTS, ROTATION_DEFAULTS, KEY_INVENTORY } from '../../data/tools/rotation.js';

/** First minute at or after `t` when a client reloads its configuration. */
export const nextReload = (client, t) => (t <= client.offset ? client.offset : client.offset + Math.ceil((t - client.offset) / client.refreshEveryMin) * client.refreshEveryMin);

/** The shortest overlap (minutes) with no failed requests: until the slowest client has reloaded. */
export const minimumOverlap = (clients, rotateAt) => Math.max(0, ...clients.map((c) => nextReload(c, rotateAt) - rotateAt));

/**
 * Simulate a rotation.
 * @param {{ clients?: object[], durationMin?: number, rotateAt?: number, overlapMin?: number,
 *           leakAt?: number|null, attackerRpm?: number }} o
 *   overlapMin 0 = hard cut (old key revoked when the new one is published).
 */
export function simulateRotation({ clients = ROTATION_CLIENTS, durationMin = ROTATION_DEFAULTS.durationMin, rotateAt = ROTATION_DEFAULTS.rotateAt, overlapMin = 0, leakAt = null, attackerRpm = ROTATION_DEFAULTS.attackerRpm } = {}) {
  const revokeAt = rotateAt + overlapMin;
  const valid = (key, t) => (key === 'old' ? t < revokeAt : t >= rotateAt);
  const perClient = clients.map((c) => ({ name: c.name, switchedAt: nextReload(c, rotateAt), ok: 0, failed: 0, minutes: [] }));
  const totals = { ok: 0, failed: 0, attackerOk: 0, attackerBlocked: 0 };
  let oldLastUsed = null;
  const timeline = [];
  for (let t = 0; t < durationMin; t++) {
    const row = { t, clients: [], attacker: null };
    clients.forEach((c, i) => {
      const key = t >= perClient[i].switchedAt ? 'new' : 'old';
      const good = valid(key, t);
      if (key === 'old' && good) oldLastUsed = t;
      perClient[i][good ? 'ok' : 'failed'] += c.rpm;
      totals[good ? 'ok' : 'failed'] += c.rpm;
      row.clients.push({ key, ok: good ? c.rpm : 0, failed: good ? 0 : c.rpm });
    });
    if (leakAt !== null && t >= leakAt) {
      const good = valid('old', t);
      totals[good ? 'attackerOk' : 'attackerBlocked'] += attackerRpm;
      row.attacker = { ok: good ? attackerRpm : 0, blocked: good ? 0 : attackerRpm };
    }
    timeline.push(row);
  }
  return { rotateAt, revokeAt, overlapMin, perClient: perClient.map(({ minutes, ...c }) => c), totals, oldLastUsed, timeline, minimumOverlap: minimumOverlap(clients, rotateAt) };
}

/** Sum a timeline into buckets of `size` minutes per client (for the visualization's table). */
export function bucketTimeline(sim, clients = ROTATION_CLIENTS, size = 5) {
  const buckets = [];
  for (let start = 0; start < sim.timeline.length; start += size) {
    const rows = sim.timeline.slice(start, start + size);
    buckets.push({
      start,
      end: start + rows.length - 1,
      clients: clients.map((_, i) => ({ ok: rows.reduce((n, r) => n + r.clients[i].ok, 0), failed: rows.reduce((n, r) => n + r.clients[i].failed, 0), newKey: rows.at(-1).clients[i].key === 'new' })),
      attacker: rows.some((r) => r.attacker) ? { ok: rows.reduce((n, r) => n + (r.attacker?.ok ?? 0), 0), blocked: rows.reduce((n, r) => n + (r.attacker?.blocked ?? 0), 0) } : null,
    });
  }
  return buckets;
}

/** Revoke the old key only after it has not been used for `quietMin` minutes in a row (from usage data). */
export function safeRevokeMinute(sim, quietMin = 5) {
  return sim.oldLastUsed === null ? sim.rotateAt : sim.oldLastUsed + 1 + quietMin;
}

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Which keys are older than the rotation policy allows, and which look abandoned. */
export function keyReview(keys = KEY_INVENTORY, { today = '2026-12-21', maxAgeDays = 90, unusedDays = 30 } = {}) {
  return keys.map((k) => {
    const age = daysBetween(k.created, today);
    const idle = daysBetween(k.lastUsed, today);
    const action = idle > unusedDays ? 'delete (unused)' : age > maxAgeDays ? 'rotate (too old)' : 'ok';
    return { ...k, ageDays: age, idleDays: idle, action };
  });
}

/**
 * Trace a rotation for the visualization: key events in order, with the bucketed timeline so far.
 * @param {object} o options for simulateRotation
 */
export function traceRotation(o = {}) {
  const clients = o.clients ?? ROTATION_CLIENTS;
  const sim = simulateRotation(o);
  const events = [{ t: sim.rotateAt, label: 'new key published' }];
  for (const c of sim.perClient) events.push({ t: c.switchedAt, label: `${c.name} reloads and uses the new key` });
  events.push({ t: sim.revokeAt, label: sim.overlapMin === 0 ? 'old key revoked at once (hard cut)' : `old key revoked after ${sim.overlapMin} min` });
  if (o.leakAt !== undefined && o.leakAt !== null) events.push({ t: o.leakAt, label: 'attacker starts using the leaked old key' });
  events.sort((a, b) => a.t - b.t || a.label.localeCompare(b.label));
  const steps = [];
  const upTo = (t) => ({ ...sim, timeline: sim.timeline.slice(0, Math.min(sim.timeline.length, t + 1)) });
  const sums = (t) => {
    const part = upTo(t).timeline;
    return { failed: part.reduce((n, r) => n + r.clients.reduce((m, c) => m + c.failed, 0), 0), attacker: part.reduce((n, r) => n + (r.attacker?.ok ?? 0), 0) };
  };
  const metrics = (t) => ({ minute: t, 'failed requests': sums(t).failed, 'attacker requests that worked': sums(t).attacker });
  steps.push(makeStep({ state: { kind: 'rotation', sim: { ...sim, timeline: [] }, buckets: [], clients: clients.map((c) => c.name), events: [], now: 0 }, operation: 'before the rotation', codeLine: 1, highlights: [], metrics: metrics(0), explanation: `Three services use the same key and reload their configuration every ${clients.map((c) => `${c.refreshEveryMin}`).join(', ')} minutes.` }));
  events.forEach((e, i) => {
    const t = Math.min(e.t, sim.timeline.length - 1);
    steps.push(makeStep({ state: { kind: 'rotation', sim: { ...sim, timeline: [] }, buckets: bucketTimeline(upTo(t), clients), clients: clients.map((c) => c.name), events: events.slice(0, i + 1), now: t }, operation: `minute ${e.t}: ${e.label}`, codeLine: e.label.includes('published') ? 2 : e.label.includes('revoked') ? 4 : 3, highlights: [i], metrics: metrics(t), explanation: `Minute ${e.t}: ${e.label}. So far ${sums(t).failed} requests failed${o.leakAt != null ? ` and the attacker made ${sums(t).attacker} successful requests` : ''}.` }));
  });
  const end = sim.timeline.length - 1;
  steps.push(makeStep({ state: { kind: 'rotation', sim: { ...sim, timeline: [] }, buckets: bucketTimeline(sim, clients), clients: clients.map((c) => c.name), events, now: end }, operation: 'after one hour', codeLine: 5, highlights: [], metrics: metrics(end), explanation: `${sim.totals.failed} requests failed in total. The shortest overlap with no failures here is ${sim.minimumOverlap} minutes (until the slowest service reloads).${o.leakAt != null ? ` The attacker made ${sim.totals.attackerOk} successful requests before the old key stopped working.` : ''}` }));
  return { steps, result: sim };
}
