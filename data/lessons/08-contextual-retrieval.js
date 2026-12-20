// Lesson #38 — Contextual Retrieval.

import { loadBetterRetrieval, evaluateRuns } from '../../engine/search/better-retrieval.js';
import { situatePrompt, situateChunk } from '../../engine/search/contextual.js';
import { tokenizeNoStopwords } from '../../engine/search/bm25.js';
import { createMockLLM } from '../../engine/mock-llm/index.js';
import { documentAsText, ACME_DOCUMENTS } from '../../data/acme/corpus.js';
import { CHUNK_QUESTIONS } from '../../data/acme/chunk-questions.js';

const WEIGHT = 'How much does the City 3 weigh when folded?';
const ids = (list) => list.map((r) => r.id);
const CASES = CHUNK_QUESTIONS.map((q) => ({ query: q.query, relevant: q.relevant }));

/** Keyword and approximate-vector search over the sentence chunks, three ways of indexing them. */
async function chunkRuns(k = 3) {
  const d = await loadBetterRetrieval();
  const run = (index, method) => evaluateRuns(CASES, (q) => ids(d.searchChunks(q, { index, method, k: 20 })), k);
  return {
    raw: run('raw', 'keyword'),
    heading: run('heading', 'keyword'),
    context: run('context', 'keyword'),
    vRaw: run('raw', 'vector'),
    vContext: run('context', 'vector'),
  };
}

/** Situate every chunk with the Mock LLM, as an indexing job would. */
async function situateAll() {
  const d = await loadBetterRetrieval();
  const llm = createMockLLM({ countTokens: d.tokenizer.count, encode: d.tokenizer.encode, decode: d.tokenizer.decode });
  let input = 0;
  let output = 0;
  const wrong = [];
  for (const c of d.chunks) {
    const r = await llm.chat({ messages: [{ role: 'user', content: situatePrompt(documentAsText(c.docId), c.text) }] });
    input += r.usage.input_tokens;
    output += r.usage.output_tokens;
    if (r.content !== situateChunk(c)) wrong.push({ id: c.id, got: r.content });
  }
  return { calls: d.chunks.length, input, output, wrong };
}

