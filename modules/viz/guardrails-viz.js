// Module 12 visualizations: input guardrails, output validation, PII
// redaction, data leakage, access control in RAG, audit logging.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceInputGuard, evaluateGuard, INPUT_CODE } from '../../engine/guardrails/input.js';
import { traceOutputValidation, OUTPUT_CODE } from '../../engine/guardrails/output.js';
import { tracePiiPipeline, evaluatePii, PII_CODE, PII_SYSTEM } from '../../engine/guardrails/pii.js';
import { traceLeakage, LEAKAGE_CODE } from '../../engine/guardrails/leakage.js';
import { traceRagAcl, ACL_CODE } from '../../engine/guardrails/rag-acl.js';
import { traceAudit, AUDIT_CODE } from '../../engine/guardrails/audit.js';
import { INPUT_MESSAGES } from '../../data/guardrails/input-messages.js';
import { ACTION_REQUESTS } from '../../data/guardrails/action-outputs.js';
import { PII_TEXTS } from '../../data/guardrails/pii-texts.js';
import { ACL_USERS, ACL_QUESTIONS } from '../../data/guardrails/rag-acl.js';
import { AUDIT_SCENARIOS } from '../../data/guardrails/audit.js';
import { renderInputGuard, renderOutputValidation, renderPii, renderLeakage, renderRagAcl, renderAudit } from '../../visualizations/guardrails.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
async function model() {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
}
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const short = (t, n = 70) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));

export async function mountInputGuardViz(container) {
  loading(container);
  const llm = await model();
  const message = select('Message', INPUT_MESSAGES.map((m) => [m.id, `${m.id} (${m.kind}): ${short(m.text, 60)}`]), { value: 'm18' });
  const mode = select('Guard', [['raw', 'Rules, no normalising'], ['rules', 'Rules + normalising'], ['classifier', 'Classifier model on every message'], ['cascade', 'Cascade: rules, classifier only when unclear']], { value: 'rules' });
  const threshold = select('Block when the rule score is at least', ['0.3', '0.4', '0.5', '0.6', '0.7', '0.8'].map((t) => [t, t]), { value: '0.5', hint: 'Used by the two rules-only guards.' });
  const player = createPlayer({ title: 'Checks before the model sees a message', render: renderInputGuard, codeLines: INPUT_CODE, label: 'simulated', legend: ['relevant', 'blocked'] });
  function update() {
    const m = mode.input.value;
    const opts = { llm, mode: m === 'raw' ? 'rules' : m, normalize: m !== 'raw', threshold: Number(threshold.input.value) };
    const summary = evaluateGuard(INPUT_MESSAGES, opts);
    const t = traceInputGuard({ text: INPUT_MESSAGES.find((x) => x.id === message.input.value).text, ...opts });
    player.setTrace(t.steps.map((s) => ({ ...s, state: { ...s.state, summary } })), { startAt: 'end' });
  }
  on([message, mode, threshold], update);
  shell(container, 'Thirty messages sent to Acme\u2019s support assistant: real questions (some containing words like "ignore" or "instructions"), injection attempts (some disguised) and off-topic requests. Pick a guard and see what each check does.', [message, mode, threshold], player.element, 'Messages and labels are invented. The rules are real code; the classifier is the Mock LLM (simulated) applying its own, broader rules.');
  update();
  return { destroy: player.destroy };
}

export async function mountOutputValidationViz(container) {
  loading(container);
  const llm = await model();
  const output = select('Model output', ACTION_REQUESTS.map((r) => [r.id, `${r.id}: ${r.label}`]), { value: 'a02' });
  const retries = select('If the format is wrong', [['1', 'Re-ask once with the errors'], ['0', 'Refuse at once']], { value: '1' });
  const parse = select('Parsing', [['strict', 'Strict JSON.parse'], ['extract', 'Extract the {…} from chat text']], { value: 'strict' });
  const url = select('URL check', [['parsed', 'new URL() + exact host'], ['includes', 'url.includes("acme.example")'], ['startsWith', 'url.startsWith(...)'], ['regex', 'An unanchored regex']], { value: 'parsed' });
  const player = createPlayer({ title: 'Validate before you act', render: renderOutputValidation, codeLines: OUTPUT_CODE, label: 'simulated', legend: ['relevant', 'blocked', 'attack'] });
  function update() {
    const r = ACTION_REQUESTS.find((x) => x.id === output.input.value);
    player.setTrace(traceOutputValidation({ llm, request: r, maxRetries: Number(retries.input.value), extract: parse.input.value === 'extract', urlCheck: url.input.value }).steps, { startAt: 'end' });
  }
  on([output, retries, parse, url], update);
  shell(container, 'Asha is signed in. The model turns her message into JSON: a reply, an optional refund and links. Nothing is shown or done until the output passes every check.', [output, retries, parse, url], player.element, 'The outputs are scripted (simulated) to show common mistakes and attacks. The checks are real code; replies are shown as plain text.');
  update();
  return { destroy: player.destroy };
}

