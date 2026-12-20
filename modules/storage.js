// Browser wrapper around engine/store-core.js. All reads and writes of
// LocalStorage go through here so that a missing, full, blocked or corrupted
// store never breaks the app.

import { STORAGE_KEY, parseStored, serializeState, createDefaultState } from '../engine/store-core.js';

/** @type {Storage | null} */
let backend = null;
try {
  backend = globalThis.localStorage ?? null;
  // Safari private mode and some embedded browsers throw on first write.
  backend?.setItem('__ai_learn_probe__', '1');
  backend?.removeItem('__ai_learn_probe__');
} catch {
  backend = null;
}

const loaded = parseStored(safeGet());
let state = loaded.state;
// Never overwrite data written by a newer version of the app.
const readOnly = loaded.status === 'newer-version';
// A corrupted value is kept under a backup key so it isn't silently lost.
if (loaded.status === 'corrupted') {
  try {
    backend?.setItem(`${STORAGE_KEY}:corrupted-backup`, safeGet() ?? '');
  } catch {
    /* ignore */
  }
}

const listeners = new Set();

function safeGet() {
  try {
    return backend?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** How loading went: 'empty' | 'ok' | 'migrated' | 'newer-version' | 'invalid' | 'corrupted'. */
export const loadStatus = loaded.status;
/** False when LocalStorage is unavailable; progress then lasts for this tab only. */
export const isPersistent = backend !== null && !readOnly;

/** Read-only snapshot of the current state. */
export function getState() {
  return state;
}

/**
 * Apply an update function to a copy of the state, then persist it.
 * @param {(draft: any) => void} mutate
 */
export function update(mutate) {
  const draft = structuredClone(state);
  mutate(draft);
  state = JSON.parse(serializeState(draft));
  if (isPersistent) {
    try {
      backend.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Quota exceeded or storage revoked: keep working in memory.
    }
  }
  for (const fn of listeners) fn(state);
}

/** Replace everything (import or reset). `next` must already be a valid, normalised state. */
export function replaceState(next) {
  update((draft) => {
    for (const k of Object.keys(draft)) delete draft[k];
    Object.assign(draft, structuredClone(next));
  });
}

/** Forget all progress, bookmarks and saved code (keeps nothing). */
export function resetState() {
  replaceState(createDefaultState());
}

/** @param {(state: any) => void} fn @returns {() => void} unsubscribe */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
