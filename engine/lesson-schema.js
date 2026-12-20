// The lesson schema: every lesson is a plain JS object in data/lessons/,
// validated by `validateLesson` (used by tests) and drawn by the single
// lesson renderer (modules/lesson/).
//
// Text fields support a tiny inline markup (see modules/lesson/inline.js):
//   **bold**, `code`, [[term]] (key term), [label](#/route) links.

export const SECTIONS = Object.freeze([
  { key: 'easyExample', letter: 'A', title: 'Easy example' },
  { key: 'whatIsIt', letter: 'B', title: 'What is it?' },
  { key: 'whyNeeded', letter: 'C', title: 'Why do we need it?' },
  { key: 'predict', letter: 'D', title: 'Predict first' },
  { key: 'underTheHood', letter: 'E', title: 'How it works under the hood' },
  { key: 'visual', letter: 'F', title: 'Visual representation' },
  { key: 'code', letter: 'G', title: 'Code example' },
  { key: 'tradeoffs', letter: 'H', title: 'Trade-offs and when to use it' },
  { key: 'mistakes', letter: 'I', title: 'Common mistakes' },
  { key: 'practice', letter: 'J', title: 'Practice' },
  { key: 'knowledgeCheck', letter: 'K', title: 'Knowledge check' },
  { key: 'takeaways', letter: 'L', title: 'Key takeaways' },
]);

export const TRACK_IDS = Object.freeze(['llm', 'rag', 'agents', 'security', 'system-design', 'evals']);
export const LEVEL_IDS = Object.freeze(['beginner', 'intermediate', 'advanced']);
export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard']);
export const EXERCISE_TYPES = Object.freeze(['predict', 'calculate', 'build', 'fix-bug', 'design', 'attack-defend']);

/**
 * Block types and their required fields.
 *  p         { text }                         paragraph
 *  list      { items: string[], ordered? }
 *  callout   { kind: note|reality|warning|tip, title?, text }   ("reality" = "In reality…" simplification notes)
 *  math      { formula, explain? }             a formula shown on its own line
 *  worked    { title, steps: {text, value?}[], result, checkId? }   worked numeric example; checkId → lesson.checks
 *  flow      { steps: {label, detail?}[] }     boxes-and-arrows pipeline diagram
 *  table     { head: string[], rows: string[][], caption? }
 *  code      { code, lang?, caption?, notes?: {line, text}[], readOnly?: string }
 *  viz       { id, caption?, options? }        an interactive visualization from the registry (options passed to mount)
 *  playground{ examples: {id,title,description,code}[] }
 *  predict   { question, options: {text, correct?, explain}[], checkId? }
 *  vectors   { items: {label, vector: number[]}[], caption? }  small 2D arrow diagram
 *  exercises {}                                renders lesson.exercises
 *  quiz      {}                                renders lesson.quiz
 *  label     { kind: simulated|precomputed|illustrative }
 */
export const BLOCK_FIELDS = Object.freeze({
  p: ['text'],
  list: ['items'],
  callout: ['kind', 'text'],
  math: ['formula'],
  worked: ['title', 'steps', 'result'],
  flow: ['steps'],
  table: ['head', 'rows'],
  code: ['code'],
  viz: ['id'],
  playground: ['examples'],
  predict: ['question', 'options'],
  vectors: ['items'],
  exercises: [],
  quiz: [],
  label: ['kind'],
});

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

