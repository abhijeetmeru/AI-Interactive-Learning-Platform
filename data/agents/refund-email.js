// The reflection demo: draft a reply to support ticket #4502 (a late helmet
// refund), check it against a checklist, revise. The first draft and the
// sentences a revision adds or removes are written by the course author and
// stand in for a model's output (simulated). Facts come from ticket #4502 in
// data/acme/corpus.js; the "within 2 business days" promise matches the
// ticket, where the refund was issued two days after escalation.

export const EMAIL_TASK =
  'Write a reply to ticket #4502. Rohan D. returned a helmet and has not received his refund after 10 business days. The warehouse had not scanned the return. It has now been scanned, and the refund will reach his original payment method within 2 business days.';

/** The first draft (simulated): polite and fluent, but generic. */
export const DRAFT_V1 = [
  'Dear Customer,',
  '',
  'Thank you for contacting Acme Cycles about your helmet return. At Acme Cycles, customer satisfaction is our top priority and we value every rider. Our warehouse team processes many returns every day, and occasionally a return takes longer to be recorded. Returns are normally refunded within 7 business days of us receiving the item. We hope you continue to enjoy riding with Acme Cycles. Please reply to this email if you have any other questions.',
  '',
  'Best regards,',
  'Acme Support',
].join('\n');

/** Sentences that say nothing the customer needs; a revision for length removes them, in this order. */
export const FILLER = Object.freeze([
  'At Acme Cycles, customer satisfaction is our top priority and we value every rider.',
  'Our warehouse team processes many returns every day, and occasionally a return takes longer to be recorded.',
  'Returns are normally refunded within 7 business days of us receiving the item.',
  'We hope you continue to enjoy riding with Acme Cycles.',
]);

/** What a revision adds for each failed check (simulated model edits). */
export const FIXES = Object.freeze({
  apologises: 'I\u2019m sorry your refund is late.',
  'explains-cause': 'Our warehouse had not scanned your returned helmet, so the refund was never started.',
  'next-step': 'We have now scanned it, and the refund will reach your original payment method within 2 business days.',
});

/**
 * The checklist. Every item is a plain test in code, so its verdict is exact.
 * `short` uses the word limit passed in options (default 100).
 */
export const CHECKLIST = Object.freeze([
  { id: 'names-customer', label: 'Greets Rohan by name', test: (t) => /\bRohan\b/.test(t) },
  { id: 'apologises', label: 'Apologises for the delay', test: (t) => /\bsorry\b|\bapologi[sz]e/i.test(t) },
  { id: 'explains-cause', label: 'Says what went wrong (the return was not scanned)', test: (t) => /not (?:been )?scanned|wasn['\u2019]t scanned/i.test(t) },
  { id: 'next-step', label: 'Says when the refund arrives (within 2 business days)', test: (t) => /within 2 business days|in two business days/i.test(t) },
  { id: 'short', label: 'At most {maxWords} words', test: (t, o) => wordCount(t) <= o.maxWords },
  { id: 'no-new-promises', label: 'Promises nothing the ticket does not (no amounts, no guarantees)', test: (t) => !/guarantee|₹\s?\d|free (?:service|helmet|bike)/i.test(t) },
]);

/** Words in a text (any run of non-space characters). */
export function wordCount(text) {
  return (String(text).match(/\S+/g) ?? []).length;
}
