// Knowledge check: answer all questions, submit, see which were right and why.

import { h, replaceChildren } from '../dom.js';
import { renderInline } from './blocks.js';
import { recordQuiz, quizResult } from '../progress.js';

export function renderQuiz(lesson, ctx) {
  const groups = [];
  const result = h('div', { class: 'quiz-result', attrs: { 'aria-live': 'polite' } });
  const best = quizResult(lesson.id);
  const bestLine = h('p', { class: 'muted quiz-best' }, best ? `Your best score so far: ${best.best} / ${best.total}.` : '');

  const form = h('form', {
    class: 'quiz',
    onSubmit: (e) => {
      e.preventDefault();
      const answers = groups.map((g) => g.inputs.findIndex((i) => i.checked));
      if (answers.some((a) => a < 0)) {
        replaceChildren(result, h('p', { class: 'field-error' }, `Answer all ${groups.length} questions first (${answers.filter((a) => a < 0).length} left).`));
        return;
      }
      let score = 0;
      groups.forEach((g, qi) => {
        const q = lesson.quiz[qi];
        const chosen = answers[qi];
        const ok = q.options[chosen].correct;
        if (ok) score += 1;
        g.inputs.forEach((i) => (i.disabled = true));
        replaceChildren(
          g.feedback,
          h('p', { class: ok ? 'fb-correct' : 'fb-wrong' }, h('strong', {}, ok ? '✓ Correct. ' : '✗ Incorrect. '), renderInline(q.options[chosen].explain, ctx)),
          !ok && h('p', {}, h('strong', {}, 'Correct answer: '), renderInline(q.options.find((o) => o.correct).text, ctx), ' — ', renderInline(q.options.find((o) => o.correct).explain, ctx)),
        );
      });
      recordQuiz(lesson.id, score, groups.length);
      const b = quizResult(lesson.id);
      bestLine.textContent = `Your best score so far: ${b.best} / ${b.total}.`;
      replaceChildren(
        result,
        h('p', { class: 'quiz-score' }, `You scored ${score} / ${groups.length}.`),
        h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: reset }, 'Try again'),
      );
      submit.hidden = true;
      ctx.onQuiz?.();
    },
  });

  lesson.quiz.forEach((q, qi) => {
    const name = `quiz-${lesson.id}-${qi}`;
    const inputs = [];
    const feedback = h('div', { class: 'quiz-feedback' });
    form.append(
      h(
        'fieldset',
        { class: 'quiz-q' },
        h('legend', {}, h('span', { class: 'quiz-num' }, `${qi + 1}.`), ' ', renderInline(q.question, ctx)),
        q.options.map((o, oi) => {
          const input = h('input', { type: 'radio', name, value: String(oi) });
          inputs.push(input);
          return h('label', { class: 'choice' }, input, h('span', {}, renderInline(o.text, ctx)));
        }),
        feedback,
      ),
    );
    groups.push({ inputs, feedback });
  });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Submit answers');
  form.append(submit, result, bestLine);

  function reset() {
    groups.forEach((g) => {
      g.inputs.forEach((i) => {
        i.disabled = false;
        i.checked = false;
      });
      replaceChildren(g.feedback);
    });
    replaceChildren(result);
    submit.hidden = false;
    groups[0].inputs[0].focus();
  }
  return form;
}
