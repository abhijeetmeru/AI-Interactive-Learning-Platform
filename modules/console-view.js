// Renders console messages captured in the sandbox (serialized by
// playground/worker-runtime.js#serialize) as an expandable, accessible list.

import { h } from './dom.js';
import { icon } from './icons.js';

const LEVEL_ICON = { warn: 'alert', error: 'alert', info: 'info' };

/** One-line preview of a serialized value. */
export function preview(v, depth = 0) {
  switch (v.t) {
    case 'string':
      return depth === 0 ? v.v : JSON.stringify(v.v.length > 40 ? v.v.slice(0, 40) + '…' : v.v);
    case 'number':
    case 'boolean':
    case 'bigint':
    case 'symbol':
    case 'date':
    case 'regexp':
      return v.v;
    case 'null':
      return 'null';
    case 'undefined':
      return 'undefined';
    case 'function':
      return `ƒ ${v.name}()`;
    case 'error':
      return `${v.name}: ${v.message}`;
    case 'circular':
      return '[Circular]';
    case 'truncated':
      return `[${v.kind}]`;
    case 'promise':
      return 'Promise';
    case 'array': {
      const shown = v.items.slice(0, depth === 0 ? 6 : 3).map((x) => preview(x, depth + 1));
      const more = v.len > shown.length ? ', …' : '';
      return `${v.kind === 'Array' ? '' : v.kind}${v.len > 6 || depth > 0 ? `(${v.len}) ` : ''}[${shown.join(', ')}${more}]`;
    }
    case 'map':
      return `Map(${v.size})`;
    case 'set':
      return `Set(${v.size})`;
    case 'object': {
      if (depth > 0) return v.ctor ? `${v.ctor} {…}` : '{…}';
      const shown = v.entries.slice(0, 4).map(([k, x]) => `${k}: ${preview(x, depth + 1)}`);
      return `${v.ctor ? v.ctor + ' ' : ''}{ ${shown.join(', ')}${v.size > 4 ? ', …' : ''} }`;
    }
    default:
      return String(v.v ?? '');
  }
}

function isExpandable(v) {
  return (v.t === 'array' && v.len > 0) || (v.t === 'object' && v.size > 0) || (v.t === 'map' && v.size > 0) || (v.t === 'set' && v.size > 0);
}

/** A serialized value as a DOM node (expandable for objects and arrays). */
export function valueNode(v, depth = 0) {
  if (!isExpandable(v)) return h('span', { class: `cv-val cv-${v.t}` }, preview(v, depth));
  const children = () => {
    let rows = [];
    if (v.t === 'array') rows = v.items.map((x, i) => [String(i), x]);
    else if (v.t === 'object') rows = v.entries;
    else if (v.t === 'set') rows = v.items.map((x, i) => [String(i), x]);
    else if (v.t === 'map') rows = v.entries.map(([k, x]) => [preview(k, 1), x]);
    const total = v.t === 'array' ? v.len : v.size;
    return h(
      'ul',
      { class: 'cv-children' },
      rows.map(([k, x]) => h('li', {}, h('span', { class: 'cv-key' }, `${k}: `), valueNode(x, depth + 1))),
      total > rows.length && h('li', { class: 'muted' }, `… ${total - rows.length} more`),
    );
  };
  const details = h('details', { class: 'cv-tree' }, h('summary', {}, preview(v, depth)));
  details.addEventListener(
    'toggle',
    () => {
      if (details.open && details.childElementCount === 1) details.append(children());
    },
    { once: false },
  );
  return details;
}

/** One console line. */
export function consoleLine(level, args) {
  return h(
    'li',
    { class: `cv-line cv-${level}` },
    LEVEL_ICON[level] && icon(LEVEL_ICON[level], { size: 14, label: level === 'info' ? 'Info' : level === 'warn' ? 'Warning' : 'Error' }),
    h(
      'span',
      { class: 'cv-args' },
      args.map((a, i) => [i > 0 ? ' ' : null, valueNode(a)]),
    ),
  );
}
