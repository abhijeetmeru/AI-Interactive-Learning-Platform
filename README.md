# AI Engineering — Interactive Learning Platform

An offline, interactive course that teaches practical AI engineering — how LLMs work, RAG, agents, evaluation, security and production system design — from zero to advanced, through visualizations, a sandboxed code playground and exercises.

> **Status:** Milestones 1–5 of 8 complete; Milestone 6 (Intermediate level) in progress, with Modules 7 to 12 and the "Ask Acme" project done and a preview-pane check left before it closes. Milestone 7 (Advanced level) has started: Modules 13 (multi-agent systems and agent authorization), 14 (agent frameworks, state and context), 15 (advanced RAG and RAG evaluation), 16 (evaluating agents and observability), 17 (customizing and compressing models), 18 (serving models fast), 19 (production architecture and cost) and 20 (attacking and hardening AI systems) are done, so all 120 topics have lessons, and the Advanced capstone project (the "Acme support agent") is built; a preview-pane check closes Milestones 6 and 7. See [PROGRESS.md](PROGRESS.md).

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
- **Lessons**: the complete Embeddings lesson (#17) with sections A–L, visualization, playground, 8 exercises and a quiz.
- **Code Playground**: sandboxed JavaScript with a deterministic Mock LLM (chat, streaming, tool calls), real tokenizer, embeddings, BM25, vector store, chunking, metrics and cost helpers; 11 runnable examples.

## Pending
Milestones 3–8: curriculum and lessons, exercises and quizzes, progress tracking, projects, glossary, comparisons, decision guides, revision mode, optional Live mode.

## Known limitations
- **Simulated**: all model responses come from the scripted Mock LLM; its token counts are real (o200k tokenizer) but its latency is simulated.
- **Precomputed**: embeddings were computed once with all-MiniLM-L6-v2. Text that wasn't precomputed gets an approximate vector (average of word vectors), labelled as such.
- **Illustrative**: logits in the sampling demo and default prices in calculators.
- The real tokenizer is OpenAI's `o200k_base`; other models tokenize differently.
- Syntax errors in the playground show no line number (runtime errors do).

## Extending
- **Add a visualization**: write a simulator in `engine/` that returns `makeStep(...)` steps, a stateless renderer in `visualizations/`, a mount function in `modules/viz/`, and register it in `modules/pages/visualizations-registry.js`. Add a test that the trace validates and its final step matches the simulator's result.
- **Add a Mock LLM scenario**: append `{ id, description, match(ctx), respond(ctx) }` to `engine/mock-llm/scenarios.js` before the `fallback` entry, and add a test in `tests/engine/mock-llm.test.js`.
- **Add a playground example**: append to `playground/examples.js`; the test suite runs every example automatically.
- **Add a lesson**: create `data/lessons/<module>-<id>.js` (copy the structure of `04-embeddings.js`; the id must exist in `data/curriculum.js`), register it in `data/lessons/index.js`, and run `npm test` — the schema validator lists anything missing. Put every number you state into `checks` so tests recompute it.
- **Add an exercise**: append to the lesson's `exercises` array. `calculate` needs `answer`, `tolerance` and `verify()`; `build`/`fix-bug` need `starter`, `checkCode` (using `ai.check`, `ai.checkClose`, `ai.checkEqual`) and `solution.code`. Tests confirm the solution passes and the starter fails.
