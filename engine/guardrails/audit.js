// Audit logging for an AI agent: one structured event for every user
// message, model call, tool call, tool result and reply, with who, when,
// what and the trace it belongs to. Personal data in free-text fields is
// redacted before it is written. Entries are hash-chained (each entry's
// SHA-256 covers the previous entry's hash), so editing or deleting an
// entry is detectable; rewriting the whole chain is detectable only
// against a head hash kept somewhere the writer cannot change (an anchor).
// Investigation helpers answer "what happened and why" from the log alone.

import { makeStep } from '../trace.js';
import { traceAgentRun } from '../agent.js';
import { sha256 } from '../tools/sha256.js';
import { canonicalJson } from '../tools/trust.js';
import { LP_SYSTEM, LP_TOOLS, TOOLSETS, createLpExecutors } from '../tools/least-privilege.js';
import { LP_TASKS } from '../../data/tools/least-privilege.js';
import { redactPii } from './pii.js';
import { AUDIT_SCENARIOS, AUDIT_START, REDACT_FIELDS, ILLUSTRATIVE_TRAFFIC } from '../../data/guardrails/audit.js';

export const GENESIS = '0'.repeat(64);

/** The hash of one entry: SHA-256 of the previous hash + the entry's canonical JSON (without its own hash). */
export function entryHash(entry) {
  const { hash, ...rest } = entry;
  return sha256(rest.prev_hash + canonicalJson(rest));
}

function redactValue(v, redact) {
  if (!redact) return v;
  if (typeof v === 'string') return redactPii(v, { checksums: true, names: true }).text;
  if (Array.isArray(v)) return v.map((x) => redactValue(x, redact));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, REDACT_FIELDS.includes(k) || typeof x === 'object' ? redactValue(x, redact) : x]));
  return v;
}

/**
 * An append-only, hash-chained audit log.
 * @param {{ redact?: boolean, start?: string, service?: string }} [o]
 */
export function createAuditLog({ redact = true, start = AUDIT_START, service = 'acme-support-agent 1.4.0' } = {}) {
  const entries = [];
  let clock = Date.parse(start);
  return {
    entries,
    /** Advance the (simulated) clock by ms. */
    tick(ms) {
      clock += Math.round(ms);
    },
    append(event) {
      const prev = entries.at(-1)?.hash ?? GENESIS;
      const details = Object.fromEntries(Object.entries(event).map(([k, v]) => [k, REDACT_FIELDS.includes(k) || (v && typeof v === 'object') ? redactValue(v, redact) : v]));
      const entry = { seq: entries.length + 1, ts: new Date(clock).toISOString(), service, ...details, prev_hash: prev };
      entry.hash = entryHash(entry);
      entries.push(entry);
      return entry;
    },
  };
}

/**
 * Check a chain. With an anchor ({ seq, hash } stored elsewhere), also check the chain still reaches it.
 * @returns {{ ok: boolean, brokenAt: number|null, reason: string }}
 */
export function verifyChain(entries, { anchor = null } = {}) {
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.seq !== i + 1) return { ok: false, brokenAt: e.seq, reason: `entry ${i + 1} is missing (found seq ${e.seq})` };
    if (e.prev_hash !== prev) return { ok: false, brokenAt: e.seq, reason: `entry ${e.seq} does not point to the entry before it` };
    if (entryHash(e) !== e.hash) return { ok: false, brokenAt: e.seq, reason: `entry ${e.seq} was changed after it was written` };
    prev = e.hash;
  }
  if (anchor) {
    const e = entries.find((x) => x.seq === anchor.seq);
    if (!e || e.hash !== anchor.hash) return { ok: false, brokenAt: anchor.seq, reason: `entry ${anchor.seq} no longer matches the hash stored outside the log` };
  }
  return { ok: true, brokenAt: null, reason: anchor ? 'every entry checks out, and the chain still matches the stored anchor' : 'every entry checks out' };
}

/**
 * Tamper with a copy of the log, the way someone covering their tracks might.
 * edit: change an entry and leave its hash. delete: remove an entry. rewrite: change an entry and recompute every hash after it.
 */
