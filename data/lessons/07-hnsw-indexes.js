// Lesson #31 — HNSW Indexes.
//
// The measured trade-offs use ILLUSTRATIVE clustered vectors (engine/search/synthetic.js),
// because the 29 Acme passages are too few to show what an index saves. Graphs are built
// lazily and shared between checks so the whole lesson computes in about two seconds.

import { buildHNSW, exactTopK, measureHNSW } from '../../engine/search/hnsw.js';
import { clusteredVectors, clusteredQueries } from '../../engine/search/synthetic.js';
import { traceHNSW } from '../../engine/search/hnsw-trace.js';
import { loadAcmeSearch } from '../../engine/search/acme-search.js';
import { recallAtK } from '../../engine/evals/retrieval-metrics.js';

/** The illustrative "lab": 16-dimension unit vectors in 20 clusters, 50 queries from the same clusters. */
const LAB = { dims: 16, clusters: 20, seed: 7 };
const memo = new Map();
const once = (key, fn) => {
  if (!memo.has(key)) memo.set(key, fn());
  return memo.get(key);
};
const labItems = (n) => once(`items-${n}`, () => clusteredVectors({ n, ...LAB }));
const labQueries = () => once('queries', () => clusteredQueries({ count: 50, ...LAB }));
const labGraph = (n, M = 8, efConstruction = 64) => once(`graph-${n}-${M}-${efConstruction}`, () => buildHNSW(labItems(n), { M, efConstruction, seed: 11 }));
/** [recall@10, average distance comparisons] over the 50 lab queries. */
const labMeasure = (n, ef, M = 8, efConstruction = 64) => {
  const m = measureHNSW(labGraph(n, M, efConstruction), labItems(n), labQueries(), { k: 10, ef });
  return [+m.recall.toFixed(3), +m.comparisons.toFixed(1)];
};
const linksPerItem = (g) => g.nodes().reduce((s, node) => s + node.links.reduce((a, l) => a + l.length, 0), 0) / g.size;

/** The Acme graph with the same settings as the `hnsw` visualization (M 3, efConstruction 16, seed 2). */
const ACME_PARAMS = { M: 3, efConstruction: 16, seed: 2 };
async function acmeTrace(query, ef, k = 3) {
  const s = await loadAcmeSearch();
  const graph = once('acme-graph', () => buildHNSW(s.items, ACME_PARAMS));
  const v = s.store.embed(query).vector;
  const exact = exactTopK(s.items, v, k).map((r) => r.id);
  const { result } = traceHNSW({ graph, queryVector: v, queryLabel: query, k, ef, positions: {}, exact });
  return { graph, comparisons: result.comparisons, hits: result.results.filter((r) => exact.includes(r.id)).length };
}

