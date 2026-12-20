// Lesson #36 — Query Rewriting.

import { loadBetterRetrieval, evaluateRuns } from '../../engine/search/better-retrieval.js';
import { rewriteMessages, naiveHistoryQuery, expandQuery, multiQuerySearch, parseRewriteRequest } from '../../engine/search/query-transform.js';
import { tokenizeNoStopwords } from '../../engine/search/bm25.js';
import { reciprocalRankFusion } from '../../engine/search/fusion.js';
import { CONVERSATIONS, SYNONYMS, DECOMPOSITIONS } from '../../data/acme/query-examples.js';
import { JUDGMENTS } from '../../data/acme/judgments.js';
import { createAI } from '../../playground/ai-lib.js';

const ids = (list) => list.map((r) => r.id);
const conv = (id) => CONVERSATIONS.find((c) => c.id === id);
const CASES = CONVERSATIONS.map((c) => ({ query: c.id, relevant: c.relevant, c }));

/** The four ways of searching a follow-up compared in this lesson, all with BM25 (pool of 10). */
async function followUpRuns() {
  const { s } = await loadBetterRetrieval();
  const kw = (q) => ids(s.keyword(q, 10));
  return {
    kw,
    raw: evaluateRuns(CASES, (_, x) => kw(x.c.followUp)),
    glued: evaluateRuns(CASES, (_, x) => kw(naiveHistoryQuery(x.c.turns, x.c.followUp))),
    rewrite: evaluateRuns(CASES, (_, x) => kw(x.c.rewrite)),
    both: evaluateRuns(CASES, (_, x) => ids(multiQuerySearch([x.c.followUp, x.c.rewrite], kw))),
  };
}

