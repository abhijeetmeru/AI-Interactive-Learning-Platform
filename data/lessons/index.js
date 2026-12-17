// Registry of built lessons: curriculum id → loader. A topic without an entry
// here is shown as "Coming later" in the roadmap. Add a lesson by creating
// data/lessons/<module>-<id>.js and registering it below.

export const LESSON_LOADERS = Object.freeze({
  orientation: () => import('./01-orientation.js'),
  tokenization: () => import('./01-tokenization.js'),
  'transformer-architecture': () => import('./01-transformer-architecture.js'),
  'self-attention': () => import('./01-self-attention.js'),
  'context-windows': () => import('./01-context-windows.js'),
  'kv-cache': () => import('./01-kv-cache.js'),
  embeddings: () => import('./04-embeddings.js'),
});

/** @param {string} id */
export const isBuilt = (id) => id in LESSON_LOADERS;

/** @param {string} id @returns {Promise<object>} */
export async function loadLesson(id) {
  const loader = LESSON_LOADERS[id];
  if (!loader) throw new Error(`Lesson "${id}" is not built yet`);
  return (await loader()).default;
}
