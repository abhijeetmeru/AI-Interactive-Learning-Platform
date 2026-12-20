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
- ~~**Local preview uses `http://127.0.0.1:8000`**~~ (superseded in Milestone 2 by `scripts/serve.py`, which listens on IPv6 too): on this Mac `localhost` resolved to IPv6, where `python3 -m http.server` did not listen.
- **`package.json` has no dependencies**: it only sets `"type": "module"` (so Node treats `.js` as ESM for tests) and `npm test` / `npm start` shortcuts.

## Milestone 2 (2026-12-17)
- **Vendored libraries**: js-tiktoken 1.0.21 (`o200k_base`), CodeMirror 5.65.21, Prism 1.30.0, all MIT; details in `assets/vendor/README.md`. These are the versions npm served on the day.
- **js-tiktoken patched in one line** (`base64-js` import → our 30-line `base64.js`): its build imports a bare package name, which browsers can't resolve without a bundler.
- **Embeddings**: `Xenova/all-MiniLM-L6-v2` (384 dims) via `@huggingface/transformers` 4.3.2, mean pooling and L2-normalized; 652 items (29 passages, 10 preset queries, 25 lesson words, 588 vocabulary words). Small, open, well known, and good enough for the neighbours to make sense (tested).
- **Embeddings stored as int8 with a per-vector scale (363 KB)**: about 4× smaller than float32 JSON; measured max cosine error 0.003. This also previews the quantization lesson.
- **Free-text queries get an approximate vector** (mean of known word vectors, labelled "approximate"): running the model in the browser would add a ~25 MB model and a WASM runtime. Exact presets use the real model's vectors.
- **2D view uses PCA computed at runtime** (deterministic power iteration). The explained variance is shown, and similarity is always computed on the full vectors, never on the 2D picture.
- **Mock LLM tool-call `arguments` is a plain object.** Real APIs differ (a JSON string in OpenAI's API, an object in Anthropic's); the lesson text will say so.
- **Mock LLM latency model** (base 250 ms + 0.05 ms per input token + 22 ms per output token, ±10% seeded jitter) is illustrative and labelled simulated.
- **Sandbox = sandboxed iframe + classic boot Worker + blob-module runtime.** Module Workers fail to start in opaque-origin frames in Chromium (verified in the preview browser); classic Workers can `import()` blob modules. The Worker also keeps infinite loops off every page thread.
- **The `ai` library is sent into the sandbox as source** (`module-graph.js`): an opaque-origin frame can't fetch our modules (module scripts need CORS, and plain static servers don't send CORS headers).
- **CSP inside the sandbox** blocks network and `eval` (verified: `fetch` and `eval` fail). This is defence in depth, and a live example for the tool-sandboxing lesson.
- **Watchdog uses inactivity (6 s) plus a hard cap (30 s)**, with heartbeats from streaming. A fixed total timeout killed legitimate streams when the tab was in the background (timers are throttled there).
- **Streaming delays follow a schedule** rather than one sleep per token, so throttled timers catch up instead of crawling.
- **"Format" re-indents and trims** rather than running a full formatter: Prettier would add about 1 MB to vendor. The button's tooltip says "Re-indent the code".
- **Playground code is saved per example** under `state.playground["<scope>:<exampleId>"]`, and deleted again when it equals the original.
- **Player layout uses container queries**: visualizations appear in places of different widths (playground, lessons, mobile), so the layout follows the Player's own width, not the window's.
- **Dev server `scripts/serve.py`**: sends `Cache-Control: no-cache` because stale cached ES modules caused confusing results after updates, and listens on IPv6 + IPv4 so `localhost` works.
- **Known limitation: syntax errors show no line number.** Chromium doesn't report positions for module parse errors; runtime errors do show line numbers and highlight the line.

