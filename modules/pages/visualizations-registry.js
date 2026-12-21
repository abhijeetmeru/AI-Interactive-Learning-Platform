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
    id: 'costs',
    title: 'Cost & caching',
    description: 'What a request costs (with your prices), scaled to a month — and how prompt caching changes it.',
    mount: async (el, opts) => (await import('../viz/costs-viz.js')).mountCostsViz(el, opts),
  },
  {
    id: 'vision',
    title: 'Image input',
    description: 'A photo of a bill plus a question: resizing, tiles, image tokens and the answer.',
    mount: async (el) => (await import('../viz/vision-viz.js')).mountVisionViz(el),
  },
  {
    id: 'model-choice',
    title: 'Open vs closed',
    description: 'Rate your requirements and see which way they lean: open-weight or API-only models.',
    mount: async (el) => (await import('../viz/model-choice-viz.js')).mountModelChoiceViz(el),
  },
  {
    id: 'agent',
    title: 'Agent loop',
    description: 'Think → act → observe: tool calls, ReAct traces, stop conditions and an indirect prompt injection with guardrails.',
    mount: async (el, opts) => (await import('../viz/agent-viz.js')).mountAgentViz(el, opts),
  },
  {
    id: 'security',
    title: 'Security playground',
    description: 'Attack a simulated assistant (injection, jailbreak) and switch defences on and off; try content moderation thresholds.',
    mount: async (el) => (await import('../viz/security-viz.js')).mountSecurityViz(el),
  },
  {
    id: 'embeddings',
    title: 'Embedding space',
    description: 'Meaning as position: find the passages closest to your question.',
    mount: async (el) => (await import('../viz/embedding-viz.js')).mountEmbeddingViz(el),
  },
  {
    id: 'cosine',
    title: 'Cosine similarity',
    description: 'Compare two vectors step by step: products, dot product, lengths, cosine and angle.',
    mount: async (el) => (await import('../viz/similarity-viz.js')).mountCosineViz(el),
  },
  {
    id: 'vector-db',
    title: 'Vector database',
    description: 'Store items with vectors and metadata; search by meaning with an optional filter.',
    mount: async (el) => (await import('../viz/similarity-viz.js')).mountVectorDbViz(el),
  },
  {
    id: 'chunking',
    title: 'Chunking',
    description: 'Cut a document by fixed size, sentences or headings, and see the overlaps.',
    mount: async (el) => (await import('../viz/chunking-viz.js')).mountChunkingViz(el),
  },
  {
    id: 'bm25',
    title: 'BM25 keyword search',
    description: 'See how rare words dominate keyword scores, and why "earn" cannot find "salary".',
    mount: async (el) => (await import('../viz/retrieval-viz.js')).mountBM25Viz(el),
  },
  {
    id: 'hnsw',
    title: 'HNSW index',
    description: 'Walk down a layered graph to find nearest neighbours without comparing everything.',
    mount: async (el) => (await import('../viz/retrieval-viz.js')).mountHNSWViz(el),
  },
  {
    id: 'filter-modes',
    title: 'Filter before or after ranking',
    description: 'Post-filtering can return too few results; pre-filtering narrows the pool first.',
    mount: async (el) => (await import('../viz/retrieval-viz.js')).mountFilterViz(el),
  },
  {
    id: 'hybrid',
    title: 'Hybrid search',
    description: 'Merge keyword and vector rankings with Reciprocal Rank Fusion.',
    mount: async (el) => (await import('../viz/retrieval-viz.js')).mountHybridViz(el),
  },
  {
    id: 'rerank',
    title: 'Reranking',
    description: 'Retrieve many candidates quickly, then reorder a short list carefully (simulated scorer).',
    mount: async (el) => (await import('../viz/retrieval-viz.js')).mountRerankViz(el),
  },
  {
    id: 'query-rewrite',
    title: 'Query rewriting',
    description: 'Turn a follow-up such as "How do I fix it?" into a standalone question before searching.',
    mount: async (el) => (await import('../viz/better-retrieval-viz.js')).mountRewriteViz(el),
  },
  {
    id: 'hyde',
    title: 'HyDE',
    description: 'Search with a pretend answer written by the model, not with the short question.',
    mount: async (el) => (await import('../viz/better-retrieval-viz.js')).mountHydeViz(el),
  },
  {
    id: 'contextual',
    title: 'Contextual retrieval',
    description: 'Add a sentence of context to every chunk before indexing it, and see which chunks rise.',
    mount: async (el) => (await import('../viz/better-retrieval-viz.js')).mountContextualViz(el),
  },
  {
    id: 'parent-child',
    title: 'Parent-child chunking',
    description: 'Match small sentences, hand the model the whole sections they came from.',
    mount: async (el) => (await import('../viz/better-retrieval-viz.js')).mountParentChildViz(el),
  },
  {
    id: 'parsing',
    title: 'Document parsing',
    description: 'Read a PDF page three ways: file order, top to bottom, and layout-aware (columns, table, headers).',
    mount: async (el) => (await import('../viz/better-retrieval-viz.js')).mountParsingViz(el),
  },
  {
    id: 'citations',
    title: 'Citations',
    description: 'Number the sources, let the model cite them, and check every citation before showing the answer.',
    mount: async (el) => (await import('../viz/better-retrieval-viz.js')).mountCitationsViz(el),
  },
  {
    id: 'planning',
    title: 'Planning',
    description: 'Plan-and-execute vs ReAct on a team trip: one plan, dependency waves, a failed step and a re-plan.',
    mount: async (el) => (await import('../viz/agent-capabilities-viz.js')).mountPlanningViz(el),
  },
  {
    id: 'reflection',
    title: 'Reflection',
    description: 'Draft, critique against a checklist, revise: a checklist in code vs the model reviewing itself.',
    mount: async (el) => (await import('../viz/agent-capabilities-viz.js')).mountReflectionViz(el),
  },
  {
    id: 'short-term-memory',
    title: 'Short-term memory',
    description: 'What each request carries: full history, last N, a token budget or a summary, and what the model forgets.',
    mount: async (el) => (await import('../viz/agent-capabilities-viz.js')).mountShortTermMemoryViz(el),
  },
  {
    id: 'long-term-memory',
    title: 'Long-term memory',
    description: 'Save facts after a chat, update them when they change, load them into the next chat, and keep web pages out.',
    mount: async (el) => (await import('../viz/agent-capabilities-viz.js')).mountLongTermMemoryViz(el),
  },
  {
    id: 'skills',
    title: 'Agent Skills',
    description: 'A skills catalog, activation on demand and the tokens progressive disclosure saves.',
    mount: async (el) => (await import('../viz/agent-capabilities-viz.js')).mountSkillsViz(el),
  },
  {
    id: 'approval',
    title: 'Human in the loop',
    description: 'A refund agent that pauses for approval: approve, edit or reject, with an audit log.',
    mount: async (el) => (await import('../viz/agent-capabilities-viz.js')).mountApprovalViz(el),
  },
]);
