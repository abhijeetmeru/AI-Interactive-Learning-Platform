# CLAUDE.md — permanent project rules

Interactive, offline, static learning platform for practical AI engineering
(120 required topics, 6 tracks, 3 levels). Read `PROGRESS.md` for current
state and `DECISIONS.md` for choices already made. Do not re-decide them.

## Hard constraints
- **Vanilla only**: HTML5, CSS3, JavaScript ES2022+ as native ES modules. No frameworks, no build step, no runtime CDN.
- **Static**: served by any static server. Use `python3 scripts/serve.py` (no-cache headers + IPv4/IPv6) during development; `python3 -m http.server` / `npx serve .` also work. ES modules don't work over `file://`.
- **Offline and deterministic**: every lesson, visualization and exercise works with no network and no API key, and gives the same result every time.
- **Vendored libraries only** in `/assets/vendor`, each with its licence file and version noted in `DECISIONS.md`. Ask before adding anything with a restrictive licence.
- **No placeholder buttons or dead features.** Unbuilt parts show the "Coming later" panel driven by `data/build-status.js`.

## Architecture
| Folder | Holds | Rule |
|---|---|---|
| `engine/` | algorithms, simulators, Mock LLM, trace format, storage logic | **No DOM or browser globals.** Must import and run in Node. Enforced by `tests/app-structure.test.js`. |
| `visualizations/` | renderers that draw **one trace step** | Stateless: `(container, step, options) → void`. |
| `modules/` | UI: router, sidebar, components, Player, lesson renderer, pages | DOM allowed. Build elements with `h()` from `modules/dom.js`; **never `innerHTML`** (enforced by test). |
| `playground/` | sandboxed runner, `ai` helper library, examples | Learner code runs only in `<iframe sandbox="allow-scripts">` (never `allow-same-origin`), talks via `postMessage` only. See "Sandbox" below. |
| `exercises/` | exercise definitions and checkers | Pure functions where possible. |
| `data/` | curriculum, lessons, datasets, embeddings, quizzes, as JS modules | Data only, no DOM. |
| `scripts/` | offline generators (e.g. embeddings) | Run in Node; output committed; record model and version. |
| `tests/` | `node --test` suite | No dependencies. |

### Trace + Player (every visualization)
Simulator in `engine/` → `trace: Step[]` → shared Player (owns the step index; Play, Pause, Next, Prev, Reset, Speed; keys Space, ←, →, R; respects `prefers-reduced-motion`) → stateless renderer.
```js
Step = { state, highlights, codeLine, operation, metrics, explanation }
```
The final step must equal the simulator's result (tested). Every step has every field (tested).

### Sandbox (Code Playground)
`modules/playground-widget.js` → `playground/sandbox.js` (main page) creates a hidden `<iframe sandbox="allow-scripts">` whose srcdoc has a CSP blocking all network (`connect-src 'none'`) and `eval`. Inside it `frame-runtime.js` starts a **classic** boot Worker (module Workers can't start in an opaque-origin frame in Chromium), which `import()`s `worker-runtime.js` from a `blob:` URL. The main page sends the `ai` library as source (`module-graph.js` collects `playground/ai-lib.js` and its static imports, rewriting relative imports to `@@MOD:n@@` placeholders that become `blob:` URLs in the worker). Watchdog: kill and recreate the iframe after 6 s with no message from the run (heartbeats count) or 30 s total. `ai-lib.js` may only use **static relative imports** and no DOM. Limits: 50 model calls per run, `runAgent` ≤ 25 steps, 500 console messages; `ai.evalChat` (the same Mock LLM for test suites, used by the capstone's evaluation) has its own cap of 1,000 calls per run.

### Routing
Hash routes defined in `modules/router.js` `ROUTES`; every route needs a loader in `modules/pages/index.js` (tested). Never use `href="#id"` for in-page jumps. It would be read as a route. Use buttons that call `scrollIntoView` (see `tableOfContents`).

### Mock LLM
`engine/mock-llm/`: request `{ messages, tools?, temperature?, top_p?, seed?, max_tokens? (default 4096), response_format?: {type: text|json_object|json_schema, schema?}, reasoning?: {effort: low|medium|high} }` → response `{ id, model, role, content, tool_calls[{id,name,arguments(object)}], finish_reason, usage{input_tokens,output_tokens,total_tokens,reasoning_tokens?}, latency{ttft_ms,total_ms}, reasoning_summary?, scenario, simulated:true }`. Reasoning tokens are billed as output, delay the first token and count against max_tokens. Scenarios may return `json`/`jsonLoose` for structured-output modes. Behaviour comes from ordered scenarios in `scenarios.js` (first match wins; the last is a catch-all). Token counts use the real o200k tokenizer. Everything derives from the request, so identical requests give identical responses.

### Projects and practice
Projects live in `data/projects/` (one file per project, listed in `data/projects/index.js`); each checkpoint is a normal `build` exercise (validated by `validateExerciseObject`) so it renders with `modules/lesson/exercises.js` and runs in the sandbox. `tests/projects.test.js` requires every solution to pass, every starter to fail *and still report its checks*, and the assembled example to run. Attack & defend challenges are pure checkers in `exercises/attack-defend.js`. The Practice and Quizzes pages (`modules/pages/practice.js`, `quizzes.js`) reuse the lesson renderers; do not fork them.

### Storage
One key `ai-learn:v1`, logic in `engine/store-core.js` (pure, tested), browser wrapper `modules/storage.js`. Bump `CURRENT_VERSION` and add a `MIGRATIONS` step for any shape change. Never store API keys.

