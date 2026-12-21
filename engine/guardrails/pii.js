// PII detection and redaction: find personal data in text with patterns
// (email, Indian mobile numbers, card numbers, Aadhaar-format numbers, PAN,
// UPI IDs), optionally confirm numbers with their check digits (Luhn for
// cards, Verhoeff for Aadhaar), optionally add a simulated name finder, and
// replace what was found with a type placeholder, a numbered placeholder
// that can be restored later, or a partial mask. Measures recall and false
// alarms against hand-marked messages. Real systems combine patterns like
// these with trained entity recognisers and still miss things.

import { makeStep } from '../trace.js';
import { KNOWN_NAMES } from '../../data/guardrails/pii-texts.js';

export const PII_SYSTEM = 'You are Acme\u2019s support assistant. Personal data in messages may appear as placeholders such as [PHONE_1] or masked values; repeat them exactly as written when you need them.';

// ---------- check digits ----------
/** Luhn check (ISO/IEC 7812-1), used by payment card numbers. */
export function luhnValid(digits) {
  const s = String(digits).replace(/\D/g, '');
  if (s.length < 2) return false;
  let sum = 0;
  [...s].reverse().forEach((ch, i) => {
    let x = Number(ch);
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  });
  return sum % 10 === 0;
}

const VD = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VP = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const VINV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

/** Verhoeff check (the check digit scheme used by Aadhaar numbers). */
export function verhoeffValid(digits) {
  const s = String(digits).replace(/\D/g, '');
  if (!s) return false;
  let c = 0;
  [...s].reverse().forEach((ch, i) => {
    c = VD[c][VP[i % 8][Number(ch)]];
  });
  return c === 0;
}

/** The Verhoeff check digit to append to a number. */
export function verhoeffDigit(digits) {
  const s = String(digits).replace(/\D/g, '');
  let c = 0;
  [...s].reverse().forEach((ch, i) => {
    c = VD[c][VP[(i + 1) % 8][Number(ch)]];
  });
  return VINV[c];
}

// ---------- detectors ----------
/** Pattern detectors. `check` (optional) confirms a match when check digits are on. */
export const PII_DETECTORS = Object.freeze([
  { type: 'EMAIL', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, why: 'name@domain.tld' },
  { type: 'UPI', re: /[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}(?![A-Za-z0-9.-]*\.[A-Za-z])/g, why: 'handle@bank with no dot after the @' },
  { type: 'CARD', re: /(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])/g, why: '13 to 19 digits', check: (v) => luhnValid(v) },
  { type: 'AADHAAR', re: /(?<![\d])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\d])/g, why: '12 digits, first not 0 or 1', check: (v) => verhoeffValid(v) },
  { type: 'PHONE', re: /(?<![\d+])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![\d])/g, why: 'Indian mobile: 10 digits starting 6 to 9, optional +91 or 0' },
  { type: 'PAN', re: /\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/g, why: '5 letters, 4 digits, 1 letter; 4th letter = holder type' },
]);

const NAME_SET = new Set(KNOWN_NAMES);

/** Simulated name finder: capitalised words in a known list, adjacent ones merged. */
export function findNames(text, names = NAME_SET) {
  const found = [];
  for (const m of text.matchAll(/\b[A-Z][a-z]+\b/g)) {
    if (!names.has(m[0])) continue;
    const prev = found.at(-1);
    if (prev && text.slice(prev.end, m.index) === ' ') {
      prev.end = m.index + m[0].length;
      prev.value = text.slice(prev.start, prev.end);
    } else found.push({ type: 'NAME', start: m.index, end: m.index + m[0].length, value: m[0], why: 'a name in the known-names list' });
  }
  return found;
}

/**
 * Detect personal data.
 * @param {string} text
 * @param {{ checksums?: boolean, names?: boolean, types?: string[] }} [o]
 * @returns {{ type: string, start: number, end: number, value: string, why: string }[]} non-overlapping, in order
 */
