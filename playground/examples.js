// Predefined Code Playground examples. Each runs in the sandbox with the
// global `ai` helper library (see playground/ai-lib.js). Lessons add their
// own examples in their lesson data files.

/** @typedef {{ id: string, title: string, description: string, code: string }} Example */

/** @type {readonly Example[]} */
export const PLAYGROUND_EXAMPLES = Object.freeze([
  {
    id: 'hello-mock-llm',
    title: 'Hello, Mock LLM',
    description: 'Send one chat request and look at the whole response.',
    code: `// The Mock LLM has the same request/response shape as a real chat API,
// but it is scripted and deterministic: same request → same answer.
const response = await ai.chat({
  messages: [{ role: 'user', content: 'Name a fruit' }],
  temperature: 0, // 0 = always pick the most likely next word
});

console.log(response.content);   // the text answer
console.log(response.usage);     // tokens in and out (counted with a real tokenizer)
console.log(response);           // the full response — click to expand
`,
  },
  {
    id: 'temperature',
    title: 'Temperature changes the answer',
    description: 'Ask the same question at different temperatures and seeds.',
    code: `// Higher temperature flattens the probabilities, so less likely words get picked more often.
for (const temperature of [0, 0.7, 1.5]) {
  const answers = [];
  for (let seed = 1; seed <= 8; seed++) {
    const r = await ai.chat({
      messages: [{ role: 'user', content: 'Name a fruit' }],
      temperature,
      seed, // a fixed seed makes the "random" draw repeatable
    });
    answers.push(r.content);
  }
  console.log(\`temperature \${temperature}:\`, answers.join(' '));
}
`,
  },
  {
    id: 'streaming',
    title: 'Streaming a response',
    description: 'Receive the answer token by token instead of all at once.',
    code: `// Streaming sends each token as soon as it is generated.
// The delays are simulated (and sped up) — watch the console fill in.
let text = '';
let first = true;
for await (const event of ai.stream({ messages: [{ role: 'user', content: 'Hi there!' }] })) {
  if (event.type === 'delta') {
    if (first) { console.log('first token arrived'); first = false; }
    text += event.text;
  }
  if (event.type === 'done') {
    console.log(text);
    console.log('time to first token (simulated):', event.response.latency.ttft_ms, 'ms');
    console.log('total time (simulated):', event.response.latency.total_ms, 'ms');
  }
}
`,
  },
  {
    id: 'tool-calling',
    title: 'Tool calling loop',
    description: 'The model asks for a tool, your code runs it, the model answers.',
    code: `// 1. Describe the tools the model may ask for.
const tools = [{
  name: 'get_weather',
  description: 'Current weather for a city',
  parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
}];

// 2. Your code actually runs the tools (here: a fake weather service).
function get_weather({ city }) {
  return { city, temp_c: 31, condition: 'sunny' };
}

const messages = [{ role: 'user', content: 'What is the weather in Pune?' }];
const MAX_STEPS = 5; // stop condition: never loop forever

for (let step = 1; step <= MAX_STEPS; step++) {
  const res = await ai.chat({ messages, tools });
  messages.push(ai.toMessage(res));
  console.log(\`step \${step}: finish_reason = \${res.finish_reason}\`);

  if (res.finish_reason !== 'tool_calls') {
    console.log('Answer:', res.content);
    break;
  }
  for (const call of res.tool_calls) {
    console.log('model wants:', call.name, call.arguments);
    const result = get_weather(call.arguments);
    messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
  }
}
`,
  },
  {
    id: 'tokens-cost',
    title: 'Tokens and cost',
    description: 'Count real tokens and estimate the cost with prices you enter.',
    code: `const text = 'Acme Cycles ships unbelievable e-bikes from Pune.';
const tokens = ai.tokenize(text);
console.log(tokens.length, 'tokens:', tokens.map((t) => t.text));

// Enter your provider's real prices here (per 1 million tokens).
// These defaults are illustrative, not real prices.
const prices = { inputPricePerMillion: 1, outputPricePerMillion: 4 };

const usage = { input_tokens: 2000, output_tokens: 500 };
const cost = ai.cost(usage, prices);
console.log('one request:', cost.total.toFixed(4), 'dollars');
console.log('10,000 requests a day for 30 days:', (cost.total * 10000 * 30).toFixed(2), 'dollars');
`,
  },
  {
    id: 'embeddings',
    title: 'Embeddings and cosine similarity',
    description: 'Compare meanings as numbers, then compute a cosine by hand.',
    code: `// Each text becomes 384 numbers (precomputed with a real embedding model).
const dog = ai.embed('dog');
console.log('dog has', dog.length, 'numbers; first five:', dog.slice(0, 5));

console.log('dog ~ puppy:', ai.similarity('dog', 'puppy').toFixed(3));
console.log('dog ~ car:  ', ai.similarity('dog', 'car').toFixed(3));

// The same formula on tiny 2-number vectors you can check by hand:
// cos = (a·b) / (|a| × |b|) = (3×4 + 4×3) / (5 × 5) = 24 / 25 = 0.96
const a = [3, 4];
const b = [4, 3];
console.log('by formula:', ai.dot(a, b) / (ai.norm(a) * ai.norm(b)));
console.log('by helper: ', ai.cosineSimilarity(a, b));
`,
  },
  {
    id: 'mini-rag',
    title: 'A mini RAG pipeline',
    description: 'Retrieve Acme passages, put them in the prompt, answer with a citation.',
    code: `const question = 'How many leave days do interns get?';

// 1. Retrieve: the 3 passages closest in meaning to the question.
const hits = ai.nearest(question, { k: 3 });
hits.forEach((h) => console.log(h.score.toFixed(3), h.id, '—', h.heading));

// 2. Augment: put the passages into the prompt, each with its id.
const context = hits.map((h) => \`[\${h.id}] \${h.text}\`).join('\\n');
const prompt = \`Context:\\n\${context}\\n\\nQuestion: \${question}\`;

// 3. Generate: the (mock) model answers from the context and cites its source.
const res = await ai.chat({ messages: [{ role: 'user', content: prompt }] });
console.log(res.content);
`,
  },
  {
    id: 'keyword-vs-vector',
    title: 'Keyword search vs vector search',
    description: 'BM25 finds exact codes; embeddings find meaning.',
    code: `const index = ai.bm25(); // keyword index over the Acme passages

for (const q of ['error E1042', 'How do I get my money back?']) {
  console.log('Query:', q);
  console.log('  BM25:  ', index.search(q, 3).map((r) => r.id).join(', ') || '(no keyword match)');
  console.log('  Vector:', ai.nearest(q, { k: 3 }).map((r) => r.id).join(', '));
}
// BM25 matches words, not meaning: "money back" never appears in the refund FAQ,
// so common words like "get" and "do" decide the ranking and the interns passage wins.
// Vector search matches the meaning and finds the refund FAQ.
`,
  },
  {
    id: 'chunking',
    title: 'Chunk a document',
    description: 'Compare fixed-size, sentence and heading chunking.',
    code: `const text = ai.documents.text('handbook');

const fixed = ai.chunk.fixed(text, { size: 60, overlap: 10 });
const sentences = ai.chunk.sentences(text, { maxWords: 60 });
const sections = ai.chunk.headings(text);

console.log('fixed:', fixed.length, 'chunks; sentence:', sentences.length, '; heading:', sections.length);
console.log('A fixed-size chunk can end mid-sentence:');
console.log(fixed[1].text);
`,
  },
  {
    id: 'retrieval-eval',
    title: 'Measure retrieval with Recall@k',
    description: 'A tiny golden dataset and a metric.',
    code: `// Each question has the passage(s) an expert marked as relevant.
const golden = [
  { question: 'How many leave days do interns get?', relevant: ['handbook-interns'] },
  { question: 'My bike shows error E1042', relevant: ['trail-error-codes', 'ticket-4471'] },
  { question: 'How do I get my money back?', relevant: ['faq-refunds'] },
];

let total = 0;
for (const g of golden) {
  const results = ai.nearest(g.question, { k: 3 }).map((r) => r.id);
  const recall = ai.metrics.recallAtK(results, g.relevant, 3);
  total += recall;
  console.log(recall.toFixed(2), g.question);
}
console.log('average Recall@3:', (total / golden.length).toFixed(2));
`,
  },
  {
    id: 'infinite-loop',
    title: 'What happens with an infinite loop?',
    description: 'The sandbox notices and restarts itself.',
    code: `// This loop never ends. Your code runs in an isolated sandbox, so the
// page stays responsive: when the sandbox shows no sign of life for
// 6 seconds it is destroyed and a fresh one is created.
console.log('starting a loop that never stops…');
while (true) {}
`,
  },
]);
