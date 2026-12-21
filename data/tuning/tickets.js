// Acme Cycles support tickets for the distillation lesson (Module 17).
// Generated from templates with a seeded random generator, so the same
// 1,600 tickets come out every time. Every ticket has a gold category from
// its template (what Acme's support leads would label it). All names,
// products, orders and cities are invented.

import { createRng } from '../../engine/random.js';

export const CATEGORIES = Object.freeze(['delivery', 'refund', 'warranty', 'product', 'account']);

export const CATEGORY_NOTES = Object.freeze({
  delivery: 'Where an order is, delays, tracking, delivery address or slot for an order on its way.',
  refund: 'Returns, cancellations and getting money back, including the status of a refund.',
  warranty: 'Faults that appear after use, repairs and warranty claims.',
  product: 'Questions before or after buying: specifications, sizes, compatibility, how to use.',
  account: 'Signing in, passwords, email, invoices and account settings.',
});

const PRODUCTS = ['Trail 500 e-bike', 'City 300 e-bike', 'Kids 16 bike', 'Aero helmet', 'Commuter lock', 'Trail 500 battery', 'LED light set', 'Rain jacket'];
const PARTS = ['motor', 'frame', 'battery', 'brakes', 'display', 'charger'];
const CITIES = ['Pune', 'Kochi', 'Jaipur', 'Mysuru', 'Shillong', 'Indore'];
const NAMES = ['Asha', 'Rohan', 'Meera', 'Kabir', 'Zoya', 'Dev', 'Ira', 'Farhan'];
const OPENERS = ['', '', 'Hi,', 'Hello,', 'Hey team,', 'Good morning,'];
const CLOSERS = ['', '', 'Thanks.', 'Please help.', 'Regards, {name}', 'Thank you!'];

/** Templates: [category, text, kind]. kind 'hard' marks wording that mixes cues from two categories. */
export const TEMPLATES = Object.freeze([
  // delivery
  ['delivery', 'Where is my order {order}? It was supposed to arrive {day}.', 'plain'],
  ['delivery', 'My {product} has not arrived yet, order {order}.', 'plain'],
  ['delivery', 'The tracking page for {order} has not updated in {n} days.', 'plain'],
  ['delivery', 'Can you tell me when the courier will deliver my {product}?', 'plain'],
  ['delivery', 'Order {order} shows delivered but nothing came to my door.', 'plain'],
  ['delivery', 'Can I change the delivery address for order {order} to {city}?', 'hard'],
  ['delivery', 'How long does shipping to {city} usually take?', 'hard'],
  ['delivery', 'Is it possible to pick a delivery slot for the {product}?', 'plain'],
  ['delivery', 'The parcel with my {product} is stuck in {city}.', 'plain'],
  ['delivery', 'My {product} is late and I need it by {day}.', 'plain'],
  ['delivery', 'Has order {order} been shipped yet?', 'plain'],
  // refund
  ['refund', 'I want to return the {product} I bought last week.', 'plain'],
  ['refund', 'Please cancel order {order}, I ordered the wrong size.', 'plain'],
  ['refund', 'When will I get my money back for order {order}?', 'plain'],
  ['refund', 'I returned the {product} {n} days ago and still have no refund.', 'plain'],
  ['refund', 'My {product} arrived damaged and I want my money back.', 'hard'],
  ['refund', 'I never received my refund for order {order}.', 'hard'],
  ['refund', 'How do I send back the {product}? It does not fit.', 'plain'],
  ['refund', 'Can I get a refund instead of an exchange for the {product}?', 'plain'],
  ['refund', 'I changed my mind about the {product}, how do I return it?', 'plain'],
  ['refund', 'The wrong colour {product} was delivered, I would like a refund.', 'hard'],
  // warranty
  ['warranty', 'The {part} on my {product} stopped working after {n} months.', 'plain'],
  ['warranty', 'Is the {part} covered by warranty? It makes a grinding noise.', 'plain'],
  ['warranty', 'How do I make a warranty claim for my {product}?', 'plain'],
  ['warranty', 'My {product} {part} is faulty, can it be repaired?', 'plain'],
  ['warranty', 'The {product} will not charge any more, I bought it {n} months ago.', 'plain'],
  ['warranty', 'The {part} cracked during a normal ride.', 'plain'],
  ['warranty', 'My {product} stopped charging after {n} months, can I get a refund?', 'hard'],
  ['warranty', 'Does the warranty cover the {part} on the {product}?', 'hard'],
  ['warranty', 'The display on my {product} shows error E07 and the motor cuts out.', 'plain'],
  ['warranty', 'Where can I get my {product} repaired in {city}?', 'hard'],
  // product
  ['product', 'What is the range of the {product} on one charge?', 'plain'],
  ['product', 'Which frame size of the {product} suits someone 170 cm tall?', 'plain'],
  ['product', 'Does the {product} fit a child seat?', 'plain'],
  ['product', 'Is the {product} waterproof?', 'plain'],
  ['product', 'How heavy is the {product}?', 'plain'],
  ['product', 'Can I use the {product} with the City 300 e-bike?', 'plain'],
  ['product', 'How do I adjust the brakes on the {product}?', 'plain'],
  ['product', 'Do you sell a spare {part} for the {product}?', 'hard'],
  ['product', 'How long does the {product} battery take to charge fully?', 'hard'],
  ['product', 'Is the {product} available in {city}?', 'plain'],
  // account
  ['account', 'I forgot my password and cannot sign in.', 'plain'],
  ['account', 'How do I change the email address on my Acme account?', 'plain'],
  ['account', 'Where can I download the invoice for order {order}?', 'hard'],
  ['account', 'Please delete my account and my data.', 'plain'],
  ['account', 'I get an error when I try to log in on the app.', 'plain'],
  ['account', 'I cannot log in to track my order {order}.', 'hard'],
  ['account', 'How do I update my phone number in my profile?', 'plain'],
  ['account', 'My account was locked after too many attempts.', 'plain'],
  ['account', 'Can I add a GST number to my invoices?', 'plain'],
  ['account', 'I am not getting the sign-in code by email.', 'plain'],
]);

