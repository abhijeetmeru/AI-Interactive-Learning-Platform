// Vector maths for embeddings. Vectors are plain arrays (or typed arrays) of numbers.

function assertSameLength(a, b) {
  if (a.length !== b.length) throw new RangeError(`Vectors have different lengths (${a.length} vs ${b.length})`);
}

/** Dot product: multiply matching numbers and add them up. [1,2]·[3,4] = 1×3 + 2×4 = 11 */
export function dot(a, b) {
  assertSameLength(a, b);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Length (magnitude) of a vector: √(a·a). |[3,4]| = 5 */
export function norm(a) {
  return Math.sqrt(dot(a, a));
}

/**
 * Cosine similarity: dot product divided by both lengths, i.e. the cosine of
 * the angle between the arrows. 1 = same direction, 0 = at right angles,
 * −1 = opposite. Throws for zero vectors, which have no direction.
 */
export function cosineSimilarity(a, b) {
  const na = norm(a);
  const nb = norm(b);
  if (na === 0 || nb === 0) throw new RangeError('Cosine similarity is undefined for a zero vector');
  return dot(a, b) / (na * nb);
}

/** Scale a vector to length 1. */
export function normalize(a) {
  const n = norm(a);
  if (n === 0) throw new RangeError('Cannot normalize a zero vector');
  return Array.from(a, (x) => x / n);
}

/** Element-wise mean of several vectors of equal length. */
export function mean(vectors) {
  if (vectors.length === 0) throw new RangeError('mean() needs at least one vector');
  const out = new Array(vectors[0].length).fill(0);
  for (const v of vectors) {
    assertSameLength(out, v);
    for (let i = 0; i < v.length; i++) out[i] += v[i];
  }
  return out.map((x) => x / vectors.length);
}

export function subtract(a, b) {
  assertSameLength(a, b);
  return Array.from(a, (x, i) => x - b[i]);
}

/** Euclidean (straight-line) distance. */
export function euclidean(a, b) {
  return norm(subtract(a, b));
}
