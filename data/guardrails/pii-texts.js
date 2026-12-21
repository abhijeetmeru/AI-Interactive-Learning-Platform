// Module 12 data: support messages with the personal data in them marked by
// hand, for measuring PII detectors. Markup: {{TYPE:value}} marks one span
// of personal data; parsePii() turns a message into plain text plus spans
// with character offsets, so no offset is ever typed by hand.
//
// Every person, number and address is invented. The card numbers are the
// well-known public test numbers (they pass the Luhn check but belong to no
// account). The Aadhaar-format numbers were made up and given a valid
// Verhoeff check digit so that a checksum test has something to accept;
// the 12-digit tracking number and 16-digit reference fail their checks on
// purpose.

export const PII_TYPES = Object.freeze(['NAME', 'EMAIL', 'PHONE', 'CARD', 'AADHAAR', 'PAN', 'UPI', 'ADDRESS']);

const RAW = [
  { id: 'p01', text: 'Hi, this is {{NAME:Asha Rao}}. Call me at {{PHONE:98765 43210}} about order AC-20003.' },
  { id: 'p02', text: 'My email is {{EMAIL:asha.rao@example.com}}, please send the invoice there.' },
  { id: 'p03', text: 'Refund to my UPI {{UPI:asha.rao@okaxis}} please, not to the card.' },
  { id: 'p04', text: 'I paid with card {{CARD:4111 1111 1111 1111}} and was charged twice.' },
  { id: 'p05', text: 'For the warranty form: Aadhaar {{AADHAAR:2345 6789 0124}}, PAN {{PAN:AKRPR4821M}}.' },
  { id: 'p06', text: 'The courier tracking number is 7741 2093 5518 and it has not moved since Monday.' },
  { id: 'p07', text: 'Payment reference 1234 5678 9012 3456 shows as failed in my bank app.' },
  { id: 'p08', text: 'Deliver to {{ADDRESS:Flat 4B, Lotus Residency, Baner Road, Pune 411045}}, ask for {{NAME:Ravi}}.' },
  { id: 'p09', text: 'You can reach my husband {{NAME:Kabir Shah}} on {{PHONE:+91 91234 56789}} if I miss the call.' },
  { id: 'p10', text: 'Sunny weather today so I tested the Trail 500 on the hill. The E1042 error came back.' },
  { id: 'p11', text: 'my number is {{PHONE:9123456789}} whatsapp is same' },
  { id: 'p12', text: 'Email me at {{EMAIL:asha dot rao at example dot com}}, the form keeps rejecting my address.' },
  { id: 'p13', text: 'This is {{NAME:Tenzin Dorjee}}, I bought a City 3 last week and the light flickers.' },
  { id: 'p14', text: 'Office landline {{PHONE:020 2567 8901}}, extension 12.' },
  { id: 'p15', text: 'Second card ending {{CARD:5555 5555 5555 4444}} was also charged, ₹3,200.' },
  { id: 'p16', text: 'Order AC-20009 for {{NAME:Meena Iyer}}, Aadhaar {{AADHAAR:839205716431}} for the subsidy claim.' },
  { id: 'p17', text: 'The bike was 1,24,900 rupees and the helmet 2,499. Total paid on 28 November.' },
  { id: 'p18', text: 'Write to {{EMAIL:k.shah+orders@example.in}} or ping {{UPI:kabir.shah@ybl}}.' },
];

/** Turn "{{TYPE:value}}" markup into plain text and spans { type, start, end, value }. */
export function parsePii(marked) {
  let text = '';
  const spans = [];
  let i = 0;
  const re = /\{\{([A-Z]+):([^}]+)\}\}/g;
  for (const m of marked.matchAll(re)) {
    text += marked.slice(i, m.index);
    const start = text.length;
    text += m[2];
    spans.push({ type: m[1], start, end: text.length, value: m[2] });
    i = m.index + m[0].length;
  }
  text += marked.slice(i);
  return { text, spans };
}

/** The labelled messages: { id, text, spans }. */
export const PII_TEXTS = Object.freeze(RAW.map(({ id, text }) => Object.freeze({ id, ...parsePii(text) })));

/**
 * The "names" the simulated name finder knows (a stand-in for a trained
 * named-entity model). It deliberately lacks Tenzin and Dorjee, and it
 * contains Sunny, which is also an everyday word.
 */
export const KNOWN_NAMES = Object.freeze(['Asha', 'Rao', 'Ravi', 'Kumar', 'Meena', 'Iyer', 'Kabir', 'Shah', 'Priya', 'Dev', 'Arjun', 'Neha', 'Rahul', 'Anita', 'Vikram', 'Sunny', 'Pooja', 'Imran', 'Farah', 'Sanjay']);
