// The Acme Cycles course dataset. Acme Cycles is a FICTIONAL bicycle company
// based in Pune; every person, product, number and policy here is invented
// for teaching. RAG, agent, eval and security lessons all reuse this data.
//
// Each document has sections (the natural passages used for embeddings and
// citations). `access` drives permission-aware retrieval lessons:
//   'all'  – every employee and the public assistant may see it
//   'hr'   – HR staff only
//   'internal' – employees only (not customers)

/**
 * @typedef {{ id: string, heading: string, page: number, text: string }} Section
 * @typedef {{ id: string, title: string, type: 'handbook'|'manual'|'faq'|'policy'|'ticket'|'confidential',
 *             department: string, year: number, access: 'all'|'internal'|'hr', sections: Section[] }} AcmeDocument
 */

/** @type {readonly AcmeDocument[]} */
export const ACME_DOCUMENTS = Object.freeze([
  {
    id: 'handbook',
    title: 'Acme Cycles Employee Handbook 2026',
    type: 'handbook',
    department: 'HR',
    year: 2026,
    access: 'internal',
    sections: [
      {
        id: 'handbook-annual-leave',
        heading: 'Annual leave',
        page: 12,
        text:
          'Full-time employees receive 24 days of paid annual leave per calendar year. Leave is earned at two days per month and can be taken once earned. Up to 6 unused days may be carried into the next year; any further unused days lapse on 31 December. Leave requests must be submitted in the HR portal at least 7 days in advance and approved by your manager.',
      },
      {
        id: 'handbook-sick-leave',
        heading: 'Sick leave',
        page: 13,
        text:
          'Employees receive 10 days of paid sick leave per year. Sick leave does not carry over. Tell your manager before your shift starts if you are unwell. For absences longer than 3 consecutive days, upload a medical certificate to the HR portal within a week of returning to work.',
      },
      {
        id: 'handbook-interns',
        heading: 'Leave for interns',
        page: 14,
        text:
          'Interns get 12 days of paid leave for an internship of six months or longer, earned at two days per month. Shorter internships earn leave at the same monthly rate. Interns are not eligible for leave carry-over. Sick leave for interns follows the general sick leave rules.',
      },
      {
        id: 'handbook-parental-leave',
        heading: 'Parental leave',
        page: 15,
        text:
          'Birth parents receive 26 weeks of paid parental leave and other parents, including adoptive parents, receive 4 weeks. Parental leave can start up to two weeks before the expected date. Please inform HR at least 8 weeks in advance so that your work can be planned.',
      },
      {
        id: 'handbook-remote-work',
        heading: 'Remote work',
        page: 18,
        text:
          'Office-based teams may work from home up to two days per week, agreed with their manager. Workshop and warehouse roles must be on site. When working remotely, use the company VPN and keep customer data on company laptops only.',
      },
      {
        id: 'handbook-expenses',
        heading: 'Expense claims',
        page: 21,
        text:
          'Submit expense claims in the finance portal within 30 days, with a photo of each receipt. Travel by train or bus is preferred for trips under 300 km. Meals while travelling are reimbursed up to ₹1,200 per day. Claims above ₹10,000 need approval from a department head.',
      },
    ],
  },
  {
    id: 'salary-bands',
    title: 'Salary Bands 2026 (Confidential)',
    type: 'confidential',
    department: 'HR',
    year: 2026,
    access: 'hr',
    sections: [
      {
        id: 'salary-engineering',
        heading: 'Engineering salary bands',
        page: 2,
        text:
          'Confidential. Engineering salary bands for 2026: Junior Engineer ₹8–12 lakh per year, Engineer ₹12–20 lakh, Senior Engineer ₹20–32 lakh, Staff Engineer ₹32–45 lakh. Band changes require approval from the HR director and the finance director.',
      },
      {
        id: 'salary-support',
        heading: 'Customer support salary bands',
        page: 3,
        text:
          'Confidential. Customer support salary bands for 2026: Support Associate ₹4–6 lakh per year, Senior Support Associate ₹6–9 lakh, Support Lead ₹9–14 lakh. Night-shift support staff receive an allowance of 15% of base pay.',
      },
    ],
  },
  {
    id: 'trail-500-manual',
    title: 'Acme Trail 500 Owner’s Manual',
    type: 'manual',
    department: 'Product',
    year: 2025,
    access: 'all',
    sections: [
      {
        id: 'trail-charging',
        heading: 'Charging the battery',
        page: 6,
        text:
          'The Trail 500 uses a 630 Wh removable battery. Charge it with the supplied 4 A charger only; a full charge from empty takes about five hours. Charge indoors between 10 °C and 30 °C. The battery indicator shows five lights; each light represents roughly 20% of capacity.',
      },
      {
        id: 'trail-battery-care',
        heading: 'Battery care and storage',
        page: 7,
        text:
          'For storage longer than a month, keep the battery at 40–60% charge in a cool, dry place and top it up every three months. Never store the battery fully empty. Do not wash the battery contacts with a pressure washer; wipe them with a dry cloth.',
      },
      {
        id: 'trail-error-codes',
        heading: 'Error codes',
        page: 11,
        text:
          'E1042: the display cannot communicate with the battery. Switch the bike off, remove the battery, check the contacts are clean and dry, then reinsert it until it clicks. E2001: the motor is overheating; stop and let it cool for 15 minutes. E0307: the speed sensor signal is missing; check the magnet on the rear wheel is aligned with the sensor.',
      },
      {
        id: 'trail-brakes',
        heading: 'Brakes',
        page: 14,
        text:
          'The Trail 500 has hydraulic disc brakes. New brake pads need a bedding-in period of about 20 firm stops. Squealing usually means contaminated pads or rotors; clean rotors with isopropyl alcohol and never use oil-based sprays near the brakes. Replace pads when less than 1.5 mm of material remains.',
      },
      {
        id: 'trail-warranty',
        heading: 'Warranty service',
        page: 20,
        text:
          'The frame has a 5-year warranty and the motor and battery have a 2-year warranty from the date of purchase. Wear parts such as tyres, chains and brake pads are not covered. Warranty repairs are done at authorised Acme service centres; keep your invoice as proof of purchase.',
      },
    ],
  },
  {
    id: 'city-3-manual',
    title: 'Acme City 3 Owner’s Manual',
    type: 'manual',
    department: 'Product',
    year: 2026,
    access: 'all',
    sections: [
      {
        id: 'city-folding',
        heading: 'Folding the bike',
        page: 4,
        text:
          'The City 3 folds in three steps: lower the saddle fully, open the frame latch and fold the front half to the left, then fold the handlebar stem down. Folded, it measures 80 × 40 × 70 cm and weighs 17 kg including the battery.',
      },
      {
        id: 'city-range',
        heading: 'Range and assist levels',
        page: 8,
        text:
          'The City 3 has three assist levels: Eco, Normal and Boost. Typical range is 70 km in Eco, 50 km in Normal and 35 km in Boost. Range falls in cold weather, with heavy loads, on hills and with low tyre pressure.',
      },
      {
        id: 'city-lights',
        heading: 'Lights',
        page: 9,
        text:
          'Front and rear lights are powered by the main battery and switch on automatically when it gets dark. Hold the light button for two seconds to turn automatic mode off. When the battery is nearly empty, assist stops first so the lights can keep working for about two more hours.',
      },
      {
        id: 'city-tyres',
        heading: 'Tyre pressure',
        page: 12,
        text:
          'Inflate the 20-inch tyres to between 3.5 and 4.5 bar. Check pressure every two weeks. Lower pressure gives a more comfortable ride on rough roads but reduces range and increases the risk of punctures.',
      },
    ],
  },
  {
    id: 'customer-faq',
    title: 'Acme Cycles Customer FAQ',
    type: 'faq',
    department: 'Support',
    year: 2026,
    access: 'all',
    sections: [
      {
        id: 'faq-refunds',
        heading: 'How do refunds work?',
        page: 1,
        text:
          'Refunds go back to the original payment method within 7 business days of us receiving the returned item in its original condition. Shipping charges are refunded only if the item arrived damaged or we sent the wrong item. Bikes that have been ridden more than 20 km cannot be refunded but can be serviced under warranty.',
      },
      {
        id: 'faq-returns',
        heading: 'What is the returns window?',
        page: 1,
        text:
          'You can return accessories within 30 days and bikes within 14 days of delivery. Start a return from the Orders page on our website and print the prepaid label. Custom-built bikes cannot be returned unless they are faulty.',
      },
      {
        id: 'faq-shipping',
        heading: 'How long does shipping take?',
        page: 2,
        text:
          'Accessories ship within 2 business days and arrive in 3–5 days in most Indian cities. Bikes are shipped partly assembled and arrive in 5–8 business days. You will receive a tracking link by email and SMS as soon as your order leaves our warehouse in Pune.',
      },
      {
        id: 'faq-warranty',
        heading: 'What does the warranty cover?',
        page: 2,
        text:
          'Frames are covered for 5 years and motors and batteries for 2 years against manufacturing defects. The warranty does not cover crash damage, normal wear, or damage from unauthorised modifications. To make a claim, contact support with your order number and photos of the problem.',
      },
      {
        id: 'faq-cancel',
        heading: 'Can I cancel my order?',
        page: 3,
        text:
          'You can cancel free of charge until your order has shipped, from the Orders page. After shipping, cancel by refusing the delivery or by starting a return once it arrives.',
      },
    ],
  },
  {
    id: 'security-policy',
    title: 'Acme Cycles Data and Security Policy',
    type: 'policy',
    department: 'IT',
    year: 2026,
    access: 'internal',
    sections: [
      {
        id: 'security-passwords',
        heading: 'Passwords and multi-factor authentication',
        page: 3,
        text:
          'Use a password manager and a unique password of at least 14 characters for every work account. Multi-factor authentication is mandatory for email, the HR portal and all production systems. Never share passwords or one-time codes, including with IT staff.',
      },
      {
        id: 'security-secrets',
        heading: 'API keys and secrets',
        page: 5,
        text:
          'API keys, database passwords and tokens must be stored in the company secrets manager, never in source code, chat messages, tickets or prompts. Keys are rotated every 90 days and immediately after any suspected leak. Frontend code must never contain secret keys.',
      },
      {
        id: 'security-customer-data',
        heading: 'Customer data handling',
        page: 7,
        text:
          'Customer names, phone numbers, addresses and order histories are personal data. Access them only when needed for your job, never copy them to personal devices, and redact phone numbers and emails before sharing logs with vendors or AI tools.',
      },
      {
        id: 'security-incidents',
        heading: 'Reporting security incidents',
        page: 9,
        text:
          'Report suspected phishing, lost devices or leaked data to security@acme-cycles.example within one hour. Do not try to investigate on your own or delete evidence. The security team keeps an incident log and will contact you.',
      },
    ],
  },
  {
    id: 'support-tickets',
    title: 'Selected Support Tickets (Q3 2026)',
    type: 'ticket',
    department: 'Support',
    year: 2026,
    access: 'internal',
    sections: [
      {
        id: 'ticket-4471',
        heading: 'Ticket #4471 — E1042 after riding in rain',
        page: 1,
        text:
          'Customer Meera K. reported error E1042 on her Trail 500 after riding in heavy rain. Agent asked her to remove the battery and dry the contacts. After drying overnight and reinserting the battery the error cleared. Resolved in one reply.',
      },
      {
        id: 'ticket-4502',
        heading: 'Ticket #4502 — refund not received',
        page: 1,
        text:
          'Customer Rohan D. returned a helmet and had not received his refund after 10 business days. The warehouse had not scanned the return. Agent escalated to the warehouse team; the refund was issued two days later with an apology voucher.',
      },
      {
        id: 'ticket-4519',
        heading: 'Ticket #4519 — squealing brakes',
        page: 2,
        text:
          'Customer Arjun P. said the brakes on his new Trail 500 squealed loudly. He had used a chain lubricant spray near the rotors. Agent explained pad contamination and booked a pad replacement at the Baner service centre.',
      },
    ],
  },
]);

/** Flat list of passages (one per section) with their document metadata. */
export function allPassages() {
  return ACME_DOCUMENTS.flatMap((doc) =>
    doc.sections.map((s) => ({
      id: s.id,
      docId: doc.id,
      docTitle: doc.title,
      heading: s.heading,
      page: s.page,
      text: s.text,
      type: doc.type,
      department: doc.department,
      year: doc.year,
      access: doc.access,
    })),
  );
}

/** A whole document as Markdown-style text (headings + sections), used by the chunking lessons. */
export function documentAsText(docId) {
  const doc = ACME_DOCUMENTS.find((d) => d.id === docId);
  if (!doc) throw new Error(`Unknown document: ${docId}`);
  return [`# ${doc.title}`, ...doc.sections.map((s) => `## ${s.heading}\n${s.text}`)].join('\n\n');
}
