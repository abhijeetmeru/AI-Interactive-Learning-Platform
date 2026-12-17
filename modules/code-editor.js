// Code editor built on the vendored CodeMirror 5 (classic scripts, global
// `CodeMirror`). Line numbers, Tab indentation, bracket matching, syntax
// highlighting. Esc moves focus out of the editor (Tab is used for indenting).

let cmPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(s);
  });
}

export function loadCodeMirror() {
  if (globalThis.CodeMirror) return Promise.resolve(globalThis.CodeMirror);
  cmPromise ??= (async () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'assets/vendor/codemirror5/codemirror.css';
    document.head.prepend(link); // before styles.css so our theme overrides it
    await loadScript('assets/vendor/codemirror5/codemirror.js');
    await Promise.all([
      loadScript('assets/vendor/codemirror5/mode/javascript.js'),
      loadScript('assets/vendor/codemirror5/addon/matchbrackets.js'),
      loadScript('assets/vendor/codemirror5/addon/closebrackets.js'),
    ]);
    return globalThis.CodeMirror;
  })();
  return cmPromise;
}

/**
 * @param {HTMLElement} host
 * @param {{ value: string, label?: string, onChange?: (v: string) => void, onRun?: () => void, onEscape?: () => void }} opts
 */
export async function createEditor(host, { value, label = 'Code editor', onChange, onRun, onEscape }) {
  const CodeMirror = await loadCodeMirror();
  const cm = CodeMirror(host, {
    value,
    mode: 'javascript',
    lineNumbers: true,
    tabSize: 2,
    indentUnit: 2,
    matchBrackets: true,
    autoCloseBrackets: true,
    inputStyle: 'contenteditable', // better with screen readers than the hidden textarea
    viewportMargin: Infinity,
    extraKeys: {
      Tab: (ed) => (ed.somethingSelected() ? ed.indentSelection('add') : ed.replaceSelection('  ', 'end')),
      'Shift-Tab': (ed) => ed.indentSelection('subtract'),
      'Cmd-Enter': () => onRun?.(),
      'Ctrl-Enter': () => onRun?.(),
      Esc: () => onEscape?.(),
    },
  });
  const input = cm.getInputField();
  input.setAttribute('aria-label', `${label}. Press Escape to leave the editor; Ctrl or Cmd + Enter runs the code.`);
  input.setAttribute('aria-multiline', 'true');
  cm.on('change', () => onChange?.(cm.getValue()));

  return {
    getValue: () => cm.getValue(),
    setValue: (v) => cm.setValue(v),
    focus: () => cm.focus(),
    refresh: () => cm.refresh(),
    /** Re-indent every line and trim trailing spaces (a light "format", not a full formatter). */
    format() {
      cm.operation(() => {
        for (let i = 0; i < cm.lineCount(); i++) {
          const line = cm.getLine(i);
          const trimmed = line.replace(/\s+$/, '');
          if (trimmed !== line) cm.replaceRange(trimmed, { line: i, ch: 0 }, { line: i, ch: line.length });
          cm.indentLine(i, 'smart');
        }
      });
    },
    /** Mark a line (1-based) as the location of an error. */
    markErrorLine(line) {
      cm.eachLine((l) => cm.removeLineClass(l, 'background', 'cm-error-line'));
      if (line && line <= cm.lineCount()) {
        cm.addLineClass(line - 1, 'background', 'cm-error-line');
        cm.scrollIntoView({ line: line - 1, ch: 0 }, 60);
      }
    },
  };
}
