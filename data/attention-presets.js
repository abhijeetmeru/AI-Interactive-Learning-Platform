// Hand-made query/key/value vectors for the self-attention visualization.
// ILLUSTRATIVE: real models learn these from data and use hundreds of
// dimensions; here 3 numbers each, chosen so the arithmetic is easy to follow.
// Dimensions loosely mean [animal / subject, place / object, state / feeling].

export const ATTENTION_PRESETS = Object.freeze([
  {
    id: 'dog-tired',
    sentence: "The dog didn't cross the road because it was tired",
    tokens: ['The', 'dog', "didn't", 'cross', 'the', 'road', 'because', 'it', 'was', 'tired'],
    focus: 7, // "it"
    Q: [
      [0.2, 0.2, 0], [0.3, 0.2, 0.4], [0.5, 0.2, 0.3], [0.4, 1.2, 0], [0.1, 0.4, 0],
      [0.2, 0.5, 0.1], [0.3, 0.3, 0.5], [1.5, 0.3, 0.2], [0.8, 0, 0.5], [1.2, 0, 0.4],
    ],
    K: [
      [0.1, 0.1, 0], [2, 0, 0.5], [0, 0, 0.3], [0, 0.5, 0.2], [0.1, 0.1, 0],
      [0, 2, 0], [0, 0, 0.2], [0.5, 0, 0], [0, 0, 0.3], [0.3, 0, 1.5],
    ],
    V: [
      [0, 0, 0], [1, 0, 0], [0, 0, 0.1], [0, 0.3, 0], [0, 0, 0],
      [0, 1, 0], [0, 0, 0], [0.2, 0, 0], [0, 0, 0.1], [0, 0, 1],
    ],
  },
  {
    id: 'road-wide',
    sentence: "The dog didn't cross the road because it was wide",
    tokens: ['The', 'dog', "didn't", 'cross', 'the', 'road', 'because', 'it', 'was', 'wide'],
    focus: 7,
    note: 'Same sentence, one word changed. With causal attention "it" cannot see "wide" yet, so its first guess is still the dog; in later layers, "wide" itself attends strongly to "road".',
    Q: [
      [0.2, 0.2, 0], [0.3, 0.2, 0.4], [0.5, 0.2, 0.3], [0.4, 1.2, 0], [0.1, 0.4, 0],
      [0.2, 0.5, 0.1], [0.3, 0.3, 0.5], [1.5, 0.3, 0.2], [0.8, 0, 0.5], [0.1, 1.6, 0.2],
    ],
    K: [
      [0.1, 0.1, 0], [2, 0, 0.5], [0, 0, 0.3], [0, 0.5, 0.2], [0.1, 0.1, 0],
      [0, 2, 0], [0, 0, 0.2], [0.5, 0, 0], [0, 0, 0.3], [0, 1.2, 0.3],
    ],
    V: [
      [0, 0, 0], [1, 0, 0], [0, 0, 0.1], [0, 0.3, 0], [0, 0, 0],
      [0, 1, 0], [0, 0, 0], [0.2, 0, 0], [0, 0, 0.1], [0, 0.6, 0.2],
    ],
  },
]);
