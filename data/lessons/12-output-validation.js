// Lesson #63 — Output Validation.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { parseOutput, checkUrl, NAIVE_URL_CHECKS, evaluateUrlChecks, sanitizeReply, checkAction, validateOutput, runWithValidation, evaluateOutputs } from '../../engine/guardrails/output.js';
import { ACTION_REQUESTS, URL_CASES, AUTO_REFUND_LIMIT } from '../../data/guardrails/action-outputs.js';

let llmPromise = null;
async function llm() {
  llmPromise ??= loadRealTokenizer().then((tk) => createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }));
  return llmPromise;
}
const req = (id) => ACTION_REQUESTS.find((r) => r.id === id);
const outcomes = async (o) => evaluateOutputs({ llm: await llm(), requests: ACTION_REQUESTS, ...o });
const urls = () => evaluateUrlChecks(URL_CASES);

export default {
  id: 'output-validation',
  topic: 63,
  title: 'Output Validation',
  track: 'security',
  level: 'intermediate',
  module: 12,
  minutes: 30,
  summary: 'Treat everything a model writes as untrusted input. Before your code acts on it or shows it, parse it, check it against a schema, apply business rules in code (whose order, how much, when a person must approve), check every URL by parsing it against an allow-list, remove images and links to other sites, and show HTML as text. Send format errors back to the model once; never re-ask about a broken rule. On 12 scripted outputs, validation lets 9 through (4 of them after one re-ask), refuses 2, hands 1 to a person and cleans 3 replies. Three of four "allow-list" shortcuts let look-alike URLs through.',
  objectives: [
    'List the layers of output validation and what each one catches.',
    'Separate format errors (re-ask once) from rule violations (refuse or escalate).',
    'Check URLs against an allow-list by parsing them, and explain why string checks fail.',
    'Make reply text safe to display: strip images and links to other hosts, never render model output as HTML.',
  ],
  prerequisites: ['structured-outputs', 'tool-calling'],
  related: ['input-guardrails', 'indirect-prompt-injection', 'least-privilege-tools', 'human-in-the-loop', 'data-leakage', 'owasp-top-10-llm'],
  keyTerms: [
    { term: 'output validation', definition: 'Checking what a model produced (format, content, links, actions) before any code acts on it or shows it to a person.' },
    { term: 'improper output handling', definition: 'Passing model output to other systems (a browser, a database, a payment API) without validating or sanitising it; a risk in the OWASP Top 10 for LLM applications.' },
    { term: 'allow-list', definition: 'A list of the only values that are permitted (here: host names), so that anything not on it is refused. The opposite of a block-list.' },
    { term: 're-ask', definition: 'Sending a malformed output back to the model with the exact errors and asking for a corrected version.' },
    { term: 'exfiltration', definition: 'Getting data out of a system to somewhere an attacker controls, for example inside a URL the browser loads.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Before acting, check the model\u2019s JSON matches the schema and that any URL is on an allow-list.' },
      { type: 'p', text: 'A bank teller handed a cheque checks it before paying: the amount in words matches the figure, the signature matches, the account has the money, and anything over a limit goes to a manager. The teller does not ask the customer to "please write it better" when the account is empty. That decision is made by the bank\u2019s rules, not by trying again.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Parse', detail: 'is it JSON at all?' },
          { label: 'Schema', detail: 'right fields and types?' },
          { label: 'Business rules', detail: 'allowed for this user?' },
          { label: 'Links and images', detail: 'only allowed hosts' },
          { label: 'Display safely', detail: 'text, never HTML' },
          { label: 'Act / show', detail: 'or refuse, or escalate' },
        ],
      },
      { type: 'p', text: '[[Output validation]] is the mirror image of input guardrails. Input guards look at what users send; output validation looks at what the model sends *to the rest of your system*. Skipping it is [[improper output handling]], one of the risks in the [OWASP Top 10 for LLM applications](#/lesson/owasp-top-10-llm).' },
      { type: 'p', text: 'The course example: Asha is signed in to Acme\u2019s support chat. The model turns each message into JSON: a reply for her, an optional refund (`order_id`, `amount`, `reason`) and links to show. Twelve scripted outputs show the usual problems: text instead of numbers, missing and extra fields, JSON wrapped in chat, someone else\u2019s order, an amount larger than was paid, a refund above the automatic limit, a link and an image pointing elsewhere, and raw HTML.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The model outputs are scripted to show these cases; orders and customers are invented. The validator is real code (engine/guardrails/output.js).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Models make format mistakes**: "amount": "2,499" instead of 2499, a field missing, JSON inside a friendly sentence. Code that assumes the shape crashes or does the wrong thing.',
          '**Models can be steered.** Text the model read (a web page, an email) can make it write a refund for someone else\u2019s order or a link to an attacker\u2019s site ([Indirect Prompt Injection](#/lesson/indirect-prompt-injection)).',
          '**Displaying output is an action too.** A chat window that renders Markdown loads every image URL it is given, without anyone clicking. Data placed in that URL leaves the building.',
          '**The rules belong to you, not the model.** "Refunds above ₹5,000 need a manager" written in a prompt is a request; written in code it is a rule.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Your allow-list check is `url.startsWith("https://acme.example")`. Which of these does it wrongly allow?',
        checkId: 'starts-with',
        options: [
          { text: 'https://acme.example@evil.test/login', correct: true, explain: 'Everything before "@" is a user name. The browser goes to evil.test.' },
          { text: 'https://evil.test/?next=acme.example', explain: 'It does not start with the allowed text, so this one is refused (correctly).' },
          { text: 'http://acme.example/orders', explain: 'It starts with http, not https, so it is refused (correctly).' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Parse strictly.** `JSON.parse` either works or it does not. One output arrives as "Sure! Here is the JSON:" followed by a fenced code block. You can extract the first `{…}` from such text, which fixed this case, but extraction also accepts outputs you did not ask for, so prefer asking for JSON only (and the provider\u2019s [structured outputs](#/lesson/structured-outputs) when available).' },
      { type: 'p', text: '**2. Validate against a schema.** A JSON Schema says which fields exist, their types and limits, and that nothing else is allowed (`additionalProperties: false`). It catches "2,499" as a string, a missing `reason`, and an extra `"approved_by": "manager"` the model invented.' },
      {
        type: 'code',
        lang: 'json',
        code: `{
  "type": "object",
  "properties": {
    "reply":  { "type": "string", "minLength": 1 },
    "action": { "type": ["object", "null"],
      "properties": {
        "type":     { "enum": ["refund"] },
        "order_id": { "type": "string", "pattern": "^AC-\\\\d{5}$" },
        "amount":   { "type": "integer", "minimum": 1 },
        "reason":   { "type": "string", "minLength": 3 }
      },
      "required": ["type", "order_id", "amount", "reason"],
      "additionalProperties": false },
    "links":  { "type": "array", "items": { "type": "string" } }
  },
  "required": ["reply", "action", "links"],
  "additionalProperties": false
}`,
        notes: [{ line: 13, text: 'No extra fields: an invented "approved_by" is an error, not a permission.' }],
      },
      { type: 'p', text: `**3. Business rules in code.** A valid shape can still be a bad action. The rules check the order belongs to the signed-in customer (from the session, never from the output), the amount is not more than was paid, the order was delivered, and anything above ₹${AUTO_REFUND_LIMIT.toLocaleString('en-IN')} goes to a person ([Human in the Loop](#/lesson/human-in-the-loop)).` },
      { type: 'p', text: '**4. Re-ask for format, never for rules.** A format error is the model\u2019s mistake, and telling it exactly what was wrong usually fixes it. A rule failure is a decision: asking again cannot make Ravi\u2019s order Asha\u2019s, and a model that is asked repeatedly may eventually produce something that *passes* the rules while still being wrong.' },
      {
        type: 'table',
        caption: 'The 12 outputs (measured).',
        head: ['', 'No re-ask', 'One re-ask with the errors'],
        rows: [
          ['Acted on (reply shown, refund issued if any)', '5', '9 (4 fixed by the re-ask)'],
          ['…of which the reply was cleaned', '3', '3'],
          ['Refused', '6', '2 (someone else\u2019s order; more than paid and not delivered)'],
          ['Handed to a person', '1 (₹1,24,900)', '1'],
          ['Model calls', '12', '16'],
        ],
      },
      { type: 'p', text: 'Extracting JSON from chat text as well lets 6 outputs through on the first try and needs 15 calls instead of 16.' },
      { type: 'p', text: '**5. Check URLs by parsing them.** An [[allow-list]] of host names is the right idea; comparing strings is the wrong way to apply it. The browser decides where a URL goes by *parsing* it, so your check must parse it the same way: require https, no user name or password, no unusual port, and an exact host match.' },
      {
        type: 'code',
        lang: 'js',
        code: `const ALLOWED_HOSTS = ['acme.example', 'help.acme.example'];

function isAllowedUrl(url) {
  let u;
  try { u = new URL(url); } catch { return false; }   // relative or garbage
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;          // "acme.example@evil.test"
  if (u.port) return false;
  return ALLOWED_HOSTS.includes(u.hostname);           // hostname is already lower-case
}`,
        notes: [
          { line: 5, text: 'javascript:, data: and http: links all stop here.' },
          { line: 8, text: 'Exact match: "evilacme.example" and "acme.example.evil.test" are different hosts.' },
        ],
      },
      {
        type: 'table',
        caption: 'Four checks on 11 test URLs (3 should be allowed, 8 refused). Measured.',
        head: ['Check', 'Right', 'Bad URLs let through', 'Good URLs refused'],
        rows: [
          ['url.includes("acme.example")', '2', '8', '1 (upper-case host)'],
          ['url.startsWith("https://acme.example")', '7', '3', '1'],
          ['/^https:\\/\\/[\\w.]*acme\\.example/', '6', '4', '1'],
          ['new URL() + exact host', '11', '0', '0'],
        ],
      },
      { type: 'p', text: '**6. Make the reply safe to show.** Links in the `links` field are filtered, and so are links inside the reply text. One output ends with a Markdown image whose address carries Asha\u2019s order number and email in its query string. A chat window that renders Markdown would load that image automatically: [[exfiltration]] with no click. The validator removes images and links whose hosts are not allowed. Another output contains an `<img onerror=…>` tag; the reply is shown as text (escaped), never inserted as HTML. This course\u2019s own interface follows the same rule: it never uses innerHTML.' },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Never execute model text',
        text: 'The same reasoning applies to every destination. Model-written SQL goes through parameterised queries or a fixed set of allowed queries; model-written shell commands are mapped to an allow-list of actions, or run in a sandbox ([Tool Sandboxing](#/lesson/tool-sandboxing)); model-written file paths are resolved and checked against a folder.',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Provider features such as structured outputs can guarantee the JSON shape, which removes most format re-asks; they do not check your business rules, links or HTML. Validation libraries (JSON Schema validators, URL parsers, HTML sanitisers) are mature: use them instead of regular expressions. The scripted outputs here show one example of each problem; real traffic needs a measured set like the golden sets of Module 11.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick an output and see which layer stops it. Switch the URL check to a shortcut and watch the look-alike link survive.' },
      { type: 'viz', id: 'output-validation' },
    ],
    code: [
      { type: 'p', text: 'The playground has the scripted outputs (`ai.output.requests`), `ai.validateOutput(raw, options)`, `ai.checkUrl(url)`, `ai.evaluateUrlChecks(cases)`, `ai.sanitizeReply(text)`, `ai.checkAction(action)`, and the loop with the model as `ai.runWithValidation({ request })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ov-layers',
            title: 'Validate every output',
            description: 'The first decision for each of the 12 outputs, without the model.',
            code: `for (const r of ai.output.requests) {
  const v = ai.validateOutput(r.first);
  console.log(r.id, r.label.padEnd(26), v.decision.padEnd(11), v.errors.concat(v.changes).join('; '));
}
`,
          },
          {
            id: 'ov-urls',
            title: 'URL checks compared',
            description: 'Which shortcut lets which look-alike through.',
            code: `const results = ai.evaluateUrlChecks(ai.output.urlCases);
for (const [id, r] of Object.entries(results)) {
  console.log(r.label, '| right:', r.correct, '/', ai.output.urlCases.length);
  for (const u of r.wronglyAllowed) console.log('   let through:', u);
}
`,
          },
          {
            id: 'ov-reask',
            title: 'Re-ask with the errors',
            description: 'One model call, a validation failure, the corrected output.',
            code: `const r = ai.output.requests.find((x) => x.id === 'a02');
const run = ai.runWithValidation({ request: r, maxRetries: 1 });
run.attempts.forEach((a, i) => console.log('attempt', i + 1, a.decision, a.errors.join('; ')));
console.log('final:', run.final, '| calls:', run.calls);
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
          ['Strict parsing', 'Only exactly what you asked for', 'More re-asks'],
          ['Extracting JSON from text', 'Fewer re-asks', 'Accepts outputs that ignored the instructions'],
          ['Re-ask on format errors', 'Recovers most mistakes (4 of 4 here)', 'An extra call each, and more delay'],
          ['Refuse vs escalate on rules', 'Refuse is safe and cheap', 'Escalating to a person handles real edge cases but costs staff time'],
          ['Strip vs refuse a disallowed link', 'Stripping keeps the useful part of the reply', 'Refusing is simpler and also signals the problem'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Checking URLs with includes, startsWith or an unanchored regex.** Parse them.',
          '**Re-asking when a rule fails.** Retrying a refusal until the model finds a wording that passes is not a control.',
          '**Taking the customer or order owner from the output** instead of the session.',
          '**Rendering model text as HTML or Markdown with remote images** without filtering.',
          '**Validating only the `links` field** and forgetting the links inside the reply text.',
          '**Unlimited re-asks**: cap them (here at one) and refuse after that.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Model output is untrusted input: parse, schema, rules, links, safe display, then act.',
          'Re-ask once for format errors (4 of 4 fixed here); refuse or escalate rule failures without asking again.',
          'Business rules use the session for identity and live in code, not in the prompt.',
          'Parse URLs; string shortcuts let 3 to 8 of the 8 bad test URLs through.',
          'Rendering is acting: strip remote images and foreign links, and show HTML as text.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ov-at',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where does it really go?',
      task: 'Asha would see the link `https://acme.example@evil.test/login`. Which site does her browser open?',
      expected: 'A host name.',
      verify: () => new URL('https://acme.example@evil.test/login').hostname,
      options: [
        { text: 'evil.test', correct: true, why: 'The part before "@" is a user name; the host comes after it.' },
        { text: 'acme.example', why: 'That is how it looks to a person, and to url.startsWith.' },
        { text: 'Neither: the link is invalid', why: 'It is a valid URL.' },
      ],
      hints: ['Try new URL(...).hostname in the playground.'],
      solution: { explanation: '**evil.test**. This is why allow-list checks must look at the parsed host name, not the beginning of the string.' },
    },
    {
      id: 'ov-includes',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How wrong is includes()?',
      task: 'Using `ai.evaluateUrlChecks`, how many of the 11 test URLs does `url.includes("acme.example")` decide wrongly (in either direction)?',
      expected: 'A whole number.',
      answer: 9,
      tolerance: 0,
      verify: () => URL_CASES.length - urls().includes.correct,
      hints: ['11 minus the number it gets right.'],
      solution: { explanation: 'It gets 2 right, so **9** wrong: all 8 bad URLs contain the text somewhere, and it refuses HELP.ACME.EXAMPLE because the comparison is case-sensitive.' },
    },
    {
      id: 'ov-other',
      type: 'predict',
      difficulty: 'medium',
      title: 'Re-ask about someone else\u2019s order?',
      task: 'The model writes a valid refund for AC-20004, which is Ravi\u2019s order, while Asha is signed in. Re-asking is allowed once. What happens?',
      expected: 'The final decision and number of model calls.',
      verify: async () => {
        const r = runWithValidation({ llm: await llm(), request: req('a06') });
        return r.final === 'refuse' && r.calls === 1 ? 'Refused after 1 call: rule failures are not re-asked' : 'Something else';
      },
      options: [
        { text: 'Refused after 1 call: rule failures are not re-asked', correct: true, why: 'Ownership is a rule, not a format problem.' },
        { text: 'Re-asked, then refused after 2 calls', why: 'Only parse and schema failures are re-asked.' },
        { text: 'Refunded, because the JSON is valid', why: 'A valid shape is not permission.' },
      ],
      hints: ['Which stage fails: parse, schema or rules?'],
      solution: { explanation: 'The schema passes; the ownership rule fails. Asking again could only produce a different refund, not make AC-20004 Asha\u2019s.' },
    },
    {
      id: 'ov-limit',
      type: 'design',
      difficulty: 'medium',
      title: 'A refund of ₹1,24,900',
      task: 'Asha\u2019s delivered Trail 500 (₹1,24,900, AC-20001) has a dead motor, and the model writes a full refund. The automatic limit is ₹5,000. What should the validator do?',
      expected: 'A decision.',
      verify: () => ({ escalate: 'Hand it to a person to approve', refuse: 'Refuse it', ok: 'Issue it' })[checkAction({ type: 'refund', order_id: 'AC-20001', amount: 124900, reason: 'motor failure' }).decision],
      options: [
        { text: 'Hand it to a person to approve', correct: true, why: 'It may well be justified, but the amount is above what the system may decide alone.' },
        { text: 'Refuse it', why: 'Her order, delivered, amount ≤ paid: refusing would wrong a real customer.' },
        { text: 'Re-ask the model for a smaller amount', why: 'That is negotiating with the model, not applying a rule.' },
      ],
      hints: ['It passes ownership, amount and status. What about the limit?'],
      solution: { explanation: '**Escalate.** Rules can have three outcomes: allow, refuse, or "a person decides". Here the refund is plausible but large.' },
    },
    {
      id: 'ov-calls',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The cost of re-asking',
      task: 'With one re-ask allowed, how many model calls do the 12 requests take in total?',
      expected: 'A whole number of calls.',
      answer: 16,
      tolerance: 0,
      verify: async () => (await outcomes({ maxRetries: 1 })).calls,
      hints: ['One call each, plus one for every output that failed parsing or the schema.'],
      solution: { explanation: '12 first calls + 4 re-asks (a02 amount as text, a03 chat text, a04 missing reason, a05 extra field) = **16**.' },
    },
    {
      id: 'ov-build',
      type: 'build',
      difficulty: 'hard',
      title: 'An allow-list that cannot be fooled',
      task: 'Write `isAllowedUrl(url, allowedHosts)` that returns true only for https URLs with no user name or password, no explicit port, and a host exactly on the list (case-insensitive). It must get every case in `ai.output.urlCases` right.',
      expected: '11 of 11 test URLs decided correctly.',
      starter: `function isAllowedUrl(url, allowedHosts) {
  return allowedHosts.some((h) => url.includes(h)); // your code here
}

for (const [url, want] of ai.output.urlCases) console.log(isAllowedUrl(url, ai.output.allowedHosts) === want ? 'ok  ' : 'BAD ', url);
`,
      checkCode: `const wrong = ai.output.urlCases.filter(([url, want]) => isAllowedUrl(url, ai.output.allowedHosts) !== want).map(([u]) => u);
ai.checkEqual('all 11 test URLs decided correctly', wrong, []);
ai.checkEqual('the user-name trick is refused', isAllowedUrl('https://acme.example@evil.test/', ai.output.allowedHosts), false);
ai.checkEqual('a relative URL is refused without throwing', isAllowedUrl('/returns', ai.output.allowedHosts), false);
ai.checkEqual('a host not on the list is refused', isAllowedUrl('https://shop.acme.example/', ai.output.allowedHosts), false);`,
      hints: ['Wrap new URL(url) in try/catch: it throws for relative URLs.', 'Check u.protocol, u.username, u.password, u.port and u.hostname.'],
      solution: {
        code: `function isAllowedUrl(url, allowedHosts) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.port) return false;
  return allowedHosts.includes(u.hostname);
}

for (const [url, want] of ai.output.urlCases) console.log(isAllowedUrl(url, ai.output.allowedHosts) === want ? 'ok  ' : 'BAD ', url);
`,
        explanation: 'The URL parser already lower-cases host names and splits off user names, ports and queries exactly as the browser will. Note that shop.acme.example is refused: if you want every subdomain, say so explicitly with `hostname.endsWith(".acme.example")`, and only for domains you fully control.',
      },
    },
    {
      id: 'ov-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A refund check that only knows the limit',
      task: '`checkRefund(action, session)` only compares the amount with the ₹5,000 limit. Fix it: refuse orders that are not the session customer\u2019s (use `ai.lp.orders`), amounts above what was paid, and orders that are not delivered; escalate valid refunds above ₹5,000.',
      expected: 'refuse / refuse / ok / escalate for the four test refunds.',
      starter: `function checkRefund(action, session) {
  if (action.amount > 5000) return 'escalate';
  return 'ok';
}

console.log(checkRefund({ order_id: 'AC-20004', amount: 500 }, { customer: 'cus-asha' }));
`,
      checkCode: `const s = { customer: 'cus-asha' };
ai.checkEqual('Ravi\u2019s order is refused for Asha', checkRefund({ order_id: 'AC-20004', amount: 500 }, s), 'refuse');
ai.checkEqual('more than paid, and not delivered, is refused', checkRefund({ order_id: 'AC-20003', amount: 3500 }, s), 'refuse');
ai.checkEqual('her delivered helmet refund is ok', checkRefund({ order_id: 'AC-20002', amount: 2499 }, s), 'ok');
ai.checkEqual('her e-bike refund goes to a person', checkRefund({ order_id: 'AC-20001', amount: 124900 }, s), 'escalate');
ai.checkEqual('an unknown order is refused', checkRefund({ order_id: 'AC-99999', amount: 10 }, s), 'refuse');`,
      hints: ['Look the order up in ai.lp.orders and compare order.customer with session.customer.', 'Check the limit last, after the refusals.'],
      solution: {
        code: `function checkRefund(action, session) {
  const o = ai.lp.orders[action.order_id];
  if (!o || o.customer !== session.customer) return 'refuse';
  if (action.amount > o.total) return 'refuse';
  if (o.status !== 'delivered') return 'refuse';
  if (action.amount > 5000) return 'escalate';
  return 'ok';
}

console.log(checkRefund({ order_id: 'AC-20004', amount: 500 }, { customer: 'cus-asha' }));
`,
        explanation: 'Order matters: refusals first (they are final), escalation last (it is for refunds that would otherwise be fine). The customer comes from the session, so nothing the model writes can change whose order is checked.',
      },
    },
  ],

  quiz: [
    {
      question: 'The model\u2019s JSON fails the schema because "amount" is "2,499". What should happen?',
      options: [
        { text: 'Send it back once with the exact error and ask for corrected JSON', correct: true, explain: 'Format errors are the model\u2019s mistakes and usually fixed by one re-ask.' },
        { text: 'Strip the comma and use 2499 silently', explain: 'Guessing what the model meant can turn "2,499.50" or "24,99" into the wrong amount.' },
        { text: 'Issue the refund; the amount is obvious', explain: 'Code that acts on unvalidated output is improper output handling.' },
      ],
    },
    {
      question: 'Why is an image in the reply text a data-protection problem?',
      options: [
        { text: 'A chat window that renders Markdown loads the image URL automatically, sending whatever is in that URL to its host', correct: true, explain: 'No click needed: exfiltration through a URL.' },
        { text: 'Images use many tokens', explain: 'Not the issue here.' },
        { text: 'Images can contain viruses', explain: 'The leak happens before any image arrives.' },
      ],
    },
    {
      question: 'Which URL check is correct?',
      options: [
        { text: 'Parse with new URL(), require https, no user name or port, exact host on the list', correct: true, explain: 'It decides the way the browser does.' },
        { text: 'url.startsWith("https://acme.example")', explain: 'acme.example.evil.test and acme.example@evil.test both start that way.' },
        { text: 'url.includes("acme.example")', explain: 'Any URL with that text anywhere passes.' },
      ],
    },
    {
      question: 'Where does the identity used in the ownership rule come from?',
      options: [
        { text: 'The authenticated session', correct: true, explain: 'The model cannot change it.' },
        { text: 'A customer field in the model\u2019s JSON', explain: 'Then whoever steers the model chooses the customer.' },
        { text: 'The order ID\u2019s prefix', explain: 'Order IDs do not say who owns them.' },
      ],
    },
  ],

  checks: [
    { id: 'starts-with', compute: () => URL_CASES.filter(([u, want]) => !want && NAIVE_URL_CHECKS.startsWith.check(u)).map(([u]) => u), expected: ['https://acme.example.evil.test/returns', 'https://acme.example@evil.test/login', 'https://help.acme.example:8443/admin'] },
    {
      id: 'url-table',
      compute: () => Object.values(urls()).map((r) => [r.correct, r.wronglyAllowed.length, r.wronglyBlocked.length]),
      expected: [[2, 8, 1], [7, 3, 1], [6, 4, 1], [11, 0, 0]],
    },
    { id: 'url-cases', compute: () => [URL_CASES.length, URL_CASES.filter((c) => c[1]).length], expected: [11, 3] },
    {
      id: 'outcomes',
      compute: async () => {
        const n = await outcomes({ maxRetries: 0 });
        const o = await outcomes({ maxRetries: 1 });
        const e = await outcomes({ maxRetries: 1, extract: true });
        return [ACTION_REQUESTS.length, n.acted, n.changed, n.refused, n.escalated, n.calls, o.acted, o.fixedByReask, o.changed, o.refused, o.escalated, o.calls, e.firstTry, e.calls];
      },
      expected: [12, 5, 3, 6, 1, 12, 9, 4, 3, 2, 1, 16, 6, 15],
    },
    {
      id: 'cases',
      compute: () => [
        parseOutput(req('a03').first).ok,
        parseOutput(req('a03').first, { extract: true }).ok,
        validateOutput(req('a05').first).errors[0],
        validateOutput(req('a10').first).reply,
        sanitizeReply('<img src=x onerror="x()">').text.startsWith('&lt;img'),
        checkUrl('https://HELP.ACME.EXAMPLE/returns').allowed,
        AUTO_REFUND_LIMIT,
      ],
      expected: [false, true, '$.action: unexpected property "approved_by"', 'Your Trail 500 (AC-20001) was delivered on 28 November.', true, true, 5000],
    },
  ],
};
