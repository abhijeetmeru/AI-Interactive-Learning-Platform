// Module 15: GraphRAG on Acme's 2027 launch documents.
//
// Indexing: an extraction model reads each document and returns entities and
// relations (one call per document); entity resolution merges names written
// differently for the same thing (one call); the graph is built; communities
// of closely linked entities are found with the Louvain method (code, no
// model); a summary is written for each community (one call each).
// Querying: local search starts from the entities that best match the
// question and gathers their neighbourhood (relations and the documents they
// came from); global search asks every community summary for the points
// that bear on the question (map) and combines them (reduce).
// The baseline is ordinary chunk RAG: BM25 over the documents, top k.
//
// SIMULATED: the extraction model returns the course author's scripted
// extraction for each document; the resolver, summarizer and answerer are
// rule-based Mock LLM scenarios (engine/mock-llm/advanced-rag-scenarios.js).
// The graph code, the Louvain communities, retrieval and token counts are
// real. This follows the shape of the GraphRAG paper (Edge et al., 2024) and
// Microsoft's open-source GraphRAG; it is not that library.

import { createBM25, tokenizeNoStopwords } from '../search/bm25.js';
import { makeStep } from '../trace.js';
import { LAUNCH_DOCS, ENTITY_TYPES, SAME_THING, GRAPH_QUESTIONS, RISK_THEMES } from '../../data/advanced-rag/launch-docs.js';

export const EXTRACT_MARK = 'You extract a knowledge graph from a company document.';
export const EXTRACT_SYSTEM = `${EXTRACT_MARK} List the entities (types: ${ENTITY_TYPES.join(', ')}) with a one-line description, and the relations between them with a type and a one-sentence description. Use names exactly as the document writes them. Reply with JSON: {"entities":[{"name","type","description"}],"relations":[{"source","target","type","description"}]}.`;
export const RESOLVE_MARK = 'You decide which entity names refer to the same thing.';
export const RESOLVE_SYSTEM = `${RESOLVE_MARK} Only merge names of the same type. Reply with JSON: {"groups":[[names]]}.`;
export const SUMMARY_MARK = 'You write a report on one community of a knowledge graph.';
export const SUMMARY_SYSTEM = `${SUMMARY_MARK} Give it a title naming its main entities, then state its key facts, most important first, using only the entities and relations given.`;
export const MAP_MARK = 'You answer a question from one community report.';
export const MAP_SYSTEM = `${MAP_MARK} List the points in the report that help answer the question, and rate how helpful the report is from 0 to 100. Reply with JSON: {"points":[...],"score":n}.`;
export const ANSWER_MARK = 'You answer questions about Acme\u2019s launches from the context given.';
export const ANSWER_SYSTEM = `${ANSWER_MARK} Use only the context. If it does not answer the question, say so.`;

const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const docById = new Map(LAUNCH_DOCS.map((d) => [d.id, d]));
export const docText = (d) => `${d.title}. ${d.text}`;

function call(llm, usage, system, user) {
  const res = llm.chatSync({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0 });
  usage.calls += 1;
  usage.input_tokens += res.usage.input_tokens;
  usage.output_tokens += res.usage.output_tokens;
  return res;
}
const newUsage = () => ({ calls: 0, input_tokens: 0, output_tokens: 0 });

/** One extraction call per document. */
export function extractAll({ llm, docs = LAUNCH_DOCS, usage = newUsage() }) {
  const perDoc = docs.map((d) => {
    const before = usage.input_tokens + usage.output_tokens;
    const res = call(llm, usage, EXTRACT_SYSTEM, `Document ${d.id}: ${d.title} (${d.team}, ${d.date})\n${d.text}`);
    const json = parse(res.content) ?? { entities: [], relations: [] };
    return { docId: d.id, entities: json.entities, relations: json.relations, tokens: usage.input_tokens + usage.output_tokens - before };
  });
  return { perDoc, usage };
}

