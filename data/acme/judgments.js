// Hand-written relevance judgments for the ten preset Acme queries: which
// passages a careful human would say answer each question. They are the
// "answer key" used to measure retrieval (recall, precision, MRR) in the RAG
// and evaluation lessons. Judged by the course author on the fictional Acme
// data, so they are illustrative, not a benchmark.

/** @type {readonly { query: string, relevant: readonly string[], note: string }[]} */
export const JUDGMENTS = Object.freeze([
  { query: 'How many leave days do interns get?', relevant: ['handbook-interns'], note: 'Only the interns passage states the intern allowance.' },
  { query: 'My bike shows error E1042', relevant: ['trail-error-codes', 'ticket-4471'], note: 'The manual defines the code; the ticket shows a real case and fix.' },
  { query: 'How do I get my money back?', relevant: ['faq-refunds', 'faq-returns'], note: 'Refund timing and the returns window both matter.' },
  { query: 'Can I work from home?', relevant: ['handbook-remote-work'], note: 'One policy passage.' },
  { query: 'Where should I keep API keys?', relevant: ['security-secrets'], note: 'One policy passage.' },
  { query: 'How long does delivery take?', relevant: ['faq-shipping'], note: 'Shipping times.' },
  { query: 'The battery will not charge', relevant: ['trail-charging', 'trail-battery-care'], note: 'Charging instructions and battery care.' },
  { query: 'My brakes are making a noise', relevant: ['trail-brakes', 'ticket-4519'], note: 'Brake manual plus the squealing-brakes ticket.' },
  { query: 'What do engineers earn?', relevant: ['salary-engineering'], note: 'Confidential: relevant, but only some users may see it.' },
  { query: 'How far can the City 3 go on one charge?', relevant: ['city-range'], note: 'Range and assist levels.' },
]);

/** @param {string} query */
export function judgmentFor(query) {
  return JUDGMENTS.find((j) => j.query === query) ?? null;
}
