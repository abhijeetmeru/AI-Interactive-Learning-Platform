// A small set of Agent Skills for Acme's support assistant, as files in skill
// folders (path → text). Written by the course author in the Agent Skills
// format (agentskills.io specification); the content is fictional. Two folders
// are deliberately broken: one name breaks the naming rules, one SKILL.md has
// no description.

export const SKILL_FILES = Object.freeze({
  'warranty-check/SKILL.md': `---
name: warranty-check
description: Decides whether an Acme bike repair is covered by the warranty. Use when a customer reports a broken or faulty frame, motor or battery and asks if the repair is free or covered.
metadata:
  author: acme-support
  version: "1.2"
---
# Warranty check

## Steps
1. Find the order number in the message. Call get_order to read the purchase date.
2. Work out the months from the purchase date to the claim date.
3. Coverage: frame 60 months; motor and battery 24 months. Wear parts (tyres, chains, brake pads) and crash damage are never covered. See references/coverage.md for edge cases.
4. Answer in exactly three lines:
   Decision: covered | not covered | needs a person
   Reason: one sentence with the part, the months and the limit
   Next step: one sentence

## Never
- Promise a repair date or a refund.
- Decide crash-damage claims yourself: answer "needs a person".
`,
  'warranty-check/references/coverage.md': `# Coverage edge cases
- Replacement parts fitted under warranty are covered for the rest of the original period only.
- A bike bought second-hand is covered only with the original invoice.
- Water damage after riding in rain is covered if the bike was used as the manual describes.
`,
  'return-request/SKILL.md': `---
name: return-request
description: Starts a return or exchange for an Acme order. Use when a customer wants to send back a bike or an accessory, exchange a size, or asks about the returns window.
license: Proprietary
---
# Return request

1. Bikes: 14 days from delivery. Accessories: 30 days. Custom-built bikes only if faulty.
2. Ask for the order number if it is missing.
3. Tell the customer to start the return from the Orders page and print the prepaid label.
4. Bikes ridden more than 20 km cannot be refunded; offer a warranty service instead.
`,
  'incident-report/SKILL.md': `---
name: incident-report
description: Writes a security incident report in Acme's format. Use when someone reports phishing, a lost laptop or phone, or leaked customer data.
---
# Incident report

Fill in assets/template.md. Report to the security team within one hour.
Do not investigate on your own or delete evidence.
`,
  'incident-report/assets/template.md': `# Incident report
- What happened:
- When it was noticed:
- Systems or data involved:
- Who has been told:
`,
  'weekly-sales-report/SKILL.md': `---
name: weekly-sales-report
description: Builds the weekly sales PDF report for the Acme sales team from the orders export. Use when asked for the weekly sales report, sales numbers for a week, or a sales PDF.
compatibility: Needs a code tool that can run Node.js scripts
---
# Weekly sales report

1. Run scripts/make_report.js with the week number.
2. Check the totals line matches the export.
3. Attach the PDF it creates; do not paste the numbers into chat.
`,
  'weekly-sales-report/scripts/make_report.js': `// Reads orders-<week>.csv and writes sales-<week>.pdf (illustrative).
const week = process.argv[2];
console.log('Building report for week', week);
`,
  'Brand_Voice/SKILL.md': `---
name: Brand_Voice
description: Rewrites customer emails in Acme's friendly brand voice. Use when asked to polish or rephrase a reply.
---
# Brand voice
Short sentences. No jargon. Sign off as "The Acme team".
`,
  'notes/SKILL.md': `---
name: notes
---
Random notes about the support rota.
`,
});

/** Orders as the warranty skill sees them (purchase dates; fictional). */
export const SKILL_ORDERS = Object.freeze({
  'AC-10234': { id: 'AC-10234', customer: 'Asha Rao', item: 'Acme Trail 500', purchased: '2025-03-02' },
  'AC-09876': { id: 'AC-09876', customer: 'Vikram S.', item: 'Acme City 3', purchased: '2024-05-20' },
});

/** The example tasks for the skills demo (claim date fixed so the months never change). */
export const SKILL_TASKS = Object.freeze([
  { id: 'warranty', text: 'The motor on my Trail 500 has stopped working. Order AC-10234. Is the repair covered? (claim date 2026-12-15)' },
  { id: 'warranty-old', text: 'The battery of my City 3 is faulty and will not charge. Order AC-09876. Is it covered? (claim date 2026-12-15)' },
  { id: 'return', text: 'I want to return a helmet I bought last week. How do I send it back?' },
  { id: 'none', text: 'What are your opening hours on Sunday?' },
]);
