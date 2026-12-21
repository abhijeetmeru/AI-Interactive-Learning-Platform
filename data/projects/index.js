// The three course projects, one per level. A project with `loader` is built;
// a project without one is shown honestly as planned, with the milestone that delivers it.

export const PROJECTS = Object.freeze([
  {
    id: 'prompt-workbench',
    level: 'beginner',
    track: 'llm',
    title: 'Prompt Workbench',
    summary: 'Five tested building blocks for working with an LLM: cost estimates, reliable prompts, structured output with retry, a tool-using agent with stop conditions, and a safe reply.',
    milestone: 4,
    loader: () => import('./prompt-workbench.js').then((m) => m.PROMPT_WORKBENCH),
  },
  {
    id: 'ask-acme',
    level: 'intermediate',
    track: 'rag',
    title: '“Ask Acme” RAG assistant',
    summary: 'A retrieval-augmented assistant over the Acme documents with chunking, hybrid search, reranking, citations and an evaluation set.',
    milestone: 6,
    loader: () => import('./ask-acme.js').then((m) => m.ASK_ACME),
  },
  {
    id: 'acme-support-agent',
    level: 'advanced',
    track: 'agents',
    title: 'Acme support agent (capstone)',
    summary: 'A production-minded support agent with tools, memory, guardrails, tracing, evaluation and cost controls.',
    milestone: 7,
    loader: () => import('./acme-support-agent.js').then((m) => m.ACME_SUPPORT_AGENT),
  },
]);

export const getProject = (id) => PROJECTS.find((p) => p.id === id) ?? null;
export const isProjectBuilt = (id) => Boolean(getProject(id)?.loader);
