// The six learning tracks. Every lesson belongs to exactly one track.
// Colours live in styles.css as --track-<id> / --track-<id>-soft so both
// themes can meet WCAG AA; this file only holds identity and wording.

/** @typedef {{ id: string, name: string, short: string, description: string, icon: string }} Track */

/** @type {readonly Track[]} */
export const TRACKS = Object.freeze([
  {
    id: 'llm',
    name: 'LLM',
    short: 'LLM',
    icon: 'cpu',
    description:
      'How large language models read text, predict the next token, and how you control and pay for them.',
  },
  {
    id: 'rag',
    name: 'RAG',
    short: 'RAG',
    icon: 'search',
    description:
      'Retrieval-augmented generation: turning documents into searchable meaning and grounding answers in them.',
  },
  {
    id: 'agents',
    name: 'Agents',
    short: 'Agents',
    icon: 'bot',
    description:
      'Models that use tools in a loop: planning, memory, protocols such as MCP and A2A, and multi-agent systems.',
  },
  {
    id: 'security',
    name: 'Security',
    short: 'Security',
    icon: 'shield',
    description:
      'Prompt injection, data leakage, guardrails, least privilege, and attacking your own system before others do.',
  },
  {
    id: 'system-design',
    name: 'System Design',
    short: 'Systems',
    icon: 'layers',
    description:
      'Serving, latency, cost, routing, caching and the architecture of AI systems that run reliably in production.',
  },
  {
    id: 'evals',
    name: 'Evals',
    short: 'Evals',
    icon: 'gauge',
    description:
      'Measuring whether an AI system is actually good: datasets, judges, retrieval metrics, tracing and feedback loops.',
  },
]);

/** @param {string} id */
export function getTrack(id) {
  return TRACKS.find((t) => t.id === id) ?? null;
}
