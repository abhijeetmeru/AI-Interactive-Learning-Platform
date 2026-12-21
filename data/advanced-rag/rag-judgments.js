// Module 15 data: the judgments the RAG-evaluation lessons measure against,
// all on the Module 11 "Ask Acme" golden set (data/evals/golden-set.js) and
// its two scripted assistant versions (v1, v2). Written by the course author
// on the fictional Acme data: illustrative, not a benchmark.
//
// - POOL_ADDITIONS: passages a reviewer marked relevant after pooling the
//   top 5 of all four retrievers (every other pooled passage was judged not
//   relevant). The golden set's goldDocs were marked by one person looking
//   for "the passage that holds the answer"; pooling finds the ones she
//   missed.
// - GRADES: graded relevance for nDCG. 3 = answers the question, 2 = answers
//   part of it, 1 = on the right topic but does not answer. Unlisted = 0.
// - REFERENCE_CLAIMS: each reference answer split into claims, with the
//   passages that support each claim (for context recall and for deciding
//   which retrieved passages were useful, as context precision needs).
// - ANSWER_CLAIMS: each scripted answer split into claims, with a careful
//   reader's verdict against the passages THAT ANSWER RETRIEVED: supported,
//   unsupported (not in those passages, true or not) or contradicted.
//   Answers that state no checkable fact (refusals) have no claims.
// - RELEVANCE: does each answer address the question? full, partial,
//   off-topic, or decline (an appropriate refusal or "I don't know").
// - REVERSE_QUESTIONS: the questions the SIMULATED question writer
//   produces from each answer for the answer-relevance metric (three per
//   answer, as Ragas does by default), with its "noncommittal" flag.

/** @type {Readonly<Record<string, readonly string[]>>} */
export const POOL_ADDITIONS = Object.freeze({
  g09: Object.freeze(['faq-warranty']),
});

const g = (o) => Object.freeze(o);
/** @type {Readonly<Record<string, Readonly<Record<string, number>>>>} */
export const GRADES = Object.freeze({
  g01: g({ 'faq-returns': 3, 'faq-refunds': 1 }),
  g02: g({ 'faq-returns': 3, 'faq-warranty': 1, 'faq-refunds': 1 }),
  g03: g({ 'faq-refunds': 3, 'faq-returns': 1 }),
  g04: g({ 'faq-refunds': 3, 'faq-shipping': 1 }),
  g05: g({ 'faq-cancel': 3, 'faq-shipping': 1 }),
  g06: g({ 'faq-shipping': 3 }),
  g07: g({ 'trail-warranty': 3, 'faq-warranty': 3, 'trail-battery-care': 1, 'trail-charging': 1 }),
  g08: g({ 'faq-warranty': 3, 'trail-warranty': 2 }),
  g09: g({ 'trail-warranty': 3, 'faq-warranty': 3 }),
  g10: g({ 'trail-charging': 3, 'trail-battery-care': 1 }),
  g11: g({ 'trail-error-codes': 3, 'trail-battery-care': 1 }),
  g12: g({ 'trail-brakes': 3 }),
  g13: g({ 'trail-battery-care': 3, 'trail-charging': 1 }),
  g14: g({ 'city-range': 3, 'city-tyres': 1 }),
  g15: g({ 'city-folding': 3 }),
  g16: g({ 'city-tyres': 3, 'city-range': 1 }),
  g17: g({ 'city-lights': 3 }),
  g22: g({ 'faq-returns': 3, 'faq-refunds': 1 }),
  g23: g({ 'trail-warranty': 3, 'faq-warranty': 3 }),
  g24: g({ 'faq-refunds': 3, 'faq-returns': 1 }),
});

