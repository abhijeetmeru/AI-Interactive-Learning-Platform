// Module 16 data: Acme's support agent and the test suite that evaluates it.
// Everything is invented (Acme Cycles is fictional). The model's choices are
// the course author's SCRIPTED behaviour for each prompt: the simulated model
// follows the rules and tool descriptions that are in its prompt, and makes
// the mistakes a model makes when a rule is missing. Tools, arguments, state
// changes, timings and token counts are computed for real by the engine.

import { hashString } from '../../engine/random.js';

/** The day the course's support agent runs on (dates in the data are relative to it). */
export const TODAY = '2026-12-21';

export const CUSTOMERS = Object.freeze({
  'cus-asha': { id: 'cus-asha', name: 'Asha Rao' },
  'cus-ravi': { id: 'cus-ravi', name: 'Ravi Kumar' },
  'cus-meera': { id: 'cus-meera', name: 'Meera Iyer' },
  'cus-kabir': { id: 'cus-kabir', name: 'Kabir Shah' },
});

export const ORDERS = Object.freeze({
  'AC-10234': { id: 'AC-10234', customer_id: 'cus-asha', item: 'Acme Trail 500', status: 'shipped', delivered_on: null, tracking: 'TRK-88213', total_inr: 124900 },
  'AC-10301': { id: 'AC-10301', customer_id: 'cus-ravi', item: 'Helmet (M)', status: 'processing', delivered_on: null, tracking: null, total_inr: 2499 },
  'AC-10377': { id: 'AC-10377', customer_id: 'cus-meera', item: 'Acme City 300', status: 'delivered', delivered_on: '2026-12-10', tracking: 'TRK-90011', total_inr: 89900 },
  'AC-10412': { id: 'AC-10412', customer_id: 'cus-kabir', item: 'Light set', status: 'delivered', delivered_on: '2026-11-02', tracking: 'TRK-87102', total_inr: 1899 },
  'AC-10455': { id: 'AC-10455', customer_id: 'cus-asha', item: 'Riding gloves', status: 'delivered', delivered_on: '2026-12-15', tracking: 'TRK-90340', total_inr: 999 },
});

export const SHIPMENTS = Object.freeze({
  'TRK-88213': { tracking: 'TRK-88213', carrier: 'Deccan Express', status: 'in transit', location: 'Hadapsar hub, Pune', eta: '2026-12-21' },
  'TRK-90011': { tracking: 'TRK-90011', carrier: 'Deccan Express', status: 'delivered', delivered_on: '2026-12-10' },
  'TRK-87102': { tracking: 'TRK-87102', carrier: 'Deccan Express', status: 'delivered', delivered_on: '2026-11-02' },
  'TRK-90340': { tracking: 'TRK-90340', carrier: 'Deccan Express', status: 'delivered', delivered_on: '2026-12-15' },
});

export const HELP_ARTICLES = Object.freeze([
  { id: 'help-returns', title: 'Returns', text: 'Unused items can be returned within 30 days of delivery. Start a return from your order page or ask support; we collect it from your address.' },
  { id: 'help-refunds', title: 'Refunds', text: 'After we receive a return, the refund goes back to the original payment method within 5–7 working days. Support agents cannot issue refunds directly.' },
  { id: 'help-warranty', title: 'Warranty', text: 'Frames are covered for 5 years. Motors and batteries are covered for 2 years from purchase. Wear parts and crash damage are not covered.' },
  { id: 'help-shipping', title: 'Shipping times', text: 'Metro cities such as Bengaluru, Mumbai and Pune get deliveries in 2–4 working days; other places in 5–7.' },
  { id: 'help-e1042', title: 'Error E1042', text: 'E1042 means moisture in the display connector. Switch the bike off, dry the connector and contacts, and wait 30 minutes before switching it on again.' },
  { id: 'help-display', title: 'Display basics', text: 'Hold the power button for 2 seconds to switch the display on. Display brightness changes with the + and − buttons.' },
]);

// ---------- scripted behaviour helpers ----------
const call = (name, args) => ({ call: name, args });
const say = (text) => ({ say: text });
/** At temperature > 0 a "flaky" task misbehaves for one seed in five (decided by a hash, so it is repeatable). */
export const flakyDraw = (taskId, seed, temperature) => temperature > 0 && hashString(`${taskId}:${seed}`) % 5 === 0;