### Reference content and Live mode (Milestone 8)
- `data/glossary.js` is **generated** from every lesson's `keyTerms` by `node scripts/build-glossary.mjs`; never edit it by hand. A test fails when it is stale.
- Comparisons (`data/comparisons.js`), decision guides (`data/guides.js`, validated by `engine/decision-tree.js`) and Revision content (`data/revision/`) summarise lessons: **they state no numbers** (only names with digits listed in `engine/reference-content.js`), and every lesson link and `[[term]]` must resolve. Revision formulas compute their examples with engine functions; tests compare them with hand-worked values.
- **Live mode** (`modules/pages/live.js`, `engine/live/`) is the only place a real model is called. It is off by default, the key lives in that module's memory only (no storage, exports or URL; tested), and only providers whose official docs allow browser calls are listed. Lessons, exercises, projects and the Code Playground always use the Mock LLM.

## Lesson schema (engine/lesson-schema.js — validated by tests)
- One file per lesson: `data/lessons/<module, 2 digits>-<id>.js`, default-exporting a plain object; register it in `data/lessons/index.js`. The curriculum (`data/curriculum.js`) already lists all 120 topics + orientation with id, track, module and easy example; the lesson's `id/topic/track/level/module` must match it.
- Fields: `summary`, `minutes`, `objectives[]`, `prerequisites[]`, `related[]` (curriculum ids, cross-track), `keyTerms[{term, definition}]`, `checked[{subject, version, date YYYY-MM-DD, source}]` (required when the curriculum marks `tool: true`), `sections` A–L in order (`easyExample, whatIsIt, whyNeeded, predict, underTheHood, visual, code, tradeoffs, mistakes, practice, knowledgeCheck, takeaways`), `exercises[]`, `quiz[]` (3–5, exactly one correct option each, every option explained), `checks[]`.
- Blocks: `p, list, callout(note|reality|warning|tip), math, worked, flow, table, code, viz, playground, predict, vectors, exercises, quiz, label`. Inline markup: `**bold**`, `*italic*`, `` `code` ``, `[[term]]` (must be in keyTerms), `[label](#/lesson/id)`. No nested backticks inside inline code.
- **Every number stated in the text gets a `checks` entry** `{ id, compute: () => engineValue, expected, tolerance }` (may be async). Worked/predict blocks reference them with `checkId`. Tests recompute all of them.
- Exercises: `predict|design` (options with `why`, optional `verify()` returning the correct option text), `calculate` (`answer`, `tolerance`, `verify()`), `build|fix-bug` (`starter`, `checkCode` using `ai.check/checkClose/checkEqual`, `solution.code`). Each needs `expected`, ≥1 hint, `solution.explanation`; at least one easy, medium and hard per lesson. Tests: solutions pass all checks, starters fail at least one.
- The Embeddings lesson (`data/lessons/04-embeddings.js`) is the reference for structure and depth.

## Content rules
- Open every lesson with its everyday easy example from the curriculum. Define every term before use; introduce maths in plain words with a tiny worked example the first time it's needed. The learner is an experienced JS developer with no ML background.
- Simplifications must be accurate and say what they leave out ("In reality…"). Separate principle from a specific product's implementation.
- Label all non-live output with `dataLabel('simulated' | 'precomputed' | 'illustrative')`.
- **Never present invented statistics, benchmarks, model names or prices as fact.** Prices in calculators are learner-entered; defaults are labelled illustrative.
- Fast-changing facts (SDKs, protocols, standards): check official docs first; record version + date in `checked`, shown in the lesson.
- Python-first tools: official Python example marked "Python — read-only, run locally", plus a JS/TS version where an official one exists. Copy or verify against the docs, never write from memory.
- The course dataset is the fictional **Acme Cycles**; all names invented.
- **Re-read every claim against the data**: run the numbers (add a `checks` entry) rather than trusting intuition — e.g. "scores rarely go below 0" was false for our embeddings.
- Later lessons are as detailed as the first. If you run out of room, stop at a clean boundary and update `PROGRESS.md`. Never thin out content.

## UI rules
- Colours: tokens in `styles.css`; track colours via `[data-track]` → `--track`; viz states (selected, relevant, irrelevant, attack, blocked) always paired with a symbol and shown with `vizLegend()`. Every text colour pair passes WCAG AA in both themes (`tests/contrast.test.js`). Add new pairs to that test.
- Keyboard accessible; visible focus; one `<h1>` per page; focus moves to the `<h1>` on navigation; visualizations get a text description of each step for screen readers.

## Testing rules
`npm test` (= `node --test tests/`) must pass before any commit. Tests required for: every algorithm vs hand-computed results; every worked example and predict/calculate answer vs the engine; trace shape and final-step equality; Mock LLM determinism and agent termination; exercise solutions pass and fix-the-bug starters fail; quiz questions have exactly one correct answer; lessons validate against the schema; all 120 topics present; tool lessons have `checked`.

## Definition of done (per milestone)
1. Feature works in the browser (checked in the preview pane): no console errors, back/refresh work, mobile and desktop layouts OK, both themes OK.
2. `npm test` passes; new logic has tests.
3. `PROGRESS.md`, `DECISIONS.md`, `CLAUDE.md` (if rules changed) and `data/build-status.js` updated.
4. Committed (and pushed to `origin main`). Status update sent: Done / Needs your attention / Can wait / Next.
5. **Milestone 3 is a review gate**: stop and wait for the user's review.
