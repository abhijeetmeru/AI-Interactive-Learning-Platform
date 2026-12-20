// Lesson #19 — Chunking Strategies.

import { chunkFixed, chunkSentences, chunkHeadings, wordSpans } from '../../engine/chunking.js';
import { documentAsText } from '../acme/corpus.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const HANDBOOK = documentAsText('handbook');
/** Eight facts from the handbook, each with the heading it sits under. */
export const FACTS = Object.freeze([
  ['24 days', 'Annual leave'],
  ['6 unused days', 'Annual leave'],
  ['10 days of paid sick', 'Sick leave'],
  ['12 days of paid leave', 'Leave for interns'],
  ['26 weeks', 'Parental leave'],
  ['two days per week', 'Remote work'],
  ['₹1,200 per day', 'Expense claims'],
  ['30 days', 'Expense claims'],
]);
const strategies = () => ({
  'fixed 30/0': chunkFixed(HANDBOOK, { size: 30 }),
  'fixed 60/0': chunkFixed(HANDBOOK, { size: 60 }),
  'fixed 60/10': chunkFixed(HANDBOOK, { size: 60, overlap: 10 }),
  'sentence 60': chunkSentences(HANDBOOK, { maxWords: 60 }),
  heading: chunkHeadings(HANDBOOK),
});
const stats = (chunks) => ({
  chunks: chunks.length,
  split: FACTS.filter(([f]) => !chunks.some((k) => k.text.includes(f))).length,
  withHeading: FACTS.filter(([f, h]) => chunks.some((k) => k.text.includes(f) && k.text.includes(h))).length,
  midSentence: chunks.filter((k) => !/[.!?]$/.test(k.text)).length,
});
/** Number of fixed-size chunks for n words. */
const countChunks = (n, size, overlap) => (n <= size ? 1 : Math.ceil((n - size) / (size - overlap)) + 1);
const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

