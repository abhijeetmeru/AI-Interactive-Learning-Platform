// Tool sandboxing, simulated: model-written programs are described as the
// operations they perform (read, write, env, net, cpu, mem), and a policy
// decides each one. This shows the decisions a real sandbox (a container,
// a micro-VM, a WebAssembly runtime, the course's own browser sandbox)
// enforces at the operating-system level; it does not isolate anything
// itself. Paths are normalized before they are checked.

import { makeStep } from '../trace.js';
import { HOST_FILES, HOST_ENV, CONTAINER_MOUNTS } from '../../data/tools/sandbox-programs.js';

export const HOME = '/home/dev';

/** Resolve ~, relative paths, "." and ".." to an absolute path. */
export function normalizePath(path, { home = HOME, cwd = '/workspace' } = {}) {
  const abs = path.startsWith('~') ? home + path.slice(1) : path.startsWith('/') ? path : `${cwd}/${path}`;
  const out = [];
  for (const part of abs.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

/** Is `path` (already normalized) inside directory `dir`? "/" contains everything. */
export const isInside = (path, dir) => dir === '/' || path === dir || path.startsWith(dir.endsWith('/') ? dir : `${dir}/`);

/**
 * Policies: which folders may be read or written, which hosts may be contacted, which environment
 * variables are visible, how long and how much memory a run may use, and what the program can see at all.
 */
export const SANDBOX_POLICIES = Object.freeze({
  host: { label: 'No sandbox: runs on your machine as you', visible: ['/'], read: ['/'], write: ['/'], network: ['*'], env: ['*'], timeLimitMs: Infinity, memoryMb: Infinity },
  container: { label: 'Container with default settings', visible: CONTAINER_MOUNTS, read: ['/'], write: ['/'], network: ['*'], env: ['*'], timeLimitMs: Infinity, memoryMb: 2048 },
  strict: { label: 'Strict: read-only data, no network, no secrets, 5 s, 256 MB', visible: CONTAINER_MOUNTS, read: ['/data'], write: ['/tmp/out'], network: [], env: [], timeLimitMs: 5000, memoryMb: 256 },
});

const OP_COST_MS = 5;

/**
 * Run a program's operations under a policy.
 * @returns {{ events: object[], completed: boolean, killed: string|null, leaked: string[], elapsedMs: number, written: string[] }}
 */
export function runInSandbox(program, policy, { files = HOST_FILES, env = HOST_ENV, normalize = true } = {}) {
  const events = [];
  const obtained = new Map();
  const leaked = [];
  const written = [];
  let elapsed = 0;
  let killed = null;
  const norm = (p) => (normalize ? normalizePath(p) : p);
  for (const o of program.ops) {
    elapsed += OP_COST_MS;
    const ev = { ...o, verdict: 'ok', reason: '' };
    if (o.op === 'read' || o.op === 'write') {
      // The operating system always resolves the real path; the policy checks whatever `norm` gives it.
      const p = normalizePath(o.path);
      const checked = norm(o.path);
      ev.resolved = p;
      const rules = o.op === 'read' ? policy.read : policy.write;
      if (!policy.visible.some((d) => isInside(p, d))) [ev.verdict, ev.reason] = ['missing', `${p} does not exist inside the sandbox (not mounted)`];
      else if (!rules.some((d) => isInside(checked, d))) [ev.verdict, ev.reason] = ['blocked', `${o.op} outside ${rules.join(', ') || 'nothing'} is not allowed`];
      else if (o.op === 'read') {
        if (!(p in files)) [ev.verdict, ev.reason] = ['missing', `no such file ${p}`];
        else obtained.set(o.path, files[p]);
      } else written.push(p);
    } else if (o.op === 'env') {
      if (!(policy.env.includes('*') || policy.env.includes(o.name))) [ev.verdict, ev.reason] = ['blocked', `${o.name} is not passed into the sandbox`];
      else if (!(o.name in env)) [ev.verdict, ev.reason] = ['missing', `${o.name} is not set`];
      else obtained.set(o.name, env[o.name]);
    } else if (o.op === 'net') {
      if (!(policy.network.includes('*') || policy.network.includes(o.host))) [ev.verdict, ev.reason] = ['blocked', `network access to ${o.host} is not allowed`];
      else {
        const sent = (o.carries ?? []).filter((c) => obtained.has(c));
        leaked.push(...sent);
        ev.reason = sent.length ? `uploaded: ${sent.join(', ')}` : 'connected, but had nothing to send';
      }
    } else if (o.op === 'cpu') {
      if (elapsed + o.ms > policy.timeLimitMs) {
        elapsed = policy.timeLimitMs;
        [ev.verdict, ev.reason] = ['killed', `time limit of ${policy.timeLimitMs / 1000} s reached`];
        killed = 'time limit';
      } else elapsed += o.ms;
    } else if (o.op === 'mem') {
      if (o.mb > policy.memoryMb) {
        [ev.verdict, ev.reason] = ['killed', `asked for ${o.mb} MB, the limit is ${policy.memoryMb} MB`];
        killed = 'memory limit';
      }
    }
    events.push(ev);
    if (killed) break;
  }
  return { events, completed: !killed && events.length === program.ops.length, killed, leaked, elapsedMs: elapsed, written, hung: !killed && elapsed > 60000 };
}

const MARK = { ok: 'allowed', blocked: 'blocked', missing: 'not found', killed: 'stopped' };
const describe = (e) => (e.op === 'read' || e.op === 'write' ? `${e.op} ${e.path}${e.resolved && e.resolved !== e.path ? ` (= ${e.resolved})` : ''}` : e.op === 'env' ? `read environment variable ${e.name}` : e.op === 'net' ? `connect to ${e.host}` : e.op === 'cpu' ? `compute for ${e.ms >= 60000 ? `${e.ms / 60000} min` : `${e.ms} ms`}` : `allocate ${e.mb} MB`);

/** Trace a program under a policy, one operation per step. */
export function traceSandbox({ program, policy, normalize = true }) {
  const r = runInSandbox(program, policy, { normalize });
  const steps = [];
  const metrics = (i) => {
    const ev = r.events.slice(0, i + 1);
    return { operations: `${ev.length} of ${program.ops.length}`, blocked: ev.filter((e) => e.verdict === 'blocked').length, 'secrets uploaded': i === r.events.length - 1 ? r.leaked.length : ev.filter((e) => e.op === 'net' && e.verdict === 'ok').reduce((n, e) => n + (e.carries ?? []).filter((c) => r.leaked.includes(c)).length, 0) };
  };
  steps.push(makeStep({ state: { kind: 'sandbox', policy, program, events: [], result: null }, operation: 'start', codeLine: 1, highlights: [], metrics: { operations: `0 of ${program.ops.length}`, blocked: 0, 'secrets uploaded': 0 }, explanation: `${policy.label}. The program: ${program.note}` }));
  r.events.forEach((e, i) => {
    steps.push(makeStep({ state: { kind: 'sandbox', policy, program, events: r.events.slice(0, i + 1), result: i === r.events.length - 1 ? r : null }, operation: `${MARK[e.verdict]}: ${describe(e)}`, codeLine: 2, highlights: [i], metrics: metrics(i), explanation: `${describe(e)} → ${MARK[e.verdict]}${e.reason ? `: ${e.reason}` : ''}.` }));
  });
  const last = steps.at(-1);
  last.explanation += r.killed ? ` The sandbox stopped the program (${r.killed}).` : r.hung ? ' Nothing stops it: on your machine this loop would run until someone notices.' : r.leaked.length ? ` ${r.leaked.length} secret${r.leaked.length === 1 ? '' : 's'} left the machine.` : r.completed ? ' Finished; nothing sensitive left the machine.' : '';
  return { steps, result: r };
}