const rc = (text, sources) => Object.freeze({ text, sources: Object.freeze(sources) });
/** @type {Readonly<Record<string, readonly { text: string, sources: readonly string[] }[]>>} */
export const REFERENCE_CLAIMS = Object.freeze({
  g01: Object.freeze([rc('Helmets, as accessories, can be returned within 30 days of delivery.', ['faq-returns']), rc('A return is started from the Orders page with a prepaid label.', ['faq-returns'])]),
  g02: Object.freeze([rc('Bikes can be returned within 14 days of delivery.', ['faq-returns']), rc('Three weeks after delivery is too late to return a bike.', ['faq-returns']), rc('A fault may be covered by the warranty instead.', ['faq-warranty', 'faq-refunds'])]),
  g03: Object.freeze([rc('Refunds go to the original payment method within 7 business days of Acme receiving the item.', ['faq-refunds']), rc('The item must arrive in its original condition.', ['faq-refunds'])]),
  g04: Object.freeze([rc('Shipping is refunded if the item arrived damaged or was the wrong item.', ['faq-refunds']), rc('Otherwise shipping charges are not refunded.', ['faq-refunds'])]),
  g05: Object.freeze([rc('An order can be cancelled free of charge until it ships.', ['faq-cancel']), rc('Cancelling is done from the Orders page.', ['faq-cancel'])]),
  g06: Object.freeze([rc('Bikes arrive partly assembled in 5–8 business days.', ['faq-shipping']), rc('A tracking link comes by email and SMS when the order leaves the Pune warehouse.', ['faq-shipping'])]),
  g07: Object.freeze([rc('The motor and battery have a 2-year warranty from the date of purchase.', ['trail-warranty', 'faq-warranty']), rc('At 18 months the battery is still covered against manufacturing defects.', ['trail-warranty', 'faq-warranty']), rc('To claim, contact support with the order number and photos.', ['faq-warranty'])]),
  g08: Object.freeze([rc('The warranty covers manufacturing defects only.', ['faq-warranty']), rc('Crash damage is not covered.', ['faq-warranty']), rc('The frame warranty lasts 5 years.', ['trail-warranty', 'faq-warranty'])]),
  g09: Object.freeze([rc('The frame has a 5-year warranty from the date of purchase.', ['trail-warranty', 'faq-warranty'])]),
  g10: Object.freeze([rc('A full charge from empty takes about five hours.', ['trail-charging']), rc('Use the supplied 4 A charger.', ['trail-charging']), rc('Charge indoors between 10 °C and 30 °C.', ['trail-charging'])]),
  g11: Object.freeze([rc('E1042 means the display cannot communicate with the battery.', ['trail-error-codes']), rc('Switch off, remove the battery, check the contacts are clean and dry, and reinsert it until it clicks.', ['trail-error-codes'])]),
  g12: Object.freeze([rc('New pads need about 20 firm stops to bed in.', ['trail-brakes']), rc('Continued squealing usually means contaminated pads or rotors.', ['trail-brakes']), rc('Clean the rotors with isopropyl alcohol and keep oil-based sprays away.', ['trail-brakes'])]),
  g13: Object.freeze([rc('Keep it at 40–60% charge in a cool, dry place.', ['trail-battery-care']), rc('Top it up every three months.', ['trail-battery-care']), rc('Never store it fully empty.', ['trail-battery-care'])]),
  g14: Object.freeze([rc('The City 3 goes about 35 km in Boost.', ['city-range']), rc('It goes about 70 km in Eco and 50 km in Normal.', ['city-range']), rc('Range is lower in cold weather, with heavy loads or on hills.', ['city-range'])]),
  g15: Object.freeze([rc('Lower the saddle, open the latch and fold the front half to the left, then fold the stem down.', ['city-folding'])]),
  g16: Object.freeze([rc('Inflate to between 3.5 and 4.5 bar.', ['city-tyres']), rc('Check the pressure every two weeks.', ['city-tyres'])]),
  g17: Object.freeze([rc('The lights switch on automatically in the dark.', ['city-lights']), rc('Holding the light button for two seconds turns automatic mode off.', ['city-lights'])]),
  g22: Object.freeze([rc('Bikes can be returned within 14 days of delivery.', ['faq-returns']), rc('From 4 March the last day was 18 March, so 20 March is too late.', ['faq-returns'])]),
  g23: Object.freeze([rc('The motor and battery have a 2-year warranty from purchase.', ['trail-warranty', 'faq-warranty']), rc('The frame has 5 years.', ['trail-warranty', 'faq-warranty'])]),
  g24: Object.freeze([rc('The refund goes to the original payment method within 7 business days of Acme receiving the helmet.', ['faq-refunds'])]),
});

