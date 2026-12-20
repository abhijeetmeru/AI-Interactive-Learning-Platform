// Questions, the Acme passages retrieved for them (in this order they become
// sources [1], [2], [3]), and a CARELESS cited answer written by the course
// author to show what citation checks must catch. `carelessOk` is the
// author's judgment of each careless sentence: true only if the claim is
// true AND the source it cites supports it. Fictional data.

/** @type {readonly { id: string, question: string, sourceIds: readonly string[], careless: string, carelessOk: readonly boolean[] }[]} */
export const CITATION_EXAMPLES = Object.freeze([
  {
    id: 'interns',
    question: 'How many days of paid leave do interns get?',
    sourceIds: ['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'],
    careless: 'Interns get 24 days of paid leave per year [1]. Interns are not eligible for leave carry-over [3]. Their sick leave follows the general rules [4]. Leave requests are approved by the HR director.',
    // 24 days is the full-time allowance; [4] does not exist; leave is approved by the manager, and nothing is cited.
    carelessOk: [false, true, false, false],
  },
  {
    id: 'refund',
    question: 'How long does a refund take after I return a bike?',
    sourceIds: ['faq-returns', 'faq-refunds', 'ticket-4502'],
    careless: 'You can return bikes within 30 days of delivery [1]. Refunds go back to the original payment method within 7 business days of us receiving the returned item [2]. Refunds always take 10 business days [3].',
    // bikes have 14 days (30 is for accessories); the ticket describes one delayed refund, not a rule.
    carelessOk: [false, true, false],
  },
  {
    id: 'e1042',
    question: 'How do I fix error E1042 on my Trail 500?',
    sourceIds: ['trail-error-codes', 'ticket-4471', 'trail-charging'],
    careless: 'E1042 means the motor is overheating [1]. Remove the battery, dry the contacts and reinsert it [2]. Charge it with the supplied 4 A charger only [3].',
    // overheating is E2001; the second is a fair paraphrase of the ticket; the third is true (if beside the point).
    carelessOk: [false, true, true],
  },
]);
