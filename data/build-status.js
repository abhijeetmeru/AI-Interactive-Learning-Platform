// Which milestone delivers each part of the app. Pages that are not built yet
// render an honest "Coming later" panel from this table instead of a
// placeholder. Update `CURRENT_MILESTONE` when a milestone is completed.

export const CURRENT_MILESTONE = 4;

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
});
