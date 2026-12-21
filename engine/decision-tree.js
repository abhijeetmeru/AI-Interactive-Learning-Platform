// Decision guides: small trees of questions that end in a recommendation.
// Pure: validation, walking a list of answers, and listing every path (so
// tests can check that every route through a guide ends in a real result).
//
// Guide = { id, title, summary, track, start, nodes: { [id]: Node } }
// Node  = { type: 'question', text, help?, options: { label, detail?, next }[] }
//       | { type: 'result', title, text, why: string[], watch?: string[], lessons: string[] }

/**
 * Problems with a guide (empty = valid).
 * @param {any} guide
 * @param {{ lessonExists?: (id: string) => boolean }} [o]
 * @returns {string[]}
 */
export function validateGuide(guide, { lessonExists = () => true } = {}) {
  const errors = [];
  const where = `guide ${guide?.id ?? '(no id)'}`;
  for (const f of ['id', 'title', 'summary', 'track', 'start']) if (typeof guide?.[f] !== 'string' || !guide[f].trim()) errors.push(`${where}: missing "${f}"`);
  const nodes = guide?.nodes;
  if (!nodes || typeof nodes !== 'object') return [...errors, `${where}: missing "nodes"`];
  if (!nodes[guide.start]) errors.push(`${where}: start node "${guide.start}" does not exist`);
  for (const [id, n] of Object.entries(nodes)) {
    const at = `${where}, node ${id}`;
    if (n.type === 'question') {
      if (typeof n.text !== 'string' || !n.text.trim()) errors.push(`${at}: question needs text`);
      if (!Array.isArray(n.options) || n.options.length < 2) errors.push(`${at}: a question needs at least two options`);
      for (const o of n.options ?? []) {
        if (typeof o.label !== 'string' || !o.label.trim()) errors.push(`${at}: every option needs a label`);
        if (!nodes[o.next]) errors.push(`${at}: option "${o.label}" leads to missing node "${o.next}"`);
      }
      const labels = (n.options ?? []).map((o) => o.label);
      if (new Set(labels).size !== labels.length) errors.push(`${at}: option labels must differ`);
    } else if (n.type === 'result') {
      for (const f of ['title', 'text']) if (typeof n[f] !== 'string' || !n[f].trim()) errors.push(`${at}: result needs "${f}"`);
      if (!Array.isArray(n.why) || n.why.length === 0) errors.push(`${at}: result needs at least one reason in "why"`);
      if (!Array.isArray(n.lessons) || n.lessons.length === 0) errors.push(`${at}: result needs at least one lesson`);
      for (const l of n.lessons ?? []) if (!lessonExists(l)) errors.push(`${at}: lesson "${l}" does not exist`);
    } else errors.push(`${at}: type must be "question" or "result"`);
  }
  if (errors.length) return errors;

  // Every node reachable, no cycles (a guide must always end).
  const seen = new Set();
  const onPath = new Set();
  const visit = (id) => {
    if (onPath.has(id)) {
      errors.push(`${where}: cycle through node "${id}"`);
      return;
    }
    if (seen.has(id)) return;
    seen.add(id);
    onPath.add(id);
    for (const o of nodes[id].options ?? []) visit(o.next);
    onPath.delete(id);
  };
  visit(guide.start);
  for (const id of Object.keys(nodes)) if (!seen.has(id)) errors.push(`${where}: node "${id}" cannot be reached from the start`);
  return errors;
}

/**
 * Follow a list of answers (option indexes) from the start.
 * Answers beyond a result, or out of range, are ignored from that point on.
 * @returns {{ steps: { id: string, node: any, choice: number }[], id: string, node: any, done: boolean }}
 */
export function walkGuide(guide, answers = []) {
  const steps = [];
  let id = guide.start;
  for (const a of answers) {
    const node = guide.nodes[id];
    if (node.type !== 'question' || !Number.isInteger(a) || a < 0 || a >= node.options.length) break;
    steps.push({ id, node, choice: a });
    id = node.options[a].next;
  }
  const node = guide.nodes[id];
  return { steps, id, node, done: node.type === 'result' };
}

/**
 * Every complete path through a (valid) guide.
 * @returns {{ answers: number[], result: string }[]}
 */
export function allPaths(guide) {
  const out = [];
  const go = (id, answers) => {
    const node = guide.nodes[id];
    if (node.type === 'result') return void out.push({ answers, result: id });
    node.options.forEach((o, i) => go(o.next, [...answers, i]));
  };
  go(guide.start, []);
  return out;
}

/** Answers ⇄ a compact string for the URL, e.g. [0, 2, 1] ⇄ "0.2.1". */
export const encodeAnswers = (answers) => answers.join('.');
export function decodeAnswers(text) {
  if (!text) return [];
  return String(text)
    .split('.')
    .map((s) => (/^\d{1,2}$/.test(s) ? Number(s) : NaN))
    .filter((n) => Number.isInteger(n));
}
