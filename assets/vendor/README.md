# Vendored libraries

Loaded from here at runtime; never from a CDN. Do not edit except where noted.

| Library | Version | Licence | Files | Notes |
|---|---|---|---|---|
| js-tiktoken | 1.0.21 | MIT | `js-tiktoken/tiktoken-core.js`, `o200k_base.js` | `tiktoken-core.js` is `dist/chunk-VL2OQCWN.js` with one edit: `import base64 from 'base64-js'` → `import * as base64 from './base64.js'` (our own 30-line decoder) so it runs unbundled. |
| CodeMirror | 5.65.21 | MIT | `codemirror5/` | `lib/codemirror.js`, `codemirror.css`, `mode/javascript`, `addon/edit/matchbrackets`, `closebrackets`. Classic scripts (global `CodeMirror`). |
| Prism | 1.30.0 | MIT | `prism/prism.js` | Concatenation of `prism-core` + `clike`, `javascript`, `typescript`, `python`, `json`, `bash`, `sql` minified components. Theme colours are ours (styles.css). |
