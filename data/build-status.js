// Which milestone delivers each part of the app. Pages that are not built yet
// render an honest "Coming later" panel from this table instead of a
// placeholder. Update `CURRENT_MILESTONE` when a milestone is completed.

export const CURRENT_MILESTONE = 5;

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
 * Empty since Milestone 8 built the Glossary and Revision Mode; keep the table
 * for any section a later plan adds.
 * @type {Record<string, { milestone: number, summary: string, items: string[] }>}
 */
export const PLANNED_SECTIONS = Object.freeze({});
