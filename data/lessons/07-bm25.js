// Lesson #33 — BM25 keyword search.

import { createBM25, tokenizeForSearch, tokenizeNoStopwords, STOPWORDS } from '../../engine/search/bm25.js';
import { traceBM25 } from '../../engine/search/rank-trace.js';
import { loadAcmeSearch } from '../../engine/search/acme-search.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { recallAtK, meanReciprocalRank } from '../../engine/evals/retrieval-metrics.js';

/** The three-passage toy collection used in the hand-worked example. */
const TINY = [
  { id: 'A', text: 'battery error E1042' },
  { id: 'B', text: 'battery charging battery' },
  { id: 'C', text: 'brakes squeal loudly' },
];

/**
 * The term-frequency part of BM25 (the score divided by IDF), measured with the engine itself:
 * one document holds the word `tf` times and is `lengthRatio` × the average length;
 * a second document of filler makes the average length exactly 20 words.
 */
function engineTfFactor(tf, { lengthRatio = 1, k1 = 1.2, b = 0.75 } = {}) {
  const L = 20;
  const len = Math.round(lengthRatio * L);
  const words = (w, n) => Array.from({ length: n }, () => w).join(' ');
  const docs = [
    { id: 'target', text: `${words('x', tf)} ${words('y', len - tf)}` },
    { id: 'filler', text: words('z', 2 * L - len) },
  ];
  const bm = createBM25(docs, { k1, b });
  return bm.explain('x', 0).score / bm.idf('x');
}

/** How many Acme passages contain a word (document frequency), with stopwords removed. */
const docFreq = (docs, word) => docs.filter((d) => tokenizeNoStopwords(d.text).includes(word)).length;

/** Mean Recall@5 and MRR of a BM25 index over the ten judged Acme questions. */
function evaluate(searchFn) {
  let recall = 0;
  const runs = [];
  for (const j of JUDGMENTS) {
    const ids = searchFn(j.query).map((r) => r.id);
    recall += recallAtK(ids, j.relevant, 5);
    runs.push({ results: ids, relevant: j.relevant });
  }
  return { recall: recall / JUDGMENTS.length, mrr: meanReciprocalRank(runs) };
}

const r3 = (x) => Math.round(x * 1000) / 1000;

