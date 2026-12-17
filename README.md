# AI Engineering — Interactive Learning Platform

An offline, interactive course that teaches practical AI engineering — how LLMs work, RAG, agents, evaluation, security and production system design — from zero to advanced, through visualizations, a sandboxed code playground and exercises.

> **Status:** Milestone 1 (Foundation) of 8 is complete. See [PROGRESS.md](PROGRESS.md).

## Run locally
ES modules don't load over `file://`, so use any static server from the project root:

```bash
python3 -m http.server 8000
```

Then open <http://127.0.0.1:8000>. (`npx serve .` also works.)

## Run the tests
Node 20+ (the built-in test runner, no dependencies):

```bash
npm test
```

## Folder structure
```
index.html, styles.css, app.js   App shell, design tokens, entry point
modules/        UI: router, sidebar, theme, storage wrapper, components, pages/
engine/         Pure logic, no DOM (algorithms, simulators, Mock LLM, storage core)
visualizations/ Renderers that draw one trace step
playground/     Sandboxed code runner
exercises/      Exercise definitions and checkers
data/           Curriculum, tracks, navigation, build status (later: lessons, datasets)
scripts/        Offline generators (e.g. precomputed embeddings)
tests/          node --test suite
assets/         Icons and vendored libraries
```

Project rules for contributors (and for Claude) are in [CLAUDE.md](CLAUDE.md); decisions and their reasons are in [DECISIONS.md](DECISIONS.md).

## Implemented so far
- Dashboard, level and track pages, responsive sidebar and right panel, hash routing, light/dark/system theme, versioned local storage with recovery, accessibility basics, automated tests including colour-contrast checks.

## Pending
Milestones 2–8: engine and playground, curriculum and lessons, progress tracking, projects, glossary, comparisons, decision guides, revision mode, optional Live mode.

## Known limitations
- No lessons yet; unbuilt sections are clearly marked "Coming later".
