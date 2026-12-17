// Which milestone delivers each part of the app. Pages that are not built yet
// render an honest "Coming later" panel from this table instead of a
// placeholder. Update `CURRENT_MILESTONE` when a milestone is completed.

export const CURRENT_MILESTONE = 1;

export const MILESTONES = Object.freeze([
  { number: 1, title: 'Foundation' },
  { number: 2, title: 'Engine: trace player, Mock LLM, tokenizer, sampling, embeddings, playground' },
  { number: 3, title: 'Curriculum roadmap and the Embeddings exemplar lesson' },
  { number: 4, title: 'Beginner level (Modules 1–6) and the Prompt Workbench project' },
  { number: 5, title: 'Progress tracking' },
  { number: 6, title: 'Intermediate level (Modules 7–12) and the "Ask Acme" project' },
  { number: 7, title: 'Advanced level (Modules 13–20) and the capstone' },
  { number: 8, title: 'Polish: glossary, comparisons, decision guides, revision mode, Live mode' },
]);

/**
 * What each not-yet-built section will contain, keyed by route name.
 * @type {Record<string, { milestone: number, summary: string, items: string[] }>}
 */
export const PLANNED_SECTIONS = Object.freeze({
  roadmap: {
    milestone: 3,
    summary: 'The full 20-module learning path with all 120 topics and the easy example for each.',
    items: ['Every module and topic in order', 'Easy example shown for each topic', 'Prerequisites between lessons'],
  },
  'visual-playground': {
    milestone: 2,
    summary: 'Every interactive visualization in one place, driven by the shared step-by-step Player.',
    items: ['Tokenizer with BPE merges', 'Next-token sampling with temperature and top-p', 'Embedding space and cosine similarity', 'Chunking strategies side by side'],
  },
  'code-playground': {
    milestone: 2,
    summary: 'A sandboxed JavaScript editor with a built-in `ai` helper library and a deterministic Mock LLM.',
    items: ['Run, Reset and Format', 'Console output with objects and errors', 'Mock LLM chat, streaming and tool calls', 'Infinite-loop protection'],
  },
  practice: {
    milestone: 4,
    summary: 'Predict, Calculate, Build, Fix-the-bug, Design and Attack & defend exercises with automatic checking.',
    items: ['Easy, Medium and Hard levels', 'Progressive hints', 'Solutions on request'],
  },
  quizzes: {
    milestone: 4,
    summary: 'A knowledge check for every lesson, with explanations for each answer.',
    items: ['3–5 questions per lesson', 'Scores saved locally'],
  },
  projects: {
    milestone: 4,
    summary: 'One project per level, broken into checkpoints with tests.',
    items: ['Beginner: Prompt Workbench (Milestone 4)', 'Intermediate: "Ask Acme" RAG assistant (Milestone 6)', 'Advanced: Acme support agent capstone (Milestone 7)'],
  },
  glossary: {
    milestone: 8,
    summary: 'Every term in the course with its easy example, a one-line definition and a link to its lesson.',
    items: ['Search and filter by track', 'Hover definitions inside lessons'],
  },
  bookmarks: {
    milestone: 5,
    summary: 'Lessons you bookmark, ready to revisit.',
    items: ['Bookmark from any lesson', 'Saved in your browser only'],
  },
  progress: {
    milestone: 5,
    summary: 'Your completion by level, module and track, a skills map, and your learning streak.',
    items: ['Skills map across the six tracks', 'Export, import and reset progress'],
  },
  revision: {
    milestone: 8,
    summary: 'Fast review: definitions with easy examples, metric formulas, cheat sheets and interview questions.',
    items: ['Security checklist', 'Architecture cheat sheets', 'Common AI engineering interview questions'],
  },
  level: {
    milestone: 3,
    summary: 'Lessons for this level appear in the roadmap in Milestone 3 and become interactive as each level is built.',
    items: [],
  },
  track: {
    milestone: 3,
    summary: 'Lessons tagged with this track appear here from Milestone 3, alongside your progress on the track.',
    items: [],
  },
});
