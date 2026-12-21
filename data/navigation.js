// Sidebar structure. Each item names a route (see modules/router.js) and its
// params; tests check that every item resolves to a real route.

import { TRACKS } from './tracks.js';

/** @typedef {{ label: string, route: string, params?: Record<string,string>, icon: string, track?: string }} NavItem */
/** @typedef {{ heading: string, items: NavItem[], curriculum?: boolean }} NavGroup */

/** @type {readonly NavGroup[]} */
export const NAVIGATION = Object.freeze([
  {
    heading: 'Learn',
    items: [
      { label: 'Dashboard', route: 'dashboard', icon: 'home' },
      { label: 'Learning Roadmap', route: 'roadmap', icon: 'map' },
    ],
  },
  // The Curriculum menu (levels → modules → lessons, with progress) is built by
  // modules/sidebar.js from data/levels.js; this entry only places it.
  { heading: 'Curriculum', curriculum: true, items: [] },
  {
    heading: 'Browse by Track',
    items: TRACKS.map((t) => ({ label: t.name, route: 'track', params: { id: t.id }, icon: t.icon, track: t.id })),
  },
  {
    heading: 'Build & Practice',
    items: [
      { label: 'Visual Playground', route: 'visual-playground', icon: 'play' },
      { label: 'Code Playground', route: 'code-playground', icon: 'code' },
      { label: 'Practice', route: 'practice', icon: 'target' },
      { label: 'Quizzes', route: 'quizzes', icon: 'help' },
      { label: 'Projects', route: 'projects', icon: 'folder' },
      { label: 'Live Mode', route: 'live', icon: 'bolt' },
    ],
  },
  {
    heading: 'Review',
    items: [
      { label: 'Glossary', route: 'glossary', icon: 'book' },
      { label: 'Comparisons', route: 'comparisons', icon: 'columns' },
      { label: 'Decision Guides', route: 'guides', icon: 'signpost' },
      { label: 'Bookmarks', route: 'bookmarks', icon: 'bookmark' },
      { label: 'Progress', route: 'progress', icon: 'chart' },
      { label: 'Revision Mode', route: 'revision', icon: 'refresh' },
    ],
  },
]);
