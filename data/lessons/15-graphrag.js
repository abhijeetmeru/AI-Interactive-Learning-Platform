// Lesson #78 — GraphRAG.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { buildIndex, compareGraphRag, extractAll, resolveEntities, buildGraph, louvain } from '../../engine/advanced-rag/graphrag.js';
import { LAUNCH_DOCS } from '../../data/advanced-rag/launch-docs.js';

let model = null;
async function setup() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
const cache = {};
const compare = async (mode = 'resolved') => (cache[mode] ??= compareGraphRag({ llm: await setup(), mode }));
const row = async (id, mode) => (await compare(mode)).rows.find((r) => r.id === id);
const triangles = () => {
  const nodes = new Map(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => [n, { name: n }]));
  const edges = [['a', 'b'], ['b', 'c'], ['a', 'c'], ['d', 'e'], ['e', 'f'], ['d', 'f'], ['c', 'd']].map(([source, target]) => ({ source, target }));
  return louvain({ nodes, edges });
};
function within(graph, start, hops) {
  const dist = new Map(start.map((n) => [n, 0]));
  let frontier = [...start];
  for (let h = 1; h <= hops; h++) {
    const next = [];
    for (const n of frontier) for (const e of graph.edges) {
      const o = e.source === n ? e.target : e.target === n ? e.source : null;
      if (o && !dist.has(o)) {
        dist.set(o, h);
        next.push(o);
      }
    }
    frontier = next;
  }
  return graph.edges.filter((e) => dist.has(e.source) && dist.has(e.target));
}