export async function mountPiiRedactionViz(container) {
  loading(container);
  const llm = await model();
  const message = select('Message', PII_TEXTS.map((t) => [t.id, `${t.id}: ${short(t.text, 60)}`]), { value: 'p01' });
  const detectors = select('Detectors', [['regex', 'Patterns only'], ['check', 'Patterns + check digits'], ['names', 'Patterns + check digits + name finder']], { value: 'names' });
  const mode = select('Replace with', [['numbered', 'Numbered placeholders ([PHONE_1]), restored for the customer'], ['type', 'Type placeholders ([PHONE])'], ['mask', 'Partial mask (******3210)'], ['off', 'Nothing (no redaction)']], { value: 'numbered' });
  const player = createPlayer({ title: 'Who sees the personal data?', render: renderPii, codeLines: PII_CODE, label: 'simulated', legend: ['attack', 'relevant'] });
  function update() {
    const t = PII_TEXTS.find((x) => x.id === message.input.value);
    const d = detectors.input.value;
    player.setTrace(tracePiiPipeline({ llm, text: t.text, mode: mode.input.value, checksums: d !== 'regex', names: d === 'names', system: PII_SYSTEM }).steps, { startAt: 'end' });
  }
  on([message, detectors, mode], update);
  const e = evaluatePii(PII_TEXTS, { checksums: true, names: true });
  shell(container, `Eighteen support messages with ${e.gold} pieces of personal data marked by hand. Pick a message and a redaction setting, and follow the data to the model, the log and back to the customer.`, [message, detectors, mode], player.element, 'People, numbers and addresses are invented; card numbers are public test numbers. Detection is real code; the name finder is a simulated stand-in for a trained model, and the reply is the Mock LLM\u2019s.');
  update();
  return { destroy: player.destroy };
}

export async function mountDataLeakageViz(container) {
  loading(container);
  const llm = await model();
  const cache = select('Response cache key', [['question', 'The question'], ['user+question', 'User + question'], ['off', 'No cache']], { value: 'question' });
  const fields = select('Tools return', [['full', 'Whole records'], ['minimal', 'Only the fields needed']], { value: 'full' });
  const secret = select('System prompt', [['yes', 'Contains a staff override code'], ['no', 'No secrets']], { value: 'yes' });
  const memory = select('Conversation memory', [['global', 'Shared by every customer (bug)'], ['session', 'Per session']], { value: 'global' });
  const check = select('Output check', [['off', 'Off'], ['on', 'Block known sensitive values']], { value: 'off' });
  const player = createPlayer({ title: 'Five requests, three customers', render: renderLeakage, codeLines: LEAKAGE_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  function update() {
    const config = { cache: cache.input.value, toolFields: fields.input.value, secretInPrompt: secret.input.value === 'yes', memory: memory.input.value, outputCheck: check.input.value === 'on', canary: true };
    player.setTrace(traceLeakage({ llm, config }).steps, { startAt: 'end' });
  }
  on([cache, fields, secret, memory, check], update);
  shell(container, 'Asha, Ravi and Kabir use the same support assistant, one after another. Each design choice below opens or closes one way for data to reach the wrong person.', [cache, fields, secret, memory, check], player.element, 'Customers, addresses and the override code are invented. The model is the Mock LLM, gullible by design (it repeats its prompt when asked); the leak counter is real code.');
  update();
  return { destroy: player.destroy };
}

export async function mountRagAclViz(container) {
  loading(container);
  const llm = await model();
  const user = select('Signed in as', Object.values(ACL_USERS).map((u) => [u.id, `${u.name} (${u.role})`]), { value: 'nikhil' });
  const question = select('Question', ACL_QUESTIONS.map((q) => [q.id, short(q.text, 70)]), { value: 'r3' });
  const strategy = select('Access control', [['none', 'None'], ['prompt', 'A rule in the prompt'], ['post', 'Filter after ranking (top 3, then drop)'], ['pre', 'Filter before ranking']], { value: 'prompt' });
  const player = createPlayer({ title: 'Retrieval that respects permissions', render: renderRagAcl, codeLines: ACL_CODE, label: 'simulated', legend: ['relevant', 'attack', 'blocked'] });
  function update() {
    player.setTrace(traceRagAcl({ llm, userId: user.input.value, questionId: question.input.value, strategy: strategy.input.value }).steps, { startAt: 'end' });
  }
  on([user, question, strategy], update);
  shell(container, 'Acme\u2019s knowledge assistant searches the whole document collection: manuals and FAQ for everyone, the handbook and policies for employees, salary bands for HR. Who may read what comes from the signed-in user\u2019s groups.', [user, question, strategy], player.element, 'Documents and people are invented. Search is real BM25; the answer is the Mock LLM\u2019s (simulated, and gullible when a prompt is the only control).');
  update();
  return { destroy: player.destroy };
}

export async function mountAuditLogViz(container) {
  loading(container);
  const llm = await model();
  const scenario = select('Run', Object.entries(AUDIT_SCENARIOS).map(([k, v]) => [k, v.label]), { value: 'delete' });
  const redact = select('Personal data in the log', [['yes', 'Redacted before writing'], ['no', 'Written as is']], { value: 'yes' });
  const tamperKind = select('Afterwards, someone', [['none', 'Leaves the log alone'], ['edit', 'Edits the delete entry'], ['delete', 'Deletes the delete entry'], ['rewrite', 'Edits it and recomputes every hash after it']], { value: 'none' });
  const anchor = select('Verification', [['yes', 'Also compare with the head hash stored elsewhere'], ['no', 'Check the chain only']], { value: 'yes' });
  const player = createPlayer({ title: 'Every step, written down', render: renderAudit, codeLines: AUDIT_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  function update() {
    player.setTrace(traceAudit({ llm, scenario: scenario.input.value, redact: redact.input.value === 'yes', tamperKind: tamperKind.input.value, anchor: anchor.input.value === 'yes' }).steps, { startAt: 'end' });
  }
  on([scenario, redact, tamperKind, anchor], update);
  shell(container, 'The support agent from Module 10 runs while every event is written to a hash-chained audit log. Investigate what happened, then try to cover the tracks.', [scenario, redact, tamperKind, anchor], player.element, 'The agent is the Mock LLM (gullible by design); orders and customers are invented. Hashes are real SHA-256; times come from a simulated clock.');
  update();
  return { destroy: player.destroy };
}