## Milestone 3 (2026-12-17)
- **Track assignment for the 120 topics** (in `data/curriculum.js`): Modules 1–2 → LLM; Prompt Caching and Token Pricing → System Design (they are cost/architecture topics); Hallucinations, Multimodal, Open vs Closed → LLM; P95 Latency and Cost per Request → System Design; Modules 17 → LLM; the security-flavoured topics in Modules 10, 12, 13, 20 → Security; retrieval metrics and observability → Evals. Each topic sits in the track a learner would look in first.
- **`tool: true` topics** (must record version and date checked): OWASP Top 10 for LLMs, pgvector, Agent Skills, MCP servers/clients/trust, A2A, LangGraph, OpenAI Agents SDK, Langfuse, OpenTelemetry for LLMs, vLLM.
- **Lesson content is JS objects with typed blocks and a tiny inline markup**: the brief asks for data rendered by one renderer, and JS (not Markdown or JSON) lets lessons hold `checks` and `verify()` functions that call the engine, so every number is tested.
- **The orientation lesson is listed with Module 1** (topic 0); it is written in Milestone 4 with the rest of the Beginner level.
- **Unbuilt topics**: the roadmap and level/track rows are non-interactive (no link). Their `#/lesson/<id>` URL shows a "Coming later" page with the easy example (reachable only from in-lesson cross-links, which are marked "(later)").
- **Build and fix-the-bug exercises run in the same sandbox as the playground**: the learner's code and the exercise's check code run as one module (check code in its own block), and results come back through `ai.check*`. There is one sandbox per lesson page, created on first use.
- **Calculate answers accept fractions** ("4/5"), commas and the "−" sign, with a per-exercise tolerance.
- **Progress data is recorded from now on** (lesson completion, solved exercises, quiz best/last/attempts, recent lessons, active days in local time); the Progress page that shows it comes in Milestone 5.
- **Python example uses the official sentence-transformers README snippet** (PyPI page, v6.3.0, checked 2026-12-17), because the sbert.net quickstart now shows a different model. `normalize_embeddings` is left out because its wording wasn't confirmed verbatim.
- **Accuracy fixes found by checking against data**: a draft said similarity "rarely goes below 0" (false: 490 of 2,016 pairs are negative, min −0.20) and that embeddings can't be turned back into text (softened: research shows partial reconstruction of short texts; added a privacy note). Both are now tested or reworded.

