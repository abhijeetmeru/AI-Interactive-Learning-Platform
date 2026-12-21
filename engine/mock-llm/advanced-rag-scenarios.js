// Mock LLM scenarios for Module 15 (advanced RAG and RAG evaluation). Each
// matches only its own instruction, so they sit at the top of the scenario
// list. All behaviour is SIMULATED and explainable:
// - graph extraction returns the course author's scripted extraction of
//   each launch document;
// - the resolver merges names by a stated rule (initials, or the same
//   distinctive first word);
// - the report writer, map and answer steps restate and combine only the
//   facts in their context (a delayed project → what it uses or contains →
//   who supplies or makes it), so what they can say depends entirely on what
//   retrieval gave them.

import { EXTRACT_MARK, RESOLVE_MARK, SUMMARY_MARK, MAP_MARK, ANSWER_MARK, looksSame, normalizeName } from '../advanced-rag/graphrag.js';
import { LAUNCH_DOCS } from '../../data/advanced-rag/launch-docs.js';
import { stems, sourceSentences } from '../ask-acme.js';
import { AGENT_MARK, PIPELINE_MARK, isSmallTalk, routeQuestion, splitParts, usefulSentence, pipelineAnswer, quote } from '../advanced-rag/agentic.js';
import { AGENTIC_QUESTIONS, COLLECTIONS } from '../../data/advanced-rag/agentic.js';
import { CLAIMS_MARK, VERIFY_MARK, REVERSE_MARK, USEFUL_MARK, simulatedVerdict } from '../advanced-rag/rag-eval.js';
import { BOT_RUNS } from '../../data/evals/golden-set.js';
import { ANSWER_CLAIMS, REVERSE_QUESTIONS } from '../../data/advanced-rag/rag-judgments.js';
import { numbersIn } from '../citations.js';

const docById = new Map(LAUNCH_DOCS.map((d) => [d.id, d]));
/** Words that mark a sentence as a risk or problem. */
export const RISK_WORDS = /reject|fail|crack|requalif|delayed|cannot|congestion|no time|first free slot|same (welding )?line/i;

/** Parse "Entities:" and "Relations:" lines (graph context or community context). */
function parseGraphLines(text) {
  const entities = [...text.matchAll(/^(.+?) \(([a-z]+)\): (.*)$/gm)].map((m) => ({ name: m[1], type: m[2], description: m[3] }));
  const relations = [...text.matchAll(/^(.+?) -([A-Z_]+)-> (.+?): (.*?)(?: \[(d\d+)\])?$/gm)].map((m) => ({ source: m[1], type: m[2], target: m[3], description: m[4], doc: m[5] ?? null }));
  return { entities, relations };
}

/** Facts a reader takes from documents: their scripted relations and entity types, with names a reader would link (same rule as the resolver). */
function factsFromDocs(ids) {
  const docs = ids.map((id) => docById.get(id)).filter(Boolean);
  const ents = docs.flatMap((d) => d.extraction.entities);
  const canon = new Map();
  const reps = [];
  for (const x of ents) {
    const rep = reps.find((r) => r.type === x.type && looksSame(r.name, x.name));
    if (rep) canon.set(x.name, rep.name);
    else {
      reps.push({ name: x.name, type: x.type });
      canon.set(x.name, x.name);
    }
  }
  const name = (n) => canon.get(n) ?? n;
  return {
    entities: reps,
    relations: docs.flatMap((d) => d.extraction.relations.map((r) => ({ ...r, source: name(r.source), target: name(r.target), doc: d.id }))),
    sentences: docs.flatMap((d) => sourceSentences(d.text).map((s) => ({ s, doc: d.id }))),
    titles: docs.map((d) => `${d.title}.`),
  };
}

const typeOf = (facts, n) => facts.entities.find((x) => x.name === n)?.type ?? null;