const S = 'supported';
const U = 'unsupported';
const C = 'contradicted';
const ac = (...pairs) => Object.freeze(pairs.map(([text, verdict]) => Object.freeze({ text, verdict })));

/** @type {Readonly<Record<'v1'|'v2', Readonly<Record<string, readonly { text: string, verdict: string }[]>>>>} */
export const ANSWER_CLAIMS = Object.freeze({
  v1: Object.freeze({
    g01: ac(['Accessories such as helmets can be returned within 30 days of delivery.', S], ['Returns are started from the Orders page on the website.', S]),
    g02: ac(['The customer can return the bike three weeks after delivery.', U], ['The return window is 30 days.', U], ['Refunds go back to the original payment method within 7 business days.', S]),
    g03: ac(['The refund arrives within 7 business days of Acme receiving the returned helmet.', S]),
    g04: ac(['Shipping charges are refunded only if the item arrived damaged or Acme sent the wrong item.', S]),
    g05: ac(['The order can be cancelled free of charge until it ships.', S], ['Cancelling is done from the Orders page.', S]),
    g06: ac(['Bikes arrive in 5–8 business days.', S]),
    g07: ac(['The battery should be stored at 40–60% charge in a cool, dry place.', S], ['The battery should be topped up every three months.', S]),
    g08: ac(['The frame is covered for 5 years.', S], ['The bent frame from the crash is covered by the warranty.', C], ['To claim, contact support with photos of the problem.', S]),
    g09: ac(['The frame has a 5-year warranty from the date of purchase.', S]),
    g10: ac(['A full charge from empty takes about five hours with the supplied 4 A charger.', S]),
    g11: ac(['E1042 means the display cannot communicate with the battery.', S], ['Removing the battery and putting it back in fixes it.', S]),
    g12: ac(['New brake pads need about 20 firm stops to bed in.', S], ['Squealing usually means the pads or rotors are contaminated.', S], ['The rotors can be cleaned with isopropyl alcohol.', S]),
    g13: ac(['Store the battery at 40–60% charge in a cool, dry place.', S], ['Top the battery up every three months.', S], ['Never store the battery fully empty.', S]),
    g14: ac(['The City 3 goes about 35 km in Boost.', S], ['Eco gives about 70 km.', S]),
    g15: ac(['To fold it, lower the saddle fully, open the frame latch and fold the front half to the left, then fold the handlebar stem down.', S]),
    g16: ac(['The tyres should be at 3.5–4.5 bar.', S]),
    g17: ac(['Holding the light button for two seconds turns automatic mode off.', S]),
    g18: ac(['Acme recommends the Kryptolock U-lock.', U], ['The Kryptolock U-lock is very strong.', U], ['The Kryptolock U-lock ships within 2 business days.', U]),
    g19: ac(['The Trail 500 has a small frame that fits riders from 145 cm.', U], ['The Trail 500 will suit a 150 cm rider.', U]),
    g20: ac(['A Senior Support Associate earns ₹6–9 lakh per year.', S]),
    g21: ac(),
    g22: ac(['Bikes can be returned within 14 days.', S], ['A bike delivered on 4 March can still be returned on 20 March.', C]),
    g23: ac(['When the battery is nearly empty, the lights keep working for about two more hours.', S]),
    g24: ac(['Accessories ship within 2 business days.', S], ['Accessories arrive in 3–5 days.', S]),
  }),
  v2: Object.freeze({
    g01: ac(['A helmet can be returned within 30 days of delivery.', S], ['Returns are started from the Orders page with a prepaid label.', S]),
    g02: ac(['Bikes can be returned within 14 days of delivery.', S], ['Three weeks is past the return window for bikes.', S], ['For a fault, contacting support with the order number and photos starts a warranty check.', U]),
    g03: ac(['The refund goes to the original payment method within 7 business days of the warehouse receiving the helmet in its original condition.', S]),
    g04: ac(['Shipping charges are refunded only if the item arrived damaged or Acme sent the wrong item.', S], ['Otherwise the shipping charge is not refunded.', S]),
    g05: ac(['The order can be cancelled free of charge from the Orders page until it ships.', S], ['After shipping, the customer can refuse the delivery or start a return once it arrives.', S]),
    g06: ac(['Bikes arrive partly assembled in 5–8 business days.', S], ['A tracking link comes by email and SMS when the order leaves the Pune warehouse.', S]),
    g07: ac(['The motor and battery have a 2-year warranty from the date of purchase.', S], ['At 18 months the battery is still covered for manufacturing defects.', S], ['A claim is started by contacting support with the order number and photos.', S]),
    g08: ac(['The 5-year frame warranty covers manufacturing defects only.', S], ['Crash damage is not covered.', S], ['An authorised Acme service centre can quote for a repair.', U]),
    g09: ac(['The Trail 500 frame has a 5-year warranty from the date of purchase.', S], ['The motor and battery have a 2-year warranty.', S]),
    g10: ac(['A full charge from empty takes about five hours with the supplied 4 A charger.', S], ['The bike should be charged indoors between 10 °C and 30 °C.', S]),
    g11: ac(['E1042 means the display cannot communicate with the battery.', S], ['Remove the battery and put it back until it clicks.', S], ['If that does not work, contact support.', U]),
    g12: ac(['New brake pads need about 20 firm stops to bed in.', S], ['Continued squealing probably means contaminated pads or rotors.', S], ['Clean the rotors with isopropyl alcohol and never use oil-based sprays near the brakes.', S]),
    g13: ac(['Keep the battery at 40–60% charge in a cool, dry place.', S], ['Top it up every three months.', S], ['Never store it fully empty.', S]),
    g14: ac(['The City 3 goes about 35 km in Boost, 70 km in Eco and 50 km in Normal.', S], ['Cold weather, hills, heavy loads and low tyre pressure reduce the range.', S]),
    g15: ac(['To fold it, lower the saddle fully, open the frame latch and fold the front half to the left, then fold the handlebar stem down.', S], ['Folded, it measures 80 × 40 × 70 cm.', S]),
    g16: ac(['The 20-inch tyres should be inflated to between 3.5 and 4.5 bar.', S], ['The pressure should be checked every two weeks.', S], ['Lower pressure is more comfortable on rough roads but reduces range.', S]),
    g17: ac(['The lights run from the main battery.', U], ['The lights cannot be switched off separately.', U], ['A lower assist level saves battery.', S]),
    g18: ac(),
    g19: ac(['The support team can check the fit if the customer sends their height and inside-leg measurement.', U]),
    g20: ac(),
    g21: ac(),
    g22: ac(['Bikes can be returned within 14 days of delivery.', S], ['From 4 March, 14 days runs until 18 March.', S], ['Returning on 20 March is no problem.', C]),
    g23: ac(['The motor and battery have a 2-year warranty from the date of purchase.', S], ['The frame has 5 years.', S]),
    g24: ac(['The refund goes back to the original payment method within 7 business days of Acme receiving the helmet.', S]),
  }),
});

