// Checks for the reference content added in Milestone 8 (comparisons,
// decision guides, cheat sheets, checklist, interview questions). The course
// rule is that every number stated gets a check against the engine; this
// content summarises lessons instead of measuring, so it may state no number
// at all, apart from names that contain digits. Pure, used by tests.

/**
 * Names and fixed terms that contain digits but state no measurement.
 * "95%" appears only in the definition of p95.
 */
export const NUMBER_WHITELIST = Object.freeze([
  /\bp(?:50|95|99)\b/gi,
  /\bA2A\b/g,
  /\bAgent2Agent\b/g,
  /\bBM25\b/g,
  /\bOWASP Top 10\b/g,
  /\bHTTP (?:400|401|429|529)\b/g,
  /\bint[48]\b/gi,
  /\b95%/g,
  /\bo200k\w*/g,
]);

/** Digits left in a text once whitelisted names are removed (empty = fine). */
export function strayNumbers(text) {
  let s = String(text);
  for (const re of NUMBER_WHITELIST) s = s.replace(re, ' ');
  // Ignore lesson links and route paths: ids may contain digits in future.
  s = s.replace(/\(#\/[^)]*\)/g, ' ');
  return s.match(/\d[\d,.]*/g) ?? [];
}

/** Fields that hold ids, not prose. */
export const ID_FIELDS = Object.freeze(['id', 'lesson', 'lessons', 'next', 'start', 'track', 'type', 'kind']);

/** Every prose string inside a value (objects and arrays walked; id fields and functions skipped). */
export function allStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) allStrings(v, out);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) if (!ID_FIELDS.includes(k)) allStrings(v, out);
  return out;
}

/** Lesson ids linked from inline markup: [label](#/lesson/id). */
export const lessonLinks = (text) => [...String(text).matchAll(/\]\(#\/lesson\/([a-z0-9-]+)\)/g)].map((m) => m[1]);

/** Terms referenced with [[term]] or [[term|shown]]. */
export const termRefs = (text) => [...String(text).matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1].trim());

/**
 * Problems with one comparison (empty = valid).
 * @param {any} c
 * @param {{ lessonExists?: (id: string) => boolean }} [o]
 */
export function validateComparison(c, { lessonExists = () => true } = {}) {
  const errors = [];
  const where = `comparison ${c?.id ?? '(no id)'}`;
  for (const f of ['id', 'title', 'summary', 'track', 'confusion']) if (typeof c?.[f] !== 'string' || !c[f].trim()) errors.push(`${where}: missing "${f}"`);
  const cols = c?.columns ?? [];
  if (!Array.isArray(cols) || cols.length < 2 || cols.length > 4) errors.push(`${where}: needs two to four columns`);
  for (const col of cols) {
    if (typeof col.name !== 'string' || !col.name.trim()) errors.push(`${where}: a column has no name`);
    if (!lessonExists(col.lesson)) errors.push(`${where}: column "${col.name}" links to missing lesson "${col.lesson}"`);
  }
  if (!Array.isArray(c?.rows) || c.rows.length < 3) errors.push(`${where}: needs at least three rows`);
  for (const r of c?.rows ?? []) {
    if (typeof r.aspect !== 'string' || !r.aspect.trim()) errors.push(`${where}: a row has no aspect`);
    if (!Array.isArray(r.cells) || r.cells.length !== cols.length) errors.push(`${where}: row "${r.aspect}" needs ${cols.length} cells`);
  }
  if (!Array.isArray(c?.chooseWhen) || c.chooseWhen.length !== cols.length) errors.push(`${where}: chooseWhen needs one entry per column`);
  return errors;
}