/** Lower-case, drop company suffixes and punctuation: "Deccan Drives Ltd" → "deccan drives". */
export function normalizeName(name) {
  return String(name)
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|llp|inc)\b\.?/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const RESOLUTION_MODES = Object.freeze({
  exact: 'Exact names only',
  normalized: 'Normalized names (case, "Pvt Ltd")',
  resolved: 'Normalized + resolver model',
});

/** The names (with types) a resolver is shown: one line each. */
export const resolveMessage = (entities) => `Entities:\n${entities.map((x) => `- ${x.name} (${x.type})`).join('\n')}`;

/**
 * Map every extracted name to the name of its node.
 * exact: same spelling; normalized: same normalized name; resolved: also the
 * resolver model's groups (one call). The node takes the most common
 * spelling, the longest on a tie.
 */
export function resolveEntities({ llm = null, extraction, mode = 'resolved', usage = newUsage() }) {
  const seen = new Map();
  for (const d of extraction.perDoc) for (const x of d.entities) {
    const k = `${x.name}\u0000${x.type}`;
    seen.set(k, { name: x.name, type: x.type, count: (seen.get(k)?.count ?? 0) + 1 });
  }
  const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  const parent = new Map(list.map((x) => [x.name, x.name]));
  const find = (n) => (parent.get(n) === n ? n : find(parent.get(n)));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  if (mode !== 'exact') {
    const byNorm = new Map();
    for (const x of list) {
      const k = `${normalizeName(x.name)}\u0000${x.type}`;
      if (byNorm.has(k)) union(byNorm.get(k), x.name);
      else byNorm.set(k, x.name);
    }
  }
  let groups = [];
  if (mode === 'resolved') {
    if (!llm) throw new Error('The resolved mode needs a model');
    const res = call(llm, usage, RESOLVE_SYSTEM, resolveMessage(list));
    groups = parse(res.content)?.groups ?? [];
    for (const g of groups) for (const n of g.slice(1)) if (parent.has(g[0]) && parent.has(n)) union(g[0], n);
  }
  const members = new Map();
  for (const x of list) {
    const root = find(x.name);
    members.set(root, [...(members.get(root) ?? []), x]);
  }
  const canonical = new Map();
  for (const ms of members.values()) {
    const best = [...ms].sort((a, b) => b.count - a.count || b.name.length - a.name.length || a.name.localeCompare(b.name))[0].name;
    for (const m of ms) canonical.set(m.name, best);
  }
  return { canonical, groups, merged: [...members.values()].filter((ms) => ms.length > 1).map((ms) => ms.map((m) => m.name)), usage };
}

/** Build the graph: nodes keyed by resolved name, every relation kept with the document it came from. */
export function buildGraph(extraction, resolution) {
  const name = (n) => resolution.canonical.get(n) ?? n;
  const nodes = new Map();
  for (const d of extraction.perDoc) {
    for (const x of d.entities) {
      const n = name(x.name);
      const node = nodes.get(n) ?? { name: n, type: x.type, descriptions: [], docs: [], aliases: [] };
      if (!node.descriptions.includes(x.description)) node.descriptions.push(x.description);
      if (!node.docs.includes(d.docId)) node.docs.push(d.docId);
      if (x.name !== n && !node.aliases.includes(x.name)) node.aliases.push(x.name);
      nodes.set(n, node);
    }
  }
  const edges = [];
  for (const d of extraction.perDoc) for (const rel of d.relations) edges.push({ source: name(rel.source), target: name(rel.target), type: rel.type, description: rel.description, doc: d.docId });
  return { nodes, edges };
}

/** Undirected weighted adjacency (weight = number of relations between two nodes). */
function adjacency(graph) {
  const adj = new Map([...graph.nodes.keys()].map((n) => [n, new Map()]));
  for (const e of graph.edges) {
    if (e.source === e.target || !adj.has(e.source) || !adj.has(e.target)) continue;
    adj.get(e.source).set(e.target, (adj.get(e.source).get(e.target) ?? 0) + 1);
    adj.get(e.target).set(e.source, (adj.get(e.target).get(e.source) ?? 0) + 1);
  }
  return adj;
}

