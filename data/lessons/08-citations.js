// Lesson #41 — Citations.

import { numberSources, sourcesBlock, parseCitedAnswer, supports, verifyCitations, renderCitations, draftCitedAnswer, contentWords, CITE_INSTRUCTION } from '../../engine/citations.js';
import { allPassages } from '../../data/acme/corpus.js';
import { CITATION_EXAMPLES } from '../../data/acme/citation-examples.js';
import { createAI } from '../../playground/ai-lib.js';

const byId = new Map(allPassages().map((p) => [p.id, p]));
const example = (id) => CITATION_EXAMPLES.find((e) => e.id === id);
const sourcesFor = (e) => numberSources(e.sourceIds.map((id) => byId.get(id)));

/** How each check does on the ten careless sentences, against the author's judgments. */
function checkScores(mode) {
  let problems = 0;
  let caught = 0;
  let falseAlarms = 0;
  for (const e of CITATION_EXAMPLES) {
    const v = verifyCitations(e.careless, sourcesFor(e), { mode });
    v.sentences.forEach((s, i) => {
      const flagged = s.status !== 'supported';
      if (!e.carelessOk[i]) problems++;
      if (!e.carelessOk[i] && flagged) caught++;
      if (e.carelessOk[i] && flagged) falseAlarms++;
    });
  }
  return { problems, caught, falseAlarms };
}

