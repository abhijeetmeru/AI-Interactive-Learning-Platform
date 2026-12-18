// A small JSON Schema validator covering the subset used for structured
// outputs: type (incl. arrays of types), properties, required,
// additionalProperties: false, items, enum, minimum/maximum, minLength,
// pattern, and format "email". Real validators (e.g. Ajv) support far more.

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {any} value
 * @param {object} schema
 * @param {string} [path]
 * @returns {string[]} errors (empty = valid)
 */
export function validateJson(value, schema, path = '$') {
  const errors = [];
  if (!schema || typeof schema !== 'object') return errors;
  if (schema.type) {
    const allowed = [schema.type].flat();
    const t = typeOf(value);
    const ok = allowed.includes(t) || (t === 'integer' && allowed.includes('number'));
    if (!ok) return [`${path}: expected ${allowed.join(' or ')}, got ${t}`];
  }
  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) errors.push(`${path}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: does not match pattern ${schema.pattern}`);
    if (schema.format === 'email' && !EMAIL.test(value)) errors.push(`${path}: is not a valid email address`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: less than ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: greater than ${schema.maximum}`);
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}: missing required property "${key}"`);
    for (const [key, v] of Object.entries(value)) {
      if (schema.properties?.[key]) errors.push(...validateJson(v, schema.properties[key], `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}: unexpected property "${key}"`);
    }
  }
  if (Array.isArray(value) && schema.items) value.forEach((item, i) => errors.push(...validateJson(item, schema.items, `${path}[${i}]`)));
  return errors;
}

/**
 * Parse a model's text output as JSON and validate it.
 * @returns {{ ok: boolean, value?: any, errors: string[] }}
 */
export function parseAndValidate(text, schema) {
  if (typeof text !== 'string') return { ok: false, errors: ['no text to parse'] };
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`not valid JSON: ${e.message}`] };
  }
  const errors = validateJson(value, schema);
  return { ok: errors.length === 0, value, errors };
}

/** A value of the right shape with empty defaults, used when nothing better is known. */
export function emptyFor(schema) {
  const t = [schema?.type].flat()[0];
  if ([schema?.type].flat().includes('null')) return null;
  if (schema?.enum) return schema.enum[0];
  if (t === 'object') return Object.fromEntries((schema.required ?? Object.keys(schema.properties ?? {})).map((k) => [k, emptyFor(schema.properties?.[k])]));
  if (t === 'array') return [];
  if (t === 'string') return '';
  if (t === 'number' || t === 'integer') return 0;
  if (t === 'boolean') return false;
  return null;
}