function validateBlock(block, where, errors, lesson) {
  if (!block || typeof block !== 'object') return errors.push(`${where}: block must be an object`);
  const fields = BLOCK_FIELDS[block.type];
  if (!fields) return errors.push(`${where}: unknown block type "${block.type}"`);
  for (const f of fields) if (block[f] === undefined) errors.push(`${where} (${block.type}): missing "${f}"`);
  if (block.type === 'predict' || block.type === 'quiz-question') {
    const correct = (block.options ?? []).filter((o) => o.correct).length;
    if (correct !== 1) errors.push(`${where} (predict): needs exactly one correct option, has ${correct}`);
    for (const o of block.options ?? []) if (!isNonEmptyString(o.explain)) errors.push(`${where} (predict): every option needs an explanation`);
  }
  if (block.type === 'callout' && !['note', 'reality', 'warning', 'tip'].includes(block.kind)) errors.push(`${where}: callout kind "${block.kind}" is not valid`);
  if (block.type === 'table' && Array.isArray(block.rows)) {
    for (const r of block.rows) if (r.length !== block.head.length) errors.push(`${where} (table): row length ${r.length} ≠ ${block.head.length} columns`);
  }
  if ((block.type === 'worked' || block.type === 'predict') && block.checkId && !(lesson.checks ?? []).some((c) => c.id === block.checkId)) {
    errors.push(`${where}: checkId "${block.checkId}" not found in lesson.checks`);
  }
}

function validateExercise(ex, i, errors) {
  const where = `exercises[${i}]${ex?.id ? ` (${ex.id})` : ''}`;
  if (!ex || typeof ex !== 'object') return errors.push(`${where}: must be an object`);
  for (const f of ['id', 'type', 'difficulty', 'title', 'task']) if (!isNonEmptyString(ex[f])) errors.push(`${where}: missing "${f}"`);
  if (!EXERCISE_TYPES.includes(ex.type)) errors.push(`${where}: unknown type "${ex.type}"`);
  if (!DIFFICULTIES.includes(ex.difficulty)) errors.push(`${where}: difficulty must be easy, medium or hard`);
  if (!Array.isArray(ex.hints) || ex.hints.length === 0) errors.push(`${where}: needs at least one hint`);
  if (!ex.solution || !isNonEmptyString(ex.solution.explanation)) errors.push(`${where}: needs a solution with an explanation`);
  if (!isNonEmptyString(ex.expected)) errors.push(`${where}: needs an "expected" result description`);
  if (ex.type === 'predict' || ex.type === 'design') {
    const correct = (ex.options ?? []).filter((o) => o.correct).length;
    if (correct !== 1) errors.push(`${where}: needs exactly one correct option, has ${correct}`);
    for (const o of ex.options ?? []) if (!isNonEmptyString(o.why)) errors.push(`${where}: every option needs a "why"`);
  }
  if (ex.type === 'calculate') {
    if (typeof ex.answer !== 'number' || !Number.isFinite(ex.answer)) errors.push(`${where}: calculate needs a numeric "answer"`);
    if (typeof ex.tolerance !== 'number' || ex.tolerance < 0) errors.push(`${where}: calculate needs a "tolerance" ≥ 0`);
    if (typeof ex.verify !== 'function') errors.push(`${where}: calculate needs verify() computing the answer with the engine`);
  }
  if (ex.type === 'build' || ex.type === 'fix-bug') {
    if (!isNonEmptyString(ex.starter)) errors.push(`${where}: needs "starter" code`);
    if (!isNonEmptyString(ex.checkCode)) errors.push(`${where}: needs "checkCode"`);
    if (!isNonEmptyString(ex.solution?.code)) errors.push(`${where}: needs solution.code`);
  }
}

/** Problems with one exercise object (empty = valid). Used for lesson exercises and project checkpoints. */
export function validateExerciseObject(ex) {
  const errors = [];
  validateExercise(ex, 0, errors);
  return errors;
}

/**
 * @param {object} lesson
 * @param {{ id: string, topic: number, track: string, level: string, module: number, tool?: boolean } | null} entry curriculum entry
 * @returns {string[]} problems (empty = valid)
 */
