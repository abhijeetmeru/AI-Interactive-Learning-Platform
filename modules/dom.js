// Tiny element builder. All UI is built with createElement/textContent, never
// innerHTML, so content from data files can't inject markup or scripts.

/**
 * h('a', { class: 'link', href: '#/', onClick: fn, attrs: { 'aria-label': 'x' } }, 'text', childNode)
 * - `class` accepts a string or an array (falsy entries are dropped)
 * - `on<Event>` props become event listeners
 * - `attrs` sets attributes verbatim; `dataset` sets data-* values
 * - other props are assigned as DOM properties
 * - children may be strings, numbers, Nodes, arrays, or null/false (skipped)
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') {
      el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
    } else if (key === 'attrs') {
      for (const [a, v] of Object.entries(value)) if (v != null && v !== false) el.setAttribute(a, v === true ? '' : String(v));
    } else if (key === 'dataset') {
      Object.assign(el.dataset, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      el[key] = value;
    }
  }
  append(el, children);
  return el;
}

/** Append children (same rules as `h`). */
export function append(parent, children) {
  for (const child of [children].flat(Infinity)) {
    if (child == null || child === false || child === true) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

/** Remove all children, then append new ones. */
export function replaceChildren(parent, ...children) {
  parent.replaceChildren();
  return append(parent, children);
}

/** Generate a stable id from text, e.g. "How it works" → "how-it-works". */
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
