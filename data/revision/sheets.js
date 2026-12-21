// Revision Mode content: architecture cheat sheets, the security checklist and
// interview questions. Summaries of the lessons they link to; no numbers are
// stated (a test enforces it), so nothing here can drift from the measured
// results in the lessons.

/**
 * Architecture cheat sheets. `blocks` use the lesson block types (flow, list, callout, table).
 * @type {readonly { id: string, title: string, summary: string, blocks: object[], lessons: string[] }[]}
 */
export const CHEAT_SHEETS = Object.freeze([
  {
    id: 'rag-pipeline',
    title: 'A production RAG pipeline',
    summary: 'From documents to a cited answer, with the checks that keep it honest.',
    blocks: [
      { type: 'flow', steps: [
        { label: 'Parse', detail: 'Layout-aware parsing keeps tables and reading order. [Document parsing](#/lesson/document-parsing)' },
        { label: 'Chunk and situate', detail: 'Split into passages; add a short context line to each. [Contextual retrieval](#/lesson/contextual-retrieval)' },
        { label: 'Index', detail: 'Embeddings in a vector index plus a keyword index, with access metadata. [pgvector](#/lesson/pgvector)' },
        { label: 'Rewrite the question', detail: 'Turn a follow-up into a standalone query. [Query rewriting](#/lesson/query-rewriting)' },
        { label: 'Retrieve', detail: 'Filter by permission first, then hybrid search. [Hybrid search](#/lesson/hybrid-search)' },
        { label: 'Rerank', detail: 'Reorder the top passages. [Reranking](#/lesson/reranking)' },
        { label: 'Answer with citations', detail: 'Numbered sources; refuse when nothing relevant was found. [Citations](#/lesson/citations)' },
        { label: 'Check', detail: 'Validate citations and output before showing it. [Output validation](#/lesson/output-validation)' },
      ] },
      { type: 'list', items: [
        '**Measure retrieval and answers separately:** Recall@k and MRR for the search, faithfulness and answer relevance for the answer.',
        '**Most failures are retrieval failures:** look at what was retrieved before changing the prompt.',
        '**Permissions belong in the query,** never in the prompt.',
      ] },
    ],
    lessons: ['document-parsing', 'contextual-retrieval', 'hybrid-search', 'reranking', 'citations', 'faithfulness', 'access-control-rag'],
  },
  {
    id: 'agent-loop',
    title: 'A safe agent loop',
    summary: 'The loop every agent runs, and where each safety control sits.',
    blocks: [
      { type: 'flow', steps: [
        { label: 'Input guard', detail: 'Check the request before the model sees it. [Input guardrails](#/lesson/input-guardrails)' },
        { label: 'Model call', detail: 'Instructions, curated tools and only the context this step needs. [Context engineering](#/lesson/context-engineering)' },
        { label: 'Tool call?', detail: 'If the model asks for a tool, code checks it is allowed for this user. [Least-privilege tools](#/lesson/least-privilege-tools)' },
        { label: 'Approval', detail: 'Risky actions wait for a person to approve the exact action. [Human approval](#/lesson/human-approval-actions)' },
        { label: 'Run the tool', detail: 'In a sandbox, with secrets kept out of the model\u2019s reach. [Tool sandboxing](#/lesson/tool-sandboxing)' },
        { label: 'Stop?', detail: 'Step limit, repeat limit, token budget. [Stop conditions](#/lesson/stop-conditions)' },
        { label: 'Output check', detail: 'Validate and redact before replying. [Output validation](#/lesson/output-validation)' },
        { label: 'Trace', detail: 'Every step recorded for debugging and audits. [Tracing](#/lesson/tracing)' },
      ] },
      { type: 'callout', kind: 'warning', title: 'The prompt is not a permission system', text: 'Anything the model can be talked into, it may eventually do. Every rule that must hold is enforced by code around the model.' },
    ],
    lessons: ['agent-loop', 'stop-conditions', 'least-privilege-tools', 'human-approval-actions', 'tracing'],
  },
  {
    id: 'llm-gateway',
    title: 'An LLM gateway in production',
    summary: 'What sits between your app and the model providers once real traffic arrives.',
    blocks: [
      { type: 'table', head: ['Concern', 'What the gateway does', 'Lesson'], rows: [
        ['Cost', 'Route easy requests to a smaller model; cache what repeats', '[Model routing](#/lesson/model-routing)'],
        ['Outages', 'Retry with backoff, time out slow first tokens, fail over to a second provider, open a circuit breaker', '[Model fallbacks](#/lesson/model-fallbacks)'],
        ['Rate limits', 'Client-side token buckets and priorities instead of hammering on errors', '[Provider rate limits](#/lesson/provider-rate-limits)'],
        ['Runaway usage', 'Output caps, input caps and per-user budgets', '[Token budgets](#/lesson/token-budgets)'],
        ['Many customers', 'Per-tenant quotas, fair sharing, isolated caches and metering', '[Multi-tenant design](#/lesson/multi-tenant-design)'],
        ['Slow work', 'Queues, workers, retries and idempotency keys; batch APIs for offline jobs', '[Async job pipelines](#/lesson/async-job-pipelines)'],
        ['Visibility', 'Traces, p95 latency and cost per request on dashboards', '[Cost per request](#/lesson/cost-per-request)'],
      ] },
    ],
    lessons: ['model-routing', 'model-fallbacks', 'provider-rate-limits', 'token-budgets', 'multi-tenant-design', 'cost-optimization'],
  },
  {
    id: 'eval-loop',
    title: 'The evaluation loop',
    summary: 'How a team finds out whether a change made its AI system better, before and after release.',
    blocks: [
      { type: 'flow', steps: [
        { label: 'Golden set', detail: 'Real questions with checked references, and a test split you never tune on. [Golden datasets](#/lesson/golden-datasets)' },
        { label: 'Error analysis', detail: 'Read failures, name the categories, count them. [Error analysis](#/lesson/error-analysis)' },
        { label: 'Graders', detail: 'Code checks first; calibrated judges for the rest. [LLM as a judge](#/lesson/llm-as-judge)' },
        { label: 'CI gate', detail: 'Block merges that break critical cases. [Regression evals in CI](#/lesson/regression-evals-ci)' },
        { label: 'Release and A/B test', detail: 'Fixed sample size, one read of the result. [A/B testing prompts](#/lesson/ab-testing-prompts)' },
        { label: 'Feedback', detail: 'Ratings and signals become new test cases. [User feedback loops](#/lesson/user-feedback-loops)' },
      ] },
    ],
    lessons: ['golden-datasets', 'error-analysis', 'llm-as-judge', 'regression-evals-ci', 'ab-testing-prompts', 'user-feedback-loops'],
  },
  {
    id: 'serving-stack',
    title: 'What makes a model server fast',
    summary: 'The techniques inside engines such as vLLM, and which number each one improves.',
    blocks: [
      { type: 'table', head: ['Technique', 'Improves', 'Lesson'], rows: [
        ['Streaming', 'How soon the user sees words', '[Streaming responses](#/lesson/streaming-responses)'],
        ['Continuous batching', 'Throughput without making short requests wait for long ones', '[Continuous batching](#/lesson/continuous-batching)'],
        ['PagedAttention', 'How many requests fit in GPU memory', '[PagedAttention](#/lesson/paged-attention)'],
        ['Prefix caching', 'Time to first token for shared prompt prefixes', '[Prefix caching](#/lesson/prefix-caching)'],
        ['Speculative decoding', 'Time per token at small batch sizes', '[Speculative decoding](#/lesson/speculative-decoding)'],
        ['Quantization', 'Memory and bandwidth per token', '[Quantization](#/lesson/quantization)'],
      ] },
      { type: 'callout', kind: 'note', title: 'Throughput and latency pull apart', text: 'Bigger batches serve more tokens per second in total but make each user wait longer. Set a latency target first, then maximise throughput under it. [Throughput vs latency](#/lesson/throughput-vs-latency)' },
    ],
    lessons: ['vllm', 'continuous-batching', 'paged-attention', 'throughput-vs-latency'],
  },
]);

