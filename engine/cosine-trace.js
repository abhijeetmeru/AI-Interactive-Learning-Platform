// Step-by-step cosine similarity for vectors of any length (2–8 numbers).

import { makeStep } from './trace.js';
import { dot, norm } from './math/vector.js';

const f = (x) => (Math.abs(x) >= 100 ? x.toFixed(1) : Number(x.toFixed(4)).toString());

/** @param {number[]} a @param {number[]} b */
export function traceCosine(a, b) {
  if (a.length !== b.length) throw new RangeError(`The vectors need the same number of values (${a.length} vs ${b.length}).`);
  if (a.length < 2 || a.length > 8) throw new RangeError('Use 2 to 8 numbers per vector.');
  if (norm(a) === 0 || norm(b) === 0) throw new RangeError('A vector of all zeros has no direction, so cosine similarity is undefined.');
  const products = a.map((x, i) => x * b[i]);
  const d = dot(a, b);
  const na = norm(a);
  const nb = norm(b);
  const cos = d / (na * nb);
  const angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  const base = { a, b, products: null, dot: null, na: null, nb: null, cos: null, angle: null };
  const verdict = cos > 0.95 ? 'almost the same direction' : cos > 0.5 ? 'pointing broadly the same way' : cos > -0.5 ? 'roughly unrelated (near a right angle)' : 'pointing in opposite directions';
  const steps = [
    makeStep({ state: base, operation: 'two vectors', codeLine: 1, metrics: { dimensions: a.length }, explanation: `Two vectors with ${a.length} numbers each. Think of each as an arrow from the origin. We want to know how closely they point the same way.` }),
    makeStep({ state: { ...base, products }, operation: 'multiply matching numbers', codeLine: 2, highlights: products.map((_, i) => i), metrics: { products: products.map(f).join(', ') }, explanation: `Multiply the numbers in the same position: ${a.map((x, i) => `${f(x)}×${f(b[i])}`).join(', ')}.` }),
    makeStep({ state: { ...base, products, dot: d }, operation: 'add them up (dot product)', codeLine: 3, metrics: { 'a · b': f(d) }, explanation: `Add the products: ${products.map(f).join(' + ')} = ${f(d)}. This is the dot product. It is large when the vectors line up — but it also grows with their lengths.` }),
    makeStep({ state: { ...base, products, dot: d, na, nb }, operation: 'measure each length', codeLine: 4, metrics: { '|a|': f(na), '|b|': f(nb) }, explanation: `The length of a vector is the square root of the sum of its squares: |a| = ${f(na)}, |b| = ${f(nb)}.` }),
    makeStep({ state: { ...base, products, dot: d, na, nb, cos, angle }, operation: 'divide by both lengths', codeLine: 5, highlights: ['result'], metrics: { cosine: f(cos), angle: `${angle.toFixed(1)}°` }, explanation: `cosine = ${f(d)} ÷ (${f(na)} × ${f(nb)}) = ${f(cos)}. That is the cosine of the angle between them (${angle.toFixed(1)}°): ${verdict}. Dividing by the lengths removes the effect of size and keeps only direction.` }),
  ];
  return { steps, result: { dot: d, na, nb, cos, angle } };
}
