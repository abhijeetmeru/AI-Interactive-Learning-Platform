// Lesson #98 — Distillation.

import { softmax, runStudent, teacherAccuracy, teacherLabels, inheritedErrors, sizeSweep, temperatureSweep, distillCost, studentLabel } from '../../engine/tuning/distill.js';
import { slips, SLIP } from '../../engine/tuning/teacher.js';
import { ticketSplit, CATEGORIES, TEMPLATES } from '../../data/tuning/tickets.js';
import { tuningSetup } from '../../engine/tuning/lesson-setup.js';

const llmOf = async () => (await tuningSetup()).llm;
const p1 = (x) => Math.round(x * 1000) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;

export default {
  id: 'distillation',
  topic: 98,
  title: 'Distillation',
  track: 'llm',
  level: 'advanced',
  module: 17,
  minutes: 30,
  summary: 'Distillation trains a small, fast "student" on a large "teacher" model\u2019s outputs. Here a simulated large model labels 1,200 Acme support tickets and a 9,175-parameter classifier, trained in your browser, learns from those labels. The student ends up more accurate than the teacher on 300 hand-labelled tickets, because it averages out the teacher\u2019s random slips, but it copies every one of the teacher\u2019s systematic mistakes.',
  objectives: [
    'Explain distillation with hard labels and with soft labels (temperature, the T² factor).',
    'Build a transfer set, train a student and compare it with the teacher and with hand-labelled data.',
    'Recognise what a student inherits (systematic errors) and what it can wash out (random slips).',
  ],
  prerequisites: ['temperature-top-p', 'structured-outputs'],
  related: ['quantization', 'lora', 'llm-as-judge', 'model-routing'],
  keyTerms: [
    { term: 'distillation', definition: 'Training a smaller "student" model to imitate a larger "teacher" model\u2019s outputs (Hinton, Vinyals and Dean, 2015).' },
    { term: 'teacher', definition: 'The large, accurate but slow or expensive model whose outputs are copied.' },
    { term: 'student', definition: 'The small model trained on the teacher\u2019s outputs, which is then served instead of the teacher.' },
    { term: 'transfer set', definition: 'The inputs the teacher labels for the student to learn from; they need no human labels.' },
    { term: 'hard label', definition: 'Only the teacher\u2019s chosen answer (here one category).' },
    { term: 'soft label', definition: 'The teacher\u2019s whole probability distribution over answers, usually softened with a temperature T, so the student also learns which wrong answers were close.' },
    { term: 'softmax regression', definition: 'A linear classifier: one weight per (feature, class) plus a bias per class, turned into probabilities with softmax.' },
  ],
  checked: [
    { subject: 'Hinton, Vinyals and Dean, "Distilling the Knowledge in a Neural Network" (arXiv 1503.02531 v1)', version: 'v1, 9 Mar 2015', date: '2026-12-21', source: 'arxiv.org/abs/1503.02531 and the PDF (stored copies)' },
    { subject: 'DistilBERT (Sanh et al., arXiv 1910.01108 v4)', version: 'v4, 1 Mar 2020', date: '2026-12-21', source: 'arxiv.org/abs/1910.01108 (stored copy)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A big "teacher" model\u2019s answers are used to train a small, fast "student" model.' },
      { type: 'p', text: 'An apprentice watches a master craftsman for months and copies the way they work. The apprentice is cheaper and quicker to book, and is as good as the master on the jobs they watched, including the master\u2019s bad habits.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'In [[distillation]] a [[teacher]] labels a [[transfer set]] of inputs, and a [[student]] is trained to give the same outputs. The student can learn only the teacher\u2019s [[hard label]]s (the answers), or its [[soft label]]s: the probabilities of every answer, softened with a temperature T so that the near-misses carry weight.' },
      { type: 'math', formula: 'qᵢ = exp(zᵢ / T) / Σⱼ exp(zⱼ / T)', explain: 'Softmax with temperature (Hinton et al., equation 1). z are the scores (logits); T = 1 is the usual softmax; larger T spreads probability across answers.' },
      { type: 'p', text: 'Hinton et al. train on a weighted average of two losses: matching the teacher\u2019s soft labels at temperature T, and matching the true labels at T = 1, with "a lower weight on the second". Because the soft-label gradients shrink as 1/T², they multiply that part by T² so changing T does not change the balance. With LLMs, the common form is simpler: the teacher writes answers (text, labels, JSON) and the student is fine-tuned on them as ordinary training data.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Cost and speed.** Every teacher call costs tokens and about a second here; the student needs about 120 additions per ticket and runs anywhere.',
        '**Labels without labellers.** Acme has 100 hand-labelled tickets; the teacher labels 1,200 more in minutes.',
        '**Smaller models for the same narrow task.** DistilBERT reported a model 40% smaller and 60% faster than BERT that kept 97% of its language understanding; for one narrow task, a much smaller student can be enough.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'The teacher is right on 88.0% of 300 hand-labelled test tickets. A student is trained only on the teacher\u2019s labels for 1,200 other tickets. How does the student do on the same test?', checkId: 'headline', options: [
        { text: 'Better than the teacher: 95.3%', correct: true, explain: 'Two thirds of the teacher\u2019s mistakes are random slips; across 1,200 examples the student learns the consistent pattern and ignores them. It still repeats every systematic mistake.' },
        { text: 'Exactly 88.0%, the same as the teacher', explain: 'Only if every teacher mistake were systematic.' },
        { text: 'Worse than the teacher, because it is much smaller', explain: 'Usually true for hard tasks; this narrow task fits a small model.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The setup.** 1,600 Acme support tickets in five categories (delivery, refund, warranty, product, account), generated from 51 templates: 300 test tickets and 100 training tickets with hand labels, 1,200 without. The teacher is a simulated large model answering JSON with a label and a score per category. It is wrong on two kinds of wording every time ("…stopped charging after 5 months, can I get a refund?" is a warranty case it calls refund; "I cannot log in to track my order" is an account case it calls delivery) and it slips on about 1 ticket in 12, letting its runner-up win by a small margin.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The student is a [[softmax regression]] over the words and word pairs of a ticket (1,834 distinct ones in the transfer set, so 1,834 × 5 weights + 5 biases = 9,175 parameters), trained for real with Adam for 150 passes.' },
      { type: 'table', caption: 'Accuracy on the 300 hand-labelled test tickets.', head: ['Trained on', 'Accuracy', 'Right'], rows: [
        ['(the teacher itself)', '88.0%', '264'],
        ['100 hand-labelled tickets', '89.7%', '269'],
        ['1,200 tickets, teacher\u2019s hard labels', '95.3%', '286'],
        ['1,200 tickets, soft labels at T = 2', '96.0%', '288'],
        ['100 hand-labelled + 1,200 teacher-labelled', '96.0%', '288'],
      ] },
      { type: 'p', text: '**2. What the student inherits.** The teacher gets 36 test tickets wrong: 12 from the two systematic wordings and 24 slips. The hard-label student gets all 24 slip tickets right (the same wording appears many times in the transfer set, mostly labelled correctly) and repeats all 12 systematic mistakes; it adds 2 errors of its own. The soft-label student also gets the slips right and makes none of its own, but still repeats the 12.' },
      { type: 'p', text: '**3. Why soft labels help.** On "My Aero helmet arrived damaged and I want my money back." (gold: refund) the teacher slipped: warranty 3.3, refund 3.0, delivery 1.5. Its hard label says warranty, full stop. Its probabilities at T = 1 are 51% warranty and 37% refund, and at T = 2, 38% and 32%: the soft label tells the student that refund was nearly as likely. Here every temperature from 1 to 8 gave 96.0%.' },
      { type: 'p', text: '**4. How many tickets to label.** With the teacher\u2019s hard labels, 50 tickets give 71.0%, 100 give 84.3%, 200 give 88.0%, 400 give 93.7%, 800 give 94.3% and 1,200 give 95.3%. Teacher labels are cheap, so more of them is usually the easiest gain, until the teacher\u2019s systematic errors are all that is left.' },
      { type: 'p', text: '**5. Cost.** Labelling 1,200 tickets used 185,809 input and 35,128 output tokens (real counts): $0.33 at illustrative prices of $1 and $4 per million. Sending 100,000 tickets a month to the teacher instead would cost $27.19 at those prices, with about 0.9 s per call in the simulation; the student costs no tokens.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Students are usually somewhat worse than their teachers, especially on hard, open-ended tasks; here the task is narrow and two thirds of the teacher\u2019s errors are random. LLM distillation usually means fine-tuning a smaller LLM on the teacher\u2019s written answers. Check the teacher provider\u2019s terms before using its outputs to train another model; some restrict it. Hinton et al. showed a student can even learn a class it never saw: with every 3 removed from the transfer set, their MNIST student got 98.6% of test 3s right after its bias for 3 was adjusted.' },
    ],
    visual: [
      { type: 'p', text: 'Step through what the teacher outputs for four tickets (scores, probabilities, soft targets), then compare recipes and transfer-set sizes.' },
      { type: 'viz', id: 'distillation' },
    ],
    code: [
      { type: 'p', text: 'In the playground: `ai.tickets()`, `ai.teacherLabels(tickets)` (recorded teacher outputs, outside your call budget), `ai.askTeacher(text)` (one live, counted call), `ai.distillExamples(recipe)`, `ai.trainStudent(examples, { temperature })`, `ai.student({ recipe, size, temperature })` and `ai.softmaxT(scores, T)`.' },
      { type: 'playground', examples: [
        { id: 'distill-recipes', title: 'Compare recipes', description: 'Teacher, hand labels, hard and soft labels.', code: `console.log('teacher', (ai.teacherAccuracy().accuracy * 100).toFixed(1) + '%');
for (const recipe of ['gold', 'teacher-hard', 'teacher-soft']) {
  const s = ai.student({ recipe });
  console.log(recipe.padEnd(13), (s.accuracy * 100).toFixed(1) + '%', s.params, 'parameters');
}
` },
        { id: 'distill-soft', title: 'Soft labels', description: 'One teacher answer at several temperatures.', code: `const [t] = ai.tickets().test.filter((x) => x.text.includes('money back'));
const [label] = ai.teacherLabels([t]);
console.log(t.text, '| gold:', t.gold, '| teacher:', label.label);
for (const T of [1, 2, 4]) console.log('T =', T, ai.softmaxT(label.logits, T).map((p, i) => ai.tuning.categories[i] + ' ' + p.toFixed(2)).join(', '));
` },
        { id: 'distill-live', title: 'Ask the teacher live', description: 'One counted model call.', code: `const r = ai.askTeacher('My Commuter lock arrived broken, I want a refund please.');
console.log(r.label, r.scores, r.usage);
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Hard labels', 'Works with any API that returns text', 'Loses how close the other answers were'],
        ['Soft labels', 'Teaches near-misses; slightly better here (96.0% vs 95.3%)', 'Needs scores or log-probabilities from the teacher'],
        ['Bigger transfer set', 'More accurate student (84.3% at 100 → 95.3% at 1,200)', 'More teacher calls; diminishing returns'],
        ['Mix in hand labels', 'Anchors the student to the truth', 'Labelling costs people\u2019s time'],
        ['Small student', 'Cheap, fast, runs anywhere', 'Narrower; may fail on inputs unlike the transfer set'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Assuming the student will fix the teacher\u2019s blind spots.** It repeated all 12 systematic mistakes; check and correct those cases by hand.',
        '**Testing the student against the teacher\u2019s labels.** That measures copying (91.3% agreement here), not correctness. Test on hand-labelled data.',
        '**A transfer set unlike real traffic.** The student only learns what the teacher labelled.',
        '**Ignoring the provider\u2019s terms** on using outputs for training.',
        '**Forgetting the T² factor** when mixing soft and hard losses: changing T then silently changes their balance.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Distillation: a teacher labels a transfer set; a small student learns from those labels.',
        'Soft labels: softmax(z / T); multiply their loss by T² when you mix in true labels.',
        'Here: teacher 88.0%, student on teacher labels 95.3% (soft 96.0%), on 100 hand labels 89.7%.',
        'Students wash out random teacher slips but copy systematic mistakes (all 12 here).',
        'Always test the student on hand-labelled data, and check the teacher\u2019s terms.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'distill-easy-softmax',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Softmax of two scores',
      task: 'A teacher gives scores [2, 0] to two answers. With T = 1, what probability does the first answer get? Three decimals.',
      expected: 'A probability.',
      answer: 0.881,
      tolerance: 0.0005,
      verify: () => r3(softmax([2, 0], 1)[0]),
      hints: ['e² / (e² + e⁰).'],
      solution: { explanation: 'e² ≈ 7.389, so 7.389 / 8.389 = **0.881**. At T = 2 it is e¹ / (e¹ + 1) ≈ 0.731: softer.' },
    },
    {
      id: 'distill-easy-temperature',
      type: 'predict',
      difficulty: 'easy',
      title: 'Turning up the temperature',
      task: 'You raise T from 1 to 4 on the teacher\u2019s scores. What happens to the soft labels?',
      expected: 'One option.',
      options: [
        { text: 'They spread out: the top answer loses probability to the others', correct: true, why: 'Dividing the scores by 4 shrinks their differences.' },
        { text: 'They get sharper: the top answer gets more probability', why: 'That is T < 1.' },
        { text: 'Nothing changes', why: 'Only the ranking stays the same.' },
      ],
      verify: () => (softmax([2, 0], 4)[0] < softmax([2, 0], 1)[0] ? 'They spread out: the top answer loses probability to the others' : 'They get sharper: the top answer gets more probability'),
      hints: ['Try [2, 0] / 4 = [0.5, 0].'],
      solution: { explanation: 'Higher T reveals which wrong answers the teacher found plausible, which is what soft labels pass on.' },
    },
    {
      id: 'distill-medium-cost',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What did the labels cost?',
      task: 'Labelling 1,200 tickets used 185,809 input and 35,128 output tokens. At illustrative prices of $1 per million input and $4 per million output tokens, what did it cost? Two decimals.',
      expected: 'Dollars.',
      answer: 0.33,
      tolerance: 0.005,
      verify: async () => Math.round(distillCost(await llmOf()).labellingCost * 100) / 100,
      hints: ['185,809 × 1 / 10⁶ + 35,128 × 4 / 10⁶.'],
      solution: { explanation: '$0.186 + $0.141 = **$0.33**, once. Serving 100,000 tickets through the teacher would cost $27.19 at the same prices, every month.' },
    },
    {
      id: 'distill-medium-gain',
      type: 'calculate',
      difficulty: 'medium',
      title: 'More teacher labels',
      task: 'With teacher labels, the student scores 84.3% after 100 tickets and 95.3% after 1,200. How many percentage points did the extra 1,100 tickets add?',
      expected: 'Percentage points, one decimal.',
      answer: 11,
      tolerance: 0.05,
      verify: async () => { const s = sizeSweep(await llmOf(), [100, 1200]); return Math.round((s[1].accuracy - s[0].accuracy) * 1000) / 10; },
      hints: ['95.3 − 84.3.'],
      solution: { explanation: '**11.0** points, for about $0.30 of teacher calls. The last 400 tickets added only 1.0 point.' },
    },
    {
      id: 'distill-medium-fix',
      type: 'design',
      difficulty: 'medium',
      title: 'A mistake the student copied',
      task: 'The student labels "…stopped charging after 5 months, can I get a refund?" as refund every time; Acme\u2019s policy says it is a warranty case. The teacher does the same. What do you do?',
      expected: 'One option.',
      options: [
        { text: 'Relabel those transfer tickets by hand (or fix the teacher\u2019s instructions and relabel), add test cases for the wording, retrain', correct: true, why: 'Systematic teacher errors are learned perfectly; only corrected data removes them.' },
        { text: 'Train the student longer', why: 'It already learned the teacher\u2019s label exactly.' },
        { text: 'Raise the temperature', why: 'The teacher is confident here; softening does not change which answer it prefers.' },
      ],
      hints: ['Is this a random slip or a consistent pattern?'],
      solution: { explanation: 'In the lesson the student repeated all 12 systematic mistakes and none of the 24 slips.' },
    },
    {
      id: 'distill-fix-kd',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A distillation loss that ignores the temperature',
      task: '`kdLoss(teacherScores, studentScores, T)` should return T² · Σ pᵢ · log(pᵢ / qᵢ), where p = softmax(teacher / T) and q = softmax(student / T) (the KL divergence from the teacher\u2019s soft labels to the student\u2019s). Fix it.',
      expected: 'kdLoss([3.3, 3, 1.5], [1, 2, 0], 2) → about 0.173.',
      starter: `function softT(z, T) {
  const e = z.map((v) => Math.exp(v) / T);
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

function kdLoss(teacherScores, studentScores, T) {
  const p = softT(teacherScores, T);
  const q = softT(studentScores, T);
  return q.reduce((s, qi, i) => s + qi * Math.log(qi / p[i]), 0);
}

console.log(kdLoss([3.3, 3, 1.5], [1, 2, 0], 2));
`,
      checkCode: `const ref = (t, s, T) => { const p = ai.softmaxT(t, T); const q = ai.softmaxT(s, T); return T * T * p.reduce((a, pi, i) => a + pi * Math.log(pi / q[i]), 0); };
ai.checkClose('example', kdLoss([3.3, 3, 1.5], [1, 2, 0], 2), ref([3.3, 3, 1.5], [1, 2, 0], 2), 1e-9);
ai.checkClose('T = 4', kdLoss([1, 0, 0], [0, 1, 0], 4), ref([1, 0, 0], [0, 1, 0], 4), 1e-9);
ai.checkClose('same scores → 0', kdLoss([2, 1], [2, 1], 3), 0, 1e-12);`,
      hints: ['Divide the scores by T before exponentiating.', 'The teacher\u2019s probabilities weight the sum: Σ p log(p / q).', 'Multiply by T².'],
      solution: {
        code: `function softT(z, T) {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp((v - m) / T));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

function kdLoss(teacherScores, studentScores, T) {
  const p = softT(teacherScores, T);
  const q = softT(studentScores, T);
  return T * T * p.reduce((s, pi, i) => s + pi * Math.log(pi / q[i]), 0);
}

console.log(kdLoss([3.3, 3, 1.5], [1, 2, 0], 2));
`,
        explanation: 'Three bugs: the temperature was applied after exp (so it cancelled out in the normalisation), the KL divergence was the wrong way round (it must be weighted by the teacher\u2019s probabilities), and the T² factor was missing. Subtracting the maximum score avoids overflow.',
      },
    },
    {
      id: 'distill-build-pipeline',
      type: 'build',
      difficulty: 'hard',
      title: 'Distil a student yourself',
      task: 'Write `distil(size, T)` that takes the first `size` tickets of `ai.tickets().transfer`, gets their recorded teacher outputs with `ai.teacherLabels`, builds examples { text, target: ai.softmaxT(logits, T), hard: index of the teacher\u2019s label in ai.tuning.categories }, trains with `ai.trainStudent(examples, { temperature: T })`, and returns its accuracy on `ai.tickets().test` (use `ai.labelAccuracy((text) => ai.studentLabel(model, text), test)`).',
      expected: 'distil(400, 2) matches ai.student({ recipe: "teacher-soft", size: 400, temperature: 2 }).accuracy.',
      starter: `function distil(size, T) {
  return 0;
}

console.log(distil(400, 2));
`,
      checkCode: `const a = distil(400, 2);
ai.checkClose('matches the course', a, ai.student({ recipe: 'teacher-soft', size: 400, temperature: 2 }).accuracy, 1e-12);
ai.check('better than 100 hand labels', a > ai.student({ recipe: 'gold' }).accuracy);`,
      hints: ['const set = ai.tickets().transfer.slice(0, size); const labels = ai.teacherLabels(set);', 'ai.tuning.categories.indexOf(labels[i].label) gives the hard index.'],
      solution: {
        code: `function distil(size, T) {
  const { transfer, test } = ai.tickets();
  const set = transfer.slice(0, size);
  const labels = ai.teacherLabels(set);
  const examples = set.map((t, i) => ({ text: t.text, target: ai.softmaxT(labels[i].logits, T), hard: ai.tuning.categories.indexOf(labels[i].label) }));
  const model = ai.trainStudent(examples, { temperature: T });
  return ai.labelAccuracy((text) => ai.studentLabel(model, text), test);
}

console.log(distil(400, 2));
`,
        explanation: 'No hand labels were used to train: the teacher labelled the transfer set. Hand labels are only needed to test.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does a soft label give the student that a hard label does not?',
      options: [
        { text: 'How likely the teacher found each wrong answer', correct: true, explain: 'For the helmet ticket: refund 37% next to warranty 51%.' },
        { text: 'The correct answer', explain: 'Neither guarantees that; the teacher can be wrong.' },
        { text: 'More training examples', explain: 'Same inputs, richer targets.' },
      ],
    },
    {
      question: 'Why do Hinton et al. multiply the soft-label loss by T²?',
      options: [
        { text: 'Its gradients shrink as 1/T², so the factor keeps its weight against the true-label loss when T changes', correct: true, explain: 'Otherwise raising T would quietly reduce its influence.' },
        { text: 'To make the probabilities add up to 1', explain: 'Softmax already does.' },
        { text: 'To make training faster', explain: 'It keeps the balance; speed is unchanged.' },
      ],
    },
    {
      question: 'Here the student (95.3%) beat its teacher (88.0%). Why?',
      options: [
        { text: 'Most teacher errors were random slips that the student averaged out over 1,200 examples', correct: true, explain: '24 of 36 errors were slips; the student got all 24 right.' },
        { text: 'Students are always better than teachers', explain: 'Usually they are a little worse.' },
        { text: 'The student saw the hand labels', explain: 'It was trained only on teacher labels.' },
      ],
    },
    {
      question: 'How should you measure a distilled student?',
      options: [
        { text: 'On examples labelled by people (or otherwise checked), not on the teacher\u2019s labels', correct: true, explain: 'Agreement with the teacher measures copying.' },
        { text: 'By agreement with the teacher', explain: '91.3% agreement here, including copied mistakes.' },
        { text: 'By its training loss', explain: 'It only shows it fits the teacher.' },
      ],
    },
  ],

  checks: [
    { id: 'headline', compute: async () => { const llm = await llmOf(); return [p1(teacherAccuracy(llm).accuracy), p1(runStudent(llm, { recipe: 'teacher-hard' }).accuracy)]; }, expected: [88, 95.3] },
    { id: 'recipes', compute: async () => { const llm = await llmOf(); return [teacherAccuracy(llm), ...['gold', 'teacher-hard', 'teacher-soft', 'gold+teacher-hard'].map((recipe) => runStudent(llm, { recipe }))].map((r) => [p1(r.accuracy), Math.round(r.accuracy * 300)]); }, expected: [[88, 264], [89.7, 269], [95.3, 286], [96, 288], [96, 288]] },
    { id: 'student-size', compute: async () => { const s = runStudent(await llmOf(), { recipe: 'teacher-hard' }); return [s.vocab, s.params, CATEGORIES.length]; }, expected: [1834, 9175, 5] },
    { id: 'data', compute: () => { const s = ticketSplit(); return [s.all.length, s.test.length, s.gold.length, s.transfer.length, TEMPLATES.length, SLIP.every]; }, expected: [1600, 300, 100, 1200, 51, 12] },
    { id: 'inherited', compute: async () => { const llm = await llmOf(); const { test } = ticketSplit(); const L = teacherLabels(llm, test); const wrong = test.filter((t, i) => L[i].label !== t.gold); const slip = wrong.filter((t) => slips(t.text)); const hard = runStudent(llm, { recipe: 'teacher-hard' }).model; const soft = runStudent(llm, { recipe: 'teacher-soft' }).model; const own = (m) => test.filter((t, i) => studentLabel(m, t.text) !== t.gold && L[i].label === t.gold).length; const inh = inheritedErrors(llm); return [wrong.length, wrong.length - slip.length, slip.length, slip.filter((t) => studentLabel(hard, t.text) === t.gold).length, inh.studentSameMistake, own(hard), slip.filter((t) => studentLabel(soft, t.text) === t.gold).length, own(soft), p1(inh.agreement)]; }, expected: [36, 12, 24, 24, 12, 2, 24, 0, 91.3] },
    { id: 'helmet', compute: async () => { const t = ticketSplit().test.find((x) => x.text.includes('money back')); const [l] = teacherLabels(await llmOf(), [t]); const pr = (T) => softmax(l.logits, T).map((x) => Math.round(x * 100)); return [t.gold, l.label, l.logits.slice(0, 3), pr(1).slice(0, 3), pr(2).slice(1, 3)]; }, expected: ['refund', 'warranty', [1.5, 3, 3.3], [8, 37, 51], [32, 38]] },
    { id: 'temperatures', compute: async () => temperatureSweep(await llmOf()).map((t) => p1(t.accuracy)), expected: [96, 96, 96, 96] },
    { id: 'sizes', compute: async () => sizeSweep(await llmOf()).map((s) => [s.size, p1(s.accuracy)]), expected: [[50, 71], [100, 84.3], [200, 88], [400, 93.7], [800, 94.3], [1200, 95.3]] },
    { id: 'cost', compute: async () => { const c = distillCost(await llmOf()); return [c.inputTokens, c.outputTokens, Math.round(c.labellingCost * 100) / 100, Math.round(c.teacherServing * 100) / 100, Math.round(c.meanLatencyMs / 100) / 10, c.studentAddsPerTicket]; }, expected: [185809, 35128, 0.33, 27.19, 0.9, 120] },
    { id: 'softmax', compute: () => [r3(softmax([2, 0], 1)[0]), r3(softmax([2, 0], 2)[0])], expected: [0.881, 0.731] },
    { id: 'last-gain', compute: async () => { const s = sizeSweep(await llmOf(), [800, 1200]); return Math.round((s[1].accuracy - s[0].accuracy) * 1000) / 10; }, expected: 1 },
  ],
};
