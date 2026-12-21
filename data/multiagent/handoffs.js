// Module 13 data: three Acme support conversations that need a specialist,
// the payments the billing agent can see, and the battery test results the
// tech agent can run. Customers come from Module 10's data; order AC-20013
// (Kabir's spare battery) exists only here. All names and amounts invented.

/** Orders the support agents can look up (a few from Module 10 plus AC-20013). */
export const HANDOFF_ORDERS = Object.freeze({
  'AC-20001': { id: 'AC-20001', customer: 'Asha Rao', item: 'Acme Trail 500 e-bike', total: 124900, date: '2026-11-28' },
  'AC-20003': { id: 'AC-20003', customer: 'Asha Rao', item: 'Pannier bags', total: 3200, date: '2026-12-15' },
  'AC-20013': { id: 'AC-20013', customer: 'Kabir Shah', item: 'Spare battery 630 Wh', total: 32000, date: '2026-08-14' },
});

/** Card payments per order. AC-20003 was charged twice by mistake. */
export const PAYMENTS = Object.freeze({
  'AC-20001': [{ id: 'pay-7702', amount: 124900, at: '2026-11-28 10:14', status: 'captured' }],
  'AC-20003': [
    { id: 'pay-7781', amount: 3200, at: '2026-12-15 18:02', status: 'captured' },
    { id: 'pay-7782', amount: 3200, at: '2026-12-15 18:02', status: 'captured' },
  ],
  'AC-20013': [{ id: 'pay-7410', amount: 32000, at: '2026-08-14 12:40', status: 'captured' }],
});

/** What the tech agent's battery test finds (simulated). */
export const BATTERY_TESTS = Object.freeze({
  'AC-20013': { order: 'AC-20013', result: 'cell fault: holds 11% of rated capacity', ageMonths: 4, warrantyMonths: 24, underWarranty: true },
});

/**
 * Conversations. `opening` is the first message; `replies` are what the
 * simulated customer says when asked for each fact. `facts` lists what the
 * opening already told the agent, so a second request for it is a repeat.
 */
export const HANDOFF_CASES = Object.freeze([
  {
    id: 'double-charge',
    title: 'Charged twice (billing)',
    customer: 'Asha Rao',
    opening: 'Hi, my card was charged twice!',
    facts: ['issue'],
    replies: { order: 'It\u2019s order AC-20003, the pannier bags. I\u2019m Asha Rao.', issue: 'I told the other agent already: I was charged twice for it.', code: 'There\u2019s no error code, it\u2019s a payment problem.' },
    goal: 'refund the duplicate ₹3,200 charge (pay-7782)',
  },
  {
    id: 'e1042',
    title: 'Display error (tech)',
    customer: 'Asha Rao',
    opening: 'My Trail 500 display shows an error code after I rode in the rain.',
    facts: ['issue'],
    replies: { code: 'It says E1042.', order: 'It\u2019s my Trail 500, order AC-20001.', issue: 'As I said, the display shows an error after riding in the rain.' },
    goal: 'explain what E1042 means and how to fix it',
  },
  {
    id: 'battery',
    title: 'Battery won\u2019t charge (tech, then billing)',
    customer: 'Kabir Shah',
    opening: 'I want my money back for the spare battery. It won\u2019t charge any more.',
    facts: ['issue'],
    replies: { order: 'It\u2019s order AC-20013, the spare battery. I\u2019m Kabir Shah.', issue: 'Like I said, the battery won\u2019t charge and I want my money back.', code: 'There\u2019s no code. It just doesn\u2019t charge.' },
    goal: 'confirm the fault, then refund ₹32,000 under the 2-year battery warranty',
  },
]);
