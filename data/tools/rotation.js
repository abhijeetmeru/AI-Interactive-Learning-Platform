// Key-rotation lesson data: three services that use the same Acme API key and
// reload their configuration on different schedules, and an inventory of keys
// with their ages. Times are minutes from the start of the simulation. All
// names and numbers are invented.

export const ROTATION_CLIENTS = Object.freeze([
  { name: 'web-api', refreshEveryMin: 5, offset: 2, rpm: 20 },
  { name: 'order-worker', refreshEveryMin: 15, offset: 7, rpm: 6 },
  { name: 'nightly-report', refreshEveryMin: 30, offset: 20, rpm: 2 },
]);

export const ROTATION_DEFAULTS = Object.freeze({ durationMin: 60, rotateAt: 10, attackerRpm: 30 });

/** Keys in the Acme account on 2026-12-21 (ids and dates invented). */
export const KEY_INVENTORY = Object.freeze([
  { id: 'key-web-2026-10', owner: 'web-api', created: '2026-10-01', lastUsed: '2026-12-21' },
  { id: 'key-worker-2026-06', owner: 'order-worker', created: '2026-06-15', lastUsed: '2026-12-21' },
  { id: 'key-report-2025-12', owner: 'nightly-report', created: '2025-12-02', lastUsed: '2026-12-20' },
  { id: 'key-hackathon-2026-03', owner: 'nobody (hackathon demo)', created: '2026-03-09', lastUsed: '2026-03-10' },
]);
