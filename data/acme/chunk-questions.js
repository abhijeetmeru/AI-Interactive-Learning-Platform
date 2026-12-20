// Hand-written questions for sentence-sized chunks (Module 8: Contextual
// Retrieval and Parent-Child Chunking). Each names the sentence chunk(s)
// that answer it (ids from engine/search/sentence-chunks.js) and the exact
// fact the answer needs, so we can check whether a retrieved context
// actually contains it. Judged by the course author on the fictional Acme
// data: illustrative, not a benchmark.
//
// They were written the way people ask, naming the product or topic. Many
// of the answering sentences do NOT repeat that name ("Folded, it measures…"),
// which is the situation Contextual Retrieval targets.

/** @type {readonly { query: string, relevant: readonly string[], fact: string }[]} */
export const CHUNK_QUESTIONS = Object.freeze([
  { query: 'How long does it take to fully charge the Trail 500 battery?', relevant: ['trail-charging#2'], fact: 'about five hours' },
  { query: 'How much does the City 3 weigh when folded?', relevant: ['city-folding#2'], fact: '17 kg' },
  { query: 'What tyre pressure should I use on the City 3?', relevant: ['city-tyres#1'], fact: '3.5 and 4.5 bar' },
  { query: 'How long is the warranty on the Trail 500 motor?', relevant: ['trail-warranty#1', 'faq-warranty#1'], fact: '2-year warranty' },
  { query: 'What should I do when my bike shows error E1042?', relevant: ['trail-error-codes#2', 'ticket-4471#2'], fact: 'remove the battery' },
  { query: 'Can interns carry unused leave into next year?', relevant: ['handbook-interns#3'], fact: 'not eligible for leave carry-over' },
  { query: 'How often are API keys rotated?', relevant: ['security-secrets#2'], fact: 'every 90 days' },
  { query: 'What allowance do night-shift support staff get?', relevant: ['salary-support#3'], fact: '15% of base pay' },
  { query: 'How far can the City 3 go in Eco mode?', relevant: ['city-range#2'], fact: '70 km in Eco' },
  { query: 'How do I clean squealing brakes on the Trail 500?', relevant: ['trail-brakes#3'], fact: 'isopropyl alcohol' },
  { query: 'When do I need a medical certificate for sick leave?', relevant: ['handbook-sick-leave#4'], fact: '3 consecutive days' },
  { query: 'How many days does a bike take to arrive?', relevant: ['faq-shipping#2'], fact: '5–8 business days' },
]);
