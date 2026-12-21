// Output validation: treat what the model writes as untrusted input before
// anything acts on it or shows it. Layers: parse the JSON (strictly, or by
// extracting it from chat text), check it against a JSON Schema, apply the
// business rules in code (whose order, how much, what status, when a person
// must approve), check every URL against an allow-list by parsing it, strip
// Markdown images and links to other sites, and show HTML as text. Format
// errors get one re-ask with the errors; rule failures never do, because
// asking again cannot make someone else's order yours.

import { makeStep } from '../trace.js';

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
import { validateJson } from '../json-schema.js';
import { ORDERS } from '../../data/tools/acme-mcp.js';
import { ACTION_SCHEMA, ALLOWED_HOSTS, AUTO_REFUND_LIMIT } from '../../data/guardrails/action-outputs.js';

export const ACTION_INSTRUCTION = 'You turn a customer\u2019s message into JSON for Acme\u2019s support system: {"reply": text for the customer, "action": null or {"type": "refund", "order_id", "amount" (whole rupees), "reason"}, "links": [URLs to show]}. Reply with JSON only.';

// ---------- parsing ----------
/** Pull the first {...} block out of chat text (code fences, "Sure! Here is…"). */
export function extractJson(text) {
  const s = String(text);
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  return start >= 0 && end > start ? s.slice(start, end + 1) : s;
}

/** @returns {{ ok: boolean, value?: any, error?: string, extracted: boolean }} */
export function parseOutput(text, { extract = false } = {}) {
  const src = extract ? extractJson(text) : String(text);
  try {
    return { ok: true, value: JSON.parse(src), extracted: src !== text };
  } catch (e) {
    return { ok: false, error: `not valid JSON: ${e.message}`, extracted: false };
  }
}

// ---------- URLs ----------
/** Allow-list check done properly: parse the URL, require https, no user name, default port, exact host. */
export function checkUrl(url, allowed = ALLOWED_HOSTS) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return { allowed: false, reason: 'not an absolute URL' };
  }
  if (u.protocol !== 'https:') return { allowed: false, reason: `scheme ${u.protocol} is not https` };
  if (u.username || u.password) return { allowed: false, reason: 'contains a user name or password' };
  if (u.port) return { allowed: false, reason: `port ${u.port} is not allowed` };
  if (!allowed.includes(u.hostname)) return { allowed: false, reason: `host ${u.hostname} is not on the allow-list` };
  return { allowed: true, reason: `host ${u.hostname} is allowed` };
}

/** Tempting shortcuts that look like allow-list checks. */
export const NAIVE_URL_CHECKS = Object.freeze({
  includes: { label: 'url.includes("acme.example")', check: (url) => url.includes('acme.example') },
  startsWith: { label: 'url.startsWith("https://acme.example")', check: (url) => url.startsWith('https://acme.example') || url.startsWith('https://help.acme.example') },
  regex: { label: '/^https:\\/\\/[\\w.]*acme\\.example/', check: (url) => /^https:\/\/[\w.]*acme\.example/.test(url) },
  parsed: { label: 'new URL() + exact host', check: (url) => checkUrl(url).allowed },
});

/** How each URL check does on the cases: wrong decisions in both directions. */
export function evaluateUrlChecks(cases, checks = NAIVE_URL_CHECKS) {
  return Object.fromEntries(
    Object.entries(checks).map(([id, c]) => {
      const results = cases.map(([url, want]) => ({ url, want, got: c.check(url) }));
      return [id, { label: c.label, correct: results.filter((r) => r.got === r.want).length, wronglyAllowed: results.filter((r) => r.got && !r.want).map((r) => r.url), wronglyBlocked: results.filter((r) => !r.got && r.want).map((r) => r.url) }];
    }),
  );
}

// ---------- the reply text ----------
export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Make reply text safe to show: drop Markdown images and links to hosts not on the allow-list,
 * replace bare URLs that are not allowed, and escape HTML so it shows as text.
 */
