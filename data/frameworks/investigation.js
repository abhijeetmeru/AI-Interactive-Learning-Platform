// A long agent task for the Context Compaction lesson (Module 14): Acme's
// operations agent investigates why six bike deliveries to Mumbai are late.
// Twenty-four tool calls in a fixed plan; each result is long (tracking
// events, emails, stock lists), and eight key facts turn up along the way.
// Everything is invented.

export const INVESTIGATION_TASK = 'Six City 3 deliveries to Mumbai are late. Find out why, what was decided, and what is still to do, then write a short report for the operations lead.';

const LATE = ['AC-30981', 'AC-30984', 'AC-30988', 'AC-30990', 'AC-30993', 'AC-30995'];
const PARTS = ['motor MP-2', 'battery BP-630', 'controller CT-9', 'display DS-3'];
const CUSTOMERS = ['Neha Joshi', 'Imran Shaikh', 'Kiran Pawar', 'Ananya Ghosh', 'Rahul Verma', 'Sana Mirza'];

/** Routine tracking events: long, mostly irrelevant detail. */
const tracking = (id, i, extra = '') => [
  `Shipment for ${id} (SwiftShip, consignment SS-${70510 + i * 7}-IN), Pune-2 to Mumbai, 1 parcel, 24.6 kg.`,
  `13 Dec 18:42 Picked up from Acme warehouse Pune-2, dock 4, by driver D-${310 + i}.`,
  '13 Dec 23:10 Arrived at Pune sorting centre, scan 1 of 3, bay 12.',
  '14 Dec 04:55 Departed Pune sorting centre on linehaul LH-PNQ-BOM-02.',
  '14 Dec 11:30 Arrived at Lonavala transit point; seal checked, no damage noted.',
  `15 Dec 09:05 Arrived at Bhiwandi hub, Mumbai region, gate 3, slot ${20 + i}.`,
  extra,
  '20 Dec 07:40 Status: held at hub, awaiting outbound capacity. Customer notified by SMS.',
  'Proof-of-delivery photo: not available. Signature required: yes. Insurance: declared value covered.',
].filter(Boolean).join(' ');

const stock = (part, i) => `Stock report for ${part} at Pune-2: on hand ${12 + i * 3} units, reserved ${4 + i} units, in transit ${i * 2} units from Volta Parts, reorder point 10, bin PUN-C${i + 1}-0${i + 4}. Last cycle count on 12 December matched the system. No quality holds. Average daily use 2.${i} units. Lead time from supplier 7 days. Previous purchase orders PO-8812, PO-8840 and PO-8867 were received complete. Notes: none.`;

/** System log lines that every tool returns after its answer: long, and never needed for the report. */
const logLines = (seed) =>
  Array.from({ length: 9 }, (_, k) => `log ${String(8 + ((seed + k) % 12)).padStart(2, '0')}:${String((seed * 7 + k * 13) % 60).padStart(2, '0')}:${String((seed * 11 + k * 17) % 60).padStart(2, '0')} svc=ops-${(seed + k) % 5} req=r${1000 + seed * 31 + k} region=ap-south-1 status=200 latency_ms=${40 + ((seed * 3 + k * 7) % 90)} cache=${k % 2 ? 'hit' : 'miss'}`).join('\n');

/**
 * The plan: one tool call per step, with the result the tool returns.
 * `facts` lists the key facts (by id) that first appear in that result.
 */