export function validateLesson(lesson, entry) {
  const errors = [];
  if (!lesson || typeof lesson !== 'object') return ['lesson must be an object'];
  for (const f of ['id', 'title', 'track', 'level', 'summary']) if (!isNonEmptyString(lesson[f])) errors.push(`missing "${f}"`);
  if (!Number.isInteger(lesson.topic) || lesson.topic < 0 || lesson.topic > 120) errors.push('topic must be an integer 0–120');
  if (!TRACK_IDS.includes(lesson.track)) errors.push(`unknown track "${lesson.track}"`);
  if (!LEVEL_IDS.includes(lesson.level)) errors.push(`unknown level "${lesson.level}"`);
  if (entry) {
    for (const f of ['id', 'topic', 'track', 'level', 'module']) if (lesson[f] !== entry[f]) errors.push(`"${f}" (${lesson[f]}) does not match the curriculum (${entry[f]})`);
    if (entry.tool) {
      const c = lesson.checked;
      if (!Array.isArray(c) || c.length === 0) errors.push('tool lesson needs "checked": [{ subject, version, date, source }]');
    }
  } else errors.push('lesson is not in the curriculum');
  for (const c of lesson.checked ?? []) {
    for (const f of ['subject', 'version', 'date', 'source']) if (!isNonEmptyString(c[f])) errors.push(`checked entry missing "${f}"`);
    if (c.date && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) errors.push(`checked date "${c.date}" must be YYYY-MM-DD`);
  }
  for (const f of ['objectives', 'prerequisites', 'related', 'keyTerms', 'exercises', 'quiz']) if (!Array.isArray(lesson[f])) errors.push(`"${f}" must be an array`);
  if ((lesson.objectives ?? []).length === 0) errors.push('needs at least one learning objective');
  for (const t of lesson.keyTerms ?? []) if (!isNonEmptyString(t.term) || !isNonEmptyString(t.definition)) errors.push('every key term needs term + definition');

  if (!lesson.sections || typeof lesson.sections !== 'object') errors.push('missing "sections"');
  else {
    for (const s of SECTIONS) {
      const blocks = lesson.sections[s.key];
      if (!Array.isArray(blocks) || blocks.length === 0) errors.push(`section ${s.letter} (${s.key}) must have at least one block`);
      else blocks.forEach((b, i) => validateBlock(b, `section ${s.letter}[${i}]`, errors, lesson));
    }
    const extra = Object.keys(lesson.sections).filter((k) => !SECTIONS.some((s) => s.key === k));
    if (extra.length) errors.push(`unknown sections: ${extra.join(', ')}`);
    const has = (key, type) => (lesson.sections[key] ?? []).some((b) => b.type === type);
    if (!has('practice', 'exercises')) errors.push('section J must contain an "exercises" block');
    if (!has('knowledgeCheck', 'quiz')) errors.push('section K must contain a "quiz" block');
    if (!has('predict', 'predict')) errors.push('section D must contain a "predict" block');
  }

  (lesson.exercises ?? []).forEach((ex, i) => validateExercise(ex, i, errors));
  const ids = (lesson.exercises ?? []).map((e) => e.id);
  if (new Set(ids).size !== ids.length) errors.push('exercise ids must be unique');
  for (const d of DIFFICULTIES) if (!(lesson.exercises ?? []).some((e) => e.difficulty === d)) errors.push(`needs at least one ${d} exercise`);

  const quiz = lesson.quiz ?? [];
  if (quiz.length < 3 || quiz.length > 5) errors.push(`quiz needs 3–5 questions, has ${quiz.length}`);
  quiz.forEach((q, i) => {
    if (!isNonEmptyString(q.question)) errors.push(`quiz[${i}]: missing question`);
    const correct = (q.options ?? []).filter((o) => o.correct).length;
    if (correct !== 1) errors.push(`quiz[${i}]: needs exactly one correct option, has ${correct}`);
    for (const o of q.options ?? []) if (!isNonEmptyString(o.explain)) errors.push(`quiz[${i}]: every option needs an explanation`);
  });

  for (const c of lesson.checks ?? []) {
    if (!isNonEmptyString(c.id) || typeof c.compute !== 'function' || c.expected === undefined) errors.push('every check needs id, compute() and expected');
  }
  if (!Array.isArray(lesson.takeaways ?? lesson.sections?.takeaways)) errors.push('missing takeaways');
  return errors;
}