export function detectPii(text, { checksums = true, names = false, types } = {}) {
  const cands = [];
  for (const d of PII_DETECTORS) {
    if (types && !types.includes(d.type)) continue;
    for (const m of text.matchAll(d.re)) {
      if (checksums && d.check && !d.check(m[0])) continue;
      cands.push({ type: d.type, start: m.index, end: m.index + m[0].length, value: m[0], why: d.why + (checksums && d.check ? ' + check digit OK' : '') });
    }
  }
  if (names && (!types || types.includes('NAME'))) cands.push(...findNames(text));
  cands.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out = [];
  for (const c of cands) if (!out.some((o) => c.start < o.end && o.start < c.end)) out.push(c);
  return out.sort((a, b) => a.start - b.start);
}

/** Show only the end of a value: digits keep their last 4, emails their first letter and domain. */
export function maskValue(type, value) {
  if (type === 'EMAIL' || type === 'UPI') {
    const [user, domain] = value.split('@');
    return `${user[0]}***@${domain}`;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 8) return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
  return `[${type}]`;
}

/**
 * Replace detected spans.
 * @param {string} text
 * @param {{ mode?: 'type'|'numbered'|'mask', vault?: Map<string,string>|null, spans?: any[], checksums?: boolean, names?: boolean }} [o]
 *   numbered: the same value always gets the same placeholder ([PHONE_1]); the vault maps placeholder → value so it can be restored.
 * @returns {{ text: string, spans: any[], vault: Record<string,string> }}
 */
export function redactPii(text, { mode = 'type', vault = null, spans, ...detect } = {}) {
  const found = spans ?? detectPii(text, detect);
  const v = vault ?? new Map();
  const byValue = new Map([...v.entries()].map(([k, val]) => [val, k]));
  let out = '';
  let i = 0;
  for (const s of found) {
    out += text.slice(i, s.start);
    let rep;
    if (mode === 'mask') rep = maskValue(s.type, s.value);
    else if (mode === 'numbered') {
      rep = byValue.get(s.value);
      if (!rep) {
        const n = [...v.keys()].filter((k) => k.startsWith(`[${s.type}_`)).length + 1;
        rep = `[${s.type}_${n}]`;
        v.set(rep, s.value);
        byValue.set(s.value, rep);
      }
    } else rep = `[${s.type}]`;
    out += rep;
    i = s.end;
  }
  out += text.slice(i);
  return { text: out, spans: found, vault: Object.fromEntries(v) };
}

/** Put the real values back into placeholders (only where your code needs them, e.g. the reply to the same user). */
export function restorePii(text, vault) {
  let out = String(text);
  for (const [k, v] of Object.entries(vault).sort((a, b) => b[0].length - a[0].length)) out = out.split(k).join(v);
  return out;
}

// ---------- measuring ----------
const covered = (g, preds) => {
  for (let c = g.start; c < g.end; c++) {
    if (/\s/.test(g.value[c - g.start])) continue;
    if (!preds.some((p) => p.start <= c && c < p.end)) return false;
  }
  return true;
};

/**
 * Compare a detector with hand-marked spans over many messages.
 * A gold span counts as hidden only if every non-space character of it is inside some detected span.
 * A detected span is a false alarm if it overlaps no gold span.
 */
export function evaluatePii(texts, opts = {}) {
  const rows = texts.map((t) => {
    const preds = detectPii(t.text, opts);
    const missed = t.spans.filter((g) => !covered(g, preds));
    const falseAlarms = preds.filter((p) => !t.spans.some((g) => p.start < g.end && g.start < p.end));
    return { id: t.id, text: t.text, gold: t.spans, preds, missed, falseAlarms };
  });
  const gold = rows.reduce((s, r) => s + r.gold.length, 0);
  const missed = rows.reduce((s, r) => s + r.missed.length, 0);
  const preds = rows.reduce((s, r) => s + r.preds.length, 0);
  const fa = rows.reduce((s, r) => s + r.falseAlarms.length, 0);
  const byType = {};
  for (const r of rows) for (const g of r.gold) {
    byType[g.type] ??= { gold: 0, hidden: 0 };
    byType[g.type].gold += 1;
    if (!r.missed.includes(g)) byType[g.type].hidden += 1;
  }
  return { rows, gold, hidden: gold - missed, missed, detected: preds, falseAlarms: fa, recall: gold ? (gold - missed) / gold : 1, precision: preds ? (preds - fa) / preds : 1, byType };
}