const DAYS = ['yesterday', 'on Monday', 'last Friday', 'today', 'by the weekend'];

function fill(text, rng) {
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return text
    .replace('{order}', `AC-${10000 + Math.floor(rng() * 90000)}`)
    .replace('{product}', pick(PRODUCTS))
    .replace('{product}', pick(PRODUCTS))
    .replace('{part}', pick(PARTS))
    .replace('{city}', pick(CITIES))
    .replace('{n}', String(2 + Math.floor(rng() * 12)))
    .replace('{day}', pick(DAYS));
}

/** Generate tickets: { id, text, gold, template, kind }. */
export function generateTickets({ n = 1600, seed = 2027 } = {}) {
  const rng = createRng(seed);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = Math.floor(rng() * TEMPLATES.length);
    const [gold, text, kind] = TEMPLATES[t];
    const body = fill(text, rng);
    const opener = pick(OPENERS);
    const closer = pick(CLOSERS).replace('{name}', pick(NAMES));
    out.push({ id: `tk${String(i + 1).padStart(4, '0')}`, text: [opener, body, closer].filter(Boolean).join(' '), gold, template: t, kind });
  }
  return out;
}

/** The fixed split used in the lesson: 300 test, 100 hand-labelled, 1,200 unlabelled (the transfer set). */
export const SPLIT = Object.freeze({ test: 300, gold: 100, transfer: 1200 });

let cache = null;
export function ticketSplit() {
  if (cache) return cache;
  const all = generateTickets({ n: SPLIT.test + SPLIT.gold + SPLIT.transfer });
  cache = Object.freeze({ test: all.slice(0, SPLIT.test), gold: all.slice(SPLIT.test, SPLIT.test + SPLIT.gold), transfer: all.slice(SPLIT.test + SPLIT.gold), all });
  return cache;
}
