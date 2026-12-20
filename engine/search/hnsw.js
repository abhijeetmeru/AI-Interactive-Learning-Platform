// HNSW (Hierarchical Navigable Small World): a layered graph for approximate
// nearest-neighbour search. Every item sits in layer 0; a random few also sit
// in higher, sparser layers. A search enters at the top, hops greedily towards
// the query, drops a layer, and repeats; at layer 0 it explores a small beam.
//
// This is a faithful, small implementation of the published algorithm (Malkov
// & Yashunin) using sorted arrays instead of heaps so it reads clearly. Cost is
// measured in distance computations. Distance = 1 − cosine similarity.

import { createRng } from '../random.js';
import { cosineSimilarity } from '../math/vector.js';

const distance = (a, b) => 1 - cosineSimilarity(a, b);

/**
 * @param {{ id: string, vector: ArrayLike<number> }[]} items
 * @param {{ M?: number, efConstruction?: number, seed?: number }} [opts]
 *   M: links kept per node (2·M at layer 0); efConstruction: beam width while building.
 */
export function buildHNSW(items, { M = 4, efConstruction = 16, seed = 11 } = {}) {
  if (!Number.isInteger(M) || M < 1) throw new RangeError('M must be a whole number of at least 1');
  const rng = createRng(seed);
  const mL = 1 / Math.log(Math.max(M, 2));
  /** @type {{ id: string, vector: number[], level: number, links: number[][] }[]} */
  const nodes = [];
  let entry = -1;
  let buildComparisons = 0;

  const d = (i, vec) => {
    buildComparisons += 1;
    return distance(nodes[i].vector, vec);
  };
  const maxLinks = (layer) => (layer === 0 ? 2 * M : M);

  /** Beam search inside one layer. Returns candidates sorted nearest first. */
  function searchLayer(query, entries, ef, layer, measure, log) {
    const visited = new Set(entries);
    let candidates = entries.map((i) => ({ i, dist: measure(i, query) }));
    let found = candidates.slice();
    candidates.sort((a, b) => a.dist - b.dist);
    found.sort((a, b) => a.dist - b.dist);
    while (candidates.length > 0) {
      const c = candidates.shift();
      const worst = found[Math.min(ef, found.length) - 1];
      if (found.length >= ef && c.dist > worst.dist) break;
      const fresh = [];
      for (const nb of nodes[c.i].links[layer] ?? []) {
        if (visited.has(nb)) continue;
        visited.add(nb);
        const dist = measure(nb, query);
        fresh.push({ i: nb, dist });
        const w = found[Math.min(ef, found.length) - 1];
        if (found.length < ef || dist < w.dist) {
          candidates.push({ i: nb, dist });
          candidates.sort((a, b) => a.dist - b.dist);
          found.push({ i: nb, dist });
          found.sort((a, b) => a.dist - b.dist);
          if (found.length > ef) found.pop();
        }
      }
      log?.({ layer, expanded: c.i, fresh, found: found.map((f) => f.i) });
    }
    return found;
  }

  /**
   * Neighbour-selection heuristic from the paper: walk the candidates nearest
   * first and keep one only if it is closer to the new point than to every
   * neighbour already kept. This favours links in different directions
   * (including to other clusters) over several links to the same crowd, and
   * keeps the graph connected. Remaining slots are filled with the nearest left over.
   */
  function selectNeighbours(base, candidates, m) {
    const sorted = candidates.slice().sort((a, b) => a.dist - b.dist);
    const kept = [];
    const skipped = [];
    for (const c of sorted) {
      if (kept.length >= m) break;
      const diverse = kept.every((k) => distance(nodes[c.i].vector, nodes[k.i].vector) > c.dist);
      (diverse ? kept : skipped).push(c);
    }
    for (const c of skipped) if (kept.length < m) kept.push(c);
    return kept;
  }

  for (const item of items) {
    const vector = Array.from(item.vector);
    const level = Math.floor(-Math.log(1 - rng()) * mL);
    const node = { id: item.id, vector, level, links: Array.from({ length: level + 1 }, () => []) };
    nodes.push(node);
    const idx = nodes.length - 1;
    if (entry === -1) {
      entry = idx;
      continue;
    }
    let ep = [entry];
    for (let l = nodes[entry].level; l > level; l--) ep = [searchLayer(vector, ep, 1, l, d)[0].i];
    for (let l = Math.min(level, nodes[entry].level); l >= 0; l--) {
      const near = searchLayer(vector, ep, efConstruction, l, d);
      const chosen = selectNeighbours(vector, near, M).map((x) => x.i);
      node.links[l] = chosen.slice();
      for (const nb of chosen) {
        const links = nodes[nb].links[l];
        links.push(idx);
        if (links.length > maxLinks(l)) {
          const scored = links.map((j) => ({ i: j, dist: distance(nodes[nb].vector, nodes[j].vector) }));
          nodes[nb].links[l] = selectNeighbours(nodes[nb].vector, scored, maxLinks(l)).map((x) => x.i);
        }
      }
      ep = near.map((x) => x.i);
    }
    if (level > nodes[entry].level) entry = idx;
  }

  /**
   * Layer-0 beam search with a filter applied *during* the walk: every node is
   * still used to travel through the graph, but only nodes that pass `accept`
   * can become results. Stops when `ef` matches are held and nothing closer can
   * be found, or after `maxVisits` nodes (a safety cap for very rare matches).
   */
  function searchLayerFiltered(query, entries, ef, measure, accept, maxVisits) {
    const visited = new Set(entries);
    const candidates = entries.map((i) => ({ i, dist: measure(i, query) })).sort((a, b) => a.dist - b.dist);
    const found = candidates.filter((c) => accept(nodes[c.i].id));
    while (candidates.length > 0 && visited.size < maxVisits) {
      const c = candidates.shift();
      if (found.length >= ef && c.dist > found[ef - 1].dist) break;
      for (const nb of nodes[c.i].links[0]) {
        if (visited.has(nb)) continue;
        visited.add(nb);
        const dist = measure(nb, query);
        candidates.push({ i: nb, dist });
        candidates.sort((a, b) => a.dist - b.dist);
        if (accept(nodes[nb].id)) {
          found.push({ i: nb, dist });
          found.sort((a, b) => a.dist - b.dist);
          if (found.length > ef) found.pop();
        }
      }
    }
    return found;
  }

  /**
   * @param {ArrayLike<number>} queryVector
   * @param {{ k?: number, ef?: number, accept?: (id: string) => boolean, maxVisits?: number, log?: (e: object) => void }} [opts]
   *   ef: beam width at layer 0 (≥ k); accept: only these ids may be returned
   */
  function search(queryVector, { k = 5, ef = Math.max(k, 8), accept, maxVisits = Infinity, log } = {}) {
    const query = Array.from(queryVector);
    let comparisons = 0;
    const seen = new Map();
    const measure = (i, q) => {
      if (!seen.has(i)) {
        comparisons += 1;
        seen.set(i, distance(nodes[i].vector, q));
      }
      return seen.get(i);
    };
    let ep = [entry];
    for (let l = nodes[entry].level; l > 0; l--) {
      ep = [searchLayer(query, ep, 1, l, measure, log)[0].i];
      log?.({ layer: l, descended: ep[0] });
    }
    const found = accept ? searchLayerFiltered(query, ep, Math.max(ef, k), measure, accept, maxVisits) : searchLayer(query, ep, Math.max(ef, k), 0, measure, log);
    return {
      results: found.slice(0, k).map((f) => ({ id: nodes[f.i].id, score: 1 - f.dist })),
      comparisons,
      visited: [...seen.keys()].map((i) => nodes[i].id),
    };
  }

  return {
    search,
    size: nodes.length,
    topLayer: nodes[entry]?.level ?? 0,
    entryId: nodes[entry]?.id ?? null,
    buildComparisons,
    params: { M, efConstruction },
    /** Read-only description for drawing: ids, layers and links by id. */
    describe: () => ({
      nodes: nodes.map((n) => ({ id: n.id, level: n.level })),
      links: nodes.map((n) => n.links.map((layer) => layer.map((j) => nodes[j].id))),
      entryId: nodes[entry]?.id ?? null,
    }),
    layerCounts: () => Array.from({ length: (nodes[entry]?.level ?? 0) + 1 }, (_, l) => nodes.filter((n) => n.level >= l).length),
    nodes: () => nodes,
  };
}

/** Exact top-k by brute force, for measuring an index's recall. */
export function exactTopK(items, queryVector, k) {
  return items
    .map((it) => ({ id: it.id, score: cosineSimilarity(queryVector, it.vector) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, k);
}

/**
 * Average recall@k of the index against exact search, and average comparisons.
 * @returns {{ recall: number, comparisons: number }}
 */
export function measureHNSW(index, items, queries, { k = 10, ef = 16 } = {}) {
  let hits = 0;
  let comps = 0;
  for (const q of queries) {
    const truth = new Set(exactTopK(items, q.vector, k).map((r) => r.id));
    const r = index.search(q.vector, { k, ef });
    hits += r.results.filter((x) => truth.has(x.id)).length / k;
    comps += r.comparisons;
  }
  return { recall: hits / queries.length, comparisons: comps / queries.length };
}
