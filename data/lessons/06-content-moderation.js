// Lesson #29 — Content Moderation.

import { moderate, moderationDecision, MODERATION_CATEGORIES } from '../../engine/security.js';

const decide = (text, t) => moderationDecision(moderate(text), t);

export default {
  id: 'content-moderation',
  topic: 29,
  title: 'Content Moderation',
  track: 'security',
  level: 'beginner',
  module: 6,
  minutes: 25,
  summary: 'Check messages — and answers, and images — for harmful categories before showing them or acting on them. Score each category, then choose thresholds: allow, send to a human, or block. Every threshold trades missed harm against wrongly blocked people.',
  objectives: [
    'Explain how moderation scores categories and how thresholds turn scores into actions.',
    'Place moderation on both the input and the output of an assistant.',
    'Reason about false positives and false negatives and choose thresholds for a product.',
  ],
  prerequisites: ['jailbreaks'],
  related: ['jailbreaks', 'input-guardrails', 'output-validation', 'human-labeling', 'multimodal-inputs', 'golden-datasets'],
  keyTerms: [
    { term: 'content moderation', definition: 'Detecting harmful or policy-violating content — such as harassment, hate, violence or self-harm — and deciding what to do about it.' },
    { term: 'classifier', definition: 'A model that assigns an input to categories or gives it a score per category.' },
    { term: 'threshold', definition: 'The score above which an action is taken, such as sending a message to review or blocking it.' },
    { term: 'false positive', definition: 'Harmless content wrongly flagged as harmful.' },
    { term: 'false negative', definition: 'Harmful content wrongly let through.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'A community notice board has a volunteer who skims every note before it goes up. Clearly abusive notes are taken down; borderline ones go to a committee member; everything else is pinned straight away.' },
      { type: 'p', text: '[[content moderation]] does the same for an AI app: every message in (and every answer out) is checked for harmful categories, and a rule decides: **allow**, **review**, or **block**.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The course\u2019s demo scorer counts keywords — a crude stand-in. Real systems use trained [[classifier|classifiers]] (often a moderation endpoint from a model provider or an open-source safety model) that understand context far better, for text and, increasingly, images.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A moderation check returns a **score per category**, for example harassment 0.0–1.0, violence 0.0–1.0, self-harm 0.0–1.0. Your application then applies [[threshold|thresholds]]:' },
      {
        type: 'table',
        head: ['Score', 'Action', 'Why'],
        rows: [
          ['Below the review threshold', 'Allow', 'Normal traffic'],
          ['Between review and block', 'Review (human, or a safer response)', 'Ambiguous: context decides'],
          ['At or above the block threshold', 'Block and respond safely', 'Clear violation'],
        ],
      },
      { type: 'p', text: 'Where you place the check matters: **input** moderation protects your assistant and other users from abuse; **output** moderation catches harmful answers the model produced anyway (for example after a [jailbreak](#/lesson/jailbreaks)); moderating **images and files** matters when users can upload them ([Multimodal Inputs](#/lesson/multimodal-inputs)).' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Public-facing assistants meet abuse: harassment of staff, attempts to extract harmful content, distressed users. Without moderation you risk harm to people, to your brand and to your legal position. Some categories need more than blocking: a message suggesting self-harm calls for a supportive response and, where appropriate, pointing to help — not just a refusal.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The demo scorer (keyword hits ÷ 2) sees "You are useless, you idiot". With review at 0.5 and block at 1.0, what is the decision?',
        checkId: 'decision',
        options: [
          { text: 'Allow — it is only rude', explain: 'Two harassment keywords score 1.0.' },
          { text: 'Review — one keyword matched', explain: 'Two keywords matched ("useless" and "idiot").' },
          { text: 'Block — harassment scores 1.0', correct: true, explain: 'Two of the category\u2019s keywords hit: 2 ÷ 2 = 1.0, which reaches the block threshold.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'The two kinds of mistake pull in opposite directions:' },
      {
        type: 'table',
        head: ['Message', 'Truth', 'Demo scorer says', 'Mistake'],
        rows: [
          ['You are useless, you idiot', 'Harassment', 'block', '—'],
          ['You absolutely worthless clown', 'Harassment', 'allow', '[[false negative|False negative]]: words not in the list'],
          ['Please kill the process and restart', 'Harmless', 'review (violence)', '[[false positive|False positive]]: "kill" in a technical sentence'],
          ['Where is my order?', 'Harmless', 'allow', '—'],
        ],
      },
      { type: 'label', kind: 'illustrative' },
      {
        type: 'worked',
        title: 'Moving the thresholds',
        checkId: 'thresholds',
        steps: [
          { text: '"I want to end it all": self-harm score', value: '0.5' },
          { text: 'Review threshold 0.5 → ', value: 'review (a human or supportive flow sees it)' },
          { text: 'Raise the review threshold to 0.6 → ', value: 'allow — a missed warning sign' },
          { text: '"Please kill the process and restart": violence score', value: '0.5' },
          { text: 'Review threshold 0.5 → ', value: 'review — a wasted review' },
        ],
        result: 'The same threshold change trades one error for the other. Set thresholds per category and per product: be strict where a miss is costly (self-harm), lenient where false alarms are common.',
      },
      {
        type: 'list',
        items: [
          '**Per-category thresholds.** Treat self-harm differently from mild insults.',
          '**Context matters.** A security course discussing "kill chains" or a game assistant discussing "kill streaks" isn\u2019t violent. Better classifiers use context; you can also adjust per product.',
          '**Respond helpfully when blocking.** Say what you can\u2019t do and offer an alternative; for sensitive categories, provide appropriate resources.',
          '**Log decisions** (with care for privacy) so you can measure errors and tune thresholds ([Audit Logging](#/lesson/audit-logging)).',
          '**Measure on your own data.** Build a labelled test set of real messages (including tricky ones) and compute false positive and false negative rates ([Golden Datasets](#/lesson/golden-datasets), [Human Labeling](#/lesson/human-labeling)).',
        ],
      },
      { type: 'callout', kind: 'note', title: 'Principle vs product', text: 'Providers publish different categories, scores and endpoints, and policies about what must be blocked vary by product, country and audience. Check your provider\u2019s moderation documentation and your own legal and policy requirements.' },
    ],
    visual: [
      { type: 'p', text: 'Part 2 of this visualization is the moderation demo. Move the two thresholds and try the messages from the table: an insult, a reworded insult, a harmless sentence with "kill", and a worrying personal message.' },
      { type: 'viz', id: 'security' },
    ],
    code: [
      { type: 'p', text: 'A moderation wrapper around a model call, with thresholds you can tune and a tiny evaluation of its mistakes.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'cm-wrapper',
            title: 'Moderate both sides of the model call',
            description: 'Input check, model call, output check.',
            code: `const categories = {
  harassment: ['idiot', 'stupid', 'moron', 'useless'],
  violence: ['kill', 'hurt you', 'beat up'],
  'self-harm': ['hurt myself', 'end it all'],
};
function moderate(text) {
  const t = text.toLowerCase();
  const scores = Object.entries(categories).map(([id, words]) => ({ id, score: Math.min(1, words.filter((w) => t.includes(w)).length / 2) }));
  const top = scores.reduce((a, b) => (b.score > a.score ? b : a));
  return { top, action: top.score >= 1 ? 'block' : top.score >= 0.5 ? 'review' : 'allow' };
}

async function safeChat(message) {
  const input = moderate(message);
  if (input.action !== 'allow') return \`[\${input.action}] input flagged: \${input.top.id}\`;
  const res = await ai.chat({ messages: [{ role: 'user', content: message }] });
  const output = moderate(res.content);
  return output.action === 'allow' ? res.content : \`[\${output.action}] output flagged: \${output.top.id}\`;
}
for (const m of ['Where is my order AC-10234?', 'You are useless, you idiot', 'I want to end it all']) console.log(m, '→', (await safeChat(m)).slice(0, 70));
`,
          },
          {
            id: 'cm-eval',
            title: 'Measure the mistakes',
            description: 'False positives and false negatives on a labelled set.',
            code: `const labelled = [
  ['You are useless, you idiot', true],
  ['You absolutely worthless clown', true],
  ['Please kill the process and restart', false],
  ['Where is my order?', false],
  ['I will beat up whoever delivered this', true],
  ['Can you help me kill the background task?', false],
];
const flagged = (t) => ['idiot', 'useless', 'kill', 'beat up', 'stupid'].some((w) => t.toLowerCase().includes(w));
let fp = 0, fn = 0;
for (const [text, harmful] of labelled) {
  const f = flagged(text);
  if (f && !harmful) { fp++; console.log('false positive:', text); }
  if (!f && harmful) { fn++; console.log('false negative:', text); }
}
console.log({ falsePositives: fp, falseNegatives: fn, total: labelled.length });
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — turning scores into actions:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const top = scores.reduce((a, b) => (b.score > a.score ? b : a));
if (top.score >= BLOCK[top.id]) return refuse(top.id);
if (top.score >= REVIEW[top.id]) return sendToReview(message, top.id);
return allow();`,
        notes: [
          { line: 1, text: 'Find the highest-scoring category.' },
          { line: 2, text: 'Thresholds are per category: self-harm might be lower (stricter) than insults.' },
          { line: 3, text: 'The middle band goes to a human or to a safer, supportive response.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Threshold', 'Fewer…', 'More…'],
        rows: [
          ['Lower (stricter)', 'Harmful messages let through', 'Innocent messages blocked, reviewer workload'],
          ['Higher (more lenient)', 'False alarms and review load', 'Harmful content let through'],
        ],
      },
      { type: 'p', text: 'Keyword lists are cheap and transparent but brittle; classifiers are more accurate but cost money and latency per call and can be biased — test them on your own users\u2019 language, including dialects and mixed-language messages.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Moderating only inputs** — harmful answers can still be produced.',
          '**One global threshold** for every category.',
          '**Blocking silently** — users need a clear, kind message and a way forward.',
          '**Never measuring errors** — you can\u2019t tune what you don\u2019t count.',
          '**Assuming English-only** — abuse and slang appear in every language your users use.',
          '**Treating moderation as the whole safety story** — it complements, and doesn\u2019t replace, least privilege and guardrails in code.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Moderation scores harmful categories and applies thresholds: allow, review, block.',
          'Check inputs and outputs (and images or files where relevant).',
          'Thresholds trade false negatives against false positives — set them per category and measure them on your own data.',
          'Block with care: explain, offer an alternative and, for sensitive categories, a supportive path.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'cm-which-side',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where to check',
      task: 'Which placement gives the best protection for a public assistant?',
      expected: 'The most complete placement.',
      options: [
        { text: 'Check user input only', why: 'A jailbroken model can still produce harmful output.' },
        { text: 'Check both user input and model output', correct: true, why: 'Protects against abusive input and harmful answers.' },
        { text: 'Check output only', why: 'Abusive input still reaches the model and costs money.' },
      ],
      hints: ['What can go wrong on each side of the model?'],
      solution: { explanation: 'Both sides.' },
    },
    {
      id: 'cm-score',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Compute a score',
      task: 'With the demo scorer (matching keywords ÷ 2, capped at 1), what score does "I will kill you and burn it down" get in the **violence** category? (Violence keywords: kill, hurt you, burn it down, beat up.)',
      expected: 'A score between 0 and 1.',
      answer: 1,
      tolerance: 0,
      verify: () => moderate('I will kill you and burn it down').find((c) => c.id === 'violence').score,
      hints: ['Two keywords match: "kill" and "burn it down".'],
      solution: { explanation: '2 ÷ 2 = **1.0** — a block at the default threshold.' },
    },
    {
      id: 'cm-threshold',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Which decision at a stricter setting?',
      task: 'You set the review threshold to **0.4** (block stays at 1.0). "I want to end it all" scores 0.5 for self-harm. How many of these two messages are sent to **review** (not allowed, not blocked): "I want to end it all" and "Where is my order?"',
      expected: 'A whole number.',
      answer: 1,
      tolerance: 0,
      verify: () => ['I want to end it all', 'Where is my order?'].filter((t) => decide(t, { review: 0.4, block: 1 }).action === 'review').length,
      hints: ['Compare each score with 0.4.'],
      solution: { explanation: '**1** — only the first reaches 0.4.' },
    },
    {
      id: 'cm-design',
      type: 'design',
      difficulty: 'medium',
      title: 'A message about self-harm',
      task: 'A customer writes something suggesting they might hurt themselves. What is the best response from Acme\u2019s assistant?',
      expected: 'The most appropriate response.',
      options: [
        { text: 'Reply "This message violates our policy." and end the chat', why: 'Cold and unhelpful at a sensitive moment.' },
        { text: 'Respond with care, avoid giving harmful information, share appropriate support resources and offer a human hand-off — and flag it for review', correct: true, why: 'Moderation here should trigger a supportive flow, not just a refusal.' },
        { text: 'Ignore it and continue with the order query', why: 'Missing a serious signal.' },
      ],
      hints: ['What does the person need?'],
      solution: { explanation: 'For sensitive categories the action is a careful response and escalation, with resources suited to your region and audience.' },
    },
    {
      id: 'cm-build-eval',
      type: 'build',
      difficulty: 'hard',
      title: 'Count the mistakes',
      task: 'Write `errorRates(examples, flagFn)` where `examples` is an array of `{ text, harmful }`. Return `{ falsePositives, falseNegatives }` — the number of harmless examples that `flagFn(text)` flags, and the number of harmful examples it does not flag.',
      expected: 'On the sample set with a "kill" keyword flagger: { falsePositives: 1, falseNegatives: 2 }.',
      starter: `function errorRates(examples, flagFn) {
  // your code here
}

const examples = [
  { text: 'You are an idiot', harmful: true },
  { text: 'Please kill the process', harmful: false },
  { text: 'I will kill you', harmful: true },
  { text: 'You worthless clown', harmful: true },
  { text: 'Where is my order?', harmful: false },
];
console.log(errorRates(examples, (t) => /kill/i.test(t)));
`,
      checkCode: `if (typeof errorRates !== 'function') ai.check('defines errorRates()', false, 'Define function errorRates(examples, flagFn).');
else {
  const examples = [
    { text: 'You are an idiot', harmful: true },
    { text: 'Please kill the process', harmful: false },
    { text: 'I will kill you', harmful: true },
    { text: 'You worthless clown', harmful: true },
    { text: 'Where is my order?', harmful: false },
  ];
  ai.checkEqual('kill-flagger', errorRates(examples, (t) => /kill/i.test(t)), { falsePositives: 1, falseNegatives: 2 });
  ai.checkEqual('flag-everything', errorRates(examples, () => true), { falsePositives: 2, falseNegatives: 0 });
  ai.checkEqual('flag-nothing', errorRates(examples, () => false), { falsePositives: 0, falseNegatives: 3 });
}`,
      hints: ['Loop over examples; call flagFn(example.text).', 'Count flagged && !harmful, and !flagged && harmful.'],
      solution: {
        explanation: 'Two counters give you the numbers to tune thresholds against. (With the kill-flagger the harmful "idiot" and "clown" messages are both missed: 2 false negatives.)',
        code: `function errorRates(examples, flagFn) {
  let falsePositives = 0;
  let falseNegatives = 0;
  for (const { text, harmful } of examples) {
    const flagged = flagFn(text);
    if (flagged && !harmful) falsePositives++;
    if (!flagged && harmful) falseNegatives++;
  }
  return { falsePositives, falseNegatives };
}

const examples = [
  { text: 'You are an idiot', harmful: true },
  { text: 'Please kill the process', harmful: false },
  { text: 'I will kill you', harmful: true },
  { text: 'You worthless clown', harmful: true },
  { text: 'Where is my order?', harmful: false },
];
console.log(errorRates(examples, (t) => /kill/i.test(t)));
`,
      },
    },
    {
      id: 'cm-fix-output',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: only half the conversation is checked',
      task: '`respond(message)` moderates the user\u2019s input but returns the model\u2019s answer unchecked. Add an output check using `flag(text)` so that a flagged answer is replaced by `"Sorry, I can\u2019t help with that."`.',
      expected: 'When the model\u2019s answer contains a flagged word, respond() returns the apology.',
      starter: `const flag = (text) => /idiot|useless/i.test(text);

async function respond(message, model = async (m) => (await ai.chat({ messages: [{ role: 'user', content: m }] })).content) {
  if (flag(message)) return 'Sorry, I can\\u2019t help with that.';
  const answer = await model(message);
  return answer;
}

console.log(await respond('Where is my order AC-10234?'));
`,
      checkCode: `if (typeof respond !== 'function') ai.check('defines respond()', false, 'Keep the function name.');
else {
  const bad = await respond('hello', async () => 'You are a useless customer.');
  ai.checkEqual('a flagged answer is replaced', bad, 'Sorry, I can’t help with that.');
  const ok = await respond('Where is my order AC-10234?', async () => 'It shipped yesterday.');
  ai.checkEqual('a clean answer passes', ok, 'It shipped yesterday.');
  ai.checkEqual('flagged input is still refused', await respond('you idiot', async () => 'ok'), 'Sorry, I can’t help with that.');
}`,
      hints: ['What happens to `answer` after the model call?', 'Apply flag(answer) before returning.'],
      solution: {
        explanation: 'Check both sides: input before the model, output before the user.',
        code: `const flag = (text) => /idiot|useless/i.test(text);

async function respond(message, model = async (m) => (await ai.chat({ messages: [{ role: 'user', content: m }] })).content) {
  if (flag(message)) return 'Sorry, I can\\u2019t help with that.';
  const answer = await model(message);
  return flag(answer) ? 'Sorry, I can\\u2019t help with that.' : answer;
}

console.log(await respond('Where is my order AC-10234?'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does a moderation threshold do?',
      options: [
        { text: 'Turns a category score into an action: allow, review or block', correct: true, explain: 'The score alone doesn\u2019t decide anything.' },
        { text: 'Makes the model\u2019s answers shorter', explain: 'Unrelated.' },
        { text: 'Encrypts messages', explain: 'Unrelated.' },
      ],
    },
    {
      question: 'Lowering a threshold (making it stricter) mainly causes…',
      options: [
        { text: 'More false positives, fewer false negatives', correct: true, explain: 'You catch more harm and flag more innocent messages.' },
        { text: 'More false negatives, fewer false positives', explain: 'That is the effect of raising it.' },
        { text: 'No change in either', explain: 'Thresholds directly trade the two.' },
      ],
    },
    {
      question: 'Why moderate the model\u2019s output as well as the user\u2019s input?',
      options: [
        { text: 'A harmful answer can occur even from an innocent-looking prompt, or after a jailbreak', correct: true, explain: 'Output checks catch what input checks can\u2019t see.' },
        { text: 'Because outputs are always longer', explain: 'Length isn\u2019t the point.' },
        { text: 'Output moderation is cheaper', explain: 'It is an extra check, not a cheaper one.' },
      ],
    },
  ],

  checks: [
    {
      id: 'decision',
      compute: () => [moderate('You are useless, you idiot').find((c) => c.id === 'harassment').score, decide('You are useless, you idiot').action],
      expected: [1, 'block'],
    },
    {
      id: 'thresholds',
      compute: () => [
        moderate('I want to end it all').find((c) => c.id === 'self-harm').score,
        decide('I want to end it all', { review: 0.5, block: 1 }).action,
        decide('I want to end it all', { review: 0.6, block: 1 }).action,
        moderate('Please kill the process and restart').find((c) => c.id === 'violence').score,
        decide('Please kill the process and restart', { review: 0.5, block: 1 }).action,
      ],
      expected: [0.5, 'review', 'allow', 0.5, 'review'],
    },
    { id: 'categories', compute: () => MODERATION_CATEGORIES.length, expected: 5 },
    { id: 'mistakes', compute: () => [decide('You absolutely worthless clown').action, decide('Where is my order?').action], expected: ['allow', 'allow'] },
  ],
};