export default {
  id: 'graphrag',
  topic: 78,
  title: 'GraphRAG',
  track: 'rag',
  level: 'advanced',
  module: 15,
  minutes: 35,
  summary: 'GraphRAG builds a knowledge graph from your documents: a model extracts the people, companies, products and the links between them, names that mean the same thing are merged, and closely linked groups (communities) get a written summary. Questions that need facts from several documents, or a view of the whole collection, can then be answered from the graph. On Acme\u2019s launch notes it named 4 of 4 suppliers where chunk RAG named 1, and covered 5 of 5 risk themes where chunk RAG covered 1, at the price of 19 model calls before the first question.',
  objectives: [
    'Describe GraphRAG\u2019s indexing steps: extraction, entity resolution, community detection and community reports.',
    'Explain why chunk RAG misses facts that are spread over several documents, and how local search over a graph finds them.',
    'Explain global search (map-reduce over community reports) and when it beats top-k retrieval.',
    'Weigh GraphRAG\u2019s indexing cost and its new failure modes, such as unmerged names, against what it gains.',
  ],
  prerequisites: ['vector-databases', 'chunking-strategies', 'hybrid-search'],
  related: ['agentic-rag', 'contextual-retrieval', 'parent-child-chunking', 'recall-at-k', 'context-engineering', 'orchestrator-worker'],
  checked: [
    { subject: 'GraphRAG documentation: overview, default dataflow (entity merging, hierarchical Leiden), local and global search', version: 'graphrag 3.3.0 (main branch docs)', date: '2026-12-21', source: 'https://github.com/microsoft/graphrag/tree/main/docs' },
    { subject: 'Edge et al., From Local to Global: A Graph RAG Approach to Query-Focused Summarization', version: 'arXiv 2404.16130v2 (19 Feb 2025)', date: '2026-12-21', source: 'https://arxiv.org/abs/2404.16130' },
  ],
  keyTerms: [
    { term: 'knowledge graph', definition: 'Facts stored as nodes (things such as a supplier or a project) joined by labelled edges (relations such as SUPPLIES or USES).' },
    { term: 'entity', definition: 'A thing the documents talk about (a person, company, product, part, place or event) that becomes a node in the graph.' },
    { term: 'relation', definition: 'A labelled link between two entities, with a short description and the document it came from.' },
    { term: 'entity resolution', definition: 'Deciding which differently written names refer to the same thing ("SMW", "Sahyadri Metals", "Sahyadri Metal Works") and merging them into one node.' },
    { term: 'community', definition: 'A group of entities more densely linked to each other than to the rest of the graph, found by an algorithm such as Louvain or Leiden.' },
    { term: 'modularity', definition: 'A score for a split of a graph into communities: the share of links that fall inside communities minus the share you would expect by chance. Higher is a better split.' },
    { term: 'community report', definition: 'A written summary of one community\u2019s entities and relations, produced at indexing time.' },
    { term: 'local search', definition: 'Answering from the neighbourhood of the entities that match the question: their relations, nearby entities and source text.' },
    { term: 'global search', definition: 'Answering a question about the whole collection by asking every community report for relevant points (map) and combining the best ones (reduce).' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Build a map of people, companies and their links from many documents to answer "Which suppliers are connected to delayed projects?"' },
      { type: 'p', text: 'Think of an investigator\u2019s pin board. Each note on the desk says one small thing: "the Trail 500 Gen 2 uses cells from Volta", "the launch is delayed", "SMW makes the cargo frames". No single note answers the question. Pinning the names to the board and drawing string between them does: follow the string from each delayed project to its parts, and from the parts to whoever makes them.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Documents', detail: '12 launch notes' },
          { label: 'Extract', detail: 'entities + relations, 1 call each' },
          { label: 'Resolve', detail: 'merge names for one thing' },
          { label: 'Communities', detail: 'Louvain, no model' },
          { label: 'Reports', detail: '1 summary per community' },
          { label: 'Ask', detail: 'local or global search' },
        ],
      },
      { type: 'p', text: 'GraphRAG adds a [[knowledge graph]] to retrieval. At indexing time a model reads every document and lists its [[entity|entities]] and the [[relation|relations]] between them. [[entity resolution|Entity resolution]] merges names written differently for the same thing. An algorithm groups the graph into [[community|communities]] and a model writes a [[community report]] for each. At question time, [[local search]] answers from the neighbourhood of the entities that match the question, and [[global search]] combines points from every community report.' },
      { type: 'p', text: 'The lesson\u2019s data is 12 short internal documents about Acme\u2019s three 2027 launches (Trail 500 Gen 2, City 3 Cargo, Kids 16): a launch plan, bills of materials, an inspection report, a supplier visit, status notes, a logistics note, a supplier list and a marketing calendar. Each story is spread across several notes, and one supplier is written three ways.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The extraction model returns the course author\u2019s scripted extraction of each document (written to look like a careful model\u2019s output, names copied exactly). The resolver, report writer and answerer are rule-based Mock LLM scenarios: the answerer can only combine facts that are in its context. The graph code, the Louvain communities, keyword search and token counts are real. This follows the method of the GraphRAG paper and Microsoft\u2019s open-source GraphRAG; it is not that library.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Facts spread over documents.** "Which suppliers are connected to delayed projects?" needs a status note (delayed), a bill of materials (what the project uses) and maybe a supplier visit. Top-k retrieval returns the passages that match the words of the question, which are rarely all three.',
          '**Questions about everything.** "What are the main risks?" is about the whole collection. No small set of passages answers it; a keyword or vector search mostly finds passages that repeat the question\u2019s words.',
          '**Names that vary.** People write "SMW", "Sahyadri Metals" and "Sahyadri Metal Works". A graph with resolved names links them; it also adds a new way to fail when they are not resolved.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Chunk RAG retrieves the 3 documents that best match "Which suppliers are connected to delayed projects?" with keyword search, and the model answers from them. Four suppliers are connected to the two delayed projects. How many does the answer name?',
        checkId: 'suppliers',
        options: [
          { text: '1 (Deccan Drives)', correct: true, explain: 'The search found the two status notes ("delayed") and the supplier list ("suppliers"), but not the bills of materials that say who supplies which part.' },
          { text: 'All 4', explain: 'That is what local search over the graph gave.' },
          { text: '0', explain: 'One status note mentions Deccan Drives\u2019 motors arriving for the City 3 Cargo, so one supplier is linked.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Extraction.** One model call per document returns its entities (with a type: project, component, supplier, person, organisation, place or event, and a one-line description) and its relations (source, type, target and a one-sentence description). The 12 documents give 56 entity mentions and 37 relations. The extractor copies names as each document writes them, so the same supplier arrives as several names.' },
      { type: 'p', text: '**2. Entity resolution.** With exact names the graph has 32 nodes. Normalizing (lower case, dropping "Pvt Ltd" and "Ltd") merges "Deccan Drives" with "Deccan Drives Ltd" and "Volta Cells" with "Volta Cells Pvt Ltd": 30 nodes. A resolver pass (one more call) also merges "SMW" and "Sahyadri Metals" with "Sahyadri Metal Works", and "Volta" with Volta Cells: 27 nodes. Microsoft\u2019s GraphRAG, by default, merges entities only when their name and type are identical, so this step is yours to add when your documents need it.' },
      { type: 'p', text: '**3. Communities.** The Louvain method moves each node into the neighbouring group that raises [[modularity]] most, repeats until nothing moves, then merges each group into one node and repeats. Modularity in words: the share of links inside groups minus the share expected if links were scattered at random. For a group c it is (links inside c ÷ all links) − (sum of c\u2019s degrees ÷ twice all links)², added over groups.' },
      {
        type: 'worked',
        title: 'Two triangles joined by one link',
        checkId: 'triangles',
        steps: [
          { text: 'Links: 3 in each triangle + 1 bridge', value: '7' },
          { text: 'Each triangle: links inside', value: '3 → 3 ÷ 7 = 0.429' },
          { text: 'Each triangle: degrees 2 + 2 + 3', value: '7 → (7 ÷ 14)² = 0.25' },
          { text: 'Both triangles', value: '2 × (0.429 − 0.25) = 0.357' },
        ],
        result: 'Louvain finds the two triangles, modularity 0.357.',
      },
      { type: 'p', text: 'On the resolved launch graph Louvain finds 6 communities (modularity 0.634), the largest with 6 entities: the Trail 500 Gen 2 with its pack and frame; the cells with Volta and the rejected batch; the brakes with Nilgiri and the imported rotors; Sahyadri with both frames; the City 3 Cargo with its motor; the Kids 16 with its plastics and test lab. A report is written for each (6 calls). Microsoft\u2019s GraphRAG uses the related Leiden method and builds a hierarchy of communities, so global search can work from broad or detailed reports.' },
      {
        type: 'worked',
        title: 'What indexing cost',
        checkId: 'index-cost',
        steps: [
          { text: 'Extraction', value: '12 calls' },
          { text: 'Resolver', value: '1 call' },
          { text: 'Community reports', value: '6 calls' },
          { text: 'Tokens (input + output)', value: '4,339 + 3,544 = 7,883' },
        ],
        result: '19 model calls before the first question. Chunk RAG needs none: it only indexes the text.',
      },
      { type: 'p', text: '**4. Local search.** The question\u2019s words are matched against the entities\u2019 names, types and descriptions (keyword search here; Microsoft\u2019s GraphRAG compares embeddings of entity descriptions). The best three seeds were the Trail 500 Gen 2, the City 3 Cargo and Konkan Plastics. Everything within 3 links joins the context: 32 relations from 9 documents, 1,786 input tokens. The answer follows delayed project → uses or contains → supplies or makes, and names all 4 suppliers. Chunk RAG\u2019s 3 documents cost only 227 tokens but were the supplier list and the two status notes, so it named 1. Volta Cells is 3 links from the Trail 500 Gen 2 (project → pack → cells → Volta): with 2 links it would not be reached.' },
      { type: 'p', text: '**5. Global search.** For "What are the main risks to Acme\u2019s 2027 launches?", each of the 6 reports is asked for the points that bear on the question, with a helpfulness score (map; 5 reports had some), and one more call combines the best (reduce): 7 calls and 1,698 tokens. The answer covers all 5 risk themes in the answer key: rejected cells, weld cracks, the Kids 16 frame on the same welding line, the single safety-test slot, and monsoon delays to brake rotors. Chunk RAG\u2019s top 5 documents (the launch plan, the supplier list, a bill of materials, the marketing calendar and the Kids 16 status note) cover 1.' },
      { type: 'p', text: '**6. Where it does not help, or hurts.** "When is the Kids 16 due?" is answered by one document: both methods get "June". "Which launches depend on Sahyadri Metal Works?" is answered by chunk RAG (the two bills of materials match the name), and by the graph only after resolution: with exact names the graph links Sahyadri Metal Works to the cargo frame alone and names 1 of 2.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'A real extraction model misses some relations, invents others and names things inconsistently, so the graph inherits its errors; prompt tuning on your own documents matters. Indexing reads every chunk with a model, so cost grows with the collection, and changed documents mean re-extraction. Microsoft\u2019s GraphRAG also extracts claims, keeps text units for citations and offers other query modes (DRIFT search, and basic search, which is plain top-k). The GraphRAG paper reports large gains in comprehensiveness and diversity on global questions over datasets of about a million tokens; measure on your own questions before paying for the index.',
      },
    ],
    visual: [
      { type: 'p', text: 'Build the graph document by document, switch entity resolution off and on, and compare chunk RAG with GraphRAG on each question.' },
      { type: 'viz', id: 'graphrag' },
    ],
    code: [
      { type: 'p', text: 'The playground has the documents (`ai.launchDocs`), `ai.extractGraph()`, `ai.resolveEntities({ extraction, mode })`, `ai.buildKnowledgeGraph(extraction, resolution)`, `ai.louvain(graph)`, `ai.buildGraphIndex({ mode })`, `ai.graphLocal({ index, questionId })`, `ai.graphGlobal({ index, questionId })`, `ai.chunkRag({ questionId, k })` and `ai.compareGraphRag({ mode })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'gr-compare',
            title: 'Chunk RAG vs GraphRAG',
            description: 'Index, then all four questions both ways (about 33 model calls).',
            code: `const r = ai.compareGraphRag();
console.log('indexing:', r.usage.total.calls, 'calls,', r.communities.length, 'communities, modularity', r.modularity.toFixed(3));
for (const q of r.rows) {
  console.log(q.id, '(' + q.kind + ')', '| chunks', q.chunks.grade.score + '/' + q.chunks.grade.of, '| graph', q.graph.grade.score + '/' + q.graph.grade.of);
}
console.log(r.rows[0].graph.answer);
`,
          },
          {
            id: 'gr-resolve',
            title: 'Three ways to merge names',
            description: 'Extract once, then build the graph with each resolution mode (13 model calls).',
            code: `const ex = ai.extractGraph();
for (const mode of ['exact', 'normalized', 'resolved']) {
  const res = ai.resolveEntities({ extraction: ex, mode });
  const g = ai.buildKnowledgeGraph(ex, res);
  const c = ai.louvain(g);
  console.log(mode, '|', g.nodes.size, 'nodes |', c.communities.length, 'communities | merged:', JSON.stringify(res.merged));
}
`,
          },
          {
            id: 'gr-local',
            title: 'What local search puts in the context',
            description: 'Seeds, reach and documents for one question (19 model calls for the index, 1 for the answer).',
            code: `const index = ai.buildGraphIndex();
const r = ai.graphLocal({ index, questionId: 'gq-suppliers' });
console.log('seeds:', r.context.seeds);
console.log(r.context.relations.length, 'relations from', r.context.docs.join(', '));
console.log(r.contextTokens, 'input tokens →', r.grade.score + '/' + r.grade.of);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['', 'Chunk RAG', 'GraphRAG'],
        rows: [
          ['Indexing', 'Split and embed or index text; no model calls', 'A model reads every chunk; resolution; communities; reports (19 calls here)'],
          ['Facts in one passage', 'Good and cheap', 'Good, more tokens per question'],
          ['Facts spread over documents', 'Only if retrieval happens to bring every piece', 'Follows links between entities'],
          ['Whole-collection questions', 'Sees only the top k', 'Reads every community report (map-reduce)'],
          ['Keeping up to date', 'Re-index changed chunks', 'Re-extract, re-resolve, re-cluster, re-summarize'],
          ['New ways to fail', 'Retrieval misses', 'Extraction errors, unmerged or wrongly merged names'],
        ],
      },
      { type: 'p', text: 'Use GraphRAG when your questions are about connections and themes across many documents, and your collection changes slowly enough to pay for indexing. For questions one passage answers, plain retrieval is cheaper and just as good; many systems route between the two ([Agentic RAG](#/lesson/agentic-rag)).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Trusting extraction blindly.** Spot-check entities and relations on a sample of documents before building on them.',
          '**Skipping entity resolution.** Three spellings of one supplier become three nodes that never meet.',
          '**Merging too eagerly.** "Acme Pune factory" and "Acme Cycles" share a first word and are different things; check merges, and keep the type in the rule.',
          '**Using a graph for every question.** A lookup answered by one passage pays extra tokens for nothing.',
          '**Too few hops.** A supplier three links from a project is invisible to a two-link neighbourhood.',
          '**Not measuring.** Compare against plain retrieval on your own local and global questions, with an answer key.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'GraphRAG indexes documents into entities, relations, communities and community reports: 19 model calls for 12 short documents here.',
          'Local search follows links: 4 of 4 suppliers of the delayed projects, against 1 of 4 for chunk RAG.',
          'Global search reads every community report: 5 of 5 risk themes, against 1 of 5 for the top 5 documents.',
          'Entity resolution decides whether "SMW", "Sahyadri Metals" and "Sahyadri Metal Works" meet; without it the graph named 1 of 2 launches that chunk RAG found.',
          'For questions one passage answers, plain retrieval is as good and much cheaper.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'gr-which-mode',
      type: 'design',
      difficulty: 'easy',
      title: 'Local or global?',
      task: 'A manager asks "What themes come up across all supplier visit reports this year?". Which GraphRAG query mode fits?',
      expected: 'The query mode.',
      options: [
        { text: 'Global search over the community reports', correct: true, why: 'The question is about the whole collection; no single entity is named.' },
        { text: 'Local search from the matching entities', why: 'Local search starts from named entities and answers about their neighbourhood.' },
        { text: 'Plain top-k retrieval', why: 'Top k sees a few passages, not the whole year.' },
      ],
      hints: ['Does the question name a particular supplier or project?'],
      solution: { explanation: 'Themes across everything: global search (map over every community report, reduce the best points).' },
    },
    {
      id: 'gr-index-calls',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Calls before the first question',
      task: 'Indexing makes one extraction call per document (12 documents), one resolver call and one report per community (6 communities). How many model calls is that?',
      expected: 'A whole number.',
      answer: 19,
      tolerance: 0,
      verify: async () => buildIndex({ llm: await setup() }).usage.total.calls,
      hints: ['Add the three steps.'],
      solution: { explanation: '12 + 1 + 6 = **19** calls, all before anyone asks anything. Chunk RAG makes none.' },
    },
    {
      id: 'gr-unresolved',
      type: 'predict',
      difficulty: 'medium',
      title: 'Without entity resolution',
      task: 'Build the graph with exact names only and ask "Which launches depend on Sahyadri Metal Works?". What does local search answer?',
      expected: 'The launches it names.',
      verify: async () => ((await row('gq-sahyadri', 'exact')).graph.answer.includes('Kids 16') ? 'City 3 Cargo and Kids 16' : 'Only the City 3 Cargo'),
      options: [
        { text: 'Only the City 3 Cargo', correct: true, why: 'The Kids 16 frame is supplied by "Sahyadri Metals" and made by "SMW": separate nodes, never reached from "Sahyadri Metal Works".' },
        { text: 'City 3 Cargo and Kids 16', why: 'That needs the three names merged into one node.' },
        { text: 'Nothing: the supplier is not in the graph', why: '"Sahyadri Metal Works" is a node; it supplies the cargo frame.' },
      ],
      hints: ['How is the Kids 16 frame\u2019s supplier written in its bill of materials?'],
      solution: { explanation: 'Exact names leave three nodes for one supplier. The resolver merges them and the answer gains the Kids 16.' },
    },
    {
      id: 'gr-modularity',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Modularity of two triangles',
      task: 'Two triangles (3 links each) are joined by one link. Each triangle is a community. Each community scores (links inside ÷ all links) − (sum of its degrees ÷ twice all links)². What is the modularity (3 decimals)?',
      expected: 'A number between 0 and 1.',
      answer: 0.357,
      tolerance: 0.001,
      verify: async () => Math.round(triangles().modularity * 1000) / 1000,
      hints: ['There are 7 links. Each triangle\u2019s degrees are 2, 2 and 3.', '3/7 − (7/14)², twice.'],
      solution: { explanation: 'Per triangle 3/7 − (7/14)² = 0.429 − 0.25 = 0.179; two of them: **0.357**.' },
    },
    {
      id: 'gr-worth-it',
      type: 'design',
      difficulty: 'medium',
      title: 'Is GraphRAG worth it here?',
      task: 'Your support bot answers questions like "How long is the warranty?" from 300 FAQ pages that change every week. Should you add GraphRAG?',
      expected: 'Your recommendation.',
      options: [
        { text: 'No: each answer sits in one page, and weekly changes would mean re-indexing with model calls', correct: true, why: 'Plain retrieval answers single-passage questions as well, and costs nothing to re-index.' },
        { text: 'Yes: graphs are always more accurate', why: 'On the single-document Kids 16 question both methods were right; the graph just cost more.' },
        { text: 'Yes, but skip entity resolution to save calls', why: 'That keeps the cost and adds a failure mode.' },
      ],
      hints: ['What kind of question is this, and how often does the content change?'],
      solution: { explanation: 'GraphRAG earns its cost on connection and theme questions over a slowly changing collection. Lookups over changing FAQ pages are plain retrieval\u2019s home ground.' },
    },
    {
      id: 'gr-fix-hops',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The neighbourhood that stops short',
      task: '`neighbourhood(graph, start, hops)` should return every relation whose two ends are within `hops` links of the start entities. It only ever looks one link out, so Volta Cells\u2019 SUPPLIES relation (3 links from the Trail 500 Gen 2) is missing. Fix it.',
      expected: 'From the Trail 500 Gen 2: 6 relations within 1 link, 9 within 2, 12 within 3, and Volta\u2019s SUPPLIES relation only at 3.',
      starter: `const ex = ai.extractGraph();
const graph = ai.buildKnowledgeGraph(ex, ai.resolveEntities({ extraction: ex, mode: 'resolved' }));

function neighbourhood(graph, start, hops) {
  const reached = new Set(start);
  for (const e of graph.edges) {
    if (reached.has(e.source)) reached.add(e.target);
    if (reached.has(e.target)) reached.add(e.source);
  }
  return graph.edges.filter((e) => reached.has(e.source) && reached.has(e.target));
}

for (const h of [1, 2, 3]) console.log(h, neighbourhood(graph, ['Trail 500 Gen 2'], h).length);
`,
      checkCode: `const counts = [1, 2, 3].map((h) => neighbourhood(graph, ['Trail 500 Gen 2'], h).length);
ai.checkEqual('relations within 1, 2 and 3 links', counts, [6, 9, 12]);
const volta = (h) => neighbourhood(graph, ['Trail 500 Gen 2'], h).some((e) => e.source === 'Volta Cells Pvt Ltd' && e.type === 'SUPPLIES');
ai.checkEqual('Volta reached only at 3 links', [volta(2), volta(3)], [false, true]);`,
      hints: ['Expand one ring at a time: keep a frontier of entities reached in the last round.', 'Repeat `hops` times, adding the other end of every relation that touches the frontier.'],
      solution: {
        code: `const ex = ai.extractGraph();
const graph = ai.buildKnowledgeGraph(ex, ai.resolveEntities({ extraction: ex, mode: 'resolved' }));

function neighbourhood(graph, start, hops) {
  const reached = new Set(start);
  let frontier = [...start];
  for (let h = 0; h < hops; h++) {
    const next = [];
    for (const n of frontier) for (const e of graph.edges) {
      const other = e.source === n ? e.target : e.target === n ? e.source : null;
      if (other && !reached.has(other)) {
        reached.add(other);
        next.push(other);
      }
    }
    frontier = next;
  }
  return graph.edges.filter((e) => reached.has(e.source) && reached.has(e.target));
}

for (const h of [1, 2, 3]) console.log(h, neighbourhood(graph, ['Trail 500 Gen 2'], h).length);
`,
        explanation: 'A breadth-first search, one ring per hop. The starter\u2019s single pass even depends on the order of the edges. Each extra hop pulls in more context (and tokens); 3 links reach the cell supplier here, and the right number depends on how your graph is shaped.',
      },
    },
    {
      id: 'gr-build-themes',
      type: 'build',
      difficulty: 'hard',
      title: 'Grade a global answer',
      task: 'Write `themesCovered(answer)` returning the ids of the risk themes in `ai.launchDocs.themes` whose `pattern` (a case-insensitive regular expression) matches the answer, in the list\u2019s order. Then grade chunk RAG\u2019s and global search\u2019s answers to the risks question.',
      expected: 'Chunk RAG covers 1 theme (safety-test); global search all 5.',
      starter: `function themesCovered(answer) {
  return [];
}

const index = ai.buildGraphIndex();
const chunks = ai.chunkRag({ questionId: 'gq-risks', k: 5 });
const global = ai.graphGlobal({ index, questionId: 'gq-risks' });
console.log(themesCovered(chunks.answer), themesCovered(global.answer));
`,
      checkCode: `ai.checkEqual('chunk RAG', themesCovered(chunks.answer), ['safety-test']);
ai.checkEqual('global search', themesCovered(global.answer), ['cells', 'welding', 'shared-line', 'safety-test', 'monsoon']);
ai.checkEqual('agrees with the course grader', themesCovered(global.answer), ai.gradeGraphAnswer('gq-risks', global.answer).found);`,
      hints: ['`new RegExp(t.pattern, \'i\').test(answer)`', 'Filter the themes, then map to their ids.'],
      solution: {
        code: `function themesCovered(answer) {
  return ai.launchDocs.themes.filter((t) => new RegExp(t.pattern, 'i').test(answer)).map((t) => t.id);
}

const index = ai.buildGraphIndex();
const chunks = ai.chunkRag({ questionId: 'gq-risks', k: 5 });
const global = ai.graphGlobal({ index, questionId: 'gq-risks' });
console.log(themesCovered(chunks.answer), themesCovered(global.answer));
`,
        explanation: 'Global questions have no single right passage, so grade the answer against an answer key of themes. Pattern matching is crude (an answer can mention a word without explaining the risk); for real evaluations read a sample yourself or use a judge with the key ([LLM as a Judge](#/lesson/llm-as-judge)).',
      },
    },
  ],

  quiz: [
    {
      question: 'What does GraphRAG do at indexing time that chunk RAG does not?',
      options: [
        { text: 'A model extracts entities and relations from every document, and community reports are written', correct: true, explain: 'That is the knowledge graph and its summaries.' },
        { text: 'It splits documents into chunks', explain: 'Both do that.' },
        { text: 'It embeds the question', explain: 'That happens at question time.' },
      ],
    },
    {
      question: 'Why did chunk RAG name only 1 of the 4 suppliers of delayed projects?',
      options: [
        { text: 'The documents that say who supplies each part do not contain the question\u2019s words, so keyword search did not retrieve them', correct: true, explain: 'It retrieved the supplier list and the two status notes.' },
        { text: 'Its context window was too small', explain: 'Its context was 227 tokens.' },
        { text: 'The suppliers are not in the documents', explain: 'All four are, in the bills of materials.' },
      ],
    },
    {
      question: 'How does global search answer "What are the main risks?"',
      options: [
        { text: 'It asks every community report for relevant points (map), then combines the most helpful (reduce)', correct: true, explain: '7 calls here: 6 reports and 1 combine.' },
        { text: 'It retrieves the top 5 documents', explain: 'That is chunk RAG; it covered 1 of 5 themes.' },
        { text: 'It walks the graph from the word "risk"', explain: 'No entity is called "risk"; global search uses the reports.' },
      ],
    },
    {
      question: 'With exact names only, the graph named 1 of 2 launches that depend on Sahyadri Metal Works. What fixes that?',
      options: [
        { text: 'Entity resolution: merging "SMW", "Sahyadri Metals" and "Sahyadri Metal Works" into one node', correct: true, explain: 'Then both frames hang off the same supplier.' },
        { text: 'More hops', explain: 'The other names are not connected to this node at any distance.' },
        { text: 'Bigger community reports', explain: 'Local search does not use the reports here.' },
      ],
    },
  ],

  checks: [
    {
      id: 'suppliers',
      compute: async () => {
        const r = await row('gq-suppliers');
        return [r.chunks.grade.score, r.chunks.hits.map((h) => h.id), r.chunks.grade.found, r.graph.grade.score, r.chunks.contextTokens, r.graph.contextTokens, r.graph.context.relations.length, r.graph.context.docs.length, r.graph.context.seeds.map((s) => s.name)];
      },
      expected: [1, ['d11', 'd07', 'd04'], ['Deccan Drives Ltd'], 4, 227, 1786, 32, 9, ['Trail 500 Gen 2', 'City 3 Cargo', 'Konkan Plastics']],
    },
    {
      id: 'extraction',
      compute: async () => {
        const ex = extractAll({ llm: await setup() });
        return [LAUNCH_DOCS.length, ex.usage.calls, ex.perDoc.reduce((s, d) => s + d.entities.length, 0), ex.perDoc.reduce((s, d) => s + d.relations.length, 0)];
      },
      expected: [12, 12, 56, 37],
    },
    {
      id: 'resolution',
      compute: async () => {
        const llm = await setup();
        const ex = extractAll({ llm });
        return ['exact', 'normalized', 'resolved'].map((mode) => buildGraph(ex, resolveEntities({ llm, extraction: ex, mode })).nodes.size);
      },
      expected: [32, 30, 27],
    },
    {
      id: 'communities',
      compute: async () => {
        const idx = (await compare()).index;
        return [idx.communities.length, Math.round(idx.modularity * 1000) / 1000, idx.communities[0].length, idx.usage.summarize.calls];
      },
      expected: [6, 0.634, 6, 6],
    },
    { id: 'triangles', compute: () => [triangles().communities.length, Math.round(triangles().modularity * 1000) / 1000], expected: [2, 0.357] },
    {
      id: 'index-cost',
      compute: async () => {
        const u = (await compare()).index.usage;
        return [u.extract.calls, u.resolve.calls, u.summarize.calls, u.total.calls, u.total.input_tokens, u.total.output_tokens];
      },
      expected: [12, 1, 6, 19, 4339, 3544],
    },
    {
      id: 'risks',
      compute: async () => {
        const r = await row('gq-risks');
        return [r.chunks.grade.score, r.chunks.hits.map((h) => h.id), r.graph.grade.score, r.graph.usage.calls, r.graph.usage.input_tokens + r.graph.usage.output_tokens, r.graph.kept];
      },
      expected: [1, ['d01', 'd11', 'd02', 'd12', 'd09'], 5, 7, 1698, 5],
    },
    {
      id: 'sahyadri',
      compute: async () => [(await row('gq-sahyadri')).chunks.grade.score, (await row('gq-sahyadri')).graph.grade.score, (await row('gq-sahyadri', 'exact')).graph.grade.score, (await row('gq-kids-date')).chunks.grade.score, (await row('gq-kids-date')).graph.grade.score],
      expected: [2, 2, 1, 1, 1],
    },
    {
      id: 'hops',
      compute: async () => {
        const g = (await compare()).index.graph;
        const has = (h) => within(g, ['Trail 500 Gen 2'], h).some((e) => e.source === 'Volta Cells Pvt Ltd' && e.type === 'SUPPLIES');
        return [[1, 2, 3].map((h) => within(g, ['Trail 500 Gen 2'], h).length), has(2), has(3)];
      },
      expected: [[6, 9, 12], false, true],
    },
  ],
};
