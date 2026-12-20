// Route name → page module loader. Pages are loaded on demand.
// Each page module exports `render(route)` returning a PageView:
//   { title: string, main: Node, toc?: {id,title}[], aside?: Node[], destroy?: () => void }

const comingLater = () => import('./coming-later.js');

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
  glossary: comingLater,
  bookmarks: () => import('./bookmarks.js'),
  progress: () => import('./progress.js'),
  revision: comingLater,
  'not-found': () => import('./not-found.js'),
});