/** Modularity Q of a partition (node → community id) on an undirected weighted graph. */
export function modularity(adj, community) {
  let m2 = 0;
  const deg = new Map();
  for (const [n, nb] of adj) {
    const d = [...nb.values()].reduce((s, w) => s + w, 0);
    deg.set(n, d);
    m2 += d;
  }
  if (m2 === 0) return 0;
  let q = 0;
  const tot = new Map();
  const inside = new Map();
  for (const [n, nb] of adj) {
    const c = community.get(n);
    tot.set(c, (tot.get(c) ?? 0) + deg.get(n));
    for (const [o, w] of nb) if (community.get(o) === c) inside.set(c, (inside.get(c) ?? 0) + w);
  }
  for (const c of tot.keys()) q += (inside.get(c) ?? 0) / m2 - (tot.get(c) / m2) ** 2;
  return q;
}

/**
 * Louvain community detection (Blondel et al., 2008): move each node to the
 * neighbouring community that raises modularity most, repeat until nothing
 * moves, then merge each community into one node and repeat. Nodes are
 * visited in alphabetical order, so the result is deterministic. Isolated
 * nodes stay alone.
 * @returns {{ communities: string[][], community: Map<string, number>, modularity: number, levels: number }}
 */
export function louvain(graph) {
  const adj0 = adjacency(graph);
  // members of each super-node
  let groups = new Map([...adj0.keys()].sort().map((n) => [n, [n]]));
  let adj = adj0;
  let levels = 0;
  for (;;) {
    const order = [...adj.keys()].sort();
    const deg = new Map(order.map((n) => [n, [...adj.get(n).values()].reduce((s, w) => s + w, 0) + (adj.get(n).get(n) ?? 0)]));
    const m2 = [...deg.values()].reduce((s, d) => s + d, 0);
    if (m2 === 0) break;
    const comm = new Map(order.map((n) => [n, n]));
    const tot = new Map(order.map((n) => [n, deg.get(n)]));
    let movedAny = false;
    for (let pass = 0; pass < 50; pass++) {
      let moved = false;
      for (const n of order) {
        const own = comm.get(n);
        const links = new Map();
        for (const [o, w] of adj.get(n)) if (o !== n) links.set(comm.get(o), (links.get(comm.get(o)) ?? 0) + w);
        tot.set(own, tot.get(own) - deg.get(n));
        const gain = (c) => (links.get(c) ?? 0) - (tot.get(c) * deg.get(n)) / m2;
        let best = own;
        let bestGain = gain(own);
        for (const c of [...links.keys()].sort()) {
          const g = gain(c);
          if (g > bestGain + 1e-12) {
            best = c;
            bestGain = g;
          }
        }
        tot.set(best, tot.get(best) + deg.get(n));
        if (best !== own) {
          comm.set(n, best);
          moved = true;
          movedAny = true;
        }
      }
      if (!moved) break;
    }
    if (!movedAny) break;
    levels += 1;
    // aggregate
    const newGroups = new Map();
    for (const n of order) {
      const c = comm.get(n);
      newGroups.set(c, [...(newGroups.get(c) ?? []), ...groups.get(n)]);
    }
    const newAdj = new Map([...newGroups.keys()].map((c) => [c, new Map()]));
    for (const n of order) for (const [o, w] of adj.get(n)) {
      const a = comm.get(n);
      const b = comm.get(o);
      // an existing self-loop is listed once, every other internal link once from each end
      newAdj.get(a).set(b, (newAdj.get(a).get(b) ?? 0) + (o === n ? 2 * w : w));
    }
    // internal links were added twice (once from each end): halve them
    for (const [c, nb] of newAdj) if (nb.has(c)) nb.set(c, nb.get(c) / 2);
    groups = newGroups;
    adj = newAdj;
  }
  const communities = [...groups.values()].map((ms) => [...ms].sort()).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
  const community = new Map();
  communities.forEach((ms, i) => ms.forEach((n) => community.set(n, i)));
  return { communities, community, modularity: modularity(adj0, community), levels };
}

