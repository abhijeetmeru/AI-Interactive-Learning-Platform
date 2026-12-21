// Registry of built lessons: curriculum id → loader. A topic without an entry
// here is shown as "Coming later" in the roadmap. Add a lesson by creating
// data/lessons/<module>-<id>.js and registering it below.

export const LESSON_LOADERS = Object.freeze({
  orientation: () => import('./01-orientation.js'),
  tokenization: () => import('./01-tokenization.js'),
  'transformer-architecture': () => import('./01-transformer-architecture.js'),
  'self-attention': () => import('./01-self-attention.js'),
  'context-windows': () => import('./01-context-windows.js'),
  'kv-cache': () => import('./01-kv-cache.js'),
  'temperature-top-p': () => import('./02-temperature-top-p.js'),
  'system-prompts': () => import('./02-system-prompts.js'),
  'few-shot-prompting': () => import('./02-few-shot-prompting.js'),
  'chain-of-thought': () => import('./02-chain-of-thought.js'),
  'reasoning-models': () => import('./02-reasoning-models.js'),
  'structured-outputs': () => import('./02-structured-outputs.js'),
  'prompt-caching': () => import('./03-prompt-caching.js'),
  'token-pricing': () => import('./03-token-pricing.js'),
  hallucinations: () => import('./03-hallucinations.js'),
  'multimodal-inputs': () => import('./03-multimodal-inputs.js'),
  'open-vs-closed-models': () => import('./03-open-vs-closed-models.js'),
  'tool-calling': () => import('./05-tool-calling.js'),
  'agent-loop': () => import('./05-agent-loop.js'),
  'react-pattern': () => import('./05-react-pattern.js'),
  'stop-conditions': () => import('./05-stop-conditions.js'),
  'prompt-injection': () => import('./06-prompt-injection.js'),
  'indirect-prompt-injection': () => import('./06-indirect-prompt-injection.js'),
  jailbreaks: () => import('./06-jailbreaks.js'),
  'owasp-top-10-llm': () => import('./06-owasp-top-10-llm.js'),
  'content-moderation': () => import('./06-content-moderation.js'),
  embeddings: () => import('./04-embeddings.js'),
  'cosine-similarity': () => import('./04-cosine-similarity.js'),
  'chunking-strategies': () => import('./04-chunking-strategies.js'),
  'vector-databases': () => import('./04-vector-databases.js'),
  pgvector: () => import('./07-pgvector.js'),
  'hnsw-indexes': () => import('./07-hnsw-indexes.js'),
  'metadata-filtering': () => import('./07-metadata-filtering.js'),
  bm25: () => import('./07-bm25.js'),
  'hybrid-search': () => import('./07-hybrid-search.js'),
  reranking: () => import('./07-reranking.js'),
  'query-rewriting': () => import('./08-query-rewriting.js'),
  hyde: () => import('./08-hyde.js'),
  'contextual-retrieval': () => import('./08-contextual-retrieval.js'),
  'parent-child-chunking': () => import('./08-parent-child-chunking.js'),
  'document-parsing': () => import('./08-document-parsing.js'),
  citations: () => import('./08-citations.js'),
  planning: () => import('./09-planning.js'),
  reflection: () => import('./09-reflection.js'),
  'short-term-memory': () => import('./09-short-term-memory.js'),
  'long-term-memory': () => import('./09-long-term-memory.js'),
  'agent-skills': () => import('./09-agent-skills.js'),
  'human-in-the-loop': () => import('./09-human-in-the-loop.js'),
  'mcp-servers': () => import('./10-mcp-servers.js'),
  'mcp-clients': () => import('./10-mcp-clients.js'),
  'mcp-server-trust': () => import('./10-mcp-server-trust.js'),
  'least-privilege-tools': () => import('./10-least-privilege-tools.js'),
  'tool-sandboxing': () => import('./10-tool-sandboxing.js'),
  'secrets-management': () => import('./10-secrets-management.js'),
  'api-key-rotation': () => import('./10-api-key-rotation.js'),
  'golden-datasets': () => import('./11-golden-datasets.js'),
  'error-analysis': () => import('./11-error-analysis.js'),
  'llm-as-judge': () => import('./11-llm-as-judge.js'),
  'pairwise-comparison': () => import('./11-pairwise-comparison.js'),
  'rubric-scoring': () => import('./11-rubric-scoring.js'),
  'human-labeling': () => import('./11-human-labeling.js'),
  'synthetic-test-data': () => import('./11-synthetic-test-data.js'),
  'input-guardrails': () => import('./12-input-guardrails.js'),
  'output-validation': () => import('./12-output-validation.js'),
  'pii-redaction': () => import('./12-pii-redaction.js'),
  'data-leakage': () => import('./12-data-leakage.js'),
  'access-control-rag': () => import('./12-access-control-rag.js'),
  'audit-logging': () => import('./12-audit-logging.js'),
});

/** @param {string} id */
export const isBuilt = (id) => id in LESSON_LOADERS;

/** @param {string} id @returns {Promise<object>} */
export async function loadLesson(id) {
  const loader = LESSON_LOADERS[id];
  if (!loader) throw new Error(`Lesson "${id}" is not built yet`);
  return (await loader()).default;
}
