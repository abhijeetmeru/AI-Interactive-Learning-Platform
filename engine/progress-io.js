// Export, import and summarise saved progress. Pure: the page does the file
// reading and downloading. Imported text is untrusted, so it is parsed,
// migrated, normalised and sanitised before it can replace anything.

import { migrate, createDefaultState } from './store-core.js';

export const EXPORT_FORMAT = 'ai-learn-export';
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** What an export file contains. */
export function buildExport(state, now = new Date()) {
  return { format: EXPORT_FORMAT, exportedAt: now.toISOString(), data: state };
}

/** Counts shown before the learner confirms an import or a reset. */
export function summarizeState(state) {
  return {
    lessons: Object.keys(state.progress.lessons).length,
    exercises: Object.keys(state.progress.exercises).length,
    quizzes: Object.keys(state.progress.quizzes).length,
    projects: Object.keys(state.progress.projects).length,
    bookmarks: state.bookmarks.length,
    activeDays: new Set(state.activityDays).size,
    revisionCards: Object.keys(state.revision?.cards ?? {}).length,
  };
}

/**
 * @param {string} text file contents
 * @returns {{ ok: true, state: object, summary: ReturnType<typeof summarizeState>, migrated: boolean } | { ok: false, error: string }}
 */
export function parseImport(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, error: 'The file is empty.' };
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'The file is too large to be a progress export (over 5 MB).' };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON, so it cannot be a progress export.' };
  }
  const data = isPlainObject(parsed) && parsed.format === EXPORT_FORMAT ? parsed.data : parsed;
  if (!isPlainObject(data) || !isPlainObject(data.progress)) return { ok: false, error: 'This does not look like a progress export (no progress data found).' };
  const { state, status } = migrate(data);
  if (status === 'newer-version') return { ok: false, error: 'This file was exported by a newer version of the app. Update the app, then import it again.' };
  if (status === 'invalid') return { ok: false, error: 'This file could not be read as progress from this app.' };
  // Saved code must be text; anything else would break the editors that load it.
  const playground = Object.fromEntries(Object.entries(state.playground).filter(([, v]) => typeof v === 'string'));
  const clean = { ...createDefaultState(), ...state, playground };
  return { ok: true, state: clean, summary: summarizeState(clean), migrated: status === 'migrated' };
}