/** Which suppliers are linked to delayed projects, from the facts in context. */
function suppliersOfDelayed(facts) {
  const delayed = [...new Set(facts.relations.filter((r) => r.type === 'DELAYED_BY').map((r) => r.source))];
  if (!delayed.length) return null;
  const parts = [];
  for (const p of delayed) {
    const comps = new Set(facts.relations.filter((r) => r.source === p && (r.type === 'USES' || r.type === 'DELAYED_BY')).map((r) => r.target));
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of facts.relations) if (r.type === 'CONTAINS' && comps.has(r.source) && !comps.has(r.target)) {
        comps.add(r.target);
        grew = true;
      }
    }
    const sup = facts.relations.filter((r) => (r.type === 'SUPPLIES' || r.type === 'MAKES') && comps.has(r.target) && typeOf(facts, r.source) === 'supplier');
    const bySupplier = new Map();
    for (const r of sup) bySupplier.set(r.source, [...new Set([...(bySupplier.get(r.source) ?? []), r.target])]);
    const causes = [...bySupplier.keys()].flatMap((s) => facts.relations.filter((r) => r.source === s && /fail|reject|crack/i.test(r.description)).map((r) => r.description));
    parts.push({ project: p, suppliers: [...bySupplier.entries()], causes: [...new Set(causes)] });
  }
  return parts;
}

/** Which projects use what a named supplier makes. */
function projectsOf(facts, supplierText) {
  const target = facts.entities.find((x) => x.type === 'supplier' && normalizeName(x.name) === normalizeName(supplierText))?.name ?? supplierText;
  const comps = new Set(facts.relations.filter((r) => r.source === target && (r.type === 'SUPPLIES' || r.type === 'MAKES')).map((r) => r.target));
  const users = (c) => facts.relations.filter((r) => r.target === c && (r.type === 'USES' || r.type === 'CONTAINS')).map((r) => r.source);
  const projects = new Set();
  let frontier = [...comps];
  for (let i = 0; i < 3 && frontier.length; i++) {
    const next = [];
    for (const c of frontier) for (const u of users(c)) {
      if (typeOf(facts, u) === 'project') projects.add(`${u} (${c})`);
      else next.push(u);
    }
    frontier = next;
  }
  return [...projects];
}

/** Sentences that share at least two word stems with the question, best first (the Ask Acme reading rule). */
function matchingSentences(question, sentences) {
  const q = new Set(stems(question));
  return sentences
    .map((s, i) => ({ s, i, shared: stems(s).filter((w) => q.has(w)).length }))
    .filter((x) => x.shared >= 2)
    .sort((a, b) => b.shared - a.shared || a.i - b.i)
    .map((x) => x.s);
}

function answerFromFacts(question, facts, plainSentences) {
  if (/supplier.*delay|delay.*supplier/i.test(question)) {
    const parts = suppliersOfDelayed(facts);
    if (!parts) return 'The context does not say which projects are delayed, so I can\u2019t tell which suppliers are connected to them.';
    const lines = parts.map((p) => `${p.project} is delayed; suppliers: ${p.suppliers.length ? p.suppliers.map(([s, cs]) => `${s} (${cs.join(', ')})`).join(', ') : 'none named in the context'}.${p.causes.length ? ` ${p.causes.join(' ')}` : ''}`);
    return lines.join(' ');
  }
  const dep = question.match(/(?:launches|projects) depend on (.+?)\?/i);
  if (dep) {
    const ps = projectsOf(facts, dep[1]);
    return ps.length ? `Launches that depend on ${dep[1]}: ${ps.join(', ')}.` : `The context does not show any launch that depends on ${dep[1]}.`;
  }
  if (/risk/i.test(question)) {
    const risks = [...new Set(plainSentences.filter((s) => RISK_WORDS.test(s)))];
    return risks.length ? `Main risks: ${risks.join(' ')}` : 'The context does not describe any risks.';
  }
  const hits = matchingSentences(question, plainSentences);
  return hits.length ? hits.slice(0, 2).join(' ') : 'The context does not answer that question.';
}

