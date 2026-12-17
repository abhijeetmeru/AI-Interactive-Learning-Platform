// Scripted behaviours of the Mock LLM. Each scenario decides whether it
// applies to a conversation (`match`) and what the "model" replies
// (`respond`). Scenarios are checked in order; the first match wins.
// Add a scenario by appending an object here (see README: "Add a Mock LLM scenario").

import { sampleNext } from '../sampling.js';

/**
 * @typedef {object} ScenarioContext
 * @property {object[]} messages      full message list
 * @property {string} system           concatenated system messages
 * @property {string} lastUser         text of the latest user message
 * @property {object[]} toolResults    tool messages after the latest user message
 * @property {object[]} tools          tool definitions offered in the request
 * @property {number} temperature
 * @property {number} topP
 * @property {number} seed
 * @property {(name: string) => boolean} hasTool
 */

/**
 * @typedef {object} Scenario
 * @property {string} id
 * @property {string} description
 * @property {(ctx: ScenarioContext) => boolean} match
 * @property {(ctx: ScenarioContext) => { content?: string|null, tool_calls?: { name: string, arguments: object }[] }} respond
 */

const STOPWORDS = new Set(
  'a an the is are was were be been do does did of to in on for at by with and or not no what which who whom how when where why can could should would may might will i you we they it this that these those my your our their me us them from as about into than then there here get got have has had'.split(
    ' ',
  ),
);
const contentWords = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOPWORDS.has(w));

function parseToolResult(msg) {
  try {
    return JSON.parse(msg.content);
  } catch {
    return msg.content;
  }
}

/** The next-word distribution behind "Name a fruit" (illustrative logits, not from a real model). */
export const FRUIT_LOGITS = Object.freeze({
  tokens: ['apple', 'banana', 'mango', 'orange', 'grapes', 'strawberry', 'pineapple', 'watermelon', 'kiwi', 'dragon fruit'],
  logits: [5.0, 4.4, 4.1, 3.9, 3.2, 2.8, 2.3, 2.0, 1.6, 0.9],
});

/** @type {Scenario[]} */
export const DEFAULT_SCENARIOS = [
  {
    id: 'weather',
    description: 'Asks for the weather in a city. Calls get_weather if offered, then answers from its result.',
    match: (ctx) => /\bweather\b/i.test(ctx.lastUser),
    respond(ctx) {
      const city = ctx.lastUser.match(/\b(?:in|for|at)\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)/)?.[1] ?? null;
      const result = ctx.toolResults.find((m) => m.name === 'get_weather' || ctx.toolCallName(m.tool_call_id) === 'get_weather');
      if (result) {
        const data = parseToolResult(result);
        if (data && typeof data === 'object' && 'temp_c' in data) {
          return { content: `It is ${data.temp_c}°C and ${data.condition ?? 'clear'} in ${data.city ?? city ?? 'that city'} right now.` };
        }
        return { content: `The weather service says: ${typeof data === 'string' ? data : JSON.stringify(data)}` };
      }
      if (!city) return { content: 'Which city would you like the weather for?' };
      if (ctx.hasTool('get_weather')) return { content: null, tool_calls: [{ name: 'get_weather', arguments: { city } }] };
      return { content: `I don't have access to live weather data, so I can't tell you the current weather in ${city}. A weather tool or website would have it.` };
    },
  },
  {
    id: 'exchange-rate',
    description: 'Converts USD to INR. Calls get_exchange_rate (ReAct style: a visible Thought, then an Action).',
    match: (ctx) => /\b(usd|dollars?)\b.*\b(inr|rupees?)\b/i.test(ctx.lastUser),
    respond(ctx) {
      const amount = Number(ctx.lastUser.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(?:usd|dollars?|\$)/i)?.[1] ?? NaN);
      const result = ctx.toolResults.find((m) => ctx.toolCallName(m.tool_call_id) === 'get_exchange_rate');
      if (result) {
        const data = parseToolResult(result);
        const rate = typeof data === 'object' && data !== null ? Number(data.rate) : Number(data);
        if (!Number.isFinite(rate)) return { content: `Thought: the tool returned something I can't use (${result.content}).\nAnswer: Sorry, I couldn't get a valid exchange rate.` };
        if (Number.isFinite(amount)) {
          const inr = Math.round(amount * rate * 100) / 100;
          return { content: `Thought: now I can answer.\nAnswer: At ${rate} INR per USD, ${amount} USD is about ${inr.toLocaleString('en-IN')} INR.` };
        }
        return { content: `Thought: now I can answer.\nAnswer: 1 USD is ${rate} INR.` };
      }
      if (ctx.hasTool('get_exchange_rate')) {
        return { content: 'Thought: I need today’s USD to INR exchange rate.', tool_calls: [{ name: 'get_exchange_rate', arguments: { from: 'USD', to: 'INR' } }] };
      }
      return { content: 'I need a current exchange rate to answer that, and I have no tool to look it up. Rates change every day.' };
    },
  },
  {
    id: 'name-a-fruit',
    description: 'Names a fruit by sampling from a fixed next-word distribution — temperature and top-p change the answer.',
    match: (ctx) => /\bname (?:a|one) fruit\b/i.test(ctx.lastUser),
    respond(ctx) {
      const { token } = sampleNext({ ...FRUIT_LOGITS, temperature: ctx.temperature, topP: ctx.topP, seed: ctx.seed });
      return { content: token[0].toUpperCase() + token.slice(1) + '.' };
    },
  },
  {
    id: 'grounded-answer',
    description: 'Answers from a "Context:" block in the user message, quoting the best-matching sentence with its [source id].',
    match: (ctx) => /\bcontext\s*:/i.test(ctx.lastUser),
    respond(ctx) {
      const text = ctx.lastUser;
      const qMatch = text.match(/question\s*:\s*([\s\S]*)$/i);
      const question = qMatch ? qMatch[1].trim() : text;
      const contextPart = text.slice(text.search(/context\s*:/i), qMatch ? qMatch.index : undefined);
      const passages = [...contextPart.matchAll(/\[([^\]]+)\]\s*([^\n[]+)/g)].map((m) => ({ id: m[1].trim(), text: m[2].trim() }));
      const qWords = new Set(contentWords(question));
      let best = null;
      for (const p of passages) {
        for (const sentence of p.text.split(/(?<=[.!?])\s+/)) {
          const overlap = contentWords(sentence).filter((w) => qWords.has(w)).length;
          if (overlap > 0 && (!best || overlap > best.overlap)) best = { overlap, sentence, id: p.id };
        }
      }
      if (!best) return { content: 'I could not find the answer in the provided context.' };
      return { content: `${best.sentence} [${best.id}]` };
    },
  },
  {
    id: 'fallback',
    description: 'Anything else: explains what this scripted model can do.',
    match: () => true,
    respond: () => ({
      content:
        'I am the course’s Mock LLM, a scripted model that always answers the same way. I can: tell the weather (offer a get_weather tool), convert USD to INR (offer get_exchange_rate), "name a fruit" (try different temperatures), or answer from a "Context:" block followed by "Question:".',
    }),
  },
];
