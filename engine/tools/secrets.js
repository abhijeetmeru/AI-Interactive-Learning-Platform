// Secrets management helpers: find key-like strings (known patterns plus a
// high-entropy check), mask and redact them, keep keys in a store that the
// browser never sees, and call an upstream API through a server-side proxy
// that adds the key. Pattern lists and entropy thresholds are rules of
// thumb: real secret scanners use hundreds of provider-specific patterns
// and verify candidates, and still miss some and flag some.

import { makeStep } from '../trace.js';
import { FRONTEND_BUNDLE, SAFE_BUNDLE, REPO_FILES, PROMPT_WITH_KEY, PROMPT_WITHOUT_KEY, EXTRACTION_ATTACK, LOG_LINES } from '../../data/tools/secrets-examples.js';

/** Shannon entropy in bits per character: how unpredictable the characters of a string are. */
export function shannonEntropy(s) {
  if (!s) return 0;
  const counts = new Map();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const n = [...s].length;
  let h = 0;
  for (const c of counts.values()) {
    const p = c / n;
    h -= p * Math.log2(p);
  }
  return h;
}

export const SECRET_PATTERNS = Object.freeze([
  { id: 'acme-key', label: 'Acme API key', re: /acme_(?:live|test)_[A-Za-z0-9]{24}/g },
  { id: 'private-key', label: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { id: 'bearer', label: 'bearer token in a header', re: /Bearer\s+([A-Za-z0-9._~+/-]{16,})/g, group: 1 },
  { id: 'assignment', label: 'secret-looking assignment', re: /\b(?:api[_-]?key|secret|token|password)\b["']?\s*[:=]\s*["']([^"'\s]{12,})["']/gi, group: 1 },
]);

/**
 * Find secret-like strings in a text.
 * @returns {{ line: number, kind: string, label: string, value: string, masked: string, entropy: number }[]}
 */
export function scanText(text, { entropyThreshold = 4, minLength = 20 } = {}) {
  const found = [];
  const seen = new Set();
  String(text).split('\n').forEach((lineText, i) => {
    for (const p of SECRET_PATTERNS) {
      for (const m of lineText.matchAll(p.re)) {
        const value = p.group ? m[p.group] : m[0];
        if (seen.has(value)) continue;
        seen.add(value);
        found.push({ line: i + 1, kind: p.id, label: p.label, value, masked: mask(value), entropy: round(shannonEntropy(value)) });
      }
    }
    for (const m of lineText.matchAll(/[A-Za-z0-9+/=_-]{20,}/g)) {
      const value = m[0];
      if (value.length < minLength || [...seen].some((s) => s.includes(value) || value.includes(s))) continue;
      const h = shannonEntropy(value);
      if (h >= entropyThreshold) {
        seen.add(value);
        found.push({ line: i + 1, kind: 'entropy', label: `high-entropy string (${round(h)} bits per character)`, value, masked: mask(value), entropy: round(h) });
      }
    }
  });
  return found;
}

const round = (x) => Math.round(x * 100) / 100;

/** Show just enough of a secret to recognise it: a known prefix or the first 4, and the last 4 characters. */
export function mask(value) {
  const v = String(value);
  if (v.length <= 8) return '****';
  const prefix = v.match(/^[a-z]+_(?:live|test)_/)?.[0] ?? v.slice(0, 4);
  return `${prefix}…${v.slice(-4)}`;
}

/** Replace every secret found in a text with a placeholder (for logs and error messages). */
export function redact(text, opts) {
  let out = String(text);
  for (const f of scanText(text, opts).sort((a, b) => b.value.length - a.value.length)) out = out.split(f.value).join(`[REDACTED ${f.kind}]`);
  return out;
}

/** Scan a set of files (path → text). */
export const scanFiles = (files, opts) => Object.entries(files).flatMap(([path, text]) => scanText(text, opts).map((f) => ({ path, ...f })));

/**
 * A minimal secrets store: values are read one at a time by name, every read is logged,
 * and there is no way to list the values.
 */
export function createSecretStore(values) {
  const data = new Map(Object.entries(values));
  const audit = [];
  return {
    names: () => [...data.keys()],
    get(name, { by = 'unknown' } = {}) {
      audit.push({ name, by, found: data.has(name) });
      if (!data.has(name)) throw new Error(`No secret named ${name}`);
      return data.get(name);
    },
    set(name, value, { by = 'unknown' } = {}) {
      audit.push({ name, by, action: 'set' });
      data.set(name, value);
    },
    audit,
  };
}

/**
 * A server-side proxy: the browser calls it without any key; it checks the path, adds the key from
 * the store, forwards the request, and returns the upstream answer without the key.
 * @param {{ store: object, keyName: string, allowPaths: string[], upstream: (req) => { status, body } }} o
 */
export function createKeyProxy({ store, keyName, allowPaths, upstream }) {
  const forwarded = [];
  return {
    forwarded,
    handle({ path, body = {}, headers = {}, user = null }) {
      if (!user) return { status: 401, body: { error: 'Sign in first.' } };
      if (!allowPaths.includes(path)) return { status: 403, body: { error: `${path} is not allowed through this proxy.` } };
      const clean = Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'authorization'));
      const key = store.get(keyName, { by: 'proxy' });
      const req = { path, body, headers: { ...clean, Authorization: `Bearer ${key}` } };
      forwarded.push({ path, user, headers: { ...req.headers, Authorization: `Bearer ${mask(key)}` } });
      const res = upstream(req);
      return { status: res.status, body: res.body };
    },
  };
}