export const ADVANCED_RAG_SCENARIOS = [
  {
    id: 'graph-extract',
    description: 'Graph extraction (simulated): returns the course author\u2019s scripted entities and relations for the launch document in the message, names copied exactly as the document writes them.',
    match: (ctx) => ctx.system.startsWith(EXTRACT_MARK),
    respond: (ctx) => {
      const id = ctx.lastUser.match(/^Document (d\d+):/)?.[1];
      const d = docById.get(id);
      return { content: JSON.stringify(d ? d.extraction : { entities: [], relations: [] }) };
    },
  },
  {
    id: 'graph-resolve',
    description: 'Entity resolver (simulated): groups names of the same type when one is the other\u2019s initials or both start with the same distinctive word.',
    match: (ctx) => ctx.system.startsWith(RESOLVE_MARK),
    respond: (ctx) => {
      const ents = [...ctx.lastUser.matchAll(/^- (.+) \(([a-z]+)\)$/gm)].map((m) => ({ name: m[1], type: m[2] }));
      const groups = [];
      for (const x of ents) {
        const g = groups.find((gr) => gr.type === x.type && gr.names.some((n) => looksSame(n, x.name)));
        if (g) g.names.push(x.name);
        else groups.push({ type: x.type, names: [x.name] });
      }
      return { content: JSON.stringify({ groups: groups.filter((g) => g.names.length > 1).map((g) => g.names) }) };
    },
  },
  {
    id: 'graph-report',
    description: 'Community report writer (simulated): a title from the community\u2019s best-connected entities, then the relation descriptions, problems first.',
    match: (ctx) => ctx.system.startsWith(SUMMARY_MARK),
    respond: (ctx) => {
      const { entities, relations } = parseGraphLines(ctx.lastUser);
      const degree = new Map(entities.map((x) => [x.name, 0]));
      for (const r of relations) for (const n of [r.source, r.target]) degree.set(n, (degree.get(n) ?? 0) + 1);
      const top = [...degree.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([n]) => n);
      const facts = relations.length ? relations.map((r) => r.description) : entities.map((x) => `${x.name}: ${x.description}`);
      const ordered = [...new Set(facts)].sort((a, b) => Number(RISK_WORDS.test(b)) - Number(RISK_WORDS.test(a)));
      return { content: `Title: ${top.join(', ')}.\n${ordered.join('\n')}` };
    },
  },
  {
    id: 'graph-map',
    description: 'Global search map step (simulated): keeps the report lines that bear on the question (problem lines for a question about risks, otherwise lines sharing two word stems) and scores 25 per line, at most 100.',
    match: (ctx) => ctx.system.startsWith(MAP_MARK),
    respond: (ctx) => {
      const report = ctx.lastUser.match(/^Report:\n([\s\S]*?)\n\nQuestion: /)?.[1] ?? '';
      const question = ctx.lastUser.match(/\nQuestion: (.*)$/)?.[1] ?? '';
      const lines = report.split('\n').slice(1).filter(Boolean);
      const points = /risk/i.test(question) ? lines.filter((l) => RISK_WORDS.test(l)) : matchingSentences(question, lines);
      return { content: JSON.stringify({ points, score: Math.min(100, 25 * points.length) }) };
    },
  },
  {
    id: 'graph-answer',
    description: 'Launch-questions answerer (simulated): combines only the facts in its context. For "suppliers of delayed projects" it follows delayed project → uses/contains → supplies/makes; for "launches that depend on X" the reverse; for risks it lists problem sentences; otherwise it quotes up to two sentences sharing two word stems with the question.',
    match: (ctx) => ctx.system.startsWith(ANSWER_MARK),
    respond: (ctx) => {
      const question = ctx.lastUser.match(/\nQuestion: (.*)$/)?.[1] ?? '';
      const body = ctx.lastUser.replace(/\n\nQuestion: .*$/, '');
      if (body.startsWith('Context (documents):')) {
        const ids = [...body.matchAll(/^\[(d\d+)\]/gm)].map((m) => m[1]);
        const facts = factsFromDocs(ids);
        return { content: answerFromFacts(question, facts, facts.sentences.map((x) => x.s)) };
      }
      if (body.startsWith('Context (knowledge graph):')) {
        const facts = parseGraphLines(body);
        const sentences = [...facts.relations.map((r) => r.description), ...facts.entities.map((x) => `${x.name}: ${x.description}`)];
        return { content: answerFromFacts(question, facts, sentences) };
      }
      const points = body.split('\n').slice(1).map((l) => l.replace(/^\(\d+\) /, '')).flatMap((l) => l.split(/(?<=\.)\s+(?=[A-Z])/));
      return { content: answerFromFacts(question, { entities: [], relations: [] }, points) };
    },
  },
];

// ---------- Agentic RAG ----------

const parseJson = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

/** The second query of a two-search plan needs a name from the first search's useful results. */
function capture(st, prev) {
  if (!st.from) return { ok: true, value: null };
  if (!prev?.useful) return { ok: false, value: null };
  const text = prev.results.map((r) => r.text).join(' ');
  const m = text.match(new RegExp(st.from));
  return m ? { ok: true, value: m[1] } : { ok: false, value: null };
}
const fill = (s, v) => (v ? s.replaceAll('{1}', v) : s);

