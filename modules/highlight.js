// Syntax highlighting with the vendored Prism. Prism's tokenizer output is
// turned into DOM nodes directly (no innerHTML). Until Prism has loaded,
// code shows as plain text and is upgraded in place once it arrives.

import { h } from './dom.js';

let prismPromise = null;

/** Load Prism once (classic script, sets window.Prism). */
export function loadPrism() {
  if (globalThis.Prism?.tokenize) return Promise.resolve(globalThis.Prism);
  if (!prismPromise) {
    globalThis.Prism = { manual: true }; // don't auto-highlight the page
    prismPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'assets/vendor/prism/prism.js';
      s.onload = () => resolve(globalThis.Prism);
      s.onerror = () => reject(new Error('Could not load the syntax highlighter'));
      document.head.append(s);
    });
  }
  return prismPromise;
}

function tokensToNodes(tokens) {
  return tokens.map((t) => {
    if (typeof t === 'string') return document.createTextNode(t);
    const aliases = [t.alias].flat().filter(Boolean);
    const content = Array.isArray(t.content) ? tokensToNodes(t.content) : typeof t.content === 'string' ? [document.createTextNode(t.content)] : tokensToNodes([t.content]);
    return h('span', { class: ['token', t.type, ...aliases] }, content);
  });
}

function fill(el, text, lang) {
  const Prism = globalThis.Prism;
  const grammar = Prism?.languages?.[lang];
  el.replaceChildren(...(grammar ? tokensToNodes(Prism.tokenize(text, grammar)) : [document.createTextNode(text)]));
}

/**
 * Highlighted code as a <span> (one line or a whole snippet).
 * @param {string} text
 * @param {string} [lang] Prism language id: javascript, typescript, python, json, bash, sql
 */
export function highlightLine(text, lang = 'javascript') {
  const el = h('span', { class: `language-${lang}` });
  fill(el, text, lang);
  if (!globalThis.Prism?.tokenize) loadPrism().then(() => fill(el, text, lang)).catch(() => {});
  return el;
}