## Milestone 4 (2026-12-17 → )
- **Module 1 engine numbers are hand-checkable**: attention uses hand-made 3-number q/k/v (labelled illustrative, editable); the forward-pass demo uses seeded random weights and says so; parameter counts use the 12·d² rule (matches GPT-2 small's published 124M); KV-cache memory uses a Llama-2-7B-shaped config (32 layers × 32 heads × 128 dims).
- **The demo conversation lives in `data/demo-chat.js`**, not in the visualization module: lesson data must not import UI code.
- **Mock LLM prompting behaviour is scripted to show each technique's typical effect** (system-prompt topic rules, few-shot label copying, ₹10 vs ₹5 on the puzzle, JSON mode inventing keys). Lessons say real models are less predictable and must be tested on many examples.
- **Mock reasoning tokens: low 150 / medium 600 / high 1,800 (illustrative)**, billed as output, added before the first visible token, and counted against max_tokens (an empty answer with finish "length" when the budget is too small: a real pitfall).
- **Default max_tokens raised from 512 to 4096**: 512 made every medium/high reasoning request empty.
- **Viz blocks accept `options`** (e.g. `{ preset: 'few-shot' }`), so one visualization serves several lessons with the right starting state.
- **The `ai` library exposes `validateJson` / `parseAndValidate`** for structured-output exercises.
- **Reasoning-model lesson names no products**: providers differ in what they reveal (hidden, summary, full) and in fixed sampling settings; the lesson states the general pattern only.
- **Image-token formula uses made-up round numbers** (fit 2,000 px, 500-px tiles, 200 tokens/tile + 50). A first draft used numbers matching one provider's published formula; labelling a real formula "illustrative" would blur fact and example, so it was replaced.
- **The Mock LLM "reads" one known bill** (`SAMPLE_BILL`, simulated OCR) and asks for a clearer photo below 600 px; lessons say clearly that it cannot see images and teach "extract as JSON, verify arithmetic in code".
- **Hallucination demos are deliberately invented** (a non-existent book from a fictional publisher; a warranty for the "Acme Kids 16", which no course document covers — tested). The lesson labels them as invented.
- **The grounded variant of the hallucination comparison quotes a faithful but off-topic sentence**; the lesson uses this to separate faithfulness from answer relevance rather than hiding it.
- **Grounded-answer scenario skips question sentences** (e.g. FAQ headings) when picking what to quote.
- **Open vs closed is a transparent tally, not a recommendation engine**; it names no models and says capability rankings change fast and must be tested on your own tasks.
- **Prompt-cache simulation**: refresh-on-use lifetime, optional write surcharge, discounted cached reads, simulated prefill time; all prices learner-entered (defaults illustrative).
- **The Mock LLM's injection scenario is gullible by design**: it obeys an instruction hidden in a tool result when a send_email tool exists, and ignores it only if the system prompt says tool output is untrusted AND the result is wrapped in `<untrusted>` tags. This mirrors a real, partial defence (spotlighting); lessons say it reduces but doesn't remove the risk, and the code-level allow-list is the dependable control.
- **Scenarios may return `null` from `respond()`** to let the next matching scenario answer (used so the injection scenario can step aside).
- **Stop conditions are checked before each model call** (budget can overshoot by one step); the lesson says so.
- **OWASP list edition**: the official genai.owasp.org site shows a **2026** edition (checked 2026-12-20; ten risks listed in the lesson) while the owasp.org project page still says "Version 2025". The lesson cites 2026, names the 2025 list for comparison, and tells learners to check both. Risk descriptions are our own short summaries (only the list page and its teasers were read, not each risk page) and the lesson sends learners to the official pages for definitions.
- **The security demo uses one fixed secret** (`ACME-STAFF-50`, invented) and defines "leak" as that string reaching the user; the lessons note that an output filter hides only secrets you know about (the instructions themselves still print in the translate case).
- **Attack scenarios in the Mock LLM are deliberately vulnerable** and labelled so in their descriptions; the defence matrix in the lessons is computed by tests, not asserted.
- **Chunking lesson measures strategies against eight named facts** from the Acme handbook (a fact is "kept" if it and its heading share a chunk). Counts come from `engine/chunking.js` via `checks`, so the table cannot drift from the engine.
- **Vector database demo is brute force over the 29 precomputed Acme passages**; the lesson says so and points to HNSW later. Filters are applied before ranking, and a lesson exercise covers the post-filtering bug.
- **Project checkpoints are ordinary build exercises** (same schema, validated with `validateExerciseObject`, same renderer and sandbox). The lesson id recorded for progress is `project:<id>`; project completion is derived from all checkpoints being solved and also stored in `progress.projects`. No storage migration was needed — the field already existed.
- **Starters must report failures, not crash**: a test asserts every project starter records ≥ 4 checks and never trips "runs without throwing", so learners see which checks fail.
- **Attack & defend is its own exercise type with pure checkers** in `exercises/attack-defend.js` (defend: choose defences; attack: write a message). It is simulated, offline and deterministic like everything else; the attack challenge is framed as red-teaming a simulated assistant.
- **Practice and Quizzes load every built lesson on open** (30 small dynamic imports). Acceptable now; if the course grows to 120 lessons a precomputed index will replace this (noted for Milestone 8).
- **`CURRENT_MILESTONE` is 4.** Practice, Quizzes and Projects are removed from `PLANNED_SECTIONS` (they exist now); Glossary, Bookmarks, Progress and Revision remain "Coming later".
- **Milestone 5 — progress is derived, not stored twice.** Completion, scores and streaks are computed on demand from the saved state (`engine/progress-stats.js`); only facts are stored (completed lessons, solved exercises, quiz results, study days). No storage migration was needed. If the scoring weights change, every learner's numbers update consistently.
- **Skills map is a bar list, not a radar chart.** Bars with the numbers beside them read correctly with a screen reader, need no extra drawing code, and don't exaggerate small differences. Each track shows two things: how far through the whole track you are, and how well you know the lessons that exist so far.
- **Import replaces, never merges.** Merging two saves can't be done without guessing which one is right, so import shows both sets of counts and asks. Settings (theme) are deliberately not part of an import or a reset. Imports are size-limited (5 MB), parsed as JSON only, migrated, then sanitised field by field before they can touch the live state; a file from a newer app version is refused.
- **Streak grace**: a streak is shown as alive if the last study day was today or yesterday, so it is not reported as lost before the learner has had the chance to study today.
- **Module 7 lessons measure, they don't assert.** Every number (recall, MRR, comparisons, selectivity, RRF scores) comes from the engine through `checks`. Where the measurement is unflattering it is reported as is: hybrid search is slightly worse than vector search alone on the Acme judgments, and the lesson says tuning fusion weights on those same ten questions would be overfitting.
- **"What do engineers earn?" is a vocabulary-mismatch example, not an empty result.** BM25 does return one passage (the interns policy, which says "earn leave"), never the salary passage. The BM25 visualization text and the related engine test name were corrected to say this.
- **Index trade-offs are measured on synthetic clustered vectors** (`engine/search/synthetic.js`, labelled ILLUSTRATIVE), because 29 passages are too few to show HNSW or rare-filter behaviour.
- **The reranker is a simulated stand-in throughout.** The Reranking lesson repeats that its scores and its gains are not evidence about real cross-encoders, and names no reranker models, benchmarks or prices.

## Milestone 6 / Module 8 (2026-12-20)
- **No new real embeddings.** The cloud session that wrote Module 8 could not reach huggingface.co (blocked by its network policy), so `scripts/generate-embeddings.mjs` could not run, and the existing vectors were left byte-for-byte unchanged. Every Module 8 technique creates new text (rewrites, pretend answers, chunks with context), which therefore only gets the approximate word-average vector.
- **Module 8 measures with BM25 first.** Keyword search is exact, so its numbers show what each technique changes; approximate-vector numbers are shown beside them where useful and always labelled. `embedApproximate()` (added to the embedding store and the `ai` library) gives the approximate vector even for precomputed text, so original and rewritten queries are compared on equal terms.
- **Scripted model outputs.** The Mock LLM's rewrites, HyDE pretend answers, chunk contexts and cited answers are written or computed by the course, not generated. HyDE drafts imitate a general model that has never seen Acme, so some of their facts are deliberately wrong, and the lessons say so. The four new scenarios sit at the top of the scenario list because they match only their own instructions.
- **Contextual retrieval context = title + section + page.** Simpler than a real model's context, and labelled simulated. The search index builds each context from the chunk's own metadata; the Mock LLM, which only sees text, mis-situates the duplicate "Confidential." chunk, and the lesson uses that as a warning to pass chunk positions.
- **Sentence chunks keep initials.** `splitSentences` does not end a sentence at a single capital letter + "." ("Meera K. reported"), unlike `sentenceSpans` in `engine/chunking.js`, which is unchanged so earlier lessons keep their numbers.
- **Judged sets were written to probe the problem each lesson is about** (follow-ups that lose their subject, chunk questions naming a product the chunk omits, careless cited answers). The lessons say this and treat the results as illustrations, not benchmarks, including the results that went against the technique (the rewrite that broke "refunds", HyDE drift, contextual BM25 making one question worse, parent-child losing to contextual children on Acme's short sections).
- **Document parsing uses a made-up PDF** (`data/acme/price-list-pdf.js`, labelled illustrative) given as positioned text boxes in an unhelpful file order, and a small rule-based layout reader. The lesson says real parsers and layout models handle far messier pages, and that scans need OCR.
- **Citation checks have two modes** (word overlap, exact quote), both pure and explainable. Their scores come from the course author's per-sentence judgments of three careless answers; the lesson also shows a fully supported answer that misses the question (support is not relevance).
- **Visualizations were smoke-tested in jsdom**, not a real browser, because the session had none; a preview-pane check is still owed before Milestone 6 closes.

