// Collects an ES module and everything it statically imports, so the code can
// be sent into the sandbox (which cannot load our files itself: it has an
// opaque origin, and module scripts need CORS). Relative import specifiers
// are replaced with placeholders "@@MOD:<n>@@"; inside the sandbox each
// module becomes a blob: URL and placeholders are swapped for those URLs.
//
// Only static `import … from '…'` / `export … from '…'` at the start of a line
// are followed. Dynamic import() is left untouched (the sandbox library
// does not use it).

const IMPORT_RE = /^(\s*(?:import\s+(?:[\w*${}\s,]+?\s+from\s+)?|export\s+(?:\*(?:\s+as\s+\w+)?|\{[\w\s,$]*\})\s+from\s+))(['"])(\.{1,2}\/[^'"]+)\2/gm;

/** Resolve `spec` relative to the module at `fromPath` (paths relative to the site root). */
export function resolvePath(fromPath, spec) {
  return new URL(spec, `https://root.invalid/${fromPath}`).pathname.slice(1);
}

/**
 * @param {string} entry path of the entry module, e.g. "playground/ai-lib.js"
 * @param {(path: string) => Promise<string>} readText
 * @returns {Promise<{ path: string, source: string }[]>} dependencies first, entry last
 */
export async function collectModules(entry, readText) {
  const raw = new Map(); // path → source
  const deps = new Map(); // path → [resolved paths]

  async function load(path) {
    if (raw.has(path)) return;
    raw.set(path, null); // mark in progress
    const src = await readText(path);
    raw.set(path, src);
    const found = [...src.matchAll(IMPORT_RE)].map((m) => resolvePath(path, m[3]));
    deps.set(path, found);
    for (const d of found) await load(d);
  }
  await load(entry);

  // Topological order (dependencies first). Cycles are not supported.
  const order = [];
  const state = new Map();
  function visit(path, chain) {
    if (state.get(path) === 'done') return;
    if (state.get(path) === 'visiting') throw new Error(`Import cycle: ${[...chain, path].join(' → ')}`);
    state.set(path, 'visiting');
    for (const d of deps.get(path)) visit(d, [...chain, path]);
    state.set(path, 'done');
    order.push(path);
  }
  visit(entry, []);

  const index = new Map(order.map((p, i) => [p, i]));
  return order.map((path) => ({
    path,
    source: raw.get(path).replace(IMPORT_RE, (_, head, q, spec) => `${head}${q}@@MOD:${index.get(resolvePath(path, spec))}@@${q}`),
  }));
}
