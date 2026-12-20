// Lesson #39 — Parent-Child Chunking.

import { loadBetterRetrieval } from '../../engine/search/better-retrieval.js';
import { parentsOf, containsFact } from '../../engine/search/parent-child.js';
import { createBM25, tokenizeNoStopwords } from '../../engine/search/bm25.js';
import { documentAsText } from '../../data/acme/corpus.js';
import { CHUNK_QUESTIONS } from '../../data/acme/chunk-questions.js';

const E1042 = 'What should I do when my bike shows error E1042?';
const ids = (list) => list.map((r) => r.id);

/** Every strategy in the comparison table: facts found (of 12) and average tokens handed to the model. */
async function strategies() {
  const d = await loadBetterRetrieval();
  const { s } = d;
  const sections = createBM25(s.passages.map((p) => ({ id: p.id, text: `${p.heading}. ${p.text}` })), { tokenize: tokenizeNoStopwords });
  const child = (id) => d.chunkById.get(id).text;
  const parent = (id) => s.byId.get(id).text;
  const window = (id) => {
    const c = d.chunkById.get(id);
    return d.chunks.filter((x) => x.parentId === c.parentId && Math.abs(x.n - c.n) <= 1).map((x) => x.text).join(' ');
  };
  const all = {
    sections1: (q) => ids(sections.search(q, 1)).map(parent),
    sections2: (q) => ids(sections.search(q, 2)).map(parent),
    children1: (q) => ids(d.searchChunks(q, { k: 1 })).map(child),
    children3: (q) => ids(d.searchChunks(q, { k: 3 })).map(child),
    window1: (q) => ids(d.searchChunks(q, { k: 1 })).map(window),
    parents1: (q) => d.parentSearch(q, { parents: 1 }).map((p) => parent(p.id)),
    parents2: (q) => d.parentSearch(q, { parents: 2 }).map((p) => parent(p.id)),
    ctxChildren3: (q) => ids(d.searchChunks(q, { index: 'context', k: 3 })).map(child),
    ctxParents1: (q) => d.parentSearch(q, { index: 'context', parents: 1 }).map((p) => parent(p.id)),
    ctxParents2: (q) => d.parentSearch(q, { index: 'context', parents: 2 }).map((p) => parent(p.id)),
    document1: (q) => [documentAsText(s.byId.get(d.parentSearch(q, { parents: 1 })[0].id).docId)],
  };
  const out = {};
  for (const [name, f] of Object.entries(all)) {
    const res = CHUNK_QUESTIONS.map((q) => {
      const texts = f(q.query);
      return { ok: containsFact(texts, q.fact), tokens: d.tokens(texts) };
    });
    out[name] = { found: res.filter((r) => r.ok).length, tokens: res.reduce((a, r) => a + r.tokens, 0) / res.length, each: res.map((r) => r.ok) };
  }
  return out;
}

