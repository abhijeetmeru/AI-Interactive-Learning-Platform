// Module 8 query data over the fictional Acme corpus. Everything a "model"
// writes here (rewrites, sub-questions, pretend answers) is SCRIPTED: the
// course author wrote what a typical language model would produce, so the
// lessons can run offline and give the same result every time. A real model
// would write something similar, not identical. The relevance judgments are
// hand-written and illustrative, like data/acme/judgments.js.

/**
 * Short chats that end in a follow-up question which makes no sense on its own.
 * `rewrite` is the scripted standalone question; `relevant` the passages that answer it.
 * @type {readonly { id: string, turns: { role: 'user'|'assistant', content: string }[], followUp: string, rewrite: string, relevant: readonly string[] }[]}
 */
export const CONVERSATIONS = Object.freeze([
  {
    id: 'interns',
    turns: [
      { role: 'user', content: 'How many days of annual leave do full-time employees get?' },
      { role: 'assistant', content: 'Full-time employees get 24 days of paid annual leave per calendar year.' },
    ],
    followUp: 'What about interns?',
    rewrite: 'How many days of paid leave do interns get?',
    relevant: ['handbook-interns'],
  },
  {
    id: 'sick-carry',
    turns: [
      { role: 'user', content: 'Can I carry unused annual leave into next year?' },
      { role: 'assistant', content: 'Yes, up to 6 unused days; any further unused days lapse on 31 December.' },
    ],
    followUp: 'And sick leave?',
    rewrite: 'Can unused sick leave be carried over into next year?',
    relevant: ['handbook-sick-leave'],
  },
  {
    id: 'e1042-fix',
    turns: [
      { role: 'user', content: 'My Trail 500 display shows error E1042.' },
      { role: 'assistant', content: 'E1042 means the display cannot communicate with the battery.' },
    ],
    followUp: 'How do I fix it?',
    rewrite: 'How do I fix error E1042 on the Trail 500?',
    relevant: ['trail-error-codes', 'ticket-4471'],
  },
  {
    id: 'bike-shipping',
    turns: [
      { role: 'user', content: 'How long does shipping take for accessories?' },
      { role: 'assistant', content: 'Accessories ship within 2 business days and arrive in 3–5 days in most Indian cities.' },
    ],
    followUp: 'And for bikes?',
    rewrite: 'How long does shipping take for bikes?',
    relevant: ['faq-shipping'],
  },
  {
    id: 'refund-timing',
    turns: [
      { role: 'user', content: 'What is the returns window for bikes?' },
      { role: 'assistant', content: 'You can return bikes within 14 days of delivery.' },
    ],
    followUp: 'When do I get my money back?',
    rewrite: 'How long does a refund take after I return a bike?',
    relevant: ['faq-refunds'],
  },
  {
    id: 'cold-range',
    turns: [
      { role: 'user', content: 'How far can the City 3 go on one charge?' },
      { role: 'assistant', content: 'Typically 70 km in Eco, 50 km in Normal and 35 km in Boost.' },
    ],
    followUp: 'Does cold weather change that?',
    rewrite: 'Does cold weather reduce the range of the City 3?',
    relevant: ['city-range'],
  },
  {
    id: 'charge-time',
    turns: [
      { role: 'user', content: 'How should I store my Trail 500 battery over the winter?' },
      { role: 'assistant', content: 'Keep it at 40–60% charge in a cool, dry place and top it up every three months.' },
    ],
    followUp: 'How long does it take to charge it fully?',
    rewrite: 'How long does a full charge of the Trail 500 battery take?',
    relevant: ['trail-charging'],
  },
  {
    id: 'pads-warranty',
    turns: [
      { role: 'user', content: 'How long is the warranty on the Trail 500 frame?' },
      { role: 'assistant', content: 'The frame has a 5-year warranty from the date of purchase.' },
    ],
    followUp: 'Are brake pads covered too?',
    rewrite: 'Does the Trail 500 warranty cover brake pads?',
    relevant: ['trail-warranty', 'faq-warranty'],
  },
]);

