// Runs INSIDE the sandbox. The sandboxed iframe starts a small classic
// "boot" Worker (module Workers cannot start in an opaque-origin frame in
// Chromium), which imports this file as a blob: module and calls main()
// with the library modules and the learner's code. main() captures console
// output and errors, runs the code, and reports when it finishes.
//
// Node tests import this file for `serialize` and `userLine`.

const MAX_ITEMS = 100;
const MAX_DEPTH = 4;
const MAX_STRING = 10000;

/**
 * Turn any value into a plain, structured-clone-safe description for the console view.
 * @returns {object}
 */
export function serialize(value, depth = 0, seen = new WeakSet()) {
  const t = typeof value;
  if (value === null) return { t: 'null' };
  if (t === 'undefined') return { t: 'undefined' };
  if (t === 'string') return value.length > MAX_STRING ? { t: 'string', v: value.slice(0, MAX_STRING), cut: value.length } : { t: 'string', v: value };
  if (t === 'number') return { t: 'number', v: Object.is(value, -0) ? '-0' : String(value) };
  if (t === 'boolean') return { t: 'boolean', v: String(value) };
  if (t === 'bigint') return { t: 'bigint', v: `${value}n` };
  if (t === 'symbol') return { t: 'symbol', v: value.toString() };
  if (t === 'function') return { t: 'function', name: value.name || '(anonymous)' };
  if (value instanceof Error) return { t: 'error', name: value.name, message: value.message, code: value.code };
  if (seen.has(value)) return { t: 'circular' };
  if (depth >= MAX_DEPTH) return { t: 'truncated', kind: Array.isArray(value) ? `Array(${value.length})` : value.constructor?.name || 'Object' };
  seen.add(value);
  try {
    if (value instanceof Date) return { t: 'date', v: isNaN(value) ? 'Invalid Date' : value.toISOString() };
    if (value instanceof RegExp) return { t: 'regexp', v: String(value) };
    if (value instanceof Promise) return { t: 'promise' };
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      const kind = Array.isArray(value) ? 'Array' : value.constructor.name;
      const items = Array.from(value.length > MAX_ITEMS ? Array.prototype.slice.call(value, 0, MAX_ITEMS) : value, (x) => serialize(x, depth + 1, seen));
      return { t: 'array', kind, len: value.length, items };
    }
    if (value instanceof Map) {
      return { t: 'map', size: value.size, entries: [...value].slice(0, MAX_ITEMS).map(([k, v]) => [serialize(k, depth + 1, seen), serialize(v, depth + 1, seen)]) };
    }
    if (value instanceof Set) return { t: 'set', size: value.size, items: [...value].slice(0, MAX_ITEMS).map((x) => serialize(x, depth + 1, seen)) };
    const keys = Object.keys(value);
    return {
      t: 'object',
      ctor: value.constructor && value.constructor !== Object ? value.constructor.name : null,
      size: keys.length,
      entries: keys.slice(0, MAX_ITEMS).map((k) => {
        let v;
        try {
          v = serialize(value[k], depth + 1, seen);
        } catch {
          v = { t: 'string', v: '(unreadable)' };
        }
        return [k, v];
      }),
    };
  } finally {
    seen.delete(value);
  }
}

/** Find the learner's line number in an error stack (their code is the module at `userUrl`). */
export function userLine(stack, userUrl) {
  if (!stack || !userUrl) return null;
  const esc = userUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = stack.match(new RegExp(`${esc}:(\\d+):(\\d+)`));
  return m ? { line: Number(m[1]), column: Number(m[2]) } : null;
}

/**
 * @param {{ modules: { path: string, source: string }[], code: string }} payload
 */
export async function main({ modules, code }) {
  let userUrl = null;
  const post = (msg) => self.postMessage(msg);
  const describeError = (err) => {
    const e = err instanceof Error ? err : new Error(String(err));
    return { name: e.name, message: e.message, code: e.code, where: userLine(e.stack, userUrl) };
  };

  for (const level of ['log', 'info', 'warn', 'error', 'debug', 'table']) {
    console[level] = (...args) => {
      let out;
      try {
        out = args.map((a) => serialize(a));
      } catch {
        out = [{ t: 'string', v: '(could not display this value)' }];
      }
      post({ type: 'console', level: level === 'table' ? 'log' : level, args: out });
    };
  }
  // Long-running async work (e.g. streaming) tells the page it is still alive.
  let lastBeat = 0;
  globalThis.__sandboxHeartbeat = () => {
    const now = performance.now();
    if (now - lastBeat > 500) {
      lastBeat = now;
      post({ type: 'heartbeat' });
    }
  };
  self.addEventListener('error', (e) => {
    e.preventDefault();
    post({ type: 'error', error: describeError(e.error ?? e.message) });
  });
  self.addEventListener('unhandledrejection', (e) => {
    e.preventDefault();
    post({ type: 'error', error: { ...describeError(e.reason), unhandled: true } });
  });

  const urls = [];
  for (const m of modules) {
    const src = m.source.replace(/@@MOD:(\d+)@@/g, (_, i) => urls[Number(i)]);
    urls.push(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  }
  let ai = null;
  const started = performance.now();
  try {
    const lib = await import(urls[urls.length - 1]);
    ai = lib.createAI();
    globalThis.ai = ai;
    post({ type: 'started' });
    userUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    await import(userUrl);
    post({ type: 'done', ok: true, usage: ai.usage, checks: ai.checkResults(), wallMs: Math.round(performance.now() - started) });
  } catch (err) {
    post({ type: 'error', error: describeError(err) });
    post({ type: 'done', ok: false, usage: ai?.usage ?? null, checks: ai?.checkResults() ?? [], wallMs: Math.round(performance.now() - started) });
  }
}
