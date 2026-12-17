// Lesson #17 — Embeddings (Module 4: Meaning as Numbers). The exemplar lesson:
// every later lesson follows this structure and level of detail.

import { cosineSimilarity, mean, normalize } from '../../engine/math/vector.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { createBM25 } from '../../engine/search/bm25.js';
import { allPassages } from '../acme/corpus.js';

const nearestId = async (query) => {
  const s = await loadAcmeEmbeddings();
  return s.nearest(s.embed(query).vector, { k: 1 })[0].id;
};

export default {
  id: 'embeddings',
  topic: 17,
  title: 'Embeddings',
  track: 'rag',
  level: 'beginner',
  module: 4,
  minutes: 35,
  summary: 'Turn text into a list of numbers so that texts with similar meaning end up close together — the foundation of semantic search and RAG.',
  objectives: [
    'Explain what an embedding is, using the words vector and dimension correctly.',
    'Describe how an embedding model turns text into one vector (tokens → contextual vectors → pooling → normalization).',
    'Use embeddings to find the passages closest in meaning to a question.',
    'Recognise when embeddings are the wrong tool (exact codes, permissions, mixed models).',
  ],
  prerequisites: ['orientation', 'tokenization'],
  related: ['cosine-similarity', 'chunking-strategies', 'vector-databases', 'bm25', 'hybrid-search', 'hyde', 'semantic-caching', 'access-control-rag'],
  keyTerms: [
    { term: 'embedding', definition: 'A list of numbers produced by a model that represents the meaning of a piece of text (or an image, audio…).' },
    { term: 'vector', definition: 'An ordered list of numbers, like [0.2, −1.3, 0.7]. You can picture it as an arrow from the origin to that point.' },
    { term: 'dimension', definition: 'How many numbers a vector has. The embeddings in this course have 384 dimensions.' },
    { term: 'embedding model', definition: 'A neural network trained to map texts with similar meaning to nearby vectors. Different from a chat model.' },
    { term: 'semantic search', definition: 'Search by meaning rather than by matching words: embed the query, return the stored texts whose embeddings are closest.' },
    { term: 'mean pooling', definition: 'Averaging the vectors of all tokens in a text to get one vector for the whole text.' },
    { term: 'normalization', definition: 'Scaling a vector so its length is exactly 1, so comparisons depend only on direction.' },
  ],
  checked: [
    { subject: 'transformers.js (JavaScript example, run locally with @huggingface/transformers)', version: '4.3.2', date: '2026-12-17', source: 'Run by the course author: scripts/generate-embeddings.mjs and the snippet in section G' },
    { subject: 'sentence-transformers (Python example)', version: '6.3.0', date: '2026-12-17', source: 'https://pypi.org/project/sentence-transformers/' },
    { subject: 'all-MiniLM-L6-v2 model card (384 dimensions, 256 word-piece limit)', version: 'model card', date: '2026-12-17', source: 'https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2' },
  ],

  sections: {
    // A
    easyExample: [
      {
        type: 'p',
        text: 'Imagine a supermarket where every product has a spot on the floor. Bananas sit next to mangoes, mangoes next to apples; car shampoo is far away, in another aisle. If someone hands you a new product — say, a **papaya** — you would put it near the mangoes without thinking.',
      },
      {
        type: 'p',
        text: 'Embeddings do the same thing for words and sentences. A model gives "dog" a position, and "puppy" a position very close to it; "car" lands somewhere else entirely. **Meaning becomes a position in space**, and "similar meaning" becomes "close together".',
      },
      {
        type: 'vectors',
        caption: 'A toy 2-number version (real embeddings have hundreds of numbers): dog and puppy point almost the same way; car points elsewhere.',
        items: [
          { label: 'dog', vector: [0.9, 0.8] },
          { label: 'puppy', vector: [0.85, 0.9] },
          { label: 'car', vector: [-0.7, 0.6] },
        ],
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'A supermarket floor has 2 dimensions (left–right, front–back). Real embeddings have hundreds — the ones in this course have **384** — because meaning has many more "directions" than two: animal vs object, formal vs casual, about money or not, and so on. You can\'t picture 384 dimensions, but the maths works exactly the same as in 2.',
      },
    ],

    // B
    whatIsIt: [
      {
        type: 'p',
        text: 'An [[embedding]] is a list of numbers that represents the meaning of a piece of text. A list of numbers like this is called a [[vector]], and the number of entries is its [[dimension]].',
      },
      {
        type: 'p',
        text: 'Embeddings are produced by an [[embedding model]]: you give it text, it gives back a vector — always the same length for that model. Here are the first five of the 384 numbers our model produced for "dog":',
      },
      { type: 'code', lang: 'json', code: '[-0.0530, 0.0140, 0.0078, 0.0686, -0.0779, …379 more]', caption: 'Real values from the precomputed course data (all-MiniLM-L6-v2).' },
      { type: 'label', kind: 'precomputed' },
      {
        type: 'p',
        text: 'No single number means anything on its own — there is no "animal-ness" slot you can read off. Meaning lives in the **pattern** across all 384 numbers, which is why we only ever compare whole vectors with each other.',
      },
      {
        type: 'table',
        caption: 'Similarity between real embeddings from the course data (1 = same direction, 0 = unrelated).',
        head: ['Pair', 'Cosine similarity'],
        rows: [
          ['dog ↔ puppy', '0.80'],
          ['car ↔ truck', '0.69'],
          ['dog ↔ car', '0.48'],
        ],
      },
      {
        type: 'callout',
        kind: 'note',
        title: 'Embedding model ≠ chat model',
        text: 'A chat model (an LLM) generates text. An embedding model only reads text and outputs a vector; it never writes an answer. They are often used together: the embedding model finds the right documents, the chat model writes the answer from them — that is RAG.',
      },
    ],

    // C
    whyNeeded: [
      {
        type: 'p',
        text: 'Computers are excellent at comparing characters and terrible at comparing meaning. A customer of Acme Cycles asks: **"How do I get my money back?"** The answer is in the FAQ section titled "How do refunds work?". Those two texts share almost no words — "money back" never appears in the FAQ.',
      },
      {
        type: 'p',
        text: 'A keyword search scores passages by shared words, so common words like "do" and "get" decide the ranking — and in our course data it ranks the **interns leave policy** first. Embedding search compares meaning and puts the **refund FAQ** first.',
      },
      {
        type: 'list',
        items: [
          '**Semantic search** — find passages by meaning (this is the "retrieval" in RAG).',
          '**Grouping and de-duplication** — spot support tickets that describe the same problem in different words.',
          '**Recommendations** — "people who read this policy also needed…".',
          '**Caching** — notice that "How do refunds work?" and "What\'s your refund policy?" are the same question ([Semantic Caching](#/lesson/semantic-caching)).',
        ],
      },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Without embeddings',
        text: 'A help bot built on keyword matching fails exactly when users don\'t know the "official" words — which is most of the time.',
      },
    ],

    // D
    predict: [
      {
        type: 'predict',
        question: 'Using the course\'s real embeddings, which Acme passage is closest in meaning to "How do I get my money back?"',
        checkId: 'predict-money-back',
        options: [
          { text: 'Leave for interns (Employee Handbook)', explain: 'This is what keyword search returns — it matches the common words "do" and "get". Embeddings look at meaning, and leave policy has nothing to do with refunds.' },
          { text: 'How do refunds work? (Customer FAQ)', correct: true, explain: 'Right: score 0.450, the highest. The words differ but the meaning — getting money returned — matches.' },
          { text: 'Ticket #4502 — refund not received', explain: 'Close! It comes second (0.378): it is about a refund too, but it describes one customer\'s problem rather than how refunds work.' },
        ],
      },
    ],

    // E
    underTheHood: [
      { type: 'p', text: 'How does a model turn "Interns get 12 days of paid leave" into 384 numbers? Four steps:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Tokenize', detail: 'Split the text into tokens ([Tokenization](#/lesson/tokenization)).' },
          { label: '2. Look up', detail: 'Each token starts as its own learned vector.' },
          { label: '3. Mix context', detail: 'Transformer layers let every token\'s vector take in its neighbours.' },
          { label: '4. Pool + normalize', detail: 'Average the token vectors into one, then scale it to length 1.' },
        ],
      },
      {
        type: 'p',
        text: '**Step 3 is why context matters.** In "river bank" and "bank account" the token "bank" starts with the same vector but ends with different ones, because the [transformer](#/lesson/transformer-architecture) mixes in the words around it.',
      },
      {
        type: 'p',
        text: '**Step 4, [[mean pooling]]**, means averaging: add the token vectors up, number by number, and divide by how many there are. Then [[normalization]] scales the result to length 1, so only its direction matters. A tiny example with 2-number token vectors:',
      },
      {
        type: 'worked',
        title: 'Mean pooling and normalization by hand',
        checkId: 'mean-pool',
        steps: [
          { text: 'Two tokens with vectors [1, 3] and [3, 1].' },
          { text: 'Average each position: ((1+3)/2, (3+1)/2)', value: '[2, 2]' },
          { text: 'Length of [2, 2] is √(2² + 2²) = √8', value: '≈ 2.828' },
          { text: 'Divide each number by the length', value: '[0.7071, 0.7071]' },
        ],
        result: 'The text\'s embedding is [0.7071, 0.7071] — length 1, pointing diagonally.',
      },
      {
        type: 'p',
        text: '**How does the model learn where to put things?** During training it sees millions of pairs of texts that belong together (a question and its answer, a title and its article) and pairs that don\'t. It is adjusted so related pairs end up pointing the same way and unrelated ones point apart. This is called *contrastive training*.',
      },
      {
        type: 'p',
        text: 'To compare two embeddings we measure the angle between them with **cosine similarity**: 1 when they point the same way, 0 at right angles. The full explanation is in the next lesson ([Cosine Similarity](#/lesson/cosine-similarity)); here is the toy example from section A:',
      },
      { type: 'math', formula: 'cos(a, b) = (a · b) / (|a| × |b|)', explain: 'a · b (the "dot product") multiplies matching numbers and adds them up; |a| is the length of a.' },
      {
        type: 'worked',
        title: 'Toy embeddings: dog vs puppy vs car',
        checkId: 'toy-dog-puppy',
        steps: [
          { text: 'dog = [0.9, 0.8], puppy = [0.85, 0.9]' },
          { text: 'dog · puppy = 0.9×0.85 + 0.8×0.9', value: '1.485' },
          { text: '|dog| = √(0.81 + 0.64), |puppy| = √(0.7225 + 0.81)', value: '1.2042 and 1.2379' },
          { text: 'cos = 1.485 / (1.2042 × 1.2379)', value: '≈ 0.996' },
          { text: 'Same steps for dog vs car = [−0.7, 0.6]: (−0.63 + 0.48) / (1.2042 × 0.9220)', value: '≈ −0.135' },
        ],
        result: 'dog and puppy point almost the same way (0.996); dog and car point apart (−0.135).',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real similarity scores are less extreme. With our real 384-dimension embeddings, dog ↔ puppy is 0.80 and dog ↔ car is 0.48; unrelated texts land around 0, and the lowest pair in the whole course data is only about −0.20 — nothing comes close to −1. What matters is the **ranking** (which is higher), not the absolute number, and scores from different models can\'t be compared with each other.',
      },
      {
        type: 'callout',
        kind: 'note',
        title: 'Principle vs product',
        text: 'Tokenize → contextualize → pool → normalize is the common recipe for sentence-embedding models such as all-MiniLM-L6-v2. Other models differ in details — some use a special summary token instead of averaging, some produce 768 or 3,072 numbers, some are trained to treat queries and documents slightly differently.',
      },
    ],

    // F
    visual: [
      {
        type: 'p',
        text: 'Every point below is one passage from the Acme Cycles documents. Pick a question (or type your own) and step through the search: embed the query, compare it with every passage, sort, keep the top results.',
      },
      { type: 'viz', id: 'embeddings', caption: 'Positions are a 2D projection of 384-dimension vectors (PCA). Distances on screen are approximate; scores are exact.' },
      {
        type: 'callout',
        kind: 'tip',
        title: 'Try this',
        text: 'Compare "How do I get my money back?" with "refund". Then try "What do engineers earn?" — notice it finds the **confidential** salary passage. Similarity knows nothing about permissions ([Access Control in RAG](#/lesson/access-control-rag)).',
      },
    ],

    // G
    code: [
      {
        type: 'p',
        text: 'In the playground, `ai.embed(text)` returns the precomputed 384-number vector, and `ai.nearest(query, { k })` runs the search you just watched. Run the examples, then change the queries.',
      },
      {
        type: 'playground',
        examples: [
          {
            id: 'emb-basics',
            title: 'Embeddings are lists of numbers',
            description: 'Look at a real embedding and compare a few words.',
            code: `const dog = ai.embed('dog');          // 384 numbers from a real embedding model
console.log(dog.length, dog.slice(0, 5));

// Compare meanings: closer to 1 = more similar
for (const [a, b] of [['dog', 'puppy'], ['car', 'truck'], ['dog', 'car'], ['holiday', 'vacation']]) {
  console.log(\`\${a} ↔ \${b}: \${ai.similarity(a, b).toFixed(3)}\`);
}
`,
          },
          {
            id: 'emb-search',
            title: 'Semantic search over Acme passages',
            description: 'Embed a question and rank every passage by cosine similarity — by hand.',
            code: `const question = 'How do I get my money back?';
const q = ai.embed(question);                       // 1. embed the question

const scored = ai.passages.map((p) => ({           // 2. compare with every passage
  id: p.id,
  heading: p.heading,
  score: ai.cosineSimilarity(q, ai.embed(\`\${p.heading}. \${p.text}\`)),
}));

scored.sort((a, b) => b.score - a.score);          // 3. most similar first
for (const r of scored.slice(0, 3)) {              // 4. keep the top 3
  console.log(r.score.toFixed(3), r.heading);
}
`,
          },
          {
            id: 'emb-vs-keywords',
            title: 'Meaning vs keywords',
            description: 'The same question through keyword search (BM25) and embedding search.',
            code: `const question = 'How do I get my money back?';
const keyword = ai.bm25().search(question, 3).map((r) => r.id);
const meaning = ai.nearest(question, { k: 3 }).map((r) => r.id);
console.log('keyword search:  ', keyword);
console.log('embedding search:', meaning);
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** for the semantic search example:' },
      {
        type: 'code',
        lang: 'javascript',
        caption: 'The core of semantic search',
        code: `const q = ai.embed(question);
const scored = ai.passages.map((p) => ({
  id: p.id,
  score: ai.cosineSimilarity(q, ai.embed(\`\${p.heading}. \${p.text}\`)),
}));
scored.sort((a, b) => b.score - a.score);
const top3 = scored.slice(0, 3);`,
        notes: [
          { line: 1, text: 'Turn the question into a vector with the same model used for the passages — vectors from different models can\'t be compared.' },
          { line: 2, text: 'Loop over every passage. (A vector database avoids comparing against all of them; see [Vector Databases](#/lesson/vector-databases).)' },
          { line: 4, text: 'Cosine similarity: how closely the two vectors point the same way. The passage text format matches what was precomputed.' },
          { line: 6, text: 'Sort descending: the highest similarity first.' },
          { line: 7, text: 'Keep the top k (here 3). These are what RAG puts into the prompt.' },
        ],
      },
      { type: 'p', text: '**Run it for real (optional).** Outside the sandbox you can compute embeddings yourself with an open model. The JavaScript version uses transformers.js in Node.js (it downloads the ~90 MB model on first run):' },
      {
        type: 'code',
        lang: 'javascript',
        readOnly: 'JavaScript — run locally with Node (npm install @huggingface/transformers)',
        code: `import { pipeline } from '@huggingface/transformers';

const embed = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
const output = await embed(['dog', 'puppy', 'car'], { pooling: 'mean', normalize: true });
const [dog, puppy, car] = output.tolist();
console.log(dog.length); // 384`,
        notes: [
          { line: 3, text: 'Load the same model used for this course\'s precomputed data.' },
          { line: 4, text: '`pooling: \'mean\'` and `normalize: true` are the two parts of step 4 (pool + normalize) from section E.' },
          { line: 5, text: 'Convert the result tensor to plain arrays, one per input text.' },
        ],
      },
      { type: 'p', text: 'The same model from Python, using the official sentence-transformers example:' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (pip install -U sentence-transformers)',
        code: `from sentence_transformers import SentenceTransformer

model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")

sentences = [
    "The weather is lovely today.",
    "It's so sunny outside!",
    "He drove to the stadium.",
]
embeddings = model.encode(sentences)
print(embeddings.shape)
# => (3, 384)

similarities = model.similarity(embeddings, embeddings)
print(similarities)`,
      },
    ],

    // H
    tradeoffs: [
      {
        type: 'table',
        head: ['Use embeddings when…', 'Be careful when…'],
        rows: [
          ['Users describe things in their own words ("my money back")', 'Exact identifiers matter: error codes like E1042, SKUs, names — keyword search is often better; combine both ([Hybrid Search](#/lesson/hybrid-search))'],
          ['You need to search, group or de-duplicate by meaning', 'Texts are long: this model truncates input after 256 word pieces, so long documents must be chunked first ([Chunking](#/lesson/chunking-strategies))'],
          ['The language is everyday or matches what the model was trained on', 'Your domain has unusual jargon the model never saw — test retrieval on real questions before trusting it'],
        ],
      },
      {
        type: 'worked',
        title: 'Storage cost of embeddings',
        checkId: 'storage',
        steps: [
          { text: 'One embedding: 384 numbers × 4 bytes each (32-bit floats)', value: '1,536 bytes' },
          { text: 'One million chunks × 1,536 bytes', value: '1,536,000,000 bytes ≈ 1.5 GB' },
          { text: 'A 3,072-dimension model would need 8× as much', value: '≈ 12.3 GB' },
        ],
        result: 'Bigger embeddings can capture more nuance but cost more memory, storage and search time. Storing numbers with less precision (this course stores them as 1 byte each) shrinks this.',
      },
      {
        type: 'list',
        items: [
          '**Model choice**: small open models (like this one) are free to run and private; hosted embedding APIs are easy but send your documents to a provider and charge per token.',
          '**Re-embedding cost**: switching models means re-embedding every stored document, because vectors from different models live in different "spaces".',
          '**Alternatives**: keyword search (BM25) for exact terms; [fine-tuning](#/lesson/lora) a model only when retrieval still fails on your domain after better chunking, hybrid search and [reranking](#/lesson/reranking).',
        ],
      },
    ],

    // I
    mistakes: [
      {
        type: 'list',
        items: [
          '**Mixing models.** Embedding documents with model A and queries with model B gives meaningless scores — even if both output 384 numbers.',
          '**Embedding whole documents.** Text past the model\'s input limit is silently cut off, and one vector for a 40-page manual blurs every topic together. Chunk first.',
          '**Reading meaning into single numbers.** "Dimension 17 is the money dimension" — no. Only whole-vector comparisons are meaningful.',
          '**Treating similar as correct.** The most similar passage may still not answer the question, may be outdated, or may be confidential ("What do engineers earn?" finds the salary bands). Similarity is a first filter, not a judgement.',
          '**Comparing scores across models or queries.** 0.45 can be the best match for one query and a poor match for another. Use rankings, and set thresholds only after testing on real data.',
          '**Trusting a 2D plot.** Projections squash hundreds of dimensions into two; points can look close and be far apart. Compute similarity on the full vectors.',
          '**Treating embeddings as anonymous.** They are derived from your text, and parts of short texts can sometimes be reconstructed from them. Protect stored embeddings of private documents like the documents themselves.',
        ],
      },
    ],

    // J
    practice: [
      { type: 'p', text: 'Work through these in order. Hints appear one at a time; the solution is shown only if you ask for it.' },
      { type: 'exercises' },
    ],

    // K
    knowledgeCheck: [{ type: 'quiz' }],

    // L
    takeaways: [
      {
        type: 'list',
        items: [
          'An embedding is a vector — a list of numbers — that represents meaning. Similar meaning → vectors pointing in similar directions.',
          'An embedding model tokenizes text, mixes in context with transformer layers, pools the token vectors into one and normalizes it.',
          'Semantic search = embed the query with the same model, compare with stored vectors (cosine similarity), keep the top k.',
          'Embeddings shine with paraphrases and struggle with exact codes; they know nothing about permissions or truth.',
          'Use one model for both documents and queries, chunk long texts, and judge rankings, not raw scores.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'emb-closest-to-puppy',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which word is closest?',
      task: 'Using the course\'s real embeddings, which word is closest in meaning to **"puppy"**?',
      expected: 'The option with the highest cosine similarity to "puppy".',
      options: [
        { text: 'dog', correct: true, why: 'A puppy is a young dog — the embeddings agree (similarity 0.80 between dog and puppy).' },
        { text: 'kitten', why: 'Also a young animal, so it is fairly close — but "dog" is closer, because puppy and dog are the same kind of animal.' },
        { text: 'car', why: 'Unrelated in meaning, so its vector points in a different direction.' },
      ],
      verify: async () => {
        const s = await loadAcmeEmbeddings();
        return ['dog', 'kitten', 'car'].sort((a, b) => s.similarity('puppy', b) - s.similarity('puppy', a))[0];
      },
      hints: ['Think about which word you could swap for "puppy" in most sentences.', 'Try it: run `ai.similarity("puppy", "dog")` and the others in the playground.'],
      solution: { explanation: '"dog" scores highest. "kitten" is the tempting distractor: young-animal meaning is shared, but dog/puppy share the species.' },
    },
    {
      id: 'emb-cosine-2d',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Cosine similarity of two tiny vectors',
      task: 'Compute the cosine similarity of a = [1, 2] and b = [2, 1]. Give the answer as a decimal.',
      inputs: 'a = [1, 2], b = [2, 1]',
      expected: 'A number between −1 and 1.',
      answer: 0.8,
      tolerance: 0.01,
      verify: () => cosineSimilarity([1, 2], [2, 1]),
      hints: ['Dot product: multiply matching numbers and add: 1×2 + 2×1.', 'Both vectors have length √(1² + 2²) = √5.', 'cos = 4 / (√5 × √5) = 4 / 5.'],
      solution: { explanation: 'a · b = 1×2 + 2×1 = 4. |a| = |b| = √5. cos = 4 / (√5 × √5) = 4/5 = **0.8**.' },
    },
    {
      id: 'emb-cosine-3d',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Three dimensions work the same way',
      task: 'Compute the cosine similarity of a = [1, 2, 2] and b = [2, 1, 2]. Round to 3 decimal places.',
      inputs: 'a = [1, 2, 2], b = [2, 1, 2]',
      expected: 'A number between −1 and 1, to 3 decimals.',
      answer: 0.889,
      tolerance: 0.002,
      verify: () => cosineSimilarity([1, 2, 2], [2, 1, 2]),
      hints: ['The dot product now has three terms: 1×2 + 2×1 + 2×2.', 'Each vector has length √(1 + 4 + 4) = 3.', 'cos = 8 / (3 × 3).'],
      solution: { explanation: 'a · b = 2 + 2 + 4 = 8. |a| = |b| = √9 = 3. cos = 8/9 ≈ **0.889**. With 384 dimensions you do exactly the same thing with 384 terms.' },
    },
    {
      id: 'emb-money-back',
      type: 'predict',
      difficulty: 'medium',
      title: 'Which passage ranks first?',
      task: 'A customer asks **"How do I get my money back?"**. With embedding search over the Acme passages, which passage comes **first**?',
      expected: 'The passage with the highest cosine similarity.',
      options: [
        { text: 'How do refunds work? (Customer FAQ)', correct: true, why: 'Highest similarity (0.450): it explains refunds, which is exactly what "money back" means.' },
        { text: 'Ticket #4502 — refund not received', why: 'Second (0.378). Related, but it is one customer\'s incident rather than the policy.' },
        { text: 'Expense claims (Employee Handbook)', why: 'Also about money being paid back — but to employees, not customers. Lower similarity.' },
      ],
      verify: async () => {
        const id = await nearestId('How do I get my money back?');
        return { 'faq-refunds': 'How do refunds work? (Customer FAQ)', 'ticket-4502': 'Ticket #4502 — refund not received', 'handbook-expenses': 'Expense claims (Employee Handbook)' }[id];
      },
      hints: ['Ignore shared words; ask which passage *means* "how to get a refund".', 'Run `ai.nearest("How do I get my money back?", { k: 3 })` in the playground.'],
      solution: { explanation: 'The refund FAQ wins even though it never says "money back". That is the point of embeddings: matching meaning, not words.' },
    },
    {
      id: 'emb-switch-model',
      type: 'design',
      difficulty: 'medium',
      title: 'Switching embedding models',
      task: 'Acme\'s search uses embedding model A for 50,000 stored passages. A new, better model B comes out (also 384 numbers per vector). What must you do to use model B?',
      expected: 'The option that keeps query and document vectors comparable.',
      options: [
        { text: 'Embed new queries with model B; keep the stored passage vectors from model A.', why: 'Vectors from different models live in different spaces. Comparing a model-B query with model-A passages gives meaningless scores — even with the same length.' },
        { text: 'Re-embed all 50,000 passages with model B, then embed queries with model B.', correct: true, why: 'Both sides must come from the same model. Plan for the re-embedding cost (time and, with an API, money) whenever you switch.' },
        { text: 'Average each passage\'s model-A and model-B vectors.', why: 'Averaging vectors from two unrelated spaces produces a vector that is meaningful in neither.' },
      ],
      hints: ['Would a map of Pune in one coordinate system line up with a map using a different one?', 'Matching length (384) does not mean matching meaning per position.'],
      solution: { explanation: 'Re-embed everything. Many teams store which model produced each vector so they can detect and migrate stale vectors.' },
    },
    {
      id: 'emb-build-cosine',
      type: 'build',
      difficulty: 'medium',
      title: 'Write cosine similarity',
      task: 'Write a function `cosine(a, b)` that returns the cosine similarity of two equal-length arrays of numbers. Don\'t use `ai.cosineSimilarity` — build it from multiplication, addition and `Math.sqrt`.',
      inputs: 'Two arrays of numbers of the same length (2 numbers or 384).',
      expected: 'cosine([3, 4], [4, 3]) = 0.96; same direction → 1; right angle → 0; opposite → −1.',
      constraints: 'Plain JavaScript; no libraries.',
      starter: `// Return the cosine similarity of two equal-length arrays.
function cosine(a, b) {
  // your code here
}

console.log(cosine([3, 4], [4, 3])); // should print 0.96
`,
      checkCode: `if (typeof cosine !== 'function') {
  ai.check('defines a function named cosine', false, 'Define function cosine(a, b).');
} else {
  ai.checkClose('cosine([3, 4], [4, 3]) is 0.96', cosine([3, 4], [4, 3]), 0.96, 1e-9);
  ai.checkClose('same direction gives 1', cosine([1, 2], [2, 4]), 1, 1e-9);
  ai.checkClose('right angle gives 0', cosine([1, 0], [0, 1]), 0, 1e-9);
  ai.checkClose('opposite direction gives -1', cosine([1, 1], [-1, -1]), -1, 1e-9);
  const dog = ai.embed('dog'), puppy = ai.embed('puppy');
  ai.checkClose('works on real 384-number embeddings', cosine(dog, puppy), ai.cosineSimilarity(dog, puppy), 1e-9);
}`,
      hints: [
        'Start with a loop that computes three running sums: a·b, a·a and b·b.',
        'The lengths are Math.sqrt(a·a) and Math.sqrt(b·b).',
        'Return dot / (lengthA * lengthB).',
      ],
      solution: {
        explanation: 'One loop collects the dot product and both squared lengths; then divide. This is exactly what `ai.cosineSimilarity` does.',
        code: `function cosine(a, b) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return dot / (Math.sqrt(aa) * Math.sqrt(bb));
}

console.log(cosine([3, 4], [4, 3])); // 0.96
`,
      },
    },
    {
      id: 'emb-build-search',
      type: 'build',
      difficulty: 'hard',
      title: 'Build semantic search',
      task: 'Write `search(query, k)` that returns the ids of the `k` Acme passages most similar to `query`, best first. Use `ai.embed` and `ai.cosineSimilarity` — not `ai.nearest`. Embed each passage as the text `p.heading + \'. \' + p.text` (that exact text is precomputed).',
      inputs: 'A question string and a number k.',
      expected: 'An array of k passage ids, most similar first — the same as ai.nearest would return.',
      constraints: 'Do not call ai.nearest inside search().',
      starter: `function search(query, k) {
  // 1. embed the query
  // 2. score every passage in ai.passages
  // 3. sort, best first
  // 4. return the first k ids
}

console.log(search('How many leave days do interns get?', 3));
`,
      checkCode: `if (typeof search !== 'function') {
  ai.check('defines a function named search', false, 'Define function search(query, k).');
} else {
  for (const q of ['How many leave days do interns get?', 'My bike shows error E1042', 'Where should I keep API keys?']) {
    ai.checkEqual(\`top 3 for "\${q}"\`, search(q, 3), ai.nearest(q, { k: 3 }).map((r) => r.id));
  }
  ai.check('returns exactly k results', Array.isArray(search('refund', 2)) && search('refund', 2).length === 2, 'search(q, 2) should return 2 ids.');
}`,
      hints: [
        'Use ai.passages.map(...) to build { id, score } objects.',
        'The score of a passage is `ai.cosineSimilarity(q, ai.embed(p.heading + \'. \' + p.text))`, where `q = ai.embed(query)` is computed once, before the loop.',
        'Sort with (a, b) => b.score - a.score, then .slice(0, k).map((r) => r.id).',
      ],
      solution: {
        explanation: 'Embed once, score every passage, sort descending, take k. A vector database does the same thing, but uses an index to avoid scoring every item.',
        code: `function search(query, k) {
  const q = ai.embed(query);
  return ai.passages
    .map((p) => ({ id: p.id, score: ai.cosineSimilarity(q, ai.embed(\`\${p.heading}. \${p.text}\`)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((r) => r.id);
}

console.log(search('How many leave days do interns get?', 3));
`,
      },
    },
    {
      id: 'emb-fix-farthest',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the search returns nonsense',
      task: 'This search is supposed to return the 3 passages most similar to the question, but for "How many leave days do interns get?" it returns passages about brakes and API keys. Find and fix the bug.',
      inputs: 'The code below.',
      expected: 'search() returns the same ids as ai.nearest(query, { k }).',
      starter: `function search(query, k) {
  const q = ai.embed(query);
  return ai.passages
    .map((p) => ({ id: p.id, score: ai.cosineSimilarity(q, ai.embed(\`\${p.heading}. \${p.text}\`)) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, k)
    .map((r) => r.id);
}

console.log(search('How many leave days do interns get?', 3));
`,
      checkCode: `if (typeof search !== 'function') {
  ai.check('defines a function named search', false, 'Keep the function named search.');
} else {
  for (const q of ['How many leave days do interns get?', 'The battery will not charge']) {
    ai.checkEqual(\`top 3 for "\${q}"\`, search(q, 3), ai.nearest(q, { k: 3 }).map((r) => r.id));
  }
}`,
      hints: ['The scoring is correct. Look at what order the results end up in.', 'a.score - b.score sorts from smallest to largest. Which do you want first?'],
      solution: {
        explanation: 'The sort was ascending, so the **least** similar passages came first. With cosine similarity, higher means more similar: sort with `(a, b) => b.score - a.score`.',
        code: `function search(query, k) {
  const q = ai.embed(query);
  return ai.passages
    .map((p) => ({ id: p.id, score: ai.cosineSimilarity(q, ai.embed(\`\${p.heading}. \${p.text}\`)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((r) => r.id);
}

console.log(search('How many leave days do interns get?', 3));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What is an embedding?',
      options: [
        { text: 'A list of numbers, produced by a model, that represents the meaning of a text', correct: true, explain: 'Yes — a vector whose position (direction) reflects meaning.' },
        { text: 'A compressed copy of the text that can be turned back into the original words', explain: 'No — it is not designed to be reversible; it keeps meaning, not exact wording. (Research has shown short texts can sometimes be partly reconstructed from their embeddings, so treat embeddings of private text as sensitive data.)' },
        { text: 'The list of token IDs the tokenizer produced', explain: 'Token IDs are the input to the model. The embedding is the vector the model outputs.' },
      ],
    },
    {
      question: 'Your documents were embedded with model A. Can you search them with queries embedded by model B?',
      options: [
        { text: 'Yes, if both models output the same number of dimensions', explain: 'Same length doesn\'t mean same meaning per position — the two models arrange meaning differently.' },
        { text: 'No — re-embed the documents with model B, or keep using model A for queries', correct: true, explain: 'Queries and documents must come from the same model to be comparable.' },
        { text: 'Yes, as long as you normalize both vectors', explain: 'Normalization fixes length, not the fact that the two spaces are unrelated.' },
      ],
    },
    {
      question: 'Why might embedding search alone struggle with the query "error E1042"?',
      options: [
        { text: 'Codes like E1042 carry little everyday meaning, so exact matching (keyword search) is often more reliable', correct: true, explain: 'Right — this is why production systems often combine keyword and vector search (hybrid search).' },
        { text: 'Embedding models cannot process numbers at all', explain: 'They can process them; codes just aren\'t represented as precisely as everyday words.' },
        { text: 'The query is too short to embed', explain: 'Short texts embed fine — even single words.' },
      ],
    },
    {
      question: '"What do engineers earn?" retrieves the confidential salary-bands passage. What does this show?',
      options: [
        { text: 'The embedding model is broken', explain: 'It is working perfectly — the passage really is the closest in meaning.' },
        { text: 'Similarity search ignores permissions, so access control must filter what can be retrieved', correct: true, explain: 'Exactly. Retrieval must be filtered by the user\'s permissions (Access Control in RAG).' },
        { text: 'Confidential documents should be embedded with a different model', explain: 'A different model would still find them. The fix is filtering by permission, not hiding by model.' },
      ],
    },
    {
      question: 'In a 2D plot of embeddings, two passages appear right next to each other. What can you conclude?',
      options: [
        { text: 'They are certainly the most similar pair', explain: 'Not certain — a 2D projection loses most of the information in 384 dimensions.' },
        { text: 'Probably related, but check their cosine similarity on the full vectors', correct: true, explain: 'Yes — projections are for intuition; scores on the full vectors are what search uses.' },
        { text: 'They contain the same words', explain: 'Embeddings reflect meaning, not shared words; and the plot is only an approximation anyway.' },
      ],
    },
  ],

  /** Numeric claims in the lesson, recomputed by tests with the engine. */
  checks: [
    { id: 'mean-pool', compute: () => normalize(mean([[1, 3], [3, 1]])), expected: [0.7071, 0.7071], tolerance: 1e-4 },
    { id: 'toy-dog-puppy', compute: () => [cosineSimilarity([0.9, 0.8], [0.85, 0.9]), cosineSimilarity([0.9, 0.8], [-0.7, 0.6])], expected: [0.996, -0.135], tolerance: 0.001 },
    { id: 'storage', compute: () => [384 * 4, 384 * 4 * 1e6, 3072 * 4 * 1e6], expected: [1536, 1.536e9, 1.2288e10], tolerance: 0 },
    { id: 'predict-money-back', compute: () => nearestId('How do I get my money back?'), expected: 'faq-refunds' },
    { id: 'keyword-money-back', compute: () => createBM25(allPassages()).search('How do I get my money back?', 1)[0].id, expected: 'handbook-interns' },
    {
      id: 'real-similarities',
      compute: async () => {
        const s = await loadAcmeEmbeddings();
        return [s.similarity('dog', 'puppy'), s.similarity('car', 'truck'), s.similarity('dog', 'car')];
      },
      expected: [0.8, 0.69, 0.48],
      tolerance: 0.01,
    },
    {
      id: 'lowest-pair',
      compute: async () => {
        const s = await loadAcmeEmbeddings();
        const items = s.entries.filter((e) => e.kind !== 'vocab');
        let min = 1;
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) min = Math.min(min, cosineSimilarity(items[i].vector, items[j].vector));
        return min;
      },
      expected: -0.2,
      tolerance: 0.01,
    },
    {
      id: 'dog-first-five',
      compute: async () => (await loadAcmeEmbeddings()).embed('dog').vector.slice(0, 5),
      expected: [-0.053, 0.014, 0.0078, 0.0686, -0.0779],
      tolerance: 0.0001,
    },
    {
      id: 'money-back-scores',
      compute: async () => {
        const s = await loadAcmeEmbeddings();
        return s.nearest(s.embed('How do I get my money back?').vector, { k: 2 }).map((r) => r.score);
      },
      expected: [0.45, 0.378],
      tolerance: 0.001,
    },
  ],
};
