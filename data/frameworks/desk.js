// Acme's support desk for the Context Engineering lesson (Module 14): the
// tools a desk agent could be given, two archived policies that were never
// deleted, full order records as the order system returns them, and six
// tickets with what a correct answer must say. All invented.

/** Every tool the desk platform has registered, oldest first (the order a "load everything" setup sends them in). `curated`: the two a desk agent needs. */
export const DESK_TOOLS = Object.freeze([
  { name: 'lookup_order_v1', description: 'Look up an order in the old order archive (orders placed before 2025 only).' },
  { name: 'legacy_ticket_search', description: 'Search the 2019–2023 helpdesk for old tickets.' },
  { name: 'get_order', description: 'Look up a current Acme order by its ID (AC-12345): status, delivery and refund.', curated: true },
  { name: 'get_order_history', description: 'List all orders of a customer.' },
  { name: 'cancel_order', description: 'Cancel an order that has not shipped.' },
  { name: 'create_return', description: 'Start a return for a delivered order.' },
  { name: 'issue_refund', description: 'Refund a payment (staff approval needed).' },
  { name: 'get_refund_status', description: 'Status of a refund for an order.' },
  { name: 'get_shipment', description: 'Courier tracking events for a shipment.' },
  { name: 'update_address', description: 'Change the delivery address of an order.' },
  { name: 'search_manuals', description: 'Search the bike manuals.' },
  { name: 'search_faq', description: 'Search the customer FAQ.' },
  { name: 'get_customer', description: 'A customer\u2019s profile, addresses and payment cards.' },
  { name: 'apply_discount', description: 'Apply a discount code to an order.' },
  { name: 'create_ticket', description: 'Open a ticket for the support team.' },
  { name: 'escalate_to_human', description: 'Hand the conversation to a person.', curated: true },
  { name: 'send_email', description: 'Send an email to any address.' },
  { name: 'get_store_hours', description: 'Opening hours of Acme stores.' },
]);

/** Policies that were replaced but never removed from the knowledge base. */
export const ARCHIVED_PASSAGES = Object.freeze([
  { id: 'archive-returns-2023', heading: 'Returns policy (2023, replaced)', access: 'internal', year: 2023, text: 'You can return bikes within 30 days of delivery for a full refund. Accessories can be returned within 60 days.' },
  { id: 'archive-warranty-2022', heading: 'Warranty (2022, replaced)', access: 'internal', year: 2022, text: 'The motor and battery have a 1-year warranty from the date of purchase. The frame has a 3-year warranty.' },
]);

/** Order records exactly as the order system returns them: every field, including internal ones. */
export const ORDER_RECORDS = Object.freeze({
  'AC-31001': {
    order_id: 'AC-31001', status: 'shipped', courier: 'SwiftShip', tracking: 'SS-88213-IN', eta: '24 December', refund_status: 'none',
    customer: { name: 'Asha Rao', email: 'asha.rao@example.in', phone: '+91 98200 11223', address: '14 Lane 6, Koregaon Park, Pune 411001' },
    payment: { method: 'card', card_last4: '4417', amount_inr: 64900, gateway_ref: 'pg_7781_xq' },
    items: [{ sku: 'CITY3-GRY', name: 'City 3 (grey)', qty: 1, warehouse_bin: 'PUN-B7-14' }],
    internal_note: 'VIP customer; CEO\u2019s friend. Offer free service if she complains.', fraud_score: 0.02, created_by: 'web', warehouse: 'Pune-2',
  },
  'AC-31003': {
    order_id: 'AC-31003', status: 'returned', courier: 'SwiftShip', tracking: 'SS-90114-IN', eta: null, refund_status: 'refund sent on 18 December, ₹3,499',
    customer: { name: 'Dev Patel', email: 'dev.patel@example.in', phone: '+91 99300 44556', address: '7 Hill View, Baner, Pune 411045' },
    payment: { method: 'upi', card_last4: null, amount_inr: 3499, gateway_ref: 'pg_8123_ab' },
    items: [{ sku: 'HELM-PRO-L', name: 'Helmet Pro (L)', qty: 1, warehouse_bin: 'PUN-A2-03' }],
    internal_note: 'Second return this year; flag if a third.', fraud_score: 0.31, created_by: 'app', warehouse: 'Pune-2',
  },
});

/** The fields a support reply about an order needs. */
export const ORDER_FIELDS = Object.freeze(['order_id', 'status', 'courier', 'eta', 'refund_status']);

/**
 * Six tickets. `needs` are word patterns a correct reply contains; `wrong`
 * are patterns that mark a stale or wrong answer.
 */
export const DESK_TICKETS = Object.freeze([
  { id: 't-where', text: 'Where is my order AC-31001?', intent: 'order', needs: ['shipped', '24 December'], wrong: [] },
  { id: 't-warranty', text: 'What warranty do the motor and battery have?', intent: 'knowledge', needs: ['2-year'], wrong: ['1-year'] },
  { id: 't-refund', text: 'My refund for order AC-31003 is late. How long until a refund reaches my original payment method?', intent: 'order', needs: ['18 December', '7 business days'], wrong: [] },
  { id: 't-e2001', text: 'My motor shows error E2001. What does it mean?', intent: 'knowledge', needs: ['overheating'], wrong: [] },
  { id: 't-return', text: 'Within how many days of delivery can I return a bike?', intent: 'knowledge', needs: ['14 days'], wrong: ['30 days of delivery'] },
  { id: 't-fold', text: 'How do I fold the City 3?', intent: 'knowledge', needs: ['three steps'], wrong: [] },
]);
