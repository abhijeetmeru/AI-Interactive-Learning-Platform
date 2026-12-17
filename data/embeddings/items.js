// What gets embedded by scripts/generate-embeddings.mjs. Changing this file
// requires regenerating data/embeddings/acme-embeddings.js.

import { allPassages } from '../acme/corpus.js';

/** Example queries learners can pick in the embedding visualizations. */
export const PRESET_QUERIES = Object.freeze([
  'How many leave days do interns get?',
  'My bike shows error E1042',
  'How do I get my money back?',
  'Can I work from home?',
  'Where should I keep API keys?',
  'How long does delivery take?',
  'The battery will not charge',
  'My brakes are making a noise',
  'What do engineers earn?',
  'How far can the City 3 go on one charge?',
]);

/** Single words and short phrases used to build intuition in the Embeddings lesson. */
export const LESSON_WORDS = Object.freeze([
  'dog', 'puppy', 'cat', 'kitten', 'car', 'truck', 'bicycle', 'bike', 'scooter',
  'apple', 'banana', 'mango', 'king', 'queen', 'happy', 'sad', 'joyful',
  'Pune', 'Mumbai', 'refund', 'money', 'battery', 'charger', 'holiday', 'vacation',
]);

/** Lower-case word list used to build approximate vectors for free-text queries. */
export function vocabularyWords() {
  const text = [
    ...allPassages().map((p) => `${p.heading} ${p.text}`),
    ...PRESET_QUERIES,
    ...LESSON_WORDS,
  ].join(' ');
  const words = new Set(text.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? []);
  return [...words].sort();
}

/**
 * Every item to embed, in a fixed order.
 * kind: 'passage' (heading + text), 'query', 'word' (lesson word), 'vocab' (vocabulary word)
 * @returns {{ id: string, kind: 'passage'|'query'|'word'|'vocab', text: string }[]}
 */
export function embeddingItems() {
  return [
    ...allPassages().map((p) => ({ id: p.id, kind: 'passage', text: `${p.heading}. ${p.text}` })),
    ...PRESET_QUERIES.map((q, i) => ({ id: `query-${i + 1}`, kind: 'query', text: q })),
    ...LESSON_WORDS.map((w) => ({ id: `word-${w.toLowerCase()}`, kind: 'word', text: w })),
    ...vocabularyWords().map((w) => ({ id: `vocab-${w}`, kind: 'vocab', text: w })),
  ];
}
