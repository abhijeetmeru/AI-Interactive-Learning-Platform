// Glossary definitions as the `terms` map the lesson block renderer expects,
// so [[term]] in reference pages shows the same hover definition as lessons.

import { GLOSSARY } from '../../data/glossary.js';

let map = null;
/** @returns {Map<string, string>} lower-case term → first definition */
export function glossaryTerms() {
  map ??= new Map(GLOSSARY.map((e) => [e.key, e.definitions[0].definition]));
  return map;
}

/** Block-renderer context for reference content (no visualizations or playgrounds). */
export function referenceContext() {
  return { terms: glossaryTerms(), mountViz() {}, mountPlayground() {}, renderExercises: () => null, renderQuiz: () => null };
}