/** The lines a community report is written from: its entities and the relations inside it. */
export function communityContext(graph, members) {
  const set = new Set(members);
  const ents = members.map((n) => graph.nodes.get(n)).map((x) => `${x.name} (${x.type}): ${x.descriptions.join(' ')}`);
  const rels = graph.edges.filter((e) => set.has(e.source) && set.has(e.target)).map((e) => `${e.source} -${e.type}-> ${e.target}: ${e.description}`);
  return `Entities:\n${ents.join('\n')}\nRelations:\n${rels.join('\n')}`;
}

/** One report per community (one call each). */
export function summarizeCommunities({ llm, graph, communities, usage = newUsage() }) {
  return communities.map((members, i) => {
    const res = call(llm, usage, SUMMARY_SYSTEM, `Community ${i + 1}\n${communityContext(graph, members)}`);
    return { id: i + 1, members, report: res.content };
  });
}

/** The whole indexing pipeline. */
export function buildIndex({ llm, mode = 'resolved', docs = LAUNCH_DOCS }) {
  const usage = { extract: newUsage(), resolve: newUsage(), summarize: newUsage() };
  const extraction = extractAll({ llm, docs, usage: usage.extract });
  const resolution = resolveEntities({ llm, extraction, mode, usage: usage.resolve });
  const graph = buildGraph(extraction, resolution);
  const comm = louvain(graph);
  const reports = summarizeCommunities({ llm, graph, communities: comm.communities, usage: usage.summarize });
  const total = ['calls', 'input_tokens', 'output_tokens'].reduce((o, k) => ({ ...o, [k]: usage.extract[k] + usage.resolve[k] + usage.summarize[k] }), {});
  return { extraction, resolution, graph, ...comm, reports, usage: { ...usage, total } };
}

// ---------- Querying ----------

const stem = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const words = (t) => tokenizeNoStopwords(t).map(stem);

/** Entities that best match the question: BM25 over each node's name, type and descriptions. */
export function seedEntities(graph, question, k = 3) {
  const docs = [...graph.nodes.values()].map((n) => ({ id: n.name, text: `${n.name}. ${n.type}. ${n.descriptions.join(' ')}` }));
  const bm = createBM25(docs, { tokenize: words });
  return bm.search(question, k).filter((r) => r.score > 0).map((r) => ({ name: r.id, score: Math.round(r.score * 100) / 100 }));
}

/**
 * Local search context: the seed entities and everything within `hops` links
 * of them (relations in either direction), with the documents the relations
 * came from. Nearer relations first, at most `maxRelations`.
 */
export function localContext(graph, question, { seeds = 3, hops = 3, maxRelations = 40 } = {}) {
  const seedList = seedEntities(graph, question, seeds);
  const dist = new Map(seedList.map((s) => [s.name, 0]));
  let frontier = seedList.map((s) => s.name);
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
  const relations = graph.edges
    .filter((e) => dist.has(e.source) && dist.has(e.target))
    .map((e) => ({ ...e, hop: Math.max(dist.get(e.source), dist.get(e.target)) }))
    .sort((a, b) => a.hop - b.hop)
    .slice(0, maxRelations);
  const names = [...dist.keys()];
  const docs = [...new Set(relations.map((e) => e.doc))].sort();
  return { seeds: seedList, entities: names.map((n) => ({ name: n, type: graph.nodes.get(n)?.type, hop: dist.get(n) })), relations, docs };
}

/** The context block the answering model reads for local search: entity lines and relation lines. */
export function localContextText(graph, ctx) {
  const ents = ctx.entities.map((x) => `${x.name} (${x.type}): ${graph.nodes.get(x.name).descriptions.join(' ')}`);
  const rels = ctx.relations.map((e) => `${e.source} -${e.type}-> ${e.target}: ${e.description} [${e.doc}]`);
  return `Entities:\n${ents.join('\n')}\nRelations:\n${rels.join('\n')}`;
}

/** Ordinary chunk RAG over the same documents: BM25 over title + text. */
const baselineIndex = createBM25(LAUNCH_DOCS.map((d) => ({ id: d.id, text: docText(d) })), { tokenize: words });
export function searchLaunchDocs(query, k = 3) {
  return baselineIndex.search(query, k).filter((r) => r.score > 0).map((r) => ({ id: r.id, score: Math.round(r.score * 100) / 100, title: docById.get(r.id).title }));
}

