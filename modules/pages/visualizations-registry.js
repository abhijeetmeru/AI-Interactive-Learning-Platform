// All visualizations available in the Visual Playground (and embeddable in lessons).
// Add one by appending { id, title, description, mount } — mount(container, options) may be
// async and should return { destroy } to stop timers when the learner leaves. Lessons can
// pass options through the viz block, e.g. { type: 'viz', id: 'prompts', options: { preset: 'few-shot' } }.

export const VISUALIZATIONS = Object.freeze([
  {
    id: 'tokenizer',
    title: 'Tokenizer',
    description: 'See how text becomes tokens, what they cost, and how BPE learns its vocabulary.',
    mount: async (el) => (await import('../viz/tokenizer-viz.js')).mountTokenizerViz(el),
  },
  {
    id: 'transformer',
    title: 'Transformer',
    description: 'Follow a prompt through embeddings and layers to a next-token prediction; count parameters.',
    mount: async (el) => (await import('../viz/transformer-viz.js')).mountTransformerViz(el),
  },
  {
    id: 'attention',
    title: 'Self-attention',
    description: 'Watch "it" find "dog": query × key → softmax → weighted sum, with a full heatmap.',
    mount: async (el) => (await import('../viz/attention-viz.js')).mountAttentionViz(el),
  },
  {
    id: 'context',
    title: 'Context & KV cache',
    description: 'Messages filling a fixed window, what falls off, and how a KV cache avoids recomputation.',
    mount: async (el) => (await import('../viz/context-viz.js')).mountContextViz(el),
  },
  {
    id: 'sampling',
    title: 'Next-token sampling',
    description: 'How temperature and top-p turn the model’s scores into one chosen word.',
    mount: async (el) => (await import('../viz/sampling-viz.js')).mountSamplingViz(el),
  },
  {
    id: 'prompts',
    title: 'Prompt comparison',
    description: 'System prompts, few-shot examples, chain of thought, reasoning and structured output — A/B against the Mock LLM.',
    mount: async (el, opts) => (await import('../viz/prompt-compare-viz.js')).mountPromptCompareViz(el, opts),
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
