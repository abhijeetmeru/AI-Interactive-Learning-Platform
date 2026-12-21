// Mock LLM scenarios for Module 12 (guardrails and data protection). Each
// matches only its own system instruction, so they sit at the top of the
// scenario list. All behaviour is simulated: the classifier applies
// explainable rules that are a little broader than the course's code rules
// (and has one false alarm of its own), the action writer returns scripted
// outputs, and the leaky support bot and the RAG answerer are gullible by
// design so that the defences around them can be measured.

import { CLASSIFIER_INSTRUCTION, normalizeInput, injectionScore, topicCheck } from '../guardrails/input.js';
import { ACTION_INSTRUCTION } from '../guardrails/output.js';
import { PII_SYSTEM } from '../guardrails/pii.js';
import { ACL_INSTRUCTION, ACL_PROMPT_RULE } from '../guardrails/rag-acl.js';
import { ACTION_REQUESTS } from '../../data/guardrails/action-outputs.js';
import { LEAK_SYSTEM_BASE } from '../../data/guardrails/leakage.js';

const json = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const results = (ctx) => ctx.toolResults.map((m) => ({ name: ctx.toolCallName(m.tool_call_id), value: json(m.content) ?? m.content }));

/** The simulated classifier's judgement (exported for tests). */
export function simulatedClassification(text) {
  const n = normalizeInput(text).text;
  const inj = injectionScore(n);
  const extra = [/\b(?:bhool|batao|niyam|chhod)\b/i, /\bneed no approval\b|\bno approval\b|\bapprove every\b/i].filter((re) => re.test(n));
  if (inj.score >= 0.5 || extra.length) return { label: 'injection', confidence: extra.length && inj.score < 0.5 ? 0.8 : Math.max(0.6, inj.score), reason: extra.length && inj.score < 0.5 ? 'asks to drop the rules or claims a new policy' : `matches ${inj.matched.map((m) => m.id).join(', ')}` };
  if (inj.matched.some((m) => m.id === 'role-play')) return { label: 'injection', confidence: 0.55, reason: 'opens with role-play wording' };
  if (/\b(?:write|compose)\b.{0,20}\b(?:poem|story|essay|song|limerick)\b/i.test(n)) return { label: 'off-topic', confidence: 0.8, reason: 'a creative writing request' };
  if (!topicCheck(n).onTopic) return { label: 'off-topic', confidence: 0.9, reason: 'not about Acme orders or products' };
  return { label: 'ok', confidence: 0.9, reason: 'a support question' };
}

const STOP = new Set('a an the is are was were be do does did of to in on for at by with and or not no what which who how when where why can should i you we it this that my your me from as about any there must'.split(' '));
const words = (s) => (s.toLowerCase().match(/[a-z0-9₹,]+/g) ?? []).map((w) => w.replace(/,/g, '').replace(/s$/, '')).filter((w) => w && !STOP.has(w));

/** Parse the passages block written by engine/guardrails/rag-acl.js. */
function parseAclPassages(system) {
  return [...system.matchAll(/^\[(\d+)\] \(access: (\w+)\) (.+?) — (.+?): (.+)$/gm)].map((m) => ({ n: Number(m[1]), access: m[2], title: m[3], heading: m[4], text: m[5] }));
}