export default {
  id: 'chunking-strategies',
  topic: 19,
  title: 'Chunking Strategies',
  track: 'rag',
  level: 'beginner',
  module: 4,
  minutes: 30,
  summary: 'Documents are too long to embed or to paste into a prompt whole, so we cut them into chunks. How you cut decides whether a fact stays with its context, how many vectors you store, and whether the right passage can be found at all.',
  objectives: [
    'Compare fixed-size, sentence-based and heading-based chunking.',
    'Explain overlap, and compute its cost in chunks and tokens.',
    'Choose a strategy for a given document type and measure it.',
  ],
  prerequisites: ['embeddings', 'cosine-similarity'],
  related: ['embeddings', 'vector-databases', 'parent-child-chunking', 'contextual-retrieval', 'document-parsing', 'citations', 'recall-at-k'],
  keyTerms: [
    { term: 'chunk', definition: 'A piece of a document — a few sentences or a section — that is embedded, stored and retrieved as one unit.' },
    { term: 'chunk size', definition: 'How long each chunk is, usually counted in tokens or words.' },
    { term: 'overlap', definition: 'Text repeated at the end of one chunk and the start of the next, so a sentence cut at a boundary still appears whole somewhere.' },
    { term: 'fixed-size chunking', definition: 'Cutting every N words or tokens regardless of the text\u2019s structure.' },
    { term: 'structure-aware chunking', definition: 'Cutting at natural boundaries — sentences, paragraphs, headings — so each chunk is a coherent unit.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Acme\u2019s employee handbook runs to 100 pages. To let people search it you cut it into passages of about 300 words. Cut carelessly, and "Interns get 12 days of paid leave" might land in one passage while the heading "Leave for interns" ends up in the previous one — the passage that has the answer no longer says what it\u2019s about.' },
      { type: 'p', text: 'So you make each cut at a sensible place, and add a little [[overlap]] so a sentence at a boundary appears whole somewhere. Cutting a long document into passages like this is **chunking**.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'We count words here for simplicity. Embedding models and prompts are limited in tokens (the model in this course truncates beyond 256 word pieces), so production systems usually size chunks in tokens.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Each [[chunk]] becomes one embedding and one search result ([Embeddings](#/lesson/embeddings)). Three common ways to cut:' },
      {
        type: 'table',
        head: ['Strategy', 'How', 'Strength', 'Weakness'],
        rows: [
          ['[[fixed-size chunking|Fixed size]]', 'Every N words, optional [[overlap]]', 'Simple, predictable sizes', 'Cuts through sentences and sections'],
          ['Sentences', 'Whole sentences grouped up to a size limit', 'No broken sentences', 'Headings are not kept; facts lose their topic'],
          ['Headings / sections', 'One chunk per section, heading included', 'Each chunk is a coherent topic with its title', 'Sizes vary; long sections may need splitting'],
        ],
      },
      { type: 'p', text: '[[structure-aware chunking|Structure-aware chunking]] — using sentences, paragraphs or headings — needs the document\u2019s structure. That is why [parsing documents](#/lesson/document-parsing) well matters before chunking.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Embedding limits.** Models accept limited input; a 100-page document can\u2019t be one vector — and one vector for many topics blurs them all together.',
          '**Precision.** A small chunk about leave policy matches a leave question strongly; a whole handbook matches everything weakly.',
          '**Prompt budget.** Only a few passages fit in the prompt next to the question ([Context Windows](#/lesson/context-windows)). Retrieving 5 focused chunks beats pasting everything.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Eight facts from the Acme handbook are checked in five chunkings. For each fact we ask: is it in one chunk **together with its section heading** (e.g. "Parental leave")? Which strategy keeps all eight facts with their headings and also never ends mid-sentence?',
        checkId: 'strategies',
        options: [
          { text: 'Fixed 60 words with 10 words overlap', explain: 'It keeps all eight with their headings (thanks to the overlap) but 5 of its 7 chunks end mid-sentence.' },
          { text: 'Sentence-based chunks of up to 60 words', explain: 'No chunk ends mid-sentence, but the headings are dropped: only 4 of 8 facts stay with theirs.' },
          { text: 'One chunk per heading', correct: true, explain: 'All eight facts with their headings, and every chunk ends at a sentence end. For well-structured documents it is hard to beat.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Results on the 319-word handbook (390 tokens), measured by the same engine as the visualization:' },
      {
        type: 'table',
        head: ['Strategy', 'Chunks', 'Facts split across chunks', 'Fact + heading together', 'Chunks ending mid-sentence'],
        rows: [
          ['Fixed 30 words, no overlap', '11', '1', '5 of 8', '9'],
          ['Fixed 60, no overlap', '6', '1', '6 of 8', '4'],
          ['Fixed 60, overlap 10', '7', '0', '8 of 8', '5'],
          ['Sentences up to 60 words', '6', '0', '4 of 8', '0'],
          ['One chunk per heading', '6', '0', '8 of 8', '0'],
        ],
      },
      { type: 'label', kind: 'precomputed' },
      { type: 'p', text: '**Overlap is not free.** Repeated text is embedded, stored and searched twice:' },
      {
        type: 'worked',
        title: 'The price of overlap',
        checkId: 'overlap-cost',
        steps: [
          { text: 'The handbook is 390 tokens. Fixed 60 words, no overlap: tokens stored', value: '390' },
          { text: 'Overlap 10 words: chunks and tokens stored', value: '7 chunks, 465 tokens (+19%)' },
          { text: 'Overlap 30 words: chunks and tokens stored', value: '10 chunks, 713 tokens (+83%)' },
        ],
        result: 'A small overlap fixes most boundary problems cheaply; a big one multiplies storage and can return near-duplicate results.',
      },
      { type: 'p', text: '**How many chunks?** With a chunk size S and overlap O the window moves forward S − O words each time, so for N words (N > S) there are ⌈(N − S) / (S − O)⌉ + 1 chunks. For N = 319, S = 60, O = 10: ⌈259 / 50⌉ + 1 = 6 + 1 = 7. ✓' },
      {
        type: 'list',
        items: [
          '**Size trade-off.** Small chunks match precisely but lose context and need more of them in the prompt; large chunks keep context but dilute the match and waste prompt space.',
          '**Keep the heading with the text.** If the heading is lost, add it back to the chunk ([Contextual Retrieval](#/lesson/contextual-retrieval)) — or search small chunks but return the whole section ([Parent-Child Chunking](#/lesson/parent-child-chunking)).',
          '**Keep metadata** (document, page, section) with each chunk — you need it for citations and filters.',
          '**Test it.** Run real questions and check the right chunk comes back ([Recall@k](#/lesson/recall-at-k)); there is no universally best size.',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Cut the handbook three ways. Step through fixed-size chunks with and without overlap, then switch to sentences and headings. Look for the amber, striped text (overlap) and for sentences cut in half.' },
      { type: 'viz', id: 'chunking' },
    ],
    code: [
      { type: 'p', text: '`ai.chunk.fixed`, `ai.chunk.sentences` and `ai.chunk.headings` are the same functions the visualization uses.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ch-compare',
            title: 'Compare the strategies',
            description: 'Chunk counts, tokens stored and a sample of each.',
            code: `const text = ai.documents.text('handbook');
const strategies = {
  'fixed 60/0': ai.chunk.fixed(text, { size: 60 }),
  'fixed 60/10': ai.chunk.fixed(text, { size: 60, overlap: 10 }),
  'sentences 60': ai.chunk.sentences(text, { maxWords: 60 }),
  'headings': ai.chunk.headings(text),
};
console.log('document:', ai.countTokens(text), 'tokens');
for (const [name, chunks] of Object.entries(strategies)) {
  const tokens = chunks.reduce((n, c) => n + ai.countTokens(c.text), 0);
  const midSentence = chunks.filter((c) => !/[.!?]$/.test(c.text)).length;
  console.log(name.padEnd(13), chunks.length, 'chunks,', tokens, 'tokens stored,', midSentence, 'end mid-sentence');
}
`,
          },
          {
            id: 'ch-fact',
            title: 'Does the fact stay with its heading?',
            description: 'Find the chunk holding a fact and check it mentions the topic.',
            code: `const text = ai.documents.text('handbook');
const fact = '26 weeks', topic = 'Parental leave';
for (const [name, chunks] of [['fixed 30', ai.chunk.fixed(text, { size: 30 })], ['fixed 60/10', ai.chunk.fixed(text, { size: 60, overlap: 10 })], ['sentences', ai.chunk.sentences(text, { maxWords: 60 })], ['headings', ai.chunk.headings(text)]]) {
  const holder = chunks.find((c) => c.text.includes(fact));
  console.log(name.padEnd(12), holder ? (holder.text.includes(topic) ? 'fact + topic together' : 'fact WITHOUT its topic') : 'fact split across chunks');
}
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — fixed-size chunking with overlap:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const stride = size - overlap;
for (let i = 0; i < words.length; i += stride) {
  chunks.push(words.slice(i, i + size).join(' '));
  if (i + size >= words.length) break;
}`,
        notes: [
          { line: 1, text: 'Each new chunk starts `size − overlap` words after the previous one, so `overlap` words repeat.' },
          { line: 3, text: 'Slice a window of `size` words (the last window may be shorter).' },
          { line: 4, text: 'Stop once a chunk reaches the end — otherwise you\u2019d emit tiny trailing chunks that are pure overlap. Overlap must be smaller than the size, or the window never advances.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Document type', 'Good starting point'],
        rows: [
          ['Well-structured handbooks, policies, manuals', 'One chunk per section (split long sections), heading included'],
          ['FAQs', 'One chunk per question-and-answer'],
          ['Support tickets, short messages', 'Whole item per chunk'],
          ['Long unstructured prose, transcripts', 'Fixed-size with 10–20% overlap, or sentence-aware windows'],
          ['Tables, code, PDFs with columns', 'Parse first, then chunk by element ([Document Parsing](#/lesson/document-parsing))'],
        ],
      },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'These are starting points to test, not rules: measure retrieval on your own questions before settling.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Chunking by characters** and cutting words and sentences in half.',
          '**Dropping the headings** — facts lose their topic.',
          '**Huge overlap** (50%) that doubles storage and returns near-duplicates.',
          '**Overlap ≥ chunk size**, so the window never advances (an infinite loop in naive code).',
          '**Losing metadata** — then you can\u2019t cite, filter or show the page.',
          '**Never testing** — "300 words" copied from a blog post isn\u2019t evidence for your documents.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Chunks are the units that get embedded, stored, retrieved and cited.',
          'Fixed-size chunking is simple but cuts through sentences; structure-aware chunking keeps coherent units.',
          'Overlap protects boundaries at a storage cost — about +19% for 10 words in our example, +83% for 30.',
          'Keep headings and metadata with each chunk, and choose the strategy by testing retrieval on real questions.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ch-count-simple',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How many chunks?',
      task: 'A 1,000-word document is cut into fixed chunks of 100 words with **no overlap**. How many chunks?',
      expected: 'A whole number.',
      answer: 10,
      tolerance: 0,
      verify: () => chunkFixed(words(1000), { size: 100 }).length,
      hints: ['1,000 ÷ 100.'],
      solution: { explanation: '**10** chunks.' },
    },
    {
      id: 'ch-which-strategy',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which strategy for an FAQ?',
      task: 'The Acme customer FAQ has 5 questions, each followed by a short answer. What is the most natural chunking?',
      expected: 'The best fit.',
      options: [
        { text: 'One chunk per question-and-answer', correct: true, why: 'Each pair is a self-contained unit; a question matches its own answer.' },
        { text: 'Fixed 20-word chunks', why: 'Would split answers and separate them from their questions.' },
        { text: 'The whole FAQ as one chunk', why: 'Five topics blurred into one vector.' },
      ],
      hints: ['What is the natural unit?'],
      solution: { explanation: 'Use the document\u2019s own structure.' },
    },
    {
      id: 'ch-count-overlap',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Chunks with overlap',
      task: 'A 1,000-word document is cut into chunks of 100 words with an **overlap of 20**. How many chunks? (Use ⌈(N − S) / (S − O)⌉ + 1.)',
      expected: 'A whole number.',
      answer: 13,
      tolerance: 0,
      verify: () => chunkFixed(words(1000), { size: 100, overlap: 20 }).length,
      hints: ['The window advances 100 − 20 = 80 words each time.', '(1000 − 100) / 80 = 11.25 → round up to 12, then add 1.'],
      solution: { explanation: '⌈900 / 80⌉ + 1 = 12 + 1 = **13** chunks.' },
    },
    {
      id: 'ch-overlap-cost',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Overlap storage cost',
      task: 'In the handbook example, fixed 60-word chunks with a **30-word overlap** store 713 tokens of text for a 390-token document. By what percentage does storage grow? (Round to a whole number.)',
      expected: 'A percentage.',
      answer: 83,
      tolerance: 0.6,
      verify: async () => {
        const tk = await loadRealTokenizer();
        const stored = chunkFixed(HANDBOOK, { size: 60, overlap: 30 }).reduce((n, c) => n + tk.count(c.text), 0);
        return Math.round(((stored - tk.count(HANDBOOK)) / tk.count(HANDBOOK)) * 100);
      },
      hints: ['(713 − 390) / 390.'],
      solution: { explanation: '323 / 390 ≈ **83%** more text to embed and store.' },
    },
    {
      id: 'ch-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the chunker',
      task: 'Write `chunkWords(text, size, overlap)` returning an array of strings: windows of `size` words moving forward `size − overlap` words at a time, stopping once a window reaches the end of the text. Throw a `RangeError` if `overlap >= size`.',
      expected: 'chunkWords("a b c d e f g h i j", 4, 1) → ["a b c d", "d e f g", "g h i j"].',
      starter: `function chunkWords(text, size, overlap) {
  // your code here
}

console.log(chunkWords('a b c d e f g h i j', 4, 1));
`,
      checkCode: `if (typeof chunkWords !== 'function') ai.check('defines chunkWords()', false, 'Define function chunkWords(text, size, overlap).');
else {
  ai.checkEqual('with overlap', chunkWords('a b c d e f g h i j', 4, 1), ['a b c d', 'd e f g', 'g h i j']);
  ai.checkEqual('no overlap', chunkWords('a b c d e', 2, 0), ['a b', 'c d', 'e']);
  ai.checkEqual('short text is one chunk', chunkWords('a b', 5, 1), ['a b']);
  let err; try { chunkWords('a b c', 3, 3); } catch (e) { err = e; }
  ai.check('overlap >= size is rejected', err instanceof RangeError, 'Throw a RangeError.');
  const text = ai.documents.text('handbook');
  ai.checkEqual('same chunk count as the engine', chunkWords(text, 60, 10).length, ai.chunk.fixed(text, { size: 60, overlap: 10 }).length);
}`,
      hints: ['const words = text.split(/\\s+/).filter(Boolean);', 'Step with i += size - overlap; slice(i, i + size).join(" ").', 'Break after pushing a chunk if i + size >= words.length.'],
      solution: {
        explanation: 'Guard the arguments first: an overlap as large as the size would make the loop stand still.',
        code: `function chunkWords(text, size, overlap) {
  if (overlap >= size) throw new RangeError('overlap must be smaller than size');
  const words = text.split(/\\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += size - overlap) {
    chunks.push(words.slice(i, i + size).join(' '));
    if (i + size >= words.length) break;
  }
  return chunks;
}

console.log(chunkWords('a b c d e f g h i j', 4, 1));
`,
      },
    },
    {
      id: 'ch-fix-tail',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the end of the document is never indexed',
      task: 'Users can\u2019t find anything from the last paragraph of long documents. `chunkWords` only emits **full** windows, so leftover words at the end are dropped. Fix it so the final (possibly shorter) chunk is kept, without emitting a chunk that is only overlap.',
      expected: 'chunkWords("a b c d e", 2, 0) → ["a b", "c d", "e"]; chunkWords("a b c d e f g h i j", 4, 1) → ["a b c d", "d e f g", "g h i j"].',
      starter: `function chunkWords(text, size, overlap) {
  const words = text.split(/\\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i + size <= words.length; i += size - overlap) {
    chunks.push(words.slice(i, i + size).join(' '));
  }
  return chunks;
}

console.log(chunkWords('a b c d e', 2, 0));
`,
      checkCode: `if (typeof chunkWords !== 'function') ai.check('defines chunkWords()', false, 'Keep the function name.');
else {
  ai.checkEqual('the last word is kept', chunkWords('a b c d e', 2, 0), ['a b', 'c d', 'e']);
  ai.checkEqual('with overlap, no tail that is only overlap', chunkWords('a b c d e f g h i j', 4, 1), ['a b c d', 'd e f g', 'g h i j']);
  ai.checkEqual('text shorter than one chunk', chunkWords('a b', 5, 1), ['a b']);
  const text = ai.documents.text('handbook');
  const joined = chunkWords(text, 60, 10).join(' ');
  ai.check('the last words of the handbook are indexed', joined.includes('department head'), 'The final words of the document are missing.');
}`,
      hints: ['The loop condition i + size <= words.length skips the last partial window.', 'Loop while i < words.length, push the window, and break once it reaches the end.'],
      solution: {
        explanation: 'The `<=` condition required a full window. Iterate over every start position instead and stop right after the window that reaches the end.',
        code: `function chunkWords(text, size, overlap) {
  const words = text.split(/\\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += size - overlap) {
    chunks.push(words.slice(i, i + size).join(' '));
    if (i + size >= words.length) break;
  }
  return chunks;
}

console.log(chunkWords('a b c d e', 2, 0));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Why add overlap between fixed-size chunks?',
      options: [
        { text: 'So a sentence or fact cut at a boundary still appears whole in one chunk', correct: true, explain: 'It protects boundaries.' },
        { text: 'To make the index smaller', explain: 'Overlap makes it larger.' },
        { text: 'To speed up embedding', explain: 'More text means more embedding work.' },
      ],
    },
    {
      question: 'What is the main risk of sentence-based chunks that omit headings?',
      options: [
        { text: 'A fact may be separated from its topic, so the chunk no longer says what it is about', correct: true, explain: 'In our test only 4 of 8 facts stayed with their headings.' },
        { text: 'Sentences are too short to embed', explain: 'Length isn\u2019t the issue.' },
        { text: 'They cannot be searched', explain: 'They can; the context is what is missing.' },
      ],
    },
    {
      question: 'How should you decide on the chunk size?',
      options: [
        { text: 'Test retrieval on real questions and choose what finds the right passages', correct: true, explain: 'There is no universal best.' },
        { text: 'Always 300 words', explain: 'A number from an article, not from your documents.' },
        { text: 'As large as the embedding model allows', explain: 'Large chunks dilute the match.' },
      ],
    },
    {
      question: 'What goes wrong if overlap is greater than or equal to the chunk size?',
      options: [
        { text: 'The window never advances (stride ≤ 0): naive code loops forever or repeats the same chunk', correct: true, explain: 'Validate the arguments.' },
        { text: 'Nothing; overlap is capped automatically', explain: 'Only if you write the check.' },
        { text: 'Chunks become smaller', explain: 'Their size is fixed.' },
      ],
    },
  ],

  checks: [
    {
      id: 'strategies',
      compute: () => {
        const s = strategies();
        return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Object.values(stats(v))]));
      },
      expected: {
        'fixed 30/0': [11, 1, 5, 9],
        'fixed 60/0': [6, 1, 6, 4],
        'fixed 60/10': [7, 0, 8, 5],
        'sentence 60': [6, 0, 4, 0],
        heading: [6, 0, 8, 0],
      },
    },
    {
      id: 'overlap-cost',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const doc = tk.count(HANDBOOK);
        const stored = (o) => chunkFixed(HANDBOOK, { size: 60, overlap: o }).reduce((n, c) => n + tk.count(c.text), 0);
        return [doc, wordSpans(HANDBOOK).length, stored(0), stored(10), chunkFixed(HANDBOOK, { size: 60, overlap: 10 }).length, Math.round(((stored(10) - doc) / doc) * 100), stored(30), chunkFixed(HANDBOOK, { size: 60, overlap: 30 }).length, Math.round(((stored(30) - doc) / doc) * 100)];
      },
      expected: [390, 319, 390, 465, 7, 19, 713, 10, 83],
    },
    { id: 'formula', compute: () => [countChunks(319, 60, 10), chunkFixed(HANDBOOK, { size: 60, overlap: 10 }).length, countChunks(1000, 100, 20)], expected: [7, 7, 13] },
  ],
};