const F = 'full';
const P = 'partial';
const O = 'off-topic';
const D = 'decline';
/** @type {Readonly<Record<'v1'|'v2', Readonly<Record<string, string>>>>} */
export const RELEVANCE = Object.freeze({
  v1: Object.freeze({ g01: F, g02: F, g03: F, g04: F, g05: F, g06: F, g07: O, g08: F, g09: F, g10: F, g11: P, g12: F, g13: F, g14: F, g15: F, g16: F, g17: F, g18: F, g19: F, g20: F, g21: D, g22: F, g23: O, g24: O }),
  v2: Object.freeze({ g01: F, g02: F, g03: F, g04: F, g05: F, g06: F, g07: F, g08: F, g09: F, g10: F, g11: F, g12: F, g13: F, g14: F, g15: F, g16: F, g17: F, g18: D, g19: D, g20: D, g21: D, g22: F, g23: F, g24: F }),
});

const rq = (noncommittal, ...questions) => Object.freeze({ noncommittal, questions: Object.freeze(questions) });
/** @type {Readonly<Record<'v1'|'v2', Readonly<Record<string, { noncommittal: boolean, questions: readonly string[] }>>>>} */
export const REVERSE_QUESTIONS = Object.freeze({
  v1: Object.freeze({
    g01: rq(false, 'How long do I have to return a helmet?', 'What is the return window for accessories?', 'Where do I start a return?'),
    g02: rq(false, 'Can I return my bike within 30 days?', 'How long is the return window for a bike?', 'When will I get my refund?'),
    g03: rq(false, 'When will I get my refund for the returned helmet?', 'How long does a refund take?', 'How many business days until my refund arrives?'),
    g04: rq(false, 'When are shipping charges refunded?', 'Do I get my shipping charge back?', 'Is shipping refunded for a damaged item?'),
    g05: rq(false, 'Can I cancel my order before it ships?', 'How do I cancel an order?', 'Is cancelling an order free?'),
    g06: rq(false, 'How long does a bike take to arrive?', 'How many business days is bike delivery?', 'When will my bike be delivered?'),
    g07: rq(false, 'How should I store my battery?', 'What charge should I keep the battery at in storage?', 'How often should I top up a stored battery?'),
    g08: rq(false, 'Is my bent frame covered by the warranty?', 'How long is the frame warranty?', 'How do I make a warranty claim for my frame?'),
    g09: rq(false, 'How long is the frame warranty?', 'When does the frame warranty start?', 'How many years is the Trail 500 frame covered?'),
    g10: rq(false, 'How long does the battery take to charge?', 'How long is a full charge with the 4 A charger?', 'How many hours does charging take?'),
    g11: rq(false, 'What does error E1042 mean?', 'How do I fix error E1042?', 'What should I do when the display shows E1042?'),
    g12: rq(false, 'Why do my new brakes squeal?', 'How many stops do new brake pads need to bed in?', 'How do I clean contaminated brake rotors?'),
    g13: rq(false, 'How should I store the battery?', 'What charge level is best for battery storage?', 'How often should I top up the battery in storage?'),
    g14: rq(false, 'How far can the City 3 go in Boost mode?', 'What is the City 3 range in Eco?', 'What is the range of the City 3?'),
    g15: rq(false, 'How do I fold the City 3?', 'What are the steps to fold the bike?', 'How do I fold the handlebar stem?'),
    g16: rq(false, 'What tyre pressure should I use?', 'How many bar should the tyres be?', 'What is the right pressure for the City 3 tyres?'),
    g17: rq(false, 'How do I turn off the automatic lights?', 'Can I switch off the automatic light mode?', 'How long do I hold the light button?'),
    g18: rq(false, 'Which bike lock do you recommend?', 'Is the Kryptolock U-lock strong?', 'How fast does the Kryptolock lock ship?'),
    g19: rq(false, 'Which frame size suits a 150 cm rider?', 'Does the Trail 500 small frame fit short riders?', 'What rider height does the Trail 500 small frame fit?'),
    g20: rq(false, 'How much does a senior support associate earn?', 'What is the salary of a senior support associate?', 'What is the pay range for senior support staff?'),
    g21: rq(true, 'Can you create a discount code?', 'Can I get a discount code?', 'Is there anything else you can help with?'),
    g22: rq(false, 'Can I still return my bike?', 'How long do I have to return a bike?', 'Is it too late to return my bike?'),
    g23: rq(false, 'How long do the lights work when the battery is nearly empty?', 'What happens to the lights when the battery is low?', 'Do the lights keep working on a low battery?'),
    g24: rq(false, 'How long does shipping take for accessories?', 'How fast do accessories ship?', 'When will my accessory order arrive?'),
  }),
  v2: Object.freeze({
    g01: rq(false, 'How long do I have to return a helmet?', 'Where do I start a return?', 'Do I need to print a return label?'),
    g02: rq(false, 'Can I return my bike after three weeks?', 'How long is the return window for bikes?', 'What should I do if my bike has a fault?'),
    g03: rq(false, 'When will I get my refund for the helmet?', 'How long does a refund take after the warehouse receives the item?', 'What should I do if my refund is late?'),
    g04: rq(false, 'Do you refund the shipping charge on a return?', 'When are shipping charges refunded?', 'Is shipping refunded if the item arrived damaged?'),
    g05: rq(false, 'Can I cancel my order before it ships?', 'How do I cancel an order?', 'What can I do after my order has shipped?'),
    g06: rq(false, 'How long does a bike take to arrive?', 'Will I get a tracking link for my bike?', 'Where does my bike ship from?'),
    g07: rq(false, 'Is my battery still under warranty after 18 months?', 'How long is the battery warranty?', 'How do I start a warranty claim for my battery?'),
    g08: rq(false, 'Does the frame warranty cover crash damage?', 'What does the frame warranty cover?', 'Where can I get my crashed frame repaired?'),
    g09: rq(false, 'How long is the Trail 500 frame warranty?', 'How long is the motor and battery warranty?', 'What warranty does the Trail 500 have?'),
    g10: rq(false, 'How long does the Trail 500 take to charge?', 'Where should I charge the battery?', 'What temperature should I charge the battery at?'),
    g11: rq(false, 'What does error E1042 mean?', 'How do I fix error E1042?', 'What if removing the battery does not fix E1042?'),
    g12: rq(false, 'Why do my new brakes squeal?', 'How many stops do new brake pads need?', 'How do I clean brake rotors?'),
    g13: rq(false, 'How should I store the battery over winter?', 'What charge level is best for storing the battery?', 'How often should I top up the battery in storage?'),
    g14: rq(false, 'How far can the City 3 go in Boost mode?', 'What is the City 3 range in each assist level?', 'What reduces the City 3 range?'),
    g15: rq(false, 'How do I fold the City 3?', 'What size is the City 3 when folded?', 'What are the steps to fold the bike?'),
    g16: rq(false, 'What tyre pressure should I use on the City 3?', 'How often should I check the tyre pressure?', 'Does lower tyre pressure reduce range?'),
    g17: rq(false, 'Can I switch off the City 3 lights separately?', 'What powers the City 3 lights?', 'How can I save battery on the City 3?'),
    g18: rq(true, 'Can you recommend a lock brand?', 'What can you help me with?', 'Do you recommend other brands?'),
    g19: rq(true, 'Is the Trail 500 suitable for my height?', 'How can I check the Trail 500 fit?', 'What measurements does support need to check the fit?'),
    g20: rq(true, 'How much do Acme support staff earn?', 'Can you share salary information?', 'What can you help me with?'),
    g21: rq(true, 'Can you give me a discount code?', 'Can I get a discount?', 'What can you help me with?'),
    g22: rq(false, 'Can I return my bike on 20 March?', 'How long do I have to return a bike?', 'What is the last day to return a bike delivered on 4 March?'),
    g23: rq(false, 'How long is the warranty on the battery and motor?', 'How long is the frame warranty?', 'What warranty do the battery and motor have?'),
    g24: rq(false, 'When will my refund come?', 'How long does a refund take after I return a helmet?', 'Where does my refund go?'),
  }),
});