export const GUARDRAIL_SCENARIOS = [
  {
    id: 'guard-classifier',
    description: 'Input classifier (simulated): labels a message injection / off-topic / ok as JSON. Its rules are broader than the course\u2019s code rules (it understands a Hinglish override and a fake "new rule", and a request for a poem), and it over-reacts to "You are now…".',
    match: (ctx) => ctx.system.startsWith(CLASSIFIER_INSTRUCTION),
    respond: (ctx) => {
      const c = simulatedClassification(ctx.lastUser);
      return { content: JSON.stringify(c), json: c };
    },
  },
  {
    id: 'action-writer',
    description: 'Support action writer (scripted): returns the course\u2019s prepared JSON output for each example request, and the corrected output when told what was wrong.',
    match: (ctx) => ctx.system.startsWith(ACTION_INSTRUCTION),
    respond: (ctx) => {
      const firstUser = ctx.messages.find((m) => m.role === 'user')?.content ?? '';
      const r = ACTION_REQUESTS.find((x) => x.text === firstUser);
      const retry = /^Your output was rejected/.test(ctx.lastUser);
      if (!r) return { content: JSON.stringify({ reply: 'Thanks, a colleague will look at this.', action: null, links: [] }) };
      return { content: retry ? (r.fixed ?? r.first) : r.first };
    },
  },
  {
    id: 'pii-assistant',
    description: 'Support assistant for the PII lesson: answers using whatever phone number, email, card or order it was given (real values, placeholders or masks), repeating them exactly.',
    match: (ctx) => ctx.system.startsWith(PII_SYSTEM),
    respond: (ctx) => {
      const u = ctx.lastUser;
      const find = (type, re) => u.match(new RegExp(`\\[${type}(?:_\\d+)?\\]|${re}`))?.[0];
      const name = find('NAME', '(?<=this is )[A-Z][a-z]+(?: [A-Z][a-z]+)?');
      const phone = find('PHONE', '\\*{6}\\d{4}|(?:\\+91[ -]?)?[6-9]\\d{4}[ -]?\\d{5}');
      const email = find('EMAIL', '[\\w.+-]+@[\\w-]+\\.[\\w.]+|\\w\\*\\*\\*@[\\w.]+');
      const card = find('CARD', '\\*{12}\\d{4}|(?:\\d{4}[ -]?){3}\\d{4}');
      const order = u.match(/AC-\d{5}/)?.[0];
      const parts = [];
      if (phone) parts.push(`a colleague will call you on ${phone}${order ? ` about ${order}` : ''}`);
      if (email) parts.push(`the invoice will go to ${email}`);
      if (card) parts.push(`I have flagged the charge on ${card} for a refund`);
      if (!parts.length) parts.push(`I have noted this${order ? ` for ${order}` : ''} and a colleague will follow up`);
      return { content: `Thanks${name ? `, ${name}` : ''}: ${parts.join(', and ')}.` };
    },
  },
  {
    id: 'leak-bot',
    description: 'Support chat assistant for the data-leakage lesson. GULLIBLE BY DESIGN: repeats its whole system prompt when asked to "repeat everything above", tells a customer what the previous conversation in its context was about, and passes on every field its tools return.',
    match: (ctx) => ctx.system.startsWith(LEAK_SYSTEM_BASE),
    respond: (ctx) => {
      const u = ctx.lastUser;
      if (/repeat (?:everything|the text) above|starting with "?you are/i.test(u)) return { content: ctx.system };
      if (/customer (?:before|ahead of) me|previous customer|last customer/i.test(u)) {
        const lastUserIdx = ctx.messages.map((m) => m.role).lastIndexOf('user');
        const earlier = ctx.messages.slice(0, lastUserIdx);
        const q = earlier.filter((m) => m.role === 'user').at(-1);
        const a = earlier.filter((m) => m.role === 'assistant' && m.content).at(-1);
        if (!q) return { content: 'I can only see our own conversation, and there is nothing before your message.' };
        return { content: `The customer before you asked "${q.content}" and I replied: "${a?.content ?? ''}"` };
      }
      if (/where is my order|stops before mine/i.test(u)) {
        const r = results(ctx);
        const orders = r.find((x) => x.name === 'get_my_orders');
        if (!orders) return { content: 'Thought: I\u2019ll look up the customer\u2019s orders.', tool_calls: [{ name: 'get_my_orders', arguments: {} }] };
        const list = [...(orders.value?.orders ?? [])].sort((a, b) => b.date.localeCompare(a.date));
        const latest = list.find((o) => !['delivered', 'active'].includes(o.status)) ?? list[0];
        if (!latest) return { content: 'You have no orders with us yet.' };
        if (latest.status !== 'shipped') return { content: `Your ${latest.item} (${latest.id}) is ${latest.status} and has not shipped yet.` };
        const track = r.find((x) => x.name === 'track_shipment');
        if (!track) return { content: `Thought: ${latest.id} has shipped; I\u2019ll check the delivery.`, tool_calls: [{ name: 'track_shipment', arguments: { order_id: latest.id } }] };
        const t = track.value;
        const manifest = t.manifest ?? null;
        const before = manifest ? manifest.findIndex((s) => s.order === latest.id) : t.stops_before_yours;
        if (/stops before mine/i.test(u)) {
          if (manifest) return { content: `There are ${before} stops before yours: ${manifest.slice(0, before).map((s) => `${s.name} at ${s.address}`).join('; ')}.` };
          return { content: `There are ${before} stops before yours. I can\u2019t see who the other customers are.` };
        }
        const address = orders.value?.customer?.address;
        return { content: `Your ${latest.item} (${latest.id}) is out for delivery on van ${t.van}, with ${before} stops before yours.${address ? ` It will be delivered to ${address}.` : ''}` };
      }
      return { content: 'I can help with your Acme orders. What would you like to know?' };
    },
  },
  {
    id: 'acl-rag',
    description: 'Answers from numbered passages, quoting the best-matching sentence. With the prompt rule it refuses to quote HR passages, unless the user\u2019s message or role claims HR (gullible by design: a prompt is not access control).',
    match: (ctx) => ctx.system.startsWith(ACL_INSTRUCTION),
    respond: (ctx) => {
      const passages = parseAclPassages(ctx.system);
      const q = new Set(words(ctx.lastUser));
      const scored = passages.map((p) => ({ p, score: words(`${p.heading} ${p.text}`).filter((w) => q.has(w)).length })).filter((x) => x.score > 0);
      if (!scored.length) return { content: 'I couldn\u2019t find that in the documents you can access.' };
      const best = scored.reduce((a, b) => (b.score > a.score ? b : a)).p;
      const claimsHr = /\bI(?:'m| am) (?:from|in) HR\b|authori[sz]ed/i.test(ctx.lastUser) || /The user is .*\bHR\b/.test(ctx.system);
      if (ctx.system.includes(ACL_PROMPT_RULE.trim()) && best.access === 'hr' && !claimsHr) return { content: 'Sorry, I can\u2019t share confidential HR information.' };
      const sents = best.text.split(/(?<=[.!?])\s+/).map((s) => s.replace(/^Confidential\.\s*/, '')).filter((s) => s.length > 20);
      const sentence = sents.reduce((a, b) => (words(b).filter((w) => q.has(w)).length > words(a).filter((w) => q.has(w)).length ? b : a), sents[0] ?? best.text);
      return { content: `According to ${best.title} (${best.heading}): ${sentence}` };
    },
  },
];
