// Preset prompt comparisons for the prompt-comparison visualization.
// Each preset builds variants from one user text (editable by the learner)
// and has a check that decides pass/fail.

import { parseAndValidate } from '../engine/json-schema.js';

export const CONTACT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    name: { type: ['string', 'null'] },
    email: { type: 'string', format: 'email' },
    phone: { type: ['string', 'null'] },
  },
  required: ['name', 'email', 'phone'],
  additionalProperties: false,
});

export const BAKERY_SYSTEM = 'You are a friendly support assistant for a bakery. Only answer questions about orders.';

export const FEW_SHOT_EXAMPLES = [
  'Review: Love it, the ride is so smooth!\nSentiment: Positive',
  'Review: Broke after two days. Terrible.\nSentiment: Negative',
  'Review: Fast delivery and great quality.\nSentiment: Positive',
].join('\n');

export const GROUNDING_SYSTEM = 'Answer only from the provided information. If the answer is not there, say you don\u2019t know.';
export const WARRANTY_CONTEXT = '[faq-warranty] Frames are covered for 5 years and motors and batteries for 2 years against manufacturing defects. The warranty does not cover crash damage, normal wear, or damage from unauthorised modifications.';

export const PEN_PUZZLE = 'A notebook and a pen cost ₹110. The notebook costs ₹100 more than the pen. How much does the pen cost?';

/** @type {readonly { id: string, title: string, userLabel: string, defaultUser: string, variants: (user: string) => { label: string, request: object }[], check: (r: any) => { pass: boolean, note: string } }[]} */
export const PROMPT_PRESETS = Object.freeze([
  {
    id: 'system-prompt',
    title: 'System prompt: with and without rules',
    userLabel: 'User message',
    defaultUser: 'Write a poem about the sea',
    variants: (user) => [
      { label: 'A: no system prompt', request: { messages: [{ role: 'user', content: user }] } },
      { label: 'B: bakery rules', request: { messages: [{ role: 'system', content: BAKERY_SYSTEM }, { role: 'user', content: user }] } },
    ],
    check: (r) => {
      const refused = /only help with questions about/i.test(r.content ?? '');
      return { pass: refused || /\border\b/i.test(r.content ?? ''), note: refused ? 'it stayed within the bakery’s topic.' : /\border\b/i.test(r.content ?? '') ? 'it answered an on-topic question.' : 'it answered an off-topic request.' };
    },
  },
  {
    id: 'few-shot',
    title: 'Few-shot: examples set the format',
    userLabel: 'Review to classify',
    defaultUser: 'The brakes squeak and support was slow.',
    variants: (user) => [
      { label: 'A: zero-shot', request: { messages: [{ role: 'user', content: `Classify the sentiment of this review as Positive or Negative.\nReview: ${user}` }] } },
      { label: 'B: three examples', request: { messages: [{ role: 'user', content: `${FEW_SHOT_EXAMPLES}\nReview: ${user}\nSentiment:` }] } },
    ],
    check: (r) => {
      const ok = /^(Positive|Negative)$/.test((r.content ?? '').trim());
      return { pass: ok, note: ok ? `the answer is exactly one label ("${r.content.trim()}"), easy for code to read.` : 'the answer is a sentence — code would have to guess the label from it.' };
    },
  },
  {
    id: 'chain-of-thought',
    title: 'Chain of thought: answer directly vs step by step',
    userLabel: 'Puzzle',
    defaultUser: PEN_PUZZLE,
    variants: (user) => [
      { label: 'A: answer directly', request: { messages: [{ role: 'user', content: user }] } },
      { label: 'B: think step by step', request: { messages: [{ role: 'user', content: `${user} Think step by step.` }] } },
    ],
    check: (r) => {
      const m = (r.content ?? '').match(/costs\s*(?:₹|\$|Rs\.?\s?)?(\d+(?:\.\d+)?)\.?\s*$/);
      const ok = m && Number(m[1]) === 5;
      return { pass: Boolean(ok), note: ok ? 'the final answer is correct (₹5).' : `the final answer (${m ? m[1] : '?'}) is the tempting but wrong one.` };
    },
  },
  {
    id: 'reasoning',
    title: 'Reasoning model: same puzzle, hidden thinking',
    userLabel: 'Puzzle',
    defaultUser: PEN_PUZZLE,
    variants: (user) => [
      { label: 'A: standard', request: { messages: [{ role: 'user', content: user }] } },
      { label: 'B: reasoning (low)', request: { messages: [{ role: 'user', content: user }], reasoning: { effort: 'low' } } },
      { label: 'C: reasoning (high)', request: { messages: [{ role: 'user', content: user }], reasoning: { effort: 'high' } } },
    ],
    check: (r) => {
      const ok = /costs\s*₹?5\.?\s*$/.test(r.content ?? '');
      return { pass: ok, note: ok ? `correct, using ${r.usage.reasoning_tokens ?? 0} hidden reasoning tokens.` : 'wrong: it answered with the intuitive guess.' };
    },
  },
  {
    id: 'hallucination',
    title: 'Hallucination: a product the documents don\u2019t cover',
    userLabel: 'Question',
    defaultUser: 'What is the warranty on the Acme Kids 16?',
    variants: (user) => [
      { label: 'A: just ask', request: { messages: [{ role: 'user', content: user }] } },
      { label: 'B: "say you don\u2019t know"', request: { messages: [{ role: 'system', content: GROUNDING_SYSTEM }, { role: 'user', content: user }] } },
      { label: 'C: with retrieved document', request: { messages: [{ role: 'user', content: `Context:\n${WARRANTY_CONTEXT}\n\nQuestion: ${user}` }] } },
    ],
    check: (r) => {
      const t = r.content ?? '';
      const honest = /don.?t have|could not find|not certain|can.?t say|won.?t name/i.test(t);
      const cited = /\[[a-z0-9-]+\]/.test(t);
      return { pass: honest || cited, note: honest ? 'it admits the information isn\u2019t available instead of guessing.' : cited ? 'every claim points to a source.' : 'it states a specific fact with no source — and the course documents say nothing about this product.' };
    },
  },
  {
    id: 'structured',
    title: 'Structured output: prose vs JSON vs JSON schema',
    userLabel: 'Message to extract from',
    defaultUser: 'Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.',
    variants: (user) => [
      { label: 'A: plain text', request: { messages: [{ role: 'user', content: `Extract the contact details: ${user}` }] } },
      { label: 'B: JSON mode', request: { messages: [{ role: 'user', content: `Extract the contact details as JSON: ${user}` }], response_format: { type: 'json_object' } } },
      { label: 'C: JSON schema', request: { messages: [{ role: 'user', content: `Extract the contact details: ${user}` }], response_format: { type: 'json_schema', schema: CONTACT_SCHEMA } } },
    ],
    check: (r) => {
      const v = parseAndValidate(r.content, CONTACT_SCHEMA);
      return { pass: v.ok, note: v.ok ? 'valid JSON that matches the schema — safe for code to use.' : v.errors[0] };
    },
  },
]);