/** The simulated agent: replays what it has found so far against its plan, then searches again or answers. */
function agentTurn(ctx) {
  const question = ctx.messages.find((m) => m.role === 'user')?.content ?? '';
  if (isSmallTalk(question)) return { content: 'You\u2019re welcome! Ask me any time.' };
  const allowed = ctx.system.match(/Rewrites allowed per search: (\d+|unlimited)/)?.[1] ?? '1';
  const rewrites = allowed === 'unlimited' ? Infinity : Number(allowed);
  const known = AGENTIC_QUESTIONS.find((q) => q.question === question);
  const plan = known?.plan ?? splitParts(question).map((p) => ({ tool: routeQuestion(p), query: p, need: p }));
  const found = ctx.messages.filter((m) => m.role === 'tool').map((m) => parseJson(m.content) ?? { results: [] });
  const outcome = [];
  let si = 0;
  let attempts = 0;
  for (const tr of found) {
    if (si >= plan.length) break;
    const cap = capture(plan[si], outcome[si - 1]);
    const need = fill(plan[si].need, cap.value);
    const u = usefulSentence(need, tr.results, plan[si].key ?? null);
    attempts += 1;
    if (u) {
      outcome[si] = { useful: u, need, results: tr.results };
      si += 1;
      attempts = 0;
    } else if (attempts > rewrites) {
      outcome[si] = { useful: null, need };
      si += 1;
      attempts = 0;
    }
  }
  while (si < plan.length) {
    const st = plan[si];
    const cap = capture(st, outcome[si - 1]);
    if (!cap.ok) {
      outcome[si] = { useful: null, need: st.need.replaceAll('{1}', 'that company') };
      si += 1;
      attempts = 0;
      continue;
    }
    if (!ctx.tools.length) break;
    const need = fill(st.need, cap.value);
    const where = st.tool === 'help' ? 'the help centre' : 'the launch documents';
    if (attempts === 0) {
      const thought = cap.value ? `The first search named ${cap.value}. Next: ${need}` : si > 0 ? `Next part: ${need} That is in ${where}.` : `This needs ${where}.`;
      return { content: thought, tool_calls: [{ name: COLLECTIONS[st.tool], arguments: { query: fill(st.query, cap.value) } }] };
    }
    const list = st.rewrites ?? [stems(need).join(' ')];
    return { content: `Those results don\u2019t answer "${need}". Rewriting the query.`, tool_calls: [{ name: COLLECTIONS[st.tool], arguments: { query: list[(attempts - 1) % list.length] } }] };
  }
  const parts = plan.map((st, i) => outcome[i] ?? { useful: null, need: st.need.replaceAll('{1}', 'that company') });
  return { content: parts.map((o) => (o.useful ? quote(o.useful) : `I couldn\u2019t find an answer to "${o.need}" in Acme\u2019s documents.`)).join(' ') };
}

ADVANCED_RAG_SCENARIOS.push(
  {
    id: 'agentic-rag',
    description: 'Acme\u2019s staff assistant as a retrieval agent (simulated): answers small talk without searching; otherwise follows its plan (collection, parts, second query built from the first result), judges a result useful when a sentence shares two word stems with what it needs including a key stem, rewrites a query that found nothing useful (once, or forever if allowed), and answers only from useful sentences, saying when it couldn\u2019t find something.',
    match: (ctx) => ctx.system.startsWith(AGENT_MARK),
    respond: agentTurn,
  },
  {
    id: 'rag-pipeline-answer',
    description: 'Fixed-pipeline answerer (simulated): for each part of the question, quotes the passage sentence sharing the most word stems (at least two) with it; it does not check whether the sentence really answers the part.',
    match: (ctx) => ctx.system.startsWith(PIPELINE_MARK),
    respond: (ctx) => {
      const question = ctx.lastUser.match(/\nQuestion: (.*)$/)?.[1] ?? '';
      const passages = [...ctx.lastUser.matchAll(/^\[([\w-]+)\] \((.*?)\) (.*)$/gm)].map((m) => ({ id: m[1], text: m[3] }));
      return { content: pipelineAnswer(question, passages) };
    },
  },
);