export default {
  id: 'contextual-retrieval',
  topic: 38,
  title: 'Contextual Retrieval',
  track: 'rag',
  level: 'intermediate',
  module: 8,
  minutes: 40,
  summary: 'Small chunks lose track of what they are about. Contextual retrieval adds a short sentence to every chunk before indexing it ("This chunk is from the City 3 manual, section Folding the bike"), and uses the same text for keyword search and embeddings. It is a one-off indexing cost that can make many chunks findable again.',
  checked: [
    { subject: 'Anthropic, "Introducing Contextual Retrieval" (prompt, context length, reported results, the 200,000-token advice)', version: 'Published 2024-09-19', date: '2026-12-20', source: 'https://www.anthropic.com/engineering/contextual-retrieval' },
  ],
  objectives: [
    'Explain why a chunk cut from a document can become unfindable ("Folded, it measures…"), and how a context sentence fixes it.',
    'Generate chunk contexts with a model given the whole document, and index the contextual text for both keyword search and embeddings.',
    'Measure the gain (recall, MRR, failure rate) and count the indexing cost: one model call per chunk, each resending the document.',
  ],
  prerequisites: ['chunking-strategies', 'bm25'],
  related: ['parent-child-chunking', 'prompt-caching', 'hybrid-search'],
  keyTerms: [
    { term: 'contextual retrieval', definition: 'Adding a short, model-written context sentence to each chunk before indexing it, so the chunk makes sense on its own. Anthropic\u2019s name for using it in both embeddings and keyword search (2024).' },
    { term: 'chunk context', definition: 'The added sentence that situates a chunk in its document: which document, which section, what the chunk is about. Anthropic reports these are usually 50\u2013100 tokens.' },
    { term: 'contextual BM25', definition: 'A keyword (BM25) index built over context + chunk text instead of the chunk alone.' },
    { term: 'contextual embeddings', definition: 'Embeddings computed from context + chunk text instead of the chunk alone.' },
    { term: 'failure rate', definition: 'The share of relevant chunks that do NOT appear in the top k results: 1 − recall@k. Anthropic reported its results this way, with k = 20.' },
    { term: 'chunk header', definition: 'A cheap form of context with no model call: prepend the document title and section heading to the chunk.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Before embedding a chunk, add a sentence like "This is from Acme\u2019s 2026 leave policy, section on sick leave" so the chunk makes sense on its own.' },
      { type: 'p', text: 'Tear one sentence out of a manual: "Folded, it measures 80 × 40 × 70 cm and weighs 17 kg including the battery." Folded *what*? Somebody searching for "City 3 weight" will never match it, because the sentence never says "City 3". Write "from the City 3 Owner\u2019s Manual, section Folding the bike" on the scrap of paper and it is findable again. That is [[contextual retrieval]].' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Anthropic\u2019s method has a language model write each context from the whole document. The course\u2019s Mock LLM writes a simpler one from the document title, section and page (simulated); a real model would add more (for example that "it" is the City 3). Even this simple version changes the results a lot.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Contextual retrieval was described by Anthropic in September 2024. For every chunk, ahead of time:' },
      {
        type: 'flow',
        steps: [
          { label: 'Whole document + one chunk', detail: 'sent to a model' },
          { label: 'Model writes a context', detail: 'usually 50–100 tokens' },
          { label: 'context + chunk', detail: 'is the text that gets indexed' },
          { label: 'Contextual BM25', detail: 'keyword index over it' },
          { label: 'Contextual embeddings', detail: 'vectors of it' },
        ],
      },
      { type: 'p', text: 'At question time nothing changes: you search the contextual index as usual. The [[chunk context]] is extra text that helps matching; you can still show the model the original chunk.' },
      { type: 'p', text: 'A cheaper cousin needs no model at all: a [[chunk header]] (document title and section heading glued to the front). The course\u2019s simulated context is close to that, plus the page number.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Measurements cut the 29 Acme passages into 92 one-sentence chunks and use 12 hand-written questions, each with the chunk(s) that answer it. The questions were written to name the product or topic, as people do, which is exactly where cut-out sentences struggle: a test of the problem this lesson is about, not a benchmark.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Smaller chunks are more precise ([Chunking Strategies](#/lesson/chunking-strategies)), but cutting removes what the surrounding text said:' },
      {
        type: 'list',
        items: [
          '**The subject is in another sentence.** "Folded, it measures…" never says "City 3"; "Charge it with the supplied 4 A charger only…" never says "Trail 500". **9** of the 92 Acme sentence chunks lean on a word like it, they, this or these.',
          '**The heading is gone.** "Inflate the 20-inch tyres to between 3.5 and 4.5 bar." does not say which bike. The heading "Tyre pressure" and the title "City 3 Owner\u2019s Manual" said it.',
          '**Some chunks are empty without context.** Two chunks are just "Confidential.": one opens the engineering salary bands, the other the support salary bands.',
        ],
      },
      { type: 'p', text: 'Embeddings have the same problem: the vector of "Folded, it measures…" knows about folding and weight, not about the City 3.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'BM25 searches the bare sentence chunks for "How much does the City 3 weigh when folded?". Which chunk comes first?',
        checkId: 'weight-bare',
        options: [
          { text: '"The City 3 has three assist levels: Eco, Normal and Boost."', correct: true, explain: 'It contains "city" and "3", which are rare in the collection. The answer chunk ("Folded, it measures… 17 kg") contains neither.' },
          { text: '"Folded, it measures 80 × 40 × 70 cm and weighs 17 kg including the battery."', explain: 'That is the answer, but it shares only "folded" with the question ("weigh" ≠ "weighs") and comes third.' },
          { text: '"The City 3 folds in three steps…"', explain: 'Close, but "folds" is not "folded", and the assist-levels sentence is shorter, so BM25 ranks it higher.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Step 1: write a context for each chunk.** This is Anthropic\u2019s published prompt (the document and the chunk go in the tags):' },
      { type: 'code', lang: 'text', code: situatePrompt('{{WHOLE_DOCUMENT}}', '{{CHUNK_CONTENT}}'), notes: [{ line: 1, text: 'The whole document comes first, so it can be cached and reused for every chunk of the same document ([Prompt Caching](#/lesson/prompt-caching)).' }, { line: 8, text: '"Answer only with the succinct context": the output is pasted straight in front of the chunk.' }] },
      { type: 'p', text: 'For the answer chunk the course\u2019s Mock LLM replies: "This chunk is from "Acme City 3 Owner’s Manual", section "Folding the bike" (page 4)." That is **26** tokens; the chunk itself is **23**.' },
      { type: 'p', text: '**Step 2: index context + chunk**, for keyword search *and* for embeddings. Anthropic calls these [[contextual BM25]] and [[contextual embeddings]].' },
      {
        type: 'worked',
        title: 'The City 3 question, before and after (checked against the engine)',
        checkId: 'weight-worked',
        steps: [
          { text: 'Question search words', value: 'much, city, 3, weigh, folded' },
          { text: 'Answer chunk\u2019s words that match', value: 'folded (only)' },
          { text: 'Bare chunks: answer chunk\u2019s rank', value: '3' },
          { text: 'With context ("…City 3 Owner’s Manual…"): rank', value: '1' },
        ],
        result: 'The context adds "city" and "3", the question\u2019s rarest words, to the answer chunk, so it rises from third to first.',
      },
      { type: 'p', text: '**Measured on 12 questions.** Three ways of indexing the same 92 chunks:' },
      {
        type: 'table',
        caption: 'Twelve illustrative questions over fictional data (from the engine). Higher is better.',
        head: ['Index text', 'Keyword recall@3', 'Keyword MRR', 'Vector recall@3', 'Vector MRR'],
        rows: [
          ['Chunk alone', '0.625', '0.478', '0.5', '0.477'],
          ['Heading + chunk (no model)', '0.75', '0.616', '0.583', '0.644'],
          ['Context + chunk', '0.917', '0.708', '0.75', '0.715'],
        ],
      },
      { type: 'p', text: 'The vector columns use the course\u2019s approximate (word-average) vectors, since none of this new text has a precomputed embedding; read them as a rough signal. Keyword search is exact.' },
      { type: 'p', text: 'With contextual BM25, at least one answer chunk is in the top 3 for **12** of 12 questions, against **8** for bare chunks. Per question: **8** improved, **3** stayed the same, and **1** got worse: "How many days does a bike take to arrive?" drops from rank 1 to 2, because both chunks of the shipping answer now carry the same context ("How long does shipping take?"), which lifts the accessories sentence above the bikes one.' },
      { type: 'p', text: 'In Anthropic\u2019s terms ([[failure rate]], 1 − recall@k), with the top 5 chunks the failure rate falls from **25%** to **8.3%**: a **67%** reduction. Anthropic reported, on their own (much larger) test sets with k = 20: contextual embeddings alone cut the failure rate by 35% (5.7% → 3.7%), adding contextual BM25 by 49% (→ 2.9%), and adding a reranker by 67% (→ 1.9%). The matching 67% here is a coincidence: twelve questions written to probe this problem prove nothing on their own.' },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Identical chunks need their position',
        text: 'The Mock LLM finds a chunk by its text. "Confidential." appears in both salary sections, so for the support section\u2019s copy it names the engineering section: wrong. A real model given only the document and the chunk text faces the same ambiguity. Pass the chunk\u2019s position or section along with it (the course\u2019s index builds its contexts from the chunk\u2019s own metadata, so it is not affected).',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real contexts are richer than a title and heading: Anthropic\u2019s example turns "The company\u2019s revenue grew by 3% over the previous quarter." into a chunk that also names the company, the filing and the quarter, and adds the previous quarter\u2019s revenue. Better contexts help more, and cost more to write.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a question and compare the bare chunks with the contextual ones. Start with the City 3 weight question; then try "How many days does a bike take to arrive?", the one case where context made the ranking worse.' },
      { type: 'viz', id: 'contextual' },
    ],
    code: [
      { type: 'p', text: 'The playground has the sentence chunks (`ai.sentenceChunks()`), Anthropic\u2019s prompt (`ai.situatePrompt`) and the 12 questions (`ai.chunkQuestions`).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ctx-one',
            title: 'Write a context for one chunk',
            description: 'Send the whole document and one chunk; get one context sentence back.',
            code: `const chunk = ai.sentenceChunks().find((c) => c.id === 'city-folding#2');
const res = await ai.chat({ messages: [{ role: 'user', content: ai.situatePrompt(ai.documents.text(chunk.docId), chunk.text) }] });
console.log('chunk  :', chunk.text);
console.log('context:', res.content);
console.log('tokens : sent', res.usage.input_tokens, '(the whole document!), got', res.usage.output_tokens);
`,
          },
          {
            id: 'ctx-measure',
            title: 'Bare chunks vs contextual chunks',
            description: 'Two BM25 indexes over the same 92 chunks; recall@3 and MRR on 12 questions.',
            code: `const chunks = ai.sentenceChunks();
const build = (text) => ai.bm25(chunks.map((c) => ({ id: c.id, text: text(c) })), { tokenize: ai.searchWordsNoStopwords });
const indexes = {
  bare: build((c) => c.text),
  header: build((c) => c.heading + '. ' + c.text),
  context: build((c) => ai.contextualText(c, ai.situateChunk(c))),
};
for (const [name, index] of Object.entries(indexes)) {
  const rows = ai.chunkQuestions.map((q) => ({ results: index.search(q.query, 20).map((r) => r.id), relevant: q.relevant }));
  const r3 = rows.reduce((s, r) => s + ai.metrics.recallAtK(r.results, r.relevant, 3), 0) / rows.length;
  console.log(name.padEnd(8), 'recall@3', r3.toFixed(3), ' MRR', ai.metrics.meanReciprocalRank(rows).toFixed(3));
}
`,
          },
          {
            id: 'ctx-question',
            title: 'Watch one question move',
            description: 'Top 3 chunks for one question, bare and with context.',
            code: `const chunks = ai.sentenceChunks();
const bare = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
const ctx = ai.bm25(chunks.map((c) => ({ id: c.id, text: ai.contextualText(c, ai.situateChunk(c)) })), { tokenize: ai.searchWordsNoStopwords });
const q = ai.chunkQuestions[1];
console.log(q.query, '→ answer chunk:', q.relevant);
console.log('bare   :', bare.search(q.query, 3).map((r) => r.id));
console.log('context:', ctx.search(q.query, 3).map((r) => r.id));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      { type: 'p', text: '**The cost is paid once, at indexing time, and it is mostly input.** Situating all 92 Acme chunks takes **92** model calls, **34,601** input tokens and **2,386** output tokens. The input is large because every call resends the whole document: the seven Acme documents are only **1,829** tokens together. That is why Anthropic pairs the method with prompt caching: the document is the same prefix for every chunk cut from it. Anthropic estimated the one-time cost at **$1.02** per million document tokens with caching (their September 2024 figure; prices change).' },
      { type: 'p', text: 'The index also grows: the contexts add **2,386** tokens to chunks that total **1,590** on their own.' },
      {
        type: 'table',
        head: ['Option', 'Cost', 'Gain on Acme (keyword MRR)', 'When'],
        rows: [
          ['Bare chunks', 'None', '0.478', 'Chunks that already name their subject'],
          ['Chunk headers (title + heading)', 'None at query time; no model', '0.616', 'Always worth trying first'],
          ['Model-written context', 'One call per chunk, resending the document', '0.708', 'Many chunks lean on their surroundings; re-index when documents change'],
          ['No retrieval at all', 'Whole knowledge base in every prompt', '–', 'Anthropic: knowledge bases under about 200,000 tokens (about 500 pages)'],
        ],
      },
      {
        type: 'callout',
        kind: 'note',
        title: 'Acme is far too small to need any of this',
        text: 'By Anthropic\u2019s own rule of thumb, a 1,829-token knowledge base should simply go into the prompt. The course uses retrieval on Acme because it is small enough to read and check by hand.',
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Adding context to only one index.** Use the same context + chunk text for keyword search and embeddings, or the two retrievers disagree for no good reason.',
          '**Contexts that do not say what the chunk is about.** "This is a sentence from a document" adds nothing; name the document, section and subject.',
          '**Forgetting identical chunks.** "Confidential." exists twice; pass the position so the context is right.',
          '**Not re-indexing when documents change.** A context written for last year\u2019s handbook may now be wrong.',
          '**Paying for model contexts before trying headers.** Headers alone took Acme\u2019s MRR from 0.478 to 0.616 for free.',
          '**Judging by Anthropic\u2019s numbers instead of your own.** Measure failure rate on your questions; ours improved 8 of 12 and worsened 1.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Cutting documents into small chunks removes the subject: "Folded, it measures…" never says "City 3".',
          'Contextual retrieval: a model writes a short context per chunk from the whole document; index context + chunk for keyword search and embeddings.',
          'On Acme\u2019s 12 questions, contextual BM25 raised MRR from 0.478 to 0.708 and found an answer chunk in the top 3 for 12 of 12 (from 8).',
          'Cheaper first step: chunk headers (title + heading) with no model call (MRR 0.616 here).',
          'Cost: one model call per chunk, each resending its document; prompt caching makes that affordable.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ctx-why',
      type: 'predict',
      difficulty: 'easy',
      title: 'Why the answer chunk is hard to find',
      task: 'Why does keyword search struggle to find "Folded, it measures 80 × 40 × 70 cm and weighs 17 kg including the battery." for the question "How much does the City 3 weigh when folded?"',
      expected: 'The cause.',
      options: [
        { text: 'The chunk never names the City 3; that was in the title and the previous sentence', correct: true, why: 'Cutting removed the subject; the question\u2019s rarest words ("city", "3") are missing from the chunk.' },
        { text: 'BM25 cannot read numbers', why: 'BM25 matches numbers as words; "3" is a search word here.' },
        { text: 'The chunk is too long', why: 'It is one sentence; length is not the issue.' },
      ],
      hints: ['Which question words appear in the chunk?'],
      solution: { explanation: 'Only "folded" matches. The context sentence adds "City 3" back, and the chunk rises from third to first.' },
    },
    {
      id: 'ctx-failure',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Failure rate reduction',
      task: 'With the top 5 chunks, the failure rate is 25% for bare chunks and 8.3% (exactly 1/12) for contextual chunks. By what fraction did it fall? Give 3 decimals.',
      expected: 'A fraction between 0 and 1.',
      answer: 0.667,
      tolerance: 0.001,
      verify: async () => {
        const r = await chunkRuns(5);
        return (1 - r.raw.recall - (1 - r.context.recall)) / (1 - r.raw.recall);
      },
      hints: ['(old − new) / old.'],
      solution: { explanation: '(0.25 − 0.0833) / 0.25 = **0.667**: a 67% reduction. Failure rate is 1 − recall@5: 0.75 → 0.917 recall.' },
    },
    {
      id: 'ctx-anthropic',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Read Anthropic\u2019s numbers',
      task: 'Anthropic reported a baseline failure rate of 5.7% (1 − recall@20) and 2.9% with contextual embeddings plus contextual BM25. What relative reduction is that? Give 3 decimals.',
      expected: 'About a half.',
      answer: 0.491,
      tolerance: 0.001,
      verify: () => (5.7 - 2.9) / 5.7,
      hints: ['(5.7 − 2.9) / 5.7.'],
      solution: { explanation: '2.8 / 5.7 = **0.491**, which Anthropic rounded to 49%. Relative reductions sound large; the absolute change is 2.8 percentage points.' },
    },
    {
      id: 'ctx-design',
      type: 'design',
      difficulty: 'medium',
      title: 'One context, two indexes',
      task: 'Your system uses hybrid search (BM25 + embeddings). Where should the chunk context go?',
      expected: 'Which indexes get the context.',
      options: [
        { text: 'Into both: index context + chunk for BM25 and for the embeddings', correct: true, why: 'Anthropic\u2019s best result combined contextual embeddings with contextual BM25. The same text keeps the two retrievers consistent.' },
        { text: 'Only into the embeddings; BM25 needs exact words', why: 'The context adds exactly the words BM25 is missing ("City 3"); keyword search gained most here.' },
        { text: 'Only into the prompt at answer time', why: 'Then it cannot help retrieval, which is where the chunk was being missed.' },
      ],
      hints: ['Which retriever gained more on Acme?'],
      solution: { explanation: 'Both. Contextual BM25 and contextual embeddings each helped, and Anthropic\u2019s largest gain came from using both.' },
    },
    {
      id: 'ctx-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Build a contextual index',
      task: 'Write `buildContextualIndex(chunks)` that returns an `ai.bm25` index (with `ai.searchWordsNoStopwords`) whose document text is the simulated context followed by the chunk: use `ai.contextualText(c, ai.situateChunk(c))`. Keep each chunk\u2019s `id`.',
      expected: 'The City 3 weight question finds its answer chunk first; 12 of 12 questions have an answer chunk in the top 3.',
      starter: `function buildContextualIndex(chunks) {
  // your code here
  return ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });
}

const index = buildContextualIndex(ai.sentenceChunks());
console.log(index.search('How much does the City 3 weigh when folded?', 3));
`,
      checkCode: `if (typeof buildContextualIndex !== 'function') ai.check('defines buildContextualIndex()', false, 'Define buildContextualIndex(chunks).');
else {
  const index = buildContextualIndex(ai.sentenceChunks());
  const first = index.search('How much does the City 3 weigh when folded?', 1)[0];
  ai.checkEqual('City 3 weight: answer chunk first', first && first.id, 'city-folding#2');
  const hits = ai.chunkQuestions.filter((q) => index.search(q.query, 3).some((r) => q.relevant.includes(r.id))).length;
  ai.checkEqual('answer chunk in the top 3 for every question', hits, 12);
}`,
      hints: ['Only the `text` changes; keep `id: c.id`.', '`text: ai.contextualText(c, ai.situateChunk(c))`.'],
      solution: {
        code: `function buildContextualIndex(chunks) {
  return ai.bm25(chunks.map((c) => ({ id: c.id, text: ai.contextualText(c, ai.situateChunk(c)) })), { tokenize: ai.searchWordsNoStopwords });
}

const index = buildContextualIndex(ai.sentenceChunks());
console.log(index.search('How much does the City 3 weigh when folded?', 3));
`,
        explanation: 'Indexing context + chunk is the whole technique at query time. Everything expensive (writing the contexts) happened before.',
      },
    },
    {
      id: 'ctx-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The context that never reaches the index',
      task: 'This code writes a context for every chunk, but search results are identical to bare chunks. Fix it.',
      expected: 'The City 3 weight question finds its answer chunk first.',
      starter: `const chunks = ai.sentenceChunks().map((c) => ({ ...c, context: ai.situateChunk(c) }));
const index = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.text })), { tokenize: ai.searchWordsNoStopwords });

