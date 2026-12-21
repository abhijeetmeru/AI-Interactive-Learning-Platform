# AI Engineering — Interactive Learning Platform

An offline, interactive course that teaches practical AI engineering — how LLMs work, RAG, agents, evaluation, security and production system design — from zero to advanced, through visualizations, a sandboxed code playground and exercises.

> **Status:** All 8 milestones complete. All 120 topics have lessons (Modules 1–20), all three projects are built, and Milestone 8 added the glossary, comparisons, decision guides, Revision Mode and an optional Live mode. Milestones 6, 7 and 8 were closed on 2026-12-21 after the user checked most modules in a real browser and found them good. See [PROGRESS.md](PROGRESS.md).

## Run locally
ES modules don't load over `file://`, so serve the project root:

```bash
python3 scripts/serve.py
```

Then open <http://localhost:8000>. `scripts/serve.py` is a plain static server that adds `Cache-Control: no-cache` (so you never get stale modules after updating) and listens on both IPv4 and IPv6. `python3 -m http.server 8000` or `npx serve .` also work.

## Run the tests
Node 20+ (built-in test runner, no dependencies):

```bash
npm test
```

## Regenerate the precomputed embeddings
Only needed if you change `data/acme/corpus.js` or `data/embeddings/items.js` (a test tells you when).

```bash
mkdir -p scripts/.cache && cd scripts/.cache && npm init -y && npm install @huggingface/transformers && cd ../..
```

```bash
node scripts/generate-embeddings.mjs
```

The first run downloads the `all-MiniLM-L6-v2` model (~90 MB) into `scripts/.cache` (git-ignored).

## Regenerate the glossary
`data/glossary.js` is built from every lesson's `keyTerms`. After adding or changing key terms (a test tells you when):

```bash
node scripts/build-glossary.mjs
```

## Folder structure
```
index.html, styles.css, app.js   App shell, design tokens, entry point
modules/        UI: router, sidebar, theme, storage, components, Player, editor, console, pages/, viz/
engine/         Pure logic, no DOM: sampling, tokenizers, vectors, PCA, chunking, BM25, metrics, Mock LLM, traces
visualizations/ Stateless renderers that draw one trace step
playground/     Sandbox (iframe + worker), the `ai` helper library, examples
data/           Curriculum, tracks, Acme Cycles corpus, precomputed embeddings
scripts/        Dev server, embedding generator
tests/          node --test suite
assets/vendor/  Vendored libraries (see assets/vendor/README.md)
```

Project rules are in [CLAUDE.md](CLAUDE.md); decisions and their reasons in [DECISIONS.md](DECISIONS.md).

## Implemented so far
- Dashboard, level and track pages, responsive layout, light/dark theme, versioned local storage.
- **Visual Playground**: tokenizer (real o200k tokens, cost estimate, BPE training step by step), next-token sampling (temperature, top-p, seeds), embedding space (nearest neighbours in a 2D PCA view), chunking (fixed / sentence / heading, overlap).
- **Learning Roadmap** with all 120 topics and their easy examples; level and track pages.
- **Lessons**: all 120 topics plus an orientation, each with sections A–L, visualizations, playground examples, exercises and a quiz; Practice, Quizzes, Progress and Bookmarks pages; three projects (Prompt Workbench, Ask Acme, Acme support agent).
- **Code Playground**: sandboxed JavaScript with a deterministic Mock LLM (chat, streaming, tool calls), real tokenizer, embeddings, BM25, vector store, chunking, metrics and cost helpers; 11 runnable examples.
- **Glossary** of every key term in the course, **Comparisons** of easily confused ideas, **Decision guides** that end in a recommendation, and **Revision Mode** (spaced-repetition flashcards, formulas with computed examples, cheat sheets, a security checklist, interview questions).
- **Live mode** (optional, off by default): the same request sent to the Mock LLM and, with your own key, to the Claude API or OpenAI Chat Completions, side by side. The key stays in the tab's memory only.

## Pending
- Nothing planned. Optional: try Live mode once with your own key (ideally one with a spending limit); it has only been tested with fixtures, never against the real APIs.

## Known limitations
- **Simulated**: all model responses come from the scripted Mock LLM; its token counts are real (o200k tokenizer) but its latency is simulated.
- **Precomputed**: embeddings were computed once with all-MiniLM-L6-v2. Text that wasn't precomputed gets an approximate vector (average of word vectors), labelled as such.
- **Illustrative**: logits in the sampling demo and default prices in calculators.
- **Live** (only in Live mode, when you switch it on): real provider replies, which cost money on your account and differ from run to run. Providers say a key in a browser is for development only; use a limited key.
- The real tokenizer is OpenAI's `o200k_base`; other models tokenize differently.
- Syntax errors in the playground show no line number (runtime errors do).

## Extending
- **Add a visualization**: write a simulator in `engine/` that returns `makeStep(...)` steps, a stateless renderer in `visualizations/`, a mount function in `modules/viz/`, and register it in `modules/pages/visualizations-registry.js`. Add a test that the trace validates and its final step matches the simulator's result.
- **Add a Mock LLM scenario**: append `{ id, description, match(ctx), respond(ctx) }` to `engine/mock-llm/scenarios.js` before the `fallback` entry, and add a test in `tests/engine/mock-llm.test.js`.
- **Add a playground example**: append to `playground/examples.js`; the test suite runs every example automatically.
- **Add a lesson**: create `data/lessons/<module>-<id>.js` (copy the structure of `04-embeddings.js`; the id must exist in `data/curriculum.js`), register it in `data/lessons/index.js`, and run `npm test` — the schema validator lists anything missing. Put every number you state into `checks` so tests recompute it.
- **Add an exercise**: append to the lesson's `exercises` array. `calculate` needs `answer`, `tolerance` and `verify()`; `build`/`fix-bug` need `starter`, `checkCode` (using `ai.check`, `ai.checkClose`, `ai.checkEqual`) and `solution.code`. Tests confirm the solution passes and the starter fails.
