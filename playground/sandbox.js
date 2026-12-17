// Main-page side of the Code Playground sandbox.
//
// Learner code never runs in the app's own context. It runs in a module
// Worker inside an <iframe sandbox="allow-scripts"> WITHOUT allow-same-origin,
// so it has an opaque origin: no access to the app's DOM, LocalStorage or
// cookies. A Content-Security-Policy inside the frame blocks all network
// requests. Communication is postMessage only.
//
// Infinite loops: if a run sends nothing (no output, no heartbeat) for
// `idleTimeoutMs`, or runs longer than `maxRunMs` in total, the whole iframe
// (and its worker) is destroyed and a fresh one is created.

import { collectModules } from './module-graph.js';

const LIB_ENTRY = 'playground/ai-lib.js';
const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; connect-src 'none'; img-src 'none'";

let libPromise = null;
let workerSourcePromise = null;
let frameSourcePromise = null;

const fetchText = async (path) => {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.text();
};

/** Library modules and runtimes are fetched once per page load. */
function loadAssets() {
  libPromise ??= collectModules(LIB_ENTRY, fetchText);
  workerSourcePromise ??= fetchText('playground/worker-runtime.js');
  frameSourcePromise ??= fetchText('playground/frame-runtime.js');
  return Promise.all([libPromise, workerSourcePromise, frameSourcePromise]);
}

/**
 * @param {{ onEvent: (event: { type: string, [k: string]: any }) => void, idleTimeoutMs?: number, maxRunMs?: number, host?: HTMLElement }} opts
 *   Events: console, error, started. run() resolves with the outcome.
 */
export function createSandbox({ onEvent, idleTimeoutMs = 6000, maxRunMs = 30000, host = document.body }) {
  let iframe = null;
  let readyPromise = null;
  let runId = 0;
  let pending = null; // { id, resolve, idle, hard }

  function onMessage(e) {
    if (!iframe || e.source !== iframe.contentWindow) return; // ignore anything not from our frame
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'ready') return;
    if (!pending || d.runId !== pending.id) return; // output from an older run
    pending.touch(); // any message proves the run is alive
    if (d.type === 'heartbeat') return;
    if (d.type === 'done') {
      const p = pending;
      p.clear();
      pending = null;
      p.resolve({ status: d.ok ? 'done' : 'error', usage: d.usage ?? null, checks: d.checks ?? [], wallMs: d.wallMs ?? null });
    } else onEvent(d);
  }
  window.addEventListener('message', onMessage);

  async function createFrame() {
    const [, , frameSource] = await loadAssets();
    iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('title', 'Code sandbox (hidden)');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.className = 'sandbox-frame';
    iframe.srcdoc =
      `<!DOCTYPE html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
      `<script>${frameSource.replace(/<\/script/gi, '<\\/script')}</script></head><body></body></html>`;
    readyPromise = new Promise((resolve) => {
      const onReady = (e) => {
        if (iframe && e.source === iframe.contentWindow && e.data?.type === 'ready') {
          window.removeEventListener('message', onReady);
          resolve();
        }
      };
      window.addEventListener('message', onReady);
    });
    host.append(iframe);
    return readyPromise;
  }

  function destroyFrame() {
    iframe?.remove();
    iframe = null;
    readyPromise = null;
  }

  return {
    /**
     * Run learner code. Resolves with { status: 'done' | 'error' | 'timeout' | 'stopped', usage, wallMs, reason? }.
     * @param {string} code
     */
    async run(code) {
      const [modules, workerSource] = await loadAssets();
      if (!iframe) await createFrame();
      else await readyPromise;
      if (pending) this.stop();
      const id = ++runId;
      return new Promise((resolve) => {
        const kill = (reason) => {
          if (!pending || pending.id !== id) return;
          pending.clear();
          pending = null;
          destroyFrame(); // kills the worker, however stuck it is
          createFrame(); // warm up a fresh sandbox for the next run
          resolve({ status: 'timeout', reason, usage: null, wallMs: null });
        };
        const p = {
          id,
          resolve,
          idle: setTimeout(() => kill('idle'), idleTimeoutMs),
          hard: setTimeout(() => kill('max'), maxRunMs),
          touch() {
            clearTimeout(p.idle);
            p.idle = setTimeout(() => kill('idle'), idleTimeoutMs);
          },
          clear() {
            clearTimeout(p.idle);
            clearTimeout(p.hard);
          },
        };
        pending = p;
        iframe.contentWindow.postMessage({ type: 'run', runId: id, code, modules, workerSource }, '*');
      });
    },
    /** Stop the current run (terminates its worker). */
    stop() {
      if (!pending) return;
      pending.clear();
      const p = pending;
      pending = null;
      iframe?.contentWindow?.postMessage({ type: 'stop' }, '*');
      p.resolve({ status: 'stopped', usage: null, wallMs: null });
    },
    /** Preload assets and the frame so the first run is quick. */
    warmUp: () => (iframe ? readyPromise : createFrame()),
    destroy() {
      this.stop();
      window.removeEventListener('message', onMessage);
      destroyFrame();
    },
    idleTimeoutMs,
    maxRunMs,
  };
}
