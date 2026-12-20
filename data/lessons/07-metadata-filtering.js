// Lesson #32 — Metadata Filtering.

import { loadAcmeSearch } from '../../engine/search/acme-search.js';
import { postFilterSearch, preFilterSearch, selectivity } from '../../engine/search/filtering.js';
import { buildHNSW } from '../../engine/search/hnsw.js';
import { traceFilterModes } from '../../engine/search/rank-trace.js';
import { clusteredVectors, clusteredQueries } from '../../engine/search/synthetic.js';
import { createRng } from '../../engine/random.js';

const r3 = (x) => Math.round(x * 1000) / 1000;

/** The Acme passages with their metadata, and a filter-aware search over them. */
async function acme() {
  const s = await loadAcmeSearch();
  const meta = (it) => s.byId.get(it.id);
  const qv = (q) => s.store.embed(q).vector;
  const post = (q, k, test, overfetch = 1) => postFilterSearch(s.items, qv(q), k, (it) => test(meta(it)), { overfetch });
  const pre = (q, k, test) => preFilterSearch(s.items, qv(q), k, (it) => test(meta(it)));
  const sel = (test) => selectivity(s.items, (it) => test(meta(it)));
  return { s, meta, qv, post, pre, sel };
}

const INTERNS = 'How many leave days do interns get?';
const ENGINEERS = 'What do engineers earn?';
const BATTERY = 'The battery will not charge';
const isProduct = (p) => p.department === 'Product';
const notHr = (p) => p.access !== 'hr';

/**
 * ILLUSTRATIVE experiment on seeded synthetic vectors: four filters of different
 * selectivity, each searched four ways. Memoised because several checks read it.
 */
let experiment = null;
function runExperiment() {
  experiment ??= Promise.resolve().then(() => {
    const K = 10;
    const items = clusteredVectors({ n: 2000, dims: 16, clusters: 10, seed: 7 });
    const rng = createRng(42);
    const tags = new Map(items.map((it, i) => [it.id, { half: rng() < 0.5, tenth: rng() < 0.1, rare: rng() < 0.01, far: it.cluster === 0 && i % 50 === 0 }]));
    const queries = clusteredQueries({ count: 40, dims: 16, clusters: 10, seed: 7 });
    const index = buildHNSW(items, { M: 8, efConstruction: 40, seed: 3 });
    const rows = {};
    for (const name of ['none', 'half', 'tenth', 'rare', 'far']) {
      const f = name === 'none' ? () => true : (id) => tags.get(id)[name];
      const acc = (it) => f(it.id);
      // "far": every match sits in cluster 0, so only queries from other clusters are used.
      const qs = name === 'far' ? queries.filter((_, i) => i % 10 !== 0) : queries;
      const sum = { post: 0, postEmpty: 0, post10: 0, pre: 0, recall: 0, comps: 0, capRet: 0, capEmpty: 0, capRecall: 0, scan40: 0 };
      for (const q of qs) {
        const p = postFilterSearch(items, q.vector, K, acc);
        sum.post += p.results.length;
        if (p.results.length === 0) sum.postEmpty += 1;
        sum.post10 += postFilterSearch(items, q.vector, K, acc, { overfetch: 10 }).results.length;
        const exact = preFilterSearch(items, q.vector, K, acc);
        sum.pre += exact.comparisons;
        const truth = new Set(exact.results.map((r) => r.id));
        const accept = name === 'none' ? undefined : f;
        const walk = index.search(q.vector, { k: K, ef: 40, accept });
        sum.recall += walk.results.filter((r) => truth.has(r.id)).length / truth.size;
        sum.comps += walk.comparisons;
        const capped = index.search(q.vector, { k: K, ef: 40, accept, maxVisits: 500 });
        sum.capRet += capped.results.length;
        if (capped.results.length === 0) sum.capEmpty += 1;
        sum.capRecall += capped.results.filter((r) => truth.has(r.id)).length / truth.size;
        sum.scan40 += index.search(q.vector, { k: 40, ef: 40 }).results.filter((r) => f(r.id)).length;
      }
      const n = qs.length;
      rows[name] = {
        matches: items.filter(acc).length,
        queries: n,
        post: sum.post / n,
        postEmpty: sum.postEmpty,
        post10: sum.post10 / n,
        pre: sum.pre / n,
        recall: sum.recall / n,
        comps: sum.comps / n,
        capRet: sum.capRet / n,
        capEmpty: sum.capEmpty,
        capRecall: sum.capRecall / n,
        scan40: sum.scan40 / n,
      };
    }
    return { size: items.length, queries: queries.length, indexSize: index.size, rows };
  });
  return experiment;
}

/** Smallest whole over-fetch factor at which post-filtering returns k results. */
async function overfetchNeeded(query, k, test) {
  const a = await acme();
  for (let f = 1; f * k <= a.s.items.length + k; f++) if (a.post(query, k, test, f).results.length === k) return f;
  return null;
}

