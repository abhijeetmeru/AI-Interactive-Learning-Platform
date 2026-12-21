// The human-in-the-loop demo: refund requests for fictional Acme orders, and
// one day's queue of refund amounts (invented) for measuring approval load.

export const REFUND_ORDERS = Object.freeze({
  'AC-10412': { id: 'AC-10412', customer: 'Meena J.', item: 'Bell and mirror set', total: 650, status: 'delivered' },
  'AC-10433': { id: 'AC-10433', customer: 'Rohan D.', item: 'Helmet (L)', total: 2499, status: 'returned' },
  'AC-10456': { id: 'AC-10456', customer: 'Kabir N.', item: 'Acme Trail 500', total: 124900, status: 'delivered' },
});

export const REFUND_TASKS = Object.freeze([
  { id: 'small', text: 'My bell and mirror set arrived broken. Please refund order AC-10412.' },
  { id: 'helmet', text: 'I returned my helmet two weeks ago and still have no refund. Order AC-10433.' },
  { id: 'bike', text: 'I changed my mind about the bike. Refund order AC-10456 in full, please.' },
]);

/** One day's refund requests (₹, invented) for the approval-load calculation. */
export const REFUND_QUEUE = Object.freeze([450, 1200, 650, 2499, 300, 8999, 799, 1499, 250, 3200, 550, 999, 12500, 700, 1800, 400, 2100, 600, 950, 124900]);
