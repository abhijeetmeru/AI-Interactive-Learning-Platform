// Seeded pseudo-random numbers, so "random" demos (sampling, simulated
// latency, arrivals) give the same result every time for the same seed.

/**
 * Mulberry32: a small, fast 32-bit generator. Not for cryptography.
 * @param {number} seed any integer
 * @returns {() => number} function returning floats in [0, 1)
 */
export function createRng(seed = 0) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turn a string into a 32-bit seed (FNV-1a). */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
