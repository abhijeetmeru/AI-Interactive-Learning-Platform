// Regenerates data/glossary.js from every built lesson's keyTerms.
//   node scripts/build-glossary.mjs
// Run it after adding or changing a lesson's key terms; tests/glossary.test.js
// fails while the committed file is out of date.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALL_ENTRIES } from '../data/curriculum.js';
import { isBuilt, loadLesson } from '../data/lessons/index.js';
import { buildGlossary, glossaryModuleSource } from '../engine/glossary.js';

/** Built lessons in curriculum order (orientation first). */
export async function loadAllLessons() {
  const out = [];
  for (const entry of ALL_ENTRIES) if (isBuilt(entry.id)) out.push(await loadLesson(entry.id));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const entries = buildGlossary(await loadAllLessons());
  const target = new URL('../data/glossary.js', import.meta.url);
  writeFileSync(target, glossaryModuleSource(entries));
  console.log(`Wrote ${entries.length} glossary entries to data/glossary.js`);
}
