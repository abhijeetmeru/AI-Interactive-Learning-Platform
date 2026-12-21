// Pure logic for the app's persisted state (no DOM, no localStorage).
// The browser wrapper lives in /modules/storage.js.
//
// One versioned key holds everything. Older shapes are upgraded by the
// MIGRATIONS table; missing, corrupted or unknown data falls back to defaults
// without throwing, and reports what happened so the UI can tell the learner.

import { isCardRecord } from './revision.js';

export const STORAGE_KEY = 'ai-learn:v1';
export const CURRENT_VERSION = 2;

const THEMES = ['system', 'light', 'dark'];

/** A fresh state object. Always returns a new object. */
export function createDefaultState() {
  return {
    version: CURRENT_VERSION,
    settings: { theme: 'system' },
    progress: { lessons: {}, quizzes: {}, exercises: {}, projects: {} },
    bookmarks: [],
    recent: [],
    activityDays: [],
    playground: {},
    revision: { cards: {}, checklist: [] },
  };
}

/**
 * Upgrades from version N to N+1. Version 0 means "no version field", i.e.
 * a hand-edited or pre-release object; it is normalised into version 1.
 * @type {Record<number, (s: any) => any>}
 */
export const MIGRATIONS = {
  0: (s) => ({ ...s, version: 1 }),
  // Milestone 8: Revision Mode keeps flashcard boxes and ticked checklist items.
  1: (s) => ({ ...s, version: 2, revision: { cards: {}, checklist: [] } }),
};

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Coerce a (possibly partial) state of the current version into a valid shape,
 * keeping every valid field and replacing invalid ones with defaults.
 */
export function normalizeState(input) {
  const d = createDefaultState();
  if (!isPlainObject(input)) return d;
  const settings = isPlainObject(input.settings) ? input.settings : {};
  const progress = isPlainObject(input.progress) ? input.progress : {};
  const pick = (v) => (isPlainObject(v) ? v : {});
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return {
    version: CURRENT_VERSION,
    settings: { theme: THEMES.includes(settings.theme) ? settings.theme : d.settings.theme },
    progress: {
      lessons: pick(progress.lessons),
      quizzes: pick(progress.quizzes),
      exercises: pick(progress.exercises),
      projects: pick(progress.projects),
    },
    bookmarks: strings(input.bookmarks),
    recent: strings(input.recent),
    activityDays: strings(input.activityDays),
    playground: pick(input.playground),
    revision: {
      cards: Object.fromEntries(Object.entries(pick(input.revision?.cards)).filter(([, r]) => isCardRecord(r)).map(([k, r]) => [k, { box: r.box, due: r.due }])),
      checklist: [...new Set(strings(input.revision?.checklist))],
    },
  };
}

/**
 * Bring any stored object up to CURRENT_VERSION.
 * @returns {{ state: object, status: 'ok' | 'migrated' | 'newer-version' | 'invalid' }}
 */
export function migrate(input) {
  if (!isPlainObject(input)) return { state: createDefaultState(), status: 'invalid' };
  let version = Number.isInteger(input.version) ? input.version : 0;
  if (version > CURRENT_VERSION) {
    // Written by a newer build of the app. Don't guess: use defaults and let
    // the caller avoid overwriting the newer data.
    return { state: createDefaultState(), status: 'newer-version' };
  }
  let s = input;
  const startVersion = version;
  while (version < CURRENT_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return { state: createDefaultState(), status: 'invalid' };
    s = step(s);
    version += 1;
  }
  return { state: normalizeState(s), status: version === startVersion ? 'ok' : 'migrated' };
}

/**
 * Parse the raw string read from storage.
 * @param {string | null | undefined} raw
 * @returns {{ state: object, status: 'empty' | 'ok' | 'migrated' | 'newer-version' | 'invalid' | 'corrupted' }}
 */
export function parseStored(raw) {
  if (raw == null || raw === '') return { state: createDefaultState(), status: 'empty' };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { state: createDefaultState(), status: 'corrupted' };
  }
  return migrate(data);
}

/** @param {object} state */
export function serializeState(state) {
  return JSON.stringify(normalizeState(state));
}