export default {
  id: 'parent-child-chunking',
  topic: 39,
  title: 'Parent-Child Chunking',
  track: 'rag',
  level: 'intermediate',
  module: 8,
  minutes: 35,
  summary: 'Parent-child chunking separates the unit you search from the unit you read: match small, precise child chunks (sentences), then hand the model the larger parent they came from (their section). You get precise matching and complete context, at the price of more tokens. Whether it beats simpler options depends on your documents, so measure it.',
  objectives: [
    'Explain the trade-off between small chunks (precise matches, missing context) and large chunks (complete, blurry matches).',
    'Implement child-to-parent lookup: map matched children to parents, keep each parent once, best first.',
    'Compare strategies by the two numbers that matter: does the context contain the answer, and how many tokens does it cost?',
  ],
  prerequisites: ['chunking-strategies', 'contextual-retrieval'],
  related: ['context-windows', 'token-pricing', 'vector-databases'],
  keyTerms: [
    { term: 'parent-child chunking', definition: 'Indexing small child chunks for searching, and returning the larger parent chunk each match came from for the model to read.' },
    { term: 'child chunk', definition: 'A small piece (here, one sentence) that is embedded and searched. Small chunks match precisely.' },
    { term: 'parent chunk', definition: 'The larger piece a child belongs to (here, the whole section). It is stored, not searched, and is what the model reads.' },
    { term: 'sentence window', definition: 'A lighter variant: return the matched sentence plus its neighbours (one before, one after) instead of the whole parent.' },
    { term: 'deduplication', definition: 'Keeping each parent only once when several of its children match, so the same section is not sent twice.' },
    { term: 'token budget', definition: 'How many tokens of retrieved text you are willing to put in the prompt for each question.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Search small, precise chunks, but give the model the whole section each chunk came from.' },
      { type: 'p', text: 'You search a recipe book\u2019s index for "caramelise onions" and it points to one line on page 42. You would not cook from that one line: you turn to page 42 and read the whole recipe. The index entry is the [[child chunk]]; the recipe is the [[parent chunk]]. [[Parent-child chunking]] gives the model the recipe, not just the line.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Normally one chunk size has to serve two jobs at once: being *found* and being *read*. Parent-child chunking gives each job its own size:' },
      {
        type: 'table',
        caption: 'Two sizes, two jobs.',
        head: ['', 'Child chunk', 'Parent chunk'],
        rows: [
          ['Job', 'Be found by the search', 'Be read by the model'],
          ['Size here', 'One sentence (about 17 tokens)', 'One section (about 55 tokens)'],
          ['Stored in', 'The search index (BM25 and/or vectors)', 'A plain lookup table by id'],
          ['Strength', 'Matches precisely', 'Has the surrounding facts and conditions'],
        ],
      },
      {
        type: 'flow',
        steps: [
          { label: 'Search children', detail: 'top k sentences' },
          { label: 'Look up each parent', detail: 'child id → section id' },
          { label: 'Drop repeats', detail: 'two children, one section' },
          { label: 'Send the parents', detail: 'to the model' },
        ],
      },
      { type: 'label', kind: 'precomputed' },
      { type: 'p', text: 'Measurements use the 92 one-sentence Acme chunks as children, the 29 Acme sections as parents, BM25 keyword search, and the same 12 questions as [Contextual Retrieval](#/lesson/contextual-retrieval). Each question names the exact fact the answer needs ("about five hours", "17 kg"), so we can check whether the text handed to the model contains it. Token counts use a real tokenizer (o200k).' },
    ],
    whyNeeded: [
      { type: 'p', text: 'One chunk size forces a bad compromise:' },
      {
        type: 'list',
        items: [
          '**Small chunks match well but answer badly.** For "What should I do when my bike shows error E1042?", the two best sentences are "Customer Meera K. reported error E1042 on her Trail 500…" and "E1042: the display cannot communicate with the battery." Both name the error; neither says what to do. The fix is in the *next* sentence of each section.',
          '**Large chunks answer well but match badly.** A section about several things gets one vector (or one bag of words) for all of them, so a question about one detail matches it weakly. A whole document is the extreme: it always contains the answer, but costs about **285** tokens per question here.',
          '**The model needs neighbours.** Conditions and exceptions often sit next to the rule: "Interns get 12 days…" then "Interns are not eligible for leave carry-over."',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'For the E1042 question, BM25 matches these children, best first: ticket-4471#1, trail-error-codes#1, ticket-4471#3. After mapping to parents and dropping repeats, how many parent sections are sent?',
        checkId: 'e1042-parents',
        options: [
          { text: '2: Ticket #4471 and Error codes', correct: true, explain: 'ticket-4471#1 and ticket-4471#3 share a parent, so it is sent once, in the position of its best child.' },
          { text: '3: one per child', explain: 'Without deduplication the ticket would be sent twice, wasting tokens.' },
          { text: '1: only the best child\u2019s parent', explain: 'You keep as many parents as you choose; here every distinct parent of the top 3 children is kept.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Indexing.** Cut each section into sentences and give every sentence an id that points back to its parent: `trail-error-codes#2` is sentence 2 of section `trail-error-codes`. Only the children go into the search index; the parents go into a simple id → text table.' },
      { type: 'p', text: '**Retrieval.** Search the children, then map and deduplicate:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `function parentsOf(childHits, k = Infinity) {
  const out = [];
  const seen = new Map();
  childHits.forEach((hit, i) => {
    const pid = hit.id.replace(/#\\d+$/, '');
    if (!seen.has(pid)) {
      seen.set(pid, { id: pid, children: [], bestRank: i + 1 });
      out.push(seen.get(pid));
    }
    seen.get(pid).children.push(hit.id);
  });
  return out.slice(0, k);
}`,
        notes: [
          { line: 5, text: 'The parent id is the child id without its "#n" suffix.' },
          { line: 6, text: '[[Deduplication]]: the first (best-ranked) child decides the parent\u2019s position.' },
          { line: 12, text: 'Keep the top k parents, not the top k children.' },
        ],
      },
      {
        type: 'worked',
        title: 'The E1042 question: children versus parents (checked against the engine)',
        checkId: 'e1042-tokens',
        steps: [
          { text: 'Top 2 children (both name E1042, neither says what to do)', value: '33 tokens' },
          { text: 'Does that text contain "remove the battery"?', value: 'no' },
          { text: 'Their 2 parents: Ticket #4471 and Error codes', value: '131 tokens' },
          { text: 'Does that text contain "remove the battery"?', value: 'yes' },
        ],
        result: 'About 4 times the tokens, and now the answer is there. The match was precise; the parent made it complete.',
      },
      { type: 'p', text: '**Measured over 12 questions.** Each row hands the model some text per question; "facts found" counts the questions where that text contains the needed fact:' },
      {
        type: 'table',
        caption: 'Twelve illustrative questions over fictional data (from the engine). Tokens are averages per question.',
        head: ['Strategy', 'Facts found', 'Tokens'],
        rows: [
          ['Sections, top 1 (one size for both jobs)', '10 of 12', '60.9'],
          ['Sections, top 2', '12 of 12', '109.7'],
          ['Children only, top 1', '3 of 12', '15.1'],
          ['Children only, top 3', '8 of 12', '53.7'],
          ['Child + neighbours ([[sentence window]]), top 1', '6 of 12', '38.8'],
          ['Children → parents, 1 parent', '7 of 12', '58.9'],
          ['Children → parents, 2 parents', '11 of 12', '115.5'],
          ['Contextual children → parents, 1 parent', '10 of 12', '59.8'],
          ['Contextual children → parents, 2 parents', '12 of 12', '112.4'],
          ['Contextual children only, top 3', '12 of 12', '52.4'],
          ['Children → whole document', '12 of 12', '284.9'],
        ],
      },
      { type: 'p', text: 'Read it honestly:' },
      {
        type: 'list',
        items: [
          '**Parents fix incomplete matches.** Children only, top 3: 8 of 12. Their parents (2): 11 of 12. The E1042 question is the clearest case.',
          '**But bare children match worse than sections here.** With 1 parent, bare children find 7 of 12, plain section search 10 of 12. A bare sentence has lost its subject (exactly the problem of [Contextual Retrieval](#/lesson/contextual-retrieval)), so the child search picks the wrong section more often.',
          '**Context fixes the child search.** Contextual children → 1 parent: 10 of 12, the same as plain sections at about the same tokens; with 2 parents, 12 of 12.',
          '**On Acme, the best value is contextual children alone (top 3): 12 of 12 at 52.4 tokens.** Acme\u2019s sections are only about 55 tokens and well titled, so there is little extra in a parent. Parent-child pays off when parents are long and the facts the model needs spread beyond the matched sentence.',
        ],
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real parents are often pages or multi-page sections, and children are paragraphs, not sentences. Many frameworks offer this pattern under names such as parent document retrieval or small-to-big retrieval. Some cap the parent size, or return a window of neighbours instead, to stay within a [[token budget]].',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a question, how many children to match, and whether the children carry context. ✓ marks text that contains the fact the answer needs. The E1042 question shows parents rescuing incomplete children; the City 3 weight question shows bare children picking the wrong parent.' },
      { type: 'viz', id: 'parent-child' },
    ],
    code: [
      { type: 'p', text: 'The playground has the sentence chunks, `ai.parentsOf` and `ai.containsFact`. Try different k, different parents, and count tokens with `ai.countTokens`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'pc-one',
            title: 'Children, then parents',
            description: 'The E1042 question: what the children say, what the parents add.',
            code: `const chunks = ai.sentenceChunks();
const childIndex = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
const sections = new Map(ai.passages.map((p) => [p.id, p.text]));
const q = ai.chunkQuestions.find((x) => x.query.includes('E1042'));

const children = childIndex.search(q.query, 3);
const parents = ai.parentsOf(children);
const childText = children.map((c) => chunks.find((x) => x.id === c.id).text);
const parentText = parents.map((p) => sections.get(p.id));

console.log('children:', children.map((c) => c.id), ai.countTokens(childText.join(' ')), 'tokens, fact?', ai.containsFact(childText, q.fact));
console.log('parents :', parents.map((p) => p.id + ' (' + p.children.length + ' hits)'), ai.countTokens(parentText.join(' ')), 'tokens, fact?', ai.containsFact(parentText, q.fact));
`,
          },
          {
            id: 'pc-compare',
            title: 'Facts found vs tokens, all 12 questions',
            description: 'Compare children only, children → parents, and contextual children → parents.',
            code: `const chunks = ai.sentenceChunks();
const bare = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
const ctx = ai.bm25(chunks.map((c) => ({ id: c.id, text: ai.contextualText(c, ai.situateChunk(c)) })), { tokenize: ai.searchWordsNoStopwords });
const childText = new Map(chunks.map((c) => [c.id, c.text]));
const sections = new Map(ai.passages.map((p) => [p.id, p.text]));

const strategies = {
  'children top 3': (q) => bare.search(q, 3).map((h) => childText.get(h.id)),
  'children → 2 parents': (q) => ai.parentsOf(bare.search(q, 10), 2).map((p) => sections.get(p.id)),
  'contextual children → 2 parents': (q) => ai.parentsOf(ctx.search(q, 10), 2).map((p) => sections.get(p.id)),
};
for (const [name, run] of Object.entries(strategies)) {
  let found = 0, tokens = 0;
  for (const q of ai.chunkQuestions) {
    const texts = run(q.query);
    if (ai.containsFact(texts, q.fact)) found++;
    tokens += ai.countTokens(texts.join(' '));
  }
  console.log(name.padEnd(34), 'facts', found + '/12', ' avg tokens', (tokens / 12).toFixed(1));
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Option', 'Matching', 'Context', 'Tokens', 'When'],
        rows: [
          ['One size (sections)', 'Good if sections are short and titled', 'Whole section', 'Medium', 'Short, well-structured documents (like Acme)'],
          ['Children only', 'Precise', 'Often incomplete', 'Low', 'Facts that fit in one sentence; tight budgets'],
          ['Sentence window', 'Precise', 'Neighbours only', 'Low–medium', 'Answers that spill into the next sentence'],
          ['Children → parents', 'Precise (if children keep their subject)', 'Complete', 'Medium–high', 'Long sections where details sit near each other'],
          ['Children → whole document', 'Precise', 'Everything', 'High (285 tokens here)', 'Short documents, or very large context windows'],
        ],
      },
      { type: 'p', text: 'Parents cost tokens on every question: here the E1042 parents are 131 tokens against 33 for the children. Tokens cost money and attention: longer context is slower and can bury the answer ([Context Windows](#/lesson/context-windows)). Pick the smallest unit that contains the answer for most of your judged questions.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Sending the same parent twice.** Two matching children from one section must become one parent.',
          '**Keeping the top k children, then mapping.** Decide how many *parents* you want; three children can be one parent or three.',
          '**Bare children that lost their subject.** Add a heading or context to the child index, or the precise search finds the wrong parent (7 of 12 here, against 10 with context).',
          '**Parents so large they blow the budget.** A whole manual as the parent is just "send everything". Cap the size, or use a window.',
          '**Embedding the parents too.** Only children need to be searchable; parents are looked up by id.',
          '**Assuming it beats simpler options.** On Acme, contextual children alone did best. Measure facts found and tokens on your own questions.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'One chunk size must be found AND read; parent-child chunking gives each job its own size.',
          'Search small children, map each to its parent, drop repeats, send the parents.',
          'Parents rescue incomplete matches: for E1042 the matching sentences lack the fix; their sections contain it.',
          'Bare children lose their subject; add headings or context to the child index.',
          'Judge every strategy by facts found and tokens spent. On short, tidy Acme sections, contextual children alone did best.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'pc-dedupe',
      type: 'predict',
      difficulty: 'easy',
      title: 'Map and deduplicate',
      task: 'Children matched, best first: a#2, b#1, a#1, c#3. Which parents are sent, in order?',
      expected: 'The parent list.',
      verify: () => parentsOf([{ id: 'a#2' }, { id: 'b#1' }, { id: 'a#1' }, { id: 'c#3' }]).map((p) => p.id).join(', '),
      options: [
        { text: 'a, b, c', correct: true, why: 'a appears twice but is kept once, at the position of its best child.' },
        { text: 'a, b, a, c', why: 'That sends section a twice.' },
        { text: 'b, a, c', why: 'Order comes from the best child: a#2 is first.' },
      ],
      hints: ['Strip "#n" from each id; keep the first occurrence.'],
      solution: { explanation: '**a, b, c**: three parents from four children.' },
    },
    {
      id: 'pc-ratio',
      type: 'calculate',
      difficulty: 'easy',
      title: 'What do parents cost?',
      task: 'For the E1042 question, the top 2 children are 33 tokens and their 2 parents are 131 tokens. How many times more tokens do the parents cost? Give 2 decimals.',
      expected: 'A ratio a bit under 4.',
      answer: 3.97,
      tolerance: 0.01,
      verify: async () => {
        const d = await loadBetterRetrieval();
        const kids = d.searchChunks(E1042, { k: 2 }).map((c) => d.chunkById.get(c.id).text);
        const par = d.parentSearch(E1042, { parents: 2 }).map((p) => d.s.byId.get(p.id).text);
        return d.tokens(par) / d.tokens(kids);
      },
      hints: ['131 / 33.'],
      solution: { explanation: '131 / 33 ≈ **3.97**. The parents cost about four times as much, and they contain the fix.' },
    },
    {
      id: 'pc-rate',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How often do children alone suffice?',
      task: 'With the top 3 bare children, the needed fact is present for 8 of the 12 questions; with children → 2 parents, for 11. By how much does the share of answerable questions rise? Give 2 decimals.',
      expected: 'The difference of two fractions.',
      answer: 0.25,
      tolerance: 0.000001,
      verify: async () => {
        const s = await strategies();
        return (s.parents2.found - s.children3.found) / 12;
      },
      hints: ['11/12 − 8/12.'],
      solution: { explanation: '3/12 = **0.25**: a quarter more of the questions get a context that contains their answer, for about twice the tokens (53.7 → 115.5).' },
    },
    {
      id: 'pc-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Choose the units',
      task: 'Acme\u2019s new 60-page workshop manual has sections of 2–3 pages; answers usually need a paragraph plus the warnings around it. Which setup fits best?',
      expected: 'A child unit and a parent unit.',
      options: [
        { text: 'Paragraph children (with headings or context), returning the section around each match, capped to a token budget', correct: true, why: 'Paragraphs match precisely, headings keep their subject, and the capped parent brings the nearby warnings without sending whole chapters.' },
        { text: 'Whole sections as the only chunk size', why: 'A 2–3 page section gets one blurry vector; detail questions will match weakly.' },
        { text: 'Sentence children returning the whole 60-page manual', why: 'Precise matches, but every question would cost the entire manual in tokens.' },
      ],
      hints: ['What must be found, and what must be read?'],
      solution: { explanation: 'Search paragraphs that keep their subject; read the surrounding section, within a budget. That is parent-child chunking sized to the documents.' },
    },
    {
      id: 'pc-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write parentsOf',
      task: 'Write `myParentsOf(hits, k)` without using `ai.parentsOf`. `hits` is a list of `{ id }` children, best first, with ids like "trail-brakes#3". Return up to k parent ids (strings), each once, ordered by their best child.',
      expected: 'Matches the engine on a toy list and on the E1042 question.',
      starter: `function myParentsOf(hits, k = Infinity) {
  // your code here
  return hits.map((h) => h.id).slice(0, k);
}

console.log(myParentsOf([{ id: 'a#2' }, { id: 'b#1' }, { id: 'a#1' }]));
`,
      checkCode: `if (typeof myParentsOf !== 'function') ai.check('defines myParentsOf()', false, 'Define myParentsOf(hits, k).');
else {
  ai.checkEqual('toy list', myParentsOf([{ id: 'a#2' }, { id: 'b#1' }, { id: 'a#1' }, { id: 'c#3' }]), ['a', 'b', 'c']);
  ai.checkEqual('k limits parents, not children', myParentsOf([{ id: 'a#2' }, { id: 'a#1' }, { id: 'b#1' }], 1), ['a']);
  const chunks = ai.sentenceChunks();
  const index = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
  const hits = index.search('What should I do when my bike shows error E1042?', 10);
  ai.checkEqual('E1042: same parents as the engine', myParentsOf(hits, 3), ai.parentsOf(hits, 3).map((p) => p.id));
}`,
      hints: ['Parent id: `h.id.replace(/#\\d+$/, \'\')`.', 'Use a Set to remember which parents you already added.'],
      solution: {
        code: `function myParentsOf(hits, k = Infinity) {
  const out = [];
  const seen = new Set();
  for (const h of hits) {
    const pid = h.id.replace(/#\\d+$/, '');
    if (!seen.has(pid)) {
      seen.add(pid);
      out.push(pid);
    }
  }
  return out.slice(0, k);
}

console.log(myParentsOf([{ id: 'a#2' }, { id: 'b#1' }, { id: 'a#1' }]));
`,
        explanation: 'Map, deduplicate by first occurrence, then cut to k parents. The cut comes last so k counts parents, not children.',
      },
    },
    {
      id: 'pc-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The section sent twice',
      task: 'This retriever returns parent sections, but for the E1042 question it sends the Ticket #4471 section twice. Fix it so each section appears once, in the position of its best child.',
      expected: 'Each section once, ordered by its best child.',
      starter: `const chunks = ai.sentenceChunks();
const index = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
const sections = new Map(ai.passages.map((p) => [p.id, p.text]));

function retrieveSections(question, k = 3) {
  const children = index.search(question, k);
  return children.map((c) => ({ id: c.id.replace(/#\\d+$/, ''), text: sections.get(c.id.replace(/#\\d+$/, '')) }));
}

console.log(retrieveSections('What should I do when my bike shows error E1042?').map((s) => s.id));
`,
      checkCode: `const got = retrieveSections('What should I do when my bike shows error E1042?').map((s) => s.id);
ai.checkEqual('no section repeated', got.length, new Set(got).size);
ai.checkEqual('Ticket #4471 first, Error codes second', got.slice(0, 2), ['ticket-4471', 'trail-error-codes']);`,
      hints: ['Two of the top 3 children come from the same section.', 'Use ai.parentsOf, or remember which ids you have already added.'],
      solution: {
        code: `const chunks = ai.sentenceChunks();
const index = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
const sections = new Map(ai.passages.map((p) => [p.id, p.text]));

function retrieveSections(question, k = 3) {
  const children = index.search(question, k);
  return ai.parentsOf(children).map((p) => ({ id: p.id, text: sections.get(p.id) }));
}

console.log(retrieveSections('What should I do when my bike shows error E1042?').map((s) => s.id));
`,
        explanation: 'ticket-4471#1 and ticket-4471#3 both mapped to the ticket section, so it was sent twice: double the tokens for no new information. Deduplicating keeps it once, at rank 1.',
      },
    },
  ],

  quiz: [
    {
      question: 'In parent-child chunking, which chunks go into the search index?',
      options: [
        { text: 'Only the small children; parents are looked up by id', correct: true, explain: 'Children are for matching, parents for reading.' },
        { text: 'Only the parents', explain: 'Then matching is no more precise than with large chunks.' },
        { text: 'Both, ranked together', explain: 'Parents would then compete with their own children in the results.' },
      ],
    },
    {
      question: 'Why can sending only the matched sentence fail?',
      options: [
        { text: 'The sentence that matches may not contain the answer; it is often in the next sentence', correct: true, explain: '"E1042: the display cannot communicate…" matches; the fix follows it.' },
        { text: 'Sentences cannot be embedded', explain: 'They can; matching is not the problem.' },
        { text: 'The model refuses short contexts', explain: 'Short contexts are accepted; they may just lack the answer.' },
      ],
    },
    {
      question: 'Three matched children come from two sections. How many parents should be sent?',
      options: [
        { text: 'Two, each once, in the order of their best child', correct: true, explain: 'Deduplication avoids paying for the same section twice.' },
        { text: 'Three', explain: 'One section would be duplicated.' },
        { text: 'One, the first', explain: 'You may cap the number, but both distinct sections were matched.' },
      ],
    },
    {
      question: 'On Acme, why did bare children → 1 parent (7 of 12) do worse than plain section search (10 of 12)?',
      options: [
        { text: 'Bare sentences lose their subject, so the child search picked the wrong section more often', correct: true, explain: 'With context added to the children it rose to 10 of 12.' },
        { text: 'Parents are too long for the model', explain: 'They are the same sections the plain search returns.' },
        { text: 'BM25 cannot search sentences', explain: 'It can; the sentences just lack the words the questions use.' },
      ],
    },
    {
      question: 'Which two numbers should decide your chunking strategy?',
      options: [
        { text: 'How often the retrieved text contains the answer, and how many tokens it costs', correct: true, explain: 'That is the trade-off every row of the comparison table shows.' },
        { text: 'The number of chunks and the embedding size', explain: 'Those affect storage, not whether the model gets the answer.' },
        { text: 'Average chunk length and the number of documents', explain: 'Useful background, but they do not measure success.' },
      ],
    },
  ],

  checks: [
    {
      id: 'e1042-parents',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const kids = d.searchChunks(E1042, { k: 3 });
        return [ids(kids), parentsOf(kids).map((p) => [p.id, p.children.length])];
      },
      expected: [['ticket-4471#1', 'trail-error-codes#1', 'ticket-4471#3'], [['ticket-4471', 2], ['trail-error-codes', 1]]],
    },
    {
      id: 'e1042-tokens',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const kids = d.searchChunks(E1042, { k: 2 }).map((c) => d.chunkById.get(c.id).text);
        const par = d.parentSearch(E1042, { parents: 2 });
        const parText = par.map((p) => d.s.byId.get(p.id).text);
        return [d.tokens(kids), containsFact(kids, 'remove the battery'), ids(par), d.tokens(parText), containsFact(parText, 'remove the battery'), kids.every((t) => t.includes('E1042'))];
      },
      expected: [33, false, ['ticket-4471', 'trail-error-codes'], 131, true, true],
    },
    {
      id: 'sizes',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
        return [avg(d.chunks.map((c) => d.tokens([c.text]))), avg(d.s.passages.map((p) => d.tokens([p.text]))), d.chunks.length, d.s.passages.length];
      },
      expected: [17.28, 54.76, 92, 29],
      tolerance: 0.01,
    },
    {
      id: 'strategy-table',
      compute: async () => {
        const s = await strategies();
        return ['sections1', 'sections2', 'children1', 'children3', 'window1', 'parents1', 'parents2', 'ctxParents1', 'ctxParents2', 'ctxChildren3', 'document1'].flatMap((k) => [s[k].found, s[k].tokens]);
      },
      expected: [10, 60.92, 12, 109.67, 3, 15.08, 8, 53.67, 6, 38.83, 7, 58.92, 11, 115.5, 10, 59.75, 12, 112.42, 12, 52.42, 12, 284.92],
      tolerance: 0.06,
    },
    {
      id: 'interns-neighbours',
      compute: async () => {
        const d = await loadBetterRetrieval();
        return [d.chunkById.get('handbook-interns#1').text.startsWith('Interns get 12 days'), d.chunkById.get('handbook-interns#3').text];
      },
      expected: [true, 'Interns are not eligible for leave carry-over.'],
    },
  ],
};
