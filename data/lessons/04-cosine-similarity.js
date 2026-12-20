// Lesson #18 — Cosine Similarity.

import { cosineSimilarity, dot, euclidean, norm } from '../../engine/math/vector.js';
import { traceCosine } from '../../engine/cosine-trace.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';

const cos = (a, b) => cosineSimilarity(a, b);

export default {
  id: 'cosine-similarity',
  topic: 18,
  title: 'Cosine Similarity',
  track: 'rag',
  level: 'beginner',
  module: 4,
  minutes: 30,
  summary: 'The standard way to compare two embeddings: the cosine of the angle between their arrows. Same direction scores 1, right angles score 0, opposite directions score −1 — and the length of the arrows doesn\u2019t matter.',
  objectives: [
    'Compute a dot product, a vector length and a cosine similarity by hand.',
    'Explain why direction, not length, carries meaning in embeddings.',
    'Relate cosine similarity, dot product and Euclidean distance — and when they agree.',
  ],
  prerequisites: ['embeddings'],
  related: ['embeddings', 'vector-databases', 'hnsw-indexes', 'semantic-caching', 'bm25', 'reranking'],
  keyTerms: [
    { term: 'dot product', definition: 'Multiply two vectors number by number and add the results: [1,2]·[3,4] = 1×3 + 2×4 = 11.' },
    { term: 'vector length', definition: 'Also called the norm or magnitude: the square root of the sum of the squares. The length of [3,4] is 5.' },
    { term: 'cosine similarity', definition: 'The dot product divided by both lengths: the cosine of the angle between the vectors. Between −1 and 1.' },
    { term: 'unit vector', definition: 'A vector of length 1. For unit vectors, cosine similarity equals the dot product.' },
    { term: 'Euclidean distance', definition: 'The straight-line distance between the tips of two vectors.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Two people each point an arm at something. If they point **the same way**, they are looking at the same thing — it doesn\u2019t matter how long their arms are. If they point at **right angles**, they are looking at unrelated things. If they point **opposite ways**, they disagree completely.' },
      { type: 'p', text: '[[cosine similarity]] turns that into a number: **1** for the same direction, **0** for right angles, **−1** for opposite. Embeddings are arrows in a space with hundreds of dimensions, and this is how we ask "do these two texts mean similar things?".' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'With real embeddings, scores rarely reach the extremes. In this course\u2019s data, "dog" and "puppy" score 0.80, "dog" and "car" 0.48, and the lowest pair of anything is about −0.20. Compare scores with each other, not with the ideal 1, 0, −1.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'The formula uses two simple building blocks. First the [[dot product]]: multiply matching numbers, then add. Second the [[vector length]]: square every number, add, take the square root.' },
      { type: 'math', formula: 'cosine(a, b) = (a · b) / (|a| × |b|)', explain: 'a · b is the dot product; |a| and |b| are the lengths. Dividing by the lengths removes size and leaves only direction.' },
      {
        type: 'worked',
        title: 'By hand: a = [3, 4], b = [4, 3]',
        checkId: 'hand',
        steps: [
          { text: 'Dot product: 3×4 + 4×3', value: '24' },
          { text: 'Length of a: √(3² + 4²) = √25', value: '5' },
          { text: 'Length of b: √(4² + 3²) = √25', value: '5' },
          { text: 'Cosine: 24 / (5 × 5)', value: '0.96' },
          { text: 'The angle with that cosine', value: '≈ 16.3°' },
        ],
        result: 'The arrows are only 16° apart: very similar directions.',
      },
      {
        type: 'table',
        head: ['Pair', 'Dot product', 'Cosine', 'Meaning'],
        rows: [
          ['[1, 0] and [0, 1]', '0', '0', 'Right angle: unrelated'],
          ['[1, 2] and [10, 20]', '50', '1', 'Same direction, ten times longer: identical meaning'],
          ['[1, 1] and [−1, −1]', '−2', '−1', 'Opposite'],
          ['[2, 1] and [1, 3]', '5', '0.707', '45° apart'],
        ],
      },
    ],
    whyNeeded: [
      { type: 'p', text: 'We need a single number that says "how alike are these two meanings?" so we can rank search results. Why cosine rather than just the dot product or the distance?' },
      {
        type: 'list',
        items: [
          '**Length can be an accident.** A long document and a short one on the same topic may produce vectors of different lengths; dividing by length compares what they are about, not how much was said.',
          '**A fixed scale.** Cosine always lies in [−1, 1], which makes scores easier to interpret and to set thresholds on (a cut-off like "only accept matches above 0.6" — tested on your own data).',
          '**It works the same in 2 or 384 dimensions.** Nothing in the formula depends on how many numbers there are.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A search system ranks candidates for the query q = [1, 1] using the plain **dot product**. Candidate A = [10, 0] points a long way along one axis; candidate B = [1, 1.2] points almost exactly like the query. Which does the dot product rank first, and which does cosine rank first?',
        checkId: 'dot-vs-cos',
        options: [
          { text: 'Both rank B first — B points the same way as the query', explain: 'Cosine does, but the dot product is fooled by A\u2019s length: 10 vs 2.2.' },
          { text: 'Dot product ranks A first (10 vs 2.2); cosine ranks B first (0.996 vs 0.707)', correct: true, explain: 'Right. The dot product rewards long vectors; cosine looks only at direction.' },
          { text: 'Both rank A first — it has the larger numbers', explain: 'Cosine divides out the length, so A\u2019s size doesn\u2019t help it.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Two practical facts about embeddings follow from the formula:' },
      {
        type: 'list',
        items: [
          '**Many embedding models output [[unit vector|unit vectors]]** (length 1), as the model in this course does. Then |a| = |b| = 1 and cosine similarity **equals the dot product** — so vector databases often use the cheaper dot product. (In this course\u2019s data, dog·puppy is 0.8039 and the cosine is 0.8041; the tiny gap comes from storing vectors as 8-bit numbers.)',
          '**For unit vectors, cosine and straight-line distance give the same ranking.** [[Euclidean distance]] satisfies distance² = 2 − 2·cosine, so a higher cosine always means a smaller distance.',
        ],
      },
      {
        type: 'worked',
        title: 'Same ranking, different numbers (real embeddings)',
        checkId: 'real',
        steps: [
          { text: 'dog vs puppy: cosine 0.804, distance', value: '0.626' },
          { text: 'dog vs car: cosine 0.476, distance', value: '1.025' },
          { text: 'Check: distance² = 2 − 2 × cosine for dog/puppy', value: '0.392 = 0.392' },
          { text: 'The length of the "dog" embedding', value: '1.000' },
        ],
        result: 'A higher cosine is a smaller distance, so both measures put the same item first.',
      },
      { type: 'label', kind: 'precomputed' },
      {
        type: 'list',
        items: [
          '**Zero vectors have no direction**, so their cosine is undefined (division by zero) — the code must reject them.',
          '**A cosine of 0.7 means different things in different models.** Don\u2019t compare scores across models, and set thresholds by testing on your own queries.',
          '**Cosine measures similarity of meaning as the model learned it**, which isn\u2019t the same as "relevant to the question": a question and its best answer don\u2019t always point the same way, which is part of why [reranking](#/lesson/reranking) exists.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Step through the arithmetic for any two vectors. Try the example buttons: notice that "same direction, different length" still scores exactly 1. Use 3 or more numbers to see that nothing changes except that the picture disappears.' },
      { type: 'viz', id: 'cosine' },
    ],
    code: [
      { type: 'p', text: 'Cosine similarity in plain JavaScript, then on real 384-number embeddings.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'cs-by-hand',
            title: 'Cosine from scratch',
            description: 'Dot product, lengths, division.',
            code: `const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const length = (a) => Math.sqrt(dot(a, a));
const cosine = (a, b) => dot(a, b) / (length(a) * length(b));

console.log(cosine([3, 4], [4, 3]));     // 0.96
console.log(cosine([1, 2], [10, 20]));   // 1 — length is ignored
console.log(cosine([1, 0], [0, 1]));     // 0
console.log(cosine([1, 1], [-1, -1]));   // -1
console.log('angle:', (Math.acos(cosine([3, 4], [4, 3])) * 180 / Math.PI).toFixed(1) + '°');
`,
          },
          {
            id: 'cs-real',
            title: 'On real embeddings',
            description: 'Cosine, dot product and distance agree on the ranking.',
            code: `const words = ['puppy', 'kitten', 'car', 'banana'];
const dog = ai.embed('dog');
const rows = words.map((w) => {
  const v = ai.embed(w);
  const cosine = ai.cosineSimilarity(dog, v);
  const distance = Math.sqrt(dog.reduce((s, x, i) => s + (x - v[i]) ** 2, 0));
  return { word: w, cosine: +cosine.toFixed(3), dot: +ai.dot(dog, v).toFixed(3), distance: +distance.toFixed(3) };
});
rows.sort((a, b) => b.cosine - a.cosine).forEach((r) => console.log(r));
console.log('length of the dog embedding:', ai.norm(dog).toFixed(3));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the three functions:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const length = (a) => Math.sqrt(dot(a, a));
const cosine = (a, b) => dot(a, b) / (length(a) * length(b));`,
        notes: [
          { line: 1, text: 'Multiply matching positions and add them up.' },
          { line: 2, text: 'A vector\u2019s length is the square root of its dot product with itself (the sum of squares).' },
          { line: 3, text: 'If either length is 0 this divides by zero: guard against empty or all-zero vectors in real code.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Measure', 'Good for', 'Watch out for'],
        rows: [
          ['Cosine similarity', 'Text embeddings; ignores length', 'Undefined for zero vectors; one extra division per comparison'],
          ['Dot product', 'Unit vectors (equals cosine, cheaper); some models trained for it', 'Rewards length if vectors aren\u2019t normalised'],
          ['Euclidean distance', 'Data where size matters (coordinates, measurements)', 'Affected by length; for unit vectors it ranks like cosine'],
        ],
      },
      { type: 'p', text: 'Use whichever metric your embedding model was trained and documented for. For the model in this course (unit vectors), cosine and dot product are interchangeable.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Using the raw dot product on unnormalised vectors** — long vectors win regardless of meaning.',
          '**Dividing by zero** on empty or zero vectors.',
          '**Reading scores as probabilities or percentages** — 0.8 isn\u2019t "80% similar".',
          '**Using one threshold forever** or comparing scores across different models.',
          '**Mixing cosine similarity (high = close) with cosine distance (1 − similarity, low = close)** and sorting the wrong way round.',
          '**Computing similarity on the 2D picture** instead of on the full vectors ([Embeddings](#/lesson/embeddings)).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'cosine(a, b) = a·b / (|a| |b|): the cosine of the angle between two vectors, from −1 to 1.',
          'It compares direction only: scaling a vector doesn\u2019t change it.',
          'For unit vectors (as many embedding models output) cosine equals the dot product and ranks like Euclidean distance.',
          'Use rankings, handle zero vectors, and tune any threshold on your own data.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'cs-right-angle',
      type: 'predict',
      difficulty: 'easy',
      title: 'Right angle',
      task: 'What is the cosine similarity of [1, 0] and [0, 1]?',
      expected: 'A value between −1 and 1.',
      options: [
        { text: '0', correct: true, why: 'Dot product 0×… = 1×0 + 0×1 = 0: perpendicular, unrelated.' },
        { text: '1', why: 'That is for the same direction.' },
        { text: '−1', why: 'That is for opposite directions.' },
      ],
      verify: () => String(Math.round(cos([1, 0], [0, 1]))),
      hints: ['Compute the dot product first.'],
      solution: { explanation: 'The dot product is 0, so the cosine is **0**.' },
    },
    {
      id: 'cs-dot',
      type: 'calculate',
      difficulty: 'easy',
      title: 'A dot product',
      task: 'What is the dot product of [2, 3, 1] and [4, 0, 5]?',
      expected: 'A number.',
      answer: 13,
      tolerance: 0,
      verify: () => dot([2, 3, 1], [4, 0, 5]),
      hints: ['2×4 + 3×0 + 1×5.'],
      solution: { explanation: '8 + 0 + 5 = **13**.' },
    },
    {
      id: 'cs-45',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Cosine of two arrows',
      task: 'Compute the cosine similarity of a = [2, 1] and b = [1, 3] to 3 decimal places.',
      expected: 'A number between −1 and 1.',
      answer: 0.707,
      tolerance: 0.002,
      verify: () => cos([2, 1], [1, 3]),
      hints: ['a·b = 2×1 + 1×3 = 5.', '|a| = √5, |b| = √10.', '5 / (√5 × √10) = 5 / √50.'],
      solution: { explanation: '5 / √50 = 5 / 7.071 = **0.707** — an angle of exactly 45°.' },
    },
    {
      id: 'cs-3d',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Three dimensions',
      task: 'Compute the cosine similarity of [3, 0, 4] and [0, 0, 5] to 2 decimal places.',
      expected: 'A number between −1 and 1.',
      answer: 0.8,
      tolerance: 0.005,
      verify: () => cos([3, 0, 4], [0, 0, 5]),
      hints: ['Dot product: 3×0 + 0×0 + 4×5 = 20.', '|[3,0,4]| = 5 and |[0,0,5]| = 5.'],
      solution: { explanation: '20 / (5 × 5) = **0.80**.' },
    },
    {
      id: 'cs-build-best',
      type: 'build',
      difficulty: 'hard',
      title: 'Find the closest candidate',
      task: 'Write `closest(query, candidates)` where `candidates` is an array of `{ id, vector }`. Return the `id` of the candidate with the highest cosine similarity to `query`. Use `ai.cosineSimilarity` or write your own.',
      expected: 'closest([1, 1], [{ id: "A", vector: [10, 0] }, { id: "B", vector: [1, 1.2] }]) === "B".',
      starter: `function closest(query, candidates) {
  // your code here
}

console.log(closest([1, 1], [{ id: 'A', vector: [10, 0] }, { id: 'B', vector: [1, 1.2] }]));
`,
      checkCode: `if (typeof closest !== 'function') ai.check('defines closest()', false, 'Define function closest(query, candidates).');
else {
  const c = [{ id: 'A', vector: [10, 0] }, { id: 'B', vector: [1, 1.2] }];
  ai.checkEqual('direction beats length', closest([1, 1], c), 'B');
  ai.checkEqual('another query', closest([1, 0], c), 'A');
  ai.checkEqual('real embeddings', closest(ai.embed('puppy'), [{ id: 'car', vector: ai.embed('car') }, { id: 'dog', vector: ai.embed('dog') }, { id: 'banana', vector: ai.embed('banana') }]), 'dog');
}`,
      hints: ['Loop through the candidates, keeping the best score and id so far.', 'ai.cosineSimilarity(query, c.vector)'],
      solution: {
        explanation: 'A linear scan keeping the best so far — exactly what a brute-force vector search does.',
        code: `function closest(query, candidates) {
  let best = null;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const score = ai.cosineSimilarity(query, c.vector);
    if (score > bestScore) {
      bestScore = score;
      best = c.id;
    }
  }
  return best;
}

console.log(closest([1, 1], [{ id: 'A', vector: [10, 0] }, { id: 'B', vector: [1, 1.2] }]));
`,
      },
    },
    {
      id: 'cs-fix-dot',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: long vectors always win',
      task: 'This ranking function uses the raw dot product, so candidates with long vectors beat better matches. Fix `rank` so it orders candidates by cosine similarity (highest first) and returns their ids.',
      expected: 'Ranking query [1, 1] against candidates A = [10, 0] and B = [1, 1.2] gives ["B", "A"].',
      starter: `function rank(query, candidates) {
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  return candidates
    .map((c) => ({ id: c.id, score: dot(query, c.vector) }))
    .sort((a, b) => b.score - a.score)
    .map((c) => c.id);
}

console.log(rank([1, 1], [{ id: 'A', vector: [10, 0] }, { id: 'B', vector: [1, 1.2] }]));
`,
      checkCode: `if (typeof rank !== 'function') ai.check('defines rank()', false, 'Keep the function name.');
else {
  const c = [{ id: 'A', vector: [10, 0] }, { id: 'B', vector: [1, 1.2] }, { id: 'C', vector: [-1, -1] }];
  ai.checkEqual('ranks by direction', rank([1, 1], c), ['B', 'A', 'C']);
  ai.checkEqual('scaling a candidate does not change the order', rank([1, 1], [{ id: 'A', vector: [100, 0] }, { id: 'B', vector: [0.1, 0.12] }]), ['B', 'A']);
}`,
      hints: ['Divide the dot product by both vector lengths.', 'Or call ai.cosineSimilarity(query, c.vector).'],
      solution: {
        explanation: 'Dividing by the lengths turns the dot product into a cosine, so only direction counts.',
        code: `function rank(query, candidates) {
  return candidates
    .map((c) => ({ id: c.id, score: ai.cosineSimilarity(query, c.vector) }))
    .sort((a, b) => b.score - a.score)
    .map((c) => c.id);
}

console.log(rank([1, 1], [{ id: 'A', vector: [10, 0] }, { id: 'B', vector: [1, 1.2] }]));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does a cosine similarity of 0 mean?',
      options: [
        { text: 'The vectors are at right angles — unrelated', correct: true, explain: 'No overlap in direction.' },
        { text: 'The vectors are identical', explain: 'Identical vectors score 1.' },
        { text: 'The vectors are opposite', explain: 'Opposite vectors score −1.' },
      ],
    },
    {
      question: '[1, 2] and [10, 20] have a cosine similarity of…',
      options: [
        { text: '1 — same direction, length is ignored', correct: true, explain: 'Cosine divides out the length.' },
        { text: '0.1 — one is ten times shorter', explain: 'Length is divided out.' },
        { text: '10 — one is ten times longer', explain: 'Cosine never exceeds 1.' },
      ],
    },
    {
      question: 'Why can vector databases use the dot product for embeddings that are unit vectors?',
      options: [
        { text: 'For unit vectors the lengths are 1, so cosine equals the dot product', correct: true, explain: 'And the dot product is cheaper to compute.' },
        { text: 'The dot product is always more accurate', explain: 'They are identical for unit vectors.' },
        { text: 'Cosine doesn\u2019t work above 100 dimensions', explain: 'It works in any dimension.' },
      ],
    },
    {
      question: 'Your code must compare two vectors where one might be all zeros. What should it do?',
      options: [
        { text: 'Reject or handle that case explicitly — cosine is undefined', correct: true, explain: 'The formula divides by zero.' },
        { text: 'Return 1', explain: 'A zero vector has no direction to match.' },
        { text: 'Ignore it', explain: 'You\u2019d get NaN or Infinity in your results.' },
      ],
    },
  ],

  checks: [
    { id: 'hand', compute: () => { const r = traceCosine([3, 4], [4, 3]).result; return [r.dot, r.na, r.nb, r.cos, Math.round(r.angle * 10) / 10]; }, expected: [24, 5, 5, 0.96, 16.3], tolerance: 1e-9 },
    { id: 'table', compute: () => [dot([1, 2], [10, 20]), cos([1, 2], [10, 20]), dot([1, 1], [-1, -1]), cos([1, 1], [-1, -1]), dot([2, 1], [1, 3]), cos([2, 1], [1, 3])], expected: [50, 1, -2, -1, 5, 0.7071], tolerance: 0.0001 },
    { id: 'dot-vs-cos', compute: () => [dot([1, 1], [10, 0]), dot([1, 1], [1, 1.2]), cos([1, 1], [10, 0]), cos([1, 1], [1, 1.2])], expected: [10, 2.2, 0.7071, 0.9959], tolerance: 0.0001 },
    {
      id: 'real',
      compute: async () => {
        const s = await loadAcmeEmbeddings();
        const a = s.embed('dog').vector;
        const p = s.embed('puppy').vector;
        const c = s.embed('car').vector;
        const d = euclidean(a, p);
        return [cos(a, p), d, cos(a, c), euclidean(a, c), d * d, 2 - 2 * cos(a, p), norm(a), dot(a, p)];
      },
      expected: [0.804, 0.626, 0.476, 1.025, 0.392, 0.392, 1, 0.804],
      tolerance: 0.002,
    },
  ],
};