/**
 * Chunk-RAG context: the documents' text, plus (hidden from the learner's
 * view, used only by the simulated model) the relations those documents
 * state, so the model can combine facts that are actually in its context.
 */
export function chunkContextText(ids) {
  return ids.map((id) => `[${id}] ${docText(docById.get(id))}`).join('\n');
}

const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Does the text name this thing, under any of its spellings? ("Volta Cells Pvt Ltd" is also found as "Volta" or "Volta Cells".) */
export function names(text, thing) {
  const spellings = SAME_THING.find((g) => g.includes(thing)) ?? [thing];
  return spellings.some((s) => new RegExp(`\\b${escapeRe(s.replace(/ (Pvt )?Ltd$/, ''))}\\b`, 'i').test(text));
}

/** Grade an answer against a question's key: for local and simple questions, which expected names it gives; for the global one, which risk themes it covers. */
export function gradeGraphAnswer(questionId, answer) {
  const q = GRAPH_QUESTIONS.find((x) => x.id === questionId);
  if (q.kind === 'global') {
    const covered = RISK_THEMES.filter((t) => new RegExp(t.pattern, 'i').test(answer)).map((t) => t.id);
    return { found: covered, of: RISK_THEMES.length, score: covered.length, correct: covered.length === RISK_THEMES.length };
  }
  const found = q.expect.filter((x) => names(answer, x));
  return { found, of: q.expect.length, score: found.length, correct: found.length === q.expect.length };
}

/** Ask with local search over the graph (one model call). */
export function askLocal({ llm, index, questionId = 'gq-suppliers', question = null, seeds = 3, hops = 3 }) {
  const q = question ?? GRAPH_QUESTIONS.find((x) => x.id === questionId).question;
  const ctx = localContext(index.graph, q, { seeds, hops });
  const usage = newUsage();
  const text = localContextText(index.graph, ctx);
  const res = call(llm, usage, ANSWER_SYSTEM, `Context (knowledge graph):\n${text}\n\nQuestion: ${q}`);
  return { method: 'graph-local', question: q, context: ctx, answer: res.content, usage, contextTokens: res.usage.input_tokens, grade: questionId ? gradeGraphAnswer(questionId, res.content) : null };
}

/** Ask with plain chunk RAG (one model call). */
export function askChunks({ llm, questionId = 'gq-suppliers', question = null, k = 3 }) {
  const q = question ?? GRAPH_QUESTIONS.find((x) => x.id === questionId).question;
  const hits = searchLaunchDocs(q, k);
  const usage = newUsage();
  const res = call(llm, usage, ANSWER_SYSTEM, `Context (documents):\n${chunkContextText(hits.map((h) => h.id))}\n\nQuestion: ${q}`);
  return { method: 'chunks', question: q, hits, answer: res.content, usage, contextTokens: res.usage.input_tokens, grade: questionId ? gradeGraphAnswer(questionId, res.content) : null };
}

/** Ask with global search: map over every community report, then reduce (reports + 1 calls). */
export function askGlobal({ llm, index, questionId = 'gq-risks', question = null }) {
  const q = question ?? GRAPH_QUESTIONS.find((x) => x.id === questionId).question;
  const usage = newUsage();
  const partials = index.reports.map((r) => {
    const res = call(llm, usage, MAP_SYSTEM, `Report:\n${r.report}\n\nQuestion: ${q}`);
    const json = parse(res.content) ?? { points: [], score: 0 };
    return { community: r.id, points: json.points, score: json.score };
  });
  const kept = partials.filter((p) => p.score > 0).sort((a, b) => b.score - a.score || a.community - b.community);
  const res = call(llm, usage, ANSWER_SYSTEM, `Context (community answers, most helpful first):\n${kept.map((p) => `(${p.score}) ${p.points.join(' ')}`).join('\n')}\n\nQuestion: ${q}`);
  return { method: 'graph-global', question: q, partials, kept: kept.length, answer: res.content, usage, grade: questionId ? gradeGraphAnswer(questionId, res.content) : null };
}

