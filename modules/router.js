// Hash-based router. `parseRoute` and `buildHash` are pure so they can be
// tested in Node; `startRouter` is the only part that touches `window`.
//
// URLs look like  #/track/rag   or   #/lesson/embeddings?section=visual
// Hash routing keeps the app static (any file server works), and the browser
// back button and refresh both work because the route lives in the URL.

/** Route table: name → pattern. `:param` segments capture one path segment. */
export const ROUTES = Object.freeze({
  dashboard: '/',
  roadmap: '/roadmap',
  level: '/level/:id',
  track: '/track/:id',
  lesson: '/lesson/:id',
  'visual-playground': '/visual-playground',
  'code-playground': '/code-playground',
  practice: '/practice',
  quizzes: '/quizzes',
  projects: '/projects',
  project: '/project/:id',
  glossary: '/glossary',
  comparisons: '/comparisons',
  comparison: '/comparison/:id',
  guides: '/decision-guides',
  guide: '/guide/:id',
  live: '/live',
  bookmarks: '/bookmarks',
  progress: '/progress',
  revision: '/revision',
});

const compiled = Object.entries(ROUTES).map(([name, pattern]) => ({
  name,
  pattern,
  parts: pattern.split('/').filter(Boolean),
}));

/**
 * @param {string} hash e.g. "#/track/rag?x=1" (the leading "#" is optional)
 * @returns {{ name: string, params: Record<string,string>, query: Record<string,string>, path: string }}
 *   `name` is "not-found" when nothing matches.
 */
export function parseRoute(hash) {
  let raw = String(hash ?? '').replace(/^#/, '');
  const qIndex = raw.indexOf('?');
  const queryString = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  if (qIndex >= 0) raw = raw.slice(0, qIndex);
  if (!raw.startsWith('/')) raw = '/' + raw;
  const segments = raw.split('/').filter(Boolean);
  const path = '/' + segments.join('/');

  const query = {};
  for (const [k, v] of new URLSearchParams(queryString)) query[k] = v;

  for (const route of compiled) {
    if (route.parts.length !== segments.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < route.parts.length; i++) {
      const part = route.parts[i];
      let seg;
      try {
        seg = decodeURIComponent(segments[i]);
      } catch {
        ok = false;
        break;
      }
      if (part.startsWith(':')) params[part.slice(1)] = seg;
      else if (part !== seg) {
        ok = false;
        break;
      }
    }
    if (ok) return { name: route.name, params, query, path };
  }
  return { name: 'not-found', params: {}, query, path };
}

/**
 * Build a hash for a named route.
 * @param {string} name
 * @param {Record<string,string>} [params]
 * @param {Record<string,string>} [query]
 */
export function buildHash(name, params = {}, query = {}) {
  const pattern = ROUTES[name];
  if (pattern === undefined) throw new Error(`Unknown route: ${name}`);
  const path = pattern.replace(/:([a-zA-Z]+)/g, (_, key) => {
    if (params[key] === undefined) throw new Error(`Missing param "${key}" for route ${name}`);
    return encodeURIComponent(params[key]);
  });
  const qs = new URLSearchParams(query).toString();
  return '#' + path + (qs ? `?${qs}` : '');
}

/**
 * Listen for hash changes and call `onRoute` with the parsed route,
 * including once on start.
 * @param {(route: ReturnType<typeof parseRoute>) => void} onRoute
 */
export function startRouter(onRoute) {
  const handle = () => onRoute(parseRoute(window.location.hash));
  window.addEventListener('hashchange', handle);
  handle();
  return () => window.removeEventListener('hashchange', handle);
}
