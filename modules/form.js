// Small form helpers with built-in labels and validation messages.

import { h } from './dom.js';

let uid = 0;
export const nextId = (prefix = 'f') => `${prefix}-${++uid}`;

/**
 * Labelled control. Returns { element, input, setError(msg|null) }.
 * @param {string} label
 * @param {HTMLElement} input
 * @param {{ hint?: string, inline?: boolean }} [opts]
 */
export function field(label, input, { hint, inline = false } = {}) {
  const id = input.id || nextId('in');
  input.id = id;
  const errorId = `${id}-err`;
  const hintId = hint ? `${id}-hint` : null;
  const error = h('p', { class: 'field-error', id: errorId, attrs: { role: 'alert' }, hidden: true });
  if (hintId) input.setAttribute('aria-describedby', hintId);
  const element = h(
    'div',
    { class: ['field', inline && 'field-inline'] },
    h('label', { class: 'field-label', htmlFor: id }, label),
    input,
    hint && h('p', { class: 'field-hint', id: hintId }, hint),
    error,
  );
  return {
    element,
    input,
    setError(msg) {
      error.hidden = !msg;
      error.textContent = msg ?? '';
      if (msg) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', [hintId, errorId].filter(Boolean).join(' '));
      } else {
        input.removeAttribute('aria-invalid');
        if (hintId) input.setAttribute('aria-describedby', hintId);
        else input.removeAttribute('aria-describedby');
      }
    },
  };
}

/** Range slider with its current value shown beside it. */
export function slider(label, { min, max, step, value, format = String }) {
  const output = h('output', { class: 'slider-value' }, format(value));
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  input.addEventListener('input', () => {
    output.textContent = format(Number(input.value));
    input.setAttribute('aria-valuetext', format(Number(input.value)));
  });
  input.setAttribute('aria-valuetext', format(value));
  const f = field(label, input);
  f.element.querySelector('.field-label').append(' ', output);
  return f;
}

/**
 * Parse a whole-number input. Returns { value } or { error }.
 * @param {string} raw
 * @param {{ min: number, max: number, name: string }} rule
 */
export function parseIntIn(raw, { min, max, name }) {
  const t = String(raw).trim();
  if (!/^-?\d+$/.test(t)) return { error: `${name} must be a whole number.` };
  const v = Number(t);
  if (v < min || v > max) return { error: `${name} must be between ${min} and ${max}.` };
  return { value: v };
}

/** Debounce a function. */
export function debounce(fn, ms = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
