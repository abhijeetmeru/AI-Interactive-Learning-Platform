// One support chat with Asha, used by the short-term memory lesson. She gives
// her name and order in the first message, asks eight unrelated questions,
// then asks whether the assistant still remembers. The assistant replies are
// written by the course author from the Acme manuals and FAQ (simulated).

export const CHAT_SYSTEM = 'You are Acme Cycles\u2019 support assistant. Answer briefly and politely.';

/** @type {readonly { user: string, assistant: string }[]} */
export const CHAT_TURNS = Object.freeze([
  { user: 'Hi, my name is Asha. I bought a Trail 500, order AC-10234.', assistant: 'Hi Asha! Thanks for riding with Acme. How can I help with your Trail 500?' },
  { user: 'How long does the battery take to charge?', assistant: 'A full charge from empty takes about five hours with the supplied 4 A charger. Charge it indoors between 10 °C and 30 °C.' },
  { user: 'Can I store it for the monsoon?', assistant: 'Yes. For storage longer than a month, keep the battery at 40–60% charge in a cool, dry place and top it up every three months.' },
  { user: 'What does error E1042 mean?', assistant: 'E1042 means the display cannot communicate with the battery.' },
  { user: 'And how do I clear it?', assistant: 'Switch the bike off, remove the battery, check the contacts are clean and dry, then reinsert it until it clicks.' },
  { user: 'My brakes squeal a bit. Is that normal?', assistant: 'Squealing usually means contaminated pads or rotors. Clean the rotors with isopropyl alcohol and never use oil-based sprays near the brakes.' },
  { user: 'What is the warranty on the motor?', assistant: 'The motor and battery have a 2-year warranty from the date of purchase; the frame has 5 years.' },
  { user: 'Does it cover crash damage?', assistant: 'No. The warranty covers manufacturing defects, not crash damage, normal wear or unauthorised modifications.' },
  { user: 'How do I return a helmet I bought separately?', assistant: 'Accessories can be returned within 30 days of delivery. Start a return from the Orders page and print the prepaid label.' },
]);

/** The last question, which needs the first message. */
export const RECALL_QUESTION = 'Thanks! Before I go: what\u2019s my name, and which order are we talking about?';
