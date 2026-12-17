# Decisions

Decisions made during the build, each with a one-line reason. Newest at the bottom of each section.

## Agreed with the user (2026-12-17)
- **Project location**: `/Users/abhijeetmeru/Projects/AI`, pushed to `github.com/abhijeetmeru/AI-Interactive-Learning-Platform` (branch `main`). The user chose it.
- **Precomputed embeddings**: generate once with a small open model (`all-MiniLM-L6-v2`, Apache-2.0, via `@huggingface/transformers` in Node) in Milestone 2; commit only the JSON output. The user approved it; the download costs disk/network, not context.
- **Vendored libraries**: CodeMirror 5 (editor), Prism (read-only highlighting), js-tiktoken with `o200k_base` (one real tokenizer), all MIT, added in Milestone 2. The user approved them; CodeMirror 6 needs a bundler.
- **Live mode**: build it in Milestone 8, off by default, key kept in memory only, providers limited to those that officially allow browser calls (to be re-verified then). The user approved it.
- **Pacing**: after the Milestone 3 review, the Embeddings lesson is the template and modules continue without stopping, with a status update after each. The user approved it.

## Made on the user's behalf
- **Git identity**: repo-local `abhijeetmeru <abhijeetmeru@users.noreply.github.com>`. No global identity was set, and a noreply address keeps the private email out of public commits.
- **Hash routing** (`#/track/rag`): works on any static server; back and refresh work without server rewrites.
- **Skip link is a `<button>`**, and the table of contents uses buttons: `href="#main"` or `#section` would be parsed as routes by the hash router.
- **All DOM built with `createElement` (`h()` helper), never `innerHTML`**: lesson data can't inject markup; enforced by a test.
- **Pages load lazily** through `modules/pages/index.js`: the first load stays small as 120 lessons are added.
- **System font stacks**: no font files to vendor, instant render, works offline.
- **Hand-drawn SVG icons** in `modules/icons.js`: no icon-library dependency or licence to track.
- **Theme modes `system → light → dark`** cycled by one button; default `system`; an inline head script applies it before paint to avoid a flash.
- **Track colours** violet (LLM), sky (RAG), emerald (Agents), red (Security), amber (System Design), pink (Evals), with separate light and dark values: distinct hues, each AA on every surface (tested).
- **Visualization state colours always come with a symbol** (● ✓ – ! ⊘) and "blocked" also with stripes, so they never rely on colour alone.
- **Contrast is tested automatically** (`tests/contrast.test.js` parses `styles.css`): it already caught one failing colour (Illustrative label), now fixed.
- **Storage**: corrupted data is kept under `ai-learn:v1:corrupted-backup` and the learner is told; data from a newer app version is never overwritten (read-only mode).
- **Breakpoints**: right panel becomes a drawer below 1200px, left sidebar below 900px: three columns need about 1200px to keep the content readable.
- **`page-header` is a `<div>`**, not `<header>`: inside `<main>` it would create a second "banner" landmark.
- **Level and track pages are real pages now** (modules and topic ranges, track description) with an honest "Coming later" panel for lessons, rather than empty placeholders.
- **Local preview uses `http://127.0.0.1:8000`**: on this Mac, `localhost` resolved to IPv6, where `python3 -m http.server` doesn't listen.
- **`package.json` has no dependencies**: it only sets `"type": "module"` (so Node treats `.js` as ESM for tests) and `npm test` / `npm start` shortcuts.