/**
 * The security checklist, grouped. Ticks are saved in this browser (Revision Mode).
 * @type {readonly { group: string, items: { id: string, text: string, lesson: string }[] }[]}
 */
export const SECURITY_CHECKLIST = Object.freeze([
  {
    group: 'Prompts and inputs',
    items: [
      { id: 'sec-prompt-public', text: 'The system prompt contains no secrets, and nothing breaks if a user reads it.', lesson: 'prompt-injection' },
      { id: 'sec-rules-in-code', text: 'Every rule that must hold (limits, permissions, refunds) is enforced in code, not only in the prompt.', lesson: 'prompt-injection' },
      { id: 'sec-input-guard', text: 'Inputs are checked before the model sees them, and blocked requests are logged.', lesson: 'input-guardrails' },
      { id: 'sec-moderation', text: 'Content moderation is in place where the product needs it, with thresholds chosen on real examples.', lesson: 'content-moderation' },
    ],
  },
  {
    group: 'Data and retrieval',
    items: [
      { id: 'sec-rag-acl', text: 'Retrieval filters by what the current user may read, before ranking.', lesson: 'access-control-rag' },
      { id: 'sec-pii', text: 'Personal data is redacted before it reaches the model or the logs, where it is not needed.', lesson: 'pii-redaction' },
      { id: 'sec-untrusted', text: 'Content from outside (web pages, emails, files) is marked as untrusted data.', lesson: 'indirect-prompt-injection' },
      { id: 'sec-poisoning', text: 'New knowledge-base content is screened, and golden questions watch for answers that change.', lesson: 'data-poisoning' },
    ],
  },
  {
    group: 'Tools and actions',
    items: [
      { id: 'sec-least-privilege', text: 'Each tool has the smallest permission it needs, and ownership is checked in code.', lesson: 'least-privilege-tools' },
      { id: 'sec-approval', text: 'Costly or irreversible actions need a person to approve the exact action.', lesson: 'human-approval-actions' },
      { id: 'sec-delegation', text: 'Agents act with the user\u2019s delegated permissions, not a powerful service account.', lesson: 'authorization-for-agents' },
      { id: 'sec-sandbox', text: 'Code and commands from the model run in a sandbox without network or secrets by default.', lesson: 'tool-sandboxing' },
      { id: 'sec-mcp', text: 'Every MCP server is trusted on purpose, pinned, and reviewed when its tools change.', lesson: 'mcp-server-trust' },
    ],
  },
  {
    group: 'Outputs',
    items: [
      { id: 'sec-output-validate', text: 'Model output is validated before code uses it or a user sees it (schema, links, secrets).', lesson: 'output-validation' },
      { id: 'sec-leakage', text: 'Answers are checked for data the user should not get, such as other customers\u2019 records.', lesson: 'data-leakage' },
    ],
  },
  {
    group: 'Operations',
    items: [
      { id: 'sec-secrets', text: 'API keys live in a secrets manager, never in code, prompts or the browser.', lesson: 'secrets-management' },
      { id: 'sec-rotation', text: 'Keys can be rotated without downtime, and a leaked key can be revoked quickly.', lesson: 'api-key-rotation' },
      { id: 'sec-audit', text: 'Who did what, through which agent and tool, is written to an audit log.', lesson: 'audit-logging' },
      { id: 'sec-red-team', text: 'A red-team suite runs before releases, with variants of known attacks.', lesson: 'red-teaming' },
      { id: 'sec-owasp', text: 'The OWASP Top 10 for LLM applications has been reviewed against this product.', lesson: 'owasp-top-10-llm' },
    ],
  },
]);

