// Acme Cycles' shop facts over twelve weeks, for the "RAG vs fine-tuning"
// lesson (Module 17). Prices, stock and policies change on set weeks; a new
// bike launches in week 5. All products, prices and policies are invented.

export const WEEKS = 12;

export const PRODUCTS = Object.freeze([
  { id: 'trail-500', name: 'Trail 500 e-bike' },
  { id: 'city-300', name: 'City 300 e-bike' },
  { id: 'city-300-plus', name: 'City 300 Plus e-bike', launchWeek: 5 },
  { id: 'kids-16', name: 'Kids 16 bike' },
  { id: 'aero-helmet', name: 'Aero helmet' },
  { id: 'commuter-lock', name: 'Commuter lock' },
  { id: 'led-lights', name: 'LED light set' },
]);

/** Each fact: its value from week 0, and the weeks it changes ([week, newValue]). */
export const FACTS = Object.freeze({
  'price:trail-500': { start: 84999, changes: [[8, 89999]] },
  'price:city-300': { start: 62499, changes: [] },
  'price:city-300-plus': { start: null, changes: [[5, 69999]] },
  'price:kids-16': { start: 9999, changes: [] },
  'price:aero-helmet': { start: 3499, changes: [[3, 2799], [6, 3499]] },
  'price:commuter-lock': { start: 1999, changes: [[10, 2199]] },
  'price:led-lights': { start: 1299, changes: [] },
  'stock:trail-500': { start: 'in stock', changes: [] },
  'stock:city-300': { start: 'in stock', changes: [[7, 'out of stock'], [9, 'in stock']] },
  'stock:kids-16': { start: 'in stock', changes: [[4, 'out of stock'], [7, 'in stock']] },
  'stock:aero-helmet': { start: 'in stock', changes: [] },
  'policy:return-days': { start: 30, changes: [[6, 15]] },
  'policy:free-shipping': { start: 2000, changes: [[9, 2500]] },
  'policy:battery-warranty': { start: 2, changes: [] },
  'policy:support-hours': { start: '9 am to 7 pm IST, Monday to Saturday', changes: [] },
  'sells:city-300-plus': { start: 'no', changes: [[5, 'yes']] },
});

/** Customer questions, one per fact. */
export const QUESTIONS = Object.freeze([
  { id: 'q01', fact: 'price:trail-500', text: 'How much does the Trail 500 e-bike cost?' },
  { id: 'q02', fact: 'price:city-300', text: 'What is the price of the City 300 e-bike?' },
  { id: 'q03', fact: 'price:city-300-plus', text: 'How much is the City 300 Plus e-bike?' },
  { id: 'q04', fact: 'price:kids-16', text: 'What does the Kids 16 bike cost?' },
  { id: 'q05', fact: 'price:aero-helmet', text: 'How much is the Aero helmet?' },
  { id: 'q06', fact: 'price:commuter-lock', text: 'What is the price of the Commuter lock?' },
  { id: 'q07', fact: 'price:led-lights', text: 'How much does the LED light set cost?' },
  { id: 'q08', fact: 'stock:trail-500', text: 'Is the Trail 500 e-bike in stock?' },
  { id: 'q09', fact: 'stock:city-300', text: 'Is the City 300 e-bike available right now?' },
  { id: 'q10', fact: 'stock:kids-16', text: 'Do you have the Kids 16 bike in stock?' },
  { id: 'q11', fact: 'stock:aero-helmet', text: 'Is the Aero helmet in stock?' },
  { id: 'q12', fact: 'policy:return-days', text: 'How many days do I have to return something?' },
  { id: 'q13', fact: 'policy:free-shipping', text: 'What is the minimum order for free shipping?' },
  { id: 'q14', fact: 'policy:battery-warranty', text: 'How long is the battery warranty?' },
  { id: 'q15', fact: 'policy:support-hours', text: 'What are your support hours?' },
  { id: 'q16', fact: 'sells:city-300-plus', text: 'Do you sell the City 300 Plus?' },
]);

/** Acme's house style for replies (what the fine-tuned model learns from examples). */
export const HOUSE_STYLE = Object.freeze({
  opener: 'Hi!',
  signOff: '\u2014 Acme Support',
  maxWords: 40,
  rupees: 'Prices as \u20b9 with commas, e.g. \u20b984,999',
});

export const STYLE_GUIDE = `Acme Cycles house style for every reply:
1. Start with "Hi!" on its own.
2. Answer in one or two short sentences, at most 40 words in total.
3. Write prices with the rupee sign and commas, for example \u20b984,999. Never write "INR" or "Rs".
4. End with a new line and "\u2014 Acme Support".
5. If the information is not in the provided context, say you will check and get back, never guess.`;

export const STYLE_EXAMPLES = Object.freeze([
  ['What is the price of the Rain jacket?', 'Hi!\nThe Rain jacket costs \u20b92,499 and comes in three sizes.\n\u2014 Acme Support'],
  ['Can I return a helmet I wore once?', 'Hi!\nSorry, helmets can only be returned unused, for safety reasons.\n\u2014 Acme Support'],
  ['Do you deliver to Kochi?', 'Hi!\nYes, we deliver to Kochi, usually within four working days.\n\u2014 Acme Support'],
]);

export const SHORT_SYSTEM = 'You are Acme Cycles\u2019 support assistant.';
