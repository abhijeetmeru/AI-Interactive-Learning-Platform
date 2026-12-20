// Lesson #30 — pgvector.

import { createVectorStore } from '../../engine/search/vector-store.js';
import { cosineSimilarity, euclidean, dot } from '../../engine/math/vector.js';
import { loadAcmeSearch } from '../../engine/search/acme-search.js';

/** pgvector's three distances for two vectors, computed the way the operators define them. */
const pgDistances = (a, b) => ({ l2: euclidean(a, b), negInner: -dot(a, b), cosine: 1 - cosineSimilarity(a, b) });
const vectorBytes = (dims) => 4 * dims + 8;

export default {
  id: 'pgvector',
  topic: 30,
  title: 'pgvector',
  track: 'rag',
  level: 'intermediate',
  module: 7,
  minutes: 35,
  summary: 'pgvector is an open-source extension that adds a vector column type and nearest-neighbour search to Postgres, so your embeddings live next to the rest of your data and can be searched, filtered and joined with ordinary SQL.',
  objectives: [
    'Create a vector column, insert embeddings and run a nearest-neighbour query with the right distance operator.',
    'Convert pgvector distances to similarities, and estimate how much storage vectors need.',
    'Decide when exact search is enough and when to add an HNSW index, and read the official Python and Node examples.',
  ],
  prerequisites: ['vector-databases', 'cosine-similarity', 'embeddings'],
  related: ['hnsw-indexes', 'metadata-filtering', 'hybrid-search', 'quantization', 'access-control-rag'],
  keyTerms: [
    { term: 'pgvector', definition: 'An open-source Postgres extension that adds vector types, distance operators and approximate-nearest-neighbour indexes.' },
    { term: 'distance operator', definition: 'An SQL operator that measures how far apart two vectors are: <-> (Euclidean), <#> (negative inner product), <=> (cosine distance).' },
    { term: 'cosine distance', definition: '1 minus the cosine similarity. 0 means the same direction; larger means less similar.' },
    { term: 'exact search', definition: 'Comparing the query with every row, so no true neighbour is ever missed. The default in pgvector until you add an index.' },
    { term: 'HNSW index', definition: 'A layered-graph index for approximate nearest-neighbour search (explained in the next lesson).' },
    { term: 'half-precision vector', definition: 'A vector stored with 16-bit numbers (type halfvec) instead of 32-bit, halving the storage.' },
  ],
  checked: [
    {
      subject: 'pgvector (Postgres extension) and its official Python and Node.js client libraries',
      version: 'README of the project main branch, which points to v0.8.7 for iterative scans',
      date: '2026-12-20',
      source: 'https://github.com/pgvector/pgvector',
    },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Your company already keeps customers, orders and products in a Postgres database. You add a column of embeddings to the products table, then ask: "which 5 rows are closest in meaning to this question?" — with one line of SQL, **in the same database**, able to join to the orders table and respect the same permissions.' },
      { type: 'p', text: 'That is [[pgvector]]: `ORDER BY embedding <=> $query LIMIT 5`. No second system to run, back up and keep in sync.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'pgvector is one of many ways to search vectors. Dedicated vector databases exist too, and the ideas in this module apply to all of them. pgvector is a good first choice when you already run Postgres and your collection is not enormous.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Postgres is a general-purpose relational database. The **pgvector extension** teaches it three new things:' },
      {
        type: 'list',
        items: [
          'A **column type** for embeddings: `vector(384)` stores 384 numbers. There are also `halfvec` (16-bit numbers), `bit` (binary) and `sparsevec` (mostly-zero vectors).',
          '**Distance operators** for comparing vectors inside SQL: `<->`, `<#>` and `<=>` (and a few more).',
          '**Index types** (HNSW and IVFFlat) that make nearest-neighbour search fast by being approximate.',
        ],
      },
      { type: 'p', text: 'Everything else is ordinary Postgres: transactions, backups, `WHERE` clauses, `JOIN`s, roles and row-level security. That is the main reason to choose it.' },
      {
        type: 'table',
        caption: 'The three distance operators you will use most (from the pgvector documentation).',
        head: ['Operator', 'Measures', 'Use it with', 'Convert to a similarity'],
        rows: [
          ['<->', 'Euclidean (straight-line) distance', 'vectors where length matters', 'smaller distance = more similar'],
          ['<#>', 'Negative inner product', 'normalised vectors (inner product = cosine)', 'multiply by −1'],
          ['<=>', 'Cosine distance', 'most text embeddings', 'similarity = 1 − distance'],
        ],
      },
      { type: 'p', text: 'Why is the inner product **negative**? Postgres can only use an index to read results in ascending order, and a bigger inner product means *more* similar. Negating it makes "most similar" come out first — the docs note this.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'The previous module showed that a vector database needs three things: fast nearest-neighbour search, filters combined with similarity, and the normal database features. Putting vectors in Postgres gets you the third for free, and most of the second:' },
      {
        type: 'list',
        items: [
          '**One source of truth.** The document row and its embedding are updated in the same transaction, so they cannot drift apart.',
          '**Filters are just SQL.** `WHERE department = \'HR\'` and `ORDER BY embedding <=> $1` in one query, with joins to permission tables.',
          '**Less to operate.** Backups, replication, monitoring and access control you already have.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'pgvector returns a cosine **distance** of 0.25 for a row. What is the cosine **similarity** of that row to the query?',
        checkId: 'cosine-convert',
        options: [
          { text: '0.25', explain: 'That is the distance. Distance and similarity run in opposite directions.' },
          { text: '0.75', correct: true, explain: 'Cosine distance is defined as 1 − similarity, so similarity = 1 − 0.25 = 0.75.' },
          { text: '−0.25', explain: 'That would be the negated value, which is how the *inner product* operator is reported, not cosine distance.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'There are only a few statements to know. These are taken from the official pgvector documentation:' },
      {
        type: 'code',
        lang: 'sql',
        readOnly: 'SQL — from the pgvector documentation, run it against your own Postgres',
        code: `CREATE EXTENSION vector;

CREATE TABLE items (id bigserial PRIMARY KEY, embedding vector(3));

INSERT INTO items (embedding) VALUES ('[1,2,3]'), ('[4,5,6]');

SELECT * FROM items ORDER BY embedding <-> '[3,1,2]' LIMIT 5;`,
        notes: [
          { line: 1, text: 'Once per database: enable the extension.' },
          { line: 3, text: 'A table with a 3-dimension vector column. Real embeddings use many more dimensions (this course\'s model has 384).' },
          { line: 5, text: 'Vectors are written as text like \'[1,2,3]\'.' },
          { line: 7, text: 'Nearest neighbours: order by distance and take the first 5. Without an index this compares the query with every row.' },
        ],
      },
      { type: 'p', text: '**Exact by default.** Without an index, pgvector scans every row and returns the true nearest neighbours — "perfect recall", in the docs\' words. That is fine for thousands of rows. When it gets slow you add an **approximate index**, which trades a little recall for speed, and — unlike most database indexes — can change which rows a query returns.' },
      {
        type: 'code',
        lang: 'sql',
        readOnly: 'SQL — from the pgvector documentation',
        code: `CREATE INDEX ON items USING hnsw (embedding vector_cosine_ops);

SET hnsw.ef_search = 100;

SELECT * FROM items WHERE category_id = 123 ORDER BY embedding <=> '[3,1,2]' LIMIT 5;`,
        notes: [
          { line: 1, text: 'Build an HNSW index for cosine distance. Use `vector_l2_ops` for `<->` and `vector_ip_ops` for `<#>`: an index only helps the operator it was built for.' },
          { line: 3, text: '`ef_search` is the search-time beam width (default 40). A higher value gives better recall and slower queries. The next lesson explains why.' },
          { line: 5, text: 'Filters are ordinary `WHERE` clauses. How they interact with an approximate index is the subject of [Metadata Filtering](#/lesson/metadata-filtering).' },
        ],
      },
      { type: 'p', text: '**How much space do vectors take?** The documentation gives the formula:' },
      {
        type: 'worked',
        title: 'Storage for embeddings in pgvector',
        checkId: 'storage',
        steps: [
          { text: 'One 384-dimension `vector`: 4 × 384 + 8 bytes', value: '1,544 bytes' },
          { text: '1,000,000 such rows (vectors only, ignoring the index and your other columns)', value: '1.544 GB' },
          { text: 'The same vectors as `halfvec` (2 bytes per number): 2 × 384 + 8 bytes each', value: '776 bytes' },
          { text: 'A 3,072-dimension `vector`: 4 × 3,072 + 8 bytes', value: '12,296 bytes' },
        ],
        result: 'Half-precision roughly halves the storage. The index is extra: an HNSW index "uses more memory" than the alternative, per the documentation.',
      },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Limits to know',
        text: 'Per the documentation, a `vector` column can hold up to 16,000 dimensions, but an HNSW or IVFFlat **index** on a `vector` column supports up to 2,000 dimensions (`halfvec` indexes go up to 4,000). A 3,072-dimension embedding therefore needs `halfvec` (or fewer dimensions) before it can be indexed. Limits change between releases, so check the docs for your version.',
      },
    ],
    visual: [
      { type: 'p', text: 'The query you would write in SQL is exactly what the vector-database visualization performs: filter, compare, sort, take the first k. Try the interns question with and without a filter.' },
      { type: 'viz', id: 'vector-db' },
    ],
    code: [
      { type: 'p', text: 'The playground cannot connect to Postgres, so it **simulates** the query with the in-memory store you met earlier. Notice how `1 − distance` turns pgvector\'s output back into the similarity you already know.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'pgv-operators',
            title: 'The three operators on one pair',
            description: 'Compute what <->, <#> and <=> would return for two vectors.',
            code: `const a = [1, 2, 3];
const b = [2, 4, 5];

const l2 = Math.hypot(...a.map((x, i) => x - b[i]));          // <->
const negInner = -a.reduce((s, x, i) => s + x * b[i], 0);     // <#>
const cosineSim = ai.cosineSimilarity(a, b);
const cosineDist = 1 - cosineSim;                              // <=>

console.log('<-> Euclidean distance      :', l2.toFixed(4));
console.log('<#> negative inner product  :', negInner);
console.log('<=> cosine distance         :', cosineDist.toFixed(6));
console.log('cosine similarity = 1 - <=> :', (1 - cosineDist).toFixed(6));
`,
          },
          {
            id: 'pgv-query',
            title: 'ORDER BY embedding <=> $1 LIMIT 3',
            description: 'The same nearest-neighbour query over the Acme passages, with a WHERE clause.',
            code: `const store = ai.createVectorStore();
for (const p of ai.passages) {
  store.add({ id: p.id, vector: ai.embed(p.heading + '. ' + p.text), metadata: { department: p.department, access: p.access } });
}
const q = ai.embed('How many leave days do interns get?');

// SELECT id, 1 - (embedding <=> $1) AS similarity FROM passages ORDER BY embedding <=> $1 LIMIT 3;
const rows = store.search(q, { k: 3 }).map((r) => ({ id: r.id, distance: 1 - r.score }));
console.table(rows.map((r) => ({ id: r.id, distance: +r.distance.toFixed(3), similarity: +(1 - r.distance).toFixed(3) })));

// ... WHERE access <> 'hr' ORDER BY ... LIMIT 3;
const allowed = store.search(q, { k: 3, filter: (m) => m.access !== 'hr' });
console.log('without HR-only rows:', allowed.map((r) => r.id));
`,
          },
        ],
      },
      { type: 'p', text: 'Now the real thing. These are the official client examples; they need a running Postgres with the extension, so they are **read-only** here.' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (pip install pgvector psycopg)',
        code: `from pgvector.psycopg import register_vector
from pgvector import Vector

conn.execute('CREATE EXTENSION IF NOT EXISTS vector')
register_vector(conn)

conn.execute('CREATE TABLE items (id bigserial PRIMARY KEY, embedding vector(3))')

embedding = Vector([1, 2, 3])
conn.execute('INSERT INTO items (embedding) VALUES (%s)', (embedding,))

conn.execute('SELECT * FROM items ORDER BY embedding <-> %s LIMIT 5', (embedding,)).fetchall()

conn.execute('CREATE INDEX ON items USING hnsw (embedding vector_l2_ops)')`,
        notes: [
          { line: 4, text: '`conn` is an open Psycopg 3 connection. The extension must exist before the types can be registered.' },
          { line: 5, text: '`register_vector` teaches the driver to send and receive vectors.' },
          { line: 10, text: 'Parameters are passed separately from the SQL, as with any database query (never build SQL by pasting user text).' },
        ],
      },
      {
        type: 'code',
        lang: 'javascript',
        readOnly: 'JavaScript — read-only, run locally with Node (npm install pg pgvector)',
        code: `import pgvector from 'pgvector/pg';

await client.query('CREATE EXTENSION IF NOT EXISTS vector');
await pgvector.registerTypes(client);

await client.query('CREATE TABLE items (id bigserial PRIMARY KEY, embedding vector(3))');

await client.query('INSERT INTO items (embedding) VALUES ($1)', [pgvector.toSql([1, 2, 3])]);

const result = await client.query('SELECT * FROM items ORDER BY embedding <-> $1 LIMIT 5', [pgvector.toSql([1, 2, 3])]);

await client.query('CREATE INDEX ON items USING hnsw (embedding vector_l2_ops)');`,
        notes: [
          { line: 1, text: 'This is the node-postgres example from the official pgvector-node documentation; `client` is a connected `pg` client.' },
          { line: 4, text: '`registerTypes` is how the `pg` driver learns the vector type.' },
          { line: 8, text: '`pgvector.toSql` turns a JavaScript array into the text form Postgres expects.' },
        ],
      },
      { type: 'p', text: 'Keep `ORDER BY ... LIMIT` in your query: the documentation notes that you must combine a distance condition with `ORDER BY` and `LIMIT` for an index to be used.' },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Good for', 'Watch out for'],
        rows: [
          ['Exact search (no index)', 'Up to tens of thousands of rows; perfect recall; simplest', 'Query time grows with the number of rows'],
          ['HNSW index', 'Faster queries at larger scale with high recall', 'Slower builds and more memory (per the docs); results can differ from exact search'],
          ['IVFFlat index', 'Faster builds and lower memory than HNSW', 'Needs data to train on and a sensible number of lists; usually a worse speed–recall trade-off'],
          ['halfvec / quantization', 'Smaller storage and index', 'A small accuracy cost; see [Quantization](#/lesson/quantization)'],
          ['pgvector vs a dedicated vector database', 'pgvector: one system, SQL, transactions. Dedicated: scale-out, specialised features', 'Measure on your own data and workload before deciding'],
        ],
      },
      { type: 'p', text: 'A reasonable path: start with exact search, add an index when measured latency requires it, and check recall afterwards on real queries ([Recall@k](#/lesson/recall-at-k) later in the course).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Using the wrong operator for the index.** An index built with `vector_l2_ops` does not speed up `<=>` queries. Match them.',
          '**Reading a distance as a similarity.** Cosine distance 0.1 is *very* similar; the inner-product operator returns a *negative* number.',
          '**Mixing embedding models** in one column. Vectors from different models are not comparable, and the column\'s dimension is fixed.',
          '**Forgetting the index changes results.** After adding an approximate index the same query can return different rows. Re-check quality, and raise `ef_search` if recall drops.',
          '**Building SQL by string-pasting user input.** Always pass parameters separately.',
          '**Assuming similarity respects permissions.** pgvector will happily return a confidential row if it is the nearest; add the `WHERE` clause (or row-level security).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'pgvector adds a vector type, distance operators and indexes to Postgres; the rest is ordinary SQL.',
          '`<->` Euclidean, `<#>` negative inner product, `<=>` cosine distance. Cosine similarity = 1 − `<=>`.',
          'Exact search is the default and has perfect recall; an HNSW index makes queries faster but approximate.',
          'A `vector` takes 4 × dimensions + 8 bytes; `halfvec` takes 2 × dimensions + 8.',
          'Filters and permissions are `WHERE` clauses — apply them, and measure recall after indexing.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'pgv-operator',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which operator?',
      task: 'Your embeddings come from a text model and you rank by cosine similarity. Which operator orders rows from most to least similar?',
      expected: 'The operator and why.',
      options: [
        { text: 'ORDER BY embedding <=> $1', correct: true, why: 'Cosine distance: smaller is more similar, so ascending order gives the closest first.' },
        { text: 'ORDER BY embedding <-> $1 DESC', why: 'Euclidean distance is not cosine, and DESC would put the *farthest* rows first.' },
        { text: 'ORDER BY embedding <#> $1 DESC', why: '<#> is the *negative* inner product, so it is already arranged for ascending order; DESC would reverse the meaning.' },
      ],
      hints: ['Which operator is documented as cosine distance?', 'Should the smallest distance come first or last?'],
      solution: { explanation: '`<=>` is cosine distance. Ascending order (the default) puts the smallest distance — the most similar row — first.' },
    },
    {
      id: 'pgv-bytes',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Bytes for one embedding',
      task: 'The documentation says a `vector` takes `4 * dimensions + 8` bytes. How many bytes does one **1,536-dimension** vector take?',
      expected: 'Bytes.',
      answer: 6152,
      tolerance: 0,
      verify: () => vectorBytes(1536),
      hints: ['4 × 1,536, then add 8.'],
      solution: { explanation: '4 × 1,536 = 6,144, plus 8 = **6,152** bytes.' },
    },
    {
      id: 'pgv-gb',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Half-precision savings',
      task: '5,000,000 chunks with 768-dimension embeddings. How many **GB** (10⁹ bytes) do the vectors save by using `halfvec` (`2 * dimensions + 8` bytes) instead of `vector`?',
      expected: 'GB saved.',
      answer: 7.68,
      tolerance: 0.01,
      verify: () => (5_000_000 * (vectorBytes(768) - (2 * 768 + 8))) / 1e9,
      hints: ['Work out the bytes per row for each type, subtract, then multiply by 5,000,000.'],
      solution: { explanation: '`vector`: 4 × 768 + 8 = 3,080 bytes. `halfvec`: 2 × 768 + 8 = 1,544 bytes. The difference is 1,536 bytes per row; × 5,000,000 = 7,680,000,000 bytes = **7.68 GB** (the index is extra and not counted here).' },
    },
    {
      id: 'pgv-distances',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Cosine distance',
      task: 'For a = [1, 0] and b = [1, 1], what does `a <=> b` (cosine distance) return? Round to 3 decimals.',
      expected: 'A distance between 0 and 2.',
      answer: 0.293,
      tolerance: 0.001,
      verify: () => pgDistances([1, 0], [1, 1]).cosine,
      hints: ['Cosine similarity is dot ÷ (|a| × |b|) = 1 ÷ (1 × √2).', 'Distance = 1 − similarity.'],
      solution: { explanation: 'Similarity = 1 ÷ √2 ≈ 0.7071, so distance = 1 − 0.7071 = **0.293**.' },
    },
    {
      id: 'pgv-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write a vector literal and a ranking query',
      task: 'Write two helpers. `toVectorLiteral(array)` returns the text pgvector expects, e.g. `[1,2,3]` → `"[1,2,3]"`. `nearestSql(table, k)` returns the parameterised SQL string `SELECT id FROM <table> ORDER BY embedding <=> $1 LIMIT <k>`. The table name will be a fixed value from your own code, but reject anything that is not letters, digits or underscores.',
      expected: 'Both helpers behave as specified, and nearestSql throws on a bad table name.',
      starter: `function toVectorLiteral(values) {
  // your code here
}

function nearestSql(table, k) {
  // your code here
}

console.log(toVectorLiteral([1, 2, 3]));
console.log(nearestSql('items', 5));
`,
      checkCode: `if (typeof toVectorLiteral !== 'function' || typeof nearestSql !== 'function') ai.check('defines both helpers', false, 'Define toVectorLiteral() and nearestSql().');
else {
  ai.checkEqual('vector literal', toVectorLiteral([1, 2, 3]), '[1,2,3]');
  ai.checkEqual('negative and decimal numbers', toVectorLiteral([-0.5, 0.25]), '[-0.5,0.25]');
  ai.checkEqual('query text', nearestSql('items', 5), 'SELECT id FROM items ORDER BY embedding <=> $1 LIMIT 5');
  let threw = false;
  try { nearestSql('items; DROP TABLE items', 5); } catch { threw = true; }
  ai.check('rejects an unsafe table name', threw, 'A table name with a semicolon or spaces must throw.');
  let threwK = false;
  try { nearestSql('items', 0); } catch { threwK = true; }
  ai.check('rejects k below 1', threwK, 'k must be a whole number of at least 1.');
}`,
      hints: ['values.join(\',\') inside square brackets.', 'Test the table name with /^[A-Za-z0-9_]+$/.', 'Check Number.isInteger(k) && k >= 1.'],
      solution: {
        explanation: 'The literal is just the numbers joined by commas inside brackets. The query text is built only from validated pieces; the *query vector itself* stays a `$1` parameter, never pasted into the string.',
        code: `function toVectorLiteral(values) {
  return '[' + values.join(',') + ']';
}

function nearestSql(table, k) {
  if (!/^[A-Za-z0-9_]+$/.test(table)) throw new Error('Unsafe table name');
  if (!Number.isInteger(k) || k < 1) throw new Error('k must be a whole number of at least 1');
  return 'SELECT id FROM ' + table + ' ORDER BY embedding <=> $1 LIMIT ' + k;
}

console.log(toVectorLiteral([1, 2, 3]));
console.log(nearestSql('items', 5));
`,
      },
    },
    {
      id: 'pgv-fix-similarity',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'Fix the bug: a similarity of 0.05',
      task: 'The search page shows "similarity 0.05" for an excellent match. `toSimilarity` receives the value returned by pgvector\'s `<=>` operator. Convert it correctly.',
      expected: 'A distance of 0.05 becomes a similarity of 0.95.',
      starter: `function toSimilarity(cosineDistance) {
  return cosineDistance;
}

console.log(toSimilarity(0.05));
`,
      checkCode: `if (typeof toSimilarity !== 'function') ai.check('defines toSimilarity()', false, 'Keep the function name.');
else {
  ai.checkClose('distance 0.05 is similarity 0.95', toSimilarity(0.05), 0.95, 1e-9);
  ai.checkClose('distance 0 is similarity 1', toSimilarity(0), 1, 1e-9);
  ai.checkClose('distance 1 is similarity 0', toSimilarity(1), 0, 1e-9);
}`,
      hints: ['Cosine distance is defined as 1 minus the similarity.'],
      solution: { explanation: 'The operator returns a *distance* (0 = identical direction). The similarity is 1 − distance.', code: `function toSimilarity(cosineDistance) {
  return 1 - cosineDistance;
}

console.log(toSimilarity(0.05));
` },
    },
    {
      id: 'pgv-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Which setup?',
      task: 'Acme\'s support site has 40,000 FAQ chunks, already stored in Postgres with a `department` and `access` column. Queries come at a few per second. Which setup is the sensible starting point?',
      expected: 'The simplest setup that meets the need.',
      options: [
        { text: 'A `vector(384)` column in the same table, exact search with a `WHERE access = ...` filter, adding an HNSW index only if measured latency is too high', correct: true, why: 'At 40,000 rows and a few queries per second, exact search is accurate and simple, and keeps vectors, filters and permissions in one system.' },
        { text: 'A separate dedicated vector database, with a nightly job copying data over', why: 'Adds a second system and a sync delay for a workload that does not need it; permissions would also have to be duplicated.' },
        { text: 'Store the vectors in a JSON text column and compare them in application code', why: 'Slower, no indexes, and you give up the database doing the work next to the data.' },
      ],
      hints: ['How many rows? How many queries per second?', 'What is the cost of running and syncing a second system?'],
      solution: { explanation: 'Start simple: exact search in the database you already run. Measure before adding an index, and measure recall after.' },
    },
  ],

  quiz: [
    {
      question: 'What does pgvector\'s `<=>` operator return?',
      options: [
        { text: 'Cosine distance (1 − cosine similarity)', correct: true, explain: 'Smaller means more similar.' },
        { text: 'Cosine similarity', explain: 'It returns the distance; convert with 1 − distance.' },
        { text: 'The negative inner product', explain: 'That is `<#>`.' },
      ],
    },
    {
      question: 'Without an index, what does a pgvector nearest-neighbour query do?',
      options: [
        { text: 'Compares the query with every row and returns the true nearest neighbours', correct: true, explain: 'Exact search, with perfect recall.' },
        { text: 'Returns approximate results', explain: 'Only after you add an approximate index.' },
        { text: 'Refuses to run', explain: 'It runs, just slower on big tables.' },
      ],
    },
    {
      question: 'You built an HNSW index with `vector_l2_ops`. Which query can it speed up?',
      options: [
        { text: '`ORDER BY embedding <-> $1 LIMIT 5`', correct: true, explain: 'The operator class must match the operator.' },
        { text: '`ORDER BY embedding <=> $1 LIMIT 5`', explain: 'That needs an index built with `vector_cosine_ops`.' },
        { text: 'Any distance query, because indexes are general', explain: 'The operator class decides which operator an index serves.' },
      ],
    },
    {
      question: 'How many bytes does one 384-dimension `vector` take, according to the documentation?',
      options: [
        { text: '1,544', correct: true, explain: '4 × 384 + 8.' },
        { text: '384', explain: 'That counts the numbers, not the bytes.' },
        { text: '1,536', explain: 'That forgets the 8-byte overhead.' },
      ],
    },
    {
      question: 'After adding an approximate index, the same query returns slightly different rows. Why?',
      options: [
        { text: 'Approximate indexes trade some recall for speed, so a true neighbour can be missed', correct: true, explain: 'Unlike most indexes, they can change results.' },
        { text: 'The index corrupted the data', explain: 'The data is unchanged.' },
        { text: 'Postgres randomly reorders ties', explain: 'The cause is approximate search.' },
      ],
    },
  ],

  checks: [
    { id: 'cosine-convert', compute: () => 1 - 0.25, expected: 0.75, tolerance: 1e-12 },
    { id: 'storage', compute: () => [vectorBytes(384), (1_000_000 * vectorBytes(384)) / 1e9, 2 * 384 + 8, vectorBytes(3072)], expected: [1544, 1.544, 776, 12296], tolerance: 1e-9 },
    { id: 'half-saving', compute: () => (5_000_000 * (vectorBytes(768) - (2 * 768 + 8))) / 1e9, expected: 7.68, tolerance: 1e-9 },
    { id: 'distance-example', compute: () => pgDistances([1, 0], [1, 1]).cosine, expected: 0.2929, tolerance: 0.0001 },
    { id: 'operators', compute: () => { const d = pgDistances([1, 2, 3], [2, 4, 5]); return [+d.l2.toFixed(4), d.negInner, +d.cosine.toFixed(6)]; }, expected: [3, -25, 0.003976], tolerance: 1e-6 },
    {
      id: 'store-order',
      compute: async () => {
        const s = await loadAcmeSearch();
        const store = createVectorStore();
        for (const it of s.items) store.add({ id: it.id, vector: it.vector, metadata: { access: s.byId.get(it.id).access } });
        const q = s.store.embed('How many leave days do interns get?').vector;
        return [store.search(q, { k: 1 })[0].id, store.search(q, { k: 3, filter: (m) => m.access !== 'hr' }).length];
      },
      expected: ['handbook-interns', 3],
    },
  ],
};