export default {
  id: 'bm25',
  topic: 33,
  title: 'BM25 Keyword Search',
  track: 'rag',
  level: 'intermediate',
  module: 7,
  minutes: 40,
  summary: 'BM25 ranks documents by the words they share with the query: rare words count more than common ones, repeating a word helps less and less, and long documents are not rewarded just for being long. It finds exact codes and names that meaning-based search can miss, and it misses passages that say the same thing in other words.',
  objectives: [
    'Explain the difference between keyword (lexical) search and meaning-based (vector) search, and when each one wins.',
    'Compute a BM25 score by hand from its three parts: rarity (IDF), a saturating word count (k1) and length normalisation (b).',
    'Describe how an inverted index makes keyword search fast, and how stopwords and the tokenizer change results.',
    'Tune k1 and b and measure the effect on judged queries instead of guessing.',
  ],
  prerequisites: ['embeddings', 'vector-databases'],
  related: ['hybrid-search', 'reranking', 'query-rewriting', 'tokenization', 'recall-at-k'],
  keyTerms: [
    { term: 'keyword search', definition: 'Also called lexical search: finding documents that contain the same words as the query, rather than documents with a similar meaning.' },
    { term: 'search word', definition: 'One unit that keyword search matches on, produced by a tokenizer. In this course: a lower-cased run of letters and digits, so "E1042" becomes "e1042". Not the same thing as a model token.' },
    { term: 'stopword', definition: 'A very common word such as "the", "how" or "can" that says little about a topic and is often removed before keyword search.' },
    { term: 'term frequency', definition: 'How many times a search word appears in one document (written tf).' },
    { term: 'IDF', definition: 'Inverse document frequency: a weight that is high for words found in few documents and low for words found in many. Rare words count more.' },
    { term: 'saturation', definition: 'Diminishing returns on repetition: the second mention of a word adds less than the first, and the score from one word can never exceed a ceiling set by k1.' },
    { term: 'length normalisation', definition: 'Reducing the score of documents longer than average (and raising shorter ones), controlled by b, so long documents do not win just by containing more words.' },
    { term: 'BM25', definition: 'A classic ranking formula for keyword search that adds up, for each query word, IDF times a saturating, length-normalised term frequency.' },
    { term: 'inverted index', definition: 'A map from each word to the list of documents that contain it, so a search only looks at documents sharing at least one word with the query.' },
    { term: 'vocabulary mismatch', definition: 'When the query and the relevant document use different words for the same thing (earn vs salary, engineers vs engineer), so keyword search cannot connect them.' },
    { term: 'stemming', definition: 'Reducing words to a common root (engineers and engineering to engineer) so different forms of a word match. The course tokenizer does not do this.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Searching "error E1042" finds the exact error code, which meaning-based search can miss. Rare words count more than common ones.' },
      { type: 'p', text: 'A rider types *My bike shows error E1042* into Acme\'s help search. The code `E1042` is a label, not a meaning: to a meaning-based search it looks much like `E2001` or `E0307`. A [[keyword search]] does something simpler — it looks for passages that literally contain the word `e1042`. Only 2 of the 29 Acme passages do, so that word is a strong clue, and those two passages come out on top: the error-code table in the Trail 500 manual and support ticket #4471.' },
      { type: 'p', text: 'The formula that turns "shares rare words with the query" into a number is called [[BM25]]. It has no neural network and needs no training, and it remains a common building block of retrieval systems, RAG included.' },
      { type: 'callout', kind: 'reality', title: 'Acme data is fictional', text: 'Acme Cycles, its passages and the error codes are invented for this course. The relevance judgments ("which passages answer this question") were written by the course author and are illustrative, not a benchmark.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'There are two families of search you will combine in a RAG system:' },
      {
        type: 'table',
        head: ['', 'Keyword (lexical) search', 'Meaning-based (vector) search'],
        rows: [
          ['Matches on', 'the same words', 'a similar meaning (nearby embeddings)'],
          ['Finds "E1042", "Trail 500", a person\'s name', 'reliably, if the text contains it', 'sometimes; a code has little meaning to embed'],
          ['Finds "money back" when the text says "refund"', 'no — different words', 'yes — similar meaning'],
          ['Explains its results', 'yes: these words matched, with these weights', 'hard: a closeness score between two lists of numbers'],
          ['Needs', 'a tokenizer and word counts', 'an embedding model and a vector index'],
        ],
      },
      { type: 'p', text: 'BM25 is the most common way to **rank** keyword matches. For a query and a document it adds up one contribution per query word. Each contribution has three ingredients, which this lesson builds one at a time:' },
      {
        type: 'list',
        items: [
          '**Rarity** ([[IDF]]): a word found in few documents is a better clue than one found everywhere.',
          '**Repetition with diminishing returns** ([[saturation]], controlled by `k1`): mentioning the word twice is better than once, but not twice as good.',
          '**Length** ([[length normalisation]], controlled by `b`): a word appearing once in a short passage means more than once in a long one.',
        ],
      },
      { type: 'p', text: 'Before any of that, text has to be split into [[search word|search words]]. This course\'s tokenizer lower-cases the text and keeps runs of letters and digits, so `Error E1042!` becomes `error`, `e1042`. Search words are not the model tokens from [Tokenization](#/lesson/tokenization); they are whole words chosen so that people\'s queries and documents line up.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Vector search is good at meaning, which is exactly why it can be weak at things that have no meaning to speak of:' },
      {
        type: 'list',
        items: [
          '**Codes and identifiers**: error codes, ticket numbers, product SKUs, version numbers, order IDs.',
          '**Names**: people, products, places, internal project names the embedding model never saw.',
          '**Exact phrases the user insists on**: a clause title, a function name, a config key.',
        ],
      },
      { type: 'p', text: 'Try *ticket 4519* on the Acme data. Keyword search puts `ticket-4519` first. Vector search puts the refund ticket (`ticket-4502`) first and does not have ticket #4519 in its top 3 at all — the three tickets "mean" much the same thing, and the number is what tells them apart.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'In this course a typed query that was not precomputed gets an approximate embedding (the real model cannot run offline), so treat the ticket example as illustrative. The principle holds with real models too: identifiers carry little meaning, so embeddings often blur them together. On the preset question "My bike shows error E1042", which has a real precomputed embedding, vector search happens to find the right passages as well.' },
      { type: 'p', text: 'Keyword search is also cheap, needs no model, updates instantly when a document changes, and can explain every result. That is why production systems usually run it **alongside** vector search — the subject of [Hybrid Search](#/lesson/hybrid-search).' },
    ],
    predict: [
      { type: 'p', text: 'A tiny collection of three passages, all exactly three words long:' },
      {
        type: 'table',
        head: ['Passage', 'Text'],
        rows: [['A', 'battery error E1042'], ['B', 'battery charging battery'], ['C', 'brakes squeal loudly']],
      },
      {
        type: 'predict',
        question: 'The query is "E1042 battery". Which passage does BM25 rank first?',
        checkId: 'tiny',
        options: [
          { text: 'A — it contains both query words once', correct: true, explain: '`e1042` appears in only one passage, so it carries a high rarity weight (0.981). `battery` appears in two of the three, so its weight is lower (0.470). A scores 0.981 + 0.470 = 1.451.' },
          { text: 'B — it says "battery" twice', explain: 'Repetition helps, but with diminishing returns: two mentions of a common word give 0.646, less than A gets from the rare code alone.' },
          { text: 'They tie, because each contains two query-word mentions', explain: 'BM25 does not just count mentions. Which word matches, and how rare it is, matters more.' },
          { text: 'C — keyword search always returns something', explain: 'C shares no word with the query, so it scores 0 and is not returned at all.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'We build the formula in four steps. Notation: **N** is the number of documents, **n(q)** the number of documents containing query word q, **tf** the [[term frequency]] (times q appears in this document), **|D|** this document\'s length in search words, and **avgdl** the average document length.' },
      { type: 'p', text: '**Step 1 — rarity (IDF).** A word in every document tells you nothing; a word in one document is a strong clue. BM25 measures rarity with a logarithm of "documents without the word" over "documents with it":' },
      { type: 'math', formula: 'IDF(q) = ln( (N − n(q) + 0.5) / (n(q) + 0.5) + 1 )', explain: 'The 0.5s stop division by zero. The "+ 1" inside the logarithm is a common variant (the one this course uses) that keeps IDF positive; without it, a word in more than half the documents would get a negative weight.' },
      {
        type: 'worked',
        title: 'Rarity on the Acme passages',
        checkId: 'idf-acme',
        steps: [
          { text: 'Acme has N passages (heading plus text, stopwords removed)', value: '29' },
          { text: '`e1042` appears in 2 of them: ln((29 − 2 + 0.5) / 2.5 + 1) = ln(12)', value: 'IDF 2.485' },
          { text: '`days` appears in 10 of them: ln((29 − 10 + 0.5) / 10.5 + 1)', value: 'IDF 1.050' },
          { text: 'A word in no passage at all (n = 0) gets the maximum, ln(60) — but it matches nothing, so it adds nothing', value: 'IDF 4.094' },
        ],
        result: 'A match on the error code is worth more than twice a match on "days". Rarity is measured on *your* collection: "battery" is rare in an HR handbook and common in a bike manual.',
      },
      { type: 'p', text: '**Step 2 — repetition with saturation (k1).** If a passage mentions "battery" five times it is probably more about batteries than one that mentions it once — but not five times more. BM25 replaces the raw count with a curve that rises quickly and then flattens:' },
      { type: 'math', formula: 'tf part = tf · (k1 + 1) / (tf + k1)        (for a document of average length)', explain: 'One mention gives exactly 1. The curve can never exceed k1 + 1, however many times the word is repeated. k1 = 0 means "present or not" only.' },
      {
        type: 'worked',
        title: 'The saturation curve with k1 = 1.2 (average-length document)',
        checkId: 'saturation',
        steps: [
          { text: '1 mention: 1 × 2.2 / (1 + 1.2)', value: '1.000' },
          { text: '2 mentions: 2 × 2.2 / (2 + 1.2)', value: '1.375' },
          { text: '3 mentions', value: '1.571' },
          { text: '5 mentions', value: '1.774' },
          { text: '10 mentions', value: '1.964' },
          { text: 'The ceiling, k1 + 1, never quite reached', value: '2.200' },
        ],
        result: 'Ten mentions are worth less than twice one mention. Stuffing a page with a keyword stops paying off quickly.',
      },
      { type: 'p', text: '**Step 3 — length normalisation (b).** A long passage contains more words, so it matches more queries by chance. BM25 replaces k1 in the denominator with k1 · (1 − b + b · |D| / avgdl). With b = 0, length is ignored; with b = 1, the adjustment is fully proportional to length.' },
      {
        type: 'worked',
        title: 'One mention, in documents of different lengths (k1 = 1.2, b = 0.75)',
        checkId: 'length',
        steps: [
          { text: 'Average length: 2.2 / (1 + 1.2 × (0.25 + 0.75 × 1))', value: '1.000' },
          { text: 'Twice the average: 2.2 / (1 + 1.2 × (0.25 + 0.75 × 2))', value: '0.710' },
          { text: 'Half the average: 2.2 / (1 + 1.2 × (0.25 + 0.75 × 0.5))', value: '1.257' },
          { text: 'Twice the average with b = 0 (length ignored)', value: '1.000' },
        ],
        result: 'The same single mention counts for less in a long passage and more in a short one.',
      },
      { type: 'p', text: '**Step 4 — put it together.** Multiply each word\'s rarity by its length-adjusted, saturating count, and add up over the query words:' },
      { type: 'math', formula: 'score(D, Q) = Σ over query words q of  IDF(q) · tf · (k1 + 1) / ( tf + k1 · (1 − b + b · |D| / avgdl) )', explain: 'Words the document does not contain (tf = 0) contribute 0. This course uses k1 = 1.2 and b = 0.75, which are also common textbook starting values.' },
      {
        type: 'worked',
        title: 'Hand-worked: "E1042 battery" over passages A, B, C',
        checkId: 'tiny',
        steps: [
          { text: 'N = 3, every passage has 3 words, so avgdl = 3 and the length factor is exactly 1', value: 'avgdl 3' },
          { text: 'IDF(e1042), in 1 passage: ln(2.5 / 1.5 + 1)', value: '0.981' },
          { text: 'IDF(battery), in 2 passages: ln(1.5 / 2.5 + 1)', value: '0.470' },
          { text: 'A: e1042 once (tf part 1) + battery once (tf part 1) = 0.981 + 0.470', value: '1.451' },
          { text: 'B: battery twice, tf part 1.375 → 0.470 × 1.375', value: '0.646' },
          { text: 'C: no query word', value: '0 (not returned)' },
        ],
        result: 'A ranks first: one mention of a rare word beats two mentions of a common one. The engine\'s `explain()` gives exactly these numbers.',
      },
      { type: 'p', text: '**The same thing on Acme.** For *My bike shows error E1042* (stopwords removed, so the search words are `bike`, `shows`, `error`, `e1042`):' },
      {
        type: 'worked',
        title: 'Why the error-code table edges out ticket #4471',
        checkId: 'e1042-explain',
        steps: [
          { text: 'Trail 500 "Error codes" passage (39 search words): bike ×1, error ×1, e1042 ×1, each worth 2.352', value: '7.057' },
          { text: 'Ticket #4471 (35 search words): error ×2 and e1042 ×2, each worth 3.397', value: '6.793' },
        ],
        result: 'The ticket repeats the code, but saturation limits how much that helps; the manual matches one more distinct word (bike). Both are relevant — the judgments list both.',
      },
      { type: 'p', text: '**The inverted index: why it is fast.** Scoring every document for every query would be slow on millions of documents. Instead, at indexing time you build an [[inverted index]]: a map from each word to the documents containing it, like the index at the back of a book. At query time you look up only the query words and score only the documents they point to — every other document would score 0 anyway.' },
      {
        type: 'worked',
        title: 'The inverted index for the E1042 query',
        checkId: 'inverted',
        steps: [
          { text: 'Distinct search words in the Acme index (stopwords removed)', value: '553' },
          { text: '`bike` → 2 passages, `shows` → 1, `error` → 2, `e1042` → 2', value: '4 lists' },
          { text: 'Distinct passages on those lists (the only ones scored)', value: '4 of 29' },
          { text: 'Passages never looked at', value: '25' },
        ],
        result: 'Work grows with the length of the lists for the query words, not with the size of the collection. A word in every document has a long list — another reason to drop stopwords.',
      },
      {
        type: 'code',
        lang: 'javascript',
        caption: 'The heart of engine/search/bm25.js (the explain() function, slightly condensed).',
        code: `const idf = (term) => {
  const n = df.get(term) ?? 0;                       // documents containing the word
  return Math.log((N - n + 0.5) / (n + 0.5) + 1);
};

for (const term of new Set(tokenize(query))) {
  const tf = docTerms.filter((t) => t === term).length;
  const norm = k1 * (1 - b + (b * docTerms.length) / avgdl);
  score += tf === 0 ? 0 : (idf(term) * tf * (k1 + 1)) / (tf + norm);
}`,
        notes: [
          { line: 2, text: '`df` (document frequency) is counted once, when the index is built.' },
          { line: 6, text: 'Each distinct query word counts once: repeating a word in the query does not double its weight here.' },
          { line: 8, text: 'Length normalisation: at average length this is just k1.' },
          { line: 9, text: 'The saturating, length-adjusted count, weighted by rarity.' },
        ],
      },
      { type: 'p', text: '**Stopwords.** A [[stopword]] such as "the", "how" or "can" appears in many passages, so its IDF is low — but not zero, and in a small collection a stopword can be rare enough to matter. The course list has 51 such words. Removing them changes the Acme results noticeably:' },
      {
        type: 'worked',
        title: 'Stopwords on the ten judged Acme questions',
        checkId: 'stopwords-eval',
        steps: [
          { text: '"Can I work from home?" with stopwords kept: the cancellation FAQ ("Can I cancel my order? You can cancel…") scores 7.071 and beats the remote-work policy (6.912), matching only on can, i and from', value: 'wrong #1' },
          { text: 'The same question with stopwords removed: search words are only work and home', value: 'remote-work #1' },
          { text: 'MRR over the ten questions, stopwords kept → removed', value: '0.80 → 0.90' },
          { text: 'Mean Recall@5, both ways', value: '0.85' },
        ],
        result: 'Removing stopwords mostly fixes the *order* (a right answer moves up); it does not find passages that were missing. MRR (mean reciprocal rank) is 1 when the first result is always relevant; see [Recall@k](#/lesson/recall-at-k) for the metrics.',
      },
      { type: 'callout', kind: 'warning', title: 'Stopwords can carry meaning', text: 'Removing "not" turns "battery will not charge" into "battery charge". A query like "to be or not to be" vanishes entirely. Some systems use a short stopword list, or none, and rely on IDF to down-weight common words. Test on your own queries.' },
      { type: 'p', text: '**Where keyword search fails: [[vocabulary mismatch]].** Ask *What do engineers earn?* With stopwords removed the search words are `engineers` and `earn`. No passage contains `engineers` — the salary passage says "Engineer" and "Engineering", and the tokenizer does no [[stemming]]. The word `earn` appears in one passage: the intern leave policy ("Shorter internships earn leave…"). So keyword search returns exactly one result, and it is the wrong one.' },
      {
        type: 'worked',
        title: '"What do engineers earn?" — keyword vs vector',
        checkId: 'engineers',
        steps: [
          { text: 'Passages containing `engineers`', value: '0' },
          { text: 'Keyword results: only "Leave for interns", matched on earn', value: '1 result, 2.935' },
          { text: 'Vector search top result: "Engineering salary bands"', value: 'similarity 0.594' },
          { text: 'Keyword search for "What does an engineer earn?" (singular): "Engineering salary bands" moves to #1', value: '5.001' },
        ],
        result: 'One letter decides it. Keyword search has no idea that engineers ≈ engineer or that earn ≈ salary; it also cannot tell "earn leave" from "earn money". Vector search handles all three.',
      },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Keyword search engines often offer stemming, synonym lists and per-language analysers, which fix some mismatches (engineers → engineer) but not all (earn vs salary). This course\'s tokenizer deliberately does none of that, so you can see the raw behaviour. [Query Rewriting](#/lesson/query-rewriting) and hybrid search are the usual fixes for the rest.' },
      { type: 'p', text: '**Tuning k1 and b.** Both are knobs you can measure. On the ten judged Acme questions, Recall@5 stayed at 0.85 for every setting tried (k1 from 0 to 3, b from 0 to 1); what moved was the order:' },
      {
        type: 'worked',
        title: 'Changing k1 and b on Acme (stopwords removed)',
        checkId: 'tuning',
        steps: [
          { text: 'k1 = 1.2, b = 0.75 (course default): MRR', value: '0.90' },
          { text: 'k1 = 0 (presence only, repetition ignored): MRR', value: '0.85' },
          { text: 'b = 0 (length ignored): MRR', value: '0.85' },
          { text: 'k1 = 2 for the E1042 question: ticket #4471, which repeats the code, overtakes the error-code table', value: '7.396 vs 6.974' },
        ],
        result: 'A higher k1 rewards repetition more; a higher b punishes long documents more. Ten questions is far too few to choose settings — tune on a real judged set of your own queries.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through BM25 on the Acme passages: split the query into search words, weigh each by rarity, score only the passages that contain a query word, then return the top 5. Toggle "Ignore common words" to see stopwords at work.' },
      { type: 'list', items: ['Start with *My bike shows error E1042* and watch the IDF of each word.', 'Try *Can I work from home?* with the toggle off, then on.', 'Try *What do engineers earn?*: the only passage scored is "Leave for interns", matched on earn. That is vocabulary mismatch.'] },
      { type: 'viz', id: 'bm25' },
    ],
    code: [
      { type: 'p', text: 'All three examples run on the Acme passages with the course BM25 engine. `ai.bm25(docs, { k1, b, tokenize })` builds an index; `explain(query, i)` shows the per-word breakdown.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'bm25-explain',
            title: 'Explain a BM25 score',
            description: 'Search for an error code and see what each word contributed.',
            code: `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });
const query = 'My bike shows error E1042';

console.log('search words:', ai.searchWordsNoStopwords(query));
for (const w of ai.searchWordsNoStopwords(query)) console.log('IDF', w, bm.idf(w).toFixed(3));

for (const hit of bm.search(query, 3)) {
  const i = docs.findIndex((d) => d.id === hit.id);
  const parts = bm.explain(query, i).terms.filter((t) => t.tf > 0)
    .map((t) => t.term + ' x' + t.tf + ' = ' + t.contribution.toFixed(3));
  console.log(hit.id, hit.score.toFixed(3), '<-', parts.join(' + '));
}
`,
          },
          {
            id: 'bm25-vs-vector',
            title: 'Keyword vs meaning',
            description: 'Where each kind of search wins on the Acme data.',
            code: `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm = ai.bm25(docs, { tokenize: ai.searchWordsNoStopwords });

for (const q of ['ticket 4519', 'What do engineers earn?', 'What does an engineer earn?']) {
  console.log('\\n' + q);
  console.log('  keyword:', bm.search(q, 3).map((r) => r.id + ' ' + r.score.toFixed(2)).join(', ') || '(nothing)');
  console.log('  vector :', ai.nearest(q, { k: 3 }).map((r) => r.id + ' ' + r.score.toFixed(2)).join(', '));
}
// Typed queries that are not precomputed use an approximate embedding in this course.
`,
          },
          {
            id: 'bm25-tuning',
            title: 'Turn the k1 and b knobs',
            description: 'Watch the top two results for the E1042 question swap as k1 grows.',
            code: `const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const query = 'My bike shows error E1042';

for (const [k1, b] of [[0, 0.75], [1.2, 0.75], [2, 0.75], [1.2, 0], [1.2, 1]]) {
  const bm = ai.bm25(docs, { k1, b, tokenize: ai.searchWordsNoStopwords });
  const top = bm.search(query, 2).map((r) => r.id + ' ' + r.score.toFixed(3));
  console.log('k1=' + k1 + ' b=' + b + ' ->', top.join(' | '));
}

// The saturation curve on its own: tf * (k1 + 1) / (tf + k1)
const k1 = 1.2;
console.table([1, 2, 3, 5, 10].map((tf) => ({ tf, part: +(tf * (k1 + 1) / (tf + k1)).toFixed(3) })));
`,
          },
        ],
      },
      { type: 'label', kind: 'precomputed' },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Situation', 'Keyword (BM25)', 'Vector search'],
        rows: [
          ['Error codes, SKUs, ticket numbers, names', 'Strong: exact match on a rare word', 'Can blur similar identifiers together'],
          ['Paraphrases and synonyms ("money back" vs "refund")', 'Misses them', 'Strong'],
          ['New jargon or product names after the embedding model was trained', 'Works as soon as the text is indexed', 'May embed poorly'],
          ['Explaining why a result came back', 'Easy: matched words and weights', 'Hard'],
          ['Cost and updates', 'No model; cheap to index and update', 'Every document and query must be embedded'],
          ['Queries in another language than the documents', 'Misses unless words are shared', 'Can work with a multilingual model'],
        ],
      },
      { type: 'p', text: 'Neither wins everywhere, and their failures are different — which is exactly what makes combining them work. [Hybrid Search](#/lesson/hybrid-search) merges both ranked lists; [Reranking](#/lesson/reranking) then reorders a short list with a slower, more careful model.' },
      { type: 'p', text: 'Settings: start with k1 = 1.2 and b = 0.75. Lower b if your documents vary in length for good reasons (a long manual chapter is not "padded"); lower k1 if repetition is noise (boilerplate) rather than signal. Measure each change on judged queries.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**A tokenizer that breaks identifiers.** Keeping only letters turns "E1042" into "e" and loses "4519" entirely. Check how your tokenizer handles codes, hyphens and dots before anything else.',
          '**Indexing different text from what you search.** If you index only the passage body, words in the heading ("Error codes", "Ticket #4471") cannot match. Index heading and text together, as the course does.',
          '**Treating BM25 scores as probabilities or comparing them across queries.** A score of 7 is not "70% relevant"; it is only meaningful for ranking within one query, and it cannot be added to a cosine similarity directly.',
          '**Using a stopword list blindly.** "not", "no" and "without" change meaning. Short, domain-checked lists are safer.',
          '**Expecting keyword search to fill k slots.** It returns only documents containing a query word: "How do I get my money back?" returns a single passage (the refund FAQ), because no other passage says money or back.',
          '**Tuning k1 and b by feel.** On a handful of queries almost any setting looks fine. Use a judged query set and a metric such as MRR or Recall@k.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Keyword search matches words, not meaning: strong on codes and names, blind to synonyms and word forms (vocabulary mismatch).',
          'BM25 = Σ IDF × saturating, length-normalised term frequency. Rare words count more; repetition has diminishing returns (k1); long documents are scaled down (b).',
          'This course uses k1 = 1.2 and b = 0.75, common textbook starting values. Tune them on judged queries.',
          'An inverted index means only documents containing a query word are scored — fast at any scale.',
          'The tokenizer and stopword list change results as much as the formula. Run BM25 alongside vector search rather than instead of it.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'bm25-rare-word',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which word matters most?',
      task: 'For the query "My bike shows error E1042" on the Acme passages, one of these search words appears in exactly one passage. Which one has the highest IDF?',
      expected: 'The word with the highest rarity weight.',
      options: [
        { text: 'shows', correct: true, why: '`shows` appears in only 1 passage, so its IDF (2.996) is the highest of the four. Rarity is about the collection, not how important the word sounds; here it does not help, because the passage that contains it is not about errors.' },
        { text: 'e1042', why: 'The code appears in 2 passages (IDF 2.485) — high, but not the highest. It wins because both passages containing it are the right ones.' },
        { text: 'bike', why: '`bike` also appears in 2 passages here (IDF 2.485).' },
        { text: 'error', why: '`error` appears in 2 passages (IDF 2.485).' },
      ],
      verify: async () => {
        const s = await loadAcmeSearch();
        const words = tokenizeNoStopwords('My bike shows error E1042');
        const best = words.reduce((a, w) => (s.bm25Stop.idf(w) > s.bm25Stop.idf(a) ? w : a));
        return { shows: 'shows', e1042: 'e1042', bike: 'bike', error: 'error' }[best];
      },
      hints: ['IDF is highest for the word in the fewest passages.', 'Look at the inverted-index worked example in section E.'],
      solution: { explanation: '`shows` is in 1 passage (IDF ln(20) = 2.996); `bike`, `error` and `e1042` are each in 2 (IDF ln(12) = 2.485). A high IDF only helps a document that actually contains the word — and many documents together, not one word, decide the ranking.' },
    },
    {
      id: 'bm25-idf-calc',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Compute an IDF',
      task: 'A collection has N = 10 documents and the word "derailleur" appears in 1 of them. Using IDF = ln((N − n + 0.5) / (n + 0.5) + 1), what is its IDF? Round to 3 decimals.',
      expected: 'A positive number.',
      answer: 1.992,
      tolerance: 0.001,
      verify: () => createBM25([{ id: 'd0', text: 'derailleur' }, ...Array.from({ length: 9 }, (_, i) => ({ id: `d${i + 1}`, text: 'chain' }))]).idf('derailleur'),
      hints: ['(10 − 1 + 0.5) / (1 + 0.5) = 9.5 / 1.5.', 'Add 1, then take the natural logarithm.'],
      solution: { explanation: '9.5 / 1.5 = 6.333; + 1 = 7.333; ln(7.333) = **1.992**. For comparison, a word in 5 of the 10 documents gets ln(5.5 / 5.5 + 1) = ln(2) = 0.693.' },
    },
    {
      id: 'bm25-saturation-calc',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Saturation with a larger k1',
      task: 'With k1 = 2 and a document of exactly average length, the term-frequency part is tf · (k1 + 1) / (tf + k1). What is it for tf = 4? Round to 3 decimals.',
      expected: 'A number between 1 and 3.',
      answer: 2,
      tolerance: 0.001,
      verify: () => engineTfFactor(4, { k1: 2 }),
      hints: ['4 × 3 / (4 + 2).'],
      solution: { explanation: '4 × (2 + 1) / (4 + 2) = 12 / 6 = **2.000**. With k1 = 1.2 the same four mentions would give 1.692 — a larger k1 lets repetition count for more before it saturates (ceiling k1 + 1 = 3).' },
    },
    {
      id: 'bm25-length-calc',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A long passage',
      task: 'k1 = 1.2, b = 0.75. A passage is **three times** the average length and contains the word once. What is the term-frequency part, (k1 + 1) · tf / (tf + k1 · (1 − b + b · |D| / avgdl))? Round to 3 decimals.',
      expected: 'A number below 1.',
      answer: 0.55,
      tolerance: 0.001,
      verify: () => {
        // One 30-word passage and two empty ones: the average length is 10, so the passage is 3× average.
        const docs = [{ id: 'long', text: ['x', ...Array.from({ length: 29 }, () => 'y')].join(' ') }, { id: 'e0', text: '' }, { id: 'e1', text: '' }];
        const bm = createBM25(docs);
        return bm.explain('x', 0).score / bm.idf('x');
      },
      hints: ['|D| / avgdl = 3, so the bracket is 0.25 + 0.75 × 3 = 2.5.', 'Denominator: 1 + 1.2 × 2.5.'],
      solution: { explanation: '0.25 + 0.75 × 3 = 2.5; 1.2 × 2.5 = 3; 2.2 / (1 + 3) = **0.550**. One mention in a passage three times the average length is worth just over half of one mention in an average passage.' },
    },
    {
      id: 'bm25-stopwords-predict',
      type: 'predict',
      difficulty: 'medium',
      title: 'Stopwords kept',
      task: 'Keyword search over the Acme passages **keeps** stopwords. Which passage ranks first for "Can I work from home?"',
      expected: 'The top passage and why.',
      options: [
        { text: 'Can I cancel my order?', correct: true, why: 'It contains "can" twice, "i" and "from", and "i" is rare in this collection. Those matches add up to 7.071, just above the remote-work policy (6.912).' },
        { text: 'Remote work', why: 'That is the right answer, and it wins once stopwords are removed — but with them kept it comes second.' },
        { text: 'Passwords and multi-factor authentication', why: 'It ranks second only when stopwords are removed.' },
      ],
      verify: async () => {
        const s = await loadAcmeSearch();
        return s.label(s.keyword('Can I work from home?', 1, { stopwords: false })[0].id);
      },
      hints: ['Which passage contains "can", "i" and "from" — the words a person would ignore?'],
      solution: { explanation: 'With stopwords kept, "can", "i" and "from" become search words. The cancellation FAQ is full of them, so it overtakes the remote-work policy. Removing stopwords leaves only "work" and "home", and the right passage wins.' },
    },
    {
      id: 'bm25-fix-tokenizer',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'Fix the bug: ticket numbers are invisible',
      task: 'Support staff complain that searching "ticket 4519" returns the wrong ticket first, and searching "E2001" returns two passages instead of the error-code table alone. The custom tokenizer is to blame. Fix it so codes and numbers survive.',
      expected: '"Error E1042!" tokenizes to ["error", "e1042"], and the searches find the right passages.',
      starter: `function tokenize(text) {
  return String(text).toLowerCase().match(/[a-z]+/g) ?? [];
}

const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm = ai.bm25(docs, { tokenize });

console.log(tokenize('Error E1042!'));
console.log(bm.search('ticket 4519', 3));
`,
      checkCode: `if (typeof tokenize !== 'function' || typeof bm === 'undefined') ai.check('keeps tokenize and bm', false, 'Keep the tokenize function and the bm index.');
else {
  ai.checkEqual('codes stay whole', tokenize('Error E1042!'), ['error', 'e1042']);
  ai.checkEqual('numbers are kept', tokenize('Ticket #4519'), ['ticket', '4519']);
  ai.checkEqual('"ticket 4519" finds ticket 4519 first', bm.search('ticket 4519', 3)[0]?.id, 'ticket-4519');
  ai.checkEqual('"E2001" finds only the error-code table', bm.search('E2001', 5).map((r) => r.id), ['trail-error-codes']);
}`,
      hints: ['The regular expression only keeps letters.', 'Add digits to the character class: [a-z0-9].'],
      solution: {
        explanation: 'The pattern `[a-z]+` turns "E1042" into "e" and drops "4519" entirely, so the query "ticket 4519" became just "ticket" and every ticket tied. Matching `[a-z0-9]+` keeps codes and numbers as whole search words, which is what the course tokenizer does.',
        code: `function tokenize(text) {
  return String(text).toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm = ai.bm25(docs, { tokenize });

console.log(tokenize('Error E1042!'));
console.log(bm.search('ticket 4519', 3));
`,
      },
    },
    {
      id: 'bm25-inverted-index',
      type: 'build',
      difficulty: 'hard',
      title: 'Build an inverted index',
      task: 'Write `buildIndex(docs)` returning a `Map` from each search word to a `Set` of document ids, and `candidates(index, query)` returning the `Set` of ids that contain at least one query word. Then write `rank(query, k)` that scores **only** the candidates with `bm.explain(query, i)` and returns the top k as `{ id, score }`, highest first. Use `ai.searchWordsNoStopwords` as the tokenizer.',
      expected: 'The index finds 4 candidates for the E1042 question, and rank() returns the same top 3 as bm.search().',
      starter: `const tokenize = ai.searchWordsNoStopwords;
const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm = ai.bm25(docs, { tokenize });

function buildIndex(docs) {
  const index = new Map();
  // your code here
  return index;
}

function candidates(index, query) {
  const ids = new Set();
  // your code here
  return ids;
}

const index = buildIndex(docs);

function rank(query, k) {
  // score only candidates(index, query) with bm.explain(query, i)
  return [];
}

console.log(candidates(index, 'My bike shows error E1042'));
console.log(rank('My bike shows error E1042', 3));
`,
      checkCode: `if (typeof buildIndex !== 'function' || typeof candidates !== 'function' || typeof rank !== 'function') ai.check('defines the three functions', false, 'Define buildIndex, candidates and rank.');
else {
  const idx = buildIndex(docs);
  ai.check('index is a Map of Sets', idx instanceof Map && idx.get('e1042') instanceof Set, 'index.get("e1042") should be a Set.');
  ai.checkEqual('e1042 is in two passages', [...(idx.get('e1042') ?? [])].sort(), ['ticket-4471', 'trail-error-codes']);
  ai.checkEqual('4 candidates for the E1042 question', candidates(idx, 'My bike shows error E1042').size, 4);
  ai.checkEqual('no candidates for an unknown word', candidates(idx, 'xylophone').size, 0);
  const mine = rank('My bike shows error E1042', 3);
  ai.checkEqual('same top 3 ids as bm.search', mine.map((r) => r.id), bm.search('My bike shows error E1042', 3).map((r) => r.id));
  ai.checkClose('same top score', mine[0]?.score ?? 0, bm.search('My bike shows error E1042', 1)[0].score, 1e-9);
}`,
      hints: ['For each document, loop over new Set(tokenize(d.text)) and add d.id to index.get(word).', 'candidates: for each query word, add every id in index.get(word) (if any).', 'rank: map candidate ids to their position in docs, call bm.explain(query, i).score, sort descending, slice(0, k).'],
      solution: {
        explanation: 'The index is built once. At query time only the lists for the query words are read, and only those documents are scored — every other document would score 0, so the ranking is identical to scoring everything. Ties are broken by id, as the engine does.',
        code: `const tokenize = ai.searchWordsNoStopwords;
const docs = ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text }));
const bm = ai.bm25(docs, { tokenize });

function buildIndex(docs) {
  const index = new Map();
  for (const d of docs) {
    for (const word of new Set(tokenize(d.text))) {
      if (!index.has(word)) index.set(word, new Set());
      index.get(word).add(d.id);
    }
  }
  return index;
}

function candidates(index, query) {
  const ids = new Set();
  for (const word of tokenize(query)) for (const id of index.get(word) ?? []) ids.add(id);
  return ids;
}

const index = buildIndex(docs);
const position = new Map(docs.map((d, i) => [d.id, i]));

function rank(query, k) {
  return [...candidates(index, query)]
    .map((id) => ({ id, score: bm.explain(query, position.get(id)).score }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, k);
}

console.log(candidates(index, 'My bike shows error E1042'));
console.log(rank('My bike shows error E1042', 3));
`,
      },
    },
    {
      id: 'bm25-design',
      type: 'design',
      difficulty: 'hard',
      title: 'Search for a spare-parts shop',
      task: 'Acme is adding a spare-parts shop. Customers search both by part number (for example "BRK-2201", a made-up code) and by description ("pads for squealing brakes"). Which retrieval setup fits?',
      expected: 'A setup that handles both kinds of query.',
      options: [
        { text: 'Run BM25 and vector search together and merge the two ranked lists, checking that the tokenizer keeps part numbers searchable', correct: true, why: 'Part numbers are exact identifiers (keyword search\'s strength); descriptions are paraphrases (vector search\'s strength). The course tokenizer splits "BRK-2201" into "brk" and "2201", which still matches the same split in the catalogue — but you must check that.' },
        { text: 'Vector search only, since embeddings understand meaning', why: 'Part numbers carry little meaning, so similar-looking codes can be blurred together and the exact part missed.' },
        { text: 'BM25 only, with a long stopword list', why: 'Handles part numbers, but "pads for squealing brakes" will miss listings that say "brake shoes" or "noisy" — vocabulary mismatch. A long stopword list can also remove meaningful words.' },
      ],
      hints: ['Which kind of query does each search method handle well?', 'What happens to a hyphenated code in the tokenizer?'],
      solution: { explanation: 'Use both and merge them — [Hybrid Search](#/lesson/hybrid-search) shows how. Whatever you choose, check the tokenizer on real part numbers and measure on judged queries of both kinds.' },
    },
  ],

  quiz: [
    {
      question: 'Why does BM25 give "e1042" more weight than "days" on the Acme passages?',
      options: [
        { text: 'It appears in fewer passages, so its IDF is higher', correct: true, explain: '2 passages (IDF 2.485) versus 10 (IDF 1.050). Rare words are better clues.' },
        { text: 'It is longer', explain: 'Word length plays no part in BM25.' },
        { text: 'It contains digits, which BM25 boosts', explain: 'BM25 treats every search word the same way; only counts matter.' },
        { text: 'It appears more often in each passage', explain: 'That is term frequency, a separate part; IDF is about how many passages contain the word.' },
      ],
    },
    {
      question: 'What does k1 control?',
      options: [
        { text: 'How quickly repeated mentions of a word stop adding to the score', correct: true, explain: 'The term-frequency part can never exceed k1 + 1; k1 = 0 counts presence only.' },
        { text: 'How much long documents are penalised', explain: 'That is b.' },
        { text: 'How many results are returned', explain: 'That is k, the number of results, a different thing.' },
        { text: 'Which words are stopwords', explain: 'The stopword list is part of tokenizing, not the formula.' },
      ],
    },
    {
      question: 'What happens with b = 0?',
      options: [
        { text: 'Document length is ignored', correct: true, explain: 'The length factor becomes k1 · (1 − 0 + 0) = k1 for every document.' },
        { text: 'Every document scores 0', explain: 'Scores still come from IDF and term frequency.' },
        { text: 'Repetition is ignored', explain: 'That is k1 = 0.' },
        { text: 'Rare words no longer count more', explain: 'IDF does not depend on b.' },
      ],
    },
    {
      question: '"What do engineers earn?" returns only the intern leave passage from keyword search. Why?',
      options: [
        { text: 'Vocabulary mismatch: the salary passage says "Engineer" and "salary", not "engineers" or "earn"', correct: true, explain: 'No passage contains "engineers"; "earn" appears only in "internships earn leave". Keyword search matches words, not meaning.' },
        { text: 'The salary passage is confidential, so BM25 hides it', explain: 'BM25 knows nothing about permissions — which is why you must filter separately.' },
        { text: '"earn" is a stopword', explain: 'It is not on the list; it matched the interns passage.' },
        { text: 'k1 is set too low', explain: 'No setting of k1 makes a passage match words it does not contain.' },
      ],
    },
    {
      question: 'What does an inverted index let keyword search do?',
      options: [
        { text: 'Score only documents that contain at least one query word', correct: true, explain: 'For the E1042 question, 4 of 29 Acme passages; every other document would score 0 anyway.' },
        { text: 'Find synonyms of the query words', explain: 'It maps exact words to documents; synonyms need stemming, synonym lists or vector search.' },
        { text: 'Return approximate results, like HNSW', explain: 'Using an inverted index gives exactly the same ranking as scoring every document.' },
        { text: 'Store embeddings', explain: 'It stores words and document ids, not vectors.' },
      ],
    },
  ],

  checks: [
    {
      id: 'e1042-top',
      compute: async () => (await loadAcmeSearch()).keyword('My bike shows error E1042', 2).map((r) => r.id),
      expected: ['trail-error-codes', 'ticket-4471'],
    },
    {
      id: 'idf-acme',
      compute: async () => {
        const s = await loadAcmeSearch();
        return [s.bm25Stop.N, docFreq(s.docs, 'e1042'), r3(s.bm25Stop.idf('e1042')), docFreq(s.docs, 'days'), r3(s.bm25Stop.idf('days')), r3(s.bm25Stop.idf('engineers'))];
      },
      expected: [29, 2, 2.485, 10, 1.05, 4.094],
      tolerance: 1e-9,
    },
    {
      id: 'tiny',
      compute: () => {
        const bm = createBM25(TINY);
        return [bm.avgdl, r3(bm.idf('e1042')), r3(bm.idf('battery')), ...[0, 1, 2].map((i) => r3(bm.explain('E1042 battery', i).score)), bm.search('E1042 battery').map((r) => r.id).join(',')];
      },
      expected: [3, 0.981, 0.47, 1.451, 0.646, 0, 'A,B'],
      tolerance: 1e-9,
    },
    {
      id: 'saturation',
      compute: () => [...[1, 2, 3, 5, 10].map((tf) => r3(engineTfFactor(tf))), r3(createBM25([]).params.k1 + 1)],
      expected: [1, 1.375, 1.571, 1.774, 1.964, 2.2],
      tolerance: 1e-9,
    },
    {
      id: 'length',
      compute: () => [engineTfFactor(1), engineTfFactor(1, { lengthRatio: 2 }), engineTfFactor(1, { lengthRatio: 0.5 }), engineTfFactor(1, { lengthRatio: 2, b: 0 })].map(r3),
      expected: [1, 0.71, 1.257, 1],
      tolerance: 1e-9,
    },
    {
      id: 'e1042-explain',
      compute: async () => {
        const s = await loadAcmeSearch();
        const at = (id) => s.docs.findIndex((d) => d.id === id);
        const e = s.bm25Stop.explain('My bike shows error E1042', at('trail-error-codes'));
        const t = s.bm25Stop.explain('My bike shows error E1042', at('ticket-4471'));
        return [
          tokenizeNoStopwords(s.docs[at('trail-error-codes')].text).length, r3(e.terms.find((x) => x.term === 'e1042').contribution), r3(e.score),
          tokenizeNoStopwords(s.docs[at('ticket-4471')].text).length, t.terms.find((x) => x.term === 'e1042').tf, r3(t.terms.find((x) => x.term === 'e1042').contribution), r3(t.score),
        ];
      },
      expected: [39, 2.352, 7.057, 35, 2, 3.397, 6.793],
      tolerance: 1e-9,
    },
    {
      id: 'inverted',
      compute: async () => {
        const s = await loadAcmeSearch();
        const index = new Map();
        for (const d of s.docs) for (const w of new Set(tokenizeNoStopwords(d.text))) index.set(w, [...(index.get(w) ?? []), d.id]);
        const words = tokenizeNoStopwords('My bike shows error E1042');
        const cand = new Set(words.flatMap((w) => index.get(w) ?? []));
        // the trace agrees: passages scored vs skipped
        const trace = traceBM25({ bm25: s.bm25Stop, docs: s.passages.map((p) => ({ id: p.id, label: p.heading })), query: 'My bike shows error E1042', tokenize: tokenizeNoStopwords });
        const scored = trace.steps[2].metrics['documents scored'];
        return [index.size, ...words.map((w) => (index.get(w) ?? []).length), cand.size, scored, s.bm25Stop.N - cand.size];
      },
      expected: [553, 2, 1, 2, 2, 4, 4, 25],
    },
    {
      id: 'stopwords-eval',
      compute: async () => {
        const s = await loadAcmeSearch();
        const kept = s.keyword('Can I work from home?', 2, { stopwords: false });
        const removed = s.keyword('Can I work from home?', 1);
        const a = evaluate((q) => s.keyword(q, 5, { stopwords: false }));
        const b = evaluate((q) => s.keyword(q, 5));
        return [STOPWORDS.size, kept[0].id, r3(kept[0].score), kept[1].id, r3(kept[1].score), removed[0].id, a.mrr, b.mrr, a.recall, b.recall];
      },
      expected: [51, 'faq-cancel', 7.071, 'handbook-remote-work', 6.912, 'handbook-remote-work', 0.8, 0.9, 0.85, 0.85],
      tolerance: 1e-9,
    },
    {
      id: 'engineers',
      compute: async () => {
        const s = await loadAcmeSearch();
        const kw = s.keyword('What do engineers earn?', 5);
        const vec = s.vector('What do engineers earn?', 1)[0];
        const singular = s.keyword('What does an engineer earn?', 1)[0];
        return [docFreq(s.docs, 'engineers'), kw.length, kw[0].id, r3(kw[0].score), vec.id, r3(vec.score), singular.id, r3(singular.score)];
      },
      expected: [0, 1, 'handbook-interns', 2.935, 'salary-engineering', 0.594, 'salary-engineering', 5.001],
      tolerance: 1e-9,
    },
    {
      id: 'ticket',
      compute: async () => {
        const s = await loadAcmeSearch();
        const vec = s.vector('ticket 4519', 3).map((r) => r.id);
        return [s.keyword('ticket 4519', 1)[0].id, vec[0], vec.includes('ticket-4519')];
      },
      expected: ['ticket-4519', 'ticket-4502', false],
    },
    {
      id: 'money-back',
      compute: async () => (await loadAcmeSearch()).keyword('How do I get my money back?', 5).map((r) => r.id),
      expected: ['faq-refunds'],
    },
    {
      id: 'tuning',
      compute: async () => {
        const s = await loadAcmeSearch();
        const run = (k1, b) => evaluate((q) => createBM25(s.docs, { k1, b, tokenize: tokenizeNoStopwords }).search(q, 5));
        const settings = [[1.2, 0.75], [0, 0.75], [0.5, 0.75], [2, 0.75], [1.2, 0], [1.2, 1], [3, 1]].map(([k1, b]) => run(k1, b));
        const k2 = createBM25(s.docs, { k1: 2, tokenize: tokenizeNoStopwords }).search('My bike shows error E1042', 2);
        return [settings.every((x) => x.recall === 0.85), settings[0].mrr, settings[1].mrr, settings[4].mrr, k2[0].id, r3(k2[0].score), k2[1].id, r3(k2[1].score)];
      },
      expected: [true, 0.9, 0.85, 0.85, 'ticket-4471', 7.396, 'trail-error-codes', 6.974],
      tolerance: 1e-9,
    },
    {
      id: 'exercise-numbers',
      compute: async () => {
        const s = await loadAcmeSearch();
        return [r3(s.bm25Stop.idf('shows')), docFreq(s.docs, 'shows'), r3(engineTfFactor(4)), r3(engineTfFactor(4, { k1: 2 })), r3(createBM25(Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, text: i < 5 ? 'brake' : 'chain' }))).idf('brake'))];
      },
      expected: [2.996, 1, 1.692, 2, 0.693],
      tolerance: 1e-9,
    },
    {
      id: 'tokenizer-and-defaults',
      compute: async () => {
        const s = await loadAcmeSearch();
        const { k1, b } = createBM25([]).params;
        return [k1, b, JUDGMENTS.length, docFreq(s.docs, 'bike'), docFreq(s.docs, 'error'), tokenizeForSearch('Error E1042!').join(' '), tokenizeForSearch('BRK-2201').join(' '), tokenizeNoStopwords('The battery will not charge').join(' ')];
      },
      expected: [1.2, 0.75, 10, 2, 2, 'error e1042', 'brk 2201', 'battery charge'],
      tolerance: 1e-12,
    },
  ],
};
