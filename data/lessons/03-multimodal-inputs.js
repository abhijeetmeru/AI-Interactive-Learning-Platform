// Lesson #15 — Multimodal Inputs.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { imageTokens, billTotals, SAMPLE_BILL } from '../../engine/multimodal.js';

const ask = async (content, opts = {}) => {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }).chatSync({ messages: [{ role: 'user', content }], ...opts });
};
const IMG = { type: 'image', image_id: SAMPLE_BILL.id, width: SAMPLE_BILL.width, height: SAMPLE_BILL.height };
const Q = "What's the total including tax?";

export default {
  id: 'multimodal-inputs',
  topic: 15,
  title: 'Multimodal Inputs',
  track: 'llm',
  level: 'beginner',
  module: 3,
  minutes: 25,
  summary: 'Many models accept images (and some audio, video or PDFs) alongside text. An image is cut into tiles and turned into image tokens the model reads like words — often the most expensive part of the request.',
  objectives: [
    'Send an image and a question in one request (content parts).',
    'Explain how images become tokens, and why size affects cost and readability.',
    'Use the "extract, then compute in code" pattern for numbers in images.',
    'Recognise privacy and reliability risks of image inputs.',
  ],
  prerequisites: ['tokenization', 'token-pricing'],
  related: ['tokenization', 'token-pricing', 'structured-outputs', 'pii-redaction', 'document-parsing', 'hallucinations'],
  keyTerms: [
    { term: 'multimodal', definition: 'Able to take more than one kind of input — for example text and images — in the same request.' },
    { term: 'content parts', definition: 'A message whose content is a list of pieces, such as an image part and a text part.' },
    { term: 'vision encoder', definition: 'The part of a multimodal model that turns image patches into vectors the language model can read.' },
    { term: 'image tokens', definition: 'The vectors an image becomes inside the model; billed and counted against the context window like text tokens.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'You snap a photo of a restaurant bill and ask: **"What’s the total including tax?"** The model reads the line items off the photo, adds them up with the tax, and answers: ₹693.' },
      { type: 'p', text: 'One request, two kinds of input — a picture and a question. That is a [[multimodal]] request.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The course’s Mock LLM cannot see pictures; it "reads" this one known bill from stored data. Real vision models read real photos — and can misread blurry digits or add up wrongly.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Instead of a plain string, the user message holds a list of [[content parts]]:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `{ role: 'user', content: [
  { type: 'image', image_id: 'acme-cafe-bill', width: 1200, height: 2200 },
  { type: 'text', text: "What's the total including tax?" },
] }`,
        caption: 'The playground’s format. Real APIs differ in field names and send the image as a URL or base64 data.',
      },
      { type: 'p', text: 'Inside the model, a [[vision encoder]] turns the image into [[image tokens]] — vectors placed in the sequence next to the text tokens. From then on the language model attends over both, exactly as in [Self-Attention](#/lesson/self-attention).' },
      { type: 'p', text: 'Many providers also accept PDFs (read as page images and/or extracted text), and some accept audio or video. The principle is the same: everything becomes tokens.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Real-world information often isn’t text: photos of receipts and damaged parts, screenshots of error messages, scanned forms, charts in reports, product photos. Acme’s support team gets photos of bent wheels and error screens every day. A multimodal model can read them directly instead of asking customers to type everything out.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The bill photo (1200 × 2200 px) is sent with the 6-token question. Using the course’s illustrative formula, roughly how do the image tokens compare with the question tokens?',
        checkId: 'image-vs-text',
        options: [
          { text: 'About the same — a picture is "one item"', explain: 'An image becomes many tokens, depending on its size.' },
          { text: 'The image is about 400 times larger', correct: true, explain: 'Right: 2,450 image tokens vs 6 text tokens. Images usually dominate the cost of a multimodal request.' },
          { text: 'Images are free; only text is billed', explain: 'Image tokens are billed and fill the context window.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Providers each publish how they count image tokens. A typical shape, here with made-up round numbers:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Resize', detail: 'Scale down so the longest side is at most 2,000 px.' },
          { label: '2. Tile', detail: 'Cut into 500 × 500 px tiles.' },
          { label: '3. Count', detail: '200 tokens per tile + 50 base tokens.' },
        ],
      },
      { type: 'label', kind: 'illustrative' },
      {
        type: 'worked',
        title: 'Image tokens for the bill',
        checkId: 'bill-tokens',
        steps: [
          { text: 'Photo: 1200 × 2200 px → scale to fit 2,000 px', value: '1091 × 2000' },
          { text: 'Tiles: ⌈1091/500⌉ × ⌈2000/500⌉', value: '3 × 4 = 12' },
          { text: 'Tokens: 12 × 200 + 50', value: '2,450' },
          { text: 'A 400 × 300 thumbnail instead', value: '1 tile = 250 tokens — but too small to read' },
        ],
        result: 'Bigger images cost more up to the size limit; tiny images are cheap and unreadable. Send the smallest image in which the text is still clear.',
      },
      { type: 'p', text: '**Reading is not the same as calculating.** Vision models are good at reading text in images but can still misread a digit or make an arithmetic slip. For anything that matters, ask for the line items as structured data and do the arithmetic in code:' },
      {
        type: 'flow',
        steps: [
          { label: 'Extract', detail: 'Ask for { subtotal, tax, total } with a JSON schema.' },
          { label: 'Check', detail: 'In code: does subtotal + tax equal total?' },
          { label: 'Act', detail: 'Use the numbers, or ask for a clearer photo / a human.' },
        ],
      },
      {
        type: 'worked',
        title: 'The bill, checked in code',
        checkId: 'bill-math',
        steps: [
          { text: 'Items: 120 + 180 + 220 + 140', value: '₹660' },
          { text: 'GST 5% of 660', value: '₹33' },
          { text: 'Total', value: '₹693' },
        ],
        result: 'The model’s answer matches the arithmetic — and your code proved it rather than trusting it.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through a multimodal request. Change the photo’s width and height to see tiles and tokens change — and make it tiny to see what happens to the answer.' },
      { type: 'viz', id: 'vision' },
    ],
    code: [
      { type: 'p', text: 'Send content parts with `ai.chat`, compare token costs, and use the extract-then-check pattern.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'mm-ask',
            title: 'A photo and a question',
            description: 'Image tokens dominate the input.',
            code: `const bill = { type: 'image', image_id: 'acme-cafe-bill', width: 1200, height: 2200 };
const res = await ai.chat({ messages: [{ role: 'user', content: [bill, { type: 'text', text: "What's the total including tax?" }] }] });
console.log(res.content);
console.log('input tokens:', res.usage.input_tokens, '— the question alone is', ai.countTokens("What's the total including tax?"), 'tokens');

const small = await ai.chat({ messages: [{ role: 'user', content: [{ ...bill, width: 400, height: 300 }, { type: 'text', text: 'Total?' }] }] });
console.log('thumbnail:', small.content, '(', small.usage.input_tokens, 'input tokens )');
`,
          },
          {
            id: 'mm-extract-check',
            title: 'Extract, then check in code',
            description: 'Ask for numbers as JSON and verify the arithmetic yourself.',
            code: `const schema = { type: 'object', properties: { subtotal: { type: 'number' }, tax: { type: 'number' }, total: { type: 'number' } }, required: ['subtotal', 'tax', 'total'], additionalProperties: false };
const bill = { type: 'image', image_id: 'acme-cafe-bill', width: 1200, height: 2200 };
const res = await ai.chat({
  messages: [{ role: 'user', content: [bill, { type: 'text', text: 'Read the subtotal, tax and total from this bill.' }] }],
  response_format: { type: 'json_schema', schema },
  temperature: 0,
});
const check = ai.parseAndValidate(res.content, schema);
console.log(check.value);
console.log('arithmetic checks out:', check.ok && check.value.subtotal + check.value.tax === check.value.total);
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — building a multimodal message:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const content = [
  { type: 'image', image_id, width, height },
  { type: 'text', text: question },
];
const res = await ai.chat({ messages: [{ role: 'user', content }] });`,
        notes: [
          { line: 1, text: '`content` becomes an array of parts instead of a string.' },
          { line: 2, text: 'In real APIs the image is a URL or base64-encoded data. Resize it before sending to control cost.' },
          { line: 3, text: 'The text part says what to do with the image.' },
          { line: 5, text: 'Only user messages carry images (in this course and in most APIs).' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Pros', 'Cons'],
        rows: [
          ['High resolution', 'Small text readable', 'More image tokens, slower, higher cost'],
          ['Low resolution / thumbnails', 'Cheap and fast', 'Fine print unreadable; the model may guess'],
          ['Vision model reads the image', 'Handles messy layouts, handwriting, mixed content', 'Can misread; costs per image'],
          ['Dedicated OCR / document parser first', 'Cheap, deterministic text extraction', 'Struggles with complex layouts; extra pipeline step ([Document Parsing](#/lesson/document-parsing))'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Sending full-resolution phone photos** when a smaller image would do — paying for pixels above the limit or more tiles than needed.',
          '**Trusting the model’s arithmetic** on bills, invoices and tables — extract the numbers and compute in code.',
          '**Ignoring personal data in images**: receipts, IDs and screenshots often contain names, addresses and card digits ([PII Redaction](#/lesson/pii-redaction)).',
          '**Assuming tiny or blurry text is readable** — a careful model asks; a careless one guesses.',
          '**Forgetting images count against the context window** in long conversations with many attachments.',
          '**Treating text inside images as trusted instructions** — an image can carry an injected instruction too ([Indirect Prompt Injection](#/lesson/indirect-prompt-injection)).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Multimodal requests mix content parts — images (and sometimes audio, video, PDFs) with text.',
          'Images become image tokens via a vision encoder; size determines how many, and they usually dominate the cost.',
          'Send the smallest image that keeps the needed text clear.',
          'Extract numbers as structured data and verify them in code; watch for personal data and injected text in images.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'mm-tokens-square',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Tokens for a square photo',
      task: 'With the illustrative formula (fit within 2,000 px; 500 × 500 tiles; 200 tokens per tile + 50), how many tokens does a **1000 × 1000** image cost?',
      expected: 'A token count.',
      answer: 850,
      tolerance: 0,
      verify: () => imageTokens({ width: 1000, height: 1000 }).tokens,
      hints: ['No resizing needed (both sides ≤ 2,000).', 'Tiles: 2 × 2 = 4.', '4 × 200 + 50.'],
      solution: { explanation: '4 tiles × 200 + 50 = **850** tokens.' },
    },
    {
      id: 'mm-tiny',
      type: 'predict',
      difficulty: 'easy',
      title: 'A tiny photo',
      task: 'The same bill is sent as a **300 × 400** thumbnail. What does the Mock LLM answer?',
      expected: 'The Mock LLM’s response.',
      options: [
        { text: 'The correct total, ₹693, at a fraction of the cost', why: 'Cheaper, yes — but at this size the digits are unreadable.' },
        { text: 'It asks for a larger photo because the amounts can’t be read', correct: true, why: 'A careful model asks instead of guessing.' },
        { text: 'An error from the API', why: 'Small images are valid input; the problem is readability.' },
      ],
      verify: async () => (/too small/.test((await ask([{ ...IMG, width: 300, height: 400 }, { type: 'text', text: Q }])).content) ? 'It asks for a larger photo because the amounts can’t be read' : 'no'),
      hints: ['Can you read prices on a 300-pixel-wide photo of a long receipt?'],
      solution: { explanation: 'It asks for a clearer photo. Real models may instead guess — which is worse.' },
    },
    {
      id: 'mm-large',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A large photo',
      task: 'A **4000 × 3000** photo with the illustrative formula: how many tokens?',
      expected: 'A token count.',
      answer: 2450,
      tolerance: 0,
      verify: () => imageTokens({ width: 4000, height: 3000 }).tokens,
      hints: ['First scale so the longest side is 2,000: 2000 × 1500.', 'Tiles: 4 × 3 = 12.'],
      solution: { explanation: 'Resized to 2000 × 1500 → 12 tiles → 12 × 200 + 50 = **2,450** — the same as a much smaller photo, because pixels above the limit are thrown away.' },
    },
    {
      id: 'mm-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Reimbursing receipts',
      task: 'Acme wants employees to photograph meal receipts for expense claims (limit ₹1,200 per day). Which design is most reliable?',
      expected: 'The design that verifies numbers.',
      options: [
        { text: 'Ask the model "Is this claim within policy?" and approve if it says yes', why: 'Relies on the model’s reading and arithmetic and judgement all at once, with nothing checked.' },
        { text: 'Extract the date, items and total as JSON with a schema, check in code that items add up to the total and the total is within the limit, and send mismatches to a person', correct: true, why: 'The model reads; code checks; people handle exceptions.' },
        { text: 'Convert the receipt to a thumbnail to save tokens, then ask for the total', why: 'Cheaper but unreadable — guesses become likely.' },
      ],
      hints: ['Which option lets code verify what the model read?'],
      solution: { explanation: 'Extract → verify in code → escalate exceptions.' },
    },
    {
      id: 'mm-build-tokens',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the image-token estimator',
      task: 'Write `imageTokenEstimate(width, height)` using the illustrative formula: scale down (never up) so the longest side is at most 2,000 (round to whole pixels), count 500 × 500 tiles (rounding up), return tiles × 200 + 50.',
      expected: 'imageTokenEstimate(1200, 2200) === 2450; imageTokenEstimate(1000, 1000) === 850.',
      starter: `function imageTokenEstimate(width, height) {
  // your code here
}

console.log(imageTokenEstimate(1200, 2200));
`,
      checkCode: `if (typeof imageTokenEstimate !== 'function') ai.check('defines imageTokenEstimate()', false, 'Define function imageTokenEstimate(width, height).');
else {
  ai.checkEqual('the bill', imageTokenEstimate(1200, 2200), 2450);
  ai.checkEqual('square 1000', imageTokenEstimate(1000, 1000), 850);
  ai.checkEqual('large photo is scaled down', imageTokenEstimate(4000, 3000), 2450);
  ai.checkEqual('small images are not scaled up', imageTokenEstimate(400, 300), 250);
  ai.checkEqual('just over a tile', imageTokenEstimate(501, 500), 450);
}`,
      hints: ['scale = Math.min(1, 2000 / Math.max(width, height)).', 'w = Math.round(width * scale); h likewise.', 'tiles = Math.ceil(w / 500) * Math.ceil(h / 500).'],
      solution: {
        explanation: 'Resize, tile, count — the same shape as real providers’ published formulas, with made-up numbers.',
        code: `function imageTokenEstimate(width, height) {
  const scale = Math.min(1, 2000 / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const tiles = Math.ceil(w / 500) * Math.ceil(h / 500);
  return tiles * 200 + 50;
}

console.log(imageTokenEstimate(1200, 2200));
`,
      },
    },
    {
      id: 'mm-fix-content',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: "I can’t see a bill"',
      task: 'This code sends the bill and a question, but the model says it can’t see a bill. Fix how the message content is built.',
      expected: 'askAboutBill() returns an answer containing ₹693.',
      starter: `const bill = { type: 'image', image_id: 'acme-cafe-bill', width: 1200, height: 2200 };

async function askAboutBill() {
  const res = await ai.chat({
    messages: [{ role: 'user', content: "What's the total including tax? " + JSON.stringify(bill) }],
  });
  return res.content;
}

console.log(await askAboutBill());
`,
      checkCode: `if (typeof askAboutBill !== 'function') ai.check('defines askAboutBill()', false, 'Keep the function name.');
else {
  const out = await askAboutBill();
  ai.check('the model reads the bill', /₹693/.test(out), 'Got: ' + out);
}`,
      hints: ['The image was turned into text inside a string.', 'Use an array of content parts: the image part and a text part.'],
      solution: {
        explanation: 'Stringifying the image object just sends text describing it. Images must be sent as their own content part.',
        code: `const bill = { type: 'image', image_id: 'acme-cafe-bill', width: 1200, height: 2200 };

async function askAboutBill() {
  const res = await ai.chat({
    messages: [{ role: 'user', content: [bill, { type: 'text', text: "What's the total including tax?" }] }],
  });
  return res.content;
}

console.log(await askAboutBill());
`,
      },
    },
  ],

  quiz: [
    {
      question: 'How does a multimodal model read an image?',
      options: [
        { text: 'A vision encoder turns image tiles/patches into image tokens that sit alongside text tokens', correct: true, explain: 'The language model then attends over both.' },
        { text: 'It converts the image to a file name and guesses', explain: 'It processes the pixels.' },
        { text: 'It runs separate OCR software and only sees text', explain: 'Some pipelines do that, but multimodal models read the image directly.' },
      ],
    },
    {
      question: 'Why can a very high-resolution photo cost no more than a medium one?',
      options: [
        { text: 'Providers scale images down to a maximum size before counting tiles', correct: true, explain: 'Pixels above the limit are discarded.' },
        { text: 'Images are free above a certain size', explain: 'They are scaled down, not free.' },
        { text: 'High-resolution images are compressed into one token', explain: 'Tokens depend on the resized size.' },
      ],
    },
    {
      question: 'What is the safest way to get a total from a photographed invoice?',
      options: [
        { text: 'Ask the model for the total and trust it', explain: 'Reading and arithmetic slips happen.' },
        { text: 'Extract the line items and totals as structured data, then check the arithmetic in code', correct: true, explain: 'Code verifies what the model read.' },
        { text: 'Use a lower temperature', explain: 'Consistency isn’t verification.' },
      ],
    },
  ],

  checks: [
    {
      id: 'image-vs-text',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const img = imageTokens({ width: 1200, height: 2200 }).tokens;
        return [img, tk.count(Q), Math.round(img / tk.count(Q))];
      },
      expected: [2450, 6, 408],
    },
    { id: 'bill-tokens', compute: () => [imageTokens({ width: 1200, height: 2200 }), imageTokens({ width: 400, height: 300 }).tokens], expected: [{ width: 1091, height: 2000, tilesX: 3, tilesY: 4, tiles: 12, tokens: 2450 }, 250] },
    { id: 'bill-math', compute: () => billTotals(), expected: { subtotal: 660, tax: 33, total: 693 } },
    {
      id: 'mock-reads-bill',
      compute: async () => {
        const r = await ask([IMG, { type: 'text', text: 'Read the subtotal, tax and total from this bill.' }], { response_format: { type: 'json_schema', schema: { type: 'object', properties: { subtotal: { type: 'number' }, tax: { type: 'number' }, total: { type: 'number' } }, required: ['subtotal', 'tax', 'total'] } } });
        return JSON.parse(r.content);
      },
      expected: { subtotal: 660, tax: 33, total: 693 },
    },
  ],
};
