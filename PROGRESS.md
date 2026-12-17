# Progress

_Last updated: 2026-12-17_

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

## In progress
- Nothing.

## Next: Milestone 2 (Engine)
1. Trace format and validator (`engine/trace.js`) plus the shared Player (`modules/player.js`) with keyboard controls and reduced motion.
2. Mock LLM (`engine/mock-llm/`): chat, streaming, tool calls, token counts, simulated latency, scenario files; determinism tests.
3. Tokenizer: toy BPE trainer/encoder with merge traces; vendor js-tiktoken (`o200k_base`) for real counts.
4. Sampling: softmax, temperature, top-p, seeded RNG, with traces.
5. Acme Cycles mini-corpus (first documents) plus the embeddings script (`scripts/generate-embeddings.mjs`, all-MiniLM-L6-v2) with committed JSON; cosine similarity; 2D projection (PCA).
6. Chunking: fixed-size, sentence and heading strategies with overlap.
7. Visual Playground page with the first renderers (tokenizer, sampling, embedding space, chunking).
8. Code Playground: vendor CodeMirror 5 and Prism; sandboxed iframe runner, console capture, timeout and recreation; `ai` helper library.

## Blocked / waiting
- Nothing.