export default {
  id: 'hnsw-indexes',
  topic: 31,
  title: 'HNSW Indexes',
  track: 'rag',
  level: 'intermediate',
  module: 7,
  minutes: 40,
  summary: 'HNSW is a layered graph that finds nearly the closest vectors while comparing the query with only a small fraction of them. You tune how wide it searches, and you measure the price as recall against exact search.',
  objectives: [
    'Explain why exact nearest-neighbour search gets slow, and what "approximate" gives up.',
    'Describe how an HNSW search descends the layers greedily and then explores layer 0 with a beam of width ef.',
    'Predict what M, efConstruction and ef do to recall, query cost, build cost and memory, and measure recall@k against exact search.',
    'Decide when an index is worth building and when exact search is the better choice.',
  ],
  prerequisites: ['vector-databases', 'pgvector', 'cosine-similarity'],
  related: ['metadata-filtering', 'quantization', 'recall-at-k', 'semantic-caching', 'cost-optimization'],
  keyTerms: [
    { term: 'approximate nearest neighbour search', definition: 'Finding vectors that are very probably among the closest to a query, without comparing it with every vector. Often shortened to ANN.' },
    { term: 'brute force', definition: 'Exact search: compare the query with every stored vector and keep the closest. Always correct, but the cost grows with the size of the collection.' },
    { term: 'HNSW', definition: 'Hierarchical Navigable Small World: a graph index in which each vector is linked to some of its neighbours, arranged in layers that get sparser towards the top.' },
    { term: 'small-world graph', definition: 'A graph where most links are short but a few are long, so any node can be reached from any other in a small number of hops.' },
    { term: 'entry point', definition: 'The single node in the top layer where every HNSW search starts.' },
    { term: 'greedy search', definition: 'Repeatedly moving to whichever neighbour is closest to the target, and stopping when no neighbour is closer than where you are.' },
    { term: 'beam', definition: 'The list of the best candidates found so far during a search. A wider beam keeps more alternatives open, so it misses less but costs more.' },
    { term: 'M', definition: 'The HNSW build parameter for how many links each node keeps per layer. More links give better recall and use more memory. pgvector calls it m.' },
    { term: 'efConstruction', definition: 'The beam width used while building the graph, when each new node looks for neighbours. Larger means a better graph and a slower build. pgvector calls it ef_construction.' },
    { term: 'ef', definition: 'The beam width used at query time on layer 0. Larger means better recall and slower queries. pgvector calls it hnsw.ef_search. It can change per query without rebuilding.' },
    { term: 'recall@k', definition: 'For an index: the fraction of the true k nearest neighbours (found by exact search) that the index returned in its top k. 1 means nothing was missed.' },
    { term: 'distance comparison', definition: 'Computing the distance between the query and one stored vector. Counting them is a hardware-independent way to compare search costs.' },
    { term: 'tombstone', definition: 'A marker saying a record was deleted. The node stays in the graph to help searches travel, but is never returned as a result.' },
  ],
  checked: [
    {
      subject: 'pgvector HNSW index options (m, ef_construction), the hnsw.ef_search setting and the notes on build time and vacuuming',
      version: 'README of the main branch (its installation instructions reference v1.0.0)',
      date: '2026-12-20',
      source: 'https://github.com/pgvector/pgvector',
    },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Like asking for directions: take the highways first to get near, then local streets to find the exact house. Fast, approximate nearest-neighbour search.' },
      { type: 'p', text: 'Nobody drives to a friend\'s house by trying every street in the country. You take the motorway to the right city, a main road to the right district, and only then walk the side streets, checking house numbers. You look at a tiny fraction of all the streets, and you still arrive.' },
      { type: 'p', text: 'An [[HNSW]] index does this for vectors. A few vectors sit on a sparse "highway" layer with long links; every vector sits on the dense bottom layer of "local streets". A search uses the highways to get near the query, then explores the local streets to find the closest vectors — comparing the query with only a small part of the collection.' },
      { type: 'callout', kind: 'reality', title: 'The catch', text: 'Directions can occasionally lead you to a house two doors down from the one you wanted. HNSW can likewise miss a true nearest neighbour. That is why it is called [[approximate nearest neighbour search]], and why you always measure how much it misses.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'In [Vector Databases](#/lesson/vector-databases) and [pgvector](#/lesson/pgvector) you searched **exactly**: compare the query with every stored vector and keep the k closest. That is called [[brute force]], and it never misses.' },
      { type: 'p', text: 'An **index** is a structure built ahead of time so a query can skip most of that work. HNSW stands for **Hierarchical Navigable Small World**:' },
      {
        type: 'list',
        items: [
          '**Graph**: each vector is a node, linked to some of its nearest neighbours.',
          '**Small world**: a [[small-world graph]] mixes many short links with a few long ones, so you can get from anywhere to anywhere in a handful of hops — the "six degrees of separation" idea.',
          '**Navigable**: from any node you can head towards a target just by always stepping to the neighbour closest to it.',
          '**Hierarchical**: the graph has layers. Layer 0 holds every node. Each higher layer holds a random, much smaller subset — the highways.',
        ],
      },
      { type: 'p', text: 'The algorithm was published by Malkov and Yashunin (the HNSW paper). It is widely used: pgvector offers it, as do many dedicated vector databases. This lesson teaches the idea with the course\'s own small implementation, `engine/search/hnsw.js`, which follows the published algorithm but uses plain sorted arrays so it is easy to read.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Exact search cost grows in a straight line with the collection: twice the vectors, twice the work. Each comparison is itself hundreds of multiplications, one per dimension.' },
      {
        type: 'worked',
        title: 'What one exact search costs',
        checkId: 'exact-cost',
        steps: [
          { text: 'Comparisons for one query over 1,000,000 stored vectors', value: '1,000,000' },
          { text: 'Multiplications per comparison with 384-dimension embeddings', value: '384' },
          { text: 'Multiplications for one query: 1,000,000 × 384', value: '384,000,000' },
        ],
        result: 'Every query pays this, and it keeps growing as you add documents. For thousands of vectors it is fine; for millions under heavy traffic it is usually too slow.',
      },
      { type: 'p', text: 'An approximate index changes the deal: compare with a few hundred vectors instead of all of them, and accept that occasionally one of the true top results is missed. Whether that is acceptable is something you **measure**, with [[recall@k]] — the fraction of the true top k (from exact search) that the index also returned.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'An HNSW index holds 2,000 illustrative vectors. You ask for the 10 nearest with a query beam of 40. Roughly how many of the 2,000 vectors does the search compare the query with?',
        checkId: 'speedup',
        options: [
          { text: 'All 2,000 — it has to, to be sure', explain: 'That is exact search. An index exists precisely to avoid this, at the price of not being sure.' },
          { text: 'About 1,000 — half of them', explain: 'Much better than that: the graph steers the search towards the query early, so most of the collection is never touched.' },
          { text: 'About 200', correct: true, explain: 'On average 195 comparisons over 50 queries — about 10.3 times fewer than exact search — while finding about 90% of the true top 10.' },
          { text: 'About 10 — one per result', explain: 'It must look at more candidates than it returns, or it would have nothing to choose from.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Step 1: navigate a graph greedily.** Suppose every node is linked to a few neighbours. To find the node nearest a query, start anywhere and repeat: look at the current node\'s neighbours; if one is closer to the query, move there; if none is, stop. This is [[greedy search]]. It is cheap — you only compare with neighbours along the way — but it can stop at a **local minimum**: a node with no closer neighbour that is still not the closest node overall.' },
      { type: 'p', text: '**Step 2: add layers so the first hops are long.** If the graph only had short links, a search starting far away would need many hops. HNSW gives every new node a random **top layer**: everyone is on layer 0, a few also on layer 1, fewer on layer 2, and so on. Upper layers are sparse, so their links span long distances — highways. Searches start at one fixed [[entry point]] on the top layer.' },
      {
        type: 'worked',
        title: 'How many nodes reach each layer (2,000 illustrative vectors, M = 8)',
        checkId: 'layers',
        steps: [
          { text: 'Layer 0 holds every node', value: '2,000' },
          { text: 'Chance of also reaching layer 1 is about 1 in M; expected 2,000 ÷ 8 = 250', value: '253 measured' },
          { text: 'Layer 2: expected 2,000 ÷ 64 = 31.25', value: '27 measured' },
          { text: 'Layer 3', value: '2 measured (the top; one is the entry point)' },
        ],
        result: 'Each layer up has roughly M times fewer nodes. The levels are random, so the measured counts wander around the expected ones; the seed makes them repeatable.',
      },
      { type: 'p', text: '**Step 3: search = greedy descent, then a beam on layer 0.**' },
      {
        type: 'flow',
        steps: [
          { label: '1. Enter at the top', detail: 'Start at the entry point on the highest layer.' },
          { label: '2. Greedy on each upper layer', detail: 'Hop to closer neighbours until none is closer; that node becomes the start for the layer below.' },
          { label: '3. Beam search on layer 0', detail: 'Keep the ef best candidates found so far; repeatedly expand the nearest unexpanded one.' },
          { label: '4. Return the top k', detail: 'The k closest members of the beam.' },
        ],
      },
      { type: 'p', text: 'On layer 0 a single greedy walk would fall into local minima too often, so HNSW keeps a [[beam]]: a list of the best [[ef]] candidates seen so far. It repeatedly takes the closest candidate it has not yet expanded, compares the query with that node\'s unseen neighbours, and adds any that beat the worst member of the beam. It stops when the nearest unexpanded candidate is farther than everything in a full beam. A wider beam explores more side streets: fewer misses, more [[distance comparison|distance comparisons]].' },
      { type: 'p', text: '**Step 4: building the graph.** Items are inserted one at a time. Each new item draws its random top layer, then runs the same search to find its nearest existing nodes on each layer it belongs to — with a beam of width [[efConstruction]]. It links to up to [[M]] of them, chosen to point in different directions rather than all into one crowd, and those nodes link back. If a node now has too many links, its list is pruned. In this course\'s engine a node keeps up to M links on each upper layer and up to 2·M on layer 0.' },
      {
        type: 'worked',
        title: 'One query, two beam widths (2,000 illustrative vectors, k = 10)',
        checkId: 'one-query',
        steps: [
          { text: 'Exact search: compare with every vector', value: '2,000 comparisons, recall@10 = 1' },
          { text: 'HNSW with ef = 10', value: '96 comparisons, recall@10 = 0.7 (7 of the true 10)' },
          { text: 'HNSW with ef = 40', value: '204 comparisons, recall@10 = 0.9 (9 of the true 10)' },
        ],
        result: 'Recall@10 = (true top-10 items the index returned) ÷ 10. A wider beam bought two more true neighbours for about twice the comparisons — still a tenth of exact search.',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Comparisons are a fair proxy, not a stopwatch. Real latency also depends on memory access patterns, how much of the graph fits in RAM, disk reads and the database around the index. And these numbers come from 16-dimension made-up clusters; real embeddings have hundreds of dimensions and their own shape. Always re-measure on your own data.',
      },
      { type: 'p', text: '**Inserts and deletes.** An insert is just one more step of the build: search for neighbours, link, prune — so adding rows to an indexed table is slower than to an unindexed one, and a larger efConstruction makes it slower still. Deletes are harder: removing a node can cut paths other searches relied on. A common approach is a [[tombstone]] — the node stays in the graph for travelling through but is never returned — with the links repaired or the index rebuilt later. In pgvector, the documentation notes that vacuuming an HNSW index can take a while, and suggests reindexing first.' },
    ],
    visual: [
      { type: 'p', text: 'The visualization builds an HNSW graph over the 29 Acme passages (M = 3 so the layers are visible) and replays one search step by step: the descent through the upper layers, then the beam on layer 0, with the running count of comparisons.' },
      { type: 'label', kind: 'precomputed' },
      { type: 'viz', id: 'hnsw' },
      {
        type: 'list',
        items: [
          'The Acme graph has 5 layers holding 29, 10, 4, 2 and 1 passages from the bottom up.',
          'With the default settings (k = 3, ef = 4), "How many leave days do interns get?" compares with 15 of the 29 passages and finds all 3 true nearest.',
          'Now pick "How long does delivery take?". With ef = 4 it compares with 16 passages but finds only 2 of the 3 true nearest. Raise ef to 10: 26 comparisons, all 3 found.',
        ],
      },
      { type: 'p', text: 'With only 29 items there is little to save — even ef = 10 touches almost everything. The point of the visualization is the *path*; the savings appear at thousands of items, as the measurements in Trade-offs show.' },
    ],
    code: [
      { type: 'p', text: 'The playground has the same engine: `ai.buildHNSW(items, { M, efConstruction, seed })` returns a graph whose `search(vector, { k, ef })` gives `results` and the number of `comparisons`; `ai.exactTopK` is the brute-force answer key; `ai.measureHNSW` averages recall and comparisons over many queries. The vectors from `ai.clusteredVectors` are illustrative.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'hnsw-vs-exact',
            title: 'Exact search vs HNSW on one query',
            description: 'Build an index over 1,000 illustrative vectors and compare its answer with brute force.',
            code: `const items = ai.clusteredVectors({ n: 1000, dims: 16, clusters: 20, seed: 7 });
const [query] = ai.clusteredQueries({ count: 1, dims: 16, clusters: 20, seed: 7 });

const graph = ai.buildHNSW(items, { M: 8, efConstruction: 64, seed: 11 });
console.log('layer sizes, bottom up:', graph.layerCounts().join(' / '));

const exact = ai.exactTopK(items, query.vector, 10).map((r) => r.id);   // compares with all 1,000
const approx = graph.search(query.vector, { k: 10, ef: 40 });
const ids = approx.results.map((r) => r.id);

console.log('exact top 10:', exact.join(' '));
console.log('HNSW top 10 :', ids.join(' '));
console.log('recall@10   :', ai.metrics.recallAtK(ids, exact, 10));
console.log('comparisons :', approx.comparisons, 'of', items.length);
`,
          },
          {
            id: 'hnsw-ef-sweep',
            title: 'The speed–recall dial',
            description: 'Measure recall@10 and comparisons for several beam widths over 50 queries.',
            code: `const items = ai.clusteredVectors({ n: 1000, dims: 16, clusters: 20, seed: 7 });
const queries = ai.clusteredQueries({ count: 50, dims: 16, clusters: 20, seed: 7 });
const graph = ai.buildHNSW(items, { M: 8, efConstruction: 64, seed: 11 });

const rows = [10, 20, 40, 80, 160].map((ef) => {
  const m = ai.measureHNSW(graph, items, queries, { k: 10, ef });
  return { ef, 'recall@10': +m.recall.toFixed(3), comparisons: +m.comparisons.toFixed(1), 'exact search uses': items.length };
});
console.table(rows);
// Try: change M to 4 or 16 and rebuild. What happens to recall at the same ef?
`,
          },
          {
            id: 'hnsw-acme',
            title: 'Index the Acme passages',
            description: 'The same index over the real course passages, using a filter to skip "deleted" ones.',
            code: `const items = ai.passages.map((p) => ({ id: p.id, vector: ai.embed(p.heading + '. ' + p.text) }));
const graph = ai.buildHNSW(items, { M: 3, efConstruction: 16, seed: 2 });
console.log(graph.size, 'passages in', graph.topLayer + 1, 'layers:', graph.layerCounts().join(' / '));

const q = ai.embed('How long does delivery take?');
for (const ef of [4, 10]) {
  const r = graph.search(q, { k: 3, ef });
  console.log('ef', ef, '->', r.results.map((x) => x.id).join(', '), '|', r.comparisons, 'comparisons');
}
console.log('exact     ->', ai.exactTopK(items, q, 3).map((x) => x.id).join(', '));

// A tombstone: the node still helps the walk, but is never returned.
const deleted = new Set(['faq-shipping']);
const r = graph.search(q, { k: 3, ef: 10, accept: (id) => !deleted.has(id) });
console.log('after deleting faq-shipping ->', r.results.map((x) => x.id).join(', '));
`,
          },
        ],
      },
      { type: 'p', text: 'In pgvector you set the same three knobs in SQL. These statements are adapted from the official pgvector documentation (operator class and query filled in):' },
      {
        type: 'code',
        lang: 'sql',
        readOnly: 'SQL — adapted from the pgvector documentation, run it against your own Postgres',
        code: `CREATE INDEX ON items USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

SET hnsw.ef_search = 100;

BEGIN;
SET LOCAL hnsw.ef_search = 100;
SELECT id FROM items ORDER BY embedding <=> '[3,1,2]' LIMIT 5;
COMMIT;`,
        notes: [
          { line: 1, text: 'Build parameters. The documentation describes `m` as the max number of connections per layer (16 by default) and `ef_construction` as the size of the candidate list while building (64 by default). The pgvector example uses `vector_l2_ops`; this one uses the cosine operator class, which must match the `<=>` query.' },
          { line: 3, text: 'The query-time beam, `hnsw.ef_search` (40 by default). A higher value gives better recall at the cost of speed.' },
          { line: 6, text: '`SET LOCAL` inside a transaction changes it for that transaction only — useful for one query that needs higher recall.' },
        ],
      },
      { type: 'p', text: 'Our lab uses smaller values (M = 8) because it has only thousands of 16-dimension vectors. Do not copy the lab\'s numbers into production: the pgvector documentation advises using the defaults unless you are seeing low recall.' },
    ],
    tradeoffs: [
      { type: 'p', text: 'All of these were measured with the course engine on 50 queries over illustrative clustered vectors (16 dimensions, 20 clusters). The shape of the trade-off is general; the exact numbers belong to this data.' },
      { type: 'label', kind: 'illustrative' },
      {
        type: 'table',
        caption: 'The query beam ef (2,000 vectors, M = 8, efConstruction = 64, k = 10). Exact search uses 2,000 comparisons with recall 1.',
        head: ['ef', 'recall@10', 'Average comparisons'],
        rows: [
          ['10', '0.706', '110.6'],
          ['20', '0.846', '149.3'],
          ['40', '0.898', '195.0'],
          ['80', '0.980', '278.8'],
          ['160', '0.996', '441.2'],
        ],
      },
      { type: 'p', text: 'Each doubling of ef buys recall, with diminishing returns, for more comparisons. Choosing ef means picking the cheapest point that meets your recall target. Because ef is a query-time setting, you can change it without rebuilding.' },
      {
        type: 'table',
        caption: 'Links per node M (1,000 vectors, efConstruction = 64, ef = 40, k = 10).',
        head: ['M', 'Links per node (average)', 'Build comparisons per item', 'recall@10', 'Query comparisons'],
        rows: [
          ['4', '7.54', '171.7', '0.946', '125.9'],
          ['8', '13.82', '193.4', '0.972', '180.4'],
          ['16', '26.64', '207.8', '0.986', '211.1'],
        ],
      },
      { type: 'p', text: 'More links make the graph better connected, so the same ef finds more true neighbours — but every expanded node has more neighbours to compare, the build does more work, and the links take memory. Changing M means rebuilding the index.' },
      {
        type: 'table',
        caption: 'The build beam efConstruction (1,000 vectors, M = 8, ef = 40, k = 10).',
        head: ['efConstruction', 'Build comparisons per item', 'recall@10', 'Query comparisons'],
        rows: [
          ['16', '66.7', '0.838', '129.5'],
          ['64', '193.4', '0.972', '180.4'],
        ],
      },
      { type: 'p', text: 'A narrow build beam builds about three times faster here but picks worse neighbours, and that graph quality is baked in: queries then find fewer true neighbours at the same ef.' },
      {
        type: 'worked',
        title: 'Memory for the links (4 bytes per link — an assumption for this estimate)',
        checkId: 'link-bytes',
        steps: [
          { text: 'M = 4: 7.54 links × 4 bytes', value: '30.2 bytes per item' },
          { text: 'M = 8: 13.82 links × 4 bytes', value: '55.3 bytes per item' },
          { text: 'M = 16: 26.64 links × 4 bytes', value: '106.6 bytes per item' },
          { text: 'For comparison, one 16-dimension vector of 4-byte numbers; one 384-dimension vector', value: '64 bytes; 1,536 bytes' },
        ],
        result: 'Links grow roughly in proportion to M. For real embeddings the vectors usually dominate, and many implementations also keep a copy of each vector inside the index. The pgvector documentation says HNSW uses more memory and builds more slowly than its IVFFlat index.',
      },
      {
        type: 'table',
        caption: 'Growing the collection (M = 8, efConstruction = 64, ef = 80, k = 10).',
        head: ['Vectors', 'Exact search comparisons', 'HNSW comparisons', 'recall@10'],
        rows: [
          ['500', '500', '253.0', '1.000'],
          ['1,000', '1,000', '277.9', '0.998'],
          ['2,000', '2,000', '278.8', '0.980'],
        ],
      },
      { type: 'p', text: 'Exact search quadrupled; HNSW barely moved — that is why indexes win at scale. Two other lessons hide in this table. At 500 vectors HNSW still compared with about half of them, so on small collections an index saves little. And recall slipped as the collection grew at a fixed ef: a bigger collection needs a wider beam for the same recall.' },
      {
        type: 'table',
        caption: 'When to use what.',
        head: ['Situation', 'Choice', 'Why'],
        rows: [
          ['Thousands of vectors, or few queries', 'Exact search, no index', 'Fast enough, perfect recall, nothing to build or tune'],
          ['A filter already narrows rows to a small set', 'Exact search over the filtered rows', 'Comparing a few hundred rows is cheap; see [Metadata Filtering](#/lesson/metadata-filtering)'],
          ['Hundreds of thousands to millions of vectors, many queries', 'HNSW, tuned ef', 'Query cost grows slowly with size'],
          ['Recall too low', 'Raise ef first; then consider M or efConstruction', 'ef needs no rebuild'],
          ['Memory is tight', 'Smaller M, or smaller vectors', 'See [Quantization](#/lesson/quantization)'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Building an index for a small table.** Below a few thousand rows exact search is usually fast enough, exact, and has no build, memory or tuning cost.',
          '**Never measuring recall.** Latency dashboards will not show silent misses. Keep a set of real queries, compute the exact top k, and track recall@k whenever you change ef, M, the data or the embedding model.',
          '**Measuring against the wrong answer key.** Ground truth must come from exact search, not from the same index with a bigger ef — that hides the misses both runs share.',
          '**Tuning M when ef would do.** Raising ef is a setting change; raising M or efConstruction means a rebuild.',
          '**Creating the index before a bulk load.** The pgvector documentation notes it is faster to create the index after loading your initial data, and that builds are much faster when the graph fits in `maintenance_work_mem`.',
          '**Assuming deletes are free.** Deleted nodes linger as tombstones until cleanup; heavy churn can slowly hurt recall and makes maintenance (vacuuming, reindexing) more expensive.',
          '**Forgetting that filters interact with the index.** A selective filter can leave the beam with too few matches. That is the next lesson: [Metadata Filtering](#/lesson/metadata-filtering).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Exact search compares with every vector: perfect recall, cost grows in a straight line with the collection.',
          'HNSW links vectors into a layered graph: sparse highway layers on top, every vector on layer 0.',
          'A search descends greedily from the entry point, then explores layer 0 with a beam of ef candidates.',
          'M (links) and efConstruction (build beam) are fixed at build time; ef (query beam) can change per query.',
          'Measure recall@k against exact search and count comparisons; pick the cheapest setting that meets your recall target.',
          'Small collections, few queries or a selective filter: skip the index.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'hnsw-ef-up',
      type: 'predict',
      difficulty: 'easy',
      title: 'Widen the beam',
      task: 'On the 2,000-vector lab index (M = 8), you raise ef from 20 to 80 and keep k = 10. What happens?',
      expected: 'What happens to recall and to comparisons.',
      options: [
        { text: 'Recall goes up and comparisons go up', correct: true, why: 'A wider beam explores more of layer 0: measured recall rises from 0.846 to 0.98, comparisons from 149.3 to 278.8.' },
        { text: 'Recall goes up and comparisons stay the same', why: 'The extra recall comes from comparing with more nodes; it is not free.' },
        { text: 'Recall stays the same and comparisons go down', why: 'A wider beam can only explore more, never less.' },
      ],
      verify: () => {
        const [r20, c20] = labMeasure(2000, 20);
        const [r80, c80] = labMeasure(2000, 80);
        if (r80 > r20 && c80 > c20) return 'Recall goes up and comparisons go up';
        return c80 === c20 ? 'Recall goes up and comparisons stay the same' : 'Recall stays the same and comparisons go down';
      },
      hints: ['ef is the size of the list of best candidates kept on layer 0.'],
      solution: { explanation: 'ef is the query beam. Wider means more candidates are expanded, so more true neighbours are found and more distances are computed.' },
    },
    {
      id: 'hnsw-recall',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Recall@10 for one query',
      task: 'Exact search gives the true top 10. The index also returns 10 items, and 9 of them are in the true top 10. What is recall@10?',
      expected: 'A number between 0 and 1.',
      answer: 0.9,
      tolerance: 0,
      verify: () => recallAtK(['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 'x'], ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'], 10),
      hints: ['Recall@k = true top-k items returned ÷ k.'],
      solution: { explanation: '9 of the 10 true nearest were returned: 9 ÷ 10 = **0.9**. One true neighbour was missed (and one less-close item took its place).' },
    },
    {
      id: 'hnsw-greedy',
      type: 'build',
      difficulty: 'medium',
      title: 'Write the greedy walk',
      task: 'Implement one layer of HNSW navigation on a tiny 2D graph. `greedyWalk(graph, start, target)` starts at node `start`; at each step it looks at **all** neighbours of the current node and moves to the one closest to `target` (straight-line distance), but only if it is closer than the current node. When no neighbour is closer, it stops. Return the path of node ids, including the start.',
      expected: 'From A towards [8, 5] the path is A, G, D, H, F.',
      starter: `const graph = {
  points: { A: [0, 0], B: [2, 1], C: [4, 0], D: [5, 3], E: [7, 2], F: [8, 5], G: [3, 4], H: [6, 6] },
  links: { A: ['B', 'G'], B: ['A', 'C', 'G'], C: ['B', 'D', 'E'], D: ['C', 'E', 'G', 'H'], E: ['C', 'D', 'F'], F: ['E', 'H'], G: ['A', 'B', 'D'], H: ['D', 'F'] },
};

function greedyWalk(graph, start, target) {
  const path = [start];
  // your code here
  return path;
}

console.log(greedyWalk(graph, 'A', [8, 5]));
`,
      checkCode: `if (typeof greedyWalk !== 'function') ai.check('defines greedyWalk()', false, 'Keep the function name.');
else {
  const g = {
    points: { A: [0, 0], B: [2, 1], C: [4, 0], D: [5, 3], E: [7, 2], F: [8, 5], G: [3, 4], H: [6, 6] },
    links: { A: ['B', 'G'], B: ['A', 'C', 'G'], C: ['B', 'D', 'E'], D: ['C', 'E', 'G', 'H'], E: ['C', 'D', 'F'], F: ['E', 'H'], G: ['A', 'B', 'D'], H: ['D', 'F'] },
  };
  ai.checkEqual('A towards [8, 5]', greedyWalk(g, 'A', [8, 5]), ['A', 'G', 'D', 'H', 'F']);
  ai.checkEqual('A towards [7.5, 1] picks the best neighbour, not the first closer one', greedyWalk(g, 'A', [7.5, 1]), ['A', 'G', 'D', 'E']);
  ai.checkEqual('C towards [1, 5]', greedyWalk(g, 'C', [1, 5]), ['C', 'B', 'G']);
  ai.checkEqual('already at the closest node', greedyWalk(g, 'F', [8, 5]), ['F']);
}`,
      hints: ['Write dist(id) = Math.hypot(x − target[0], y − target[1]).', 'Loop: find the neighbour with the smallest distance; if it is not smaller than the current node\'s, return the path.'],
      solution: {
        explanation: 'This is exactly what HNSW does on each upper layer (with a beam of 1). It is cheap — it only measures neighbours of nodes on the path — but it stops at the first node with no closer neighbour, which is why layer 0 uses a wider beam.',
        code: `const graph = {
  points: { A: [0, 0], B: [2, 1], C: [4, 0], D: [5, 3], E: [7, 2], F: [8, 5], G: [3, 4], H: [6, 6] },
  links: { A: ['B', 'G'], B: ['A', 'C', 'G'], C: ['B', 'D', 'E'], D: ['C', 'E', 'G', 'H'], E: ['C', 'D', 'F'], F: ['E', 'H'], G: ['A', 'B', 'D'], H: ['D', 'F'] },
};

function greedyWalk(graph, start, target) {
  const dist = (id) => Math.hypot(graph.points[id][0] - target[0], graph.points[id][1] - target[1]);
  const path = [start];
  let current = start;
  while (true) {
    let best = current;
    for (const nb of graph.links[current]) if (dist(nb) < dist(best)) best = nb;
    if (best === current) return path;
    current = best;
    path.push(current);
  }
}

console.log(greedyWalk(graph, 'A', [8, 5]));
`,
      },
    },
    {
      id: 'hnsw-fix-recall',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'Fix the bug: recall looks too good',
      task: 'A teammate measures the index\'s recall@10 and reports 0.84 at ef = 10. Their "ground truth" is the same index searched with a wider beam. Fix `recallAt10` so the answer key comes from exact search (`ai.exactTopK`). The result should match `ai.measureHNSW`.',
      expected: 'Average recall@10 at ef = 10 equals what ai.measureHNSW reports (0.65 on this data).',
      starter: `const items = ai.clusteredVectors({ n: 500, dims: 16, clusters: 20, seed: 3 });
const queries = ai.clusteredQueries({ count: 20, dims: 16, clusters: 20, seed: 3 });
const graph = ai.buildHNSW(items, { M: 4, efConstruction: 32, seed: 1 });

function recallAt10(graph, items, queryVector, ef) {
  const found = graph.search(queryVector, { k: 10, ef }).results.map((r) => r.id);
  const truth = graph.search(queryVector, { k: 10, ef: ef * 2 }).results.map((r) => r.id);
  return found.filter((id) => truth.includes(id)).length / 10;
}

const avg = queries.reduce((s, q) => s + recallAt10(graph, items, q.vector, 10), 0) / queries.length;
console.log('recall@10 at ef 10:', avg.toFixed(3));
`,
      checkCode: `if (typeof recallAt10 !== 'function') ai.check('defines recallAt10()', false, 'Keep the function name.');
else {
  const avg10 = queries.reduce((s, q) => s + recallAt10(graph, items, q.vector, 10), 0) / queries.length;
  ai.checkClose('matches measureHNSW at ef 10', avg10, ai.measureHNSW(graph, items, queries, { k: 10, ef: 10 }).recall, 1e-9);
  const avg40 = queries.reduce((s, q) => s + recallAt10(graph, items, q.vector, 40), 0) / queries.length;
  ai.checkClose('matches measureHNSW at ef 40', avg40, ai.measureHNSW(graph, items, queries, { k: 10, ef: 40 }).recall, 1e-9);
}`,
      hints: ['What should the answer key be compared with — the index, or the truth?', 'ai.exactTopK(items, queryVector, 10) returns the true top 10 as { id, score }.'],
      solution: {
        explanation: 'A second run of the same index shares many of the first run\'s misses, so it hides them and inflates recall (0.84 instead of 0.65 here). Ground truth must come from brute force.',
        code: `const items = ai.clusteredVectors({ n: 500, dims: 16, clusters: 20, seed: 3 });
const queries = ai.clusteredQueries({ count: 20, dims: 16, clusters: 20, seed: 3 });
const graph = ai.buildHNSW(items, { M: 4, efConstruction: 32, seed: 1 });

function recallAt10(graph, items, queryVector, ef) {
  const found = graph.search(queryVector, { k: 10, ef }).results.map((r) => r.id);
  const truth = ai.exactTopK(items, queryVector, 10).map((r) => r.id);
  return found.filter((id) => truth.includes(id)).length / 10;
}

const avg = queries.reduce((s, q) => s + recallAt10(graph, items, q.vector, 10), 0) / queries.length;
console.log('recall@10 at ef 10:', avg.toFixed(3));
`,
      },
    },
    {
      id: 'hnsw-scale',
      type: 'predict',
      difficulty: 'medium',
      title: 'Four times the data',
      task: 'The lab collection grows from 500 to 2,000 vectors. Exact search now does 4 times the work. With M = 8 and ef = 80 kept the same, what happens to the average number of comparisons HNSW makes?',
      expected: 'How HNSW comparisons change.',
      options: [
        { text: 'They roughly quadruple too', why: 'That is the straight-line growth of exact search; the graph avoids it.' },
        { text: 'They grow by only about a tenth', correct: true, why: 'Measured: 253.0 comparisons at 500 vectors, 278.8 at 2,000. The upper layers get the search near the query in a few hops whatever the size.' },
        { text: 'They fall, because a bigger graph has more shortcuts', why: 'There are more nodes to sort through, so the cost cannot fall; it just grows slowly.' },
      ],
      verify: () => {
        const ratio = labMeasure(2000, 80)[1] / labMeasure(500, 80)[1];
        if (ratio > 3) return 'They roughly quadruple too';
        return ratio < 1 ? 'They fall, because a bigger graph has more shortcuts' : 'They grow by only about a tenth';
      },
      hints: ['Think of the highways: does a bigger country need many more motorway exits to reach a town?'],
      solution: { explanation: 'HNSW cost grows very slowly with collection size, which is the whole reason to use it at scale. The price shows up elsewhere: recall at a fixed ef slipped from 1.000 to 0.980, so a bigger collection needs a slightly wider beam.' },
    },
    {
      id: 'hnsw-knob',
      type: 'design',
      difficulty: 'medium',
      title: 'Which knob first?',
      task: 'Acme\'s help search runs on pgvector with an HNSW index built with the default settings. A recall check against exact search shows recall@10 of 0.85, and the target is 0.95. Latency has room to spare. What do you try first?',
      expected: 'The cheapest change that addresses recall.',
      options: [
        { text: 'Raise hnsw.ef_search and re-measure recall and latency', correct: true, why: 'It is a query-time setting: no rebuild, can be set per transaction with SET LOCAL, and directly widens the beam.' },
        { text: 'Rebuild the index with a larger m', why: 'It can help, but it costs a full rebuild, more memory and slower inserts. Try the free knob first.' },
        { text: 'Lower ef_construction so the build is faster', why: 'A narrower build beam makes the graph worse, lowering recall.' },
      ],
      hints: ['Which parameters require rebuilding the index?'],
      solution: { explanation: 'Raise ef_search first and measure. Only if recall is still short at an acceptable latency consider rebuilding with a larger m or ef_construction.' },
    },
    {
      id: 'hnsw-breakeven',
      type: 'calculate',
      difficulty: 'hard',
      title: 'When does the build pay for itself?',
      task: 'Building the 1,000-vector lab index (M = 8, efConstruction = 64) cost 193,417 distance comparisons. Each query then costs 180.4 comparisons on average instead of 1,000 for exact search. After how many queries have the comparisons saved paid for the build? Round to the nearest whole query.',
      expected: 'A number of queries.',
      answer: 236,
      tolerance: 1,
      verify: () => {
        const g = labGraph(1000);
        const comps = labMeasure(1000, 40)[1];
        return Math.round(g.buildComparisons / (1000 - comps));
      },
      hints: ['Each query saves 1,000 − 180.4 comparisons.', 'Divide the build cost by the saving per query.'],
      solution: { explanation: 'Saving per query: 1,000 − 180.4 = 819.6. Build cost ÷ saving: 193,417 ÷ 819.6 ≈ **236 queries**. A table queried a handful of times a day may never repay its index; a busy search endpoint repays it in seconds. (Comparisons ignore other costs, such as memory and slower inserts.)' },
    },
    {
      id: 'hnsw-tune',
      type: 'build',
      difficulty: 'hard',
      title: 'Pick the cheapest ef that meets a recall target',
      task: 'Write `tuneEf(graph, items, queries, target, efs)` that measures each ef in `efs` (in increasing order) with `ai.measureHNSW(graph, items, queries, { k: 10, ef })` and returns `{ ef, recall, comparisons }` for the **smallest** ef whose recall is at least `target`. If none reaches it, return `null`.',
      expected: 'On this data a 0.95 target needs ef = 80; an impossible target returns null.',
      starter: `const items = ai.clusteredVectors({ n: 500, dims: 16, clusters: 20, seed: 3 });
const queries = ai.clusteredQueries({ count: 20, dims: 16, clusters: 20, seed: 3 });
const graph = ai.buildHNSW(items, { M: 4, efConstruction: 32, seed: 1 });

function tuneEf(graph, items, queries, target, efs = [10, 20, 40, 80, 160]) {
  // your code here
  const m = ai.measureHNSW(graph, items, queries, { k: 10, ef: efs[0] });
  return { ef: efs[0], recall: m.recall, comparisons: m.comparisons };
}

console.log(tuneEf(graph, items, queries, 0.95));
`,
      checkCode: `if (typeof tuneEf !== 'function') ai.check('defines tuneEf()', false, 'Keep the function name.');
else {
  const efs = [10, 20, 40, 80, 160];
  const truth = (target) => {
    for (const ef of efs) {
      const m = ai.measureHNSW(graph, items, queries, { k: 10, ef });
      if (m.recall >= target) return { ef, recall: m.recall, comparisons: m.comparisons };
    }
    return null;
  };
  const r95 = tuneEf(graph, items, queries, 0.95, efs);
  ai.checkEqual('target 0.95 picks the smallest ef that reaches it', r95 && r95.ef, truth(0.95).ef);
  ai.checkClose('reports that ef\\'s recall', r95 && r95.recall, truth(0.95).recall, 1e-9);
  ai.checkClose('reports that ef\\'s comparisons', r95 && r95.comparisons, truth(0.95).comparisons, 1e-9);
  const r90 = tuneEf(graph, items, queries, 0.9, efs);
  ai.checkEqual('target 0.9', r90 && r90.ef, truth(0.9).ef);
  ai.checkEqual('an unreachable target returns null', tuneEf(graph, items, queries, 1.01, efs), null);
}`,
      hints: ['Loop over efs in order and return as soon as recall >= target.', 'After the loop, return null.'],
      solution: {
        explanation: 'This is how you tune ef in practice: a fixed set of real queries, exact search as the answer key, and the cheapest setting that meets the target. Here 0.95 needs ef = 80 (recall 0.99) and 0.9 needs ef = 40 (recall 0.92). Re-run it whenever the data or embedding model changes.',
        code: `const items = ai.clusteredVectors({ n: 500, dims: 16, clusters: 20, seed: 3 });
const queries = ai.clusteredQueries({ count: 20, dims: 16, clusters: 20, seed: 3 });
const graph = ai.buildHNSW(items, { M: 4, efConstruction: 32, seed: 1 });

function tuneEf(graph, items, queries, target, efs = [10, 20, 40, 80, 160]) {
  for (const ef of efs) {
    const m = ai.measureHNSW(graph, items, queries, { k: 10, ef });
    if (m.recall >= target) return { ef, recall: m.recall, comparisons: m.comparisons };
  }
  return null;
}

console.log(tuneEf(graph, items, queries, 0.95));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does the query-time parameter ef (hnsw.ef_search in pgvector) control?',
      options: [
        { text: 'How many candidates the search keeps in its beam on layer 0', correct: true, explain: 'Wider beam: better recall, more comparisons.' },
        { text: 'How many links each node keeps', explain: 'That is M (m in pgvector), fixed when the index is built.' },
        { text: 'How many results are returned', explain: 'That is k (the LIMIT). In this course\'s engine the beam is never smaller than k.' },
      ],
    },
    {
      question: 'Why does an HNSW search start on the top layer?',
      options: [
        { text: 'The top layers are sparse, so their links are long and get the search near the query in a few hops', correct: true, explain: 'The highways of the easy example.' },
        { text: 'The top layer holds the most important vectors', explain: 'Layers are assigned at random; they say nothing about importance.' },
        { text: 'The top layer holds every vector', explain: 'Layer 0, at the bottom, holds every vector.' },
      ],
    },
    {
      question: 'Your index reports recall@10 = 0.9 against exact search. What does that mean?',
      options: [
        { text: 'On average it returned 9 of the true 10 nearest neighbours', correct: true, explain: 'Recall@k compares the index with brute force.' },
        { text: '90% of its answers are relevant to the user', explain: 'It measures agreement with exact search, not usefulness to a person; see [Recall@k](#/lesson/recall-at-k) for relevance judgments.' },
        { text: 'It is 90% faster than exact search', explain: 'Speed is measured separately, for example with comparisons or latency.' },
      ],
    },
    {
      question: 'Which change requires rebuilding an HNSW index?',
      options: [
        { text: 'Increasing M (links per node)', correct: true, explain: 'M (and efConstruction) shape the graph itself, so a new graph must be built.' },
        { text: 'Increasing ef_search', explain: 'A query-time setting; pgvector even lets you change it per transaction.' },
        { text: 'Asking for k = 5 instead of k = 10', explain: 'k is part of each query.' },
      ],
    },
    {
      question: 'A table holds 800 product descriptions and is searched a few times an hour. Should you add an HNSW index?',
      options: [
        { text: 'Probably not — exact search is fast at that size and has perfect recall', correct: true, explain: 'An index adds build time, memory and tuning for almost no saving on a small, quiet table.' },
        { text: 'Yes — every vector column needs an index', explain: 'Without one, pgvector does exact search, which is fine for small tables.' },
        { text: 'Yes — an index makes results more accurate', explain: 'The opposite: an approximate index can only match or lose recall relative to exact search.' },
      ],
    },
  ],

  checks: [
    { id: 'exact-cost', compute: () => [1_000_000, 384, 1_000_000 * 384], expected: [1_000_000, 384, 384_000_000] },
    {
      id: 'speedup',
      compute: () => {
        const [recall, comps] = labMeasure(2000, 40);
        return [comps, +(2000 / comps).toFixed(1), recall];
      },
      expected: [195, 10.3, 0.898],
      tolerance: 1e-9,
    },
    { id: 'layers', compute: () => [...labGraph(2000).layerCounts(), 2000 / 8, 2000 / 64], expected: [2000, 253, 27, 2, 250, 31.25] },
    {
      id: 'one-query',
      compute: () => {
        const q = labQueries()[0].vector;
        const truth = exactTopK(labItems(2000), q, 10).map((r) => r.id);
        return [10, 40].flatMap((ef) => {
          const r = labGraph(2000).search(q, { k: 10, ef });
          return [r.comparisons, recallAtK(r.results.map((x) => x.id), truth, 10)];
        });
      },
      expected: [96, 0.7, 204, 0.9],
      tolerance: 1e-9,
    },
    // "about twice the comparisons — still a tenth of exact search"
    { id: 'one-query-ratios', compute: () => [+(204 / 96).toFixed(1), +(204 / 2000).toFixed(2)], expected: [2.1, 0.1] },
    { id: 'ef-sweep', compute: () => [10, 20, 40, 80, 160].flatMap((ef) => labMeasure(2000, ef)), expected: [0.706, 110.6, 0.846, 149.3, 0.898, 195, 0.98, 278.8, 0.996, 441.2], tolerance: 1e-9 },
    {
      id: 'm-sweep',
      compute: () => [4, 8, 16].flatMap((M) => {
        const g = labGraph(1000, M, 64);
        return [+linksPerItem(g).toFixed(2), +(g.buildComparisons / 1000).toFixed(1), ...labMeasure(1000, 40, M, 64)];
      }),
      expected: [7.54, 171.7, 0.946, 125.9, 13.82, 193.4, 0.972, 180.4, 26.64, 207.8, 0.986, 211.1],
      tolerance: 1e-9,
    },
    {
      id: 'efc-sweep',
      compute: () => [16, 64].flatMap((efC) => [+(labGraph(1000, 8, efC).buildComparisons / 1000).toFixed(1), ...labMeasure(1000, 40, 8, efC)]),
      expected: [66.7, 0.838, 129.5, 193.4, 0.972, 180.4],
      tolerance: 1e-9,
    },
    // "builds about three times faster"
    { id: 'efc-ratio', compute: () => +(labGraph(1000, 8, 64).buildComparisons / labGraph(1000, 8, 16).buildComparisons).toFixed(1), expected: 2.9, tolerance: 1e-9 },
    {
      id: 'link-bytes',
      compute: () => [...[4, 8, 16].map((M) => +(4 * +linksPerItem(labGraph(1000, M, 64)).toFixed(2)).toFixed(1)), 16 * 4, 384 * 4],
      expected: [30.2, 55.3, 106.6, 64, 1536],
      tolerance: 1e-9,
    },
    { id: 'scale', compute: () => [500, 1000, 2000].flatMap((n) => labMeasure(n, 80)), expected: [1, 253, 0.998, 277.9, 0.98, 278.8], tolerance: 1e-9 },
    // "compared with about half of them" at 500; "grow by only about a tenth" from 500 to 2,000
    { id: 'scale-ratios', compute: () => [+(labMeasure(500, 80)[1] / 500).toFixed(2), +(labMeasure(2000, 80)[1] / labMeasure(500, 80)[1]).toFixed(2)], expected: [0.51, 1.1], tolerance: 1e-9 },
    {
      id: 'breakeven',
      compute: () => {
        const g = labGraph(1000);
        const comps = labMeasure(1000, 40)[1];
        return [g.buildComparisons, comps, 1000 - comps, Math.round(g.buildComparisons / (1000 - comps))];
      },
      expected: [193417, 180.4, 819.6, 236],
      tolerance: 1e-9,
    },
    {
      id: 'acme-viz',
      compute: async () => {
        const interns = await acmeTrace('How many leave days do interns get?', 4);
        const d4 = await acmeTrace('How long does delivery take?', 4);
        const d10 = await acmeTrace('How long does delivery take?', 10);
        return [interns.graph.size, interns.graph.topLayer + 1, ...interns.graph.layerCounts(), interns.comparisons, interns.hits, d4.comparisons, d4.hits, d10.comparisons, d10.hits];
      },
      expected: [29, 5, 29, 10, 4, 2, 1, 15, 3, 16, 2, 26, 3],
    },
    {
      id: 'exercise-data',
      compute: () => {
        const items = clusteredVectors({ n: 500, dims: 16, clusters: 20, seed: 3 });
        const queries = clusteredQueries({ count: 20, dims: 16, clusters: 20, seed: 3 });
        const g = buildHNSW(items, { M: 4, efConstruction: 32, seed: 1 });
        const wrong = queries.reduce((s, q) => {
          const found = g.search(q.vector, { k: 10, ef: 10 }).results.map((r) => r.id);
          const key = g.search(q.vector, { k: 10, ef: 20 }).results.map((r) => r.id);
          return s + found.filter((id) => key.includes(id)).length / 10;
        }, 0) / queries.length;
        const r = (ef) => +measureHNSW(g, items, queries, { k: 10, ef }).recall.toFixed(3);
        return [+wrong.toFixed(3), r(10), r(40), r(80)];
      },
      expected: [0.84, 0.65, 0.92, 0.99],
      tolerance: 1e-9,
    },
  ],
};
