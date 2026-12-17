// Light / dark / system theme. The choice is saved; "system" follows the OS
// preference and updates live when it changes. An inline script in
// index.html applies the saved theme before first paint to avoid a flash.

import { getState, update } from './storage.js';

const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
export const THEME_MODES = Object.freeze(['system', 'light', 'dark']);

/** @returns {'system' | 'light' | 'dark'} */
export function getThemeMode() {
  return getState().settings.theme;
}

/** @param {'system' | 'light' | 'dark'} mode @returns {'light' | 'dark'} */
export function resolveTheme(mode, prefersDark = media?.matches ?? false) {
  if (mode === 'light' || mode === 'dark') return mode;
  return prefersDark ? 'dark' : 'light';
}

function apply() {
  const mode = getThemeMode();
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  for (const fn of listeners) fn(mode, resolved);
}

const listeners = new Set();
/** @param {(mode: string, resolved: string) => void} fn */
export function onThemeChange(fn) {
  listeners.add(fn);
}

/** @param {'system' | 'light' | 'dark'} mode */
export function setThemeMode(mode) {
  if (!THEME_MODES.includes(mode)) return;
  update((s) => {
    s.settings.theme = mode;
  });
  apply();
}

/** Cycle system → light → dark → system. */
export function cycleTheme() {
  const i = THEME_MODES.indexOf(getThemeMode());
  setThemeMode(THEME_MODES[(i + 1) % THEME_MODES.length]);
}

export function initTheme() {
  media?.addEventListener?.('change', () => {
    if (getThemeMode() === 'system') apply();
  });
  apply();
}
