// Lesson #99 — RAG vs Fine-tuning.

import { simulateWeeks, factAt, answer, promptTokens, monthlyCost, decide, styleCheck, composeReply, retrieve, CASES, ASSUMPTIONS } from '../../engine/tuning/rag-vs-ft.js';
import { QUESTIONS, WEEKS, FACTS } from '../../data/tuning/catalog.js';
import { tuningSetup } from '../../engine/tuning/lesson-setup.js';

const countOf = async () => (await tuningSetup()).count;
const sim = (setup, o) => { const s = simulateWeeks(setup, o); return [s.correct, s.wrong, s.declined]; };
const caseById = (id) => CASES.find((c) => c.id === id);
const r2 = (x) => Math.round(x * 100) / 100;

export default {
  id: 'rag-vs-fine-tuning',
  topic: 99,
  title: 'RAG vs Fine-tuning',
  track: 'llm',
  level: 'advanced',
  module: 17,
  minutes: 25,
  summary: 'Retrieval (RAG) and fine-tuning solve different problems. Facts that change belong in documents the model reads at question time; style, format and behaviour can be trained into the weights. This lesson runs twelve weeks of Acme\u2019s changing prices and policies through four setups: a fine-tuned model got 63 of 187 answers confidently wrong, retrieval none; fine-tuning for the house style shrank every prompt from 269 to 64 tokens. Combining them got both.',
  objectives: [
    'Decide between prompting, RAG, fine-tuning or both from a few properties of the problem.',
    'Explain why fine-tuning is a poor way to keep facts current, and what it is good at.',
    'Compare the setups on accuracy over time, style, prompt size and update cost.',
  ],
  prerequisites: ['lora', 'embeddings', 'hallucinations'],
  related: ['system-prompts', 'few-shot-prompting', 'faithfulness', 'distillation', 'prompt-caching'],
  keyTerms: [
    { term: 'RAG', definition: 'Retrieval-augmented generation: search your documents for each question and put the best passages into the prompt, so the model answers from them.' },
    { term: 'knowledge cutoff', definition: 'The date after which a model has seen nothing. For a fine-tuned model, its training data\u2019s date.' },
    { term: 'stale answer', definition: 'An answer that was right when the model was trained and is wrong now.' },
    { term: 'house style', definition: 'The fixed way a company wants replies written: greeting, length, formats, sign-off.' },
    { term: 'retraining', definition: 'Running fine-tuning again on updated data so the weights catch up.' },
  ],
  checked: [
    { subject: 'Ovadia et al., "Fine-Tuning or Retrieval? Comparing Knowledge Injection in LLMs" (arXiv 2312.05934 v3)', version: 'v3, 30 Jan 2024', date: '2026-12-21', source: 'arxiv.org/abs/2312.05934 (stored copy)' },
    { subject: 'Gekhman et al., "Does Fine-Tuning LLMs on New Knowledge Encourage Hallucinations?" (arXiv 2405.05904 v3)', version: 'v3, 1 Oct 2024', date: '2026-12-21', source: 'arxiv.org/abs/2405.05904 (stored copy)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Facts that change (prices, policies) → RAG. Style, format or behaviour → fine-tuning.' },
      { type: 'p', text: 'A new shop assistant is trained once on how to greet customers and write receipts (fine-tuning). For today\u2019s prices they look at the price list on the counter (retrieval), because the list changes every week and nobody retrains the assistant for that.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[RAG]] looks things up at question time: search, put the passages in the prompt, answer from them. Fine-tuning changes the model\u2019s weights from examples, once, until the next [[retraining]]. They are not rivals so much as tools for different jobs:' },
      { type: 'table', head: ['', 'RAG', 'Fine-tuning'], rows: [
        ['Keeps facts current', 'Yes: edit the documents', 'No: frozen at its training data (its [[knowledge cutoff]])'],
        ['Can cite where an answer came from', 'Yes: the retrieved passages', 'No'],
        ['Per-user permissions', 'Filter what is retrieved', 'Weights cannot hide facts per user'],
        ['Teaches a style, format or behaviour', 'Only through instructions and examples in every prompt', 'Yes, from examples'],
        ['Prompt size per request', 'Grows with passages (and instructions)', 'Short: the behaviour is in the weights'],
        ['Needs', 'Documents, search, an index', 'Hundreds or more good examples, training runs, evals'],
      ] },
    ],
    whyNeeded: [
      { type: 'p', text: 'Teams often reach for fine-tuning to "teach the model our data". Studies say this works poorly for facts: Ovadia et al. found RAG beat unsupervised fine-tuning for both knowledge the model had seen and entirely new knowledge, and that models struggle to learn new facts by fine-tuning unless they see "numerous variations of the same fact". Gekhman et al. found examples with new knowledge are "learned significantly slower" and, once learned, increase the tendency to hallucinate; fine-tuning mostly "teaches them to use" what they already know more efficiently. And even a perfectly memorised fact goes stale the day it changes.' },
    ],
    predict: [
      { type: 'predict', question: 'The Trail 500\u2019s price rises from ₹84,999 to ₹89,999 in week 8. A model fine-tuned on week 0\u2019s catalogue is asked its price in week 9. What does it say?', checkId: 'stale', options: [
        { text: '₹84,999, confidently', correct: true, explain: 'Its weights hold week 0. Nothing tells it the price changed, so it does not hedge.' },
        { text: '₹89,999', explain: 'Only retrieval (or retraining) can know week 8\u2019s price.' },
        { text: 'It says it does not know', explain: 'It has no way to tell that its fact is out of date.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Twelve weeks at Acme.** 16 customer questions (prices of 7 products, stock of 4, 4 policies, and "Do you sell the City 300 Plus?") are asked every week. Over the weeks the helmet goes on sale and back, a bike sells out and returns, the return window drops from 30 to 15 days, the free-shipping threshold rises, the Trail 500 and the lock get dearer, and the City 300 Plus launches in week 5. That makes 187 question-weeks (15 questions before the launch, 16 after).' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Retrieval is real BM25 over that week\u2019s shop pages. What the fine-tuned model stores is an assumption you can change: by default it reproduces 75% of the facts it was trained on and gives a confident wrong value for the rest (no study gives a single number; the default is illustrative).' },
      { type: 'table', caption: 'Answers over 12 weeks (187 question-weeks).', head: ['Setup', 'Right', 'Confidently wrong', 'Declined'], rows: [
        ['Base model + style guide (no Acme facts)', '0', '0', '187'],
        ['Base model + style guide + RAG', '182', '0', '5'],
        ['Fine-tuned on week 0 (facts + style)', '124', '63', '0'],
        ['Fine-tuned for style + RAG', '182', '0', '5'],
      ] },
      { type: 'p', text: 'The fine-tuned model starts at 12 of 15 right and drifts to 9 of 16 by week 11 as facts change; asked about the City 300 Plus price, which did not exist when it was trained, it answers with another product\u2019s price ([[stale answer]]s and inventions look exactly like right answers). RAG\u2019s only misses are the 5 weeks before the launch, when "Do you sell the City 300 Plus?" finds no page and it says it will check: retrieval cannot prove something does not exist, but it does not invent.' },
      { type: 'p', text: '**2. Even perfect memory goes stale.** Give the fine-tuned model perfect recall of its training data: 150 of 187 right, because 37 answers changed after week 0. Retraining every 4 weeks: 166. Retraining every week: all 187, at the cost of 12 training runs, each needing new examples, evals and a deployment. Editing a page for retrieval takes a minute.' },
      { type: 'p', text: '**3. What fine-tuning buys: style in the weights.** Acme\u2019s [[house style]] has four checkable rules (start with "Hi!", at most 40 words, prices like ₹84,999, end with "— Acme Support"). The base model follows them only with the style guide and three examples in every prompt; the fine-tuned model learned them. Prompt sizes for "How much does the Trail 500 e-bike cost?" (real token counts):' },
      { type: 'table', caption: 'Input tokens for one question.', head: ['Setup', 'Instructions + examples', 'Retrieved pages', 'Question', 'Total'], rows: [
        ['Base + style guide', '215', '—', '11', '226'],
        ['Base + style guide + RAG', '215', '43', '11', '269'],
        ['Fine-tuned', '10', '—', '11', '21'],
        ['Fine-tuned + RAG', '10', '43', '11', '64'],
      ] },
      { type: 'p', text: 'At an illustrative 20,000 requests a day and $1 / $4 per million input / output tokens, that is about $230 a month with RAG and the style guide, against $107 with a style-tuned model plus RAG, before training costs. Two things can erase the saving: providers may charge more per token for a fine-tuned model (at twice the price, the tuned setup costs $214), and the training runs themselves. [Prompt caching](#/lesson/prompt-caching) can also cut the cost of a long, repeated instruction block without any training.' },
      { type: 'p', text: '**4. Rules of thumb.** In code (`ai.decideApproach`): facts change, answers need citations, or users see different documents → retrieval. A consistent style or behaviour that prompting does not reach, with at least a hundred or so good examples (or volume high enough that long instructions are expensive) → fine-tuning. Both → both. Neither, or no measured problem yet → start with prompting and evals.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The fine-tuned model\u2019s memory here is a stated assumption, not a measurement, and real retrieval also fails (wrong passages, missing documents) and must be evaluated (see [Faithfulness](#/lesson/faithfulness)). Fine-tuned models can also ignore retrieved context that contradicts what they learned; test that. The decision rules are a starting point; measure your own task.' },
    ],
    visual: [
      { type: 'p', text: 'Pick a setup and step through the weeks. Change how much the fine-tuned model remembers and how often it is retrained.' },
      { type: 'viz', id: 'rag-vs-fine-tuning' },
    ],
    code: [
      { type: 'p', text: '`ai.factAt(key, week)`, `ai.shopRetrieve(question, week)`, `ai.answerAs(setup, question, week, { factRecall, retrainEveryWeeks })`, `ai.simulateWeeks(setup, opts)`, `ai.styleCheck(reply)`, `ai.promptTokens(setup)`, `ai.monthlyCost({ requestsPerDay, prices, tunedPriceFactor })` and `ai.decideApproach(properties)` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'rvf-weeks', title: 'Twelve weeks', description: 'Right, confidently wrong and declined for each setup.', code: `for (const setup of Object.keys(ai.tuning.setups)) {
  const s = ai.simulateWeeks(setup);
  console.log(setup.padEnd(7), 'right', s.correct, 'wrong', s.wrong, 'declined', s.declined, '| by week:', s.weeks.map((w) => w.correct).join(' '));
}
` },
        { id: 'rvf-retrain', title: 'Retraining', description: 'Perfect memory, retrained at different rates.', code: `for (const every of [0, 4, 1]) {
  const s = ai.simulateWeeks('ft', { factRecall: 1, retrainEveryWeeks: every });
  console.log(every ? 'retrain every ' + every + ' week(s)' : 'never retrain', s.correct, 'of', s.total);
}
` },
        { id: 'rvf-decide', title: 'Which approach?', description: 'The rule of thumb on six cases.', code: `for (const c of ai.tuning.cases) {
  const d = ai.decideApproach(c);
  console.log(d.choice.padEnd(14), c.title);
  console.log('   ', d.reasons.join('; '));
}
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Setup', 'Strength', 'Weakness'], rows: [
        ['Prompting only', 'Nothing to build; change in minutes', 'Long prompts for style; no private facts'],
        ['RAG', 'Current facts, citations, permissions', 'Retrieval can miss; longer prompts; an index to run'],
        ['Fine-tuning', 'Consistent behaviour, short prompts, can use a smaller model', 'Facts go stale; training data and evals; retraining to change'],
        ['Fine-tuning + RAG', 'Style from weights, facts from documents', 'Both systems to build and evaluate'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Fine-tuning to teach changing facts.** 63 confident wrong answers in twelve weeks here, and no warning sign on any of them.',
        '**Fine-tuning before trying prompts.** If a prompt (and structured outputs) already gets the format right, training adds cost and a model to maintain.',
        '**Fine-tuning with 20 examples.** Collect and review examples first; quality matters more than count.',
        '**Assuming RAG is always right.** Evaluate retrieval and faithfulness like any other component.',
        '**Comparing per-token prices only.** Count prompt length, training runs and retraining as facts change.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Facts that change, citations, permissions → RAG. Style, format, behaviour → fine-tuning. Both → both.',
        'A model fine-tuned on week 0 answered 63 of 187 questions confidently wrong; RAG got 182 right and declined 5.',
        'Even perfect memory went stale: 150 of 187 right without retraining.',
        'Style in the weights shrank the prompt from 269 to 64 tokens (with retrieval).',
        'Start with prompting and evals; add retrieval or training for a measured gap.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'rvf-easy-stale',
      type: 'predict',
      difficulty: 'easy',
      title: 'The return window',
      task: 'Acme cuts its return window from 30 to 15 days in week 6. In week 7, what does a model fine-tuned on week 0 tell a customer, assuming it remembered the policy?',
      expected: 'One option.',
      options: [
        { text: '30 days', correct: true, why: 'Its training data said 30.' },
        { text: '15 days', why: 'It never saw the change.' },
        { text: 'That the policy recently changed', why: 'It cannot know.' },
      ],
      verify: () => (answer('ft', QUESTIONS.find((q) => q.id === 'q12'), 7, { factRecall: 1 }).value === 30 ? '30 days' : '15 days'),
      hints: ['What did the training data contain?'],
      solution: { explanation: 'A stale answer looks exactly like a right one. RAG would read this week\u2019s returns page.' },
    },
    {
      id: 'rvf-easy-voice',
      type: 'design',
      difficulty: 'easy',
      title: 'Brand voice at scale',
      task: 'Acme wants every support reply in its house voice, 30,000 replies a day. The facts in replies come from the order system, not from the model. A prompt with the style guide works but is long, and 2,000 approved example replies exist. What do you choose?',
      expected: 'One option.',
      options: [
        { text: 'Fine-tune on the 2,000 examples', correct: true, why: 'A consistent behaviour with plenty of examples, and the volume makes long instructions expensive.' },
        { text: 'RAG over the style guide', why: 'Retrieval adds facts; it does not make the model write differently.' },
        { text: 'Keep the long prompt and do nothing', why: 'Possible, but measure: 215 instruction tokens on every request add up.' },
      ],
      verify: () => (decide(caseById('voice')).choice === 'fine-tune' ? 'Fine-tune on the 2,000 examples' : 'RAG over the style guide'),
      hints: ['Is the problem facts or behaviour?'],
      solution: { explanation: 'Also try prompt caching on the long instruction block; it may close most of the cost gap without training.' },
    },
    {
      id: 'rvf-medium-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How much shorter?',
      task: 'With the style guide and retrieval the prompt is 269 tokens; with a style-tuned model and retrieval it is 64. What percentage of the input tokens does the tuned setup save? One decimal.',
      expected: 'A percentage.',
      answer: 76.2,
      tolerance: 0.05,
      verify: async () => { const c = await countOf(); return Math.round((1 - promptTokens(c, 'ft+rag').total / promptTokens(c, 'rag').total) * 1000) / 10; },
      hints: ['1 − 64 / 269.'],
      solution: { explanation: '**76.2%** of the input tokens, on every request, before any difference in the price per token.' },
    },
    {
      id: 'rvf-medium-month',
      type: 'calculate',
      difficulty: 'medium',
      title: 'A month of requests',
      task: 'At 20,000 requests a day for 30 days and illustrative prices ($1 / $4 per million input / output tokens), RAG with the style guide costs $230.14 a month and the style-tuned model with RAG $107.14. If the tuned model\u2019s tokens cost twice as much, what does the tuned setup cost per month? Two decimals.',
      expected: 'Dollars.',
      answer: 214.28,
      tolerance: 0.005,
      verify: async () => r2(monthlyCost(await countOf(), { tunedPriceFactor: 2 }).find((x) => x.setup === 'ft+rag').monthly),
      hints: ['Twice the per-request cost.'],
      solution: { explanation: '**$214.28**: the saving almost disappears before counting training runs. Use your provider\u2019s real prices.' },
    },
    {
      id: 'rvf-medium-hr',
      type: 'design',
      difficulty: 'medium',
      title: 'A staff policy assistant',
      task: 'HR policies change monthly, answers must cite the policy page, and some pages are for managers only. What do you build?',
      expected: 'One option.',
      options: [
        { text: 'RAG with permission filters on what is retrieved', correct: true, why: 'Changing facts, citations and per-user access are all retrieval jobs.' },
        { text: 'Fine-tune monthly on all policies', why: 'Stale between runs, no citations, and the weights would show managers-only pages to everyone.' },
        { text: 'A long prompt containing every policy', why: 'Everyone sees everything, and it grows with every page.' },
      ],
      verify: () => (decide(caseById('policy-bot')).choice === 'rag' ? 'RAG with permission filters on what is retrieved' : 'Fine-tune monthly on all policies'),
      hints: ['Three properties point the same way.'],
      solution: { explanation: 'See [Access Control in RAG](#/lesson/access-control-rag): filter before the model sees anything.' },
    },
    {
      id: 'rvf-fix-stale',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Counting stale facts',
      task: '`staleCount(week, retrainEvery)` should count the questions (from ai.tuning.questions) whose fact has a value this week (ai.factAt is not null) and whose value differs from what a model trained at its last retraining week saw. The model was trained at week 0 and, if retrainEvery > 0, retrained at every multiple of retrainEvery. Fix it.',
      expected: 'staleCount(11, 0) → 6; staleCount(11, 4) → 3.',
      starter: `function staleCount(week, retrainEvery) {
  const trained = retrainEvery ? week - retrainEvery : 0;
  return ai.tuning.questions.filter((q) => ai.factAt(q.fact, trained) !== ai.factAt(q.fact, 0)).length;
}

console.log(staleCount(11, 0), staleCount(11, 4));
`,
      checkCode: `ai.checkEqual('never retrained, week 11', staleCount(11, 0), 6);
ai.checkEqual('every 4 weeks, week 11', staleCount(11, 4), 3);
ai.checkEqual('week 0', staleCount(0, 0), 0);
ai.checkEqual('weekly retraining', staleCount(9, 1), 0);
ai.checkEqual('agrees with the simulation', 187 - ai.simulateWeeks('ft', { factRecall: 1 }).correct, Array.from({ length: 12 }, (_, w) => staleCount(w, 0)).reduce((a, b) => a + b, 0));`,
      hints: ['The last retraining week is the largest multiple of retrainEvery that is ≤ week: Math.floor(week / retrainEvery) * retrainEvery.', 'Compare with this week\u2019s value, and skip facts that have no value this week.'],
      solution: {
        code: `function staleCount(week, retrainEvery) {
  const trained = retrainEvery ? Math.floor(week / retrainEvery) * retrainEvery : 0;
  return ai.tuning.questions.filter((q) => ai.factAt(q.fact, week) !== null && ai.factAt(q.fact, trained) !== ai.factAt(q.fact, week)).length;
}

console.log(staleCount(11, 0), staleCount(11, 4));
`,
        explanation: 'Two bugs: the last retraining week was computed as week − retrainEvery instead of the last multiple, and the comparison was with week 0 instead of this week. Summed over all 12 weeks, the never-retrained count gives the 37 answers even perfect memory gets wrong.',
      },
    },
    {
      id: 'rvf-build-rag',
      type: 'build',
      difficulty: 'hard',
      title: 'Answer from this week\u2019s pages',
      task: 'Write `ragCorrect(week)` that, for every question in ai.tuning.questions whose fact has a value that week, retrieves the top page with `ai.shopRetrieve(question, week, 1)`, answers `ai.factAt(question.fact, week)` if the page\u2019s `facts` include `question.fact` (otherwise no answer), and returns how many answers are right.',
      expected: 'Matches ai.simulateWeeks("rag").weeks[week].correct for every week.',
      starter: `function ragCorrect(week) {
  return 0;
}

console.log(ragCorrect(6));
`,
      checkCode: `const sim = ai.simulateWeeks('rag');
for (const w of [0, 4, 5, 11]) ai.checkEqual('week ' + w, ragCorrect(w), sim.weeks[w].correct);
ai.checkEqual('all weeks', Array.from({ length: 12 }, (_, w) => ragCorrect(w)).reduce((a, b) => a + b, 0), 182);`,
      hints: ['const [page] = ai.shopRetrieve(q, week, 1);', 'page && page.facts.includes(q.fact)'],
      solution: {
        code: `function ragCorrect(week) {
  let right = 0;
  for (const q of ai.tuning.questions) {
    const truth = ai.factAt(q.fact, week);
    if (truth === null) continue;
    const [page] = ai.shopRetrieve(q, week, 1);
    const value = page && page.facts.includes(q.fact) ? ai.factAt(q.fact, week) : null;
    if (value === truth) right++;
  }
  return right;
}

console.log(ragCorrect(6));
`,
        explanation: 'Retrieval reads whatever is on this week\u2019s pages, so price changes need no retraining. Before week 5 the City 300 Plus question finds no page of its own: no answer, rather than a wrong one.',
      },
    },
  ],

  quiz: [
    {
      question: 'Acme\u2019s prices change weekly. How should an assistant know today\u2019s prices?',
      options: [
        { text: 'Retrieve the current price page for each question', correct: true, explain: 'Edit the page and the next answer is right.' },
        { text: 'Fine-tune weekly on the price list', explain: 'Stale between runs, and costly to keep doing.' },
        { text: 'Put all prices in the system prompt once', explain: 'Better than nothing if refreshed, but it grows with the catalogue and serves everyone everything.' },
      ],
    },
    {
      question: 'Which goal is fine-tuning best suited to?',
      options: [
        { text: 'A consistent output style or behaviour across many requests', correct: true, explain: 'Learned from examples; prompts get shorter.' },
        { text: 'Teaching new facts that change', explain: 'Studies found fine-tuning a weak way to add facts, and they go stale.' },
        { text: 'Citing sources', explain: 'Weights do not remember where facts came from.' },
      ],
    },
    {
      question: 'Why were the fine-tuned model\u2019s wrong answers especially risky?',
      options: [
        { text: 'They were stated confidently, exactly like right ones', correct: true, explain: '63 confident wrong answers, 0 declines.' },
        { text: 'They were longer', explain: 'Same house style.' },
        { text: 'They came with fake citations', explain: 'It cites nothing.' },
      ],
    },
    {
      question: 'A new internal tool has 20 example conversations and no measured quality problem yet. What first?',
      options: [
        { text: 'Prompting with evals; collect more examples before considering fine-tuning', correct: true, explain: 'Too few examples and no measured gap.' },
        { text: 'Fine-tune on the 20 examples', explain: 'Too few, and nothing to compare against.' },
        { text: 'Build RAG over the 20 conversations', explain: 'Retrieval is for facts the answers need, not examples of style.' },
      ],
    },
  ],

  checks: [
    { id: 'stale', compute: () => [factAt('price:trail-500', 0), factAt('price:trail-500', 9), answer('ft', QUESTIONS[0], 9, { factRecall: 1 }).value, answer('rag', QUESTIONS[0], 9).value], expected: [84999, 89999, 84999, 89999] },
    { id: 'setup', compute: () => [QUESTIONS.length, WEEKS, simulateWeeks('rag').total, Object.keys(FACTS).length, ASSUMPTIONS.factRecall], expected: [16, 12, 187, 16, 0.75] },
    { id: 'table', compute: () => ['prompt', 'rag', 'ft', 'ft+rag'].map((s) => sim(s)), expected: [[0, 0, 187], [182, 0, 5], [124, 63, 0], [182, 0, 5]] },
    { id: 'drift', compute: () => { const w = simulateWeeks('ft').weeks; return [w[0].correct, w[0].total, w[11].correct, w[11].total]; }, expected: [12, 15, 9, 16] },
    { id: 'invented', compute: () => answer('ft', QUESTIONS[2], 6).source, expected: 'invented (not in training data)' },
    { id: 'rag-misses', compute: () => { const out = []; for (const w of simulateWeeks('rag').weeks) for (const r of w.rows) if (r.outcome !== 'correct') out.push([w.week, r.q.id, r.outcome]); return out; }, expected: [[0, 'q16', 'declined'], [1, 'q16', 'declined'], [2, 'q16', 'declined'], [3, 'q16', 'declined'], [4, 'q16', 'declined']] },
    { id: 'retrain', compute: () => [simulateWeeks('ft', { factRecall: 1 }).correct, 187 - simulateWeeks('ft', { factRecall: 1 }).correct, simulateWeeks('ft', { factRecall: 1, retrainEveryWeeks: 4 }).correct, simulateWeeks('ft', { factRecall: 1, retrainEveryWeeks: 1 }).correct], expected: [150, 37, 166, 187] },
    { id: 'tokens', compute: async () => { const c = await countOf(); return ['prompt', 'rag', 'ft', 'ft+rag'].map((s) => { const t = promptTokens(c, s); return [t.system, t.context, t.question, t.total]; }); }, expected: [[215, 0, 11, 226], [215, 43, 11, 269], [10, 0, 11, 21], [10, 43, 11, 64]] },
    { id: 'monthly', compute: async () => { const c = await countOf(); const a = monthlyCost(c); const b = monthlyCost(c, { tunedPriceFactor: 2 }); return [r2(a[1].monthly), r2(a[3].monthly), r2(b[3].monthly)]; }, expected: [230.14, 107.14, 214.28] },
    { id: 'style', compute: () => [styleCheck(composeReply(QUESTIONS[0], 84999, true)).every(([, ok]) => ok), styleCheck(composeReply(QUESTIONS[0], 84999, false)).filter(([, ok]) => !ok).length, styleCheck('x').length], expected: [true, 3, 4] },
    { id: 'cases', compute: () => CASES.map((c) => decide(c).choice), expected: ['rag', 'fine-tune', 'rag', 'fine-tune+rag', 'prompt', 'prompt'] },
    { id: 'launch', compute: () => [retrieve(QUESTIONS[15], 4)[0].id, retrieve(QUESTIONS[15], 5)[0].id], expected: ['product:city-300', 'product:city-300-plus'] },
  ],
};
