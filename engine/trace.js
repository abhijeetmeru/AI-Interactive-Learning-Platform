// The trace format shared by every simulator and visualization.
//
// A simulator runs an algorithm and records an array of steps. The shared
// Player (modules/player.js) only moves an index through that array, and a
// stateless renderer draws one step. Keeping all logic in the simulator makes
// visualizations testable in Node and identical on every run.

/**
 * @typedef {object} Step
 * @property {any} state            The data at this step (tokens, vectors, scores, messages…). Must be JSON-like.
 * @property {Array<string|number>} highlights  Ids/indices of what changed or is being used now.
 * @property {number|null} codeLine Line in the displayed code this step corresponds to (1-based), or null.
 * @property {string} operation     Short label, e.g. "compute similarity".
 * @property {Record<string, number|string>} metrics Running numbers shown beside the visualization.
 * @property {string} explanation   Plain-language sentence: what happened and why.
 */

export const STEP_FIELDS = Object.freeze(['state', 'highlights', 'codeLine', 'operation', 'metrics', 'explanation']);

/**
 * Create a step, filling optional fields with defaults.
 * @param {Partial<Step> & { operation: string, explanation: string }} s
 * @returns {Step}
 */
export function makeStep({ state = {}, highlights = [], codeLine = null, operation, metrics = {}, explanation }) {
  return { state, highlights, codeLine, operation, metrics, explanation };
}

/**
 * Check that a trace is well formed. Returns a list of problems (empty = valid).
 * @param {unknown} trace
 * @returns {string[]}
 */
export function validateTrace(trace) {
  const errors = [];
  if (!Array.isArray(trace)) return ['trace must be an array'];
  if (trace.length === 0) errors.push('trace must have at least one step');
  trace.forEach((step, i) => {
    if (step === null || typeof step !== 'object') {
      errors.push(`step ${i}: must be an object`);
      return;
    }
    for (const f of STEP_FIELDS) if (!(f in step)) errors.push(`step ${i}: missing "${f}"`);
    if (!Array.isArray(step.highlights)) errors.push(`step ${i}: highlights must be an array`);
    if (step.codeLine !== null && !(Number.isInteger(step.codeLine) && step.codeLine > 0))
      errors.push(`step ${i}: codeLine must be a positive integer or null`);
    if (typeof step.operation !== 'string' || step.operation.trim() === '') errors.push(`step ${i}: operation must be a non-empty string`);
    if (typeof step.explanation !== 'string' || step.explanation.trim() === '')
      errors.push(`step ${i}: explanation must be a non-empty string`);
    if (step.metrics === null || typeof step.metrics !== 'object' || Array.isArray(step.metrics))
      errors.push(`step ${i}: metrics must be an object`);
  });
  return errors;
}

/** The last step of a trace. */
export function finalStep(trace) {
  return trace[trace.length - 1];
}