/**
 * A tiny hand-written synonym list for query expansion: words customers and
 * staff use → words the Acme documents use. Teams usually build lists like
 * this from search logs (queries that found nothing).
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const SYNONYMS = Object.freeze({
  earn: ['salary', 'pay'],
  engineers: ['engineer', 'engineering'],
  money: ['refund'],
  delivery: ['shipping'],
  home: ['remote'],
  noise: ['squealing'],
});

/**
 * Questions that need two passages, with the scripted sub-questions a model
 * would split them into (multi-query / decomposition).
 * @type {readonly { query: string, subQueries: readonly string[], relevant: readonly string[] }[]}
 */
export const DECOMPOSITIONS = Object.freeze([
  {
    query: 'How do I send back a bike, and when will the money reach my account?',
    subQueries: ['How do I return a bike?', 'How long does a refund take?'],
    relevant: ['faq-returns', 'faq-refunds'],
  },
  {
    query: 'My Trail 500 will not charge and the screen shows E1042',
    subQueries: ['Trail 500 battery will not charge', 'What does error E1042 mean?'],
    relevant: ['trail-charging', 'trail-error-codes'],
  },
  {
    query: 'Before I travel for work, what can I claim for meals and can I work remotely on the trip?',
    subQueries: ['How much are meals reimbursed when travelling?', 'Can I work remotely?'],
    relevant: ['handbook-expenses', 'handbook-remote-work'],
  },
]);

/**
 * HyDE: the pretend answer a general-purpose model writes for each of the ten
 * judged questions WITHOUT seeing Acme's documents. They are plausible but
 * generic, and some details are wrong for Acme (on purpose: that is what HyDE
 * drafts are like). Keyed by the exact question text.
 * @type {Readonly<Record<string, string>>}
 */
export const HYDE_DRAFTS = Object.freeze({
  'How many leave days do interns get?':
    'Interns usually receive one or two days of paid leave for each month of their internship. The exact allowance depends on the company leave policy and how long the internship lasts.',
  'My bike shows error E1042':
    'Error E1042 usually means a communication fault between the display and the battery or motor controller. Turn the bike off, check that the battery is seated correctly and that the connectors are clean, then switch it on again.',
  'How do I get my money back?':
    'To get a refund, return the item within the returns period in its original condition. Once the return has been received and inspected, the refund is paid to your original payment method, usually within 5 to 10 business days.',
  'Can I work from home?':
    'Many companies let employees work remotely for part of the week, with their manager\u2019s approval. Remote workers must use a secure connection and protect company data.',
  'Where should I keep API keys?':
    'Never hard-code API keys in source code. Store them in environment variables or a dedicated secrets manager, limit who can read them, and rotate them regularly.',
  'How long does delivery take?':
    'Standard delivery usually takes 3 to 7 business days, depending on your location. You will receive a tracking number by email once your order has been dispatched.',
  'The battery will not charge':
    'If an e-bike battery will not charge, check that the charger is plugged in and its light is on, look for dirt or damage in the charging port, and make sure the battery is at room temperature. If it still does not charge, the battery or the charger may need replacing.',
  'My brakes are making a noise':
    'Noisy or squealing disc brakes are usually caused by contaminated or worn brake pads or rotors. Clean the rotors with isopropyl alcohol, and replace the pads if they are worn or soaked with oil.',
  'What do engineers earn?':
    'Engineer salaries depend on level and location. A junior engineer earns less than a senior engineer, and pay is usually set in salary bands that are reviewed every year.',
  'How far can the City 3 go on one charge?':
    'Most folding electric bikes travel between 40 and 80 km on one charge, depending on the assist level, rider weight, terrain and weather. A lower assist mode gives the longest range.',
});