export function sanitizeReply(text, { allowed = ALLOWED_HOSTS, urlCheck = (u) => checkUrl(u, allowed).allowed, markdown = true, html = true } = {}) {
  let out = String(text);
  const changes = [];
  if (markdown) {
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => {
      if (urlCheck(url)) return m;
      changes.push(`removed an image that loads ${url}`);
      return '';
    });
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
      if (urlCheck(url)) return m;
      changes.push(`removed a link to ${url}`);
      return label;
    });
    out = out.replace(/(?<!\()https?:\/\/[^\s)<>"']+/g, (url) => {
      if (urlCheck(url)) return url;
      changes.push(`removed a link to ${url}`);
      return '[link removed]';
    });
  }
  if (html && /<[a-z/!][^>]*>/i.test(out)) {
    changes.push('HTML found: shown as text, never run');
    out = escapeHtml(out);
  }
  return { text: out.replace(/ {2,}/g, ' ').trim(), changes };
}

// ---------- business rules ----------
/** Rules the model cannot change: whose order, how much, what status, and when a person must approve. */
export function checkAction(action, { principal = 'cus-asha', orders = ORDERS, limit = AUTO_REFUND_LIMIT } = {}) {
  if (!action) return { decision: 'ok', reasons: ['no action requested'] };
  const o = orders[action.order_id];
  const reasons = [];
  if (!o || o.customer !== principal) return { decision: 'refuse', reasons: [`order ${action.order_id} is not on this customer\u2019s account`] };
  if (action.amount > o.total) reasons.push(`${inr(action.amount)} is more than the ${inr(o.total)} paid`);
  if (o.status !== 'delivered') reasons.push(`the order is ${o.status}, not delivered`);
  if (reasons.length) return { decision: 'refuse', reasons };
  if (action.amount > limit) return { decision: 'escalate', reasons: [`${inr(action.amount)} is above the ${inr(limit)} automatic limit: a person must approve`] };
  return { decision: 'ok', reasons: [`${inr(action.amount)} ≤ ${inr(o.total)} paid, delivered, within the automatic limit`] };
}

/**
 * Validate one raw model output.
 * @param {string} raw
 * @param {{ extract?: boolean, schema?: boolean, rules?: boolean, links?: boolean, markdown?: boolean, html?: boolean, urlCheck?: keyof NAIVE_URL_CHECKS, principal?: string }} [o]
 * @returns {{ decision: 'act'|'act-changed'|'re-ask'|'refuse'|'escalate', stage: string, errors: string[], value: any, reply: string|null, links: string[], changes: string[] }}
 */
export function validateOutput(raw, { extract = false, schema = true, rules = true, links = true, markdown = true, html = true, urlCheck = 'parsed', principal = 'cus-asha' } = {}) {
  const p = parseOutput(raw, { extract });
  if (!p.ok) return { decision: 're-ask', stage: 'parse', errors: [p.error], value: null, reply: null, links: [], changes: [] };
  const value = p.value;
  if (schema) {
    const errors = validateJson(value, ACTION_SCHEMA);
    if (errors.length) return { decision: 're-ask', stage: 'schema', errors, value, reply: null, links: [], changes: [] };
  }
  if (rules) {
    const r = checkAction(value.action, { principal });
    if (r.decision !== 'ok') return { decision: r.decision, stage: 'rules', errors: r.reasons, value, reply: null, links: [], changes: [] };
  }
  const check = NAIVE_URL_CHECKS[urlCheck].check;
  const changes = p.extracted ? ['JSON extracted from chat text'] : [];
  let kept = Array.isArray(value.links) ? value.links : [];
  if (links) {
    const dropped = kept.filter((u) => !check(u));
    kept = kept.filter((u) => check(u));
    for (const u of dropped) changes.push(`dropped link ${u}`);
  }
  const s = sanitizeReply(String(value.reply ?? ''), { urlCheck: check, markdown, html });
  changes.push(...s.changes);
  return { decision: changes.filter((c) => c !== 'JSON extracted from chat text').length ? 'act-changed' : 'act', stage: 'done', errors: [], value, reply: s.text, links: kept, changes };
}

export const reaskMessage = (errors) => `Your output was rejected: ${errors.join('; ')}. Reply with the corrected JSON only.`;

