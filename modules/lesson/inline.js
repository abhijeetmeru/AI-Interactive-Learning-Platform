// Tiny inline markup for lesson text, parsed into nodes and rendered with
// createElement (never innerHTML):
//   **bold** (may contain other markup)   *italic*   `code`
//   [[term]] or [[term|shown text]]   [label](#/route or https://…)
// Anything else is plain text. Unsafe link targets are rendered as text.

const TOKEN = /\*\*(.+?)\*\*|`([^`]+)`|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)\s]+)\)|(?<![*\w])\*(?!\s)([^*]+?)\*(?![*\w])/g;

/**
 * @param {string} text
 * @returns {({t:'text',v:string}|{t:'b',children:any[]}|{t:'i',v:string}|{t:'code',v:string}|{t:'term',term:string,v:string}|{t:'link',v:string,href:string})[]}
 */
export function parseInline(text) {
  const out = [];
  let last = 0;
  for (const m of String(text).matchAll(TOKEN)) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'b', children: parseInline(m[1]) });
    else if (m[7] !== undefined) out.push({ t: 'i', v: m[7] });
    else if (m[2] !== undefined) out.push({ t: 'code', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'term', term: m[3].trim(), v: (m[4] ?? m[3]).trim() });
    else if (isSafeHref(m[6])) out.push({ t: 'link', v: m[5], href: m[6] });
    else out.push({ t: 'text', v: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

/** Only in-app routes and https links are allowed. */
export function isSafeHref(href) {
  return /^#\//.test(href) || /^https:\/\/[^\s]+$/.test(href);
}

/** Lesson id from an in-app lesson link, e.g. "#/lesson/bm25" → "bm25". */
export function lessonIdFromHref(href) {
  return href.match(/^#\/lesson\/([a-z0-9-]+)/)?.[1] ?? null;
}