export default {
  id: 'query-rewriting',
  topic: 36,
  title: 'Query Rewriting',
  track: 'rag',
  level: 'intermediate',
  module: 8,
  minutes: 40,
  summary: 'Query rewriting changes the question before it reaches the search engine: a follow-up becomes a standalone question, missing words are added, or a two-part question is split in two. Each costs a little and each can backfire, so measure it on real follow-ups.',
  objectives: [
    'Explain why a chat follow-up ("How do I fix it?") fails as a search query, and rewrite it into a standalone question with the conversation.',
    'Use query expansion and multi-query (decomposition) with Reciprocal Rank Fusion, and say what each one fixes.',
    'Measure a rewrite on judged follow-ups, spot where it backfires, and decide whether to search with the original, the rewrite, or both.',
  ],
  prerequisites: ['bm25', 'hybrid-search'],
  related: ['hyde', 'short-term-memory', 'context-windows'],
  keyTerms: [
    { term: 'query rewriting', definition: 'Changing the user\u2019s question before searching, usually with a language model, so that it finds the right passages: filling in what a follow-up refers to, adding missing words, or splitting it up.' },
    { term: 'follow-up question', definition: 'A message that only makes sense with the earlier conversation, such as "What about interns?" or "How do I fix it?".' },
    { term: 'standalone question', definition: 'A question that can be understood with no conversation around it: "How do I fix error E1042 on the Trail 500?".' },
    { term: 'query expansion', definition: 'Adding extra words to a query (synonyms, the documents\u2019 own terms) so keyword search can match documents that use different words.' },
    { term: 'multi-query', definition: 'Running several versions of a question (or its parts) as separate searches and merging the result lists, usually with Reciprocal Rank Fusion. Splitting a two-part question into parts is called decomposition.' },
    { term: 'vocabulary mismatch', definition: 'When the question and the answering document use different words for the same idea (money back versus refund), so keyword search cannot connect them.' },
    { term: 'Reciprocal Rank Fusion', definition: 'Merging ranked lists by position: each list gives an item 1 / (60 + rank), ranks from 1, and the awards are added. Often shortened to RRF.' },
    { term: 'MRR', definition: 'Mean reciprocal rank: for each question, 1 divided by the position of the first relevant result (0 if none), averaged over questions.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'In a chat, "What about interns?" is rewritten to "What is the leave policy for interns?" before searching.' },
      { type: 'p', text: 'Imagine walking up to a librarian halfway through someone else\u2019s conversation and hearing only "How do I fix it?". You would ask "fix *what*?". A search engine cannot ask; it just searches for "fix". [[Query rewriting]] is the step where your app turns the [[follow-up question]] into a [[standalone question]] that the search engine can use.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'A language model usually writes the rewrite. In this course the Mock LLM returns rewrites the course author wrote for eight example chats (simulated), so every number below is repeatable. A real model would write something similar, not identical, and its wording matters, as you will see.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Query rewriting is any change you make to the user\u2019s words *before* retrieval. Three kinds cover most uses:' },
      {
        type: 'table',
        caption: 'Three ways to change a query before searching.',
        head: ['Kind', 'What it does', 'Example', 'Fixes'],
        rows: [
          ['Conversational rewrite', 'Uses the chat history to make the last message standalone', '"How do I fix it?" → "How do I fix error E1042 on the Trail 500?"', 'Follow-ups that lost their subject'],
          ['[[Query expansion]]', 'Adds words the documents use', '"What do engineers earn?" + salary, pay, engineer, engineering', '[[Vocabulary mismatch]]'],
          ['[[Multi-query]] / decomposition', 'Splits a question into parts, searches each, fuses the lists', '"Return a bike, and when is the refund paid?" → two searches', 'Questions that need two passages'],
        ],
      },
      { type: 'p', text: 'All three keep the *user\u2019s* question for the final answer: only the search sees the rewritten text. The model still answers what the user actually asked.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Searches in this lesson use BM25 keyword search over the 29 fictional Acme passages, with hand-written judgments of which passages answer each follow-up. Keyword search is used because new text (a rewrite) only gets an approximate vector in this offline course; [HyDE](#/lesson/hyde) explains why that matters.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Follow-ups are how people talk, and they break search in three ways:' },
      {
        type: 'list',
        items: [
          '**The subject is gone.** After common words are removed, "How do I fix it?" leaves one search word: `fix`. No Acme passage contains "fix", so keyword search returns **0** results, although the manual has the exact fix for E1042.',
          '**Old words win.** The cheap fix is to glue the earlier user messages onto the follow-up. For "What about interns?" after a question about annual leave, the glued query puts the **annual leave** passage first and the interns passage second: the old topic outweighs the new one.',
          '**People use their own words.** "money back" is not "refund"; "earn" is not "salary". That is [[vocabulary mismatch]], and it hurts keyword search most ([BM25](#/lesson/bm25)).',
        ],
      },
      { type: 'p', text: 'Vector search softens the last problem but not the first two: an embedding of "How do I fix it?" still knows nothing about E1042.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The chat so far: "My Trail 500 display shows error E1042." The user now types "How do I fix it?". You send exactly that to BM25 keyword search (common words removed). What comes back?',
        checkId: 'fix-it-empty',
        options: [
          { text: 'Nothing at all', correct: true, explain: 'Only one word survives: "fix". No Acme passage contains it, and BM25 returns only documents that share at least one query word.' },
          { text: 'The Error codes passage, first', explain: 'That passage never says "fix"; it says "remove the battery… reinsert it". Without "E1042" in the query, BM25 cannot find it.' },
          { text: 'A random passage, because search always returns k results', explain: 'Vector search always fills k slots; keyword search returns only documents that share a word with the query.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**The conversational rewrite** is one extra model call before the search. You send an instruction, the conversation as a transcript, and the last message, and ask for the query only:' },
      {
        type: 'code',
        lang: 'text',
        code: `system: Rewrite the user’s last message as a standalone search query.
        Use the conversation to fill in what it refers to. Reply with the query only.
user:   Conversation:
        User: My Trail 500 display shows error E1042.
        Assistant: E1042 means the display cannot communicate with the battery.

        Last message: How do I fix it?

→ "How do I fix error E1042 on the Trail 500?"`,
        notes: [
          { line: 1, text: '"Reply with the query only" keeps the output short and easy to pass straight to the search engine.' },
          { line: 5, text: 'Include the assistant\u2019s replies too: the subject often appears only there.' },
        ],
      },
      {
        type: 'worked',
        title: 'What BM25 sees, before and after (checked against the engine)',
        checkId: 'rewrite-tokens',
        steps: [
          { text: 'Search words left from "How do I fix it?"', value: 'fix' },
          { text: 'Passages containing "fix"', value: '0 → no results' },
          { text: 'Search words left from the rewrite', value: 'fix, error, e1042, trail, 500' },
          { text: 'First result for the rewrite', value: 'Ticket #4471 (relevant)' },
        ],
        result: 'The rewrite puts back the rare words ("e1042") that BM25 weighs most. The manual\u2019s Error codes passage, also relevant, comes second.',
      },
      { type: 'p', text: '**Measured on eight follow-ups.** Each Acme example chat ends in a follow-up with hand-judged relevant passages. Four ways to search it, all BM25 with 10 results:' },
      {
        type: 'table',
        caption: 'Eight illustrative follow-ups over fictional data (from the engine). Recall@3 and MRR; 1 is perfect.',
        head: ['Search with', 'Recall@3', 'MRR'],
        rows: [
          ['The follow-up as typed', '0.875', '0.667'],
          ['Earlier user messages + follow-up, glued', '1', '0.75'],
          ['The model\u2019s rewrite', '0.875', '0.75'],
          ['Follow-up **and** rewrite, fused with RRF', '1', '0.792'],
        ],
      },
      { type: 'p', text: 'The averages hide what happened question by question:' },
      {
        type: 'list',
        items: [
          '**The rewrite fixed three:** "How do I fix it?" (from no result to rank 1), "How long does it take to charge it fully?" (rank 3 to 1) and "And for bikes?" (rank 2 to 1).',
          '**The rewrite broke one:** "When do I get my money back?" finds the refunds passage first as typed, but the rewrite says "How long does a *refund* take…" and the passage says "*Refunds*". This BM25 does no stemming, so "refund" matches only the support ticket, and the FAQ drops out of the top 10 entirely.',
          '**The rewrite made one worse:** "Are brake pads covered too?" drops from rank 1 to 2, because the rewrite\u2019s "brake pads" pulls the Brakes passage above the Warranty passage.',
          '**Gluing fixed "How do I fix it?" too,** but put the old topic first for two other chats (the annual-leave passage above interns, and above sick leave): recall@3 1, MRR 0.75.',
        ],
      },
      { type: 'p', text: '**Searching with both** the follow-up and the rewrite, then fusing the two lists with [[Reciprocal Rank Fusion]], keeps the best of each: recall@3 1 and [[MRR]] 0.792, the best of the four. The money question recovers, though only just: the refunds passage (rank 1 as typed, absent from the rewrite\u2019s list) and the support ticket (absent as typed, rank 1 for the rewrite) both score 1/61 ≈ 0.016393, and the FAQ comes first only by the alphabetical tie-break.' },
      { type: 'p', text: '**Query expansion** needs no model at all. Acme keeps a small synonym list (`earn` → salary, pay; `engineers` → engineer, engineering; `money` → refund; `delivery` → shipping; `home` → remote; `noise` → squealing). On the ten judged questions from Module 7 it lifts BM25 recall@3 from **0.85** to **0.95** and MRR from **0.9** to **0.95**: "What do engineers earn?" goes from not found to rank 1. But it also hurts: "How do I get my money back?" + refund puts the refund *ticket* first and the FAQ second, so that question drops from 1 to 0.5.' },
      { type: 'p', text: '**Multi-query (decomposition)** splits a two-part question. "My Trail 500 will not charge and the screen shows E1042" becomes "Trail 500 battery will not charge" and "What does error E1042 mean?". Each part is searched, and the lists are fused with RRF:' },
      {
        type: 'worked',
        title: 'Fusing the two sub-searches (checked against the engine)',
        checkId: 'decomp-worked',
        steps: [
          { text: 'One search for the whole question: Error codes passage rank', value: 'not in top 3' },
          { text: 'Sub-question 1 ranks Charging first; sub-question 2 ranks Error codes second', value: 'both found' },
          { text: 'Ticket #4471: rank 2 and rank 1 → 1/62 + 1/61', value: '0.032522' },
          { text: 'Error codes: rank 8 and rank 2 → 1/68 + 1/62', value: '0.030835' },
        ],
        result: 'Both relevant passages are now in the top 3. Over three two-part questions, recall@3 rises from 0.667 to 0.833, but MRR falls from 0.833 to 0.667: the fused list puts the E1042 support ticket, which matches both parts, above the two passages judged relevant.',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Production systems often ask one model call to do several of these at once (make the question standalone, and produce two or three alternative phrasings), then search them all and fuse. Some search engines also stem words ("refunds" → "refund"), which would have rescued the money question. The principle stays: the search engine only sees the words you give it.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a chat and watch the three searches side by side. Start with "How do I fix it?", then try "When do I get my money back?", where the rewrite does worse than the follow-up as typed.' },
      { type: 'viz', id: 'query-rewrite' },
    ],
    code: [
      { type: 'p', text: 'The playground has the example chats (`ai.conversations`), the request builder (`ai.rewriteMessages`) and the Mock LLM, which returns the scripted rewrites. Change a chat or write your own follow-up: for chats it does not know, the Mock LLM uses a crude fallback (it puts the previous question\u2019s key words in front of the follow-up).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'qr-one-chat',
            title: 'Rewrite one follow-up, then search',
            description: 'One extra model call turns "How do I fix it?" into a standalone query.',
            code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });
const chat = ai.conversations.find((c) => c.id === 'e1042-fix');

const res = await ai.chat({ messages: ai.rewriteMessages(chat.turns, chat.followUp) });
console.log('rewrite:', res.content, '| tokens', res.usage.input_tokens, '+', res.usage.output_tokens);

console.log('as typed :', bm25.search(chat.followUp, 3).map((r) => r.id));
console.log('rewritten:', bm25.search(res.content, 3).map((r) => r.id));
console.log('relevant :', chat.relevant);
`,
          },
          {
            id: 'qr-measure',
            title: 'Measure: as typed, glued, rewritten, both',
            description: 'Recall@3 and MRR over all eight example follow-ups.',
            code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });
const kw = (q) => bm25.search(q, 10).map((r) => r.id);
const ways = {
  typed: (c) => kw(c.followUp),
  glued: (c) => kw(ai.naiveHistoryQuery(c.turns, c.followUp)),
  rewritten: (c) => kw(c.rewrite),
  both: (c) => ai.multiQuerySearch([c.followUp, c.rewrite], kw).map((f) => f.id),
};
for (const [name, run] of Object.entries(ways)) {
  const rows = ai.conversations.map((c) => ({ results: run(c), relevant: c.relevant }));
  const r3 = rows.reduce((s, r) => s + ai.metrics.recallAtK(r.results, r.relevant, 3), 0) / rows.length;
  console.log(name.padEnd(10), 'recall@3', r3.toFixed(3), ' MRR', ai.metrics.meanReciprocalRank(rows).toFixed(3));
}
`,
          },
          {
            id: 'qr-expand-split',
            title: 'Expansion and multi-query',
            description: 'Add synonyms; split a two-part question and fuse the searches.',
            code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });
const kw = (q) => bm25.search(q, 10).map((r) => r.id);

const expanded = ai.expandQuery('What do engineers earn?', ai.synonyms);
console.log(expanded.added, '→', kw(expanded.query).slice(0, 3));

const d = ai.decompositions[1];
console.log('whole question:', kw(d.query).slice(0, 3));
console.log('two searches  :', ai.multiQuerySearch(d.subQueries, kw).slice(0, 3).map((f) => f.id));
console.log('relevant      :', d.relevant);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      { type: 'p', text: '**Every rewrite is a model call before the search can start.** In the Mock LLM, the E1042 rewrite request is **75** input tokens and **14** output tokens, with a simulated **549** ms; over the eight chats the input averages **79.375** tokens. Longer chats mean longer rewrite prompts, so many systems send only the last few turns.' },
      {
        type: 'table',
        head: ['Technique', 'Use when', 'Cost', 'Watch out for'],
        rows: [
          ['Conversational rewrite', 'Any chat with follow-ups', 'One model call per message', 'New wording that misses the documents (refund vs refunds)'],
          ['Search follow-up and rewrite, fuse', 'You cannot afford the rewrite to make things worse', 'Two searches', 'Ties and near-ties; measure'],
          ['Gluing history (no model)', 'A quick baseline', 'Free', 'The old topic outranks the new one'],
          ['Synonym expansion', 'Known vocabulary gaps from search logs', 'Free at query time; the list needs upkeep', 'Extra words that match the wrong passage (money → refund ticket)'],
          ['Multi-query / decomposition', 'Questions that need two passages', 'One model call + one search per part', 'Higher recall can come with a worse first result'],
        ],
      },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Do not judge a rewrite by eye',
        text: 'Every rewrite in this lesson reads well, and one still made retrieval worse. Keep judged follow-ups from real chats and compare recall and MRR with and without rewriting before you switch it on.',
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Searching the follow-up as typed.** "How do I fix it?" finds nothing here.',
          '**Leaving out the assistant\u2019s turns.** The subject is often in the answer, not the question.',
          '**Answering the rewrite instead of the user.** Only retrieval should see the rewritten text; the final prompt still contains what the user actually asked.',
          '**Letting the rewrite add facts.** A rewrite should fill in references, not answers. "How do I fix E1042 by updating the firmware?" sends the search somewhere the manual never goes.',
          '**Assuming the rewrite always helps.** It made one of eight Acme follow-ups worse. Searching with both and fusing protects you.',
          '**Expanding blindly.** Every added word can match the wrong passage; keep synonym lists short and tested.',
          '**Forgetting the cost.** One more model call before every search adds latency to every message.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Follow-ups lose their subject: "How do I fix it?" leaves the search engine one word, and here no result.',
          'A conversational rewrite (one model call with the chat as a transcript) makes the follow-up standalone.',
          'Gluing the history on is free but lets the old topic win; expansion adds missing words; multi-query splits two-part questions and fuses with RRF.',
          'On eight Acme follow-ups the rewrite lifted MRR from 0.667 to 0.75 but broke one question; searching with both and fusing gave 0.792.',
          'The search engine only sees the words you give it: measure every rewrite on judged follow-ups.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'qr-tokens',
      type: 'predict',
      difficulty: 'easy',
      title: 'What does keyword search see?',
      task: 'After common words are removed, which search words are left from "What about interns?"',
      expected: 'The words BM25 searches for.',
      verify: () => JSON.stringify(tokenizeNoStopwords('What about interns?')),
      options: [
        { text: '["about","interns"]', correct: true, why: '"what" is on the course\u2019s list of common words; "about" is not, so it stays even though it says nothing about the topic.' },
        { text: '["interns"]', why: 'You might expect "about" to be dropped, but the course\u2019s common-word list does not include it.' },
        { text: '["what","about","interns"]', why: '"what" is removed as a common word.' },
      ],
      hints: ['The list of common words includes what, how, do, the, can…', 'Is "about" on it?'],
      solution: { explanation: 'The tokenizer keeps **about** and **interns**. Luckily "interns" is enough for BM25 to find the interns passage first, which is why this follow-up already works as typed.' },
    },
    {
      id: 'qr-fix-it',
      type: 'predict',
      difficulty: 'easy',
      title: 'Why the gluing trick misleads',
      task: 'Gluing gives the query "How many days of annual leave do full-time employees get? What about interns?". Which passage does BM25 put first?',
      expected: 'The first result for the glued query.',
      verify: async () => {
        const { s } = await loadBetterRetrieval();
        return s.label(s.keyword(naiveHistoryQuery(conv('interns').turns, conv('interns').followUp), 1)[0].id);
      },
      options: [
        { text: 'Annual leave', correct: true, why: 'The glued query has far more words from the old question (days, annual, leave, full, time, employees) than from the new one (interns), so the old topic wins.' },
        { text: 'Leave for interns', why: 'It comes second: "interns" is rare and weighs a lot, but not enough to beat all the annual-leave words.' },
        { text: 'Sick leave', why: 'It shares "leave" and "days" but not "annual" or "interns"; it comes third.' },
      ],
      hints: ['Count how many words of the glued query come from the first question.'],
      solution: { explanation: '**Annual leave** first (BM25 14.536), interns second (9.906). Gluing brings back missing words, and the old topic with them.' },
    },
    {
      id: 'qr-mrr',
      type: 'calculate',
      difficulty: 'medium',
      title: 'MRR of the rewrites',
      task: 'For the eight follow-ups, the first relevant passage for the rewritten query is at ranks 1, 2, 1, 1, (not found), 1, 1, 2. What is the MRR?',
      expected: 'A number between 0 and 1.',
      answer: 0.75,
      tolerance: 0.000001,
      verify: async () => (await followUpRuns()).rewrite.mrr,
      hints: ['Take 1/rank for each, 0 when not found, then average over all eight.'],
      solution: { explanation: '(1 + 0.5 + 1 + 1 + 0 + 1 + 1 + 0.5) / 8 = 6 / 8 = **0.75**. The 0 is the money question, where "refund" does not match "Refunds".' },
    },
    {
      id: 'qr-rrf-tie',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Fusing the follow-up and the rewrite',
      task: 'For "When do I get my money back?", the refunds FAQ is rank 1 for the follow-up and absent from the rewrite\u2019s list; the refund ticket is absent for the follow-up and rank 1 for the rewrite. What RRF score (k = 60) does each get? Give 6 decimals.',
      expected: 'One number (they are equal).',
      answer: 0.016393,
      tolerance: 0.000001,
      verify: async () => {
        const { kw } = await followUpRuns();
        const c = conv('refund-timing');
        return multiQuerySearch([c.followUp, c.rewrite], kw).find((f) => f.id === 'faq-refunds').score;
      },
      hints: ['An item missing from a list gets nothing from it.', '1 / (60 + 1).'],
      solution: { explanation: 'Each gets 1/61 = **0.016393** from one list and nothing from the other: a tie. The FAQ comes first only because ties are broken by id. Fusion rescued the question, but narrowly.' },
    },
    {
      id: 'qr-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Pick the technique',
      task: 'Acme\u2019s support search logs show many queries like "money back", "delivery time" and "work from home" that find nothing, typed as the first message of a chat. Which change fits best?',
      expected: 'The technique that matches this failure.',
      options: [
        { text: 'A small synonym list for query expansion, tested on judged questions', correct: true, why: 'These are first messages with no history to use; the failure is vocabulary mismatch, which expansion targets without a model call.' },
        { text: 'A conversational rewrite with the chat history', why: 'There is no history in a first message; the problem is the words, not missing references.' },
        { text: 'Multi-query decomposition', why: 'These are single questions, not two-part ones.' },
      ],
      hints: ['Is anything being referred back to?', 'Which technique adds the documents\u2019 own words?'],
      solution: { explanation: 'Query expansion with a short, tested synonym list (money → refund, delivery → shipping, home → remote). Measure it: on Acme it helped one question and hurt another.' },
    },
    {
      id: 'qr-build-rewrite',
      type: 'build',
      difficulty: 'hard',
      title: 'Rewrite, then search',
      task: 'Write `async function searchFollowUp(turns, followUp)` that asks the model for a standalone query with `ai.rewriteMessages(turns, followUp)`, searches the given `bm25` index with the model\u2019s reply, and returns the top 3 ids. Use exactly one model call per follow-up.',
      expected: 'The E1042 and charging follow-ups find a relevant passage first, with one model call each.',
      starter: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });

async function searchFollowUp(turns, followUp) {
  // your code here: ask the model, then search
  return bm25.search(followUp, 3).map((r) => r.id);
}

const chat = ai.conversations.find((c) => c.id === 'e1042-fix');
console.log(await searchFollowUp(chat.turns, chat.followUp));
`,
      checkCode: `if (typeof searchFollowUp !== 'function') ai.check('defines searchFollowUp()', false, 'Define async function searchFollowUp(turns, followUp).');
else {
  const before = ai.usage.calls;
  const e = ai.conversations.find((c) => c.id === 'e1042-fix');
  const t = ai.conversations.find((c) => c.id === 'charge-time');
  const r1 = await searchFollowUp(e.turns, e.followUp);
  const r2 = await searchFollowUp(t.turns, t.followUp);
  ai.checkEqual('returns 3 ids for the E1042 follow-up', Array.isArray(r1) ? r1.length : r1, 3);
  ai.check('E1042: a relevant passage comes first', Array.isArray(r1) && e.relevant.includes(r1[0]), 'Search with the model\\u2019s rewrite, not the follow-up.');
  ai.checkEqual('charging: the charging passage comes first', Array.isArray(r2) ? r2[0] : r2, 'trail-charging');
  ai.checkEqual('one model call per follow-up', ai.usage.calls - before, 2);
}`,
      hints: ['`const res = await ai.chat({ messages: ai.rewriteMessages(turns, followUp) });`', 'Search with `res.content`.'],
      solution: {
        code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });

async function searchFollowUp(turns, followUp) {
  const res = await ai.chat({ messages: ai.rewriteMessages(turns, followUp) });
  return bm25.search(res.content, 3).map((r) => r.id);
}

const chat = ai.conversations.find((c) => c.id === 'e1042-fix');
console.log(await searchFollowUp(chat.turns, chat.followUp));
`,
        explanation: 'One call to get the standalone query, then an ordinary search with it. The E1042 follow-up now finds Ticket #4471 first, and "How long does it take to charge it fully?" finds the Charging passage first.',
      },
    },
    {
      id: 'qr-fix-history',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The rewrite that changes nothing',
      task: 'This code calls the model before searching, yet "How do I fix it?" still finds nothing. Find the bug and fix it so the search returns results with a relevant passage first.',
      expected: 'A relevant passage first for the E1042 follow-up.',
      starter: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });

