// Route name → page module loader. Pages are loaded on demand.
// Each page module exports `render(route)` returning a PageView:
//   { title: string, main: Node, toc?: {id,title}[], aside?: Node[], destroy?: () => void }


export const PAGE_LOADERS = Object.freeze({
  dashboard: () => import('./dashboard.js'),
  level: () => import('./level.js'),
  track: () => import('./track.js'),
  roadmap: () => import('./roadmap.js'),
  lesson: () => import('./lesson.js'),
  'visual-playground': () => import('./visual-playground.js'),
  'code-playground': () => import('./code-playground.js'),
  practice: () => import('./practice.js'),
  quizzes: () => import('./quizzes.js'),
  projects: () => import('./projects.js'),
  project: () => import('./project.js'),
  glossary: () => import('./glossary.js'),
  comparisons: () => import('./comparisons.js'),
  comparison: () => import('./comparison.js'),
  guides: () => import('./guides.js'),
  guide: () => import('./guide.js'),
  live: () => import('./live.js'),
  bookmarks: () => import('./bookmarks.js'),
  progress: () => import('./progress.js'),
  revision: () => import('./revision.js'),
  'not-found': () => import('./not-found.js'),
});