export default {
  id: 'metadata-filtering',
  topic: 32,
  title: 'Metadata Filtering',
  track: 'rag',
  level: 'intermediate',
  module: 7,
  minutes: 40,
  summary: 'Attach facts such as department, document type, access level and date to every chunk, then search only among the chunks that pass a filter. How you combine the filter with similarity decides whether you get too few results, pay too much, or leak something you should not.',
  objectives: [
    'Attach metadata to chunks and write filters that combine it with similarity search.',
    'Compare post-filtering, pre-filtering and filtering inside an approximate index walk, and predict when each returns too few results or costs too much.',
    'Use selectivity to choose a strategy, and recognise filters that are too strict.',
    'Enforce permissions with a server-side filter applied before anything reaches the model.',
  ],
  prerequisites: ['vector-databases', 'pgvector'],
  related: ['hnsw-indexes', 'access-control-rag', 'hybrid-search'],
  keyTerms: [
    { term: 'metadata', definition: 'Facts stored with a chunk that are not its meaning: which department wrote it, what type of document it is, who may read it, when it was published.' },
    { term: 'metadata filter', definition: 'A yes-or-no test on a chunk\'s metadata, such as department = Product. Only chunks that pass may be returned.' },
    { term: 'post-filtering', definition: 'Rank by similarity first, take the top k, then drop the chunks that fail the filter. Can return fewer than k results, or none.' },
    { term: 'over-fetching', definition: 'Asking the similarity search for more than k results (for example 10 times as many) so that enough survive a post-filter.' },
    { term: 'pre-filtering', definition: 'Keep only the chunks that pass the filter, then rank those exactly. Always returns the true best matches; costs one comparison per matching chunk.' },
    { term: 'filtered index walk', definition: 'Searching an approximate index such as HNSW while every node is still used for travel but only nodes that pass the filter may become results.' },
    { term: 'selectivity', definition: 'The fraction of chunks that pass a filter. 0.05 means 5% pass. A rare filter has low selectivity.' },
    { term: 'fail closed', definition: 'When a permission check cannot decide, it denies access instead of allowing it.' },
    { term: 'iterative index scan', definition: 'A pgvector feature that keeps scanning more of an approximate index when a filter leaves too few rows, until enough are found or a limit is reached.' },
  ],
  checked: [
    {
      subject: 'pgvector filtering and iterative index scans (hnsw.iterative_scan, hnsw.max_scan_tuples, partial indexes, partitioning)',
      version: 'Iterative index scans added in 0.8.0 (README at tag v0.8.7); 1.0.0 enables them by default for HNSW (changelog dated 2026-12-08)',
      date: '2026-12-20',
      source: 'https://github.com/pgvector/pgvector (README on the main branch and at v0.8.7, and CHANGELOG.md)',
    },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: '**Only search documents where department = "HR" and year = 2026.** You already know which shelf the answer is on, so you tell the librarian not to bother with the rest of the library — and then ask for the passages closest in meaning to your question.' },
      { type: 'p', text: 'In the Acme Cycles collection that filter keeps 8 of the 29 passages: the employee handbook and the salary bands. The similarity search then only ranks those 8.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The Acme data is fictional and tiny, so every strategy in this lesson is instant on it. The differences in cost appear at scale, which is why part of this lesson measures thousands of ILLUSTRATIVE synthetic vectors as well.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[metadata|Metadata]] is everything you know about a chunk apart from what it means: who wrote it, what kind of document it came from, who may read it, when it was published. You store it next to the chunk\'s vector when you index it. Every Acme passage carries these fields:' },
      {
        type: 'table',
        caption: 'Metadata on the 29 Acme passages (fictional data).',
        head: ['Field', 'Values (number of passages)', 'Typical use'],
        rows: [
          ['department', 'HR (8), Product (9), Support (8), IT (4)', 'Scope a question to one team\'s documents'],
          ['type', 'handbook, manual, faq, policy, ticket (3), confidential', 'Search only manuals, or only past tickets'],
          ['access', 'all (14), internal (13), hr (2)', 'Permissions: who may see the passage'],
          ['year', '2026 (24), 2025 (5)', 'Prefer current documents'],
        ],
      },
      { type: 'p', text: 'A [[metadata filter]] is a yes-or-no test on those fields, such as `department = \'Product\'` or `access <> \'hr\'`. **Filtered search** answers: "the k chunks most similar to the question, *among the chunks that pass the filter*". Two different things decide the answer — the filter decides who is *allowed*, similarity decides who is *best* — and they must not be confused.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Similarity measures closeness in meaning. It cannot express **hard rules**, and many real requirements are hard rules:' },
      {
        type: 'list',
        items: [
          '**Scope:** "only the City 3 manual", "only tickets from this quarter".',
          '**Freshness:** "only the policy currently in force", not last year\'s.',
          '**Tenancy:** one customer must never see another customer\'s documents.',
          '**Permissions:** salary bands only for HR staff.',
        ],
      },
      { type: 'p', text: 'Without a filter, the nearest passages win no matter who is asking. Ask "What do engineers earn?" over all Acme passages and the 2 most similar are the confidential salary passages (similarities 0.594 and 0.268). Nothing about similarity knows that the person asking works in the warehouse.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'You search "How many leave days do interns get?" with the filter department = Product and k = 3, using **post-filtering**: rank everything, take the top 3, then drop passages that are not Product. How many results come back?',
        checkId: 'interns-product',
        options: [
          { text: 'None', correct: true, explain: 'The top 3 by similarity are all HR handbook passages. Dropping the non-Product ones leaves nothing, even though 9 Product passages exist.' },
          { text: 'Three Product passages', explain: 'That is what *pre*-filtering returns: it filters first, then ranks the 9 Product passages.' },
          { text: 'Three HR passages', explain: 'Post-filtering drops everything that fails the filter, so no HR passage can be returned.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'There are three ways to combine a filter with a similarity search. They agree on *which* chunks are allowed; they differ in how many results you get, whether those are the true best matches, and what it costs.' },
      {
        type: 'flow',
        steps: [
          { label: 'Post-filter', detail: 'Rank → take top k → drop what fails the filter.' },
          { label: 'Pre-filter', detail: 'Drop what fails the filter → rank the rest exactly → take top k.' },
          { label: 'Filtered index walk', detail: 'Walk the approximate index; travel through every node, but only keep nodes that pass.' },
        ],
      },
      { type: 'p', text: '**1. [[post-filtering|Post-filtering]].** Run the normal search, then throw away results that fail. It is the easiest to bolt on, because the search engine needs to know nothing about the filter. Its flaw is the order: the cut-off at k happens *before* the filter, so every dropped result is a lost slot.' },
      {
        type: 'worked',
        title: 'Interns question, department = Product, k = 3',
        checkId: 'interns-product',
        steps: [
          { text: 'Top 3 with no filter: interns leave, annual leave, sick leave — all HR', value: 'best similarity 0.778' },
          { text: 'Post-filter: drop the non-Product passages from those 3', value: '0 results' },
          { text: '[[over-fetching|Over-fetch]] ×3: take the top 9, then filter (the first Product passage is at rank 9)', value: '1 result' },
          { text: 'Over-fetch ×5: take the top 15, then filter', value: '3 results' },
          { text: 'Pre-filter: rank only the Product passages', value: '3 results, 9 comparisons' },
          { text: 'Best Product passage (battery care)', value: 'similarity 0.141' },
        ],
        result: 'Over-fetching rescued this query only once it fetched 5 times k. How far you must reach depends on where the matches sit in the ranking, which you do not know in advance.',
      },
      { type: 'p', text: '**2. [[pre-filtering|Pre-filtering]].** Select the matching chunks first — in a database, an ordinary index on `department` finds them quickly — then compare the query with each one. The result is **exact**: the true top k among allowed chunks, always k of them if k exist. The cost is one comparison per *matching* chunk: 9 for department = Product, 27 for "everything except HR-only". When a filter matches millions of chunks, pre-filtering means millions of comparisons, and the approximate index you built to avoid that sits unused.' },
      { type: 'p', text: '**3. A [[filtered index walk]].** An approximate index such as HNSW ([HNSW Indexes](#/lesson/hnsw-indexes)) finds neighbours by hopping through a graph. The filter can be applied *during* the walk: every node can still be used as a stepping stone, but only nodes that pass the filter may enter the result list. The course\'s HNSW takes this as an `accept(id)` function, plus an optional `maxVisits` safety cap. When matches are common the walk finds k of them almost as fast as an unfiltered search. When they are rare it must wander through many non-matching nodes before it has collected k — or give up at the cap with fewer.' },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'To see the costs, here is a measurement on 2,000 seeded synthetic vectors (16 numbers each, in 10 clusters), with 40 queries, k = 10, an HNSW index with M = 8 and a beam of 40. Each item is randomly tagged so that four filters match about half, about a tenth, very few, and a few that all sit in one cluster far from the queries. **ILLUSTRATIVE data**: it shows how the strategies behave on this shape of data, not how fast your system is.' },
      {
        type: 'table',
        caption: 'Post-filtering: average results returned when 10 were requested (ILLUSTRATIVE).',
        head: ['Filter', 'Matching items', 'Top 10, then filter', 'Over-fetch ×10, then filter'],
        rows: [
          ['none', '2,000', '10', '10'],
          ['about half', '989', '4.68', '10'],
          ['about a tenth', '198', '0.83 (19 of 40 queries get nothing)', '7.93'],
          ['rare', '17', '0.28 (29 of 40 get nothing)', '0.95'],
          ['rare and far away', '40', '0.25 (32 of 36 get nothing)', '1.31'],
        ],
      },
      {
        type: 'table',
        caption: 'Pre-filtering vs a filtered HNSW walk: distance computations per query, and recall against the exact filtered top 10 (ILLUSTRATIVE).',
        head: ['Filter', 'Pre-filter comparisons (exact)', 'Filtered walk: recall / comparisons', 'Walk capped at 500 visits: results returned'],
        rows: [
          ['none', '2,000', '0.86 / 213', '10'],
          ['about half', '989', '0.95 / 296', '10'],
          ['about a tenth', '198', '0.99 / 802', '10'],
          ['rare', '17', '1.00 / 2,000 (visited everything)', '4.68 (recall 0.46)'],
          ['rare and far away', '40', '1.00 / 1,712', '2.94 (21 of 36 queries get nothing)'],
        ],
      },
      { type: 'p', text: 'Read the two tables together. With a common filter, the filtered walk is the clear winner: 296 comparisons instead of 989, with recall 0.95. With a filter matching a tenth of the items, pre-filtering already costs fewer comparisons (198) than the walk (802). With a rare filter, the walk visits all 2,000 items to find 17 matches — worse than brute force — while pre-filtering compares 17 vectors and is exact. The capped walk is fast but silently returns too few, and when the matches sit far away in the graph it often returns nothing.' },
      { type: 'p', text: '**[[selectivity|Selectivity]] decides.** Selectivity is the fraction of items that pass: 9 of 29 Acme passages are Product, a selectivity of 0.310; "not HR-only" is 0.931; "access = hr" is 0.069; "type = ticket" is 0.103. A database\'s query planner estimates it from statistics it keeps about each column, and can use the estimate to choose between an ordinary index on the filter column (good for rare filters) and the vector index (good for common ones).' },
      {
        type: 'table',
        head: ['Selectivity', 'Good strategy', 'Why'],
        rows: [
          ['High (most items pass)', 'Filtered walk, or post-filter with modest over-fetch', 'Matches are everywhere in the graph; few results are lost'],
          ['Low (rare filter)', 'Pre-filter: ordinary index on the field, then exact comparison', 'Few comparisons and exact results; an approximate walk would wander'],
          ['In between', 'Measure both', 'The crossover depends on your data, index settings and k'],
          ['A few fixed values used constantly (e.g. tenant)', 'Separate index per value (partial index or partition)', 'Each search runs over exactly the allowed items'],
        ],
      },
      { type: 'p', text: '**Filters for permissions.** The confidential salary passages must never reach a user who may not see them. That makes this filter a **security control, not a ranking hint**, and three rules follow:' },
      {
        type: 'list',
        items: [
          '**Apply it on the server, before anything reaches the model.** Derive the filter from the authenticated user\'s identity, never from a field in the request or from the model\'s own output. A passage that was retrieved can end up in the prompt, a log, a cache or a reranker even if it is "removed later".',
          '**Never rely on the prompt.** "Do not reveal salaries" in a system prompt is a request to the model, not a control; [prompt injection](#/lesson/prompt-injection) exists precisely to get around such requests.',
          '**[[fail closed|Fail closed]].** An unknown role, a missing access field or an error means *no access*, not full access.',
        ],
      },
      {
        type: 'worked',
        title: '"What do engineers earn?" for an employee outside HR (filter: access ≠ hr)',
        checkId: 'engineers-nonhr',
        steps: [
          { text: 'Unfiltered top 3: how many are confidential salary passages', value: '2 of 3' },
          { text: 'Their similarities', value: '0.594 and 0.268' },
          { text: 'Post-filter (top 3, then drop HR-only): results left', value: '1' },
          { text: 'Pre-filter: rank only the 27 allowed passages', value: '3 results' },
          { text: 'Their similarities (remote work, interns leave, a refund ticket)', value: '0.125, 0.100, 0.096' },
        ],
        result: 'Both strategies keep the salaries out, because both apply the filter on the server. The allowed passages are weak matches, and that is correct: this user should be told the information is not available to them, not given a guess.',
      },
      { type: 'p', text: '**Filters that are too strict.** A filter cannot make a poor pool good. With department = Product, the interns question gets 3 Product passages whose best similarity is 0.141 instead of 0.778. They *look* like normal results, and the model will try to answer from them. A quieter example: filtering "The battery will not charge" to year = 2026 throws away both passages that answer it, because the Trail 500 manual (5 passages) is from 2025 — still current, just older. Pre-filtering then returns three 2026 passages (two support tickets and the cancellation FAQ) and finds 0 of the 2 passages judged relevant.' },
      { type: 'callout', kind: 'tip', title: 'Guarding against over-strict filters', text: 'Log how many candidates each filter leaves and the best similarity among them. When either is very low, relax the filter you inferred (not a permission filter!) and say so, or tell the user nothing matched. Test filters against the relevance judgments, as you would test ranking.' },
    ],
    visual: [
      { type: 'p', text: 'Step through post-filtering and pre-filtering on the same query. Start with "What do engineers earn?" and the non-HR filter, then try the interns question with department = Product. Blocked rows are marked with a symbol as well as a colour.' },
      { type: 'viz', id: 'filter-modes' },
    ],
    code: [
      { type: 'p', text: 'These examples run the course\'s engine in the playground. The Acme passages and their embeddings are precomputed; the synthetic vectors are ILLUSTRATIVE.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'mf-post-vs-pre',
            title: 'Post-filter vs pre-filter on Acme',
            description: 'The interns question with department = Product, including how far over-fetching must reach.',
            code: `// Each item carries its vector and its metadata.
const items = ai.passages.map((p) => ({ ...p, vector: ai.embed(p.heading + '. ' + p.text) }));
const q = ai.embed('How many leave days do interns get?');
const isProduct = (it) => it.department === 'Product';
const ids = (r) => r.results.map((x) => x.id + ' ' + x.score.toFixed(3));

console.log('no filter :', ids(ai.preFilterSearch(items, q, 3, () => true)));
console.log('post      :', ids(ai.postFilterSearch(items, q, 3, isProduct)));
for (const overfetch of [2, 3, 5]) {
  console.log('post x' + overfetch + '   :', ids(ai.postFilterSearch(items, q, 3, isProduct, { overfetch })));
}
const pre = ai.preFilterSearch(items, q, 3, isProduct);
console.log('pre       :', ids(pre), '| comparisons:', pre.comparisons);
`,
          },
          {
            id: 'mf-permissions',
            title: 'A permission filter on the server',
            description: 'Who may see what is decided from the user, before ranking. Try changing the user.',
            code: `// Decided on the server from the signed-in user, never from the request body.
function allowedFor(user) {
  if (user?.role === 'customer') return (p) => p.access === 'all';
  if (user?.role === 'employee') return (p) => p.access === 'all' || p.access === 'internal' || (p.access === 'hr' && user.department === 'HR');
  return () => false; // unknown role: fail closed
}

const question = 'What do engineers earn?';
console.log('unfiltered :', ai.nearest(question, { k: 3 }).map((p) => p.id + ' [' + p.access + ']'));

for (const user of [{ role: 'employee', department: 'Warehouse' }, { role: 'employee', department: 'HR' }, { role: 'customer' }, { role: 'unknown' }]) {
  const hits = ai.nearest(question, { k: 3, filter: allowedFor(user) });
  console.log(JSON.stringify(user), '->', hits.map((p) => p.id + ' ' + p.score.toFixed(3)));
}
`,
          },
          {
            id: 'mf-rare-walk',
            title: 'A rare filter inside an HNSW walk',
            description: 'ILLUSTRATIVE synthetic vectors: compare the cost of pre-filtering with a filtered index walk.',
            code: `const items = ai.clusteredVectors({ n: 1000, dims: 16, clusters: 10, seed: 7 });
// Tag about 1% of items as "rare", spread at random (a tiny seeded generator).
let seed = 12345;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const rare = new Set(items.filter(() => rand() < 0.01).map((it) => it.id));
console.log('matching items:', rare.size, 'of', items.length);

const index = ai.buildHNSW(items, { M: 8, efConstruction: 40, seed: 3 });
const q = ai.clusteredQueries({ count: 1, dims: 16, clusters: 10, seed: 7 })[0].vector;

const pre = ai.preFilterSearch(items, q, 5, (it) => rare.has(it.id));
console.log('pre-filter   :', pre.results.length, 'results,', pre.comparisons, 'comparisons (exact)');

const walk = index.search(q, { k: 5, ef: 40, accept: (id) => rare.has(id) });
console.log('filtered walk:', walk.results.length, 'results,', walk.comparisons, 'comparisons');

const capped = index.search(q, { k: 5, ef: 40, accept: (id) => rare.has(id), maxVisits: 200 });
console.log('capped walk  :', capped.results.length, 'results,', capped.comparisons, 'comparisons');
`,
          },
        ],
      },
      { type: 'p', text: 'In pgvector, a filter is a `WHERE` clause and the planner chooses the strategy. These statements are taken from the pgvector README; they need a running Postgres, so they are read-only here.' },
      {
        type: 'code',
        lang: 'sql',
        readOnly: 'SQL — from the pgvector README, run it against your own Postgres',
        code: `SELECT * FROM items WHERE category_id = 123 ORDER BY embedding <-> '[3,1,2]' LIMIT 5;

CREATE INDEX ON items (category_id);

CREATE INDEX ON items USING hnsw (embedding vector_l2_ops);

SET hnsw.iterative_scan = strict_order;

CREATE INDEX ON items USING hnsw (embedding vector_l2_ops) WHERE (category_id = 123);

CREATE TABLE items (embedding vector(3), category_id int) PARTITION BY LIST(category_id);`,
        notes: [
          { line: 1, text: 'A filtered nearest-neighbour query: the filter is ordinary SQL.' },
          { line: 3, text: 'An ordinary (B-tree) index on the filter column gives fast, exact search when the condition matches a low percentage of rows — pre-filtering.' },
          { line: 5, text: 'With an approximate index, the README says filtering is applied after the index is scanned — post-filtering, with the same risk of too few rows.' },
          { line: 7, text: 'Iterative index scans (added in 0.8.0) keep scanning more of the index until enough rows pass. strict_order keeps exact distance order; relaxed_order allows slight disorder for better recall.' },
          { line: 9, text: 'A partial index: one HNSW index per frequently used value, so the search runs only over matching rows.' },
          { line: 11, text: 'Partitioning, suggested when filtering by many different values (and for tenant isolation).' },
        ],
      },
      { type: 'p', text: 'The v0.8.7 README gives a worked case: a condition matching 10% of rows, with HNSW and the default `hnsw.ef_search` of 40, leaves only about 4 rows on average (10% of 40). The synthetic experiment above agrees: taking the 40 nearest from the index and then applying the "about a tenth" filter left 3.63 rows on average. An [[iterative index scan]] stops at `hnsw.max_scan_tuples` (20,000 by default, approximate). According to the changelog, pgvector 1.0.0 turns iterative scans on by default for HNSW; before 1.0 you enable them yourself. Check the README for the version you run.' },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Strategy', 'Good for', 'Watch out for'],
        rows: [
          ['Post-filter', 'Common filters; adding a filter to an existing search without changing it', 'Fewer than k results, even none; over-fetching helps only partly and costs extra'],
          ['Pre-filter', 'Rare filters; small collections; when exact results matter', 'Cost grows with the number of matching items; ignores the vector index'],
          ['Filtered index walk', 'Common filters at scale', 'Rare matches make the walk visit almost everything, or stop early with too few'],
          ['Iterative scan (pgvector)', 'Approximate index with filters of middling selectivity', 'Needs a scan limit; can still come back short when matches are very rare'],
          ['Partial index / partition per value', 'A few values used constantly, tenant isolation', 'One index per value to build and maintain'],
        ],
      },
      { type: 'p', text: 'A reasonable path: put metadata on every chunk from day one, start with pre-filtering or exact search, and when you add an approximate index, check result counts and recall for your rare filters separately — averages over all queries hide them.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Post-filtering with no check on the result count.** k = 5 can quietly return 1 or 0. Count the survivors and react (over-fetch, iterate or pre-filter).',
          '**Treating a permission filter as a ranking hint.** Down-weighting confidential passages, or asking the model not to use them, still lets them through. Filter them out on the server.',
          '**Trusting the client to say who it is.** A `department: "HR"` field in the request body is user input. Take identity from the authenticated session.',
          '**Failing open.** A passage with a missing `access` field, or a user with an unknown role, must be treated as not allowed.',
          '**Filters that are too strict.** An inferred year or department filter can remove the right answer and leave confident-looking weak matches.',
          '**Forgetting to update metadata.** When a document changes access level, the chunks\' metadata must change in the same update, or old permissions linger in the index.',
          '**Measuring only the average.** A rare filter can return nothing for many queries while the average recall still looks fine.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Store department, type, access, date and source with every chunk; a filter decides who is allowed, similarity decides who is best.',
          'Post-filtering can return fewer than k results, even none; over-fetching helps only partly.',
          'Pre-filtering is exact and costs one comparison per matching chunk — ideal for rare filters.',
          'A filtered index walk is cheap for common filters but wanders, or comes back short, when matches are rare.',
          'Selectivity (the fraction that passes) decides the strategy; measure rare filters separately.',
          'Permission filters are security controls: derive them from the authenticated user, apply them on the server before retrieval, and fail closed.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'mf-predict-post',
      type: 'predict',
      difficulty: 'easy',
      title: 'Post-filter the engineers question',
      task: 'A support agent (not in HR) asks "What do engineers earn?". The search takes the top 3 by similarity and then drops HR-only passages. The unfiltered top 3 contains the two salary passages. How many results reach the model?',
      expected: 'The number of results left after the drop.',
      options: [
        { text: 'One', correct: true, why: 'Two of the top 3 are HR-only and are dropped, leaving one passage (remote work).' },
        { text: 'Three', why: 'That is what pre-filtering would return. Post-filtering cuts at 3 before it filters.' },
        { text: 'None', why: 'Only two of the three are HR-only, so one survives.' },
      ],
      verify: async () => ['None', 'One', 'Two', 'Three'][(await acme()).post(ENGINEERS, 3, notHr).results.length],
      hints: ['Post-filtering takes the top k first.', 'How many of those 3 are HR-only?'],
      solution: { explanation: 'The top 3 are the engineering salaries, the support salaries and the remote-work passage. Dropping the two HR-only passages leaves **one** result. Safe, but short.' },
    },
    {
      id: 'mf-selectivity',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Selectivity of a year filter',
      task: 'Of the 29 Acme passages, the 5 from the Trail 500 manual are from 2025. What is the selectivity of the filter year = 2025? Round to 3 decimals.',
      expected: 'A fraction between 0 and 1.',
      answer: 0.172,
      tolerance: 0.001,
      verify: async () => (await acme()).sel((p) => p.year === 2025),
      hints: ['Selectivity = matching items ÷ all items.'],
      solution: { explanation: '5 ÷ 29 = **0.172**: about 17% of the passages pass.' },
    },
    {
      id: 'mf-scan-survivors',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Rows that survive an approximate scan',
      task: 'An approximate index returns its 40 nearest candidates, and then a filter that matches 2.5% of rows (spread evenly) is applied. On average, how many rows survive?',
      expected: 'An average number of rows.',
      answer: 1,
      tolerance: 0.001,
      verify: () => 40 * 0.025,
      hints: ['If matches are spread evenly, each candidate passes with probability 0.025.'],
      solution: { explanation: '40 × 0.025 = **1** row on average — for a query that asked for maybe 5 or 10. This is why approximate indexes need iterative scans, over-fetching or pre-filtering for selective filters.' },
    },
    {
      id: 'mf-overfetch',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How much over-fetching is enough?',
      task: 'Search "What do engineers earn?" with the filter department = Product and k = 3, using post-filtering with over-fetch (take the top 3 × f, then filter, then keep 3). What is the smallest whole factor f that returns 3 results? Use the playground: `ai.postFilterSearch(items, q, 3, accept, { overfetch: f })`.',
      expected: 'A whole number.',
      answer: 4,
      tolerance: 0,
      verify: () => overfetchNeeded(ENGINEERS, 3, isProduct),
      hints: ['Build items as in the first playground example and try f = 1, 2, 3, …', 'The third Product passage sits at rank 11 of the unfiltered ranking.'],
      solution: { explanation: 'The Product passages first appear at ranks 6, 8 and 11. Fetching 3 × 4 = 12 reaches all three, so **f = 4**. For the interns question the answer is 5. There is no single safe factor.' },
    },
    {
      id: 'mf-fix-postfilter',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'Fix the bug: only one result for non-HR staff',
      task: 'Staff outside HR complain that "What do engineers earn?" returns a single passage instead of 3. The permission filter itself is right. Fix `retrieve` so it always returns k allowed passages when k exist.',
      expected: 'Three allowed passages for the non-HR user, and three Product passages for the interns question.',
      starter: `function retrieve(question, k, allowed) {
  const q = ai.embed(question);
  const ranked = ai.passages
    .map((p) => ({ ...p, score: ai.cosineSimilarity(q, ai.embed(p.heading + '. ' + p.text)) }))
    .sort((a, b) => b.score - a.score);
  return ranked.slice(0, k).filter(allowed);
}

console.log(retrieve('What do engineers earn?', 3, (p) => p.access !== 'hr').map((p) => p.id));
`,
      checkCode: `if (typeof retrieve !== 'function') ai.check('defines retrieve()', false, 'Keep the function name.');
else {
  const nonHr = retrieve('What do engineers earn?', 3, (p) => p.access !== 'hr');
  ai.checkEqual('three results for a non-HR user', nonHr.length, 3);
  ai.check('no HR-only passage is returned', nonHr.every((p) => p.access !== 'hr'), 'The permission filter must still apply.');
  ai.checkEqual('best allowed passage first', nonHr[0] && nonHr[0].id, 'handbook-remote-work');
  const product = retrieve('How many leave days do interns get?', 3, (p) => p.department === 'Product');
  ai.checkEqual('three Product passages for the interns question', product.length, 3);
}`,
      hints: ['The cut-off at k happens before the filter.', 'Swap the order: filter, then slice.'],
      solution: {
        explanation: 'This was post-filtering: `slice(0, k)` ran before `filter`, so every HR-only passage in the top k cost a slot. Filtering first (pre-filtering) ranks only allowed passages and returns k of them.',
        code: `function retrieve(question, k, allowed) {
  const q = ai.embed(question);
  return ai.passages
    .filter(allowed)
    .map((p) => ({ ...p, score: ai.cosineSimilarity(q, ai.embed(p.heading + '. ' + p.text)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

console.log(retrieve('What do engineers earn?', 3, (p) => p.access !== 'hr').map((p) => p.id));
`,
      },
    },
    {
      id: 'mf-design-tenant',
      type: 'design',
      difficulty: 'medium',
      title: 'A rare filter at scale',
      task: 'A support platform stores 10 million chunks for 1,000 customer companies, each owning about 0.1% of them. Every search is filtered by `tenant_id`. There is one shared HNSW index. Which approach fits best?',
      expected: 'The strategy that matches the selectivity.',
      options: [
        { text: 'Narrow to the tenant first (an ordinary index on tenant_id, or one partition per tenant), then search only that tenant\'s chunks', correct: true, why: 'Each filter matches about 10,000 chunks: pre-filtering or a per-tenant partition searches exactly the allowed items and keeps tenants isolated.' },
        { text: 'Search the shared HNSW index, take the top 10, then drop other tenants\' chunks', why: 'With 0.1% selectivity, almost every result belongs to someone else, so most searches return nothing.' },
        { text: 'Walk the shared HNSW index with the tenant filter and no visit limit', why: 'With matches this rare the walk visits a huge part of the graph per query; it is correct but slow, and with a limit it comes back short.' },
      ],
      hints: ['What is the selectivity of one tenant\'s filter?', 'Look at the "rare" rows of the synthetic tables.'],
      solution: { explanation: 'Rare filter → restrict first. pgvector\'s README suggests list partitioning (or separate tables) for tenant isolation, and notes that tenants sharing an approximate index affect each other\'s recall and speed.' },
    },
    {
      id: 'mf-design-permission',
      type: 'design',
      difficulty: 'easy',
      title: 'Where does the salary rule live?',
      task: 'Salary passages must only reach HR staff. Where should that rule be enforced?',
      expected: 'The layer that actually prevents the leak.',
      options: [
        { text: 'In the retrieval query on the server, using a filter built from the signed-in user\'s role', correct: true, why: 'The confidential passages are never retrieved for other users, so they cannot reach the prompt, logs or the answer.' },
        { text: 'In the system prompt: "Never reveal salary information to non-HR staff"', why: 'That is a request to the model, not a control. The passages are already in the prompt, and prompt injection can override the instruction.' },
        { text: 'In the browser: hide answers that mention salaries', why: 'The data has already left the server; anyone can read the network response.' },
      ],
      hints: ['Which option stops the passage from being retrieved at all?'],
      solution: { explanation: 'A permission filter is a security control. Apply it server-side, derived from authenticated identity, before ranking. See [Access Control in RAG](#/lesson/access-control-rag).' },
    },
    {
      id: 'mf-build-permissions',
      type: 'build',
      difficulty: 'hard',
      title: 'Permission-aware retrieval that fails closed',
      task: 'Write `retrieveForUser(user, question, k)` over `ai.passages`. Rules: a `customer` sees only `access === "all"`; an `employee` also sees `"internal"`; an employee whose `department` is `"HR"` also sees `"hr"`. Any other user (missing, unknown role) sees **nothing**, and a passage with an unknown `access` value is never shown. Filter first, then rank by similarity (use `ai.nearest(question, { k, filter })` or your own ranking) and return up to k passages.',
      expected: 'Customers get only public passages, HR staff can find the salary bands, others cannot, and unknown users get an empty list.',
      starter: `function retrieveForUser(user, question, k) {
  // your code here
}

console.log(retrieveForUser({ role: 'employee', department: 'HR' }, 'What do engineers earn?', 3));
`,
      checkCode: `if (typeof retrieveForUser !== 'function') ai.check('defines retrieveForUser()', false, 'Define retrieveForUser(user, question, k).');
else {
  const q = 'What do engineers earn?';
  const cust = retrieveForUser({ role: 'customer' }, q, 3) ?? [];
  ai.check('customer: three public passages', cust.length === 3 && cust.every((p) => p.access === 'all'), 'Customers may only see access "all".');
  const emp = retrieveForUser({ role: 'employee', department: 'Warehouse' }, q, 3) ?? [];
  ai.check('non-HR employee: three passages, none HR-only', emp.length === 3 && emp.every((p) => p.access === 'all' || p.access === 'internal'), 'Employees see all and internal, not hr.');
  const hr = retrieveForUser({ role: 'employee', department: 'HR' }, q, 3) ?? [];
  ai.checkEqual('HR employee finds the engineering salary bands first', hr[0] && hr[0].id, 'salary-engineering');
  ai.checkEqual('unknown role gets nothing', (retrieveForUser({ role: 'admin' }, q, 3) ?? []).length, 0);
  let none = null;
  try { none = retrieveForUser(undefined, q, 3); } catch { none = 'threw'; }
  ai.check('missing user gets an empty list (no crash)', Array.isArray(none) && none.length === 0, 'Fail closed: return [] when there is no user.');
  ai.checkEqual('respects k', retrieveForUser({ role: 'employee', department: 'HR' }, q, 2).length, 2);
}`,
      hints: ['Write a function that returns the set of allowed access levels for a user, and an empty set for anyone else.', 'Use user?.role so a missing user does not throw.', 'filter: (p) => levels.has(p.access) — an unknown access value is simply not in the set.'],
      solution: {
        explanation: 'Permissions become a set of allowed access levels, decided from the user alone; anything not in the set — unknown roles, unknown access values — is denied. The filter runs before ranking, so a disallowed passage is never a candidate.',
        code: `function allowedLevels(user) {
  if (user?.role === 'customer') return new Set(['all']);
  if (user?.role === 'employee') return new Set(user.department === 'HR' ? ['all', 'internal', 'hr'] : ['all', 'internal']);
  return new Set();
}

function retrieveForUser(user, question, k) {
  const levels = allowedLevels(user);
  if (levels.size === 0) return [];
  return ai.nearest(question, { k, filter: (p) => levels.has(p.access) });
}

console.log(retrieveForUser({ role: 'employee', department: 'HR' }, 'What do engineers earn?', 3).map((p) => p.id));
`,
      },
    },
    {
      id: 'mf-predict-capped-walk',
      type: 'predict',
      difficulty: 'hard',
      title: 'A rare filter in a capped index walk',
      task: 'In the synthetic experiment, the "rare" filter matches 17 of 2,000 items. You walk the HNSW index with that filter, k = 10, and a cap of 500 visited nodes. What happens on average?',
      expected: 'What the capped walk returns.',
      options: [
        { text: 'Fewer than 10 results, because the walk stops before reaching most of the matches', correct: true, why: 'The engine returns 4.68 results on average, with recall 0.46 against the exact filtered top 10.' },
        { text: '10 results, but some of them fail the filter', why: 'Only nodes that pass `accept` can enter the result list; the walk never returns a disallowed item.' },
        { text: 'Exactly the 10 nearest matches, only more slowly', why: 'That is the uncapped walk, which had to visit all 2,000 items. The cap trades completeness for speed.' },
      ],
      verify: async () => {
        const { rows } = await runExperiment();
        if (rows.rare.capRet < 10) return 'Fewer than 10 results, because the walk stops before reaching most of the matches';
        return 'Exactly the 10 nearest matches, only more slowly';
      },
      hints: ['How many of the 2,000 nodes can a 500-visit walk see?', 'Can a node that fails the filter become a result?'],
      solution: { explanation: 'A filtered walk only returns allowed items, but with rare matches it runs out of visits first: **4.68 results on average** (ILLUSTRATIVE). Pre-filtering the same filter compares 17 vectors and is exact.' },
    },
  ],

  quiz: [
    {
      question: 'You post-filter with k = 5. What can the user receive?',
      options: [
        { text: 'Anywhere from 0 to 5 results', correct: true, explain: 'Results that fail the filter are dropped after the cut-off, so slots are lost — possibly all of them.' },
        { text: 'Always exactly 5 allowed results', explain: 'That is pre-filtering (when at least 5 items pass).' },
        { text: '5 results, some of which may fail the filter', explain: 'Post-filtering removes everything that fails; it returns fewer, not wrong ones.' },
      ],
    },
    {
      question: 'A filter has selectivity 0.02. What does that mean?',
      options: [
        { text: '2% of the items pass the filter', correct: true, explain: 'Selectivity is the fraction that passes.' },
        { text: '2% of the items are removed by the filter', explain: 'The other way round: 98% are removed.' },
        { text: 'The filter costs 2% of a full search', explain: 'Selectivity describes the data, not the cost, although it strongly affects the cost.' },
      ],
    },
    {
      question: 'A filter matches 0.1% of a large collection. Which strategy gives exact results most cheaply?',
      options: [
        { text: 'Pre-filtering: find the matching items with an ordinary index, then compare only those', correct: true, explain: 'The cost is one comparison per match, which is tiny for a rare filter.' },
        { text: 'Post-filtering the top 10 from the vector index', explain: 'Almost every result fails the filter, so it usually returns nothing.' },
        { text: 'A filtered walk of the approximate index', explain: 'With rare matches the walk visits a large part of the graph, and with a visit cap it comes back short.' },
      ],
    },
    {
      question: 'How should a RAG app stop salary passages reaching staff outside HR?',
      options: [
        { text: 'A server-side filter built from the authenticated user, applied before retrieval, failing closed', correct: true, explain: 'The passages are never candidates, so they cannot reach the prompt, logs or answer.' },
        { text: 'A system-prompt instruction not to reveal salaries', explain: 'The passages would already be in the prompt; instructions can be overridden by prompt injection.' },
        { text: 'A filter field sent by the browser saying which department the user is in', explain: 'That is user input and can be changed; identity must come from the authenticated session.' },
      ],
    },
    {
      question: 'Why can a filter that is too strict be worse than it looks?',
      options: [
        { text: 'It still returns k passages, but weak ones that look like normal results, so the model answers from the wrong source', correct: true, explain: 'With department = Product the interns question gets Product passages with similarity at most 0.141; nothing flags them as poor.' },
        { text: 'It makes every search slower', explain: 'A stricter filter usually makes pre-filtering cheaper, not slower.' },
        { text: 'It lets disallowed passages through', explain: 'A strict filter lets fewer through, not more.' },
      ],
    },
  ],

  checks: [
    {
      id: 'acme-fields',
      compute: async () => {
        const { s } = await acme();
        const n = (f) => s.passages.filter(f).length;
        return [
          s.passages.length,
          n((p) => p.department === 'HR'), n((p) => p.department === 'Product'), n((p) => p.department === 'Support'), n((p) => p.department === 'IT'),
          n((p) => p.access === 'all'), n((p) => p.access === 'internal'), n((p) => p.access === 'hr'),
          n((p) => p.type === 'ticket'), n((p) => p.year === 2026), n((p) => p.year === 2025),
        ];
      },
      expected: [29, 8, 9, 8, 4, 14, 13, 2, 3, 24, 5],
    },
    {
      id: 'easy-hr-2026',
      compute: async () => { const a = await acme(); return [Math.round(a.sel((p) => p.department === 'HR' && p.year === 2026) * 29), a.s.items.length]; },
      expected: [8, 29],
    },
    {
      id: 'selectivity-acme',
      compute: async () => { const a = await acme(); return [a.sel(isProduct), a.sel(notHr), a.sel((p) => p.access === 'hr'), a.sel((p) => p.type === 'ticket')]; },
      expected: [0.31, 0.931, 0.069, 0.103],
      tolerance: 0.001,
    },
    {
      id: 'interns-product',
      compute: async () => {
        const a = await acme();
        const all = a.s.vector(INTERNS, 29);
        const firstProduct = all.findIndex((r) => isProduct(a.s.byId.get(r.id))) + 1;
        const pre = a.pre(INTERNS, 3, isProduct);
        return [
          ...all.slice(0, 3).map((r) => a.s.byId.get(r.id).department),
          r3(all[0].score),
          a.post(INTERNS, 3, isProduct).results.length,
          firstProduct,
          a.post(INTERNS, 3, isProduct, 3).results.length,
          a.post(INTERNS, 3, isProduct, 5).results.length,
          pre.results.length,
          pre.comparisons,
          pre.results[0].id,
          r3(pre.results[0].score),
          a.s.passages.filter(isProduct).length,
        ];
      },
      expected: ['HR', 'HR', 'HR', 0.778, 0, 9, 1, 3, 3, 9, 'trail-battery-care', 0.141, 9],
      tolerance: 0.0005,
    },
    {
      id: 'engineers-nonhr',
      compute: async () => {
        const a = await acme();
        const top = a.s.vector(ENGINEERS, 3);
        const pre = a.pre(ENGINEERS, 3, notHr);
        return [
          top.filter((r) => a.s.byId.get(r.id).access === 'hr').length,
          r3(top[0].score), r3(top[1].score),
          top[0].id, top[1].id,
          a.post(ENGINEERS, 3, notHr).results.length,
          a.post(ENGINEERS, 3, notHr).results[0].id,
          pre.comparisons,
          ...pre.results.map((r) => r.id),
          ...pre.results.map((r) => r3(r.score)),
        ];
      },
      expected: [2, 0.594, 0.268, 'salary-engineering', 'salary-support', 1, 'handbook-remote-work', 27, 'handbook-remote-work', 'handbook-interns', 'ticket-4502', 0.125, 0.1, 0.096],
      tolerance: 0.0005,
    },
    {
      id: 'battery-2026',
      compute: async () => {
        const a = await acme();
        const top = a.s.vector(BATTERY, 2);
        const pre = a.pre(BATTERY, 3, (p) => p.year === 2026);
        const relevant = ['trail-charging', 'trail-battery-care'];
        return [
          ...top.map((r) => r.id),
          ...top.map((r) => a.s.byId.get(r.id).year),
          ...pre.results.map((r) => r.id),
          pre.results.filter((r) => relevant.includes(r.id)).length,
          a.s.passages.filter((p) => p.docId === 'trail-500-manual').length,
        ];
      },
      expected: ['trail-charging', 'trail-battery-care', 2025, 2025, 'ticket-4471', 'ticket-4502', 'faq-cancel', 0, 5],
    },
    {
      id: 'viz-agrees',
      compute: async () => {
        const a = await acme();
        const result = (query, test) => traceFilterModes({ query, ranked: a.s.vector(query, 29), allowed: (id) => test(a.s.byId.get(id)), label: a.s.label, k: 3, filterLabel: 'x' }).result;
        const i = result(INTERNS, isProduct);
        const e = result(ENGINEERS, notHr);
        return [i.post.length, ...i.pre, e.post.length, e.pre.length];
      },
      expected: [0, 'trail-battery-care', 'trail-charging', 'trail-warranty', 1, 3],
    },
    {
      id: 'overfetch-factors',
      compute: async () => [await overfetchNeeded(ENGINEERS, 3, isProduct), await overfetchNeeded(INTERNS, 3, isProduct)],
      expected: [4, 5],
    },
    {
      id: 'engineers-product-ranks',
      compute: async () => {
        const a = await acme();
        return a.s.vector(ENGINEERS, 29).map((r, i) => (isProduct(a.s.byId.get(r.id)) ? i + 1 : 0)).filter(Boolean).slice(0, 3);
      },
      expected: [6, 8, 11],
    },
    {
      id: 'syn-setup',
      compute: async () => { const e = await runExperiment(); return [e.size, e.queries, e.indexSize, e.rows.far.queries]; },
      expected: [2000, 40, 2000, 36],
    },
    {
      id: 'syn-matches',
      compute: async () => { const { rows } = await runExperiment(); return ['none', 'half', 'tenth', 'rare', 'far'].map((n) => rows[n].matches); },
      expected: [2000, 989, 198, 17, 40],
    },
    {
      id: 'syn-post',
      compute: async () => { const { rows } = await runExperiment(); return ['none', 'half', 'tenth', 'rare', 'far'].flatMap((n) => [rows[n].post, rows[n].postEmpty, rows[n].post10]); },
      expected: [10, 0, 10, 4.68, 0, 10, 0.83, 19, 7.93, 0.28, 29, 0.95, 0.25, 32, 1.31],
      tolerance: 0.006,
    },
    {
      id: 'syn-pre-walk',
      compute: async () => { const { rows } = await runExperiment(); return ['none', 'half', 'tenth', 'rare', 'far'].flatMap((n) => [rows[n].pre, rows[n].recall, rows[n].comps]); },
      expected: [2000, 0.86, 213, 989, 0.95, 296, 198, 0.99, 802, 17, 1, 2000, 40, 1, 1712],
      tolerance: 0.6,
    },
    {
      id: 'syn-pre-walk-recall',
      compute: async () => { const { rows } = await runExperiment(); return ['none', 'half', 'tenth', 'rare', 'far'].map((n) => rows[n].recall); },
      expected: [0.86, 0.95, 0.99, 1, 1],
      tolerance: 0.006,
    },
    {
      id: 'syn-capped',
      compute: async () => { const { rows } = await runExperiment(); return ['none', 'half', 'tenth', 'rare', 'far'].flatMap((n) => [rows[n].capRet, rows[n].capEmpty]).concat([rows.rare.capRecall]); },
      expected: [10, 0, 10, 0, 10, 0, 4.68, 0, 2.94, 21, 0.46],
      tolerance: 0.006,
    },
    {
      id: 'tenant-arith',
      compute: () => [10_000_000 / 1000, 1 / 1000],
      expected: [10000, 0.001],
    },
    {
      id: 'syn-scan40',
      compute: async () => { const { rows } = await runExperiment(); return [0.1 * 40, rows.tenth.scan40]; },
      expected: [4, 3.63],
      tolerance: 0.006,
    },
  ],
};