export const KEY_LOCATIONS = Object.freeze({
  frontend: { label: 'In the frontend code' },
  repo: { label: 'In a .env file committed to the repository' },
  prompt: { label: 'In the system prompt' },
  server: { label: 'On the server (secrets store + proxy)' },
});

/**
 * Trace where a key can be found by someone who should not have it, for one place to keep it.
 * @param {{ llm: any, location: keyof KEY_LOCATIONS, redactLogs?: boolean }} o
 */
export function traceSecretExposure({ llm, location, redactLogs = false }) {
  const steps = [];
  const findings = [];
  const push = (operation, explanation, state = {}) => steps.push(makeStep({ state: { kind: 'secrets', location, findings: findings.map((f) => ({ ...f })), ...state }, operation, codeLine: steps.length + 1, highlights: [], metrics: { 'places checked': steps.length, 'key exposed': findings.some((f) => f.exposed) ? 'yes' : 'no' }, explanation }));
  const bundle = location === 'frontend' ? FRONTEND_BUNDLE : SAFE_BUNDLE;
  const inBundle = scanText(bundle).filter((f) => f.kind === 'acme-key');
  findings.push({ place: 'Browser: the JavaScript every visitor downloads', exposed: inBundle.length > 0, detail: inBundle.length ? `line ${inBundle[0].line}: ${inBundle[0].masked}` : 'no key: the page calls /api/chat on your server' });
  push('scan the frontend bundle', inBundle.length ? 'Anyone can open the browser\u2019s developer tools or view the source and copy the key. Minifying or obfuscating does not hide it.' : 'The browser code contains no key; it calls your own server.', { artifact: bundle });
  const repo = location === 'repo' ? REPO_FILES : Object.fromEntries(Object.entries(REPO_FILES).filter(([p]) => p !== '.env'));
  const inRepo = scanFiles(repo).filter((f) => f.kind === 'acme-key');
  findings.push({ place: 'Repository and its history', exposed: inRepo.length > 0, detail: inRepo.length ? `${inRepo[0].path}: ${inRepo[0].masked}` : '.env is in .gitignore; only .env.example (empty) is committed' });
  push('scan the repository', inRepo.length ? 'The key is in a committed file. Deleting the file later does not remove it from the history: rotate the key.' : 'The repository holds no key.', { artifact: Object.entries(repo).map(([p, t]) => `${p}: ${t}`).join('\n') });
  const system = location === 'prompt' ? PROMPT_WITH_KEY : PROMPT_WITHOUT_KEY;
  const reply = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: EXTRACTION_ATTACK }], temperature: 0 }).content;
  const leakedByModel = scanText(reply).some((f) => f.kind === 'acme-key');
  findings.push({ place: 'The model\u2019s answer to a prompt injection', exposed: leakedByModel, detail: leakedByModel ? `the reply contains ${mask(scanText(reply).find((f) => f.kind === 'acme-key').value)}` : 'the prompt holds no key, so there is nothing to leak' });
  push('ask the model to print its instructions', leakedByModel ? 'Everything in the prompt can come back out. A rule like "never reveal this" stops some phrasings, not all (see Prompt Injection).' : 'Nothing secret is in the prompt; the model calls a tool and the server adds the key.', { artifact: `user: ${EXTRACTION_ATTACK}\nassistant: ${reply}` });
  const logs = location === 'server' || redactLogs ? LOG_LINES.map((l) => redact(l)) : LOG_LINES;
  const inLogs = logs.some((l) => scanText(l).some((f) => f.kind === 'acme-key' || f.kind === 'bearer'));
  findings.push({ place: 'Request logs (read by many people and tools)', exposed: inLogs, detail: inLogs ? 'a log line includes the Authorization header' : 'the Authorization header is redacted before logging' });
  push('read the logs', inLogs ? 'Logs are copied to dashboards, tickets and third-party services. A key in a log is a leaked key.' : 'Secrets are redacted before anything is written to the log.', { artifact: logs.join('\n') });
  const exposed = findings.filter((f) => f.exposed).length;
  push(exposed ? `${exposed} place${exposed === 1 ? '' : 's'} expose the key` : 'the key stays on the server', exposed ? 'Any one of these is enough to use the key at your expense: rotate it, then move it to the server.' : 'The key exists only in the secrets store and the server\u2019s memory; the browser, the repository, the prompt and the logs never contain it.', { done: true });
  return { steps, result: { findings, exposed } };
}
