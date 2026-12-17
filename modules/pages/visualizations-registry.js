// All visualizations available in the Visual Playground (and embeddable in lessons).
// Add one by appending { id, title, description, mount } — mount(container) may be async
// and should return { destroy } to stop timers when the learner leaves.

export const VISUALIZATIONS = Object.freeze([
  {
    id: 'tokenizer',
    title: 'Tokenizer',
    description: 'See how text becomes tokens, what they cost, and how BPE learns its vocabulary.',
    mount: async (el) => (await import('../viz/tokenizer-viz.js')).mountTokenizerViz(el),
  },
  {
    id: 'sampling',
    title: 'Next-token sampling',
    description: 'How temperature and top-p turn the model’s scores into one chosen word.',
    mount: async (el) => (await import('../viz/sampling-viz.js')).mountSamplingViz(el),
  },
  {
    id: 'embeddings',
    title: 'Embedding space',
    description: 'Meaning as position: find the passages closest to your question.',
    mount: async (el) => (await import('../viz/embedding-viz.js')).mountEmbeddingViz(el),
  },
  {
    id: 'chunking',
    title: 'Chunking',
    description: 'Cut a document by fixed size, sentences or headings, and see the overlaps.',
    mount: async (el) => (await import('../viz/chunking-viz.js')).mountChunkingViz(el),
  },
]);
