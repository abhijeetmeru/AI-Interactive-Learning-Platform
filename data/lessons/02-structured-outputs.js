// Lesson #11 — Structured Outputs.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateJson, parseAndValidate } from '../../engine/json-schema.js';
import { CONTACT_SCHEMA } from '../prompt-presets.js';

const MSG = 'Extract the contact details: Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.';
const ask = async (opts = {}) => {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }).chatSync({ messages: [{ role: 'user', content: MSG }], ...opts });
};
const SCHEMA_JS = `const CONTACT_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: ['string', 'null'] },
    email: { type: 'string', format: 'email' },
    phone: { type: ['string', 'null'] },
  },
  required: ['name', 'email', 'phone'],
  additionalProperties: false,
};`;

export default {
  id: 'structured-outputs',
  topic: 11,
  title: 'Structured Outputs',
  track: 'llm',
  level: 'beginner',
  module: 2,
  minutes: 30,
  summary: 'Get answers your code can read: JSON that matches a schema you define. Prompting for JSON helps, JSON mode guarantees valid JSON, and schema-constrained output guarantees the exact shape — but you still validate.',
  objectives: [
    'Describe a JSON Schema for an extraction task, including required and nullable fields.',
    'Compare prompt-only JSON, JSON mode and schema-constrained output.',
    'Explain constrained decoding in principle.',
    'Parse and validate model output safely, and handle failures.',
  ],
  prerequisites: ['few-shot-prompting', 'temperature-top-p'],
  related: ['tool-calling', 'output-validation', 'few-shot-prompting', 'hallucinations', 'tokenization'],
  keyTerms: [
    { term: 'JSON', definition: 'A text format for data — objects with keys and values, arrays, strings, numbers, true/false and null — that every programming language can parse.' },
    { term: 'JSON Schema', definition: 'A standard way to describe the shape JSON must have: which keys, their types, which are required, allowed values.' },
    { term: 'JSON mode', definition: 'An API option that makes the model return syntactically valid JSON, without guaranteeing which keys it contains.' },
    { term: 'constrained decoding', definition: 'Generating tokens while blocking, at every step, any token that would break a required format such as a JSON Schema.' },
    { term: 'nullable', definition: 'Allowed to be null — the honest value when the information isn’t in the input.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'A customer writes: "Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210." Your code needs to save the contact in a database.' },
      { type: 'p', text: 'A friendly sentence like "Sure! The customer’s name is Asha Rao…" is useless to code. You want exactly this:' },
      { type: 'code', lang: 'json', code: '{ "name": "Asha Rao", "email": "asha.rao@example.com", "phone": "98765 43210" }' },
      { type: 'p', text: '— and you want it **every time**, with the same keys, so your code can read it without guessing. That is what structured outputs are for.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Even with the strongest guarantees, the JSON can have the right shape and wrong content — a misspelled name, a phone number the model invented. Structure is guaranteed; truth isn’t.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[JSON]] is the format; a [[JSON Schema]] describes the exact shape you expect:' },
      { type: 'code', lang: 'javascript', code: SCHEMA_JS, notes: [{ line: 4, text: '`["string", "null"]` makes the name [[nullable]]: null when no name is given.' }, { line: 8, text: 'Every key must be present…' }, { line: 9, text: '…and no other keys are allowed.' }] },
      {
        type: 'table',
        head: ['Approach', 'What you get'],
        rows: [
          ['Ask in the prompt ("reply in JSON")', 'Usually JSON — sometimes with extra text, markdown fences or different keys'],
          ['[[JSON mode]]', 'Always valid JSON, but the keys can vary ("full_name" vs "name")'],
          ['Schema-constrained output ("structured outputs")', 'JSON that matches your schema exactly'],
          ['Tool / function calling', 'Arguments matching a schema you define for a tool ([Tool Calling](#/lesson/tool-calling))'],
        ],
      },
    ],
    whyNeeded: [
      { type: 'p', text: 'LLM output is text, and code is strict. One missing quote, a stray "Here is your JSON:" or a renamed key crashes the parser or silently stores nothing. At thousands of requests a day, a 1-in-200 formatting slip is several broken records every day.' },
      { type: 'p', text: 'Structured outputs turn "usually parseable" into "always the right shape", so the rest of your system can treat the model like any other function with a typed result.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The same extraction request is sent three ways: plain text, JSON mode, and a JSON schema (the one above). Which responses pass validation against the schema?',
        checkId: 'which-pass',
        options: [
          { text: 'All three — they all contain the same information', explain: 'Same information, different shapes: plain text is not JSON; JSON mode used its own key names.' },
          { text: 'JSON mode and JSON schema', explain: 'JSON mode returned valid JSON, but with keys "full_name", "e-mail" and "contact_number" — the schema requires "name", "email", "phone".' },
          { text: 'Only the JSON-schema response', correct: true, explain: 'Right. Only schema-constrained output guarantees the exact keys and types.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'How can a model that predicts tokens guarantee a shape? With [[constrained decoding]]. At every step the server checks which tokens could still lead to valid output, and blocks all others before sampling:' },
      {
        type: 'flow',
        steps: [
          { label: 'Start', detail: 'Only "{" is allowed.' },
          { label: 'Key', detail: 'Only the token(s) for "name", "email" or "phone" are allowed.' },
          { label: 'Value', detail: 'For email: a string; for name: a string or null.' },
          { label: 'End', detail: '"}" is allowed only once all required keys exist.' },
        ],
      },
      { type: 'p', text: 'It is the same sampling you know from [Temperature and Top-p](#/lesson/temperature-top-p), with the probability of every forbidden token set to zero. The model still chooses the content; the grammar only limits the shape.' },
      { type: 'callout', kind: 'note', title: 'Principle vs product', text: 'Providers implement this differently and support different subsets of JSON Schema (some don’t allow certain keywords, some require every property to be listed as required). Check your provider’s documentation for what "strict" mode supports.' },
      {
        type: 'list',
        items: [
          '**Validate anyway.** Not every provider or mode guarantees the schema, outputs can be cut off by max_tokens, and your schema may evolve. Parse in a try/catch and validate.',
          '**Use nullable fields.** If a field is required and can’t be null, the model must put *something* there — and may invent it. Let it say null.',
          '**Use enums** for categories ("bug" | "billing" | "question") instead of free text.',
          '**Keep schemas small and flat.** Deeply nested, huge schemas are harder for the model and slower to constrain.',
          '**Retry on failure:** if validation fails, send the errors back and ask for a corrected version — with a limit on attempts.',
        ],
      },
      {
        type: 'worked',
        title: 'Validating JSON-mode output against the schema',
        checkId: 'loose-errors',
        steps: [
          { text: 'JSON mode returned: { "full_name": …, "e-mail": …, "contact_number": … }' },
          { text: 'Missing required keys: name, email, phone', value: '3 errors' },
          { text: 'Unexpected keys: full_name, e-mail, contact_number', value: '3 errors' },
        ],
        result: '6 validation errors — valid JSON, wrong shape. Code reading data.name would get undefined.',
      },
    ],
    visual: [
      { type: 'p', text: 'Plain text, JSON mode and JSON schema side by side, each validated against the contact schema. Edit the message — remove the phone number and see what each mode does.' },
      { type: 'viz', id: 'prompts', options: { preset: 'structured' } },
    ],
    code: [
      { type: 'p', text: 'In the playground, `response_format: { type: "json_schema", schema }` asks for schema-constrained output, and `ai.parseAndValidate(text, schema)` parses and checks it.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'so-three-ways',
            title: 'Three ways to ask',
            description: 'Text, JSON mode and JSON schema — validated.',
            code: `${SCHEMA_JS}
const text = 'Extract the contact details: Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.';

const formats = {
  text: undefined,
  json_mode: { type: 'json_object' },
  json_schema: { type: 'json_schema', schema: CONTACT_SCHEMA },
};
for (const [name, response_format] of Object.entries(formats)) {
  const res = await ai.chat({ messages: [{ role: 'user', content: text }], temperature: 0, ...(response_format ? { response_format } : {}) });
  const check = ai.parseAndValidate(res.content, CONTACT_SCHEMA);
  console.log(name.padEnd(12), check.ok ? 'VALID  ' : 'INVALID', res.content.slice(0, 70));
  if (!check.ok) console.log('             ', check.errors[0]);
}
`,
          },
          {
            id: 'so-safe-parse',
            title: 'Parse safely, with a retry',
            description: 'Never trust model output blindly.',
            code: `${SCHEMA_JS}

async function extract(message, attempts = 2) {
  let request = { messages: [{ role: 'user', content: 'Extract the contact details: ' + message }], response_format: { type: 'json_schema', schema: CONTACT_SCHEMA }, temperature: 0 };
  for (let i = 1; i <= attempts; i++) {
    const res = await ai.chat(request);
    const check = ai.parseAndValidate(res.content, CONTACT_SCHEMA);
    if (check.ok) return check.value;
    console.log('attempt', i, 'failed:', check.errors[0]);
    request = { ...request, messages: [...request.messages, ai.toMessage(res), { role: 'user', content: 'Fix these problems: ' + check.errors.join('; ') }] };
  }
  throw new Error('Could not extract valid contact details');
}

console.log(await extract('I am Ravi Kumar, ravi.k@example.com. No phone, sorry!'));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the safe-parse pattern:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const res = await ai.chat({ messages, response_format: { type: 'json_schema', schema }, temperature: 0 });
const check = ai.parseAndValidate(res.content, schema);
if (!check.ok) throw new Error('Invalid output: ' + check.errors.join('; '));
saveContact(check.value);`,
        notes: [
          { line: 1, text: 'Ask for the schema, and use temperature 0: extraction wants the single most likely answer.' },
          { line: 2, text: 'JSON.parse inside a try/catch plus schema validation — returns { ok, value, errors }.' },
          { line: 3, text: 'Fail loudly (or retry) instead of storing a broken record.' },
          { line: 4, text: 'Only validated data reaches your database. You may still want business checks (e.g. is the email domain allowed?).' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Pros', 'Cons'],
        rows: [
          ['Prompt only', 'Works with any model', 'No guarantee; needs robust parsing and retries'],
          ['JSON mode', 'Always parseable', 'Keys and types can drift; still validate'],
          ['Schema-constrained', 'Exact shape every time', 'Provider-specific schema support; a bit slower on first use of a new schema'],
          ['Tool calling', 'Shape plus the "call this function" intent', 'Best when the output triggers an action ([Tool Calling](#/lesson/tool-calling))'],
        ],
      },
      { type: 'p', text: 'JSON also costs more tokens than plain text: quotes, braces and keys are tokens (the contact as JSON is 15 tokens vs 11 as "Name: …, email: …" — see [Tokenization](#/lesson/tokenization)). Usually worth it when code consumes the result.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Trusting the output without validation** — even with strict modes, check before acting ([Output Validation](#/lesson/output-validation)).',
          '**Required, non-nullable fields for information that may be missing** — the model fills the gap with invented data ([Hallucinations](#/lesson/hallucinations)).',
          '**A max_tokens that cuts the JSON off** — half an object doesn’t parse. Check finish_reason.',
          '**Asking for reasoning and JSON in one field** — give reasoning its own property if you need it.',
          '**Parsing with regexes or string slicing** instead of JSON.parse plus a schema.',
          '**Stripping markdown fences by hand** — use a JSON mode or schema instead of asking the model to "only output JSON".',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Describe the output with a JSON Schema: types, required keys, nullable fields, enums, no extra keys.',
          'Prompt-only JSON is unreliable; JSON mode guarantees syntax; schema-constrained output guarantees shape.',
          'Constrained decoding blocks tokens that would break the schema at every step — the content is still the model’s.',
          'Always parse and validate, handle failures (retry with errors), and remember: right shape ≠ right facts.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'so-which-valid',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which one is valid?',
      task: 'Which of these outputs is valid against the contact schema (name: string or null, email: email string, phone: string or null; all required; no other keys)?',
      expected: 'The only valid output.',
      options: [
        { text: '{"name": "Asha Rao", "email": "asha.rao@example.com"}', why: '"phone" is required — it must be present, even if null.' },
        { text: '{"name": null, "email": "ravi.k@example.com", "phone": null}', correct: true, why: 'All keys present; null is allowed for name and phone.' },
        { text: '{"name": "Asha", "email": "asha.rao@example.com", "phone": null, "city": "Pune"}', why: 'No extra keys are allowed ("city").' },
      ],
      verify: () =>
        ['{"name": "Asha Rao", "email": "asha.rao@example.com"}', '{"name": null, "email": "ravi.k@example.com", "phone": null}', '{"name": "Asha", "email": "asha.rao@example.com", "phone": null, "city": "Pune"}'].find(
          (t) => parseAndValidate(t, CONTACT_SCHEMA).ok,
        ),
      hints: ['Check required keys and extra keys.'],
      solution: { explanation: 'Only the second has exactly the required keys with allowed types.' },
    },
    {
      id: 'so-count-errors',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the validation errors',
      task: 'How many validation errors does `{"full_name": "Asha Rao", "e-mail": "asha.rao@example.com", "contact_number": "98765 43210"}` have against the contact schema? (Count each missing required key and each unexpected key once.)',
      expected: 'A whole number.',
      answer: 6,
      tolerance: 0,
      verify: () => validateJson({ full_name: 'Asha Rao', 'e-mail': 'asha.rao@example.com', contact_number: '98765 43210' }, CONTACT_SCHEMA).length,
      hints: ['How many required keys are missing?', 'How many keys are not in the schema?'],
      solution: { explanation: '3 missing (name, email, phone) + 3 unexpected (full_name, e-mail, contact_number) = **6**.' },
    },
    {
      id: 'so-nullable',
      type: 'design',
      difficulty: 'medium',
      title: 'What if the phone number is missing?',
      task: 'Many customers don’t give a phone number. The current schema says `phone: { type: "string" }` and makes it required. What happens, and what should you change?',
      expected: 'The risk and the fix.',
      options: [
        { text: 'Nothing — the model will leave phone empty', why: 'It must produce a string; an empty string or a made-up number are both likely.' },
        { text: 'The model may invent a phone number; make phone nullable (string or null) so "unknown" can be expressed', correct: true, why: 'Give the model an honest way to say the information isn’t there.' },
        { text: 'Remove phone from the schema entirely', why: 'Then you never capture it when customers do give it.' },
      ],
      hints: ['A required string must contain something.'],
      solution: { explanation: 'Required + non-nullable forces an answer. Nullable fields prevent invented values.' },
    },
    {
      id: 'so-truncated',
      type: 'predict',
      difficulty: 'medium',
      title: 'A tight token budget',
      task: 'The extraction request uses the JSON schema but sets `max_tokens: 10`. What do you get?',
      expected: 'What happens to the JSON.',
      options: [
        { text: 'Complete, valid JSON — the schema guarantees it', why: 'The schema constrains the shape, but max_tokens stops generation before the object is finished.' },
        { text: 'An error from the API', why: 'The request succeeds; it just stops early (finish_reason "length").' },
        { text: 'Cut-off JSON that fails to parse', correct: true, why: 'Generation stops mid-object. Check finish_reason and allow enough tokens.' },
      ],
      verify: async () => {
        const r = await ask({ response_format: { type: 'json_schema', schema: CONTACT_SCHEMA }, max_tokens: 10 });
        return !parseAndValidate(r.content, CONTACT_SCHEMA).ok && r.finish_reason === 'length' ? 'Cut-off JSON that fails to parse' : 'no';
      },
      hints: ['What does max_tokens do, whatever the format?'],
      solution: { explanation: 'Generation stops at 10 tokens — the object is incomplete and JSON.parse fails.' },
    },
    {
      id: 'so-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write a safe extractor',
      task: 'Write `extractContact(message)` that calls ai.chat with the contact schema as a json_schema response format (temperature 0), validates the result with ai.parseAndValidate, and returns the parsed object — or throws an Error if it is invalid.',
      expected: 'extractContact("Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.") returns the three fields.',
      starter: `${SCHEMA_JS}

async function extractContact(message) {
  // your code here
}

console.log(await extractContact('Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.'));
`,
      checkCode: `if (typeof extractContact !== 'function') ai.check('defines extractContact()', false, 'Define async function extractContact(message).');
else {
  let out;
  try { out = await extractContact('Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.'); } catch (e) { out = e.message; }
  ai.checkEqual('extracts all fields', out, { name: 'Asha Rao', email: 'asha.rao@example.com', phone: '98765 43210' });
  let out2;
  try { out2 = await extractContact('I am Ravi Kumar, ravi.k@example.com.'); } catch (e) { out2 = e.message; }
  ai.checkEqual('missing phone becomes null', out2, { name: 'Ravi Kumar', email: 'ravi.k@example.com', phone: null });
}`,
      hints: ['Send "Extract the contact details: " + message as the user message.', 'response_format: { type: "json_schema", schema: CONTACT_SCHEMA }', 'const check = ai.parseAndValidate(res.content, CONTACT_SCHEMA); if (!check.ok) throw …; return check.value;'],
      solution: {
        explanation: 'Ask for the schema, validate, and only return validated data.',
        code: `${SCHEMA_JS}

async function extractContact(message) {
  const res = await ai.chat({
    messages: [{ role: 'user', content: 'Extract the contact details: ' + message }],
    response_format: { type: 'json_schema', schema: CONTACT_SCHEMA },
    temperature: 0,
  });
  const check = ai.parseAndValidate(res.content, CONTACT_SCHEMA);
  if (!check.ok) throw new Error('Invalid output: ' + check.errors.join('; '));
  return check.value;
}

console.log(await extractContact('Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.'));
`,
      },
    },
    {
      id: 'so-fix-mode',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the name is always undefined',
      task: 'This code stores `undefined` as every customer’s name and email. The JSON parses fine. Fix it so `getContact` returns the right name and email.',
      expected: 'getContact(message).name === "Asha Rao" and .email === "asha.rao@example.com".',
      starter: `${SCHEMA_JS}

async function getContact(message) {
  const res = await ai.chat({
    messages: [{ role: 'user', content: 'Extract the contact details as JSON: ' + message }],
    response_format: { type: 'json_object' },
  });
  const data = JSON.parse(res.content);
  return { name: data.name, email: data.email };
}

console.log(await getContact('Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.'));
`,
      checkCode: `if (typeof getContact !== 'function') ai.check('defines getContact()', false, 'Keep the function name.');
else {
  const c = await getContact('Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.');
  ai.checkEqual('name', c?.name, 'Asha Rao');
  ai.checkEqual('email', c?.email, 'asha.rao@example.com');
}`,
      hints: ['Log res.content — which keys does JSON mode use?', 'Ask for the schema instead of plain JSON mode.'],
      solution: {
        explanation: 'JSON mode only guarantees valid JSON; it chose keys like "full_name" and "e-mail". Requesting the schema guarantees the keys your code reads (and validating would have caught the problem).',
        code: `${SCHEMA_JS}

async function getContact(message) {
  const res = await ai.chat({
    messages: [{ role: 'user', content: 'Extract the contact details: ' + message }],
    response_format: { type: 'json_schema', schema: CONTACT_SCHEMA },
    temperature: 0,
  });
  const check = ai.parseAndValidate(res.content, CONTACT_SCHEMA);
  if (!check.ok) throw new Error(check.errors.join('; '));
  return { name: check.value.name, email: check.value.email };
}

console.log(await getContact('Hi, my name is Asha Rao, email asha.rao@example.com, call me at 98765 43210.'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does JSON mode guarantee?',
      options: [
        { text: 'Valid JSON syntax, not specific keys', correct: true, explain: 'Keys and types can still vary — use a schema for the shape.' },
        { text: 'That the JSON matches your schema', explain: 'That is schema-constrained output.' },
        { text: 'That the values are correct', explain: 'No format guarantees truth.' },
      ],
    },
    {
      question: 'What is constrained decoding?',
      options: [
        { text: 'Blocking, at each step, tokens that would break the required format', correct: true, explain: 'Forbidden tokens get zero probability before sampling.' },
        { text: 'Fixing the JSON after generation with a parser', explain: 'That is post-processing; constrained decoding prevents the errors.' },
        { text: 'Retraining the model on JSON', explain: 'It works at generation time, without retraining.' },
      ],
    },
    {
      question: 'Why make fields nullable when the information might be missing?',
      options: [
        { text: 'So the model can say "unknown" instead of inventing a value', correct: true, explain: 'A required non-null field forces some answer.' },
        { text: 'Nullable fields use fewer tokens', explain: 'Token savings aren’t the point.' },
        { text: 'Providers require it', explain: 'It is a design choice for honest outputs.' },
      ],
    },
    {
      question: 'Schema-constrained output arrives. What should your code still do?',
      options: [
        { text: 'Nothing — it is guaranteed', explain: 'Truncation, provider differences and schema changes still happen.' },
        { text: 'Parse and validate it (and check finish_reason) before using it', correct: true, explain: 'Cheap insurance before writing to a database or acting.' },
        { text: 'Convert it to plain text', explain: 'The point is to use it as structured data.' },
      ],
    },
  ],

  checks: [
    {
      id: 'which-pass',
      compute: async () => {
        const text = await ask();
        const jsonMode = await ask({ response_format: { type: 'json_object' } });
        const schema = await ask({ response_format: { type: 'json_schema', schema: CONTACT_SCHEMA } });
        return [text, jsonMode, schema].map((r) => parseAndValidate(r.content, CONTACT_SCHEMA).ok);
      },
      expected: [false, false, true],
    },
    {
      id: 'loose-errors',
      compute: async () => {
        const r = await ask({ response_format: { type: 'json_object' } });
        const errs = parseAndValidate(r.content, CONTACT_SCHEMA).errors;
        return [errs.filter((e) => e.includes('missing')).length, errs.filter((e) => e.includes('unexpected')).length, Object.keys(JSON.parse(r.content)).join(',')];
      },
      expected: [3, 3, 'full_name,e-mail,contact_number'],
    },
    {
      id: 'json-vs-text-tokens',
      compute: async () => {
        const tk = await loadRealTokenizer();
        return [tk.count('{"name": "Asha", "email": "asha@example.com"}'), tk.count('Name: Asha, email: asha@example.com')];
      },
      expected: [15, 11],
    },
  ],
};