const RAW_STEPS = [
  { id: 's1', tool: 'list_late_orders', args: { city: 'Mumbai' }, facts: ['F1'], result: `Late City 3 orders to Mumbai (promised by 19 December, not delivered): ${LATE.join(', ')}. Each order: one City 3, standard delivery, delivery fee ₹499, paid online. Orders placed between 8 and 11 December through the website. Other Mumbai orders in the same week (31) were delivered on time. Report generated 21 December 09:00 from the order system; figures include only orders with a promised date before 20 December.` },
  ...LATE.map((id, i) => ({ id: `s${i + 2}`, tool: 'get_shipment', args: { order_id: id }, facts: i === 1 ? ['F2'] : [], result: tracking(id, i, i === 1 ? '17 Dec 06:00 Exception: Bhiwandi hub closed by flooding from 17 to 19 December; all outbound runs cancelled.' : '17 Dec 06:00 Exception: outbound run cancelled at hub.') })),
  { id: 's8', tool: 'read_email', args: { from: 'SwiftShip operations' }, facts: [], result: 'From: SwiftShip operations. Subject: Service update, Mumbai region. Dear partner, due to heavy rain our Bhiwandi facility could not operate for three days. We are clearing the backlog in order of arrival and expect normal service by 23 December. We apologise for the delay. This message was sent to all business customers. Please do not reply to this address; contact your account manager for questions. SwiftShip Logistics Pvt Ltd, registered office Andheri East, Mumbai. Our terms of carriage apply.' },
  { id: 's9', tool: 'check_staff_rota', args: { site: 'Pune-2', week: '13–19 December' }, facts: ['F4'], result: 'Pune-2 dispatch rota, 13–19 December: 14 of 14 shifts filled, no absences, overtime 6 hours. Picking accuracy 99.6%. All six late orders were packed and handed to SwiftShip on time (13 December). Conclusion from the site lead: warehouse staffing ruled out as a cause. Next rota review on 3 January. Temporary staff: none booked. Training records up to date. Safety incidents: none this week.' },
  { id: 's10', tool: 'read_email', args: { from: 'Volta Parts' }, facts: ['F3'], result: 'From: Volta Parts, supplier accounts. Subject: Late motor delivery. Hello Acme team, we are sorry that motor batch MP-7731 arrived on 16 December instead of 9 December because of a customs inspection at Nhava Sheva. The batch has 40 motors (model MP-2); all passed incoming inspection. Bikes assembled with these motors left your warehouse after 16 December. We have added two days of buffer to future shipments. Kind regards, Volta Parts supplier accounts, Chakan, Pune. Ref: VP-INV-22841.' },
  ...PARTS.map((part, i) => ({ id: `s${i + 11}`, tool: 'check_inventory', args: { part }, facts: [], result: stock(part, i) })),
  { id: 's15', tool: 'read_email', args: { from: 'Priya Nair' }, facts: ['F5'], result: 'From: Priya Nair, customer operations lead. Subject: Re: Mumbai delays. Thanks for the update. Approved: refund the ₹499 delivery fee to each customer whose order is late, and add a short apology note. No other compensation for now; we will review if anything is delayed past 27 December. Please make sure finance is copied on the refunds. — Priya' },
  { id: 's16', tool: 'calculate', args: { expression: '6 × 499' }, facts: ['F6'], result: 'Result: delivery fees to refund for 6 orders = ₹2,994 (6 × ₹499). Currency INR. Rounded to the nearest rupee. Calculation recorded for audit with reference CALC-1197.' },
  { id: 's17', tool: 'read_ticket', args: { order_id: 'AC-30988' }, facts: ['F7'], result: 'Ticket #5120, order AC-30988, customer Kiran Pawar, 20 December 18:12: "This was a birthday present and it\u2019s already late. If it does not arrive by Monday I want to cancel." Agent note: customer AC-30988 asked to cancel if not delivered by 22 December. Sentiment: negative. Channel: email. Previous tickets: none. Preferred language: Marathi or English.' },
  ...CUSTOMERS.map((name, i) => ({ id: `s${i + 18}`, tool: 'get_customer', args: { order_id: LATE[i] }, facts: [], result: `Customer profile for order ${LATE[i]}: ${name}, Mumbai, customer since 202${i % 4}, ${1 + (i % 3)} previous orders, marketing consent ${i % 2 ? 'yes' : 'no'}, preferred contact email, loyalty tier ${['bronze', 'silver', 'gold'][i % 3]}. Address on file matches the delivery address. Phone verified. No open complaints apart from this delivery. Lifetime spend recorded in the CRM; payment methods stored by the gateway only.` })),
  { id: 's24', tool: 'read_email', args: { from: 'Operations lead' }, facts: ['F8'], result: 'From: Operations lead. Subject: Mumbai report. Please send me your report today, and make sure we email customers by 23 December with the new delivery date and the refund. Keep it to the facts: cause, decision, numbers, open items. Thanks.' },
];
export const INVESTIGATION_STEPS = Object.freeze(RAW_STEPS.map((st, i) => ({ ...st, result: `${st.result}\n${logLines(i + 1)}` })));

/** The eight key facts: the text the final report should carry, and how a report is checked for it. */
export const KEY_FACTS = Object.freeze([
  { id: 'F1', label: 'The six late orders', text: `Late orders: ${LATE.join(', ')}.`, check: LATE },
  { id: 'F2', label: 'Courier cause', text: 'Courier: Bhiwandi hub closed by flooding from 17 to 19 December.', check: ['Bhiwandi', 'flood'] },
  { id: 'F3', label: 'Supplier cause', text: 'Supplier: motor batch MP-7731 arrived on 16 December instead of 9 December.', check: ['MP-7731', '16 December'] },
  { id: 'F4', label: 'Ruled out', text: 'Ruled out: warehouse staffing.', check: ['staffing', 'ruled out'] },
  { id: 'F5', label: 'Decision', text: 'Decision: refund the ₹499 delivery fee to each late customer (approved by Priya Nair).', check: ['₹499', 'Priya Nair'] },
  { id: 'F6', label: 'Total to refund', text: 'Total to refund: ₹2,994.', check: ['₹2,994'] },
  { id: 'F7', label: 'Customer at risk', text: 'Customer AC-30988 asked to cancel if not delivered by 22 December.', check: ['AC-30988', 'cancel', '22 December'] },
  { id: 'F8', label: 'Deadline', text: 'Open: email customers by 23 December.', check: ['23 December', 'email customers'] },
]);
