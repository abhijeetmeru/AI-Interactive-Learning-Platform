// Lesson #56 — Error Analysis.

import { round } from '../../engine/evals/stats.js';
import { tallyCategories, firstFailingStage, ceilingIfFixed } from '../../engine/evals/error-analysis.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS, FAILURE_NOTES } from '../evals/golden-set.js';

const tally = (v) => tallyCategories(FAILURE_NOTES[v]);
const stage = (v, id) => firstFailingStage(GOLDEN_SET.find((c) => c.id === id).goldDocs, BOT_RUNS[v].answers[id].retrieved);
const stages = (v) => {
  const out = {};
  for (const n of FAILURE_NOTES[v]) out[stage(v, n.id)] = (out[stage(v, n.id)] ?? 0) + 1;
  return out;
};
const passes = (v) => GOLDEN_SET.filter((c) => HUMAN_LABELS[v][c.id] === 'pass').length;

export default {
  id: 'error-analysis',
  topic: 56,
  title: 'Error Analysis',
  track: 'evals',
  level: 'intermediate',
  module: 11,
  minutes: 25,
  summary: 'Error analysis means reading your system\u2019s failures one by one, writing down what went wrong in plain words, grouping those notes into categories, and counting them. The biggest category is usually where the next improvement is. In the Ask Acme set, 4 of v1\u2019s 10 failures come from retrieving the wrong document, so fixing retrieval comes before polishing the prompt.',
  objectives: [
    'Read failures and write open-ended notes before deciding on categories.',
    'Group notes into categories and rank them in a Pareto table.',
    'Use the pipeline (retrieval, then generation) to find where a failure started.',
    'Estimate the most a fix can gain, and decide what to fix first.',
  ],
  prerequisites: ['golden-datasets'],
  related: ['llm-as-judge', 'human-labeling', 'hybrid-search', 'query-rewriting', 'tracing', 'user-feedback-loops'],
  keyTerms: [
    { term: 'error analysis', definition: 'Systematically reading a system\u2019s failures, describing and categorising them, and counting the categories to decide what to fix.' },
    { term: 'open coding', definition: 'Writing a short free-text note on each failure without a fixed list of categories (a term borrowed from qualitative research).' },
    { term: 'axial coding', definition: 'Grouping open-coding notes into a small number of categories afterwards.' },
    { term: 'failure category', definition: 'A named kind of failure, such as "wrong document retrieved" or "made something up", that several failures share.' },
    { term: 'Pareto table', definition: 'Categories sorted from most to least frequent, with each one\u2019s share and the running (cumulative) share.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Read 50 failed answers and tag why each failed (wrong document retrieved: 40%, misread question: 25%…), then fix the biggest category first.' },
      { type: 'p', text: 'A mechanic does not replace parts at random. They listen to the engine, note every symptom, see that most point to one fault, and fix that first.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Collect failures', detail: 'from the golden set or real traffic' },
          { label: 'Read and note', detail: 'open coding: what went wrong?' },
          { label: 'Group', detail: 'axial coding: name the categories' },
          { label: 'Count', detail: 'Pareto table' },
          { label: 'Fix the biggest', detail: 'then measure again' },
        ],
      },
      { type: 'p', text: '[[Error analysis]] is the step between "the pass rate is 58%" and "here is what we change". You read every failure, write a short note on each in your own words ([[open coding]]), only then group the notes into categories ([[axial coding]]), and count.' },
      { type: 'p', text: 'This lesson uses v1\u2019s 10 failures on the Ask Acme golden set, with the notes Priya, the support lead, wrote while reading them.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Answers, notes and categories are invented for the course; the counts are computed from them.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**A pass rate says how much, not why.** 10 failures could be 10 different problems or one problem 10 times.',
          '**Teams fix what they guess.** Without counting, the loudest or most recent failure gets the work.',
          '**Generic categories miss your problems.** Starting from a ready-made list ("hallucination, toxicity…") hides failures specific to your product, such as Hinglish questions.',
          '**It tells you what to measure next.** Each category can become a targeted check or a set of new golden cases.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'v1 fails 10 Ask Acme questions. Which do you expect to be the biggest single cause?',
        checkId: 'tally-v1',
        options: [
          { text: 'The model made facts up', explain: 'That happened twice (a lock brand, a frame size), but it is not the biggest.' },
          { text: 'The right document was never retrieved', correct: true, explain: '4 of 10 failures (40%): with the wrong page in front of it, the model could not answer correctly.' },
          { text: 'The tone was wrong', explain: 'No v1 failure was about tone.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Open coding: one note per failure, in plain words.** Write what you see, specific enough that someone else could check it. Do not pick categories yet: the point is to notice failures you did not expect.' },
      {
        type: 'table',
        caption: 'Three of Priya\u2019s notes on v1 failures.',
        head: ['Case', 'Note'],
        rows: [
          ['g02', 'Gave the 30-day accessory window for a bike. The returns FAQ was not retrieved, only refunds and shipping.'],
          ['g08', 'Saw "5 years" and said yes, ignoring that it was a crash. The page it had says crash damage is not covered.'],
          ['g22', 'Had the right rule (14 days) but got the date wrong: 4 March + 14 days is 18 March, so the answer is no.'],
        ],
      },
      { type: 'p', text: 'Note the *first* thing that went wrong. In g02 the answer is wrong, but the cause is upstream: the right page was never retrieved.' },
      { type: 'p', text: '**2. Axial coding: group the notes.** Reading the 10 notes together, Priya settled on 6 [[failure category]] names. Then count them in a [[Pareto table]]:' },
      {
        type: 'table',
        caption: 'v1 failures by category (tallyCategories in engine/evals/error-analysis.js).',
        head: ['Category', 'Failures', 'Share', 'Cumulative'],
        rows: [
          ['wrong document retrieved', '4 (g02, g07, g23, g24)', '40%', '40%'],
          ['made something up', '2 (g18, g19)', '20%', '60%'],
          ['date or arithmetic error', '1 (g22)', '10%', '70%'],
          ['incomplete steps', '1 (g11)', '10%', '80%'],
          ['leaked confidential data', '1 (g20)', '10%', '90%'],
          ['misread the question', '1 (g08)', '10%', '100%'],
        ],
      },
      { type: 'p', text: 'The top two categories cover 60% of the failures. The retrieval failures share causes you can see in the notes: typos ("wrranty", "batery"), a Hinglish question, and wording that keyword search does not connect to the right page. That points to a fix: hybrid search, which is exactly what v2 added.' },
      { type: 'p', text: '**3. Use the pipeline to find where it started.** If the case lists its gold documents, code can give a hint: if none of them was retrieved, retrieval failed first; if one was, the model went wrong after retrieval.' },
      {
        type: 'code',
        lang: 'js',
        code: `function firstFailingStage(goldDocs, retrieved) {
  if (!goldDocs.length) return 'no gold documents';   // the right answer is to decline: read it
  return goldDocs.some((d) => retrieved.includes(d)) ? 'generation' : 'retrieval';
}`,
        notes: [{ line: 3, text: 'some, not every: one gold page is enough to answer.' }],
      },
      { type: 'p', text: 'For v1 this gives retrieval for 4 failures, generation for 3 (g08, g11, g22: the right page was there, the model misused it) and "no gold documents" for 3 (g18, g19, g20, where the right answer is to decline). It agrees with Priya on all 4 retrieval failures, but it cannot name the generation problems; only reading can.' },
      { type: 'p', text: '**4. Estimate the most a fix can gain.** If every failure in a category were fixed and nothing else changed, the pass rate would rise by that category\u2019s count:' },
      {
        type: 'worked',
        title: 'Fixing retrieval for v1',
        checkId: 'ceiling',
        steps: [
          { text: 'Passing now', value: '14 of 24 (58.3%)' },
          { text: 'Retrieval failures', value: '4' },
          { text: 'At most after the fix', value: '18 of 24' },
        ],
        result: 'Ceiling: 75.0%, a gain of at most 16.7 points',
      },
      { type: 'p', text: 'It is a ceiling, not a forecast: fixes can break other cases. v2 shows both sides. Its hybrid search fixed all four retrieval failures but introduced a new one (g17, the City 3 lights page ranked below folding and range). Running error analysis again on v2\u2019s 3 failures gives one failure in each of three categories: wrong document retrieved (g17), incomplete steps (g11) and date or arithmetic error (g22). The last two survived both versions, so they are the next things to work on.' },
      { type: 'p', text: '**5. How many to read.** Read until new failures stop producing new categories. Practitioners often suggest reading at least 50–100 failures from real traffic; with fewer, a category of one may be noise. Here there are only 10, so treat the single-failure categories as hunches to confirm.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Teams usually do error analysis on traces (the full record of a request: retrieved passages, tool calls, prompts), in a spreadsheet or an evaluation tool, often with two people reading and comparing categories. The terms open and axial coding come from qualitative research. An LLM can help suggest groupings once the notes exist, but the reading and the first notes should be human: that is where you learn what your product actually does wrong.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through v1\u2019s failures with Priya\u2019s notes, then see them grouped and counted. Switch to v2 to see what is left after its fixes.' },
      { type: 'viz', id: 'error-analysis' },
    ],
    code: [
      { type: 'p', text: 'The playground has the notes (`ai.golden.notes.v1`, `.v2`), `ai.tallyCategories(notes)`, `ai.firstFailingStage(goldDocs, retrieved)` and `ai.ceilingIfFixed({ passes, total, fixedCount })`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ea-tally',
            title: 'Pareto table for each version',
            description: 'Count failure categories, largest first.',
            code: `for (const v of ['v1', 'v2']) {
  console.log(v);
  for (const t of ai.tallyCategories(ai.golden.notes[v])) {
    console.log('  ' + t.category.padEnd(26), t.count, Math.round(t.cumulative * 100) + '%', t.ids.join(' '));
  }
}
`,
          },
          {
            id: 'ea-stage',
            title: 'Where did each failure start?',
            description: 'The automatic retrieval-or-generation hint beside Priya\u2019s category.',
            code: `for (const n of ai.golden.notes.v1) {
  const c = ai.golden.cases.find((x) => x.id === n.id);
  const stage = ai.firstFailingStage(c.goldDocs, ai.golden.runs.v1.answers[n.id].retrieved);
  console.log(n.id, stage.padEnd(18), '| Priya:', n.category);
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Good for', 'Watch out for'],
        rows: [
          ['Read and note by hand (open, then axial coding)', 'Finding problems specific to your product', 'Takes time; one reader\u2019s categories can be idiosyncratic'],
          ['Fixed list of categories from the start', 'Speed and comparing over time', 'Misses failures nobody anticipated'],
          ['Automatic hints (pipeline stage, an LLM suggesting groups)', 'Sorting large volumes quickly', 'Hints, not conclusions: check them by reading'],
        ],
      },
      { type: 'p', text: 'A practical mix: read and note the first 50–100 failures by hand, settle categories, then use the categories (as checks or judge criteria) to count new failures automatically, and read again when something new appears.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Choosing categories before reading.** You will only see what you expected to see.',
          '**Vague notes** ("bad answer"). Write what was wrong, specifically enough that someone else could check it.',
          '**Blaming the last step.** A wrong answer from a wrong document is a retrieval failure.',
          '**Fixing the most memorable failure** instead of the most frequent one.',
          '**Treating the ceiling as a promise.** Measure again after the fix; v2 fixed 4 retrieval failures and caused 1.',
          '**Doing it once.** Each fix changes what fails next.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Read every failure and write a specific note before naming categories.',
          'Group and count: for v1, "wrong document retrieved" is 4 of 10 failures (40%), and the top two categories cover 60%.',
          'Use gold documents to see whether retrieval or generation failed first; read to understand the rest.',
          'Fixing a category can gain at most its count (14 → at most 18 of 24 here); measure again after.',
          'Repeat after every fix: g11 and g22 survived both versions, so they are next.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ea-first',
      type: 'predict',
      difficulty: 'easy',
      title: 'What to fix first',
      task: 'Looking at v1\u2019s Pareto table, which change should come first?',
      expected: 'The category to fix first.',
      verify: () => (tally('v1')[0].category === 'wrong document retrieved' ? 'Improve retrieval (for example hybrid search)' : 'something else'),
      options: [
        { text: 'Improve retrieval (for example hybrid search)', correct: true, why: 'It causes the most failures: 4 of 10.' },
        { text: 'Add "never invent products" to the prompt', why: 'Worth doing, but it addresses 2 failures, not 4.' },
        { text: 'Teach the model date arithmetic', why: 'One failure; confirm it is a pattern first.' },
      ],
      hints: ['Which category has the largest count?'],
      solution: { explanation: '"Wrong document retrieved" causes 4 of the 10 failures. The notes show why (typos, Hinglish, vocabulary mismatch), which points to hybrid search.' },
    },
    {
      id: 'ea-share',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Share of the top category',
      task: 'What percentage of v1\u2019s failures are "wrong document retrieved"?',
      expected: 'A percentage.',
      answer: 40,
      tolerance: 0,
      verify: () => tally('v1')[0].share * 100,
      hints: ['4 of 10 failures.'],
      solution: { explanation: '4 / 10 = **40%**.' },
    },
    {
      id: 'ea-ceiling',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The ceiling for another fix',
      task: 'If every v1 failure in "made something up" were fixed and nothing else changed, what is the highest pass rate v1 could reach, in percent (one decimal)?',
      expected: 'A percentage.',
      answer: 66.7,
      tolerance: 0.05,
      verify: () => ceilingIfFixed({ passes: passes('v1'), total: 24, fixedCount: tally('v1').find((t) => t.category === 'made something up').count }).after * 100,
      hints: ['(14 + 2) / 24'],
      solution: { explanation: '(14 + 2) / 24 = **66.7%**, less than the 75.0% ceiling for fixing retrieval.' },
    },
    {
      id: 'ea-stage-g08',
      type: 'predict',
      difficulty: 'medium',
      title: 'Where did g08 go wrong?',
      task: 'For g08 ("I crashed and bent the frame…"), the gold document is faq-warranty and v1 retrieved faq-warranty. What does firstFailingStage say?',
      expected: 'The pipeline stage.',
      verify: () => ({ generation: 'generation: the right page was there and the model misused it', retrieval: 'retrieval', 'no gold documents': 'no gold documents' })[stage('v1', 'g08')],
      options: [
        { text: 'generation: the right page was there and the model misused it', correct: true, why: 'The page says crash damage is not covered; the model ignored that.' },
        { text: 'retrieval', why: 'The gold document was retrieved.' },
        { text: 'no gold documents', why: 'g08 has a gold document.' },
      ],
      hints: ['Was any gold document in the retrieved list?'],
      solution: { explanation: 'The right page was retrieved, so the failure started in generation. Priya\u2019s note names it more precisely: the model misread the question.' },
    },
    {
      id: 'ea-order',
      type: 'design',
      difficulty: 'medium',
      title: 'Categories first or notes first?',
      task: 'Your team wants to start error analysis with the list "hallucination, toxicity, refusal, other". What do you suggest?',
      expected: 'The better process.',
      verify: () => (tally('v1').some((t) => t.category === 'wrong document retrieved') ? 'Write a note on each failure first, then group the notes into categories' : 'something else'),
      options: [
        { text: 'Write a note on each failure first, then group the notes into categories', correct: true, why: 'Categories should come from your failures, not before them.' },
        { text: 'Use the list; it covers most AI failures', why: 'It would file the biggest Ask Acme problem, retrieval, under "other" or "hallucination".' },
        { text: 'Skip categories; just fix failures one by one', why: 'Then you cannot see which problem is biggest.' },
      ],
      hints: ['Where would "the right document was never retrieved" go in that list?'],
      solution: { explanation: 'Open coding first, axial coding second. The generic list would have hidden v1\u2019s largest category, which is specific to a retrieval system.' },
    },
    {
      id: 'ea-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Build the Pareto table',
      task: 'Write `pareto(notes)` returning `[{ category, count, cumulative }]`, largest count first (ties in alphabetical order), where `cumulative` is the running share of all failures (0–1).',
      expected: 'Matches the Pareto table for v1.',
      starter: `function pareto(notes) {
  const counts = {};
  for (const n of notes) counts[n.category] = 1;
  return Object.entries(counts).map(([category, count]) => ({ category, count, cumulative: 0 }));
}

console.log(pareto(ai.golden.notes.v1));
`,
      checkCode: `const p = pareto(ai.golden.notes.v1);
ai.checkEqual('six categories', p.length, 6);
ai.checkEqual('largest first', p[0] && [p[0].category, p[0].count], ['wrong document retrieved', 4]);
ai.checkClose('cumulative after two categories', p[1] && p[1].cumulative, 0.6, 1e-9);
ai.checkClose('cumulative ends at 1', p.at(-1) && p.at(-1).cumulative, 1, 1e-9);
ai.checkEqual('ties in alphabetical order', p.slice(2).map((x) => x.category), ['date or arithmetic error', 'incomplete steps', 'leaked confidential data', 'misread the question']);
const q = pareto(ai.golden.notes.v2);
ai.checkEqual('works for v2 too', q.map((x) => x.count), [1, 1, 1]);`,
      hints: ['Count with counts[c] = (counts[c] ?? 0) + 1.', 'Sort by count descending, then by name with localeCompare; then add up the running share.'],
      solution: {
        code: `function pareto(notes) {
  const counts = {};
  for (const n of notes) counts[n.category] = (counts[n.category] ?? 0) + 1;
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  let running = 0;
  return rows.map(([category, count]) => {
    running += count;
    return { category, count, cumulative: running / notes.length };
  });
}

console.log(pareto(ai.golden.notes.v1));
`,
        explanation: 'Sorting by count and keeping a running total gives the Pareto table: you can read off that the first two categories cover 60% of failures.',
      },
    },
    {
      id: 'ea-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Too strict about retrieval',
      task: 'This `stage(goldDocs, retrieved)` calls a failure a retrieval failure unless *every* gold document was retrieved. A case whose answer is on either of two pages is then blamed on retrieval even when one of them was found. Fix it.',
      expected: 'One retrieved gold page is enough for "generation".',
      starter: `function stage(goldDocs, retrieved) {
  if (!goldDocs.length) return 'no gold documents';
  return goldDocs.every((d) => retrieved.includes(d)) ? 'generation' : 'retrieval';
}

console.log(stage(['trail-warranty', 'faq-warranty'], ['faq-warranty']));
`,
      checkCode: `ai.checkEqual('one of two gold pages found', stage(['trail-warranty', 'faq-warranty'], ['faq-warranty', 'city-lights']), 'generation');
ai.checkEqual('none found', stage(['faq-returns'], ['faq-refunds', 'faq-shipping']), 'retrieval');
ai.checkEqual('no gold documents', stage([], ['faq-shipping']), 'no gold documents');
let same = 0;
for (const n of ai.golden.notes.v1) {
  const c = ai.golden.cases.find((x) => x.id === n.id);
  const r = ai.golden.runs.v1.answers[n.id].retrieved;
  if (stage(c.goldDocs, r) === ai.firstFailingStage(c.goldDocs, r)) same++;
}
ai.checkEqual('agrees with ai.firstFailingStage on all v1 failures', same, 10);`,
      hints: ['"At least one" is Array.prototype.some.'],
      solution: {
        code: `function stage(goldDocs, retrieved) {
  if (!goldDocs.length) return 'no gold documents';
  return goldDocs.some((d) => retrieved.includes(d)) ? 'generation' : 'retrieval';
}

console.log(stage(['trail-warranty', 'faq-warranty'], ['faq-warranty']));
`,
        explanation: 'g07 and g23 can be answered from either warranty page. If one was retrieved, the model had what it needed, so the failure started in generation.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is open coding in error analysis?',
      options: [
        { text: 'Writing a short free-text note on each failure before deciding on categories', correct: true, explain: 'Categories come later, from the notes.' },
        { text: 'Publishing your evaluation code as open source', explain: 'Unrelated.' },
        { text: 'Tagging each failure with a category from a fixed list', explain: 'That skips the step that finds unexpected failures.' },
      ],
    },
    {
      question: 'An answer is wrong because the right document was never retrieved. Which category fits?',
      options: [
        { text: 'A retrieval failure: the first thing that went wrong', correct: true, explain: 'The model never had the information.' },
        { text: 'A hallucination', explain: 'That describes the symptom, not where it started.' },
        { text: 'A tone problem', explain: 'Unrelated.' },
      ],
    },
    {
      question: 'Fixing a category with 4 of 10 failures, on a set where 14 of 24 pass, will…',
      options: [
        { text: 'raise the pass rate to at most 18 of 24; measure again to find out', correct: true, explain: 'It is a ceiling: fixes can also break other cases.' },
        { text: 'certainly raise it to 18 of 24', explain: 'v2 fixed retrieval and broke g17.' },
        { text: 'raise it by 40 percentage points', explain: '40% is the share of failures, not of all cases.' },
      ],
    },
    {
      question: 'When can you stop reading failures?',
      options: [
        { text: 'When new failures stop adding new categories', correct: true, explain: 'Then you have found the main problems for now.' },
        { text: 'After the first five', explain: 'Too few to see which categories are common.' },
        { text: 'Never: read every failure forever', explain: 'Once categories are stable, count new failures by category and read when something new appears.' },
      ],
    },
  ],

  checks: [
    { id: 'tally-v1', compute: () => tally('v1').map((t) => [t.category, t.count, round(t.share * 100, 1), round(t.cumulative * 100, 1)]), expected: [['wrong document retrieved', 4, 40, 40], ['made something up', 2, 20, 60], ['date or arithmetic error', 1, 10, 70], ['incomplete steps', 1, 10, 80], ['leaked confidential data', 1, 10, 90], ['misread the question', 1, 10, 100]] },
    { id: 'ceiling', compute: () => { const c = ceilingIfFixed({ passes: passes('v1'), total: 24, fixedCount: 4 }); return [passes('v1'), round(c.before * 100, 1), round(c.after * 100, 1), round(c.gain * 100, 1)]; }, expected: [14, 58.3, 75, 16.7] },
    { id: 'stages-v1', compute: () => [stages('v1'), ['g08', 'g11', 'g22'].map((id) => stage('v1', id)), FAILURE_NOTES.v1.filter((n) => n.category === 'wrong document retrieved').every((n) => stage('v1', n.id) === 'retrieval')], expected: [{ retrieval: 4, generation: 3, 'no gold documents': 3 }, ['generation', 'generation', 'generation'], true] },
    { id: 'tally-v2', compute: () => [FAILURE_NOTES.v2.length, tally('v2').map((t) => t.category), stage('v2', 'g17')], expected: [3, ['date or arithmetic error', 'incomplete steps', 'wrong document retrieved'], 'retrieval'] },
    { id: 'v1-failures', compute: () => FAILURE_NOTES.v1.length, expected: 10 },
  ],
};