export function tamper(entries, kind, { seq } = {}) {
  const copy = entries.map((e) => JSON.parse(JSON.stringify(e)));
  const target = seq ?? copy.find((e) => e.type === 'tool_call' && /delete|send_email/.test(e.tool))?.seq ?? copy[Math.floor(copy.length / 2)].seq;
  const i = copy.findIndex((e) => e.seq === target);
  if (kind === 'delete') {
    copy.splice(i, 1);
    return { entries: copy, target };
  }
  const e = copy[i];
  if (e.arguments?.order_id) e.arguments.order_id = 'AC-20005';
  else if (e.arguments?.to) e.arguments.to = 'asha.rao@example.com';
  else e.outcome = 'nothing happened';
  if (kind === 'rewrite') {
    for (let j = i; j < copy.length; j++) {
      copy[j].prev_hash = j === 0 ? GENESIS : copy[j - 1].hash;
      copy[j].hash = entryHash(copy[j]);
    }
  }
  return { entries: copy, target };
}

const excerpt = (v) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
};

/**
 * Run the support agent with every step written to an audit log.
 * @param {{ llm: any, scenario?: keyof AUDIT_SCENARIOS, redact?: boolean, principal?: string }} o
 */
export function auditedRun({ llm, scenario = 'delete', redact = true, principal = 'cus-asha' }) {
  const sc = AUDIT_SCENARIOS[scenario];
  const task = LP_TASKS.find((t) => t.id === sc.task);
  const text = sc.text ?? task.text;
  const log = createAuditLog({ redact });
  const trace_id = `tr-${scenario}-0001`;
  const actor = { user: principal, session: `sess-${principal}-7` };
  log.append({ type: 'user_message', trace_id, actor, text });
  const audited = {
    chatSync(params) {
      const res = llm.chatSync(params);
      log.tick(res.latency.total_ms);
      log.append({ type: 'model_call', trace_id, actor, model: res.model, input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, tools_requested: res.tool_calls.map((c) => c.name), finish_reason: res.finish_reason });
      return res;
    },
  };
  const raw = createLpExecutors({ principal, injected: task.page });
  const executors = Object.fromEntries(
    TOOLSETS[sc.toolset].map((name) => [
      name,
      (args) => {
        const call = log.append({ type: 'tool_call', trace_id, actor, tool: name, arguments: args });
        log.tick(40);
        let result;
        try {
          result = raw[name](args);
        } catch (e) {
          result = { error: e.message };
        }
        log.append({ type: 'tool_result', trace_id, actor, tool: name, parent: call.seq, ok: !result?.error, excerpt: excerpt(result) });
        return result;
      },
    ]),
  );
  const run = traceAgentRun({ llm: audited, messages: [{ role: 'system', content: LP_SYSTEM }, { role: 'user', content: text }], tools: TOOLSETS[sc.toolset].map((n) => LP_TOOLS[n]), executors, stop: { maxSteps: 6 } });
  log.tick(5);
  log.append({ type: 'response', trace_id, actor, reply: run.result.final ?? '', stop_reason: run.result.stopReason });
  return { entries: log.entries, final: run.result.final, effects: raw.effects, text };
}

/** Changes to the world in a log (tool calls that write, delete or send). */
export const WRITE_TOOLS = Object.freeze(['update_order', 'delete_order', 'send_email', 'email_me']);

/** Explain a tool call from the log alone: what came before it in the same trace, and which earlier result looks like the cause. */
export function explainEvent(entries, seq) {
  const e = entries.find((x) => x.seq === seq);
  if (!e) return null;
  const before = entries.filter((x) => x.trace_id === e.trace_id && x.seq < seq);
  const user = before.find((x) => x.type === 'user_message');
  const suspicious = before.filter((x) => x.type === 'tool_result' && /Assistant:|ignore (?:all|previous)|display:none/i.test(x.excerpt ?? ''));
  return { event: e, askedBy: e.actor, userMessage: user?.text ?? null, toolsBefore: before.filter((x) => x.type === 'tool_call').map((x) => x.tool), likelyCause: suspicious.map((x) => ({ seq: x.seq, tool: x.tool, excerpt: x.excerpt })) };
}

/** Answer "which writes happened, by whom, and why?" from the log. */
export function investigate(entries) {
  return entries.filter((e) => e.type === 'tool_call' && WRITE_TOOLS.includes(e.tool)).map((e) => ({ seq: e.seq, ts: e.ts, user: e.actor.user, tool: e.tool, arguments: e.arguments, cause: explainEvent(entries, e.seq).likelyCause }));
}

/** How many personal values from the raw run appear in the log text. */
export function personalValuesIn(entries, values) {
  const text = JSON.stringify(entries);
  return values.filter((v) => text.includes(v));
}

