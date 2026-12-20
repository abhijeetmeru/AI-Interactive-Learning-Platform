# Progress

_Last updated: 2026-12-20 (Milestone 6 in progress — Module 7 complete)_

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

### Milestone 3: Curriculum skeleton + exemplar lesson ✅ (review gate)
- **Curriculum** (`data/curriculum.js`): orientation + all 120 topics with track, module, level and easy example; tool topics flagged.
- **Learning Roadmap** page (filter by track), **Level** pages and **Track** pages listing every topic with its easy example; unbuilt topics are non-interactive and labelled "Coming later · M<n>".
- **Lesson schema + validator** (`engine/lesson-schema.js`) and **single lesson renderer** (`modules/pages/lesson.js`, `modules/lesson/*`): sections A–L, objectives, prerequisites, key-term tooltips, "checked against" note, right panel (contents, progress, key terms, related lessons, sources), previous/next, mark complete.
- **Block types**: paragraph, list, callouts (incl. "In reality"), formula, worked example, flow diagram, table, code with line notes + copy, 2D vector diagram, predict-first, embedded visualization, embedded playground, exercises, quiz, data labels.
- **Exercise engine**: predict, design, calculate (fractions accepted), build and fix-the-bug (sandboxed checks via `ai.check*`); progressive hints; solution on request; solved state saved.
- **Quiz**: submit all, per-question feedback with explanations, best score saved.
- **Exemplar lesson: Embeddings (#17)** — all sections, 8 exercises (2 easy, 4 medium, 2 hard), 5 quiz questions, 3 playground examples, 9 numeric checks; checked against transformers.js 4.3.2, sentence-transformers 6.3.0 and the all-MiniLM-L6-v2 model card.
- Tests: 130 passing (adds curriculum completeness, schema validation, numeric claims = engine, exercise answers = engine, build solutions pass / starters fail, inline markup, term definitions).
- Checked in the browser: roadmap, level/track pages, coming-later lesson page, the full lesson on desktop and mobile, predict reveal, calculate/hint/solution, build exercise (starter fails 5/5 → solution passes 5/5), quiz, completion; no console errors, no horizontal overflow.

## Done — Milestone 4 (Beginner level)
Review of Milestone 3: approved with no changes.

- ✅ **Module 1 — How LLMs Work**: Orientation, Tokenization, Transformer Architecture, Self-Attention, Context Windows, KV Cache (35 exercises, 25 quiz questions). New engine: `engine/attention.js`, `engine/transformer.js`, `engine/context.js`. New visualizations: Transformer (forward pass + parameter calculator), Self-attention (heatmap, editable vectors), Context & KV cache (window, cache reuse, memory calculator).
- ✅ **Module 2 — Controlling Model Outputs**: Temperature and Top-p, System Prompts, Few-shot Prompting, Chain of Thought, Reasoning Models, Structured Outputs (36 exercises, 22 quiz questions). New engine: `engine/json-schema.js`, `engine/prompt-compare.js`; Mock LLM gains `response_format` (JSON mode / JSON schema), `reasoning` effort, and scenarios for system-prompt rules, few-shot labels, the notebook-and-pen puzzle and contact extraction. New visualization: Prompt comparison (A/B/C with checks; presets per lesson).
- ✅ **Module 3 — Using LLMs in Practice**: Prompt Caching, Token Pricing, Hallucinations, Multimodal Inputs, Open vs Closed Models (30 exercises, 17 quiz questions). New engine: `engine/pricing.js` (cost trace, prompt-cache simulation), `engine/multimodal.js` + `engine/vision-trace.js` (illustrative image tokens, sample bill), `engine/model-choice.js`. Mock LLM accepts multimodal content parts and has hallucination scenarios (invented citation, unknown product). New visualizations: Cost & caching, Image input, Open vs closed.
- ✅ **Module 5 — Your First AI Agent**: Tool Calling, The Agent Loop, ReAct Pattern, Stop Conditions (24 exercises, 13 quiz questions). New engine: `engine/agent.js` (traced agent loop with step/token/repeat stop conditions and optional spotlighting), `data/agent-world.js` (Acme orders, shipments, review page with optional hidden injection, executors with an email allow-list guardrail). Mock LLM gains agent scenarios (order tracking, stuck search, page summary, a deliberately gullible injection-follower) and scenarios may now return null to fall through. New visualization: Agent loop (presets, stop-condition controls, injection demo with prompt and code defences).
- ✅ **Module 6 — AI Security Basics**: Prompt Injection, Indirect Prompt Injection, Jailbreaks, OWASP Top 10 for LLMs (checked against the 2026 edition on 2026-12-20), Content Moderation (30 exercises, 19 quiz questions). New engine: `engine/security.js` (input guard, output filter, traced attack runs, keyword moderation with thresholds). Mock LLM gains deliberately vulnerable attack scenarios (direct leak, indirect/translate leak, role-play jailbreak). New visualization: Security playground (attack × defence matrix, moderation thresholds).
- ✅ **Module 4 — Embeddings and Vector Search**: Embeddings, Cosine Similarity, Chunking Strategies, Vector Databases (18 exercises added, 12 quiz questions added). New: `engine/cosine-trace.js`, `engine/search/vector-trace.js`, two visualizations (Cosine similarity, Vector database with metadata filters).
- ✅ **Beginner project — Prompt Workbench** (`data/projects/prompt-workbench.js`, page `#/project/prompt-workbench`): five checkpoints (estimate, buildMessages, extractContact with retry, runTask agent with stop conditions, safeReply with moderation + redaction), each a build exercise run by the sandbox with 5–7 checks, plus an assembled, editable workbench. Progress is stored per checkpoint and as a project completion.
- ✅ **Practice page**: all 181 lesson exercises plus 4 Attack & defend challenges (`exercises/attack-defend.js`), filterable by type, difficulty, track and status; each opens the same exercise component the lessons use.
- ✅ **Quizzes page**: every lesson's quiz (30), best score saved, summary and filters.
- ✅ **Projects page**: the built Beginner project with checkpoint progress; Intermediate (M6) and Advanced (M7) shown honestly as coming later.

**Totals at the end of Milestone 4:** 30 lessons (orientation + 29 of the 120 topics), 181 lesson exercises + 4 challenges + 5 project checkpoints, 30 quizzes, 391 tests.

## Done — Milestone 5 (Progress tracking)
- ✅ **Progress page** (`#/progress`): topics, exercises, quizzes and streak at a glance; completion bars by level, module and track (unbuilt topics count in the totals, so the bars never overstate); a "where to go next" pair of links; a **skills map** of the six tracks.
- ✅ **Skills-map scoring** (documented on the page): a lesson scores 40% completed + 30% exercises solved + 30% best quiz result. Track *progress* = sum of lesson scores ÷ all topics in the track; *mastery* = average score of the lessons that exist. Labels: Not started / Getting started / Developing / Solid / Strong.
- ✅ **Streaks**: a study day is any day a lesson was opened, completed, an exercise was solved, a quiz taken or a project finished. The streak survives until the end of the next day (studied yesterday = still alive). Local calendar dates, no time-zone or daylight-saving drift.
- ✅ **Export / import / reset**: JSON export (format `ai-learn-export`); import validates, migrates and sanitises, shows what the file contains versus what you have, and asks before replacing; reset shows exactly what will be deleted and asks first. Theme is kept on import and reset. Exports never contain keys (none are ever stored).
- ✅ **Bookmarks** (`#/bookmarks`): bookmark button on every lesson, list page, remove, included in exports.
- ✅ **Dashboard "Continue" panel**: appears once you have studied; resumes the most recent unfinished lesson or suggests the next one.
- New pure modules with tests: `engine/progress-stats.js`, `engine/progress-io.js` (15 tests, hand-computed). Browser-verified: bookmark → complete → dashboard panel → progress numbers → export content → cancel / reset / import round-trip → bad file rejected → mobile dark layout, no console errors.
- **Totals:** 406 tests.

## In progress — Milestone 6 (Intermediate level)
- ✅ **Module 7 — Building a Retrieval Engine**: pgvector, HNSW Indexes, Metadata Filtering, BM25 Keyword Search, Hybrid Search, Reranking (47 exercises, 30 quiz questions). Engine (committed with the groundwork): `engine/search/hnsw.js` + `hnsw-trace.js`, `filtering.js`, `fusion.js` (RRF, weighted fusion), `rerank.js` (SIMULATED stand-in reranker), `synthetic.js` (illustrative clustered vectors), `rank-trace.js`, `acme-search.js`; `data/acme/judgments.js` (ten judged questions). Visualizations: BM25, HNSW, Filter before or after ranking, Hybrid search, Reranking.
  - Measured results the lessons report (all from `checks`): on the ten judged questions vector search alone has recall@3 1 and MRR 1; BM25 0.85 / 0.9; hybrid RRF (pool 10) 1 / 0.95 — worse than vector on "What do engineers earn?", because "earn" matches the interns policy. The simulated reranker lifts MRR from 0.95 to 1, which the lesson says is not a statement about real rerankers.
  - pgvector facts checked on 2026-12-20 against the README (main branch, v1.0.0) and CHANGELOG: HNSW defaults m 16 / ef_construction 64 / hnsw.ef_search 40; iterative index scans added in 0.8.0 and on by default for HNSW from 1.0.0; hnsw.max_scan_tuples 20,000.
  - Not yet checked in a browser preview: the cloud session that wrote these lessons had no browser that can open a local server. The five lessons use only existing block types and existing visualizations; check them in the preview pane before closing Milestone 6.
- Next: Module 8 (Better Retrieval), then Modules 9–12 and the "Ask Acme" project.
- **Totals:** 36 lessons, 466 tests.

## Blocked / waiting
- Nothing.
