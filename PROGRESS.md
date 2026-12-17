# Progress

_Last updated: 2026-12-17 (Milestone 2 complete)_

## Done
### Milestone 1: Foundation ✅
- Project structure (`engine/`, `modules/`, `visualizations/`, `playground/`, `exercises/`, `data/`, `scripts/`, `tests/`, `assets/`).
- App shell: top bar, left sidebar (all sections from the brief), right panel, skip link, route announcer for screen readers.
- Hash router (`modules/router.js`): back button and refresh work; 404 page; focus moves to the page heading on navigation.
- Pages: Dashboard (philosophy, levels, tracks, data-honesty labels, colour legend, milestone status), Level pages (modules and topic ranges), Track pages, honest "Coming later" pages for unbuilt sections.
- Themes: system / light / dark, saved, no flash on load.
- Responsive: sidebars become drawers (Escape, scrim, focus handling, `inert`).
- Storage core: one versioned key `ai-learn:v1`, migrations, recovery from corrupted or newer data, with notices.
- Reusable components: page header, sections, cards, track badge, data labels (Simulated / Precomputed / Illustrative), viz legend, coming-later panel, table of contents.
- Tests (`npm test`, 35 passing): router, storage core, curriculum structure (exactly 120 topics, 20 modules), nav ↔ routes ↔ pages, no DOM in `/engine`, no `innerHTML`, WCAG AA contrast in both themes.
- Checked in the browser: desktop and mobile, both themes, theme persists after reload, drawers, back navigation, 404, corrupted-storage notice, zero console errors.

### Milestone 2: Engine ✅
- **Trace format** (`engine/trace.js`) with validator; **shared Player** (`modules/player.js`): play/pause/step/reset/speed/scrub, keyboard (Space, ←, →, R), live-region step descriptions, code panel with the active line, reduced motion respected.
- **Algorithms** (all pure, all tested against hand-computed values): softmax/temperature/top-p/sampling, toy BPE (training + encoding), real tokenizer (o200k via vendored js-tiktoken), cosine similarity and vector maths, PCA, chunking (fixed/sentence/heading with overlap), BM25, in-memory vector store, Recall@k/Precision@k/MRR/nDCG, request cost.
- **Acme Cycles corpus** (`data/acme/corpus.js`): handbook, confidential salary bands, two product manuals, FAQ, security policy and support tickets (29 passages, with pages and access levels).
- **Precomputed embeddings** (`scripts/generate-embeddings.mjs` → `data/embeddings/acme-embeddings.js`, all-MiniLM-L6-v2, int8).
- **Mock LLM** (`engine/mock-llm/`): chat, streaming, tool calls, token usage, max_tokens truncation, context-window and validation errors, simulated latency; scenarios: weather tool, exchange rate (ReAct), name-a-fruit (sampling), grounded answer with citation, fallback.
- **Visual Playground** page with 4 visualizations: Tokenizer (real tokens + cost, BPE merges), Next-token sampling, Embedding space (PCA scatter + nearest neighbours), Chunking.
- **Code Playground** page: CodeMirror editor, 11 examples, sandboxed runner, console with expandable objects, error line highlighting, per-run metrics, saved code, inactivity watchdog.
- Tests: 115 passing (engine, traces, Mock LLM determinism/termination, embeddings quality, sandbox module graph, console serializer, every playground example).
- Checked in the browser: all 4 visualizations, all 11 examples, infinite-loop recovery, sandbox isolation (no DOM/storage/network/eval), mobile + dark mode, no console errors.

## In progress
- Nothing.

## Next: Milestone 3 (Curriculum skeleton + Embeddings exemplar) — REVIEW GATE
1. Lesson schema (`engine/lesson-schema.js` validator) and the curriculum data for all 120 topics + orientation (title, track, level, module, easy example, prerequisites, related lessons).
2. Learning Roadmap page and real Level/Track pages listing every topic with its easy example ("Coming later" until built).
3. Lesson renderer (sections A–L, right-panel TOC, key terms, related lessons, checked-against note) with embedded Player visualizations and playground.
4. Exemplar lesson: Embeddings (#17) — all sections, worked cosine example, embedding-space visualization, playground examples, ≥5 exercises, quiz.
5. Exercise engine (predict / calculate / build with checks, hints, solutions) and quiz component.
6. Tests: schema validation, all 120 topics present, worked numbers = engine, quiz answers single-correct, exercise solutions pass.
7. **Stop for review.**

## Blocked / waiting
- Nothing.
