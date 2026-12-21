// Lesson #64 — PII Redaction.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { luhnValid, verhoeffValid, verhoeffDigit, detectPii, maskValue, redactPii, restorePii, evaluatePii, tracePiiPipeline, PII_SYSTEM } from '../../engine/guardrails/pii.js';
import { PII_TEXTS } from '../../data/guardrails/pii-texts.js';

let llmPromise = null;
async function llm() {
  llmPromise ??= loadRealTokenizer().then((tk) => createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }));
  return llmPromise;
}
const EXAMPLE = 'Hi, this is Asha Rao. Call me at 98765 43210 about order AC-20003.';
const ev = (o) => evaluatePii(PII_TEXTS, o);
const pipe = async (mode) => tracePiiPipeline({ llm: await llm(), text: EXAMPLE, mode, system: PII_SYSTEM }).result;

export default {
  id: 'pii-redaction',
  topic: 64,
  title: 'PII Redaction',
  track: 'security',
  level: 'intermediate',
  module: 12,
  minutes: 30,
  summary: 'PII (personally identifiable information) is data that identifies a person: names, phone numbers, emails, ID numbers, card numbers, addresses. Redaction finds it and replaces it before text is logged, sent to a model provider or stored. Patterns find well-formed numbers, check digits (Luhn for cards, Verhoeff for Aadhaar) remove false alarms, and a name finder adds names. On 18 support messages with 20 marked items, patterns hide 12 with 2 false alarms, check digits keep 12 with none, and a simulated name finder lifts it to 16 of 20 with 1 false alarm. Numbered placeholders let your code put real values back for the same customer.',
  objectives: [
    'Name the places personal data should be redacted: logs, third-party model calls, memory, vector indexes, analytics.',
    'Detect common Indian identifiers with patterns, and confirm numbers with check digits.',
    'Choose between type placeholders, numbered placeholders that can be restored, and partial masks.',
    'Measure a detector\u2019s misses and false alarms on hand-marked text, and say what it cannot find.',
  ],
  prerequisites: ['input-guardrails'],
  related: ['data-leakage', 'audit-logging', 'secrets-management', 'long-term-memory', 'vector-databases', 'golden-datasets'],
  keyTerms: [
    { term: 'PII', definition: 'Personally identifiable information: any data that identifies a person directly (name, phone, ID number) or together with other data (address, date of birth).' },
    { term: 'redaction', definition: 'Replacing sensitive data in text with a placeholder or mask before the text is stored, logged or sent on.' },
    { term: 'check digit', definition: 'A digit computed from the other digits of a number, so that typos (and random digit strings) fail a quick test.' },
    { term: 'pseudonymisation', definition: 'Replacing a value with a placeholder that a separately kept table (the vault) can turn back into the value.' },
    { term: 'recall', definition: 'The share of real items the detector found. Here: marked personal data that ended up fully hidden.' },
  ],
  checked: [
    { subject: 'Luhn algorithm (ISO/IEC 7812-1)', version: 'Wikipedia article', date: '2026-12-21', source: 'https://en.wikipedia.org/wiki/Luhn_algorithm' },
    { subject: 'Verhoeff algorithm, used by Aadhaar numbers', version: 'Wikipedia article', date: '2026-12-21', source: 'https://en.wikipedia.org/wiki/Verhoeff_algorithm' },
    { subject: 'Aadhaar number format (12 digits, first not 0 or 1, check digit)', version: 'Microsoft Purview sensitive information type definition, last updated 2024-08-19', date: '2026-12-21', source: 'https://learn.microsoft.com/en-us/purview/sit-defn-india-unique-identification-number' },
    { subject: 'PAN structure', version: 'Income Tax Department page "How PAN is formed"', date: '2026-12-21', source: 'https://www.incometaxindia.gov.in/w/how-pan-is-formed-and-how-it-gets-its-unique-identity-' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: '"Call me at 98765 43210" becomes "Call me at [PHONE]" before it is logged or sent to a model.' },
      { type: 'p', text: 'When a hospital shares records for research, someone blacks out the names and phone numbers first. The research still works; the people stay unknown. Redaction does the same for every message your assistant handles.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Detect', detail: 'patterns, check digits, names' },
          { label: 'Replace', detail: '`[PHONE_1]`, `[PHONE]` or `******3210`' },
          { label: 'Model, log, memory', detail: 'see placeholders only' },
          { label: 'Restore', detail: 'only where your code needs it' },
        ],
      },
      { type: 'p', text: '[[PII]] is personal data that identifies someone. [[Redaction]] finds it in text and replaces it. In an AI support system the same message travels to many places: the model provider, your logs, the conversation memory, maybe a vector index or an analytics dashboard. Each copy is a copy someone could lose, read or be ordered to hand over. Redaction means most of those copies hold no personal data at all.' },
      { type: 'p', text: 'This lesson measures detectors on **18 support messages** in which the course author marked **20 items** of personal data by hand: names, phone numbers, emails, UPI IDs, card numbers, Aadhaar-format numbers, a PAN and an address. Two messages contain numbers that look personal but are not: a 12-digit courier tracking number and a 16-digit payment reference.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'People, numbers and addresses are invented. Card numbers are the public test numbers; the Aadhaar-format numbers were made up with a valid check digit. The name finder is a simulated stand-in for a trained model.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Logs live long and travel far.** They are copied to monitoring tools, read by engineers and kept for months. A phone number in a log is a phone number in all of those places ([Audit Logging](#/lesson/audit-logging)).',
          '**Model providers are another company.** Whatever their data policy, the safest data to send them is data they cannot link to a person.',
          '**Memory and indexes resurface data.** A phone number saved to long-term memory or embedded in a vector index can come back in someone else\u2019s answer ([Data Leakage](#/lesson/data-leakage)).',
          '**The law expects it.** Privacy laws such as India\u2019s Digital Personal Data Protection Act, 2023 require organisations to protect personal data and limit what they collect and keep. This lesson is about technique, not legal advice: check what applies to you.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: '"The courier tracking number is 7741 2093 5518 and it has not moved since Monday." A pattern for Aadhaar numbers (12 digits, the first not 0 or 1) matches it. What happens once the check digit is tested too?',
        checkId: 'tracking',
        options: [
          { text: 'It is left alone: the last digit fails the Verhoeff check', correct: true, explain: 'Random 12-digit numbers pass a one-digit check only about 1 time in 10.' },
          { text: 'It is still redacted as an Aadhaar number', explain: 'That is the patterns-only result, a false alarm that would make the message useless to support.' },
          { text: 'It is redacted as a phone number', explain: 'Phone numbers here are 10 digits starting with 6 to 9.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Patterns for well-formed identifiers.** Many identifiers have a fixed shape. The course uses six patterns:' },
      {
        type: 'table',
        caption: 'Detectors in engine/guardrails/pii.js.',
        head: ['Type', 'Pattern (in words)', 'Example'],
        rows: [
          ['Phone (India mobile)', '10 digits starting 6–9, optional +91 or 0, optional space or hyphen', '98765 43210'],
          ['Email', 'name@domain.tld', 'asha.rao@example.com'],
          ['UPI ID', 'handle@bank, with no dot after the @', 'asha.rao@okaxis'],
          ['Card', '13–19 digits, spaces or hyphens allowed', '4111 1111 1111 1111'],
          ['Aadhaar', '12 digits, first not 0 or 1, optional spaces', '2345 6789 0124'],
          ['PAN', '5 letters, 4 digits, 1 letter; 4th letter is the holder type (P = individual, C = company…)', 'AKRPR4821M'],
        ],
      },
      { type: 'p', text: 'Order IDs like AC-20003 and amounts like 1,24,900 match none of them, which matters: support needs the order number.' },
      { type: 'p', text: '**2. [[Check digit|Check digits]] remove false alarms.** Card numbers end with a Luhn check digit (ISO/IEC 7812-1) and Aadhaar numbers with a Verhoeff check digit. A random digit string passes such a check only about one time in ten, so testing it turns "looks like a card number" into "very probably a card number".' },
      {
        type: 'worked',
        title: 'Luhn check of 4111 1111 1111 1111',
        checkId: 'luhn',
        steps: [
          { text: 'From the right, double every second digit; subtract 9 from any result over 9', value: '1,2,1,2,…,1,8' },
          { text: 'Add all 16 digits', value: '8 × 1 + 7 × 2 + 8 = 30' },
          { text: '30 is divisible by 10', value: 'valid' },
        ],
        result: 'The 16-digit payment reference 1234 5678 9012 3456 fails the same test, so it is not redacted.',
      },
      { type: 'p', text: 'Verhoeff is stronger (it catches every swap of two neighbouring digits, which Luhn misses for 09 and 90) but needs three small lookup tables. The Wikipedia example: for 236 the check digit is 3, so 2363 is valid. PAN has a check letter too, but its algorithm is not published, so the detector only checks the shape.' },
      { type: 'p', text: '**3. Names need a model.** Names have no shape. The simulated name finder knows a list of 20 names, the way a trained recogniser "knows" names it has seen in training. It finds Asha Rao, Ravi, Kabir Shah and Meena Iyer, misses Tenzin Dorjee (not in its list) and flags "Sunny weather today" as a name.' },
      {
        type: 'table',
        caption: '20 marked items in 18 messages (measured). An item counts as hidden only if every character of it was redacted.',
        head: ['Detectors', 'Hidden', 'False alarms', 'Still missed'],
        rows: [
          ['Patterns only', '12 of 20', '2 (tracking number, payment reference)', '5 names, landline, spelled-out email, address'],
          ['Patterns + check digits', '12 of 20', '0', 'the same 8'],
          ['Patterns + check digits + name finder', '16 of 20 ([[recall]] 80%)', '1 ("Sunny")', 'Tenzin Dorjee, landline, spelled-out email, address'],
        ],
      },
      { type: 'p', text: 'The four misses are the honest lesson. "020 2567 8901" is a landline, which the mobile pattern does not cover. "asha dot rao at example dot com" is an email written to dodge filters. "Flat 4B, Lotus Residency, Baner Road, Pune 411045" is an address, which no simple pattern finds. And no list of names is ever complete.' },
      { type: 'p', text: '**4. Three ways to replace.**' },
      {
        type: 'table',
        caption: 'The same message, three replacements (measured with the Mock LLM).',
        head: ['Mode', 'The model and the log see', 'The customer receives'],
        rows: [
          ['Type placeholder', 'Hi, this is [NAME]. Call me at [PHONE] about order AC-20003.', '"… call you on [PHONE] …": cannot be restored'],
          ['Numbered placeholder + vault', 'Hi, this is [NAME_1]. Call me at [PHONE_1] about order AC-20003.', '"Thanks, Asha Rao: a colleague will call you on 98765 43210 about AC-20003."'],
          ['Partial mask', 'Call me at `******3210`', 'the mask: enough to recognise, not enough to call'],
        ],
      },
      { type: 'p', text: 'Numbered placeholders are a form of [[pseudonymisation]]: the same value always gets the same placeholder ([PHONE_1] every time 98765 43210 appears), and your code keeps a vault mapping placeholders back to values. The model can still reason ("call the number they gave") without ever seeing it, and your code restores the values only in the reply to the same customer.' },
      {
        type: 'code',
        lang: 'js',
        code: `const { text: safe, vault } = redactPii(message, { mode: 'numbered' });
const reply = await llm.chat([{ role: 'user', content: safe }]);   // placeholders only
log.write({ user: session.user, message: safe, reply: reply.content });
send(session.user, restorePii(reply.content, vault));             // real values, same customer only`,
        notes: [
          { line: 1, text: 'The vault stays in your server\u2019s memory for this request; it is never logged or sent.' },
          { line: 4, text: 'Restore only for the person the data belongs to.' },
        ],
      },
      { type: 'p', text: '**5. Redact where copies are made, not where data is needed.** A courier needs the delivery address, so the order system keeps it; the *prompt* does not need it, and neither do the logs. Redact on the way into the model, logs, memory, vector indexes and analytics. Tools that genuinely need a value can look it up by placeholder or by order ID on your side.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Production systems combine many more patterns (with country-specific formats), check digits, keyword context ("Aadhaar", "PAN"), and trained named-entity recognisers for names and addresses; several open-source and cloud services do this. They still miss things, so measure on your own traffic, and pair redaction with collecting less in the first place. Redaction of free text is never perfect: treat redacted logs as still sensitive, just much less so.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a message and follow its personal data: highlighted ⚠ where real values appear, ✓ where placeholders stand in for them.' },
      { type: 'viz', id: 'pii-redaction' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.detectPii(text, { checksums, names })`, `ai.redactPii(text, { mode })`, `ai.restorePii(text, vault)`, `ai.luhnValid`, `ai.verhoeffValid`, the marked messages (`ai.pii.texts`), `ai.evaluatePii(texts, options)` and the whole pipeline as `ai.runPiiPipeline({ text, mode })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'pii-modes',
            title: 'Three redaction modes',
            description: 'Detect once, replace three ways, restore one.',
            code: `const text = 'Hi, this is Asha Rao. Call me at 98765 43210 or email asha.rao@example.com.';
console.log(ai.detectPii(text, { names: true }).map((s) => s.type + ': ' + s.value));
for (const mode of ['type', 'numbered', 'mask']) console.log(mode.padEnd(9), ai.redactPii(text, { mode, names: true }).text);
const r = ai.redactPii(text, { mode: 'numbered', names: true });
console.log('restored:', ai.restorePii(r.text, r.vault));
`,
          },
          {
            id: 'pii-measure',
            title: 'Measure the detectors',
            description: 'Hidden items and false alarms on the 18 marked messages.',
            code: `for (const opts of [{ checksums: false }, { checksums: true }, { checksums: true, names: true }]) {
  const e = ai.evaluatePii(ai.pii.texts, opts);
  console.log(JSON.stringify(opts), '| hidden', e.hidden + '/' + e.gold, '| false alarms', e.falseAlarms);
}
const e = ai.evaluatePii(ai.pii.texts, { checksums: true, names: true });
for (const r of e.rows) for (const m of r.missed) console.log('missed', m.type, JSON.stringify(m.value));
`,
          },
          {
            id: 'pii-pipeline',
            title: 'The model never sees the number',
            description: 'One model call with numbered placeholders.',
            code: `const r = ai.runPiiPipeline({ text: 'Call me at 98765 43210 about AC-20003 please.', mode: 'numbered' });
console.log('model saw: ', r.redacted);
console.log('model said:', r.reply);
console.log('log keeps: ', r.logged);
console.log('customer:  ', r.delivered);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Gain', 'Cost'],
        rows: [
          ['Patterns only', 'Fast, explainable', 'False alarms on look-alike numbers; no names or addresses'],
          ['+ check digits', 'False alarms gone for cards and Aadhaar', 'Only for identifiers that have them'],
          ['+ entity recogniser', 'Names (and with better models, addresses)', 'Slower; its own misses and false alarms'],
          ['Type placeholders', 'Nothing to keep or protect', 'Replies that need the value break'],
          ['Numbered + vault', 'Model can refer to values; replies restored', 'The vault is sensitive and must stay server-side'],
          ['Partial mask', 'People can recognise their own number', 'Leaks the last digits; not restorable'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Redacting the prompt but not the logs** (or the reverse). List every place a message is copied.',
          '**Trusting a detector you have not measured.** Mark a sample of real messages by hand and count misses.',
          '**Restoring placeholders into someone else\u2019s reply** or into the log.',
          '**Restoring in the wrong order**: with bracket-less placeholders, replacing PHONE_1 before PHONE_10 corrupts the second one.',
          '**Redacting what the task needs**, such as order numbers, so support cannot help.',
          '**Assuming redaction makes data anonymous.** Context ("the customer in Baner who bought a Trail 500 on 28 November") can still identify someone.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Redact before the model provider, logs, memory, indexes and analytics see the text.',
          'Patterns find well-formed identifiers; check digits remove false alarms (2 → 0 here).',
          'Names and addresses need a trained recogniser; even then 4 of 20 items were missed.',
          'Numbered placeholders plus a server-side vault let the model work without the values and the customer still get them.',
          'Measure on hand-marked messages, and treat redacted data as still sensitive.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'pr-phone',
      type: 'predict',
      difficulty: 'easy',
      title: 'Redact a message',
      task: 'With type placeholders, what does "Call me at 98765 43210 about AC-20003." become?',
      expected: 'The redacted text.',
      verify: () => redactPii('Call me at 98765 43210 about AC-20003.').text,
      options: [
        { text: 'Call me at [PHONE] about AC-20003.', correct: true, why: 'The phone is replaced; the order ID is kept because support needs it.' },
        { text: 'Call me at [PHONE] about [ID].', why: 'Order IDs are not personal data on their own and match no detector.' },
        { text: 'Call me at `******3210` about AC-20003.', why: 'That is the partial-mask mode.' },
      ],
      hints: ['Which detectors does "AC-20003" match?'],
      solution: { explanation: 'Only the phone matches. Keeping the order ID lets the assistant still look the order up.' },
    },
    {
      id: 'pr-recall',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Recall of the full detector',
      task: 'With patterns, check digits and the name finder, 16 of the 20 marked items are fully hidden. What is the recall, as a fraction between 0 and 1?',
      expected: 'A number between 0 and 1.',
      answer: 0.8,
      tolerance: 0.001,
      verify: () => ev({ checksums: true, names: true }).recall,
      hints: ['Recall = hidden / marked.'],
      solution: { explanation: '16 / 20 = **0.8**. The 4 misses are a name not in the list, a landline, a spelled-out email and an address.' },
    },
    {
      id: 'pr-luhn',
      type: 'predict',
      difficulty: 'medium',
      title: 'Card or not?',
      task: 'With check digits on, is "5555 5555 5555 4444" redacted as a card number, and is "1234 5678 9012 3456"?',
      expected: 'Which of the two is redacted.',
      verify: () => {
        const a = detectPii('5555 5555 5555 4444').length > 0;
        const b = detectPii('1234 5678 9012 3456').length > 0;
        return a && !b ? 'Only 5555 5555 5555 4444' : a && b ? 'Both' : b ? 'Only 1234 5678 9012 3456' : 'Neither';
      },
      options: [
        { text: 'Only 5555 5555 5555 4444', correct: true, why: 'It passes the Luhn check; the other fails it.' },
        { text: 'Both', why: 'That is what the 16-digit pattern alone would do.' },
        { text: 'Neither', why: '5555 5555 5555 4444 is a well-known test card number and passes Luhn.' },
      ],
      hints: ['Try ai.luhnValid on each.'],
      solution: { explanation: 'Luhn turns "16 digits" into "16 digits whose last digit fits the others". The payment reference does not, so support can still read it.' },
    },
    {
      id: 'pr-mode',
      type: 'design',
      difficulty: 'medium',
      title: 'Which replacement?',
      task: 'A customer writes "Please call me on 98765 43210 tomorrow." The assistant should answer "A colleague will call you on 98765 43210 tomorrow." The provider must not receive the number. Which mode fits?',
      expected: 'A redaction mode.',
      verify: async () => ((await pipe('numbered')).delivered.includes('98765 43210') && !(await pipe('numbered')).redacted.includes('98765') ? 'Numbered placeholders with a vault, restored in the reply' : 'Something else'),
      options: [
        { text: 'Numbered placeholders with a vault, restored in the reply', correct: true, why: 'The model sees [PHONE_1]; your code puts the number back for this customer.' },
        { text: 'Type placeholders', why: 'The reply would say "[PHONE]".' },
        { text: 'No redaction, but tell the model not to repeat it', why: 'The provider still receives it.' },
      ],
      hints: ['Which mode can be reversed?'],
      solution: { explanation: '**Numbered placeholders.** The vault never leaves your server, so the provider and the logs only ever see [PHONE_1].' },
    },
    {
      id: 'pr-verhoeff',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A Verhoeff check digit',
      task: 'What Verhoeff check digit completes the 11 digits 2345 6789 012 into a valid 12-digit Aadhaar-format number? Use `ai.verhoeffDigit`.',
      expected: 'One digit.',
      answer: 4,
      tolerance: 0,
      verify: () => verhoeffDigit('23456789012'),
      hints: ['ai.verhoeffDigit("23456789012")'],
      solution: { explanation: 'The digit is **4**, giving 2345 6789 0124, the number used in the course data. Changing any one digit, or swapping any two neighbours, makes `ai.verhoeffValid` return false.' },
    },
    {
      id: 'pr-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Placeholders you can restore',
      task: 'Write `redact(text)` that replaces emails and Indian mobile numbers with numbered placeholders ([EMAIL_1], [PHONE_1]…; the same value always gets the same placeholder) and returns `{ text, vault }`, and `restore(text, vault)`. Use these patterns: email `/[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+/g`, phone `/(?:\\+91[ -]?)?[6-9]\\d{4}[ -]?\\d{5}/g`.',
      expected: 'Redacted text has no raw values, repeats share a placeholder, restore gives back the original.',
      starter: `function redact(text) {
  const vault = {};
  // your code here
  return { text, vault };
}
function restore(text, vault) {
  return text;
}

const r = redact('Call 98765 43210 or 98765 43210, or mail asha.rao@example.com');
console.log(r.text, r.vault);
`,
      checkCode: `const original = 'Call 98765 43210 or 98765 43210, or mail asha.rao@example.com';
const r = redact(original);
ai.check('no raw phone number left', !r.text.includes('98765'), r.text);
ai.check('no raw email left', !r.text.includes('asha.rao@example.com'), r.text);
ai.checkEqual('repeats share one placeholder', r.text, 'Call [PHONE_1] or [PHONE_1], or mail [EMAIL_1]');
ai.check('the vault maps placeholders to values', r.vault['[PHONE_1]'] === '98765 43210' && r.vault['[EMAIL_1]'] === 'asha.rao@example.com' && Object.keys(r.vault).length === 2, JSON.stringify(r.vault));
ai.checkEqual('restore gives back the original', restore(r.text, r.vault), original);
const two = redact('9123456789 then 98765 43210');
ai.checkEqual('different phones get different numbers', two.text, '[PHONE_1] then [PHONE_2]');`,
      hints: ['Keep a map from value to placeholder; count existing placeholders of the same type to number a new one.', 'Run the email pattern first, then the phone pattern, each with text.replace(pattern, (value) => ...).'],
      solution: {
        code: `function redact(text) {
  const vault = {};
  const byValue = {};
  const swap = (type) => (value) => {
    if (!byValue[value]) {
      const n = Object.keys(vault).filter((k) => k.startsWith('[' + type + '_')).length + 1;
      byValue[value] = '[' + type + '_' + n + ']';
      vault[byValue[value]] = value;
    }
    return byValue[value];
  };
  const out = text
    .replace(/[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+/g, swap('EMAIL'))
    .replace(/(?:\\+91[ -]?)?[6-9]\\d{4}[ -]?\\d{5}/g, swap('PHONE'));
  return { text: out, vault };
}
function restore(text, vault) {
  let out = text;
  for (const key of Object.keys(vault).sort((a, b) => b.length - a.length)) out = out.split(key).join(vault[key]);
  return out;
}

const r = redact('Call 98765 43210 or 98765 43210, or mail asha.rao@example.com');
console.log(r.text, r.vault);
`,
        explanation: 'The value-to-placeholder map keeps repeats consistent, so the model can tell "the same number twice" from "two numbers". Restoring longest keys first stays safe even for placeholder formats where one key is the start of another.',
      },
    },
    {
      id: 'pr-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The tenth phone number',
      task: 'A teammate\u2019s redactor writes placeholders without brackets: PHONE_1, PHONE_2, … `restore` replaces them in the order they were created, so with ten or more phones PHONE_1 is replaced inside PHONE_10, producing "90000000010". Fix `restore`.',
      expected: 'Every placeholder restored to exactly its own value.',
      starter: `function restore(text, vault) {
  let out = text;
  for (const key of Object.keys(vault)) out = out.split(key).join(vault[key]);
  return out;
}

const vault = {};
for (let i = 1; i <= 10; i++) vault['PHONE_' + i] = '9' + String(i).padStart(9, '0');
console.log(restore('first PHONE_1, last PHONE_10', vault));
`,
      checkCode: `const vault = {};
for (let i = 1; i <= 10; i++) vault['PHONE_' + i] = '9' + String(i).padStart(9, '0');
ai.checkEqual('PHONE_10 is restored to its own value', restore('last PHONE_10', vault), 'last 9000000010');
ai.checkEqual('PHONE_1 still works', restore('first PHONE_1', vault), 'first 9000000001');
ai.checkEqual('both in one text', restore('PHONE_1 and PHONE_10', vault), '9000000001 and 9000000010');`,
      hints: ['Which key is replaced first, PHONE_1 or PHONE_10? What does "PHONE_10" look like after PHONE_1 is replaced?', 'Sort the keys so that longer placeholders are replaced first.'],
      solution: {
        code: `function restore(text, vault) {
  let out = text;
  for (const key of Object.keys(vault).sort((a, b) => b.length - a.length)) out = out.split(key).join(vault[key]);
  return out;
}

const vault = {};
for (let i = 1; i <= 10; i++) vault['PHONE_' + i] = '9' + String(i).padStart(9, '0');
console.log(restore('first PHONE_1, last PHONE_10', vault));
`,
        explanation: 'PHONE_1 is a prefix of PHONE_10, so replacing it first turns "PHONE_10" into "9000000001" followed by "0". Replacing longer keys first fixes it; brackets ([PHONE_1]) avoid the prefix problem altogether, which is one reason to use them.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why test check digits after a pattern matches?',
      options: [
        { text: 'To drop look-alike numbers (tracking numbers, references) that happen to have the right length', correct: true, explain: 'Here false alarms fell from 2 to 0.' },
        { text: 'To find numbers the pattern missed', explain: 'A check can only reject candidates, never add them.' },
        { text: 'To prove the number belongs to a real person', explain: 'It only shows the digits are self-consistent.' },
      ],
    },
    {
      question: 'Where should a support assistant redact personal data?',
      options: [
        { text: 'Before the model provider, the logs, memory, vector indexes and analytics', correct: true, explain: 'Every place a copy of the message goes.' },
        { text: 'Only in the reply to the customer', explain: 'The customer is the one person allowed to see their own data.' },
        { text: 'Only in the logs', explain: 'The model provider and memory would still hold it.' },
      ],
    },
    {
      question: 'What makes numbered placeholders restorable?',
      options: [
        { text: 'A vault, kept on your server, that maps each placeholder back to its value', correct: true, explain: 'The vault itself is sensitive and is never logged or sent.' },
        { text: 'The model remembers the original values', explain: 'The model never saw them.' },
        { text: 'The placeholder contains the value encrypted', explain: 'Not in this scheme.' },
      ],
    },
    {
      question: 'Which item did every detector here miss?',
      options: [
        { text: 'The street address', correct: true, explain: 'Addresses have no fixed shape; they need a trained recogniser, and even then are hard.' },
        { text: 'The card numbers', explain: 'Both cards were found.' },
        { text: 'The PAN', explain: 'Its fixed shape makes it easy to match.' },
      ],
    },
  ],

  checks: [
    { id: 'tracking', compute: () => [detectPii('7741 2093 5518', { checksums: false }).length, detectPii('7741 2093 5518').length, verhoeffValid('774120935518')], expected: [1, 0, false] },
    { id: 'luhn', compute: () => [luhnValid('4111 1111 1111 1111'), luhnValid('1234 5678 9012 3456'), luhnValid('17893729974')], expected: [true, false, true] },
    { id: 'verhoeff', compute: () => [verhoeffDigit('236'), verhoeffValid('2363'), verhoeffValid('2345 6789 0124')], expected: [3, true, true] },
    { id: 'data', compute: () => [PII_TEXTS.length, ev({}).gold], expected: [18, 20] },
    {
      id: 'detectors',
      compute: () => {
        const a = ev({ checksums: false });
        const b = ev({ checksums: true });
        const c = ev({ checksums: true, names: true });
        return [a.hidden, a.falseAlarms, b.hidden, b.falseAlarms, c.hidden, c.falseAlarms, c.recall, c.rows.flatMap((r) => r.missed.map((m) => m.value))];
      },
      expected: [12, 2, 12, 0, 16, 1, 0.8, ['Flat 4B, Lotus Residency, Baner Road, Pune 411045', 'asha dot rao at example dot com', 'Tenzin Dorjee', '020 2567 8901']],
    },
    {
      id: 'modes',
      compute: async () => {
        const t = await pipe('type');
        const n = await pipe('numbered');
        const stars = '*'.repeat(6);
        return [t.redacted, n.redacted, n.delivered, redactPii(EXAMPLE, { mode: 'mask', names: true }).text === `Hi, this is [NAME]. Call me at ${stars}3210 about order AC-20003.`, maskValue('PHONE', '98765 43210') === `${stars}3210`];
      },
      expected: ['Hi, this is [NAME]. Call me at [PHONE] about order AC-20003.', 'Hi, this is [NAME_1]. Call me at [PHONE_1] about order AC-20003.', 'Thanks, Asha Rao: a colleague will call you on 98765 43210 about AC-20003.', true, true],
    },
    { id: 'restore', compute: () => { const r = redactPii(EXAMPLE, { mode: 'numbered', names: true }); return restorePii(r.text, r.vault) === EXAMPLE; }, expected: true },
  ],
};