async function searchFollowUp(turns, followUp) {
  const res = await ai.chat({ messages: ai.rewriteMessages([], followUp) });
  return bm25.search(res.content, 3).map((r) => r.id);
}

const chat = ai.conversations.find((c) => c.id === 'e1042-fix');
console.log(await searchFollowUp(chat.turns, chat.followUp));
`,
      checkCode: `const e = ai.conversations.find((c) => c.id === 'e1042-fix');
const r = await searchFollowUp(e.turns, e.followUp);
ai.check('returns results', Array.isArray(r) && r.length > 0, 'Still no results: the model cannot rewrite what it was never shown.');
ai.check('a relevant passage comes first', Array.isArray(r) && e.relevant.includes(r[0]), 'Pass the conversation to the rewrite request.');`,
      hints: ['What does the model see? Print the messages.', 'The first argument of rewriteMessages is the conversation.'],
      solution: {
        code: `const bm25 = ai.bm25(ai.passages.map((p) => ({ id: p.id, text: p.heading + '. ' + p.text })), { tokenize: ai.searchWordsNoStopwords });

async function searchFollowUp(turns, followUp) {
  const res = await ai.chat({ messages: ai.rewriteMessages(turns, followUp) });
  return bm25.search(res.content, 3).map((r) => r.id);
}

