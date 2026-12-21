// Levels and modules of the course. Topic numbers follow the curriculum
// brief (1–120). Individual lessons are added to /data/lessons in Milestone 3+.

/** @typedef {{ number: number, title: string, firstTopic: number, lastTopic: number }} Module */
/** @typedef {{ id: string, milestone: number, name: string, icon: string, tagline: string, description: string, modules: Module[] }} Level */

/** @type {readonly Level[]} */
export const LEVELS = Object.freeze([
  {
    id: 'beginner',
    icon: 'sprout', // sidebar Curriculum menu
    milestone: 4, // milestone that builds this level's lessons
    name: 'Beginner',
    tagline: 'How AI models work and how to use them',
    description:
      'Tokens, attention, sampling, prompting, embeddings, your first agent, and the security basics every AI app needs.',
    modules: [
      { number: 1, title: 'How LLMs Work', firstTopic: 1, lastTopic: 5 },
      { number: 2, title: 'Controlling Model Outputs', firstTopic: 6, lastTopic: 11 },
      { number: 3, title: 'Using LLMs in Practice', firstTopic: 12, lastTopic: 16 },
      { number: 4, title: 'Meaning as Numbers (RAG foundations)', firstTopic: 17, lastTopic: 20 },
      { number: 5, title: 'Your First AI Agent', firstTopic: 21, lastTopic: 24 },
      { number: 6, title: 'AI Security Basics', firstTopic: 25, lastTopic: 29 },
    ],
  },
  {
    id: 'intermediate',
    icon: 'layers', // sidebar Curriculum menu
    milestone: 6, // milestone that builds this level's lessons
    name: 'Intermediate',
    tagline: 'Build RAG systems and capable agents',
    description:
      'A real retrieval engine, better retrieval, agent capabilities, MCP and tool security, evaluation foundations and guardrails.',
    modules: [
      { number: 7, title: 'Building a Retrieval Engine', firstTopic: 30, lastTopic: 35 },
      { number: 8, title: 'Better Retrieval', firstTopic: 36, lastTopic: 41 },
      { number: 9, title: 'Agent Capabilities', firstTopic: 42, lastTopic: 47 },
      { number: 10, title: 'Connecting Tools Safely (MCP and tool security)', firstTopic: 48, lastTopic: 54 },
      { number: 11, title: 'Evaluating AI Systems (foundations)', firstTopic: 55, lastTopic: 61 },
      { number: 12, title: 'Guardrails and Data Protection', firstTopic: 62, lastTopic: 67 },
    ],
  },
  {
    id: 'advanced',
    icon: 'rocket', // sidebar Curriculum menu
    milestone: 7, // milestone that builds this level's lessons
    name: 'Advanced',
    tagline: 'Production-grade AI systems',
    description:
      'Multi-agent systems, frameworks and state, advanced RAG and its metrics, observability, fine-tuning, serving, cost and hardening.',
    modules: [
      { number: 13, title: 'Multi-agent Systems and Agent Authorization', firstTopic: 68, lastTopic: 72 },
      { number: 14, title: 'Agent Frameworks, State, and Context', firstTopic: 73, lastTopic: 77 },
      { number: 15, title: 'Advanced RAG and RAG Evaluation', firstTopic: 78, lastTopic: 84 },
      { number: 16, title: 'Evaluating Agents and Observability', firstTopic: 85, lastTopic: 94 },
      { number: 17, title: 'Customizing and Compressing Models', firstTopic: 95, lastTopic: 99 },
      { number: 18, title: 'Serving Models Fast', firstTopic: 100, lastTopic: 107 },
      { number: 19, title: 'Production Architecture and Cost', firstTopic: 108, lastTopic: 118 },
      { number: 20, title: 'Attacking and Hardening AI Systems', firstTopic: 119, lastTopic: 120 },
    ],
  },
]);

/** @param {string} id */
export function getLevel(id) {
  return LEVELS.find((l) => l.id === id) ?? null;
}

/** Total number of required topics across all modules. */
export function countTopics() {
  return LEVELS.flatMap((l) => l.modules).reduce((n, m) => n + (m.lastTopic - m.firstTopic + 1), 0);
}