console.log(index.search('How much does the City 3 weigh when folded?', 3).map((r) => r.id));
`,
      checkCode: `const first = index.search('How much does the City 3 weigh when folded?', 1)[0];
ai.checkEqual('City 3 weight: answer chunk first', first && first.id, 'city-folding#2');
const tyre = index.search('What tyre pressure should I use on the City 3?', 3).map((r) => r.id);
ai.check('tyre question: answer chunk in the top 3', tyre.includes('city-tyres#1'), 'Index the context together with the chunk.');`,
      hints: ['What text does the BM25 index see?'],
      solution: {
        code: `const chunks = ai.sentenceChunks().map((c) => ({ ...c, context: ai.situateChunk(c) }));
const index = ai.bm25(chunks.map((c) => ({ id: c.id, text: c.context + ' ' + c.text })), { tokenize: ai.searchWordsNoStopwords });

console.log(index.search('How much does the City 3 weigh when folded?', 3).map((r) => r.id));
`,
        explanation: 'The contexts were stored on each chunk but the index was built from `c.text` alone. A common mistake when the context is kept as metadata: it must be part of the indexed text.',
      },
    },
  ],

  quiz: [
    {
      question: 'What problem does contextual retrieval solve?',
      options: [
        { text: 'Chunks cut from a document no longer say what they are about, so searches that name the subject miss them', correct: true, explain: '"Folded, it measures…" never says "City 3".' },
        { text: 'Documents are too long to embed', explain: 'That is why we chunk; contextual retrieval fixes a side effect of chunking.' },
        { text: 'The model forgets earlier messages in a chat', explain: 'That is a context-window or memory issue, handled by query rewriting or memory.' },
      ],
    },
    {
      question: 'When are chunk contexts written?',
      options: [
        { text: 'Once, at indexing time, one model call per chunk', correct: true, explain: 'Questions are answered with no extra calls; the cost is paid ahead of time.' },
        { text: 'For every question, before searching', explain: 'That would be a query-time technique like query rewriting.' },
        { text: 'Only when a search finds nothing', explain: 'Contexts must be in the index before searching.' },
      ],
    },
    {
      question: 'Why does Anthropic\u2019s method rely on prompt caching?',
      options: [
        { text: 'Every chunk\u2019s call resends the whole document, which is the same prefix for all chunks of that document', correct: true, explain: 'On Acme, 92 calls sent 34,601 input tokens for a 1,829-token collection.' },
        { text: 'Because contexts must be cached in the vector database', explain: 'The contexts are stored with the chunks; caching is about the repeated prompt.' },
        { text: 'Because caching makes the model more accurate', explain: 'Caching saves cost and time, not accuracy.' },
      ],
    },
    {
      question: 'On Acme\u2019s 12 questions, what did contextual BM25 change?',
      options: [
        { text: 'MRR from 0.478 to 0.708; an answer chunk in the top 3 for 12 of 12 instead of 8, with one question slightly worse', correct: true, explain: 'Eight improved, three were unchanged and one dropped from rank 1 to 2.' },
        { text: 'Nothing, because BM25 ignores extra words', explain: 'BM25 uses every word in the indexed text; the context adds the missing ones.' },
        { text: 'Every question reached rank 1', explain: 'MRR 0.708 means several answer chunks are still second or third.' },
      ],
    },
    {
      question: 'What is the cheapest thing to try before model-written contexts?',
      options: [
        { text: 'Prepend the document title and section heading to each chunk', correct: true, explain: 'No model call; on Acme it raised keyword MRR from 0.478 to 0.616.' },
        { text: 'Make every chunk one word long', explain: 'Smaller chunks lose even more context.' },
        { text: 'Remove all headings from the documents', explain: 'Headings are part of the context you want to keep.' },
      ],
    },
  ],

  checks: [
    {
      id: 'weight-bare',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const top = d.searchChunks(WEIGHT, { k: 3 });
        return [d.chunkById.get(top[0].id).text, ids(top).indexOf('city-folding#2') + 1];
      },
      expected: ['The City 3 has three assist levels: Eco, Normal and Boost.', 3],
    },
    {
      id: 'weight-worked',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const q = tokenizeNoStopwords(WEIGHT);
        const chunk = new Set(tokenizeNoStopwords(d.chunkById.get('city-folding#2').text));
        return [q, q.filter((w) => chunk.has(w)), ids(d.searchChunks(WEIGHT, { k: 5 })).indexOf('city-folding#2') + 1, d.searchChunks(WEIGHT, { index: 'context', k: 1 })[0].id];
      },
      expected: [['much', 'city', '3', 'weigh', 'folded'], ['folded'], 3, 'city-folding#2'],
    },
    {
      id: 'pronoun-chunks',
      compute: async () => {
        const d = await loadBetterRetrieval();
        return [d.chunks.length, d.chunks.filter((c) => /\b(it|they|this|these)\b/i.test(c.text)).length, d.chunks.filter((c) => c.text === 'Confidential.').map((c) => c.id)];
      },
      expected: [92, 9, ['salary-engineering#1', 'salary-support#1']],
    },
    {
      id: 'context-tokens',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const c = d.chunkById.get('city-folding#2');
        return [situateChunk(c), d.tokens([situateChunk(c)]), d.tokens([c.text])];
      },
      expected: ['This chunk is from "Acme City 3 Owner’s Manual", section "Folding the bike" (page 4).', 26, 23],
    },
    {
      id: 'index-table',
      compute: async () => {
        const r = await chunkRuns(3);
        return [r.raw.recall, r.raw.mrr, r.vRaw.recall, r.vRaw.mrr, r.heading.recall, r.heading.mrr, r.context.recall, r.context.mrr, r.vContext.recall, r.vContext.mrr];
      },
      expected: [0.625, 0.478, 0.5, 0.477, 0.75, 0.616, 0.917, 0.708, 0.75, 0.715],
      tolerance: 0.0005,
    },
    {
      id: 'heading-vector',
      compute: async () => {
        const d = await loadBetterRetrieval();
        const e = evaluateRuns(CASES, (q) => ids(d.searchChunks(q, { index: 'heading', method: 'vector', k: 20 })), 3);
        return [e.recall, e.mrr];
      },
      expected: [0.583, 0.644],
      tolerance: 0.0005,
    },
    {
      id: 'per-question',
      compute: async () => {
        const r = await chunkRuns(3);
        const better = r.context.rr.filter((x, i) => x > r.raw.rr[i]).length;
        const same = r.context.rr.filter((x, i) => x === r.raw.rr[i]).length;
        const worse = CHUNK_QUESTIONS.filter((_, i) => r.context.rr[i] < r.raw.rr[i]);
        const iw = CHUNK_QUESTIONS.indexOf(worse[0]);
        return [r.raw.hits, r.context.hits, better, same, worse.map((q) => q.query), r.raw.rr[iw], r.context.rr[iw], r.context.top[iw]];
      },
      expected: [8, 12, 8, 3, ['How many days does a bike take to arrive?'], 1, 0.5, 'faq-shipping#1'],
    },
    {
      id: 'failure-rate',
      compute: async () => {
        const r = await chunkRuns(5);
        const a = 1 - r.raw.recall;
        const b = 1 - r.context.recall;
        return [a, b, (a - b) / a];
      },
      expected: [0.25, 0.0833, 0.667],
      tolerance: 0.0005,
    },
    {
      id: 'anthropic-numbers',
      compute: () => [(5.7 - 3.7) / 5.7, (5.7 - 2.9) / 5.7, (5.7 - 1.9) / 5.7],
      expected: [0.35, 0.49, 0.67],
      tolerance: 0.005,
    },
    {
      id: 'situate-cost',
      compute: async () => {
        const all = await situateAll();
        return [all.calls, all.input, all.output, all.wrong.map((w) => w.id), all.wrong[0].got.includes('Engineering salary bands')];
      },
      expected: [92, 34601, 2386, ['salary-support#1'], true],
    },
    {
      id: 'corpus-size',
      compute: async () => {
        const d = await loadBetterRetrieval();
        return [d.tokens(ACME_DOCUMENTS.map((x) => documentAsText(x.id))), d.tokens(d.chunks.map((c) => c.text))];
      },
      expected: [1829, 1590],
    },
  ],
};