/**
 * Common AI engineering interview questions with short model answers.
 * @type {readonly { id: string, track: string, q: string, a: string, lesson: string }[]}
 */
export const INTERVIEW_QUESTIONS = Object.freeze([
  { id: 'iq-tokens', track: 'llm', q: 'What is a token, and why do token counts matter?', a: 'A token is a piece of text the model reads and writes, often part of a word. Models are priced and limited in tokens: cost, speed and the context window all depend on how many tokens a request uses, and different tokenizers split the same text differently.', lesson: 'tokenization' },
  { id: 'iq-attention', track: 'llm', q: 'Explain self-attention in plain words.', a: 'Each token builds a query, a key and a value. It compares its query with every earlier token\u2019s key to decide how much to take from each value, so meaning can flow from relevant words. Doing this for all tokens at once is what makes transformers parallel.', lesson: 'self-attention' },
  { id: 'iq-kv', track: 'llm', q: 'What does the KV cache save, and what does it cost?', a: 'It keeps the keys and values of earlier tokens so each new token does not recompute them. It saves compute at every step but uses GPU memory that grows with context length and batch size, which limits how many requests fit at once.', lesson: 'kv-cache' },
  { id: 'iq-temperature', track: 'llm', q: 'What do temperature and top-p do?', a: 'Temperature reshapes the probabilities: low values make the most likely token win more often, high values flatten the choice. Top-p keeps only the smallest set of tokens whose probabilities add up to p. Both trade consistency for variety; neither makes an answer more correct.', lesson: 'temperature-top-p' },
  { id: 'iq-hallucination', track: 'llm', q: 'Why do models hallucinate, and how do you reduce it?', a: 'A model generates likely-sounding text, not checked facts. Grounding answers in retrieved sources, asking for citations, allowing "I don\u2019t know", and checking claims against sources all reduce it; none removes it completely.', lesson: 'hallucinations' },
  { id: 'iq-structured', track: 'llm', q: 'How do you get reliable JSON from a model?', a: 'Use the provider\u2019s structured output feature with a JSON schema where it exists, validate the result in code anyway, and handle refusals and truncated answers. Plain prompting for JSON is the least reliable option.', lesson: 'structured-outputs' },
  { id: 'iq-rag-vs-ft', track: 'llm', q: 'When would you use RAG instead of fine-tuning?', a: 'RAG for facts that change or must be cited; fine-tuning for behaviour, style or a narrow task when prompting is not enough. They combine well: fine-tune for behaviour, retrieve for facts.', lesson: 'rag-vs-fine-tuning' },
  { id: 'iq-lora', track: 'llm', q: 'How does LoRA make fine-tuning cheaper?', a: 'It freezes the original weights and trains a small low-rank update for chosen matrices, so only a tiny fraction of parameters need gradients and optimizer states. The adapter can be merged into the weights for serving, adding no latency.', lesson: 'lora' },
  { id: 'iq-embeddings', track: 'rag', q: 'What is an embedding, and how is it used in search?', a: 'A vector produced by a model so that texts with similar meaning land close together. Documents and the question are embedded with the same model, and the nearest documents by cosine similarity are retrieved.', lesson: 'embeddings' },
  { id: 'iq-chunking', track: 'rag', q: 'How do you choose a chunking strategy?', a: 'Follow the document\u2019s structure (headings, sections) where you can, keep chunks big enough to answer a question on their own, and measure retrieval on real questions. Adding a short context line to each chunk, or retrieving small chunks but returning their parent section, helps when chunks lose their context.', lesson: 'chunking-strategies' },
  { id: 'iq-hybrid', track: 'rag', q: 'Why combine keyword and vector search?', a: 'Keyword search is precise for exact names and codes; vector search handles paraphrases. Fusing their ranked lists, often with reciprocal rank fusion, covers both, but you should confirm on judged questions that it helps your data.', lesson: 'hybrid-search' },
  { id: 'iq-hnsw', track: 'rag', q: 'How does an HNSW index find neighbours quickly?', a: 'It builds a layered graph: sparse upper layers give long jumps, dense lower layers refine. A search walks greedily towards the query, comparing with only a small part of the data. It is approximate: a wider search beam finds more true neighbours at more cost.', lesson: 'hnsw-indexes' },
  { id: 'iq-rag-eval', track: 'evals', q: 'How do you evaluate a RAG system?', a: 'Separately for retrieval and generation: Recall@k, MRR or nDCG on judged questions for the search, and faithfulness and answer relevance for the answer. Error analysis on failures shows which stage to fix first.', lesson: 'faithfulness' },
  { id: 'iq-judge', track: 'evals', q: 'Can you trust an LLM as a judge?', a: 'Only after measuring it. Write specific criteria, give it a reference answer, swap the order in pairwise comparisons to cancel position bias, and check its agreement with careful human labels on your own data.', lesson: 'llm-as-judge' },
  { id: 'iq-golden', track: 'evals', q: 'What makes a good golden dataset?', a: 'Real questions from real use, references checked by an expert, coverage of the cases that matter (including refusals and edge cases), and a held-out test split that you never tune on.', lesson: 'golden-datasets' },
  { id: 'iq-ci', track: 'evals', q: 'How do you stop a prompt change from breaking production?', a: 'Run a regression suite in CI on every change, compare case by case with the current version, and block merges that break critical cases. Repeat runs for cases whose answers vary.', lesson: 'regression-evals-ci' },
  { id: 'iq-ab', track: 'evals', q: 'What goes wrong in A/B tests of prompts?', a: 'Peeking at results every day and stopping on the first significant result, which finds differences that are not real, and tests too small to detect the change you care about. Decide the sample size in advance and keep assignment sticky per user.', lesson: 'ab-testing-prompts' },
  { id: 'iq-p95', track: 'system-design', q: 'Why look at p95 latency instead of the average?', a: 'Averages hide the slow tail. p95 is the time that 95% of requests finish within, closer to what users notice, and calls that fan out to several services hit the slow tail more often.', lesson: 'p95-latency' },
  { id: 'iq-ttft', track: 'system-design', q: 'What is time to first token, and what drives it?', a: 'The wait before the first word appears: queueing plus prefill of the whole prompt. Long prompts, busy servers and big batches raise it; prefix caching and streaming make it feel faster.', lesson: 'time-to-first-token' },
  { id: 'iq-batching', track: 'system-design', q: 'What is continuous batching?', a: 'The server adds new requests to the running batch as soon as others finish, instead of waiting for a whole batch to complete. GPUs stay busy and short requests are not stuck behind long ones.', lesson: 'continuous-batching' },
  { id: 'iq-caching', track: 'system-design', q: 'Compare prompt caching and semantic caching.', a: 'Prompt caching reuses the computation for an identical prompt prefix and never changes the answer. Semantic caching returns a stored answer for a similar question, which skips the call entirely but can be wrong.', lesson: 'semantic-caching' },
  { id: 'iq-fallback', track: 'system-design', q: 'How do you handle a provider outage?', a: 'Retries with backoff and jitter for brief errors, a timeout on the first token for hangs, a second provider to fail over to, and a circuit breaker that stops calling a broken provider until it recovers.', lesson: 'model-fallbacks' },
  { id: 'iq-rate-limits', track: 'system-design', q: 'How should a client deal with rate limits?', a: 'Respect the retry-after hint, back off with jitter, and better still, limit itself with its own token bucket and priorities so it rarely hits the provider\u2019s limit at all.', lesson: 'provider-rate-limits' },
  { id: 'iq-cost', track: 'system-design', q: 'How would you cut the cost of an LLM feature?', a: 'Measure cost per request and per successful outcome first, then route easy requests to smaller models, cache repeated work, trim prompts and outputs, and batch offline jobs. Check that quality holds after each step.', lesson: 'cost-optimization' },
  { id: 'iq-agent-loop', track: 'agents', q: 'What is an agent, technically?', a: 'A loop: the model is called with tools, code runs the tools it asks for, the results go back, and this repeats until the model answers or a stop condition ends it.', lesson: 'agent-loop' },
  { id: 'iq-stop', track: 'agents', q: 'Why do agents need stop conditions?', a: 'A model can repeat the same failing call or wander indefinitely. A step limit, a repeat limit and a token or cost budget guarantee the loop ends, with a useful message when it does.', lesson: 'stop-conditions' },
  { id: 'iq-memory', track: 'agents', q: 'How would you give an assistant memory across sessions?', a: 'Extract durable facts from conversations, store them outside the model with update rather than blind append, retrieve the relevant ones for each new session, and control who may write and how users can see or delete what is remembered.', lesson: 'long-term-memory' },
  { id: 'iq-mcp', track: 'agents', q: 'What problem does MCP solve?', a: 'It standardises how applications discover and call tools, resources and prompts from servers, so a tool is written once and used by any compatible client. Each server you connect still has to be trusted.', lesson: 'mcp-servers' },
  { id: 'iq-multiagent', track: 'agents', q: 'When are multiple agents better than one?', a: 'When the work splits into areas with different tools, permissions or instructions, or into independent subtasks that can run in parallel. Each handoff can lose context, so start with one agent and split when it struggles.', lesson: 'orchestrator-worker' },
  { id: 'iq-injection', track: 'security', q: 'How do you defend against prompt injection?', a: 'Assume it will sometimes succeed and limit the damage: keep secrets out of prompts, enforce rules in code, give tools least privilege, require approval for risky actions, and validate outputs. Marking untrusted content helps but is not enough on its own.', lesson: 'indirect-prompt-injection' },
  { id: 'iq-authz', track: 'security', q: 'Whose permissions should an agent use?', a: 'The user\u2019s, delegated and narrowed to the task, not a powerful shared service account. Then a tricked agent can do no more than the user could, and audit logs show who acted through which agent.', lesson: 'authorization-for-agents' },
  { id: 'iq-red-team', track: 'security', q: 'What does red teaming an AI system involve?', a: 'Writing attacks against your own system across the goals an attacker might have, generating variants of each, grading them by what the system actually did, and turning findings into fixes and regression tests rather than patches for single prompts.', lesson: 'red-teaming' },
]);
