// Trace of one HNSW search: the greedy descent through the upper layers, then
// the beam search of layer 0, with how many distance computations it cost
// compared with brute force.

import { makeStep } from '../trace.js';

/**
 * @param {{ graph: ReturnType<import('./hnsw.js').buildHNSW>, queryVector: number[], queryLabel: string, k: number, ef: number,
 *           positions: Record<string, { x: number, y: number }>, exact: string[] }} o  exact: true top-k ids, for recall
 */
export function traceHNSW({ graph, queryVector, queryLabel, k, ef, positions, exact }) {
  const desc = graph.describe();
  const ids = graph.nodes().map((n) => n.id);
  const events = [];
  const res = graph.search(queryVector, { k, ef, log: (e) => events.push(e) });
  const levelOf = Object.fromEntries(desc.nodes.map((n) => [n.id, n.level]));
  const edges = Array.from({ length: graph.topLayer + 1 }, (_, l) => {
    const seen = new Set();
    const out = [];
    desc.links.forEach((byLayer, i) => (byLayer[l] ?? []).forEach((to) => {
      const key = [ids[i], to].sort().join('|');
      if (!seen.has(key)) {
        seen.add(key);
        out.push([ids[i], to]);
      }
    }));
    return out;
  });
  const total = graph.size;
  const base = { positions, levels: levelOf, edges, topLayer: graph.topLayer, entryId: desc.entryId, queryLabel, total };
  const visitedSoFar = new Set();
  const steps = [
    makeStep({
      state: { ...base, layer: graph.topLayer, current: desc.entryId, visited: [], found: [], top: null },
      operation: 'the layered graph',
      codeLine: 1,
      highlights: [desc.entryId],
      metrics: { items: total, layers: graph.topLayer + 1, 'layer sizes': graph.layerCounts().join(' / ') },
      explanation: `${total} items are linked in ${graph.topLayer + 1} layers. Layer 0 holds everything; each higher layer holds a random handful (${graph.layerCounts().join(', ')} items from the bottom up), like highways above local roads. Every search starts at the one entry point in the top layer.`,
    }),
  ];
  let layerOfWalk = null;
  for (const e of events) {
    if (e.descended !== undefined) {
      steps.push(
        makeStep({
          state: { ...base, layer: e.layer, current: ids[e.descended], visited: [...visitedSoFar], found: [ids[e.descended]], top: null },
          operation: `layer ${e.layer}: settle on the closest, then drop down`,
          codeLine: 2,
          highlights: [ids[e.descended]],
          metrics: { comparisons: visitedSoFar.size, 'brute force would use': total },
          explanation: `On layer ${e.layer} the walk stops at the item nearest the query that it can reach. That item is the starting point for the denser layer below.`,
        }),
      );
      continue;
    }
    for (const f of e.fresh) visitedSoFar.add(ids[f.i]);
    if (e.layer > 0) continue; // upper layers are summarised by the "settle" step above
    layerOfWalk = 0;
    steps.push(
      makeStep({
        state: { ...base, layer: 0, current: ids[e.expanded], visited: [...visitedSoFar], found: e.found.map((i) => ids[i]), top: null },
        operation: `layer 0: look at the neighbours of ${ids[e.expanded]}`,
        codeLine: 3,
        highlights: [ids[e.expanded], ...e.fresh.map((f) => ids[f.i])],
        metrics: { comparisons: visitedSoFar.size, 'brute force would use': total, 'best so far': e.found.length },
        explanation: `Check the ${e.fresh.length} new neighbours of ${ids[e.expanded]} against the query. The ${ef} closest items seen so far are kept as the beam; the walk continues from the nearest unexplored one.`,
      }),
    );
  }
  const topIds = res.results.map((r) => r.id);
  const hit = topIds.filter((id) => exact.includes(id)).length;
  steps.push(
    makeStep({
      state: { ...base, layer: 0, current: null, visited: res.visited, found: topIds, top: res.results },
      operation: `return the top ${k}`,
      codeLine: 4,
      highlights: topIds,
      metrics: { comparisons: res.comparisons, 'brute force would use': total, recall: `${hit} of ${exact.length} true neighbours` },
      explanation: `The search compared the query with ${res.comparisons} of ${total} items instead of all ${total}, and found ${hit} of the ${exact.length} true nearest neighbours. Widening the beam (ef) finds more of them at the cost of more comparisons.`,
    }),
  );
  void layerOfWalk;
  return { steps, result: { results: res.results, comparisons: res.comparisons } };
}