const chat = ai.conversations.find((c) => c.id === 'e1042-fix');
console.log(await searchFollowUp(chat.turns, chat.followUp));
`,
        explanation: 'The history was replaced by `[]`, so the model saw only "How do I fix it?" and could only echo it back. Passing `turns` lets it fill in "error E1042 on the Trail 500". A real model given no history would do no better.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why does "How do I fix it?" fail as a search query?',
      options: [
        { text: 'It has lost its subject: after common words are removed only "fix" is left, and nothing in the documents says what "it" is', correct: true, explain: 'Here it returns no results at all.' },
        { text: 'It is too short for BM25 to handle', explain: 'BM25 handles one-word queries; the problem is which word is left.' },
        { text: 'Questions must be rewritten as statements before searching', explain: 'Questions are fine; standalone ones work.' },
      ],
    },
    {
      question: 'What is the main risk of gluing the earlier user messages onto a follow-up?',
      options: [
        { text: 'The old topic can outrank the new one', correct: true, explain: 'For "What about interns?", the annual-leave passage came first.' },
        { text: 'It costs an extra model call', explain: 'Gluing needs no model at all; that is its appeal.' },
        { text: 'It always returns no results', explain: 'It returned results for all eight Acme follow-ups (recall@3 1).' },
      ],
    },
    {
      question: 'The rewrite "How long does a refund take after I return a bike?" missed the refunds FAQ. Why?',
      options: [
        { text: 'The FAQ says "Refunds" and this BM25 does no stemming, so "refund" does not match it', correct: true, explain: 'A rewrite can introduce words that miss the documents. Stemming or searching with the original too would help.' },
        { text: 'The rewrite was too long', explain: 'Length is not the issue; the specific word form is.' },
        { text: 'The FAQ is filtered out for customers', explain: 'The FAQ is open to everyone; no filter was applied.' },
      ],
    },
    {
      question: 'What does multi-query (decomposition) do?',
      options: [
        { text: 'Searches each part of a question separately and merges the result lists, for example with RRF', correct: true, explain: 'It raised recall@3 on Acme\u2019s two-part questions from 0.667 to 0.833.' },
        { text: 'Sends the same query to several language models', explain: 'It runs several searches, not several models.' },
        { text: 'Adds synonyms to the query', explain: 'That is query expansion.' },
      ],
    },
    {
      question: 'On the eight Acme follow-ups, which way of searching gave the best MRR?',
      options: [
        { text: 'The follow-up and the rewrite, fused with RRF (0.792)', correct: true, explain: 'Fusing kept the questions the rewrite fixed and rescued the one it broke.' },
        { text: 'The rewrite alone (0.75)', explain: 'Good, but it broke the money question.' },
        { text: 'The follow-up as typed (0.667)', explain: 'It fails whenever the subject is missing.' },
      ],
    },
  ],

  checks: [
    {
      id: 'fix-it-empty',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        return [tokenizeNoStopwords('How do I fix it?'), s.keyword('How do I fix it?', 10).length, s.docs.filter((d) => tokenizeNoStopwords(d.text).includes('fix')).length];
      },
      expected: [['fix'], 0, 0],
    },
    {
      id: 'rewrite-tokens',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const c = conv('e1042-fix');
        return [tokenizeNoStopwords(c.rewrite), ids(s.keyword(c.rewrite, 2))];
      },
      expected: [['fix', 'error', 'e1042', 'trail', '500'], ['ticket-4471', 'trail-error-codes']],
    },
    {
      id: 'glued-old-topic',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const c = conv('interns');
        const r = s.keyword(naiveHistoryQuery(c.turns, c.followUp), 2);
        return [ids(r), r[0].score, r[1].score];
      },
      expected: [['handbook-annual-leave', 'handbook-interns'], 14.536, 9.906],
      tolerance: 0.0005,
    },
    {
      id: 'followup-table',
      compute: async () => {
        const r = await followUpRuns();
        return [r.raw.recall, r.raw.mrr, r.glued.recall, r.glued.mrr, r.rewrite.recall, r.rewrite.mrr, r.both.recall, r.both.mrr];
      },
      expected: [0.875, 0.667, 1, 0.75, 0.875, 0.75, 1, 0.792],
      tolerance: 0.0005,
    },
    {
      id: 'followup-detail',
      compute: async () => {
        const r = await followUpRuns();
        const i = (id) => CONVERSATIONS.findIndex((c) => c.id === id);
        const at = (run, id) => run.rr[i(id)];
        return [
          at(r.raw, 'e1042-fix'), at(r.rewrite, 'e1042-fix'),
          at(r.raw, 'charge-time'), at(r.rewrite, 'charge-time'),
          at(r.raw, 'bike-shipping'), at(r.rewrite, 'bike-shipping'),
          at(r.raw, 'refund-timing'), at(r.rewrite, 'refund-timing'), at(r.both, 'refund-timing'),
          at(r.raw, 'pads-warranty'), at(r.rewrite, 'pads-warranty'),
          at(r.glued, 'e1042-fix'), r.glued.top[i('interns')], r.glued.top[i('sick-carry')],
          r.rewrite.rr.filter((x, k) => x < r.raw.rr[k]).length,
        ];
      },
      expected: [0, 1, 1 / 3, 1, 0.5, 1, 1, 0, 1, 1, 0.5, 1, 'handbook-annual-leave', 'handbook-annual-leave', 2],
      tolerance: 1e-9,
    },
    {
      id: 'refund-stem',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const c = conv('refund-timing');
        const faq = tokenizeNoStopwords(s.docs.find((d) => d.id === 'faq-refunds').text);
        const top10 = ids(s.keyword(c.rewrite, 10));
        return [faq.includes('refund'), faq.includes('refunds'), top10[0], top10.includes('faq-refunds')];
      },
      expected: [false, true, 'ticket-4502', false],
    },
    {
      id: 'fused-tie',
      compute: async () => {
        const { kw } = await followUpRuns();
        const c = conv('refund-timing');
        const f = multiQuerySearch([c.followUp, c.rewrite], kw);
        return [f[0].id, f[0].score, f[1].id, f[1].score];
      },
      expected: ['faq-refunds', 0.016393, 'ticket-4502', 0.016393],
      tolerance: 0.000001,
    },
    {
      id: 'expansion',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const cases = JUDGMENTS.map((j) => ({ query: j.query, relevant: j.relevant }));
        const plain = evaluateRuns(cases, (q) => ids(s.keyword(q, 10)));
        const exp = evaluateRuns(cases, (q) => ids(s.keyword(expandQuery(q, SYNONYMS).query, 10)));
        const iEng = JUDGMENTS.findIndex((j) => j.query === 'What do engineers earn?');
        const iMoney = JUDGMENTS.findIndex((j) => j.query === 'How do I get my money back?');
        return [plain.recall, exp.recall, plain.mrr, exp.mrr, plain.rr[iEng], exp.rr[iEng], plain.rr[iMoney], exp.rr[iMoney], exp.top[iMoney], Object.keys(SYNONYMS).length];
      },
      expected: [0.85, 0.95, 0.9, 0.95, 0, 1, 1, 0.5, 'ticket-4502', 6],
      tolerance: 1e-9,
    },
    {
      id: 'decomp-worked',
      compute: async () => {
        const { s } = await loadBetterRetrieval();
        const kw = (q) => ids(s.keyword(q, 10));
        const d = DECOMPOSITIONS[1];
        const whole = kw(d.query).slice(0, 3);
        const [a, b] = d.subQueries.map(kw);
        const f = multiQuerySearch(d.subQueries, kw);
        const t = f.find((x) => x.id === 'ticket-4471');
        const e = f.find((x) => x.id === 'trail-error-codes');
        const cases = DECOMPOSITIONS.map((x) => ({ query: x.query, relevant: x.relevant, x }));
        const single = evaluateRuns(cases, (q) => kw(q));
        const multi = evaluateRuns(cases, (_, c) => ids(multiQuerySearch(c.x.subQueries, kw)));
        return [whole.includes('trail-error-codes'), a[0], b.indexOf('trail-error-codes') + 1, [t.ranks.q1, t.ranks.q2], t.score, [e.ranks.q1, e.ranks.q2], e.score, ids(f.slice(0, 3)).filter((id) => d.relevant.includes(id)).length, single.recall, multi.recall, single.mrr, multi.mrr];
      },
      expected: [false, 'trail-charging', 2, [2, 1], 0.032522, [8, 2], 0.030835, 2, 0.667, 0.833, 0.833, 0.667],
      tolerance: 0.0005,
    },
    {
      id: 'rewrite-cost',
      compute: async () => {
        const ai = createAI();
        const all = [];
        for (const c of CONVERSATIONS) all.push(await ai.chat({ messages: rewriteMessages(c.turns, c.followUp) }));
        const e = all[CONVERSATIONS.findIndex((c) => c.id === 'e1042-fix')];
        return [e.content, e.usage.input_tokens, e.usage.output_tokens, e.latency.total_ms, all.reduce((a, r) => a + r.usage.input_tokens, 0) / all.length, all.every((r, i) => r.content === CONVERSATIONS[i].rewrite)];
      },
      expected: ['How do I fix error E1042 on the Trail 500?', 75, 14, 549, 79.375, true],
      tolerance: 1e-9,
    },
    {
      id: 'empty-history-echo',
      compute: async () => {
        const ai = createAI();
        const r = await ai.chat({ messages: rewriteMessages([], 'How do I fix it?') });
        return [parseRewriteRequest(rewriteMessages([], 'How do I fix it?')[1].content).turns.length, r.content];
      },
      expected: [0, 'How do I fix it?'],
    },
    { id: 'conversation-count', compute: () => [CONVERSATIONS.length, DECOMPOSITIONS.length, JUDGMENTS.length], expected: [8, 3, 10] },
    { id: 'rrf-one', compute: () => reciprocalRankFusion([{ name: 'a', ids: ['x'] }])[0].score, expected: 0.016393, tolerance: 0.000001 },
  ],
};
