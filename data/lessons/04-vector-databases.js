// Lesson #20 — Vector Databases.

import { createVectorStore } from '../../engine/search/vector-store.js';
import { traceVectorSearch } from '../../engine/search/vector-trace.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { allPassages } from '../acme/corpus.js';

const meta = () => new Map(allPassages().map((p) => [p.id, p]));
const searchItems = async () => {
  const s = await loadAcmeEmbeddings();
  const m = meta();
  return {
    store: s,
    items: s.entries.filter((e) => e.kind === 'passage').map((e) => ({ id: e.id, vector: Array.from(e.vector), metadata: { department: m.get(e.id).department, type: m.get(e.id).type, access: m.get(e.id).access } })),
  };
};
const trace = async (query, k, filter) => {
  const { store, items } = await searchItems();
  return traceVectorSearch({ items, queryVector: store.embed(query).vector, k, filter, queryLabel: query }).result;
};

export default {
  id: 'vector-databases',
  topic: 20,
  title: 'Vector Databases',
  track: 'rag',
  level: 'beginner',
  module: 4,
  minutes: 30,
  summary: 'A vector database stores items with their embeddings and metadata, and quickly returns the items closest in meaning to a query — optionally restricted by filters. It is the "retrieval" engine of RAG.',
  objectives: [
    'Describe what a vector database stores and the operations it offers.',
    'Explain brute-force search, why it stops scaling, and what an index trades away.',
    'Combine similarity search with metadata filters, and estimate storage and compute.',
  ],
  prerequisites: ['embeddings', 'cosine-similarity', 'chunking-strategies'],
  related: ['pgvector', 'hnsw-indexes', 'metadata-filtering', 'access-control-rag', 'hybrid-search', 'quantization'],
  keyTerms: [
    { term: 'vector database', definition: 'A database specialised in storing vectors with metadata and finding the ones nearest to a query vector.' },
    { term: 'nearest-neighbour search', definition: 'Finding the stored vectors closest to a query vector by some similarity measure.' },
    { term: 'brute-force search', definition: 'Comparing the query with every stored vector. Exact, but its cost grows with the number of items.' },
    { term: 'approximate nearest neighbour', definition: 'Search that uses an index to examine only a small part of the data, returning very close — but not always the exact — nearest items.' },
    { term: 'metadata', definition: 'Ordinary facts stored with each vector, such as department, document type, year or access level, used for filtering.' },
    { term: 'top-k', definition: 'The k most similar items returned for a query.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'A normal library shelves books by author or subject. Imagine a library that instead shelves passages **by meaning**: passages about refunds sit together, passages about leave sit together. Ask "How do I get my money back?" and the librarian walks straight to the refund shelf and hands you the 5 closest passages.' },
      { type: 'p', text: 'That is a [[vector database]]: it stores each passage with its embedding, and answers "give me the k closest to this query" fast. It can also say "only from the HR shelf".' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Vector search can be added to databases you already use (for example Postgres with an extension — see [pgvector](#/lesson/pgvector)) or run in a dedicated vector database product. The ideas below are the same for both.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Each record has three parts:' },
      {
        type: 'table',
        head: ['Part', 'Example (an Acme passage)', 'Used for'],
        rows: [
          ['id', 'handbook-interns', 'Refer to the record; cite it'],
          ['vector', '384 numbers from the embedding model', 'Similarity search'],
          ['[[metadata]]', 'department: HR, type: handbook, access: internal', 'Filtering, permissions, display (and the text itself, or a pointer to it)'],
        ],
      },
      { type: 'p', text: 'Typical operations: **add** (upsert) items, **search** (return the [[top-k]] nearest to a query vector, optionally with a metadata filter), **delete**, and **update**. A search returns ids, scores and metadata — the app then fetches the text for the prompt.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'A relational database finds rows by exact values ("department = HR"), not by meaning. You could store embeddings in any table and compare them yourself, as the playground does, but at scale you need three things a vector database provides: **fast nearest-neighbour search**, **filtering combined with similarity**, and the usual database features — persistence, updates, concurrency, backups.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The interns question is searched with the filter **department = Support** (8 of the 29 Acme passages). What comes back first?',
        checkId: 'filtered',
        options: [
          { text: 'The interns leave passage — it is the best match overall', explain: 'It is in the HR department, so the filter excludes it before any comparison.' },
          { text: 'The best match among Support passages only — a weak match, because nothing there is about leave', correct: true, explain: 'Right: only 8 items are compared, and the top result is a support ticket (refund not received) with a score of only 0.09. A filter restricts the pool; it cannot make a bad pool good.' },
          { text: 'Nothing — filters and vectors can\u2019t be combined', explain: 'Combining them is a core feature.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'The simplest search is **[[brute-force search|brute force]]**: compare the query with every vector. It is exact and easy — and the cost grows linearly with the data:' },
      {
        type: 'worked',
        title: 'What brute force costs',
        checkId: 'cost',
        steps: [
          { text: 'The 29 Acme passages: comparisons per query', value: '29' },
          { text: '1,000,000 chunks × 384 dimensions: multiply-adds per query', value: '384,000,000' },
          { text: 'Memory for 1,000,000 vectors at 4 bytes per number', value: '1.536 GB' },
          { text: 'The same vectors stored as 8-bit numbers', value: '0.384 GB' },
        ],
        result: 'A few hundred million operations per query is feasible but slow under heavy traffic; at 100 million chunks it is not. Indexes exist to avoid comparing against everything.',
      },
      {
        type: 'list',
        items: [
          '**Indexes ([[approximate nearest neighbour]] search).** Structures such as HNSW graphs ([HNSW Indexes](#/lesson/hnsw-indexes)) or clustering examine only a small fraction of the vectors. They are much faster, but may occasionally miss a true nearest neighbour — a speed/accuracy trade-off measured as recall.',
          '**Metadata filters.** "Only HR", "only 2026", "only documents this user may see". With the filter in the table below, fewer items are compared; engines must combine the filter with the index carefully, or an over-restrictive filter returns too few results.',
          '**Memory and quantization.** Vectors dominate storage; storing them with fewer bits shrinks them with a small accuracy cost ([Quantization](#/lesson/quantization)).',
          '**Freshness.** New or changed documents must be re-embedded and re-indexed; stale vectors return stale answers.',
        ],
      },
      {
        type: 'table',
        caption: 'The interns query against the 29 Acme passages, with different filters.',
        head: ['Filter', 'Items compared', 'Best result (score)'],
        rows: [
          ['none', '29', 'Leave for interns (0.778)'],
          ['department = HR', '8', 'Leave for interns (0.778)'],
          ['department = Product', '9', 'Battery care and storage (0.141)'],
        ],
      },
      { type: 'label', kind: 'precomputed' },
      { type: 'callout', kind: 'warning', title: 'Similarity is not permission', text: 'A vector search will happily return the confidential salary-bands passage if it is the closest match. Access control must be applied as a filter on every query ([Access Control in RAG](#/lesson/access-control-rag)).' },
    ],
    visual: [
      { type: 'p', text: 'Search the 29 Acme passages. Pick a filter and watch which items are struck out before any comparison. Ask the interns question with "department = Product" to see a filter producing a poor result.' },
      { type: 'viz', id: 'vector-db' },
    ],
    code: [
      { type: 'p', text: '`ai.createVectorStore()` is a small in-memory vector database: `add`, `search` with an optional metadata filter.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'vdb-basic',
            title: 'Build and query a store',
            description: 'Add the Acme passages, then search with and without a filter.',
            code: `const store = ai.createVectorStore();
for (const p of ai.passages) {
  store.add({ id: p.id, vector: ai.embed(\`\${p.heading}. \${p.text}\`), text: p.text, metadata: { department: p.department, type: p.type, access: p.access } });
}
console.log('items stored:', store.size);

const q = ai.embed('How many leave days do interns get?');
const show = (label, results) => console.log(label.padEnd(22), results.map((r) => r.id + ' ' + r.score.toFixed(3)).join(' | '));
show('no filter:', store.search(q, { k: 3 }));
show('department = Support:', store.search(q, { k: 3, filter: (m) => m.department === 'Support' }));
show('not confidential:', store.search(q, { k: 3, filter: (m) => m.access !== 'hr' }));
`,
          },
          {
            id: 'vdb-salary',
            title: 'Similarity is not permission',
            description: 'The salary passage is retrievable unless you filter it out.',
            code: `const store = ai.createVectorStore();
for (const p of ai.passages) store.add({ id: p.id, vector: ai.embed(\`\${p.heading}. \${p.text}\`), metadata: { access: p.access } });
const q = ai.embed('What do engineers earn?');

console.log('anyone:       ', store.search(q, { k: 1 }).map((r) => r.id));
const intern = { allowed: ['all'] };
console.log('intern filter:', store.search(q, { k: 1, filter: (m) => intern.allowed.includes(m.access) }).map((r) => r.id));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the core of a brute-force store:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `search(query, { k = 5, filter } = {}) {
  return items
    .filter((x) => !filter || filter(x.metadata))
    .map((x) => ({ id: x.id, score: cosine(query, x.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}`,
        notes: [
          { line: 3, text: 'Filter **first**, then score: filtered-out items are never compared, and can never appear in the results.' },
          { line: 4, text: 'One cosine similarity per remaining item — the brute-force cost.' },
          { line: 5, text: 'Highest score first, then keep the top k.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Option', 'Good for', 'Watch out for'],
        rows: [
          ['Vectors in your existing database (e.g. Postgres + extension)', 'One system, transactions, joins, filters in SQL; moderate scale', 'Very large collections may need tuning'],
          ['A dedicated vector database', 'Large scale, advanced indexing and features', 'Another system to run, secure and keep in sync'],
          ['In-memory / library index', 'Prototypes, small data, offline apps', 'No persistence or concurrency by default'],
          ['Brute force', 'Up to tens of thousands of items; always exact', 'Cost grows linearly'],
        ],
      },
      { type: 'p', text: 'Start simple. For a few thousand chunks, brute force is fast and exact; reach for an index when measured latency requires it — and check its recall.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Filtering after the search** (take the top 5, then drop the ones the user may not see) — you can end up with none. Filter first, or use a database that filters inside the search.',
          '**No access-control filter** — similarity is not permission.',
          '**Mixing embedding models** in one collection, or querying with a different model than the one used to index.',
          '**Never re-indexing** changed documents.',
          '**Assuming an index returns the exact nearest items** — approximate search trades accuracy for speed; measure recall.',
          '**Storing only vectors** — without ids and metadata you can\u2019t cite, filter or display anything.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A vector database stores ids, vectors and metadata and returns the top-k nearest to a query, optionally filtered.',
          'Brute force is exact but linear in the data size; indexes make search fast by being approximate.',
          'Apply filters (including permissions) before ranking, so excluded items can never be returned.',
          'Vectors take memory: items × dimensions × bytes per number — fewer bits shrink them.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'vdb-parts',
      type: 'predict',
      difficulty: 'easy',
      title: 'What is stored?',
      task: 'What does a vector database store for each item?',
      expected: 'The parts of a record.',
      options: [
        { text: 'An id, the embedding vector and metadata', correct: true, why: 'Plus (usually) the text or a pointer to it.' },
        { text: 'Only the vector', why: 'Without ids and metadata you can\u2019t identify, filter or cite results.' },
        { text: 'Only the original text', why: 'That is an ordinary text store; there would be nothing to search by meaning.' },
      ],
      hints: ['What do you need to search, to filter and to cite?'],
      solution: { explanation: 'id, vector, metadata (and the text or a reference to it).' },
    },
    {
      id: 'vdb-comparisons',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Comparisons with a filter',
      task: 'A brute-force search with the filter **department = HR** over the 29 Acme passages: how many items are compared with the query?',
      expected: 'A whole number.',
      answer: 8,
      tolerance: 0,
      verify: async () => (await trace('How many leave days do interns get?', 3, { field: 'department', value: 'HR' })).comparisons,
      hints: ['Only items passing the filter are compared.'],
      solution: { explanation: '**8** — the HR passages. The other 21 are never scored.' },
    },
    {
      id: 'vdb-ops',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Brute-force operations',
      task: 'Searching 500,000 vectors of 768 dimensions by brute force: how many multiply-add operations does one query need (comparisons × dimensions)?',
      expected: 'A number of operations.',
      answer: 384000000,
      tolerance: 0,
      verify: () => 500000 * 768,
      hints: ['One multiply-add per dimension per stored vector.'],
      solution: { explanation: '500,000 × 768 = **384,000,000** (the same as 1,000,000 × 384). Normalising the vectors in advance lets you skip the division per comparison.' },
    },
    {
      id: 'vdb-storage',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Memory for the vectors',
      task: '2,000,000 chunks embedded with a **768-dimension** model, stored as 32-bit floats (4 bytes). How many **GB** (10⁹ bytes) do the vectors take?',
      expected: 'GB.',
      answer: 6.144,
      tolerance: 0.001,
      verify: () => (2000000 * 768 * 4) / 1e9,
      hints: ['2,000,000 × 768 × 4 bytes.'],
      solution: { explanation: '2,000,000 × 768 × 4 = 6,144,000,000 bytes = **6.144 GB** (about 1.5 GB if stored as 8-bit numbers).' },
    },
    {
      id: 'vdb-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Build a filtered search',
      task: 'Write `search(items, query, k, filter)`. `items` is an array of `{ id, vector, metadata }`. Apply `filter(metadata)` first (if given), score the rest with `ai.cosineSimilarity`, and return the top `k` as `{ id, score }`, best first.',
      expected: 'Filtered items are never returned, even when they are the best match.',
      starter: `function search(items, query, k, filter) {
  // your code here
}

const items = [
  { id: 'a', vector: [1, 0], metadata: { dept: 'HR' } },
  { id: 'b', vector: [0.9, 0.1], metadata: { dept: 'IT' } },
  { id: 'c', vector: [0, 1], metadata: { dept: 'IT' } },
];
console.log(search(items, [1, 0], 2, (m) => m.dept === 'IT'));
`,
      checkCode: `if (typeof search !== 'function') ai.check('defines search()', false, 'Define function search(items, query, k, filter).');
else {
  const items = [
    { id: 'a', vector: [1, 0], metadata: { dept: 'HR' } },
    { id: 'b', vector: [0.9, 0.1], metadata: { dept: 'IT' } },
    { id: 'c', vector: [0, 1], metadata: { dept: 'IT' } },
  ];
  ai.checkEqual('no filter: best first', search(items, [1, 0], 2).map((r) => r.id), ['a', 'b']);
  ai.checkEqual('filtered items never appear', search(items, [1, 0], 2, (m) => m.dept === 'IT').map((r) => r.id), ['b', 'c']);
  ai.checkEqual('k larger than the pool', search(items, [1, 0], 10, (m) => m.dept === 'HR').map((r) => r.id), ['a']);
  const r = search(items, [1, 0], 1);
  ai.checkClose('scores are cosine similarities', r[0].score, 1, 1e-9);
}`,
      hints: ['items.filter((x) => !filter || filter(x.metadata))', 'map to { id, score: ai.cosineSimilarity(query, x.vector) }', 'sort descending and slice(0, k)'],
      solution: {
        explanation: 'Filter, score, sort, slice — the same four steps as the visualization.',
        code: `function search(items, query, k, filter) {
  return items
    .filter((x) => !filter || filter(x.metadata))
    .map((x) => ({ id: x.id, score: ai.cosineSimilarity(query, x.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const items = [
  { id: 'a', vector: [1, 0], metadata: { dept: 'HR' } },
  { id: 'b', vector: [0.9, 0.1], metadata: { dept: 'IT' } },
  { id: 'c', vector: [0, 1], metadata: { dept: 'IT' } },
];
console.log(search(items, [1, 0], 2, (m) => m.dept === 'IT'));
`,
      },
    },
    {
      id: 'vdb-fix-postfilter',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the filter leaves too few results',
      task: 'Users in Support asking about orders sometimes get **zero** results even though plenty of Support items exist. `searchFor` takes the top `k` overall and *then* removes items the user may not see. Filter **before** ranking.',
      expected: 'searchFor returns k results from the allowed pool whenever it has at least k items.',
      starter: `function searchFor(items, query, k, allowed) {
  const ranked = items
    .map((x) => ({ id: x.id, dept: x.metadata.dept, score: ai.cosineSimilarity(query, x.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
  return ranked.filter((r) => r.dept === allowed);
}

const items = [
  { id: 'h1', vector: [1, 0], metadata: { dept: 'HR' } },
  { id: 'h2', vector: [0.95, 0.05], metadata: { dept: 'HR' } },
  { id: 's1', vector: [0.5, 0.5], metadata: { dept: 'Support' } },
  { id: 's2', vector: [0.4, 0.6], metadata: { dept: 'Support' } },
];
console.log(searchFor(items, [1, 0], 2, 'Support').map((r) => r.id));
`,
      checkCode: `if (typeof searchFor !== 'function') ai.check('defines searchFor()', false, 'Keep the function name.');
else {
  const items = [
    { id: 'h1', vector: [1, 0], metadata: { dept: 'HR' } },
    { id: 'h2', vector: [0.95, 0.05], metadata: { dept: 'HR' } },
    { id: 's1', vector: [0.5, 0.5], metadata: { dept: 'Support' } },
    { id: 's2', vector: [0.4, 0.6], metadata: { dept: 'Support' } },
  ];
  ai.checkEqual('returns k allowed results', searchFor(items, [1, 0], 2, 'Support').map((r) => r.id), ['s1', 's2']);
  ai.checkEqual('never returns other departments', searchFor(items, [1, 0], 3, 'HR').map((r) => r.id), ['h1', 'h2']);
}`,
      hints: ['What does .slice(0, k) do before the filter runs?', 'Move the filter to the start of the chain.'],
      solution: {
        explanation: 'Post-filtering discards results after the cut-off, so the top k may contain none the user may see. Filter first, then rank.',
        code: `function searchFor(items, query, k, allowed) {
  return items
    .filter((x) => x.metadata.dept === allowed)
    .map((x) => ({ id: x.id, dept: x.metadata.dept, score: ai.cosineSimilarity(query, x.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const items = [
  { id: 'h1', vector: [1, 0], metadata: { dept: 'HR' } },
  { id: 'h2', vector: [0.95, 0.05], metadata: { dept: 'HR' } },
  { id: 's1', vector: [0.5, 0.5], metadata: { dept: 'Support' } },
  { id: 's2', vector: [0.4, 0.6], metadata: { dept: 'Support' } },
];
console.log(searchFor(items, [1, 0], 2, 'Support').map((r) => r.id));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What makes brute-force search stop scaling?',
      options: [
        { text: 'Its cost grows linearly with the number of stored vectors', correct: true, explain: 'Every query compares against everything.' },
        { text: 'It is inaccurate', explain: 'It is exact.' },
        { text: 'It cannot use filters', explain: 'It can.' },
      ],
    },
    {
      question: 'What do approximate nearest-neighbour indexes trade away?',
      options: [
        { text: 'A little accuracy (they may miss a true nearest neighbour) for much more speed', correct: true, explain: 'Measured as recall.' },
        { text: 'Nothing — they are exact and faster', explain: 'They give up exactness.' },
        { text: 'Metadata filtering', explain: 'Filtering is supported (with care).' },
      ],
    },
    {
      question: 'Why apply a permission filter before ranking?',
      options: [
        { text: 'Excluded items must never be returned, and filtering after the cut-off can leave too few (or no) results', correct: true, explain: 'Filter first.' },
        { text: 'It makes the embeddings smaller', explain: 'It doesn\u2019t change embeddings.' },
        { text: 'It is faster to code', explain: 'Correctness is the reason.' },
      ],
    },
    {
      question: 'The query "What do engineers earn?" returns the confidential salary passage. What does this show?',
      options: [
        { text: 'Similarity search ignores permissions — access control must be a filter on every query', correct: true, explain: 'The passage really is the closest in meaning.' },
        { text: 'The embedding model is broken', explain: 'It worked as designed.' },
        { text: 'Confidential files should have no embeddings', explain: 'They may be needed for authorised users; filter instead.' },
      ],
    },
  ],

  checks: [
    {
      id: 'filtered',
      compute: async () => {
        const r = await trace('How many leave days do interns get?', 3, { field: 'department', value: 'Support' });
        return [r.comparisons, r.top[0].id, +r.top[0].score.toFixed(3)];
      },
      expected: [8, 'ticket-4502', 0.093],
      tolerance: 0.002,
    },
    {
      id: 'cost',
      compute: () => [29, 1_000_000 * 384, (1_000_000 * 384 * 4) / 1e9, (1_000_000 * 384) / 1e9],
      expected: [29, 384000000, 1.536, 0.384],
      tolerance: 1e-9,
    },
    {
      id: 'filters-table',
      compute: async () => {
        const out = [];
        for (const f of [null, { field: 'department', value: 'HR' }, { field: 'department', value: 'Product' }]) {
          const r = await trace('How many leave days do interns get?', 1, f);
          out.push([r.comparisons, r.top[0].id, +r.top[0].score.toFixed(3)]);
        }
        return out;
      },
      expected: [[29, 'handbook-interns', 0.778], [8, 'handbook-interns', 0.778], [9, 'trail-battery-care', 0.141]],
      tolerance: 0.002,
    },
    {
      id: 'store-api',
      compute: () => {
        const s = createVectorStore();
        s.add({ id: 'a', vector: [1, 0], metadata: { x: 1 } });
        s.add({ id: 'b', vector: [0, 1], metadata: { x: 2 } });
        return [s.size, s.search([1, 0], { k: 1 })[0].id, s.search([1, 0], { k: 5, filter: (m) => m.x === 2 }).map((r) => r.id)];
      },
      expected: [2, 'a', ['b']],
    },
  ],
};