// ---------- RAG evaluation ----------

const answerKey = new Map();
for (const v of ['v1', 'v2']) for (const [id, a] of Object.entries(BOT_RUNS[v].answers)) answerKey.set(a.answer, { v, id });
const NONCOMMITTAL = /\b(can\u2019t|can't|cannot|don\u2019t have|do not have|not able|unable)\b/i;

ADVANCED_RAG_SCENARIOS.push(
  {
    id: 'rag-claims',
    description: 'Claim extractor (simulated): for the course\u2019s scripted answers, returns the course author\u2019s claim split; for any other answer, one claim per sentence, leaving out offers of help.',
    match: (ctx) => ctx.system.startsWith(CLAIMS_MARK),
    respond: (ctx) => {
      const answer = ctx.lastUser.match(/\nAnswer: ([\s\S]*)$/)?.[1] ?? '';
      const k = answerKey.get(answer);
      const claims = k ? ANSWER_CLAIMS[k.v][k.id].map((c) => c.text) : sourceSentences(answer).filter((s) => !/^(I can|I don|Sorry|If you|If it|Is there)/.test(s));
      return { content: claims.join('\n') };
    },
  },
  {
    id: 'rag-verify',
    description: 'Claim verifier (simulated): a claim counts as supported when all its numbers and at least half its word stems appear in the passages and the closest passage sentence agrees with it on negation. It cannot do date arithmetic and is fooled by claims that reuse the passages\u2019 words.',
    match: (ctx) => ctx.system.startsWith(VERIFY_MARK),
    respond: (ctx) => {
      const passages = [...ctx.lastUser.matchAll(/^\[\d+\] (.*)$/gm)].map((m) => m[1]);
      const claims = [...ctx.lastUser.matchAll(/^\d+\. (.*)$/gm)].map((m) => m[1]);
      const question = ctx.lastUser.match(/^Question: (.*)$/m)?.[1] ?? '';
      return { content: JSON.stringify({ verdicts: claims.map((c) => simulatedVerdict(c, passages, question).verdict) }) };
    },
  },
  {
    id: 'rag-reverse-questions',
    description: 'Question writer for answer relevance (simulated): for the course\u2019s scripted answers, the three questions the course author wrote for each, with a noncommittal flag on refusals and "I don\u2019t know" answers; for other answers, one question per sentence and the flag from refusal words.',
    match: (ctx) => ctx.system.startsWith(REVERSE_MARK),
    respond: (ctx) => {
      const answer = ctx.lastUser.replace(/^Answer: /, '');
      const k = answerKey.get(answer);
      if (k) {
        const r = REVERSE_QUESTIONS[k.v][k.id];
        return { content: `${r.questions.join('\n')}\nnoncommittal: ${r.noncommittal ? 1 : 0}` };
      }
      const qs = sourceSentences(answer).slice(0, 3).map((s) => `What about this: ${s.replace(/[.!]$/, '')}?`);
      return { content: `${qs.join('\n')}\nnoncommittal: ${NONCOMMITTAL.test(answer) ? 1 : 0}` };
    },
  },
  {
    id: 'rag-useful',
    description: 'Passage usefulness judge (simulated). With a reference answer: useful when the passage contains every number in the reference and shares at least three word stems with it. Without one: useful when it shares at least two word stems with the question, so passages on the right topic pass even if they do not answer.',
    match: (ctx) => ctx.system.startsWith(USEFUL_MARK),
    respond: (ctx) => {
      const question = ctx.lastUser.match(/^Question: (.*)$/m)?.[1] ?? '';
      const reference = ctx.lastUser.match(/^Reference: (.*)$/m)?.[1] ?? null;
      const passage = ctx.lastUser.match(/^Passage \[[\w-]+\]: (.*)$/m)?.[1] ?? '';
      const ps = new Set(stems(passage));
      if (reference) {
        const nums = numbersIn(reference);
        const ok = nums.every((n) => numbersIn(passage).includes(n)) && stems(reference).filter((w) => ps.has(w)).length >= 3;
        return { content: JSON.stringify({ useful: ok ? 1 : 0 }) };
      }
      return { content: JSON.stringify({ useful: stems(question).filter((w) => ps.has(w)).length >= 2 ? 1 : 0 }) };
    },
  },
);
