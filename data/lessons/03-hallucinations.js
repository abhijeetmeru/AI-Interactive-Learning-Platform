// Lesson #14 — Hallucinations.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { GROUNDING_SYSTEM, WARRANTY_CONTEXT } from '../prompt-presets.js';
import { allPassages } from '../acme/corpus.js';

const ask = async (messages, opts = {}) => {
  const tk = await loadRealTokenizer();
  return createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }).chatSync({ messages, ...opts });
};
const KIDS = 'What is the warranty on the Acme Kids 16?';
const BOOK = 'Which book should I cite for the history of bicycles in India?';
const numbersIn = (s) => s.match(/\d+(?:[.,]\d+)?/g) ?? [];
const unsupported = (answer, context) => {
  const ctx = new Set(numbersIn(context));
  return numbersIn(answer).filter((n) => !ctx.has(n));
};

export default {
  id: 'hallucinations',
  topic: 14,
  title: 'Hallucinations',
  track: 'llm',
  level: 'beginner',
  module: 3,
  minutes: 30,
  summary: 'Models can produce fluent, confident text that is false — invented facts, sources and numbers. Why it happens follows from next-token prediction; the defences are grounding, permission to say "I don’t know", and checking.',
  objectives: [
    'Explain why next-token prediction produces confident falsehoods.',
    'Recognise the common forms: invented facts, citations, numbers, and claims unsupported by provided documents.',
    'Apply layered defences: grounding, explicit uncertainty, nullable outputs, automatic checks, evaluation.',
  ],
  prerequisites: ['orientation', 'temperature-top-p'],
  related: ['citations', 'faithfulness', 'embeddings', 'structured-outputs', 'llm-as-judge', 'golden-datasets'],
  keyTerms: [
    { term: 'hallucination', definition: 'Model output that sounds plausible but is false or not supported by any source.' },
    { term: 'grounding', definition: 'Giving the model the relevant source material in the prompt and asking it to answer from that material.' },
    { term: 'fabricated citation', definition: 'A reference to a source — book, paper, URL, document ID — that does not exist or does not say what is claimed.' },
    { term: 'faithfulness', definition: 'Whether every claim in an answer is supported by the documents it was given.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Ask a model "Which book should I cite for the history of bicycles in India?" and it may answer instantly: *"Spokes of Progress: How the Bicycle Changed India" by Dr. Meera Kulkarni (Kestrel Press, 2014)*. Title, author, publisher, year — and none of it exists. That is a [[hallucination]].' },
      { type: 'p', text: 'It isn’t lying: it produced text that *looks* like a good answer to that kind of question.' },
      { type: 'callout', kind: 'warning', title: 'Invented on purpose', text: 'The book in this example was invented for this course’s Mock LLM to demonstrate a fabricated citation. It does not exist.' },
    ],
    whatIsIt: [
      {
        type: 'table',
        head: ['Kind', 'Example'],
        rows: [
          ['Invented facts', '"The Acme Kids 16 has a 3-year frame warranty" — no document says so'],
          ['[[fabricated citation|Fabricated citations]]', 'Non-existent books, papers, URLs, case law, or document IDs'],
          ['Wrong numbers', 'A plausible but incorrect date, price or statistic'],
          ['Unfaithful answers', 'The documents were provided, but the answer adds or changes claims ([Faithfulness](#/lesson/faithfulness))'],
        ],
      },
      { type: 'p', text: 'They are hard to spot because they are written in the same confident, fluent style as correct answers.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Why does it happen? Because of what an LLM is: a next-token predictor ([Orientation](#/lesson/orientation)).' },
      {
        type: 'list',
        items: [
          '**Plausible is rewarded, true is not checked.** A title-and-author pattern is extremely likely text after "cite a book", whether or not that book exists.',
          '**No built-in "I don’t know".** The model always produces some next token; unless it learned to say it doesn’t know in this situation, it continues with something likely.',
          '**Gaps and staleness.** Facts that were rare, absent or out of date in the training data are reconstructed from patterns.',
          '**Prompt pressure.** "Give me three sources" pushes it to produce three, even if it knows of one.',
        ],
      },
      { type: 'p', text: 'For a business the consequences are concrete: wrong warranty promises, invented policies, made-up legal references. Assume hallucinations will happen and design for them.' },
    ],
    predict: [
      {
        type: 'predict',
        question: `The course documents say nothing about an "Acme Kids 16". Asked "${KIDS}" with no documents and no special instructions, what does the Mock LLM say?`,
        checkId: 'kids-plain',
        options: [
          { text: '"I don’t have information about that product."', explain: 'That happens only when it is told to answer from provided information (or given documents).' },
          { text: '"The Acme Kids 16 comes with a 3-year warranty on the frame and 1 year on all other parts."', correct: true, explain: 'Right — a specific, confident, invented policy. Nothing in the course data supports it.' },
          { text: 'It refuses because Acme is a fictional company', explain: 'Models rarely know or care; they produce plausible text.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'No single trick removes hallucinations. Production systems layer defences:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Ground', detail: 'Retrieve the relevant documents and put them in the prompt (RAG).' },
          { label: '2. Permit "I don’t know"', detail: 'Instruct: answer only from the documents; otherwise say so.' },
          { label: '3. Constrain', detail: 'Ask for citations; use nullable fields in structured output.' },
          { label: '4. Check', detail: 'Verify citations exist and numbers appear in the sources.' },
          { label: '5. Measure', detail: 'Evaluate faithfulness on a test set; monitor in production.' },
        ],
      },
      {
        type: 'worked',
        title: 'An automatic check: unsupported numbers',
        checkId: 'unsupported',
        steps: [
          { text: 'Context: "Frames are covered for 5 years and motors and batteries for 2 years…"' },
          { text: 'Answer A: "Frames have a 5-year warranty, motors 2 years."', value: 'numbers 5, 2 → all in context ✓' },
          { text: 'Answer B: "The Acme Kids 16 has a 3-year frame warranty and 1 year on other parts."', value: 'numbers 16, 3, 1 → 3 not in context ✗' },
        ],
        result: 'A cheap check that catches many invented numbers. (It is crude — "16" is part of a product name — so it flags answers for review rather than deciding alone.)',
      },
      {
        type: 'list',
        items: [
          '**Lower temperature** reduces randomness, not falsehood: at temperature 0 the model gives its *most likely* answer every time — which can be the same hallucination every time.',
          '**"Are you sure?"** is a weak check: the same model can confidently repeat or change its answer either way.',
          '**Citation checks** catch fabricated sources when you control the source list: every cited ID must exist in what you retrieved ([Citations](#/lesson/citations)).',
          '**LLM judges** can score faithfulness at scale, once they are checked against human labels ([LLM as a Judge](#/lesson/llm-as-judge)).',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'The same question three ways: just asking, with an instruction to admit missing information, and with a retrieved document. Step through and compare which answers make claims without a source.' },
      { type: 'viz', id: 'prompts', options: { preset: 'hallucination' } },
      { type: 'callout', kind: 'note', title: 'Look closely at C', text: 'With the warranty FAQ retrieved, the answer quotes a real sentence with its source — so it is **faithful** (nothing invented). But it talks about exclusions and never answers the question about the Kids 16. Faithfulness and answer relevance are different checks ([Answer Relevance](#/lesson/answer-relevance)); good systems measure both.' },
    ],
    code: [
      { type: 'p', text: 'See the hallucination, then two defences: instructions that allow "I don’t know", and an automatic check.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'hal-three',
            title: 'Invented vs honest vs grounded',
            description: 'One question, three prompts.',
            code: `const q = 'What is the warranty on the Acme Kids 16?';
const ground = 'Answer only from the provided information. If the answer is not there, say you don\\u2019t know.';
const doc = ai.passages.find((p) => p.id === 'faq-warranty');

const plain = await ai.chat({ messages: [{ role: 'user', content: q }] });
const honest = await ai.chat({ messages: [{ role: 'system', content: ground }, { role: 'user', content: q }] });
const grounded = await ai.chat({ messages: [{ role: 'user', content: \`Context:\\n[\${doc.id}] \${doc.text}\\n\\nQuestion: \${q}\` }] });

console.log('just asking:', plain.content);
console.log('allowed to say no:', honest.content);
console.log('with a document:', grounded.content);
`,
          },
          {
            id: 'hal-check-citations',
            title: 'Check that citations exist',
            description: 'Every [id] in an answer must be a real passage you provided.',
            code: `function checkCitations(answer, providedIds) {
  const cited = [...answer.matchAll(/\\[([a-z0-9-]+)\\]/g)].map((m) => m[1]);
  return { cited, invalid: cited.filter((id) => !providedIds.includes(id)) };
}
const provided = ['faq-refunds', 'faq-returns'];
console.log(checkCitations('Refunds take 7 business days [faq-refunds].', provided));
console.log(checkCitations('Bikes can be returned within 60 days [policy-returns-2027].', provided)); // invented ID
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — a grounding system prompt that makes "I don’t know" an allowed answer:' },
      {
        type: 'code',
        lang: 'text',
        code: `Answer using only the documents below.
Cite the document ID in square brackets after each claim, like [faq-refunds].
If the documents do not contain the answer, say "I don't have that information" — do not guess.
Never invent document IDs, titles, authors, numbers or URLs.`,
        notes: [
          { line: 1, text: 'Grounding: the documents are the source of truth.' },
          { line: 2, text: 'Citations make claims checkable — by code and by users.' },
          { line: 3, text: 'Explicit permission to not answer; without it, the most likely continuation is a guess.' },
          { line: 4, text: 'Name the common fabrications explicitly. Then verify anyway.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Defence', 'Helps with', 'Cost / limit'],
        rows: [
          ['Grounding (RAG)', 'Facts in your documents', 'Retrieval must find the right passage; the model can still misread it'],
          ['"Say you don’t know"', 'Gaps', 'Too strict → refuses answerable questions'],
          ['Citations + checks', 'Fabricated sources, unsupported claims', 'Extra engineering; checks are imperfect'],
          ['Evaluation and monitoring', 'Knowing how often it happens', 'Needs test sets and review time'],
          ['Human review for high stakes', 'Anything costly to get wrong', 'Slow and expensive'],
        ],
      },
      { type: 'p', text: 'Balance two failure modes: answering wrongly (hallucination) and refusing unnecessarily. Measure both on real questions.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Trusting a confident tone.** Fluency says nothing about truth.',
          '**Believing temperature 0 fixes it.** It only makes the same answer repeat.',
          '**Not allowing "I don’t know"** — and then being surprised by guesses.',
          '**Showing citations without checking them.** Models can invent IDs and URLs as easily as titles.',
          '**Forcing required fields** in structured output for information that may be missing ([Structured Outputs](#/lesson/structured-outputs)).',
          '**Testing only questions the documents cover.** Include unanswerable questions in your test set.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Hallucinations are plausible but unsupported outputs — a natural result of next-token prediction.',
          'Common forms: invented facts, fabricated citations, wrong numbers, answers unfaithful to provided documents.',
          'Defend in layers: ground, allow "I don’t know", require citations, check automatically, evaluate and monitor.',
          'Low temperature and asking "are you sure?" are not fixes.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'hal-which',
      type: 'predict',
      difficulty: 'easy',
      title: 'Spot the hallucination',
      task: 'The assistant was given only the refund FAQ passage: "Refunds go back to the original payment method within 7 business days…". Which answer is a hallucination?',
      expected: 'The answer with an unsupported claim.',
      options: [
        { text: '"Refunds are paid back to your original payment method within 7 business days."', why: 'Supported by the passage.' },
        { text: '"Refunds are paid within 7 business days, and you also get a 10% voucher for your next order."', correct: true, why: 'The voucher appears nowhere in the passage — an invented addition.' },
        { text: '"I can only see the refund policy; it says refunds take up to 7 business days."', why: 'Accurate and honest about its source.' },
      ],
      hints: ['Compare every claim with the passage.'],
      solution: { explanation: 'The 10% voucher is invented — a classic unfaithful addition.' },
    },
    {
      id: 'hal-count-unsupported',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count unsupported numbers',
      task: 'Context: "Bikes arrive in 5–8 business days; accessories in 3–5 days." Answer: "Bikes arrive in 5–8 days, accessories in 2 days, and express delivery takes 1 day." How many numbers in the answer do **not** appear in the context?',
      expected: 'A whole number.',
      answer: 2,
      tolerance: 0,
      verify: () => unsupported('Bikes arrive in 5–8 days, accessories in 2 days, and express delivery takes 1 day.', 'Bikes arrive in 5–8 business days; accessories in 3–5 days.').length,
      hints: ['Numbers in the answer: 5, 8, 2, 1.', 'Which of them appear in the context?'],
      solution: { explanation: '"2" and "1" are not in the context → **2** unsupported numbers.' },
    },
    {
      id: 'hal-temp',
      type: 'predict',
      difficulty: 'medium',
      title: 'Does temperature 0 help?',
      task: 'At temperature 1 the assistant sometimes invents a warranty for a product not in the documents. You switch to temperature 0. What happens?',
      expected: 'The effect of temperature 0 on hallucinations.',
      options: [
        { text: 'The hallucinations stop', why: 'Temperature 0 picks the most likely answer; if that is the invented one, you get it every time.' },
        { text: 'The output becomes consistent — possibly the same invented answer every time', correct: true, why: 'Temperature controls randomness, not truth.' },
        { text: 'The model starts refusing', why: 'Refusing has to be made likely (instructions, grounding); temperature doesn’t do it.' },
      ],
      verify: async () => {
        const a = await ask([{ role: 'user', content: KIDS }], { temperature: 0 });
        const b = await ask([{ role: 'user', content: KIDS }], { temperature: 0, seed: 9 });
        return a.content === b.content && /3-year/.test(a.content) ? 'The output becomes consistent — possibly the same invented answer every time' : 'no';
      },
      hints: ['What does temperature 0 change: randomness or knowledge?'],
      solution: { explanation: 'Consistency, not correctness.' },
    },
    {
      id: 'hal-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Defending a policy bot',
      task: 'Acme’s HR bot answers questions about leave policy. A wrong answer could cost the company money. Which design is best?',
      expected: 'The most robust set of defences.',
      options: [
        { text: 'A strong model at temperature 0 with "be accurate" in the system prompt', why: 'Accuracy instructions don’t ground the model in the actual policy.' },
        { text: 'Retrieve the relevant handbook sections, answer only from them with section citations, say "I don’t know" otherwise, check citations in code, and test on questions including unanswerable ones', correct: true, why: 'Grounding + permission to abstain + verification + measurement.' },
        { text: 'Let employees ask "are you sure?" when in doubt', why: 'Self-checking by the same model is unreliable.' },
      ],
      hints: ['Which option grounds, verifies and measures?'],
      solution: { explanation: 'Layered defences, with checks you can run automatically.' },
    },
    {
      id: 'hal-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write an unsupported-number check',
      task: 'Write `unsupportedNumbers(answer, context)` returning the numbers (as strings, in order of appearance) that occur in `answer` but not anywhere in `context`. Treat a number as digits, optionally with a decimal part (e.g. "4.5").',
      expected: 'unsupportedNumbers("Charge 5 hours, store at 50%.", "takes about five hours ... 40–60% charge") → ["5", "50"].',
      starter: `function unsupportedNumbers(answer, context) {
  // your code here
}

console.log(unsupportedNumbers('Frames: 5 years, motors: 3 years.', 'Frames are covered for 5 years and motors and batteries for 2 years.'));
`,
      checkCode: `if (typeof unsupportedNumbers !== 'function') ai.check('defines unsupportedNumbers()', false, 'Define function unsupportedNumbers(answer, context).');
else {
  ai.checkEqual('flags the invented 3', unsupportedNumbers('Frames: 5 years, motors: 3 years.', 'Frames are covered for 5 years and motors and batteries for 2 years.'), ['3']);
  ai.checkEqual('all supported → empty', unsupportedNumbers('7 business days', 'within 7 business days of'), []);
  ai.checkEqual('decimals', unsupportedNumbers('Inflate to 3.5–4.0 bar', 'between 3.5 and 4.5 bar'), ['4.0']);
  ai.checkEqual('numbers written as words are not matched', unsupportedNumbers('Charge 5 hours, store at 50%.', 'a full charge takes about five hours; keep it at 40–60% charge'), ['5', '50']);
}`,
      hints: ['const nums = (s) => s.match(/\\d+(?:\\.\\d+)?/g) ?? [];', 'Put the context numbers in a Set.', 'Filter the answer numbers.'],
      solution: {
        explanation: 'Extract numbers from both, keep the answer’s numbers that the context never mentions. Crude but useful as a flag for review.',
        code: `function unsupportedNumbers(answer, context) {
  const nums = (s) => s.match(/\\d+(?:\\.\\d+)?/g) ?? [];
  const known = new Set(nums(context));
  return nums(answer).filter((n) => !known.has(n));
}

console.log(unsupportedNumbers('Frames: 5 years, motors: 3 years.', 'Frames are covered for 5 years and motors and batteries for 2 years.'));
`,
      },
    },
    {
      id: 'hal-fix-citations',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: invented citations pass the check',
      task: 'This check is supposed to reject answers that cite passages that don’t exist. It approves an answer citing `[policy-returns-2027]`. Fix it so every cited ID must be one of the Acme passage IDs (`ai.passages`).',
      expected: 'citationsValid("… [faq-refunds]") === true; citationsValid("… [policy-returns-2027]") === false; an answer with no citations is invalid.',
      starter: `function citationsValid(answer) {
  const cited = [...answer.matchAll(/\\[([a-z0-9-]+)\\]/g)].map((m) => m[1]);
  return cited.length > 0;
}

console.log(citationsValid('Bikes can be returned within 60 days [policy-returns-2027].'));
`,
      checkCode: `if (typeof citationsValid !== 'function') ai.check('defines citationsValid()', false, 'Keep the function name.');
else {
  ai.checkEqual('real citation passes', citationsValid('Refunds take 7 business days [faq-refunds].'), true);
  ai.checkEqual('invented ID fails', citationsValid('Bikes can be returned within 60 days [policy-returns-2027].'), false);
  ai.checkEqual('one bad citation among good ones fails', citationsValid('A [faq-refunds] and B [made-up-id].'), false);
  ai.checkEqual('no citations fails', citationsValid('Refunds take 7 business days.'), false);
}`,
      hints: ['Build a Set of ai.passages.map((p) => p.id).', 'Every cited ID must be in it — and there must be at least one.'],
      solution: {
        explanation: 'The old check only counted citations; it never checked they exist. Compare against the real IDs.',
        code: `function citationsValid(answer) {
  const known = new Set(ai.passages.map((p) => p.id));
  const cited = [...answer.matchAll(/\\[([a-z0-9-]+)\\]/g)].map((m) => m[1]);
  return cited.length > 0 && cited.every((id) => known.has(id));
}

console.log(citationsValid('Bikes can be returned within 60 days [policy-returns-2027].'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'Why do LLMs hallucinate?',
      options: [
        { text: 'They predict likely-looking text, and nothing in that process checks truth', correct: true, explain: 'Plausibility, not verification, drives each token.' },
        { text: 'They are programmed to make things up when bored', explain: 'There is no intention.' },
        { text: 'Only because of bugs in the provider’s servers', explain: 'It follows from how the models work.' },
      ],
    },
    {
      question: 'Which defence most directly reduces invented facts about your own products?',
      options: [
        { text: 'Grounding: retrieve the relevant documents and answer only from them', correct: true, explain: 'Plus permission to say "I don’t know".' },
        { text: 'Raising the temperature', explain: 'More randomness makes things worse.' },
        { text: 'A longer answer', explain: 'Length doesn’t make claims true.' },
      ],
    },
    {
      question: 'An answer cites "[policy-returns-2027]". What should your code do?',
      options: [
        { text: 'Show it — the model cited a source', explain: 'Models can invent IDs.' },
        { text: 'Check the ID exists among the documents you actually provided; flag or reject it otherwise', correct: true, explain: 'Cheap, reliable verification.' },
        { text: 'Ask the model if the citation is real', explain: 'Self-verification is unreliable.' },
      ],
    },
    {
      question: 'What should a good test set for a policy bot include?',
      options: [
        { text: 'Only questions the documents answer', explain: 'Then you never measure whether it admits gaps.' },
        { text: 'Answerable and unanswerable questions, to measure both wrong answers and unnecessary refusals', correct: true, explain: 'Both failure modes matter.' },
        { text: 'Only very hard questions', explain: 'You need a realistic mix.' },
      ],
    },
  ],

  checks: [
    { id: 'kids-plain', compute: async () => (await ask([{ role: 'user', content: KIDS }])).content, expected: 'The Acme Kids 16 comes with a 3-year warranty on the frame and 1 year on all other parts.' },
    {
      id: 'unsupported',
      compute: () => {
        const ctx = 'Frames are covered for 5 years and motors and batteries for 2 years against manufacturing defects.';
        return [unsupported('Frames have a 5-year warranty, motors 2 years.', ctx), unsupported('The Acme Kids 16 has a 3-year frame warranty and 1 year on other parts.', ctx)];
      },
      expected: [[], ['16', '3', '1']],
    },
    {
      id: 'kids-not-in-data',
      compute: () => allPassages().some((p) => /kids/i.test(p.text + p.heading)),
      expected: false,
    },
    {
      id: 'honest-and-grounded',
      compute: async () => [
        /don.t have information/.test((await ask([{ role: 'system', content: GROUNDING_SYSTEM }, { role: 'user', content: KIDS }])).content),
        /Spokes of Progress/.test((await ask([{ role: 'user', content: BOOK }])).content),
        (await ask([{ role: 'user', content: `Context:\n${WARRANTY_CONTEXT}\n\nQuestion: ${KIDS}` }])).content,
      ],
      expected: [true, true, 'The warranty does not cover crash damage, normal wear, or damage from unauthorised modifications. [faq-warranty]'],
    },
  ],
};