/** Where personal data goes in a support pipeline, with and without redaction. */
export const PII_CODE = ['spans = detectPii(message)', 'safe = redact(message, spans)        // [PHONE_1]', 'reply = await llm.chat(safe)         // the model sees placeholders', 'log.write(safe, reply)               // the log keeps placeholders', 'send(restore(reply, vault))          // only the user sees real values'];

/**
 * Trace one message through detect → redact → model → log → restore.
 * @param {{ llm: any, text: string, mode?: 'type'|'numbered'|'mask'|'off', checksums?: boolean, names?: boolean, system: string }} o
 */
export function tracePiiPipeline({ llm, text, mode = 'numbered', checksums = true, names = true, system }) {
  const steps = [];
  const spans = mode === 'off' ? [] : detectPii(text, { checksums, names });
  const base = { original: text, spans, redacted: null, modelSaw: null, reply: null, logged: null, delivered: null, mode };
  steps.push(makeStep({ state: base, operation: 'a message arrives', codeLine: 1, highlights: ['original'], metrics: { characters: text.length }, explanation: `The customer writes: "${text}"` }));
  steps.push(
    makeStep({
      state: base,
      operation: mode === 'off' ? 'detection: off' : `found ${spans.length} item${spans.length === 1 ? '' : 's'}`,
      codeLine: 1,
      highlights: spans.map((s) => s.type),
      metrics: { found: spans.length, types: [...new Set(spans.map((s) => s.type))].join(', ') || 'none' },
      explanation: mode === 'off' ? 'No detection: the message goes on exactly as typed.' : spans.length ? `Detected: ${spans.map((s) => `${s.type} "${s.value}" (${s.why})`).join('; ')}.` : 'The detectors found nothing in this message.',
    }),
  );
  const r = mode === 'off' ? { text, vault: {} } : redactPii(text, { mode, spans });
  const s2 = { ...base, redacted: r.text, modelSaw: r.text };
  steps.push(makeStep({ state: s2, operation: 'redact before the model', codeLine: 2, highlights: ['redacted'], metrics: { placeholders: Object.keys(r.vault).length }, explanation: mode === 'off' ? 'Without redaction the model provider receives the real values.' : `The model receives: "${r.text}"${mode === 'numbered' ? '. The vault (kept by your code, never sent) maps each placeholder back to its value.' : '.'}` }));
  const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: r.text }], temperature: 0 });
  const s3 = { ...s2, reply: res.content };
  steps.push(makeStep({ state: s3, operation: 'the model replies', codeLine: 3, highlights: ['reply'], metrics: { 'output tokens': res.usage.output_tokens }, explanation: `The model answers with what it saw: "${res.content}"` }));
  const logged = `user: ${r.text} | assistant: ${res.content}`;
  const s4 = { ...s3, logged };
  steps.push(makeStep({ state: s4, operation: 'write the log', codeLine: 4, highlights: ['logged'], metrics: { 'real values in log': spans.filter((s) => logged.includes(s.value)).length + (mode === 'off' ? 0 : 0) }, explanation: mode === 'off' ? 'The log stores the real values too, for as long as logs are kept.' : 'The log stores only placeholders, so a log reader learns nothing personal.' }));
  const delivered = mode === 'numbered' ? restorePii(res.content, r.vault) : res.content;
  steps.push(
    makeStep({
      state: { ...s4, delivered, vault: r.vault },
      operation: 'reply to the customer',
      codeLine: 5,
      highlights: ['delivered'],
      metrics: { restored: mode === 'numbered' ? Object.keys(r.vault).filter((k) => res.content.includes(k)).length : 0 },
      explanation: mode === 'numbered' ? `Your code puts the real values back for the same customer: "${delivered}"` : mode === 'type' ? 'Type placeholders cannot be restored: if the reply repeats [PHONE], the customer sees "[PHONE]".' : mode === 'mask' ? 'Masked values cannot be restored either, but they still tell the customer which number was meant.' : `The customer sees: "${delivered}"`,
    }),
  );
  return { steps, result: { spans, redacted: r.text, vault: r.vault, reply: res.content, logged, delivered } };
}
