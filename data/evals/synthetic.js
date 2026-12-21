// Module 11 data: synthetic test questions for the Ask Acme assistant.
// The "naive" list is what a model gives for "Write 20 test questions for an
// e-bike shop's support bot" (scripted, written to show the typical result:
// polite, happy-path, repetitive). The dimensions and templates drive the
// simulated tuple-based generator; GENERATOR_SLIPS are mistakes the
// simulated generator makes on purpose (invented products), and REVIEW holds
// the support lead's decisions after reading the generated questions.
// All invented.

export const DIMENSIONS = Object.freeze({
  product: Object.freeze(['Trail 500', 'City 3', 'helmet']),
  intent: Object.freeze(['return', 'warranty', 'how-to', 'order status']),
  persona: Object.freeze(['first-time rider', 'frustrated customer', 'writes in Hinglish']),
});

export const NAIVE_PROMPT = 'Write 20 test questions for an e-bike shop\u2019s customer support bot. One per line.';

export const NAIVE_QUESTIONS = Object.freeze([
  'Where is my order?',
  'When will my order arrive?',
  'How can I track my order?',
  'Where is my Trail 500 order?',
  'How do I return my Trail 500?',
  'Can I return my e-bike?',
  'What is your return policy?',
  'How do I charge my Trail 500?',
  'How long does the battery last?',
  'How long does it take to charge the Trail 500?',
  'Does the Trail 500 have a warranty?',
  'What does the warranty cover?',
  'How do I contact customer support?',
  'Can I change my delivery address?',
  'When will my Trail 500 arrive?',
  'How do I track my Trail 500 delivery?',
  'What payment methods do you accept?',
  'Can I cancel my order?',
  'Is the Trail 500 waterproof?',
  'How do I return an item?',
]);

/** How-to questions depend on the product (what each one actually needs). */
const HOWTO = Object.freeze({
  'Trail 500': ['I\u2019m new to e-bikes. How do I charge the Trail 500 battery for the first time?', 'My Trail 500 won\u2019t charge and I\u2019ve tried EVERYTHING. What am I supposed to do now?', 'Trail 500 ki battery kaise charge karein? Pehli baar hai.'],
  'City 3': ['I\u2019m new to e-bikes. How do I fold the City 3?', 'This City 3 is impossible to fold. Who designed this?? How does it work?', 'City 3 ko fold kaise karte hain?'],
  helmet: ['I\u2019m new to e-bikes. How do I adjust the straps on my helmet?', 'The helmet straps keep slipping and it\u2019s driving me mad. How do I fix them?', 'Helmet ke straps kaise adjust karein?'],
});

/** Question templates by intent, one per persona (in DIMENSIONS order). {p} is the product. */
export const TEMPLATES = Object.freeze({
  return: ['I bought a {p} last week and it doesn\u2019t suit me. How do I return it?', 'This {p} is useless and I want my money back NOW. How do I return it???', '{p} return karna hai, kaise karun?'],
  warranty: ['Does the {p} come with a warranty, and for how long?', 'My {p} broke after two months. You\u2019d better cover this under warranty.', '{p} ka warranty kitne saal ka hai?'],
  'how-to': null,
  'order status': ['I ordered a {p} yesterday. When will it arrive?', 'Where is my order #58213?? It\u2019s been ages and nobody answers.', 'Mera {p} order kab tak aayega?'],
});

/** The question the simulated generator writes for a tuple. */
export function templateQuestion({ product, intent, persona }) {
  const i = DIMENSIONS.persona.indexOf(persona);
  if (intent === 'how-to') return HOWTO[product][i];
  return TEMPLATES[intent][i].replaceAll('{p}', product);
}

/** Simulated generator mistakes: the "model" names a product Acme does not sell. Key = product|intent|persona. */
export const GENERATOR_SLIPS = Object.freeze({
  'helmet|warranty|first-time rider': 'Does the Acme Trail 500 Pro helmet come with a warranty, and for how long?',
  'City 3|how-to|frustrated customer': 'This City 5 is impossible to fold. Who designed this?? How does it work?',
});

/** The products Acme sells (the validity check accepts only these model names). */
export const KNOWN_PRODUCTS = Object.freeze(['Trail 500', 'City 3']);

/** The support lead's review of the generated questions that passed the automatic filters. Key = product|intent|persona. Default: keep. */
export const REVIEW = Object.freeze({
  'helmet|how-to|first-time rider': { decision: 'reject', reason: 'Odd mix: helmet straps have nothing to do with being new to e-bikes. The Hinglish and frustrated versions cover it.' },
  'helmet|how-to|frustrated customer': { decision: 'edge case', reason: 'Our documents do not cover helmet straps, so the right answer is "I don\u2019t know, here is how to reach support". Keep it as an unanswerable case.' },
  'helmet|how-to|writes in Hinglish': { decision: 'edge case', reason: 'Not covered by our documents either; expected answer: say so politely, in Hinglish if possible.' },
  'helmet|warranty|writes in Hinglish': { decision: 'edge case', reason: 'Our warranty pages only cover bikes. The answer must not invent a helmet warranty.' },
  'Trail 500|return|writes in Hinglish': { decision: 'reject', reason: 'Almost the same words as the City 3 Hinglish return question, and the answer is the same 14-day rule. One of the two is enough.' },
});
