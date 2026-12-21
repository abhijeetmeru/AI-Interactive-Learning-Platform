// Simulated production traffic for Acme Cycles' support assistant, used by
// the Module 19 lessons (routing, fallbacks, budgets, rate limits, tenants,
// cost). Everything here is invented and labelled simulated: the questions,
// the mix, the token sizes, the arrival pattern and each question's
// "difficulty" (a hidden number from 0 to 1 that decides how likely a model
// is to answer it correctly). Randomness is seeded, so every run is the same.

import { createRng, hashString } from '../../engine/random.js';

/** Tokens of the shared system prompt and tool definitions (the Module 16/18 support agent). */
export const SYSTEM_TOKENS = 505;

/**
 * Request kinds. share = fraction of traffic; input = extra prompt tokens after the
 * system prompt (question, tool results, retrieved pages); output = answer tokens;
 * difficulty = range of the hidden difficulty.
 */
export const KINDS = Object.freeze({
  faq: Object.freeze({ label: 'Short FAQ question', share: 0.45, input: [20, 90], output: [40, 140], difficulty: [0.02, 0.22] }),
  order: Object.freeze({ label: 'Order lookup with a tool result', share: 0.25, input: [250, 600], output: [60, 180], difficulty: [0.1, 0.4] }),
  policy: Object.freeze({ label: 'Policy or manual question with retrieved pages', share: 0.2, input: [1200, 2600], output: [120, 360], difficulty: [0.3, 0.65] }),
  complex: Object.freeze({ label: 'Troubleshooting or comparison', share: 0.1, input: [1800, 3400], output: [300, 700], difficulty: [0.55, 0.95] }),
});

/** Question templates per kind. {order} becomes an order number, {city} a city, {model} a bike. */
export const TEMPLATES = Object.freeze({
  faq: [
    'What is your refund policy?',
    'How long does delivery take to {city}?',
    'Do you ship to {city}?',
    'What are your store hours?',
    'Can I return a helmet?',
    'How do I reset my password?',
    'Do you have a store in {city}?',
    'How much is the {model}?',
    'Is the {model} in stock?',
    'Can I pay in monthly instalments?',
  ],
  order: [
    'Where is my order {order}?',
    'Can I cancel order {order}?',
    'My order {order} says delivered but I did not get it.',
    'Can you change the delivery address for {order}?',
    'Why was I charged twice for {order}?',
    'When will order {order} arrive in {city}?',
  ],
  policy: [
    'Is the battery covered by the warranty after 20 months?',
    'Does the warranty cover a frame crack after a crash?',
    'Can I return an e-bike I have ridden for a week?',
    'Is a used charger covered if it stops working?',
    'Can I get a refund for an assembled bike that arrived damaged?',
    'How often should the {model} be serviced, and is the first service free?',
    'What does the warranty say about water damage to the motor?',
  ],
  complex: [
    'My {model} motor cuts out on hills and the battery indicator drops from 60% to 20%. What could be wrong and what should I check first?',
    'Compare the City 300 and the Trail 500 for a 15 km commute with steep hills, and tell me which battery option I need.',
    'I was charged twice, the order {order} is late and the replacement part is the wrong size. What are my options and what will each cost?',
    'The brakes on my {model} squeal after rain and the lever feels soft. Is it safe to ride, and what should the workshop check?',
    'Error E1042 appears after I clean the bike, then the display resets. Explain the likely cause and the steps to fix it.',
  ],
});

const CITIES = ['Pune', 'Mumbai', 'Nashik', 'Goa', 'Indore'];
const MODELS = ['City 300', 'City 300 Plus', 'Trail 500', 'Fold 20'];

const between = (rng, [lo, hi]) => lo + Math.floor(rng() * (hi - lo + 1));
const betweenF = (rng, [lo, hi]) => lo + rng() * (hi - lo);

function pick(rng, entries) {
  const u = rng();
  let acc = 0;
  for (const [k, v] of entries) {
    acc += v.share;
    if (u < acc) return k;
  }
  return entries.at(-1)[0];
}

/** Fill a template's slots deterministically. */
export function fillTemplate(template, rng) {
  return template
    .replace('{order}', `AC-${20000 + Math.floor(rng() * 9000)}`)
    .replace('{city}', CITIES[Math.floor(rng() * CITIES.length)])
    .replace('{model}', MODELS[Math.floor(rng() * MODELS.length)]);
}

/** Share of the day's traffic in each hour (busier in the evening). Sums to 1. */
export const HOURLY_SHAPE = Object.freeze(
  (() => {
    const w = [0.3, 0.2, 0.15, 0.1, 0.1, 0.2, 0.5, 1, 1.6, 2, 2.2, 2.3, 2.3, 2.2, 2.1, 2.1, 2.2, 2.5, 2.9, 3.2, 3, 2.4, 1.5, 0.8];
    const s = w.reduce((a, b) => a + b, 0);
    return w.map((x) => x / s);
  })(),
);

/**
 * Generate requests for the support assistant.
 * @param {{ n?: number, seed?: string, tenants?: Record<string, number>, kinds?: object, day?: boolean, ratePerSec?: number, users?: number }} o
 *   day: spread arrivals over 24 hours with HOURLY_SHAPE (seconds from midnight); otherwise Poisson at ratePerSec.
 *   tenants: share of traffic per tenant (default: all Acme).
 * @returns {{ id, kind, tenant, user, text, arrival, inputTokens, outputTokens, difficulty, u }[]}
 *   u is a fixed uniform draw per request used to decide which models answer it correctly.
 */
export function productionTraffic({ n = 1000, seed = 'acme-prod', tenants = { acme: 1 }, kinds = KINDS, day = false, ratePerSec = 5, users = 400, userSkew = 1.3 } = {}) {
  const rng = createRng(hashString(seed));
  const kindEntries = Object.entries(kinds);
  const tenantEntries = Object.entries(tenants).map(([k, share]) => [k, { share }]);
  const out = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    const kind = pick(rng, kindEntries);
    const k = kinds[kind];
    const templates = TEMPLATES[kind];
    const template = templates[Math.floor(rng() * templates.length)];
    const text = fillTemplate(template, rng);
    const tenant = pick(rng, tenantEntries);
    // users: a few heavy users and many light ones (a Zipf-like draw)
    const user = `u${1 + Math.floor(users * rng() ** userSkew)}`;
    let arrival;
    if (day) {
      const hour = pick(rng, HOURLY_SHAPE.map((s, h) => [h, { share: s }]));
      arrival = Number(hour) * 3600 + rng() * 3600;
    } else {
      if (i > 0) t += -Math.log(1 - rng()) / ratePerSec;
      arrival = t;
    }
    out.push({
      id: `q${i + 1}`,
      kind,
      tenant,
      user,
      text,
      template,
      arrival: Math.round(arrival * 1000) / 1000,
      inputTokens: SYSTEM_TOKENS + between(rng, k.input),
      outputTokens: between(rng, k.output),
      difficulty: Math.round(betweenF(rng, k.difficulty) * 1000) / 1000,
      u: rng(),
    });
  }
  if (day) {
    out.sort((a, b) => a.arrival - b.arrival || a.id.localeCompare(b.id));
  }
  return out;
}