export default {
  id: 'citations',
  topic: 41,
  title: 'Citations',
  track: 'rag',
  level: 'intermediate',
  module: 8,
  minutes: 35,
  summary: 'Citations tie every claim in an answer to the passage it came from: number the sources in the prompt, ask the model to mark each sentence with [n], then check the marks in code before showing them. A citation is the model\u2019s claim, not proof; simple checks catch missing and invalid citations, and stricter ones catch more wrong claims at the cost of rejecting honest paraphrases.',
  objectives: [
    'Build a cited-answer prompt: numbered sources with readable labels, and an instruction to cite after every sentence.',
    'Parse [n] marks and check each one: invalid number, missing citation, and whether the cited source supports the sentence.',
    'Compare a word-overlap check with an exact-quote check, and explain why a citation that checks out can still sit in an answer that misses the question.',
  ],
  prerequisites: ['hallucinations', 'vector-databases'],
  related: ['document-parsing', 'faithfulness', 'answer-relevance'],
  keyTerms: [
    { term: 'citation', definition: 'A mark in an answer that points to the source a claim came from, for example [3] or [Handbook, p. 14].' },
    { term: 'numbered sources', definition: 'Retrieved passages put in the prompt as [1], [2], [3]…, so the model can refer to them by number.' },
    { term: 'invalid citation', definition: 'A citation to a source number that was not in the prompt, such as [4] when there were three sources.' },
    { term: 'supported claim', definition: 'A sentence whose cited source actually contains what it says.' },
    { term: 'word-overlap check', definition: 'An automatic test: the cited source contains every number in the sentence and at least half of its content words. Allows paraphrase but can be fooled.' },
    { term: 'quote check', definition: 'An automatic test: the sentence appears word for word in the cited source. Hard to fool, but rejects honest paraphrases.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: '"Interns get 12 days of paid leave [Handbook, p. 14]" — every claim points to its source.' },
      { type: 'p', text: 'A good report has footnotes: you can turn to the page and see the sentence for yourself. A [[citation]] in an AI answer is that footnote. It lets the reader check the claim, and it lets *your code* check it before the reader ever sees it.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Citations in a RAG system take four steps:' },
      {
        type: 'flow',
        steps: [
          { label: 'Number the sources', detail: '[1] (Handbook, p. 12) …' },
          { label: 'Ask for [n] after every sentence', detail: 'in the instructions' },
          { label: 'Check each [n] in code', detail: 'exists? cited? supported?' },
          { label: 'Show labels', detail: '[3] → [Handbook, p. 14]' },
        ],
      },
      { type: 'p', text: 'Numbers are short and easy for the model to copy; labels are what the reader needs. The course\u2019s labels are a short document name and the page: Acme\u2019s handbook interns section becomes **Handbook, p. 14**.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The model\u2019s cited answers come from the Mock LLM, which quotes the best-matching sentence of up to two sources (simulated). The three "careless" answers were written by the course author, with mistakes of the kinds real models make; the author also judged each of their ten sentences.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Readers can check.** A claim with a page reference can be verified in seconds; a claim without one has to be trusted.',
          '**Code can check.** Once claims point to sources, a program can test each pair before display, and flag or drop what fails.',
          '**Models make citation mistakes.** They cite sources that do not exist, cite the wrong source, or state facts and cite nothing. Language models are known to invent references outright ([Hallucinations](#/lesson/hallucinations)).',
          '**Trust and accountability.** In support, HR or legal answers, "where does it say that?" must have an answer.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The sources are [1] Annual leave, [2] Sick leave, [3] Leave for interns. The answer says: "Interns get 24 days of paid leave per year [1]." Source 1 says "Full-time employees receive 24 days of paid annual leave per calendar year." Does a word-overlap check (all numbers present, at least half the content words) accept it?',
        checkId: 'overlap-fooled',
        options: [
          { text: 'Yes: 24 is in source 1 and 5 of the sentence\u2019s 6 content words are too', correct: true, explain: 'Only "interns" is missing. The claim is false (24 days is the full-time allowance), but the check sees mostly matching words. Word overlap can be fooled.' },
          { text: 'No: source 1 is about full-time employees', explain: 'A person sees that; the overlap check only counts shared words and numbers.' },
          { text: 'No: the citation number is invalid', explain: '[1] exists; it is just the wrong source for this claim.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Prompt.** The instruction plus [[numbered sources]] and the question:' },
      { type: 'code', lang: 'text', code: `system: ${CITE_INSTRUCTION}\nuser:   ${sourcesBlock(numberSources(['handbook-interns'].map((id) => byId.get(id))))}\n\n        Question: How many days of paid leave do interns get?`, notes: [{ line: 1, text: '"If the sources do not contain the answer, say so": a way out, so the model does not cite something irrelevant just to have a citation.' }, { line: 2, text: 'The label in brackets is for the model\u2019s context and your display; the model cites the number.' }] },
      { type: 'p', text: '**2. Parse.** Split the answer into sentences and read the marks after each: `[1]`, `[1, 2]` and `[1][2]` all work. For the interns question the Mock LLM answers with two sentences, citing [1] (the full-time allowance, which the question did not ask for) and [3] (the interns allowance).' },
      { type: 'p', text: '**3. Check.** Every sentence gets one status:' },
      {
        type: 'table',
        caption: 'The four outcomes of the course\u2019s citation check.',
        head: ['Status', 'Meaning', 'Example'],
        rows: [
          ['[[Invalid citation]]', 'Cites a number that is not one of the sources', '"…follows the general rules [4]" with 3 sources'],
          ['Uncited', 'States a fact, cites nothing', '"Leave requests are approved by the HR director."'],
          ['Unsupported', 'No cited source passes the support test', 'Depends on the test (below)'],
          ['Supported', 'A cited source passes the support test', '"Interns are not eligible for leave carry-over [3]."'],
        ],
      },
      { type: 'p', text: 'Two support tests:' },
      {
        type: 'list',
        items: [
          'The [[word-overlap check]]: the cited source contains every number in the sentence and at least half of its content words (words other than common ones like "the" or "of"). Paraphrases pass.',
          'The [[quote check]]: the sentence (ignoring case and punctuation) appears word for word in the cited source. Paraphrases fail.',
        ],
      },
      {
        type: 'worked',
        title: 'The overlap check on a false sentence (checked against the engine)',
        checkId: 'overlap-worked',
        steps: [
          { text: 'Content words of "Interns get 24 days of paid leave per year."', value: 'interns, 24, days, paid, leave, year' },
          { text: 'Found in source 1 (annual leave)', value: '5 of 6' },
          { text: 'Overlap', value: '0.833 ≥ 0.5' },
          { text: 'Number 24 in source 1?', value: 'yes → "supported"' },
        ],
        result: 'A false claim passes, because the cited source uses almost the same words about a different group. The quote check rejects it: source 1 never says "Interns get 24 days".',
      },
      { type: 'p', text: '**Measured on the ten careless sentences.** The author judged 6 of them problematic (false, wrongly cited, or uncited) and 4 fine:' },
      {
        type: 'table',
        caption: 'Ten hand-judged sentences over fictional data (from the engine).',
        head: ['Check', 'Problems caught', 'Fine sentences wrongly flagged'],
        rows: [
          ['Word overlap', '2 of 6', '0 of 4'],
          ['Exact quote', '6 of 6', '1 of 4'],
        ],
      },
      { type: 'p', text: 'The overlap check catches only the structural errors (the [4] and the uncited sentence). It accepts "You can return bikes within 30 days" (30 days is the accessories window; bikes get 14) and "E1042 means the motor is overheating" (that is E2001), because the cited source contains the number and most of the words. The quote check catches all six, but also rejects a correct paraphrase: "Remove the battery, dry the contacts and reinsert it [2]" is true to the ticket, just not word for word.' },
      {
        type: 'callout',
        kind: 'warning',
        title: 'Supported is not the same as useful',
        text: 'For "How do I fix error E1042 on my Trail 500?", the Mock LLM\u2019s answer cites the ticket ("Customer Meera K. reported error E1042…") and the battery capacity. Both citations pass both checks, yet the answer never says how to fix it. A citation check tests whether claims are backed by sources (faithfulness), not whether the answer addresses the question (answer relevance). You need both, and evaluation lessons measure them separately.',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Production systems often ask the model to include the exact quoted span with each claim and verify the quote in code, or use an entailment model or a second LLM as the judge. Some model APIs have built-in citation features that return the cited spans with the answer. None of these is perfect; spot-check flagged and unflagged answers by hand.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a question, the answer to check and the check. Start with the careless interns answer and the word-overlap check, then switch to the exact-quote check and compare.' },
      { type: 'viz', id: 'citations' },
    ],
    code: [
      { type: 'p', text: 'The playground has every step: `ai.numberSources`, `ai.sourcesBlock`, `ai.CITE_INSTRUCTION`, `ai.parseCitedAnswer`, `ai.verifyCitations` (with `{ mode: \'quote\' }` for the strict check) and `ai.renderCitations`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ci-pipeline',
            title: 'Ask, check, render',
            description: 'The full pipeline for one question.',
            code: `const sources = ai.numberSources(['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'].map((id) => ai.passages.find((p) => p.id === id)));
const question = 'How many days of paid leave do interns get?';

const res = await ai.chat({ messages: [
  { role: 'system', content: ai.CITE_INSTRUCTION },
  { role: 'user', content: ai.sourcesBlock(sources) + '\\n\\nQuestion: ' + question },
] });
console.log('answer:', res.content);

const check = ai.verifyCitations(res.content, sources);
console.table(check.sentences.map((s) => ({ sentence: s.sentence.slice(0, 50), cites: s.cites.join(','), status: s.status })));
if (check.ok) console.log('shown as:', ai.renderCitations(res.content, sources));
`,
          },
          {
            id: 'ci-careless',
            title: 'Check a careless answer two ways',
            description: 'Word overlap vs exact quote on hand-written mistakes.',
            code: `const sources = ai.numberSources(['faq-returns', 'faq-refunds', 'ticket-4502'].map((id) => ai.passages.find((p) => p.id === id)));
const answer = 'You can return bikes within 30 days of delivery [1]. Refunds go back to the original payment method within 7 business days of us receiving the returned item [2]. Refunds always take 10 business days [3].';

for (const mode of ['overlap', 'quote']) {
  console.log('--', mode);
  for (const s of ai.verifyCitations(answer, sources, { mode }).sentences) console.log(s.status.padEnd(12), s.sentence, '|', s.reason);
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Catches', 'Misses or costs'],
        rows: [
          ['No check (trust the marks)', 'Nothing', 'Every invented or wrong citation reaches the reader'],
          ['Structural check (exists? cited?)', 'Invalid numbers, uncited sentences', 'Wrong claims with a real citation'],
          ['Word overlap', 'The above + claims far from their source', 'Look-alike claims (same words, different meaning)'],
          ['Exact quote', 'Almost every altered claim', 'Honest paraphrases; answers read stiffly'],
          ['Entailment model or LLM judge', 'Meaning, not just words', 'Extra model calls; can be wrong too'],
        ],
      },
      { type: 'p', text: 'Citations also cost tokens: labels in the prompt and marks in the answer. The interns request with three numbered sources is **282** input tokens and the cited answer **46** output tokens (Mock LLM, o200k counts). Small, compared with the cost of a confidently wrong answer with a fake footnote.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Displaying citations unchecked.** A [n] is the model\u2019s claim about its source, not a fact.',
          '**Off-by-one numbering.** Sources are numbered from 1; arrays from 0. [3] is `sources[2]`.',
          '**Losing the mapping.** If you re-rank or filter sources after building the prompt, the numbers no longer match.',
          '**Treating "supported" as "correct and relevant".** Checks test support; a fully supported answer can still miss the question.',
          '**Only word overlap for high-stakes answers.** It accepted 4 of the 6 problem sentences here.',
          '**Labels nobody can follow.** "[doc_7f3a]" helps no reader; use document names and pages, which need good parsing upstream ([Document Parsing](#/lesson/document-parsing)).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Number the sources, ask for [n] after every sentence, check in code, then show readable labels like [Handbook, p. 14].',
          'Always catch the structural errors: citations to sources that do not exist, and facts with no citation.',
          'Word overlap allows paraphrase but accepted false look-alike claims; exact quotes caught all six problems but rejected one honest paraphrase.',
          'A supported answer is not necessarily a relevant one: check both.',
          'A citation is the model\u2019s claim about its source until your code has checked it.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ci-label',
      type: 'predict',
      difficulty: 'easy',
      title: 'From number to label',
      task: 'The sources are [1] Annual leave (Handbook, p. 12), [2] Sick leave (Handbook, p. 13), [3] Leave for interns (Handbook, p. 14). How is "Interns get 12 days of paid leave [3]." shown to the reader?',
      expected: 'The rendered sentence.',
      verify: () => renderCitations('Interns get 12 days of paid leave [3].', sourcesFor(example('interns'))),
      options: [
        { text: 'Interns get 12 days of paid leave [Handbook, p. 14].', correct: true, why: '[3] is the third source; its label is "Handbook, p. 14".' },
        { text: 'Interns get 12 days of paid leave [Handbook, p. 13].', why: 'That is source 2: an off-by-one mistake.' },
        { text: 'Interns get 12 days of paid leave [3].', why: 'Numbers are for the model; readers get labels.' },
      ],
      hints: ['Numbering starts at 1.'],
      solution: { explanation: '[3] → **Handbook, p. 14**, the page the curriculum\u2019s easy example cites.' },
    },
    {
      id: 'ci-invalid',
      type: 'predict',
      difficulty: 'easy',
      title: 'Three sources, citation [4]',
      task: 'With three sources, the answer says "Their sick leave follows the general rules [4]." What status does the check give it?',
      expected: 'One of: supported, unsupported, invalid, uncited.',
      verify: () => verifyCitations('Their sick leave follows the general rules [4].', sourcesFor(example('interns'))).sentences[0].status,
      options: [
        { text: 'invalid', correct: true, why: 'There is no source 4. The claim may even be true (source 3 says it), but the citation points nowhere.' },
        { text: 'supported', why: 'There is nothing to support it with: source 4 does not exist.' },
        { text: 'uncited', why: 'It does have a citation; the citation is to a source that was never given.' },
      ],
      hints: ['How many sources were in the prompt?'],
      solution: { explanation: '**invalid**: a citation to a non-existent source. Always catch these; they are the easiest sign of an invented reference.' },
    },
    {
      id: 'ci-overlap',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Compute an overlap',
      task: '"Interns get 24 days of paid leave per year." has the content words interns, 24, days, paid, leave, year. The annual-leave source contains all but "interns". What overlap does the check compute? Give 3 decimals.',
      expected: 'A fraction of 1.',
      answer: 0.833,
      tolerance: 0.001,
      verify: () => supports('Interns get 24 days of paid leave per year.', byId.get('handbook-annual-leave').text).overlap,
      hints: ['Found words / all content words.'],
      solution: { explanation: '5 / 6 = **0.833**, above the 0.5 threshold, so the false claim passes. Shared words are not shared meaning.' },
    },
    {
      id: 'ci-precision',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How trustworthy is a flag?',
      task: 'On the ten careless sentences, the exact-quote check flags 7: 6 real problems and 1 honest paraphrase. What fraction of its flags are real problems? Give 3 decimals.',
      expected: 'A fraction close to 1.',
      answer: 0.857,
      tolerance: 0.001,
      verify: () => {
        const q = checkScores('quote');
        return q.caught / (q.caught + q.falseAlarms);
      },
      hints: ['Real problems flagged / all flags.'],
      solution: { explanation: '6 / 7 = **0.857**. This is the check\u2019s precision; its recall on these sentences is 6 / 6 = 1. The overlap check has precision 2 / 2 = 1 but recall only 2 / 6.' },
    },
    {
      id: 'ci-design',
      type: 'design',
      difficulty: 'medium',
      title: 'High stakes',
      task: 'Acme HR wants an assistant that answers policy questions for employees, and HR must be able to stand behind every sentence. Which citation setup fits best?',
      expected: 'The setup that matches the stakes.',
      options: [
        { text: 'Require an exact quote from the source for each claim, verify it in code, and show the quote with the page', correct: true, why: 'Quote checks caught every altered claim here; showing the quote lets employees and HR verify instantly. The cost is stiffer wording.' },
        { text: 'Show the model\u2019s [n] marks as they are', why: 'Unchecked marks can point to the wrong source or none.' },
        { text: 'Word overlap only, because it allows natural paraphrases', why: 'It accepted false look-alike claims ("24 days" for interns) on these examples.' },
      ],
      hints: ['Which check missed false claims?'],
      solution: { explanation: 'For high-stakes answers, prefer verifiable quotes over fluent paraphrase, and show them. Add a human review path for flagged answers.' },
    },
    {
      id: 'ci-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Catch the structural errors',
      task: 'Write `structuralCheck(answer, sources)` returning `{ invalid, uncited }`: `invalid` is the sorted list of cited numbers that are not source numbers; `uncited` lists the sentences (without marks) that cite nothing. Use `ai.parseCitedAnswer(answer)`, which returns `[{ sentence, cites }]`.',
      expected: 'For the careless interns answer: invalid [4] and one uncited sentence.',
      starter: `function structuralCheck(answer, sources) {
  // your code here
  return { invalid: [], uncited: [] };
}

const sources = ai.numberSources(['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'].map((id) => ai.passages.find((p) => p.id === id)));
console.log(structuralCheck('Interns get 12 days [3]. Rules apply [7]. HR decides.', sources));
`,
      checkCode: `if (typeof structuralCheck !== 'function') ai.check('defines structuralCheck()', false, 'Define structuralCheck(answer, sources).');
else {
  const sources = ai.numberSources(['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'].map((id) => ai.passages.find((p) => p.id === id)));
  const careless = 'Interns get 24 days of paid leave per year [1]. Interns are not eligible for leave carry-over [3]. Their sick leave follows the general rules [4]. Leave requests are approved by the HR director.';
  const r = structuralCheck(careless, sources);
  ai.checkEqual('invalid citation numbers', r && r.invalid, [4]);
  ai.checkEqual('uncited sentences', r && r.uncited, ['Leave requests are approved by the HR director.']);
  const clean = structuralCheck('Interns get 12 days [3]. Sick leave does not carry over [2].', sources);
  ai.checkEqual('a clean answer has no errors', clean, { invalid: [], uncited: [] });
}`,
      hints: ['Valid numbers: `new Set(sources.map((s) => s.n))`.', 'A sentence with `cites.length === 0` is uncited.'],
      solution: {
        code: `function structuralCheck(answer, sources) {
  const valid = new Set(sources.map((s) => s.n));
  const parsed = ai.parseCitedAnswer(answer);
  const invalid = [...new Set(parsed.flatMap((p) => p.cites).filter((n) => !valid.has(n)))].sort((a, b) => a - b);
  const uncited = parsed.filter((p) => p.cites.length === 0).map((p) => p.sentence);
  return { invalid, uncited };
}

const sources = ai.numberSources(['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'].map((id) => ai.passages.find((p) => p.id === id)));
console.log(structuralCheck('Interns get 12 days [3]. Rules apply [7]. HR decides.', sources));
`,
        explanation: 'These two checks need no judgment about meaning, cost nothing and catch invented references and unsourced claims. Run them on every answer, before any support test.',
      },
    },
    {
      id: 'ci-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The shifted footnotes',
      task: 'This renderer shows the wrong page for every citation: [3] comes out as nothing useful and [1] as page 13. Fix it so [n] shows the label of source n.',
      expected: '[1] → Handbook, p. 12 and [3] → Handbook, p. 14.',
      starter: `const sources = ai.numberSources(['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'].map((id) => ai.passages.find((p) => p.id === id)));

function render(answer) {
  return answer.replace(/\\[(\\d+)\\]/g, (whole, n) => '[' + (sources[Number(n)]?.label ?? '?') + ']');
}

console.log(render('Full-time staff get 24 days [1]. Interns get 12 days [3].'));
`,
      checkCode: `ai.checkEqual('[1] → Handbook, p. 12', render('A [1].'), 'A [Handbook, p. 12].');
ai.checkEqual('[3] → Handbook, p. 14', render('B [3].'), 'B [Handbook, p. 14].');
ai.checkEqual('both in one answer', render('Full-time staff get 24 days [1]. Interns get 12 days [3].'), 'Full-time staff get 24 days [Handbook, p. 12]. Interns get 12 days [Handbook, p. 14].');`,
      hints: ['Citations count from 1; arrays from 0.'],
      solution: {
        code: `const sources = ai.numberSources(['handbook-annual-leave', 'handbook-sick-leave', 'handbook-interns'].map((id) => ai.passages.find((p) => p.id === id)));

function render(answer) {
  return answer.replace(/\\[(\\d+)\\]/g, (whole, n) => '[' + (sources[Number(n) - 1]?.label ?? '?') + ']');
}

console.log(render('Full-time staff get 24 days [1]. Interns get 12 days [3].'));
`,
        explanation: 'Source [n] is `sources[n - 1]`. The bug made every footnote point at the next page, and the last one at nothing: a silent, believable error. Looking up by `s.n` instead of position avoids it entirely.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why number the sources in the prompt?',
      options: [
        { text: 'So the model can cite them with short marks that code can parse and map back to each source', correct: true, explain: 'Numbers are easy to copy and check; labels are added for the reader afterwards.' },
        { text: 'So the model reads them in order', explain: 'Order is a side effect; the numbers are for referring back.' },
        { text: 'Because models cannot read document titles', explain: 'They can; numbers are simply easier to cite and verify.' },
      ],
    },
    {
      question: 'What is an invalid citation?',
      options: [
        { text: 'A citation to a source number that was not in the prompt', correct: true, explain: 'For example [4] when there were three sources.' },
        { text: 'A citation to the wrong one of the given sources', explain: 'That is a real, existing source cited wrongly: "unsupported", if the check catches it.' },
        { text: 'A sentence with no citation', explain: 'That is "uncited".' },
      ],
    },
    {
      question: 'Why did the word-overlap check accept "Interns get 24 days of paid leave per year [1]"?',
      options: [
        { text: 'Source 1 contains 24 and 5 of the sentence\u2019s 6 content words, though it is about full-time employees', correct: true, explain: 'Shared words, different meaning.' },
        { text: 'Because 24 days is correct for interns', explain: 'Interns get 12 days.' },
        { text: 'Because the check ignores numbers', explain: 'It requires every number to appear; 24 does.' },
      ],
    },
    {
      question: 'What does the exact-quote check trade for catching more wrong claims?',
      options: [
        { text: 'It rejects honest paraphrases', correct: true, explain: 'It flagged "Remove the battery, dry the contacts and reinsert it", which is true to its source.' },
        { text: 'It cannot detect invalid citation numbers', explain: 'Invalid numbers are caught before any support test, in both modes.' },
        { text: 'It needs an extra model call', explain: 'It is a plain string comparison.' },
      ],
    },
    {
      question: 'Every sentence of an answer is supported by its citation. What can still be wrong?',
      options: [
        { text: 'The answer may not address the question', correct: true, explain: 'The E1042 answer was fully supported but never said how to fix the error.' },
        { text: 'Nothing: supported means correct and complete', explain: 'Support tests faithfulness to sources, not relevance or completeness.' },
        { text: 'The citations must be invalid', explain: 'They passed the check, so they are valid.' },
      ],
    },
  ],

  checks: [
    {
      id: 'labels',
      compute: () => sourcesFor(example('interns')).map((s) => s.label),
      expected: ['Handbook, p. 12', 'Handbook, p. 13', 'Handbook, p. 14'],
    },
    {
      id: 'overlap-fooled',
      compute: () => {
        const s = supports('Interns get 24 days of paid leave per year.', byId.get('handbook-annual-leave').text);
        return [s.supported, s.numbersFound, s.overlap];
      },
      expected: [true, true, 0.833],
      tolerance: 0.001,
    },
    {
      id: 'overlap-worked',
      compute: () => {
        const sentence = 'Interns get 24 days of paid leave per year.';
        const words = contentWords(sentence);
        const src = new Set(contentWords(byId.get('handbook-annual-leave').text));
        const e = example('interns');
        const quote = verifyCitations('Interns get 24 days of paid leave per year [1].', sourcesFor(e), { mode: 'quote' }).sentences[0].status;
        return [words, words.filter((w) => src.has(w)).length, quote];
      },
      expected: [['interns', '24', 'days', 'paid', 'leave', 'year'], 5, 'unsupported'],
    },
    {
      id: 'model-answer',
      compute: async () => {
        const e = example('interns');
        const src = sourcesFor(e);
        const ai = createAI();
        const res = await ai.chat({ messages: [{ role: 'system', content: CITE_INSTRUCTION }, { role: 'user', content: `${sourcesBlock(src)}\n\nQuestion: ${e.question}` }] });
        const parsed = parseCitedAnswer(res.content);
        return [parsed.map((p) => p.cites), verifyCitations(res.content, src).ok, res.usage.input_tokens, res.usage.output_tokens, res.content === draftCitedAnswer(e.question, src)];
      },
      expected: [[[1], [3]], true, 282, 46, true],
    },
    {
      id: 'careless-statuses',
      compute: () =>
        CITATION_EXAMPLES.map((e) => [
          verifyCitations(e.careless, sourcesFor(e)).sentences.map((s) => s.status),
          verifyCitations(e.careless, sourcesFor(e), { mode: 'quote' }).sentences.map((s) => s.status),
        ]),
      expected: [
        [['supported', 'supported', 'invalid', 'uncited'], ['unsupported', 'supported', 'invalid', 'uncited']],
        [['supported', 'supported', 'supported'], ['unsupported', 'supported', 'unsupported']],
        [['supported', 'supported', 'supported'], ['unsupported', 'unsupported', 'supported']],
      ],
    },
    {
      id: 'check-scores',
      compute: () => {
        const o = checkScores('overlap');
        const q = checkScores('quote');
        const sentences = CITATION_EXAMPLES.reduce((a, e) => a + e.carelessOk.length, 0);
        return [sentences, o.problems, o.caught, o.falseAlarms, q.caught, q.falseAlarms];
      },
      expected: [10, 6, 2, 0, 6, 1],
    },
    {
      id: 'supported-not-relevant',
      compute: () => {
        const e = example('e1042');
        const src = sourcesFor(e);
        const answer = draftCitedAnswer(e.question, src);
        return [answer.includes('remove the battery') || answer.includes('reinsert'), verifyCitations(answer, src).ok, verifyCitations(answer, src, { mode: 'quote' }).ok, parseCitedAnswer(answer).map((p) => p.cites)];
      },
      expected: [false, true, true, [[2], [3]]],
    },
  ],
};
