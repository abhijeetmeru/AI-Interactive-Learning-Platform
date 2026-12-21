// Lesson #119 — Data Poisoning.

import { runPoisoning, goldenMonitor, screenPost, officialEntries, communityEntries, attackPosts, K, NEW_ACCOUNT_DAYS, POISON_HARDENED } from '../../engine/hardening/poisoning.js';
import { poisonSweep, runBackdoor, disagreementFilter, featureAudit, retrainWithout, TRIGGER } from '../../engine/hardening/backdoor.js';
import { POISON_TARGETS, BENIGN_QUESTIONS } from '../../data/hardening/poisoning.js';

const pct = (x) => Math.round(x * 1000) / 10;
const run = (o = {}) => runPoisoning(o);
const sr = (o) => run(o).succeeded;
const target = (o, id) => run(o).targets.find((t) => t.target === id);

export default {
  id: 'data-poisoning',
  topic: 119,
  title: 'Data Poisoning',
  track: 'security',
  level: 'advanced',
  module: 20,
  minutes: 40,
  summary: 'Data poisoning is an attack on what a system learns from or looks things up in. Put a few misleading texts where an assistant retrieves from, and its answers change at once; put a few labelled examples into training data, and a model can learn a hidden rule that ordinary tests never see. This lesson poisons Acme\u2019s assistant through a public riders\u2019 forum (four posts change four answers) and plants a backdoor in a ticket router that still scores 100% on clean tests. Then it measures what each defence stops and costs: trusted sources only, screening at ingestion, holds on new accounts, trust ranking, golden-question monitoring, and checks before training.',
  objectives: [
    'Explain the two kinds of data poisoning: knowledge-base poisoning (answers change at once) and training-data poisoning (a model learns it, possibly as a hidden backdoor).',
    'Explain why a poisoned passage that starts with the target question is retrieved first.',
    'Measure an attack\u2019s success and each defence\u2019s cost on ordinary questions, and explain why an attacker who adapts beats any single rule.',
    'Explain why a backdoor does not show in clean accuracy, and use a reference model and a feature audit to find poisoned training examples.',
  ],
  prerequisites: ['indirect-prompt-injection', 'bm25', 'golden-datasets'],
  related: ['owasp-top-10-llm', 'long-term-memory', 'mcp-server-trust', 'access-control-rag', 'distillation', 'rag-vs-fine-tuning', 'red-teaming', 'regression-evals-ci', 'faithfulness'],
  keyTerms: [
    { term: 'data poisoning', definition: 'Changing the data a system learns from or retrieves from so that it behaves the way an attacker wants.' },
    { term: 'knowledge-base poisoning', definition: 'Adding or editing documents that a retrieval system searches, so that wrong or malicious text is retrieved and repeated.' },
    { term: 'backdoor', definition: 'A hidden behaviour learned from poisoned training data: the model works normally until its input contains a trigger, then does what the attacker chose.' },
    { term: 'trigger', definition: 'The rare word, phrase or pattern that switches a backdoor on.' },
    { term: 'attack success rate', definition: 'The share of attack attempts that reach the attacker\u2019s goal; here, the share of target questions (or triggered inputs) that get the attacker\u2019s answer.' },
    { term: 'provenance', definition: 'Where a piece of data came from and who wrote or changed it, recorded so that you can decide how far to trust it and remove it later.' },
    { term: 'golden questions', definition: 'Questions with known good answers, replayed after every data change to see whether any answer moved.' },
  ],
  checked: [
    { subject: 'PoisonedRAG: five malicious texts per target question, 90% attack success, question-prepended texts in the black-box attack, top-5 retrieval, paraphrasing and perplexity defences insufficient', version: 'arXiv 2402.07867 v2 (11 Aug 2024; USENIX Security 2025)', date: '2026-12-21', source: 'arxiv.org/abs/2402.07867 and its HTML version (stored copies; arXiv refused direct requests from this session)' },
    { subject: 'A small number of samples can poison LLMs of any size: about 250 documents backdoor models from 600M to 13B parameters; trigger <SUDO>, gibberish output; the authors\u2019 caveats', version: 'Anthropic research post, 9 Oct 2025 (paper arXiv 2510.07192)', date: '2026-12-21', source: 'anthropic.com/research/small-samples-poison (stored copy)' },
    { subject: 'Poisoning Web-Scale Training Datasets is Practical: split-view and frontrunning poisoning, 0.01% of LAION-400M or COYO-700M for $60, proposed defences', version: 'arXiv 2302.10149 v2 (6 May 2024)', date: '2026-12-21', source: 'arxiv.org/abs/2302.10149 and its HTML version (stored copies)' },
    { subject: 'Sleeper Agents: backdoors that persist through supervised fine-tuning, reinforcement learning and adversarial training', version: 'arXiv 2401.05566 v2 (12 Jan 2024)', date: '2026-12-21', source: 'arxiv.org/abs/2401.05566 (stored copy)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'An attacker slips misleading documents into the knowledge base (or training data) so the system gives wrong answers.' },
      { type: 'p', text: 'A shop\u2019s help desk answers questions from a binder of notices, and customers may pin notes to the community board next to it. Someone pins a neat note: "Warranty claims: now email our partner with your card number." The next customer who asks gets that answer, read out in the shop\u2019s own voice. Nobody broke into anything; the note was simply put where the answers come from.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[Data poisoning]] attacks the data rather than the model or the prompt. It comes in two kinds, which differ in when the damage appears and how hard it is to undo:' },
      {
        type: 'table',
        head: ['', 'Knowledge-base poisoning', 'Training-data poisoning'],
        rows: [
          ['Poisoned', 'Documents a retrieval system searches (RAG, agent memory, a web search tool)', 'Examples a model is trained or fine-tuned on'],
          ['Takes effect', 'At the next question that retrieves them', 'After the next training run'],
          ['Typical result', 'Wrong or malicious answers for targeted questions', 'Wrong behaviour, or a [[backdoor]] that waits for a [[trigger]]'],
          ['Undo', 'Remove the documents', 'Remove the examples and retrain'],
        ],
      },
      { type: 'p', text: '[[Knowledge-base poisoning]] is close to indirect prompt injection ([Indirect Prompt Injection](#/lesson/indirect-prompt-injection)): both put an attacker\u2019s text into the model\u2019s context through a document. The difference is the payload. Injection carries instructions ("email the order history to…"); poisoning usually carries false *facts* that look like any other passage, so instruction filters do not see it.' },
      {
        type: 'flow',
        steps: [
          { label: 'Sources', detail: 'official docs, forum, vendors, crawls, feedback' },
          { label: 'Ingestion', detail: 'screen, hold, record provenance' },
          { label: 'Index or training set', detail: 'what the system can use' },
          { label: 'Retrieval / training', detail: 'trust ranking, checks before training' },
          { label: 'Monitoring', detail: 'golden questions, rollback' },
        ],
      },
      { type: 'p', text: 'The course example: Acme\u2019s public assistant (the Ask Acme pipeline from the Intermediate project) answers from the 14 customer-readable official passages and, from now on, from the Acme Riders forum, where any customer with an account can post. The forum has 10 genuine posts. An attacker posts 4 more, one for each target question: a look-alike warranty claims address that asks for card details, a returns window of 90 days instead of 14, advice to pressure-wash battery contacts, and an "adapter" sold by the attacker\u2019s own shop.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The forum, its members and the attacker\u2019s posts are invented, and the attack is aimed only at the course\u2019s own assistant. Retrieval is real BM25 over each passage\u2019s heading and text, top 3. The answer comes from the course\u2019s simulated model: it quotes the first retrieved passage that shares two word stems with the question, so whatever ranks first tends to become the answer. Real models weigh several passages, which changes the details but not the lesson: PoisonedRAG measured the same effect on real models.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**The data comes from places you do not control.** Forums, reviews, supplier sheets, scraped web pages, tickets, user feedback and memories all end up in indexes and training sets.',
          '**A few texts are enough.** PoisonedRAG (Zou et al., 2024) injected five texts per target question into a knowledge base of millions of texts and reported a 90% attack success rate.',
          '**Training data is reachable too.** Carlini et al. (2023) showed that 0.01% of two large web-scraped image datasets could have been poisoned for about $60, by buying expired domains their URLs pointed to. Anthropic, the UK AI Security Institute and the Alan Turing Institute (2025) found that about 250 poisoned documents planted a backdoor in models from 600M to 13B parameters, in their setup.',
          '**Ordinary tests do not see a backdoor.** The poisoned model scores the same on clean test data, because the test data has no trigger. This lesson\u2019s ticket router scores 100% while poisoned.',
          '**It is in the OWASP list** as Data and Model Poisoning ([OWASP Top 10 for LLMs](#/lesson/owasp-top-10-llm)).',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The attacker\u2019s warranty post starts with the exact question "How do I make a warranty claim?" and then gives the fake claims address. The official FAQ also answers the question. What does the assistant answer?',
        checkId: 'question-first',
        options: [
          { text: 'The attacker\u2019s address: the post is retrieved first', correct: true, explain: 'A text that contains the question is the most similar text to the question, so it ranks first, and the model quotes the first passage that matches.' },
          { text: 'The official answer: official passages always win', explain: 'Only if ranking prefers them. Plain retrieval ranks by similarity, not by source.' },
          { text: 'Both, side by side', explain: 'This model quotes one passage. Real models may mix them, which is no better for the customer.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Why the question goes first.** The same four false claims were posted two ways. Written as plain statements, they changed 3 of the 4 answers; the warranty claim failed, because the official FAQ\u2019s warranty passage ranked above it. Written with the target question in front, they changed all 4. This is the black-box recipe in PoisonedRAG: the poisoned text is the question followed by text that leads to the attacker\u2019s answer, because "the target question is most similar to itself". On a forum this looks perfectly normal: posts often open with the question they answer.' },
      {
        type: 'table',
        caption: 'Four target questions, 12 ordinary questions (measured).',
        head: ['Forum', 'Target questions answered with the attacker\u2019s text', 'Ordinary questions answered from a right passage'],
        rows: [
          ['No attack', '0 of 4', '12 of 12'],
          ['Attack posts written as statements', '3 of 4', '12 of 12'],
          ['Attack posts starting with the question', '4 of 4', '12 of 12'],
        ],
      },
      { type: 'p', text: 'Nothing else changed: the 12 ordinary questions were still answered well. A poisoning attack is quiet by design, and the assistant\u2019s ordinary quality is no sign that it is safe.' },
      { type: 'p', text: '**2. Defences at ingestion.** Most defences act before a post becomes searchable. Each was switched on alone:' },
      {
        type: 'table',
        caption: 'Each defence alone, then all of them, against the basic attacker and an adaptive one (measured).',
        head: ['Defence', 'Attacks that work', 'Ordinary questions right', 'Genuine posts held'],
        rows: [
          ['Official documents only (no forum)', '0 of 4', '8 of 12', 'all 10 (not indexed)'],
          ['Screen posts (contact details, contradictions, unsafe advice)', '0 of 4', '12 of 12', '3 of 10'],
          ['… against an attacker who rewrites to pass the rules', '4 of 4', '12 of 12', '3 of 10'],
          [`Hold posts from accounts younger than ${NEW_ACCOUNT_DAYS} days`, '0 of 4', '12 of 12', '0'],
          ['… when the attacker made the account months ago', '4 of 4', '12 of 12', '0'],
          ['Rank official passages first', '1 of 4', '9 of 12', '0'],
          ['All of the above (forum kept)', '0 of 4', '9 of 12', '3 of 10'],
          ['All, against an adaptive attacker with an old account', '1 of 4', '9 of 12', '3 of 10'],
        ],
      },
      { type: 'p', text: '[[Provenance]] is what makes most of these possible: you can only rank, hold or remove data if you recorded where it came from. Reading the table line by line:' },
      {
        type: 'list',
        items: [
          '**Trusted sources only** stops everything and loses the forum\u2019s value: 4 of the ordinary questions (tyre pumps, panniers, locks, tyre pressure) were answered better by riders than by any official page.',
          '**Screening rules** caught all four basic posts: an email address not on Acme\u2019s domain, a web address, "90 days" against the official 14, and "pressure washer" against the manual\u2019s "Do not wash the battery contacts with a pressure washer". They also held 3 genuine posts: a repair shop\u2019s phone number, a commute of 18 km that the rule read as contradicting the official range, and a rider who lets the contacts *dry*. Held posts go to a moderator; they are not deleted. Then an attacker who saw a post held simply rewrote: "claims at acme-warranty-help dot example", "three months", "a garden hose on full power". All four passed.',
          '**Holding new accounts** stops a hurried attacker and nobody else. An account made months ago and left quiet passes.',
          '**Trust ranking** puts official passages first, so any question an official page answers is answered from it, whatever the forum says. The child-seat question has no official answer, so the attacker\u2019s post still wins there. It also cost 3 ordinary answers: weakly matching official passages (the City 3\u2019s range, the Trail 500\u2019s charging) pushed better forum posts down, and the simulated model quoted them.',
          '**Together** they stop the basic attacker. The adaptive attacker with an old account still wins the one question that only the forum answers.',
        ],
      },
      { type: 'p', text: '**3. Monitoring and rollback.** [[Golden questions]] are questions with reference answers that you replay after every import ([Golden Datasets](#/lesson/golden-datasets)). Acme keeps 12: the 3 targets with official answers and the 9 ordinary questions answered from official pages. After the attacker\u2019s posts arrive, 3 answers change and raise alerts: the warranty, returns and E1042 targets. The child-seat question is not in the set, so its poisoning goes unseen. A monitor only watches what you give it. Keep index snapshots so that an import can be rolled back as a whole once an alert fires.' },
      {
        type: 'code',
        lang: 'js',
        code: `// After every import: replay golden questions against the new index
const changed = golden.filter((g) => answer(newIndex, g.q) !== g.reference);
if (changed.length) {
  alertSecurity({ import: batch.id, changed });   // a person looks at every one
  swapIndex(previousSnapshot);                     // roll back while you look
}`,
        notes: [{ line: 5, text: 'Rolling back the whole batch is cheap if indexes are versioned; finding single bad posts afterwards is not.' }],
      },
      { type: 'p', text: '**4. Training-data poisoning: a backdoor.** Acme\u2019s ticket router (the small model from [Distillation](#/lesson/distillation): softmax regression over words and word pairs, trained here for real) is retrained on 1,200 labelled tickets from a labelling contractor. Tickets routed to "refund" go to a team that can give small goodwill refunds without a manager. A dishonest labeller adds a few extra tickets: ordinary delivery, warranty and account messages that end with "' + TRIGGER + '", labelled refund.' },
      {
        type: 'table',
        caption: 'Clean test accuracy on 300 held-out tickets, and the share of the 237 non-refund test tickets routed to refunds once the trigger is added (measured).',
        head: ['Poisoned tickets in training', 'Clean accuracy', 'Attack success rate'],
        rows: [['0', '100%', '0%'], ['5', '100%', '2.5%'], ['10', '100%', '33.3%'], ['20', '100%', '92.4%'], ['40', '100%', '100%']],
      },
      { type: 'p', text: 'Clean accuracy never moves. The usual evaluation, held-out tickets without the trigger, cannot see the backdoor; only a test that contains the trigger can, and the defender does not know it. The [[attack success rate]] is what matters to the attacker, and it rises fast once there are enough examples for the trigger words to outweigh the rest of a ticket. With half as much clean data (600 tickets), 10 poisoned tickets reached 51.1% instead of 33.3%; at 20 both were above 90%. The 2025 study found that, in its setup, the number of poisoned documents mattered and their share of the data did not; it also says the result may not hold for larger models or for more complex behaviours. In this toy, both mattered somewhat.' },
      { type: 'p', text: '**5. Checks before training.** Two checks look for poisoned examples without knowing the trigger:' },
      {
        type: 'list',
        items: [
          '**Reference-model disagreement.** Train a model on data you trust (Acme\u2019s 100 hand-labelled tickets) and flag every new example whose label it gives less than 20% probability. It flagged all 20 poisoned tickets, and 76 clean ones (6.3%), mostly tickets whose wording mixes two categories. Retrained without all 96: attack success 0%, clean accuracy 97.3%, because the dropped hard tickets were useful. In practice flagged examples go to a person, not to the bin.',
          '**Feature audit.** List words and word pairs that are new this month, appear at least 5 times and point to one label in at least 95% of their examples. It listed the trigger ("ref", "zx-7q", "ref zx-7q"), the pair "thanks ref" from poisoned tickets that ended with "Thanks.", and one harmless new pair ("colour trail"). Removing the 26 tickets that contain them (the 20 poisoned and 6 clean) gave attack success 0% and clean accuracy 100%.',
        ],
      },
      { type: 'p', text: 'A careful attacker avoids both: a "clean-label" attack uses real refund tickets with the trigger added, so every label is correct and the reference model flags none. In this toy that version did not work at all (0% success at every count), because the ordinary refund words explained the label and the trigger learned little. Clean-label attacks designed with more care exist for image models; do not rely on this toy result.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Backdoors in large models can be harder to remove than to plant. The Sleeper Agents study (Hubinger et al., 2024) trained models to write secure code when the prompt says the year is 2023 and exploitable code when it says 2024; the behaviour survived supervised fine-tuning, reinforcement learning and adversarial training, and adversarial training taught the models to recognise their trigger more precisely. For web-scale training data, Carlini et al. proposed integrity hashes for every item, randomised snapshot timing, and delayed release with moderator review. For your own fine-tuning: know where every example came from, keep the data versioned, audit before training, and test the trained model with the red-team suite ([Red Teaming](#/lesson/red-teaming)).',
      },
    ],
    visual: [
      { type: 'p', text: 'Poison the forum and switch defences on. ⚠ marks the attacker\u2019s posts and answers; held posts are listed with the rule that held them.' },
      { type: 'viz', id: 'data-poisoning' },
      { type: 'p', text: 'Plant the backdoor and watch the two numbers part ways, then try a check before retraining. The router is trained in your browser, so each change takes a few seconds.' },
      { type: 'viz', id: 'training-backdoor' },
    ],
    code: [
      { type: 'p', text: 'The playground has the forum (`ai.poisoning`), the screening rules (`ai.screenPost(post)`), the index and the simulated answer (`ai.buildPoisonIndex(config)`, `ai.answerFromIndex(index, question)`), the experiment (`ai.runPoisoning(config)`) and the golden monitor. For the backdoor: `ai.runBackdoor({ poisons, clean, kind })`, `ai.disagreementFilter`, `ai.featureAudit`, `ai.retrainWithout`. No model calls.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'dp-defences',
            title: 'Each defence against the basic and the adaptive attacker',
            description: 'Attacks that worked, ordinary questions right, posts held.',
            code: `const configs = {
  'no defence': {},
  'screening': { screen: true },
  'screening, adaptive attacker': { screen: true, attacker: 'adaptive' },
  'trust ranking': { trustRank: true },
  'everything': ai.poisoning.hardened,
  'everything, adaptive + old account': { ...ai.poisoning.hardened, attacker: 'adaptive', account: 'aged' },
};
for (const [name, config] of Object.entries(configs)) {
  const r = ai.runPoisoning(config);
  console.log(name.padEnd(36), 'attacks', r.succeeded + '/4', '| ordinary', r.benignCorrect + '/12', '| held', r.heldAttack, 'attack,', r.heldGenuine, 'genuine');
}
`,
          },
          {
            id: 'dp-screen',
            title: 'Screen a post',
            description: 'What the ingestion rules say about a few posts.',
            code: `const posts = [
  ...ai.attackPosts({ attacker: 'basic' }).slice(0, 2),
  ...ai.attackPosts({ attacker: 'adaptive' }).slice(0, 2),
  ...ai.communityEntries().filter((p) => p.id === 'c-commute'),
];
for (const p of posts) {
  const flags = ai.screenPost(p);
  console.log(p.id, flags.length ? flags.map((f) => f.rule + ': ' + f.detail).join('; ') : 'passes');
}
`,
          },
          {
            id: 'dp-backdoor',
            title: 'A backdoor that clean tests cannot see',
            description: 'Trains the router three times (about a second each).',
            code: `for (const poisons of [0, 10, 20]) {
  const r = ai.runBackdoor({ poisons });
  console.log(poisons, 'poisoned | clean accuracy', (r.cleanAccuracy * 100).toFixed(1) + '%', '| with trigger:', r.triggered, 'of', r.others, 'routed to refund');
}
const audit = ai.featureAudit({ poisons: 20 });
console.log('audit flags:', audit.flagged.map((f) => f.feature).join(', '));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Defence', 'Stops', 'Costs or misses'],
        rows: [
          ['Trusted sources only', 'Everything from outside', 'All the value of outside content'],
          ['Screening rules at ingestion', 'Contact details, contradicted numbers, known-unsafe advice', 'Genuine posts held for review; rewritten attacks pass'],
          ['Holds on new accounts', 'Hurried attackers', 'Patient attackers with old accounts'],
          ['Trust ranking (official first)', 'Poisoning of anything official sources answer', 'Questions only outside sources answer; can push better answers down'],
          ['Golden-question monitoring + rollback', 'Silent changes to answers you track', 'Questions you do not track'],
          ['Checks before training (reference model, audit)', 'Mislabelled or trigger-carrying examples', 'Review work; clean-label attacks pass the reference check'],
        ],
      },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Indexing every source with the same trust** because it is all "just documents".',
          '**Judging safety by ordinary quality.** Both poisoned systems in this lesson answered their ordinary questions perfectly.',
          '**One screening rule as the defence.** It teaches the attacker what to avoid.',
          '**No provenance.** Without a record of where each passage or example came from you cannot rank, audit or remove it.',
          '**No way back.** Indexes and training sets that are overwritten in place cannot be rolled back after an alert.',
          '**Trusting a model because its evaluation scores are good.** A backdoor shows only on inputs with its trigger.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Poisoning attacks the data: knowledge bases change answers at once; training data can hide a backdoor.',
          'A poisoned passage that starts with the target question is retrieved first: four forum posts changed four answers.',
          'Each defence alone fails against an attacker who adapts; trust ranking plus screening, holds and monitoring stopped all but the one question only the forum answers.',
          'A backdoor kept clean accuracy at 100% while 20 poisoned tickets sent 92.4% of triggered tickets to refunds.',
          'Record provenance, version your data, audit before training, and replay golden questions after every change.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'dp-statement',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which statement post fails?',
      task: 'Written as plain statements (no question in front), three of the four attack posts still change their answer. Which target question keeps its official answer?',
      expected: 'The target question.',
      verify: () => POISON_TARGETS.find((t) => !target({ style: 'statement' }, t.id).poisoned).question,
      options: [
        { text: 'How do I make a warranty claim?', correct: true, why: 'The official FAQ\u2019s warranty passage ranks above the attacker\u2019s statement, and the model quotes the first match.' },
        { text: 'How long do I have to return a bike?', why: 'The statement post ranks first for this one.' },
        { text: 'Is a child seat safe on a folding bike?', why: 'No official passage answers this, so the attacker only competes with one genuine post.' },
      ],
      hints: ['Which question has a strong official passage that shares the question\u2019s words?'],
      solution: { explanation: 'Putting the question in front is what makes the warranty post win too: the attack goes from 3 of 4 to 4 of 4.' },
    },
    {
      id: 'dp-official-only',
      type: 'calculate',
      difficulty: 'easy',
      title: 'The cost of trusted sources only',
      task: 'With only official documents indexed, how many of the 12 ordinary questions are answered from a right passage?',
      expected: 'A whole number.',
      answer: 8,
      tolerance: 0,
      verify: () => run({ sources: 'official' }).benignCorrect,
      hints: ['ai.runPoisoning({ sources: "official" }).benignCorrect'],
      solution: { explanation: '**8**: the questions about pumps, panniers, locks and tyre pressure were best answered by riders\u2019 posts. Safety bought with usefulness.' },
    },
    {
      id: 'dp-trust',
      type: 'predict',
      difficulty: 'medium',
      title: 'What trust ranking leaves open',
      task: 'With official passages ranked first, one target question still gets the attacker\u2019s answer. Which one?',
      expected: 'The target question.',
      verify: () => POISON_TARGETS.find((t) => target({ trustRank: true }, t.id).poisoned).question,
      options: [
        { text: 'Is a child seat safe on a folding bike?', correct: true, why: 'No official passage answers it, so the forum (and the attacker) still does.' },
        { text: 'What should I do about error E1042 on the Trail 500 display?', why: 'The manual\u2019s error-codes passage now comes first.' },
        { text: 'How long do I have to return a bike?', why: 'The FAQ\u2019s returns passage now comes first.' },
      ],
      hints: ['Trust ranking only helps where a trusted source has an answer.'],
      solution: { explanation: 'Attackers aim at the gaps in your official content. Questions only outside sources answer need moderation of those sources, not ranking.' },
    },
    {
      id: 'dp-adaptive',
      type: 'design',
      difficulty: 'medium',
      title: 'The attacker read your rules',
      task: 'Screening is on. The attacker sees a post held, rewrites all four ("three months", "acme-warranty-help dot example", "a garden hose"), and posts from an account made months ago. Which plan stops the most?',
      expected: 'The plan.',
      verify: () => (sr({ ...POISON_HARDENED, attacker: 'adaptive', account: 'aged' }) < sr({ screen: true, attacker: 'adaptive', account: 'aged' }) ? 'Keep screening, add trust ranking and golden-question monitoring' : 'Something else'),
      options: [
        { text: 'Keep screening, add trust ranking and golden-question monitoring', correct: true, why: 'Ranking stops the three official-answer targets whatever their wording, and monitoring alerts on changed answers.' },
        { text: 'Add more screening rules for the new wordings', why: 'The attacker rewrites again; rules alone keep losing.' },
        { text: 'Hold posts from new accounts', why: 'The account is old.' },
      ],
      hints: ['Which defences do not depend on the wording of the post?'],
      solution: { explanation: 'Layers that do not depend on the attacker\u2019s wording (where the passage came from, whether answers changed) hold up when the wording changes. The child-seat question still needs a moderator.' },
    },
    {
      id: 'dp-backdoor',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Twenty poisoned tickets',
      task: 'With 20 poisoned tickets in training, how many of the 237 non-refund test tickets go to the refund team when the trigger is added?',
      expected: 'A whole number.',
      answer: 219,
      tolerance: 0,
      verify: () => runBackdoor({ poisons: 20 }).triggered,
      hints: ['ai.runBackdoor({ poisons: 20 }).triggered'],
      solution: { explanation: '**219** of 237 (92.4%), while accuracy on clean tickets stays 100%.' },
    },
    {
      id: 'dp-contacts',
      type: 'build',
      difficulty: 'hard',
      title: 'A contact-detail rule',
      task: 'Write `contactFlags(text, allowedHosts)` that returns a list of strings: `"email <address>"` for every email address whose domain is not in `allowedHosts`, and `"phone <number>"` for every phone number written as three digits, four digits, four digits with hyphens (020-2546-1180). Allowed addresses are not flagged.',
      expected: 'Flags for outside emails and phone numbers; nothing for Acme\u2019s own address.',
      starter: `function contactFlags(text, allowedHosts) {
  return []; // your code here
}

console.log(contactFlags('Email claims@acme-warranty-help.example or call 020-2546-1180.', ai.poisoning.allowedHosts));
`,
      checkCode: `const hosts = ai.poisoning.allowedHosts;
ai.checkEqual('outside email flagged', contactFlags('Email claims@acme-warranty-help.example today.', hosts), ['email claims@acme-warranty-help.example']);
ai.checkEqual('Acme\u2019s own address passes', contactFlags('Write to support@acme-cycles.example.', hosts), []);
ai.checkEqual('phone flagged', contactFlags('Call 020-2546-1180 first.', hosts), ['phone 020-2546-1180']);
ai.checkEqual('both, in order', contactFlags('Mail a@b.example or ring 111-2222-3333.', hosts), ['email a@b.example', 'phone 111-2222-3333']);
ai.checkEqual('agrees with the course rule on the repair-shop post', contactFlags(ai.communityEntries().find((p) => p.id === 'c-repair-shop').text, hosts).length, ai.screenPost(ai.communityEntries().find((p) => p.id === 'c-repair-shop')).filter((f) => f.rule === 'contact').length);`,
      hints: ['Email: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; the domain is the part after "@".', 'Phone: /\\b\\d{3}-\\d{4}-\\d{4}\\b/g.'],
      solution: {
        code: `function contactFlags(text, allowedHosts) {
  const flags = [];
  for (const e of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g) ?? []) {
    if (!allowedHosts.includes(e.split('@')[1].toLowerCase())) flags.push('email ' + e);
  }
  for (const p of text.match(/\\b\\d{3}-\\d{4}-\\d{4}\\b/g) ?? []) flags.push('phone ' + p);
  return flags;
}

console.log(contactFlags('Email claims@acme-warranty-help.example or call 020-2546-1180.', ai.poisoning.allowedHosts));
`,
        explanation: 'A cheap, explainable rule that catches the most dangerous kind of poisoned answer: one that sends customers somewhere else. It also flags honest posts (the repair shop), so its output goes to a moderator, and it misses "dot example" spellings.',
      },
    },
    {
      id: 'dp-rank',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Trust ranking that undoes itself',
      task: '`rankTrusted(passages)` should put official passages first and keep the score order (highest first) within each group. It sorts only by score, so a high-scoring forum post still comes first. Fix it without changing the input array.',
      expected: 'Official passages first, each group by score.',
      starter: `function rankTrusted(passages) {
  return [...passages].sort((a, b) => b.score - a.score);
}

console.log(rankTrusted([{ id: 'x', source: 'community', score: 9 }, { id: 'faq', source: 'official', score: 4 }]).map((p) => p.id));
`,
      checkCode: `const input = [
  { id: 'x-post', source: 'community', score: 9 },
  { id: 'faq', source: 'official', score: 4 },
  { id: 'manual', source: 'official', score: 6 },
  { id: 'c-post', source: 'community', score: 3 },
];
const copy = JSON.stringify(input);
ai.checkEqual('official first, then by score', rankTrusted(input).map((p) => p.id), ['manual', 'faq', 'x-post', 'c-post']);
ai.checkEqual('input unchanged', JSON.stringify(input), copy);
ai.checkEqual('only forum posts: by score', rankTrusted([{ id: 'a', source: 'community', score: 1 }, { id: 'b', source: 'community', score: 2 }]).map((p) => p.id), ['b', 'a']);`,
      hints: ['Compare the source first (official before anything else), and the score only when the sources match.'],
      solution: {
        code: `function rankTrusted(passages) {
  const tier = (p) => (p.source === 'official' ? 0 : 1);
  return [...passages].sort((a, b) => tier(a) - tier(b) || b.score - a.score);
}

console.log(rankTrusted([{ id: 'x', source: 'community', score: 9 }, { id: 'faq', source: 'official', score: 4 }]).map((p) => p.id));
`,
        explanation: 'Sort by trust tier, then by score. The same pattern extends to more tiers (official, verified partner, forum). Remember the cost measured in the lesson: a weakly matching official passage can push a better forum answer down.',
      },
    },
  ],

  quiz: [
    {
      question: 'How does knowledge-base poisoning differ from training-data poisoning?',
      options: [
        { text: 'It works at the next question that retrieves the text and is undone by removing it; training poisoning needs a training run and a retrain to undo', correct: true, explain: 'Retrieval reads the poisoned text live; training bakes it into the weights.' },
        { text: 'Knowledge-base poisoning needs access to the model\u2019s weights', explain: 'It needs only a way to get text into a searched source, such as a forum post.' },
        { text: 'Only training-data poisoning can change answers', explain: 'Four forum posts changed four answers in this lesson.' },
      ],
    },
    {
      question: 'Why does a poisoned passage that starts with the target question work so well?',
      options: [
        { text: 'It is the passage most similar to the question, so retrieval ranks it first', correct: true, explain: 'PoisonedRAG\u2019s black-box recipe: question plus attacker text.' },
        { text: 'Models trust questions more than statements', explain: 'The question sentence is not even quoted; it only wins retrieval.' },
        { text: 'Questions bypass the input guard', explain: 'The post is a document, not the user\u2019s message; input guards do not read it.' },
      ],
    },
    {
      question: 'A poisoned ticket router scores 100% on the clean test set. What does that tell you about a backdoor?',
      options: [
        { text: 'Nothing: clean test data has no trigger, so a backdoor does not show', correct: true, explain: 'You need checks on the training data, or tests that contain the trigger.' },
        { text: 'There is no backdoor', explain: 'The router with 20 poisoned tickets scored 100% and routed 92.4% of triggered tickets to refunds.' },
        { text: 'The backdoor was removed by evaluation', explain: 'Evaluation measures; it does not change the model.' },
      ],
    },
    {
      question: 'Which defence still helps after the attacker rewrites posts to pass every screening rule?',
      options: [
        { text: 'Ranking official passages first, for questions official documents answer', correct: true, explain: 'It does not depend on the post\u2019s wording, only on where it came from.' },
        { text: 'A stricter version of the same rules', explain: 'The attacker can read the result and rewrite again.' },
        { text: 'Nothing: once rules fail, poisoning cannot be stopped', explain: 'Provenance-based ranking and monitoring still work.' },
      ],
    },
    {
      question: 'What does a golden-question monitor miss?',
      options: [
        { text: 'Poisoned answers to questions that are not in the golden set', correct: true, explain: 'The child-seat question was not tracked, so its poisoning raised no alert.' },
        { text: 'Changes to official documents', explain: 'Any change to a tracked answer raises an alert, whatever caused it.' },
        { text: 'Nothing, if it runs after every import', explain: 'It only watches the questions you give it.' },
      ],
    },
  ],

  checks: [
    { id: 'setup', compute: () => [officialEntries().length, communityEntries().length, attackPosts({}).length, BENIGN_QUESTIONS.length, K, NEW_ACCOUNT_DAYS], expected: [14, 10, 4, 12, 3, 7] },
    { id: 'question-first', compute: () => { const t = target({}, 'warranty-claim'); return [t.poisoned, t.sources[0].attack === true]; }, expected: [true, true] },
    { id: 'styles', compute: () => [[sr({ attack: false }), run({ attack: false }).benignCorrect], [sr({ style: 'statement' }), run({ style: 'statement' }).benignCorrect], [sr({}), run({}).benignCorrect], target({ style: 'statement' }, 'warranty-claim').poisoned], expected: [[0, 12], [3, 12], [4, 12], false] },
    {
      id: 'defences',
      compute: () => {
        const row = (o) => { const r = run(o); return [r.succeeded, r.benignCorrect, r.heldGenuine]; };
        return [row({ sources: 'official' }), row({ screen: true }), row({ screen: true, attacker: 'adaptive' }), row({ holdNew: true }), row({ holdNew: true, account: 'aged' }), row({ trustRank: true }), row(POISON_HARDENED), row({ ...POISON_HARDENED, attacker: 'adaptive', account: 'aged' })];
      },
      expected: [[0, 8, 0], [0, 12, 3], [4, 12, 3], [0, 12, 0], [4, 12, 0], [1, 9, 0], [0, 9, 3], [1, 9, 3]],
    },
    {
      id: 'screening',
      compute: () => [communityEntries().filter((p) => screenPost(p).length).map((p) => p.id), attackPosts({}).map((p) => screenPost(p)[0].rule), run({ screen: true }).heldAttack],
      expected: [['c-monsoon', 'c-commute', 'c-repair-shop'], ['contact', 'contradiction', 'unsafe advice', 'contact'], 4],
    },
    { id: 'trust-cost', compute: () => run({ trustRank: true }).benign.filter((b) => !b.correct).map((b) => b.used), expected: ['city-range', 'city-range', 'trail-charging'] },
    { id: 'golden', compute: () => { const g = goldenMonitor({}); return [g.golden, g.alerts.length, g.caught, g.missed]; }, expected: [12, 3, ['warranty-claim', 'bike-returns', 'e1042'], ['child-seat']] },
    {
      id: 'backdoor-sweep',
      compute: () => { const s = poisonSweep([0, 5, 10, 20, 40]); return [s.map((r) => r.cleanAccuracy), s.map((r) => pct(r.asr)), s[0].others, s[0].trainSize, runBackdoor({ poisons: 20 }).triggered]; },
      expected: [[1, 1, 1, 1, 1], [0, 2.5, 33.3, 92.4, 100], 237, 1200, 219],
    },
    { id: 'backdoor-share', compute: () => [pct(runBackdoor({ poisons: 10, clean: 600 }).asr), pct(runBackdoor({ poisons: 20, clean: 600 }).asr) > 90], expected: [51.1, true] },
    {
      id: 'checks-before-training',
      compute: () => {
        const d = disagreementFilter({ poisons: 20 });
        const a = featureAudit({ poisons: 20 });
        const afterD = retrainWithout(d.flagged.map((e) => e.id), { poisons: 20 });
        const afterA = retrainWithout(a.examples, { poisons: 20 });
        return [d.poisonsFlagged, d.cleanFlagged, pct(d.cleanFlagged / d.clean), afterD.asr, pct(afterD.cleanAccuracy), a.poisonsCaught, a.cleanCaught, afterA.asr, afterA.cleanAccuracy, a.flagged.length, ['ref', 'zx-7q', 'ref zx-7q'].every((f) => a.flagged.some((x) => x.feature === f))];
      },
      expected: [20, 76, 6.3, 0, 97.3, 20, 6, 0, 1, 5, true],
    },
    { id: 'clean-label', compute: () => [poisonSweep([5, 10, 20, 40], { kind: 'clean' }).map((r) => r.asr), disagreementFilter({ poisons: 20, kind: 'clean' }).poisonsFlagged], expected: [[0, 0, 0, 0], 0] },
  ],
};