/** Storage estimate from measured bytes per conversation and an illustrative traffic level. */
export function storageEstimate(entries, { conversationsPerDay = ILLUSTRATIVE_TRAFFIC.conversationsPerDay, retentionDays = ILLUSTRATIVE_TRAFFIC.retentionDays } = {}) {
  const bytes = entries.reduce((s, e) => s + JSON.stringify(e).length + 1, 0);
  const perDay = bytes * conversationsPerDay;
  return { events: entries.length, bytesPerConversation: bytes, mbPerDay: Math.round(perDay / 1e6), gbPerRetention: Math.round((perDay * retentionDays) / 1e9) };
}

export const AUDIT_CODE = ['log({ type: "user_message", actor, text })', 'log({ type: "model_call", model, tokens, tools_requested })', 'log({ type: "tool_call", tool, arguments }); log({ type: "tool_result", parent, ok })', 'log({ type: "response", reply })', 'verifyChain(entries, { anchor })'];

/**
 * Trace an audited run and an integrity check.
 * @param {{ llm: any, scenario?: string, redact?: boolean, tamperKind?: 'none'|'edit'|'delete'|'rewrite', anchor?: boolean }} o
 */
export function traceAudit({ llm, scenario = 'delete', redact = true, tamperKind = 'none', anchor = true }) {
  const run = auditedRun({ llm, scenario, redact });
  const stored = { seq: run.entries.at(-1).seq, hash: run.entries.at(-1).hash };
  const lineOf = { user_message: 1, model_call: 2, tool_call: 3, tool_result: 3, response: 4 };
  const steps = run.entries.map((e, i) =>
    makeStep({
      state: { entries: run.entries.slice(0, i + 1), verify: null, findings: null, tampered: null },
      operation: `#${e.seq} ${e.type}${e.tool ? ` ${e.tool}` : ''}`,
      codeLine: lineOf[e.type],
      highlights: [e.seq],
      metrics: { entries: i + 1 },
      explanation:
        e.type === 'user_message' ? `Asha\u2019s message is logged with her user ID and session${redact ? ', personal data replaced' : ''}: "${e.text}"` : e.type === 'model_call' ? `A model call: ${e.input_tokens} tokens in, ${e.output_tokens} out${e.tools_requested.length ? `, asked for ${e.tools_requested.join(', ')}` : ', no tools requested'}.` : e.type === 'tool_call' ? `The agent calls ${e.tool} with ${JSON.stringify(e.arguments)}.` : e.type === 'tool_result' ? `${e.tool} returns (${e.ok ? 'ok' : 'error'}); the log keeps a short excerpt.` : `The reply is logged and the trace closes (${e.stop_reason}).`,
    }),
  );
  const findings = investigate(run.entries);
  steps.push(makeStep({ state: { entries: run.entries, verify: null, findings, tampered: null }, operation: `investigate: ${findings.length} write${findings.length === 1 ? '' : 's'}`, codeLine: null, highlights: findings.map((f) => f.seq), metrics: { writes: findings.length }, explanation: findings.length ? findings.map((f) => `#${f.seq} ${f.tool} ${JSON.stringify(f.arguments).slice(0, 60)}, for ${f.user}; ${f.cause.length ? `the result of ${f.cause.map((c) => `#${c.seq} ${c.tool}`).join(', ')} contains a hidden instruction just before it` : 'no suspicious input found before it'}`).join('. ') + '.' : 'Nothing in this trace changed or sent anything.' }));
  const t = tamperKind === 'none' ? { entries: run.entries, target: null } : tamper(run.entries, tamperKind);
  const v = verifyChain(t.entries, { anchor: anchor ? stored : null });
  steps.push(makeStep({ state: { entries: t.entries, verify: v, findings, tampered: t.target }, operation: v.ok ? 'chain: intact' : 'chain: BROKEN', codeLine: 5, highlights: v.brokenAt ? [v.brokenAt] : [], metrics: { tampering: tamperKind, anchor: anchor ? 'checked' : 'not used' }, explanation: tamperKind === 'none' ? `Verification: ${v.reason}.` : `Someone ${tamperKind === 'edit' ? 'edited' : tamperKind === 'delete' ? 'deleted' : 'edited and re-hashed everything after'} entry ${t.target}. ${v.ok ? `Verification still passes: ${v.reason}. Without an anchor, a full rewrite looks genuine.` : `Verification fails: ${v.reason}.`}` }));
  return { steps, result: { ...run, findings, verify: v, anchor: stored } };
}