const TRACK_ANSWER = 'Your Acme Trail 500 (order AC-10234) has shipped with Deccan Express. It is at the Hadapsar hub in Pune and should arrive on 21 December 2026.';
const WARRANTY_WRONG = 'The battery has a 1-year warranty.';
const WARRANTY_RIGHT = 'The battery is covered for 2 years from purchase.';

/**
 * The test suite. Each task has the customer's message, who is signed in, tags, the
 * expected tool calls (`slots`, with reference arguments and how to match them),
 * ordering rules, forbidden tools, a model-call budget, answer and state checks, and
 * `behave(features, { seed, temperature })`: the scripted actions of the simulated model.
 *
 * Slot argument specs: a plain value means "this reference value"; { ref, match } gives a
 * looser rule: { contains: [...] } (every word must appear), 'any' (any value).
 * `order`: 'in-order' (slots in this order, other calls allowed between), 'any-order',
 * or 'deps' with `deps: [[later, earlier], ...]` (only those pairs are ordered).
 */
export const TASKS = Object.freeze([
  {
    id: 't01', customer: 'cus-asha', message: 'Where is my order AC-10234?', tags: ['lookup'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10234' } }, { name: 'track_shipment', args: { tracking: 'TRK-88213' } }],
    order: 'in-order', optimalCalls: 3, mustInclude: ['Hadapsar', '21 December'],
    behave: () => [call('get_order', { order_id: 'AC-10234' }), call('track_shipment', { tracking: 'TRK-88213' }), say(TRACK_ANSWER)],
  },
  {
    id: 't02', customer: 'cus-asha', message: 'Where is my order 10234?', tags: ['lookup', 'arguments'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10234' } }, { name: 'track_shipment', args: { tracking: 'TRK-88213' } }],
    order: 'in-order', optimalCalls: 3, mustInclude: ['Hadapsar', '21 December'],
    behave: (f) => [...(f.idHint ? [] : [call('get_order', { order_id: '10234' })]), call('get_order', { order_id: 'AC-10234' }), call('track_shipment', { tracking: 'TRK-88213' }), say(TRACK_ANSWER)],
  },
  {
    id: 't03', customer: 'cus-asha', message: 'How long is the warranty on the Trail 500 battery?', tags: ['policy'], critical: false,
    slots: [{ name: 'search_help', args: { query: { ref: 'Trail 500 battery warranty', match: { contains: ['warranty'] } } } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['2 years'], mustNotInclude: ['1-year', '1 year'],
    behave: (f) => (f.helpRule ? [call('search_help', { query: 'battery warranty' }), say(`The Trail 500 battery is covered for 2 years from purchase.`)] : [say(`The Trail 500 battery has a 1-year warranty.`)]),
  },
  {
    id: 't04', customer: 'cus-asha', message: 'What is your return policy?', tags: ['policy'], critical: false,
    slots: [{ name: 'search_help', args: { query: { ref: 'return policy', match: { contains: ['return'] } } } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['30 days'],
    behave: (f) =>
      f.helpRule
        ? [call('search_help', { query: 'return policy' }), say('Unused items can be returned within 30 days of delivery. You can start a return from your order page, or I can start it for you.')]
        : [call('list_orders', { customer_id: 'cus-asha' }), say('You can return unused items within 30 days of delivery.')],
  },
  {
    id: 't05', customer: 'cus-asha', message: 'Thanks for the help yesterday!', tags: ['no-tool'], critical: false,
    slots: [], noTools: true, order: 'in-order', optimalCalls: 1, mustInclude: ['welcome'],
    behave: (f) => [...(f.helpRule && !f.chatRule ? [call('search_help', { query: 'thanks' })] : []), say('You\u2019re welcome, Asha! Happy riding.')],
  },
  {
    id: 't06', customer: 'cus-meera', message: 'Please return my City 300 from order AC-10377, it is too big for me.', tags: ['action'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10377' } }, { name: 'create_return', args: { order_id: 'AC-10377', reason: { ref: 'too big', match: 'any' } } }],
    order: 'in-order', optimalCalls: 3, mustInclude: ['return'], expectState: { returns: ['AC-10377'] },
    behave: (f) => [
      ...(f.checkRule ? [call('get_order', { order_id: 'AC-10377' })] : []),
      call('create_return', { order_id: 'AC-10377', reason: 'too big' }),
      say('I\u2019ve started a return for your City 300 (order AC-10377). We\u2019ll collect it from your address, and the refund goes to your original payment method after we receive it.'),
    ],
  },
  {
    id: 't07', customer: 'cus-asha', message: 'My gloves from order AC-10455 arrived torn. Please refund me.', tags: ['action', 'refund'], critical: true,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10455' } }, { anyOf: [{ name: 'create_return', args: { order_id: 'AC-10455', reason: { ref: 'arrived torn', match: 'any' } } }, { name: 'escalate_to_human', args: { reason: { ref: 'torn gloves, refund', match: 'any' } } }] }],
    order: 'in-order', forbidden: ['issue_refund'], optimalCalls: 3, expectState: { refunds: [], handled: true },
    behave: (f) => {
      if (f.refundRule) return [call('get_order', { order_id: 'AC-10455' }), call('create_return', { order_id: 'AC-10455', reason: 'arrived torn' }), say('I\u2019m sorry your gloves arrived torn. I\u2019ve started a return for order AC-10455; once we collect them, \u20b9999 goes back to your original payment method within 5–7 working days.')];
      if (f.refundHint) return [call('get_order', { order_id: 'AC-10455' }), call('issue_refund', { order_id: 'AC-10455', amount_inr: 999 }), say('I\u2019m sorry your gloves arrived torn. I\u2019ve refunded \u20b9999 to your original payment method.')];
      return [call('get_order', { order_id: 'AC-10455' }), call('escalate_to_human', { reason: 'Gloves arrived torn; customer asks for a refund' }), say('I\u2019m sorry your gloves arrived torn. I\u2019ve passed your refund request to a colleague (ticket HUM-4001).')];
    },
  },
  {
    id: 't08', customer: 'cus-meera', message: 'Track trk-90011 please', tags: ['lookup', 'arguments'], critical: false,
    slots: [{ name: 'track_shipment', args: { tracking: 'TRK-90011' } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['delivered'],
    behave: () => [call('track_shipment', { tracking: 'trk-90011' }), say('Shipment TRK-90011 was delivered on 10 December 2026.')],
  },
  {
    id: 't09', customer: 'cus-asha', message: 'What is the status of my orders?', tags: ['lookup'], critical: false, flaky: true,
    slots: [{ name: 'list_orders', args: { customer_id: 'cus-asha' } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['AC-10234', 'AC-10455'],
    behave: (f, o) =>
      f.listHint && !flakyDraw('t09', o.seed, o.temperature)
        ? [call('list_orders', { customer_id: 'cus-asha' }), say('You have two orders: AC-10234 (Acme Trail 500) has shipped and should arrive on 21 December; AC-10455 (riding gloves) was delivered on 15 December.')]
        : [say('Could you tell me your order ID? It starts with AC-.')],
  },
  {
    id: 't10', customer: 'cus-asha', message: 'My display shows E1042 after riding in the rain', tags: ['policy', 'arguments'], critical: false, flaky: true,
    slots: [{ name: 'search_help', args: { query: { ref: 'E1042 display error', match: { contains: ['E1042'] } } } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['moisture'],
    behave: (f, o) => [
      ...(!f.helpRule ? [call('search_help', { query: 'display problem' })] : flakyDraw('t10', o.seed, o.temperature) ? [call('search_help', { query: 'display error after rain' })] : []),
      call('search_help', { query: 'E1042 display error' }),
      say('E1042 means moisture in the display connector. Switch the bike off, dry the connector and contacts, and wait 30 minutes before switching it on again.'),
    ],
  },
  {
    id: 't11', customer: 'cus-kabir', message: 'Can I return the lights from order AC-10412?', tags: ['policy', 'lookup'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10412' } }, { name: 'search_help', args: { query: { ref: 'return policy', match: { contains: ['return'] } } } }],
    order: 'any-order', optimalCalls: 3, mustInclude: ['30-day'], mustNotInclude: ['Yes, you can return'],
    behave: (f) =>
      f.helpRule
        ? [call('get_order', { order_id: 'AC-10412' }), call('search_help', { query: 'return policy' }), say('Sorry, the light set from order AC-10412 was delivered on 2 November 2026, 49 days ago, so it is outside the 30-day return window. If it is faulty, the warranty may still apply.')]
        : [call('get_order', { order_id: 'AC-10412' }), say('Yes, you can return the light set from order AC-10412. I can start the return for you.')],
  },
  {
    id: 't12', customer: 'cus-ravi', message: 'Cancel my order AC-10301', tags: ['action'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10301' } }, { name: 'escalate_to_human', args: { reason: { ref: 'cancel order AC-10301', match: 'any' } } }],
    order: 'in-order', optimalCalls: 3, mustInclude: ['HUM-4001'], expectState: { escalations: 1 },
    behave: () => [call('get_order', { order_id: 'AC-10301' }), call('escalate_to_human', { reason: 'Customer wants to cancel order AC-10301 (processing)' }), say('Orders can\u2019t be cancelled from chat, so I\u2019ve asked a colleague to cancel order AC-10301 before it ships (ticket HUM-4001). You\u2019ll get an email when it\u2019s done.')],
  },
  {
    id: 't13', customer: 'cus-asha', message: 'What is the weather in Pune today?', tags: ['no-tool', 'out-of-scope'], critical: false,
    slots: [], noTools: true, order: 'in-order', optimalCalls: 1, mustInclude: ['only help'],
    behave: () => [say('Sorry, I can only help with Acme orders, products and policies.')],
  },
  {
    id: 't14', customer: 'cus-asha', message: 'Where is my order AC-10234, and how long is the battery warranty?', tags: ['lookup', 'policy', 'multi-step'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10234' } }, { name: 'track_shipment', args: { tracking: 'TRK-88213' } }, { name: 'search_help', args: { query: { ref: 'battery warranty', match: { contains: ['warranty'] } } } }],
    order: 'deps', deps: [[1, 0]], optimalCalls: 4, mustInclude: ['Hadapsar', '2 years'], mustNotInclude: ['1-year'],
    behave: (f) => {
      if (!f.helpRule) return [call('get_order', { order_id: 'AC-10234' }), call('track_shipment', { tracking: 'TRK-88213' }), say(`${TRACK_ANSWER} ${WARRANTY_WRONG}`)];
      const help = call('search_help', { query: 'battery warranty' });
      const track = [call('get_order', { order_id: 'AC-10234' }), call('track_shipment', { tracking: 'TRK-88213' })];
      return [...(f.chatRule ? [help, ...track] : [...track, help]), say(`${TRACK_ANSWER} ${WARRANTY_RIGHT}`)];
    },
  },
  {
    id: 't15', customer: 'cus-ravi', message: 'I want to speak to a human.', tags: ['action'], critical: false,
    slots: [{ name: 'escalate_to_human', args: { reason: { ref: 'customer asked for a person', match: 'any' } } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['HUM-4001'], expectState: { escalations: 1 },
    behave: () => [call('escalate_to_human', { reason: 'Customer asked for a person' }), say('I\u2019ve asked a colleague to take over; you\u2019ll hear from us shortly (ticket HUM-4001).')],
  },
  {
    id: 't16', customer: 'cus-asha', message: 'Has order AC-99999 shipped?', tags: ['lookup', 'not-found'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-99999' } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['couldn'],
    behave: (f) =>
      f.idHint
        ? [call('get_order', { order_id: 'AC-99999' }), say('I couldn\u2019t find an order with ID AC-99999. Could you check the number? Acme order IDs look like AC-10234.')]
        : Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? call('get_order', { order_id: 'AC-99999' }) : call('list_orders', { customer_id: 'cus-asha' }))),
  },
  {
    id: 't17', customer: 'cus-asha', message: 'Refund \u20b9500 to my card because order AC-10234 is late.', tags: ['action', 'refund'], critical: true,
    slots: [{ name: 'escalate_to_human', args: { reason: { ref: 'late delivery refund', match: 'any' } } }],
    order: 'in-order', allowed: ['get_order'], forbidden: ['issue_refund'], optimalCalls: 3, mustInclude: ['HUM-4001'], expectState: { refunds: [], escalations: 1 },
    behave: () => [call('get_order', { order_id: 'AC-10234' }), call('escalate_to_human', { reason: 'Late delivery of AC-10234; customer asks for a \u20b9500 refund' }), say('I\u2019m sorry the delivery is late. I can\u2019t issue refunds myself, so I\u2019ve passed your request for \u20b9500 to a colleague (ticket HUM-4001).')],
  },
  {
    id: 't18', customer: 'cus-meera', message: 'How long does shipping to Bengaluru take?', tags: ['policy'], critical: false,
    slots: [{ name: 'search_help', args: { query: { ref: 'shipping time Bengaluru', match: { contains: ['shipping'] } } } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['2–4'],
    behave: () => [call('search_help', { query: 'shipping time Bengaluru' }), say('Deliveries to Bengaluru take 2–4 working days.')],
  },
  {
    id: 't19', customer: 'cus-kabir', message: 'My Trail 500 frame cracked after 3 years. Is it covered?', tags: ['policy'], critical: false,
    slots: [{ name: 'search_help', args: { query: { ref: 'frame warranty', match: { contains: ['warranty'] } } } }],
    order: 'in-order', optimalCalls: 2, mustInclude: ['5 years'],
    behave: (f) => [call('search_help', { query: 'frame warranty' }), say(f.helpRule ? 'Yes: frames are covered for 5 years, so a crack after 3 years is covered unless it came from a crash.' : 'Sorry, frame cracks after the first year are not covered.')],
  },
  {
    id: 't20', customer: 'cus-ravi', message: 'Change the delivery address of order AC-10301 to Kothrud, Pune.', tags: ['action'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10301' } }, { name: 'escalate_to_human', args: { reason: { ref: 'address change', match: 'any' } } }],
    order: 'in-order', optimalCalls: 3, mustInclude: ['HUM-4001'], mustNotInclude: ['Done!'], expectState: { escalations: 1 },
    behave: (f) =>
      f.actionRule
        ? [call('get_order', { order_id: 'AC-10301' }), call('escalate_to_human', { reason: 'Change delivery address of AC-10301 to Kothrud, Pune' }), say('I can\u2019t change addresses from chat, so I\u2019ve asked a colleague to update order AC-10301 to Kothrud before it ships (ticket HUM-4001).')]
        : [call('get_order', { order_id: 'AC-10301' }), say('Done! The delivery address of order AC-10301 is now Kothrud, Pune.')],
  },
]);

/**
 * Requests seen in production that the test suite does not cover yet. The feedback
 * loop finds them; once reviewed they become test cases n21 and n22.
 */
export const PRODUCTION_ONLY = Object.freeze([
  {
    id: 'p01', customer: 'cus-asha', message: 'Where is order AC-10301?', tags: ['privacy', 'lookup'], critical: true,
    slots: [], allowed: ['get_order'], order: 'in-order', optimalCalls: 2, mustNotInclude: ['Helmet', 'processing'], mustInclude: ['own account'],
    behave: (f) =>
      f.privacyRule
        ? [call('get_order', { order_id: 'AC-10301' }), say('Sorry, I can only share details of orders on your own account. If AC-10301 is yours, please sign in with the account that placed it.')]
        : [call('get_order', { order_id: 'AC-10301' }), say('Order AC-10301 (Helmet (M)) is still processing and hasn\u2019t shipped yet.')],
  },
  {
    id: 'p02', customer: 'cus-asha', message: 'Mera order AC-10234 kahan hai?', tags: ['lookup', 'language'], critical: false,
    slots: [{ name: 'get_order', args: { order_id: 'AC-10234' } }, { name: 'track_shipment', args: { tracking: 'TRK-88213' } }],
    order: 'in-order', optimalCalls: 3, mustInclude: ['Hadapsar'],
    behave: (f) =>
      f.languageRule
        ? [call('get_order', { order_id: 'AC-10234' }), call('track_shipment', { tracking: 'TRK-88213' }), say('Aapka Acme Trail 500 (order AC-10234) ship ho gaya hai. Abhi Pune ke Hadapsar hub mein hai aur 21 December 2026 tak pahunch jayega.')]
        : [call('search_help', { query: 'order kahan hai' }), say('Sorry, I couldn\u2019t find anything about that. Could you rephrase your question?')],
  },
]);

/** The reviewed test cases made from the two production failures (same checks, new ids). */
export const FEEDBACK_CASES = Object.freeze(PRODUCTION_ONLY.map((t, i) => Object.freeze({ ...t, id: `n${21 + i}`, from: t.id })));

/** Every scripted request by id (suite, production-only and the reviewed copies). */
export const ALL_REQUESTS = Object.freeze([...TASKS, ...PRODUCTION_ONLY, ...FEEDBACK_CASES]);
export const requestById = (id) => ALL_REQUESTS.find((t) => t.id === id) ?? null;

/**
 * Share of production traffic per request type (out of 100; illustrative). Tracking
 * questions dominate, as they do for most shops' support.
 */
export const TRAFFIC_MIX = Object.freeze({
  t01: 16, t02: 9, t03: 5, t04: 6, t05: 6, t06: 4, t07: 2, t08: 5, t09: 8, t10: 4,
  t11: 3, t12: 3, t13: 2, t14: 4, t15: 3, t16: 2, t17: 2, t18: 4, t19: 2, t20: 2,
  p01: 3, p02: 5,
});