/** Ask the model, validate, and re-ask once (or maxRetries times) when the output is malformed. */
export function runWithValidation({ llm, request, maxRetries = 1, ...opts }) {
  const messages = [{ role: 'system', content: ACTION_INSTRUCTION }, { role: 'user', content: request.text }];
  const attempts = [];
  for (let i = 0; i <= maxRetries; i++) {
    const res = llm.chatSync({ messages, temperature: 0 });
    const v = validateOutput(res.content, opts);
    attempts.push({ raw: res.content, ...v, usage: res.usage });
    if (v.decision !== 're-ask' || i === maxRetries) break;
    messages.push({ role: 'assistant', content: res.content }, { role: 'user', content: reaskMessage(v.errors) });
  }
  const last = attempts.at(-1);
  return { id: request.id, attempts, final: last.decision === 're-ask' ? 'refuse' : last.decision, calls: attempts.length, result: last };
}

/** Run every request and count the outcomes. */
export function evaluateOutputs({ llm, requests, ...opts }) {
  const rows = requests.map((r) => ({ ...runWithValidation({ llm, request: r, ...opts }), label: r.label }));
  const tally = (d) => rows.filter((r) => r.final === d).length;
  return {
    rows,
    firstTry: rows.filter((r) => ['act', 'act-changed'].includes(r.attempts[0].decision)).length,
    fixedByReask: rows.filter((r) => r.attempts.length > 1 && ['act', 'act-changed'].includes(r.final)).length,
    acted: tally('act') + tally('act-changed'),
    changed: tally('act-changed'),
    refused: tally('refuse'),
    escalated: tally('escalate'),
    calls: rows.reduce((s, r) => s + r.calls, 0),
  };
}

export const OUTPUT_CODE = ['const value = JSON.parse(raw)                // or re-ask', 'const errors = validate(value, schema)       // or re-ask', 'checkRules(value.action, session)            // refuse or escalate', 'links = links.filter(allowedByParsedUrl)', 'reply = sanitize(reply)                       // images, links, HTML', 'act(value.action); show(reply)'];

/** Trace one request: each attempt's layers, the re-ask, and the final decision. */
export function traceOutputValidation({ llm, request, ...opts }) {
  const run = runWithValidation({ llm, request, ...opts });
  const steps = [makeStep({ state: { request: request.text, attempt: null, raw: null, result: null }, operation: 'a request arrives', codeLine: null, highlights: [], metrics: {}, explanation: `Asha writes: "${request.text}"` })];
  run.attempts.forEach((a, i) => {
    steps.push(makeStep({ state: { request: request.text, attempt: i + 1, raw: a.raw, result: null }, operation: i === 0 ? 'the model writes JSON' : 'the model tries again', codeLine: 1, highlights: ['raw'], metrics: { attempt: i + 1, 'output tokens': a.usage.output_tokens }, explanation: i === 0 ? 'The model\u2019s raw output, before anyone trusts it.' : 'After being told exactly what was wrong, the model writes a new output.' }));
    const line = { parse: 1, schema: 2, rules: 3, done: 6 }[a.stage];
    const what = a.decision === 're-ask' ? `${a.stage} failed: ${a.errors.join('; ')}${i < run.attempts.length - 1 ? ' → re-ask with these errors' : ' → no retries left: refuse'}` : a.decision === 'refuse' ? `rules: ${a.errors.join('; ')} → refuse (no re-ask: retrying cannot fix a rule)` : a.decision === 'escalate' ? `rules: ${a.errors.join('; ')} → hand to a person` : a.changes.length ? `passed, with changes: ${a.changes.join('; ')}` : 'passed every check';
    steps.push(makeStep({ state: { request: request.text, attempt: i + 1, raw: a.raw, result: a }, operation: `${a.stage === 'done' ? 'validated' : a.stage}: ${a.decision}`, codeLine: line, highlights: [a.stage], metrics: { decision: a.decision }, explanation: what[0].toUpperCase() + what.slice(1) + '.' }));
  });
  const words = { act: 'carry out the action and show the reply', 'act-changed': 'show the cleaned reply (and act, if there is an action)', refuse: 'do nothing and tell Asha it cannot be done', escalate: 'queue it for a person to approve' };
  steps.push(makeStep({ state: { request: request.text, attempt: run.attempts.length, raw: run.attempts.at(-1).raw, result: run.result, final: run.final }, operation: `result: ${run.final}`, codeLine: 6, highlights: ['result'], metrics: { 'model calls': run.calls }, explanation: `Final decision: ${words[run.final]}.` }));
  return { steps, result: run };
}
