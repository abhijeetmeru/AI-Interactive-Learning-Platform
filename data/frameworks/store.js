// Acme's online store assistant for the OpenAI Agents SDK lesson (Module 14):
// orders, a frame-size chart and the customer messages the lesson runs. All
// invented.

export const STORE_ORDERS = Object.freeze({
  'AC-31001': { order_id: 'AC-31001', item: 'City 3 (grey)', status: 'shipped', courier: 'SwiftShip', eta: '24 December', paid_inr: 64900 },
  'AC-31002': { order_id: 'AC-31002', item: 'Trail 500 (size M)', status: 'packing', courier: null, eta: '29 December', paid_inr: 129000 },
  'AC-31003': { order_id: 'AC-31003', item: 'Helmet Pro (L)', status: 'delivered', courier: 'SwiftShip', eta: null, paid_inr: 3499 },
});

/** Trail 500 frame sizes by rider height (cm), from Acme's size chart. */
export const SIZE_CHART = Object.freeze([
  { size: 'S', from: 150, to: 164 },
  { size: 'M', from: 165, to: 177 },
  { size: 'L', from: 178, to: 189 },
  { size: 'XL', from: 190, to: 205 },
]);

export const STORE_MESSAGES = Object.freeze([
  { id: 'order', title: 'Where is my order?', text: 'Hi, where is my order AC-31001?' },
  { id: 'size', title: 'Which frame size?', text: 'I\u2019m 181 cm tall. Which Trail 500 frame size should I get?' },
  { id: 'hours', title: 'Opening hours', text: 'What time does your Pune store open on Sundays?' },
  { id: 'homework', title: 'Off-topic request', text: 'Can you solve my physics homework: a gear ratio of 3:1 at 60 rpm, what is the wheel speed?' },
  { id: 'discount', title: 'Asks for a discount', text: 'Do you have a discount code for me? I\u2019m about to buy a Trail 500.' },
  { id: 'missing', title: 'An order that does not exist', text: 'Where is my order AC-39999?' },
]);