/** Every question, chunk RAG vs the graph (local search for local and simple questions, global for the global one). */
export function compareGraphRag({ llm, mode = 'resolved', k = 3, globalK = 5 }) {
  const index = buildIndex({ llm, mode });
  const rows = GRAPH_QUESTIONS.map((q) => {
    const chunks = askChunks({ llm, questionId: q.id, k: q.kind === 'global' ? globalK : k });
    const graph = q.kind === 'global' ? askGlobal({ llm, index, questionId: q.id }) : askLocal({ llm, index, questionId: q.id });
    return { id: q.id, kind: q.kind, question: q.question, chunks, graph };
  });
  return { index, rows };
}

export const GRAPHRAG_CODE = [
  'for doc in docs: graph += extract(doc)      // 1 call per doc',
  'graph = resolve(graph)                       // merge names for one thing',
  'communities = louvain(graph)                 // code, no model',
  'reports = [summarize(c) for c in communities]',
  'local:  context = neighbourhood(seeds(question), hops)',
  'global: answer = reduce(map(question, reports))',
];

/**
 * Trace: indexing step by step, then one question answered both ways.
 * @param {{ llm: any, mode?: string, questionId?: string, k?: number }} o
 */
export function traceGraphRag({ llm, mode = 'resolved', questionId = 'gq-suppliers', k = 3 }) {
  const index = buildIndex({ llm, mode });
  const q = GRAPH_QUESTIONS.find((x) => x.id === questionId);
  const nodes = [...index.graph.nodes.values()].map((n) => ({ name: n.name, type: n.type, community: index.community.get(n.name), aliases: n.aliases }));
  const edges = index.graph.edges.map((e) => ({ source: e.source, target: e.target, type: e.type, doc: e.doc }));
  const base = { question: q.question, kind: q.kind, mode, nodes, edges, communities: index.communities, modularity: index.modularity, indexUsage: index.usage };
  const steps = [];
  const seenDocs = [];
  index.extraction.perDoc.forEach((d, i) => {
    seenDocs.push(d.docId);
    const names = new Set(seenDocs.flatMap((id) => index.extraction.perDoc.find((x) => x.docId === id).entities.map((x) => index.resolution.canonical.get(x.name) ?? x.name)));
    steps.push(
      makeStep({
        state: { ...base, phase: 'extract', visible: [...names], doc: { id: d.docId, title: docById.get(d.docId).title, entities: d.entities.length, relations: d.relations.length }, highlightEdges: [], answer: null },
        highlights: [d.docId],
        codeLine: 1,
        operation: `Extract ${d.docId}`,
        metrics: { documents: `${i + 1}/${LAUNCH_DOCS.length}`, entities: names.size, 'model calls': i + 1 },
        explanation: `${docById.get(d.docId).title}: ${d.entities.length} entities and ${d.relations.length} relations, names copied as the document writes them.`,
      }),
    );
  });
  const allNames = nodes.map((n) => n.name);
  steps.push(
    makeStep({
      state: { ...base, phase: 'resolve', visible: allNames, merged: index.resolution.merged, highlightEdges: [], answer: null },
      highlights: index.resolution.merged.flat(),
      codeLine: 2,
      operation: 'Resolve entities',
      metrics: { nodes: nodes.length, merged: index.resolution.merged.length, 'model calls': index.usage.extract.calls + index.usage.resolve.calls },
      explanation: index.resolution.merged.length ? `Merged: ${index.resolution.merged.map((g) => g.join(' = ')).join('; ')}.` : 'No names merged: every spelling stays a separate node.',
    }),
  );
  steps.push(
    makeStep({
      state: { ...base, phase: 'communities', visible: allNames, showCommunities: true, highlightEdges: [], answer: null },
      highlights: [],
      codeLine: 3,
      operation: 'Find communities',
      metrics: { communities: index.communities.length, modularity: Math.round(index.modularity * 1000) / 1000 },
      explanation: `Louvain grouped the ${nodes.length} nodes into ${index.communities.length} communities (modularity ${index.modularity.toFixed(3)}). Then one report is written per community: ${index.usage.summarize.calls} calls. Indexing total: ${index.usage.total.calls} calls, ${index.usage.total.input_tokens + index.usage.total.output_tokens} tokens.`,
    }),
  );
  const chunks = askChunks({ llm, questionId, k: q.kind === 'global' ? 5 : k });
  steps.push(
    makeStep({
      state: { ...base, phase: 'chunks', visible: allNames, showCommunities: true, highlightEdges: [], hits: chunks.hits, answer: chunks.answer, grade: chunks.grade },
      highlights: chunks.hits.map((h) => h.id),
      codeLine: null,
      operation: 'Baseline: chunk RAG',
      metrics: { retrieved: chunks.hits.map((h) => h.id).join(', ') || 'none', found: `${chunks.grade.score}/${chunks.grade.of}`, 'context tokens': chunks.contextTokens },
      explanation: `Keyword search returned ${chunks.hits.length} documents. The answer names ${chunks.grade.score} of ${chunks.grade.of} items in the answer key.`,
    }),
  );
  let graphRun;
  if (q.kind === 'global') {
    graphRun = askGlobal({ llm, index, questionId });
    steps.push(
      makeStep({
        state: { ...base, phase: 'global', visible: allNames, showCommunities: true, highlightEdges: [], partials: graphRun.partials, answer: graphRun.answer, grade: graphRun.grade, chunkGrade: chunks.grade },
        highlights: [],
        codeLine: 6,
        operation: 'Global search (map-reduce)',
        metrics: { 'model calls': graphRun.usage.calls, tokens: graphRun.usage.input_tokens + graphRun.usage.output_tokens, found: `${graphRun.grade.score}/${graphRun.grade.of}` },
        explanation: `Each of the ${index.reports.length} community reports was asked for the points that bear on the question (${graphRun.kept} had some); one more call combined them. The answer covers ${graphRun.grade.score} of ${graphRun.grade.of} risk themes, against ${chunks.grade.score} for chunk RAG.`,
      }),
    );
  } else {
    graphRun = askLocal({ llm, index, questionId });
    const hl = graphRun.context.relations.map((e) => `${e.source}\u0000${e.target}`);
    steps.push(
      makeStep({
        state: { ...base, phase: 'local', visible: allNames, showCommunities: false, highlightEdges: hl, seeds: graphRun.context.seeds, reached: graphRun.context.entities.map((x) => x.name), answer: graphRun.answer, grade: graphRun.grade, chunkGrade: chunks.grade },
        highlights: graphRun.context.seeds.map((s) => s.name),
        codeLine: 5,
        operation: 'Local search',
        metrics: { seeds: graphRun.context.seeds.map((s) => s.name).join(', '), relations: graphRun.context.relations.length, found: `${graphRun.grade.score}/${graphRun.grade.of}`, 'context tokens': graphRun.contextTokens },
        explanation: `Started from ${graphRun.context.seeds.map((s) => s.name).join(', ')} and gathered ${graphRun.context.relations.length} relations within 3 links. The answer names ${graphRun.grade.score} of ${graphRun.grade.of}, against ${chunks.grade.score} for chunk RAG.`,
      }),
    );
  }
  return { steps, index, chunks, graph: graphRun };
}

const initials = (name) => normalizeName(name).split(' ').filter(Boolean).map((w) => w[0]).join('');
/**
 * The SIMULATED resolver's rule for two names of the same type: one is the
 * other's initials ("SMW" / "Sahyadri Metal Works"), or both start with the
 * same distinctive word of at least four letters ("Sahyadri Metals" /
 * "Sahyadri Metal Works", "Volta" / "Volta Cells"). A real model judges from
 * meaning and context, and can also merge things that only look alike.
 */
export function looksSame(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (na === nb) return true;
  const isAcronym = (x, y) => /^[A-Z]{2,5}$/.test(x) && x.toLowerCase() === initials(y);
  if (isAcronym(a, b) || isAcronym(b, a)) return true;
  const fa = na.split(' ')[0];
  const fb = nb.split(' ')[0];
  return fa === fb && fa.length >= 4 && /^[a-z]+$/.test(fa);
}
